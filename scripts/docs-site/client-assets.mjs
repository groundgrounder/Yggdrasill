/**
 * Generates static CSS and vanilla browser JS for the Yggdrasill docs site.
 * Refined architectural drafting grid aesthetic:
 * - Light canvas #FAFAF8 / surface #F3F2EE / ink #141413
 * - Dark canvas #0D1117 / surface #131921 / ink #E6EDF3
 * - Native color-scheme + :root:has(> head > meta[name="color-scheme"]) + light-dark()
 * - 48px Swiss hairline topbar with zero desktop menu trigger & zero logo shift
 * - Disambiguated sidebar nav without pseudo-abbreviations or heavy black active bars
 * - World-tree particle masthead on docs/README.md + borderless 3-column entry
 * - Borderless inline code, hairline data tables & solid dot-grid diagram frames
 * - Seamless 1px crosshair workspace/routing inspector + 4-column Swiss directory tables
 * - Zero external CDN, zero fetch('*.json'), full file:// compatibility
 */

export function renderSiteCss() {
  return `/* Yggdrasill Offline Docs Site — Refined Swiss Hairline Grid */

:root {
  color-scheme: light dark;

  --bg-light: #FAFAF8;
  --bg-dark: #0D1117;
  --surface-light: #F3F2EE;
  --surface-dark: #131921;
  --surface-hover-light: rgba(20, 20, 19, 0.035);
  --surface-hover-dark: rgba(230, 237, 243, 0.045);
  --code-inline-light: rgba(20, 20, 19, 0.055);
  --code-inline-dark: rgba(230, 237, 243, 0.085);
  --ink-light: #141413;
  --ink-dark: #E6EDF3;
  --ink-2-light: #575651;
  --ink-2-dark: #9EA7B2;
  --ink-3-light: #6B6963;
  --ink-3-dark: #848D97;
  --link-light: #2B506E;
  --link-dark: #8AB0CC;
  --link-hover-light: #1D3B53;
  --link-hover-dark: #A9C9E0;
  --link-underline-light: rgba(43, 80, 110, 0.36);
  --link-underline-dark: rgba(138, 176, 204, 0.42);
  --link-code-bg-light: rgba(43, 80, 110, 0.08);
  --link-code-bg-dark: rgba(138, 176, 204, 0.14);
  --link-code-hover-light: rgba(43, 80, 110, 0.14);
  --link-code-hover-dark: rgba(138, 176, 204, 0.22);
  --rule-light: rgba(20, 20, 19, 0.085);
  --rule-dark: rgba(230, 237, 243, 0.10);
  --rule-strong-light: rgba(20, 20, 19, 0.22);
  --rule-strong-dark: rgba(230, 237, 243, 0.26);
  --dot-light: rgba(20, 20, 19, 0.09);
  --dot-dark: rgba(230, 237, 243, 0.10);
  --solid-bg-light: #141413;
  --solid-bg-dark: #E6EDF3;
  --solid-ink-light: #FAFAF8;
  --solid-ink-dark: #0D1117;
  --selection-light: rgba(20, 20, 19, 0.14);
  --selection-dark: rgba(230, 237, 243, 0.20);
  --mark-light: rgba(20, 20, 19, 0.12);
  --mark-dark: rgba(230, 237, 243, 0.24);
  --scroll-thumb-light: rgba(20, 20, 19, 0.22);
  --scroll-thumb-dark: rgba(230, 237, 243, 0.22);
  --backdrop-light: rgba(20, 20, 19, 0.35);
  --backdrop-dark: rgba(0, 0, 0, 0.56);

  /* Fallback tokens for browsers without light-dark() */
  --bg: var(--bg-light);
  --surface: var(--surface-light);
  --surface-hover: var(--surface-hover-light);
  --code-inline: var(--code-inline-light);
  --ink: var(--ink-light);
  --ink-2: var(--ink-2-light);
  --ink-3: var(--ink-3-light);
  --link: var(--link-light);
  --link-hover: var(--link-hover-light);
  --link-underline: var(--link-underline-light);
  --link-code-bg: var(--link-code-bg-light);
  --link-code-hover: var(--link-code-hover-light);
  --rule: var(--rule-light);
  --rule-strong: var(--rule-strong-light);
  --dot: var(--dot-light);
  --solid-bg: var(--solid-bg-light);
  --solid-ink: var(--solid-ink-light);
  --selection-bg: var(--selection-light);
  --mark-bg: var(--mark-light);
  --scroll-thumb: var(--scroll-thumb-light);
  --backdrop-bg: var(--backdrop-light);

  --font-sans: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Segoe UI", "Microsoft YaHei UI", sans-serif;
  --font-mono: ui-monospace, "SF Mono", Menlo, Consolas, monospace;
  --topbar-h: 48px;
  --col-left: 236px;
  --col-right: 268px;
  --ease-fast: 140ms ease-out;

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
    --surface-hover: var(--surface-hover-dark);
    --code-inline: var(--code-inline-dark);
    --ink: var(--ink-dark);
    --ink-2: var(--ink-2-dark);
    --ink-3: var(--ink-3-dark);
    --link: var(--link-dark);
    --link-hover: var(--link-hover-dark);
    --link-underline: var(--link-underline-dark);
    --link-code-bg: var(--link-code-bg-dark);
    --link-code-hover: var(--link-code-hover-dark);
    --rule: var(--rule-dark);
    --rule-strong: var(--rule-strong-dark);
    --dot: var(--dot-dark);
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
  --surface-hover: var(--surface-hover-dark);
  --code-inline: var(--code-inline-dark);
  --ink: var(--ink-dark);
  --ink-2: var(--ink-2-dark);
  --ink-3: var(--ink-3-dark);
  --link: var(--link-dark);
  --link-hover: var(--link-hover-dark);
  --link-underline: var(--link-underline-dark);
  --link-code-bg: var(--link-code-bg-dark);
  --link-code-hover: var(--link-code-hover-dark);
  --rule: var(--rule-dark);
  --rule-strong: var(--rule-strong-dark);
  --dot: var(--dot-dark);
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
    --surface-hover: light-dark(var(--surface-hover-light), var(--surface-hover-dark));
    --code-inline: light-dark(var(--code-inline-light), var(--code-inline-dark));
    --ink: light-dark(var(--ink-light), var(--ink-dark));
    --ink-2: light-dark(var(--ink-2-light), var(--ink-2-dark));
    --ink-3: light-dark(var(--ink-3-light), var(--ink-3-dark));
    --link: light-dark(var(--link-light), var(--link-dark));
    --link-hover: light-dark(var(--link-hover-light), var(--link-hover-dark));
    --link-underline: light-dark(var(--link-underline-light), var(--link-underline-dark));
    --link-code-bg: light-dark(var(--link-code-bg-light), var(--link-code-bg-dark));
    --link-code-hover: light-dark(var(--link-code-hover-light), var(--link-code-hover-dark));
    --rule: light-dark(var(--rule-light), var(--rule-dark));
    --rule-strong: light-dark(var(--rule-strong-light), var(--rule-strong-dark));
    --dot: light-dark(var(--dot-light), var(--dot-dark));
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
  font-size: 15.5px;
  line-height: 1.8;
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
  border-radius: 5px;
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
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.75;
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

/* ---------- 48px Swiss Three-Segment Top Bar ---------- */
.topbar {
  position: sticky;
  top: 0;
  z-index: 30;
  height: var(--topbar-h);
  background: var(--bg);
  background: color-mix(in srgb, var(--bg) 92%, transparent);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border-bottom: 1px solid var(--rule);
  display: grid;
  grid-template-columns: var(--col-left) minmax(0, 1fr) var(--col-right);
}

.topbar-brand {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 22px;
  border-right: 1px solid var(--rule);
  min-width: 0;
}

.brand-link {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  color: var(--ink);
  text-decoration: none;
  font-weight: 600;
  font-size: 14.5px;
  letter-spacing: -0.015em;
  white-space: nowrap;
}

.ghost-icon {
  appearance: none;
  border: 0;
  background: transparent;
  width: 29px;
  height: 29px;
  padding: 0;
  border-radius: 5px;
  display: inline-grid;
  place-items: center;
  cursor: pointer;
  color: var(--ink-2);
  text-decoration: none;
  flex: none;
  transition: background-color var(--ease-fast), color var(--ease-fast);
}
.ghost-icon:hover {
  background: var(--surface-hover);
  color: var(--ink);
}

/* Strictly hidden on desktop (> 980px) so brand mark never shifts across views */
#nav-drawer-open,
.mobile-nav-trigger {
  display: none;
}

.topbar-mid {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 36px;
  gap: 16px;
  min-width: 0;
}

.grid-tabs {
  display: flex;
  height: 100%;
  gap: 24px;
}

.grid-tab {
  appearance: none;
  border: 0;
  background: transparent;
  height: 100%;
  padding: 0;
  font-size: 13.5px;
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
  font-weight: 550;
}
.grid-tab[aria-pressed="true"]::after {
  content: "";
  position: absolute;
  inset: auto 0 -1px;
  height: 1.5px;
  background: var(--ink);
}

.ver-badge {
  font-size: 11.5px;
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.topbar-right {
  border-left: 1px solid var(--rule);
  padding: 0 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  min-width: 0;
}

.search-line {
  appearance: none;
  border: 0;
  background: var(--surface);
  flex: 1;
  height: 29px;
  padding: 0 10px;
  border-radius: 5px;
  font-size: 12.5px;
  color: var(--ink-2);
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  cursor: pointer;
  white-space: nowrap;
  min-width: 0;
  transition: background-color var(--ease-fast), color var(--ease-fast);
}
.search-line:hover {
  color: var(--ink);
  background: var(--code-inline);
}

.search-line-lead {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.search-line .icon {
  width: 13.5px;
  height: 13.5px;
}

.search-kbd {
  font-size: 11px;
  line-height: 1;
}

.lang-toggle {
  appearance: none;
  border: 1px solid var(--rule);
  background: transparent;
  height: 29px;
  padding: 0 7px;
  border-radius: 5px;
  font-family: var(--font-mono);
  font-size: 11px;
  line-height: 1;
  color: var(--ink-3);
  display: inline-flex;
  align-items: center;
  gap: 3px;
  cursor: pointer;
  white-space: nowrap;
  flex: none;
  transition: background-color var(--ease-fast), border-color var(--ease-fast), color var(--ease-fast);
}
.lang-toggle:hover {
  background: var(--surface-hover);
  border-color: var(--rule-strong);
  color: var(--ink-2);
}
.lang-opt[data-active="true"] {
  color: var(--ink);
  font-weight: 600;
}
.lang-sep {
  color: var(--ink-3);
  user-select: none;
}

.doc-lang-switcher {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 6px;
  margin: -10px 0 18px;
  font-size: 12px;
  line-height: 1.4;
  color: var(--ink-3);
}
.doc-lang-current {
  color: var(--ink);
  font-weight: 600;
}
.doc-lang-sep {
  color: var(--ink-3);
  user-select: none;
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
  padding: 18px 12px 32px;
  position: sticky;
  top: var(--topbar-h);
  height: calc(100svh - var(--topbar-h));
  overflow-y: auto;
  scrollbar-color: var(--scroll-thumb) transparent;
}

.nav-sec {
  margin-bottom: 15px;
}

.nav-sec-head {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-3);
  padding: 0 10px;
  margin: 0 0 4px;
  letter-spacing: 0.03em;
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
  padding: 4px 10px;
  border-radius: 5px;
  text-decoration: none;
  font-size: 13px;
  line-height: 1.45;
  color: var(--ink-2);
  display: block;
  transition: background-color var(--ease-fast), color var(--ease-fast);
}
.nav-row:hover {
  color: var(--ink);
  background: var(--surface-hover);
}
.nav-row[aria-current="page"] {
  background: var(--code-inline);
  color: var(--ink);
  font-weight: 600;
}

.col-main {
  min-width: 0;
  padding: 40px 56px 104px;
  display: flex;
  justify-content: center;
}

.article {
  width: 100%;
  max-width: 720px;
  min-width: 0;
}

.doc-breadcrumb {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0 0 14px;
  font-size: 12.5px;
  line-height: 1.4;
  color: var(--ink-3);
}
.doc-breadcrumb a {
  color: var(--link);
  text-decoration: none;
  transition: color var(--ease-fast);
}
.doc-breadcrumb a:hover {
  color: var(--link-hover);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.doc-breadcrumb-sep {
  color: var(--ink-3);
  user-select: none;
}

.doc-inline-toc {
  display: none;
  margin: 0 0 22px;
}
.doc-inline-toc-body {
  padding: 8px 14px 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.doc-inline-toc-link {
  display: block;
  padding: 4px 0;
  font-size: 13px;
  line-height: 1.45;
  color: var(--link);
  text-decoration: none;
}
.doc-inline-toc-link.level-3 {
  padding-left: 14px;
}
.doc-inline-toc-link:hover {
  color: var(--link-hover);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.doc-prose {
  overflow-wrap: break-word;
}

.doc-prose > :first-child {
  margin-top: 0;
}

/* ---------- docs/README.md World-Tree Particle Masthead & 3-Column Entry ---------- */
.tree-masthead {
  position: relative;
  overflow: hidden;
  padding: 8px 0 30px;
  margin-bottom: 32px;
  border-bottom: 1px solid var(--rule);
  min-height: 164px;
  display: flex;
  flex-direction: column;
  justify-content: center;
}

.tree-masthead-copy {
  position: relative;
  z-index: 2;
  max-width: 450px;
}

.tree-masthead h1 {
  font-size: 30px;
  font-weight: 650;
  letter-spacing: -0.025em;
  line-height: 1.25;
  margin: 0 0 10px;
  text-wrap: balance;
}

.tree-masthead-copy p {
  margin: 0 0 8px;
  font-size: 14.5px;
  line-height: 1.7;
  color: var(--ink-2);
  text-wrap: pretty;
}

.tree-masthead-copy p:last-child {
  margin-bottom: 0;
}

.tree-art {
  position: absolute;
  right: -28px;
  top: -16px;
  width: 460px;
  height: 196px;
  pointer-events: none;
  z-index: 1;
  color: var(--ink);
  opacity: 0.88;
  mask-image: linear-gradient(to right, transparent 0%, rgba(0, 0, 0, 0.45) 26%, #000 58%);
  -webkit-mask-image: linear-gradient(to right, transparent 0%, rgba(0, 0, 0, 0.45) 26%, #000 58%);
}

@media (prefers-reduced-motion: no-preference) {
  .tree-art .p1 { animation: ygg-d1 5.6s ease-in-out infinite; }
  .tree-art .p2 { animation: ygg-d2 6.8s ease-in-out infinite; animation-delay: -1.7s; }
  .tree-art .p3 { animation: ygg-d3 7.4s ease-in-out infinite; animation-delay: -3.1s; }
  .tree-art .p4 { animation: ygg-d4 6.2s ease-in-out infinite; animation-delay: -0.9s; }
}

@keyframes ygg-d1 {
  0%, 100% { transform: translate(0, 0); opacity: 1; }
  50% { transform: translate(-5px, -5px); opacity: 0.36; }
}
@keyframes ygg-d2 {
  0%, 100% { transform: translate(0, 0); opacity: 1; }
  50% { transform: translate(-8px, -3px); opacity: 0.26; }
}
@keyframes ygg-d3 {
  0%, 100% { transform: translate(0, 0); opacity: 0.9; }
  50% { transform: translate(-6px, -8px); opacity: 0.18; }
}
@keyframes ygg-d4 {
  0%, 100% { transform: translate(0, 0); opacity: 0.85; }
  50% { transform: translate(-10px, -2px); opacity: 0.15; }
}

/* Borderless 3-column entry strip separated solely by 1px vertical rules */
.entry-columns {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  border-bottom: 1px solid var(--rule);
  padding-bottom: 26px;
  margin-bottom: 36px;
}

.entry-col {
  border: 0;
  border-right: 1px solid var(--rule);
  background: transparent;
  padding: 4px 20px;
  text-align: left;
  text-decoration: none !important;
  color: var(--ink);
  display: block;
  transition: opacity var(--ease-fast);
}
.entry-col:first-child { padding-left: 0; }
.entry-col:last-child { border-right: 0; padding-right: 0; }
.entry-col:hover .entry-title {
  text-decoration: underline;
  text-underline-offset: 4px;
}

.entry-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 6px;
}

.entry-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--ink);
}

.entry-arrow {
  font-family: var(--font-mono);
  font-size: 12px;
  color: var(--ink-3);
  transition: transform var(--ease-fast), color var(--ease-fast);
}
.entry-col:hover .entry-arrow {
  color: var(--ink);
  transform: translateX(2px);
}

.entry-desc {
  font-size: 13px;
  line-height: 1.6;
  color: var(--ink-2);
}

/* ---------- Article Typography ---------- */
.doc-prose > h1 {
  font-size: 29px;
  font-weight: 650;
  line-height: 1.28;
  letter-spacing: -0.024em;
  margin: 0 0 12px;
  text-wrap: balance;
}

.doc-prose > h1 + p {
  font-size: 15px;
  color: var(--ink-2);
  margin: 0 0 12px;
  text-wrap: pretty;
}

.doc-prose > h1 + p:not(:has(+ p)) {
  margin-bottom: 30px;
  padding-bottom: 22px;
  border-bottom: 1px solid var(--rule);
}

.doc-prose > h1 + p + p:has(+ h2) {
  color: var(--ink-2);
  margin-bottom: 30px;
  padding-bottom: 22px;
  border-bottom: 1px solid var(--rule);
}

.doc-prose h2 {
  font-size: 19px;
  font-weight: 620;
  line-height: 1.38;
  letter-spacing: -0.012em;
  margin: 42px 0 13px;
  text-wrap: balance;
  scroll-margin-top: calc(var(--topbar-h) + 20px);
}

.doc-prose h3 {
  font-size: 15.5px;
  font-weight: 600;
  line-height: 1.42;
  margin: 28px 0 8px;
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

.doc-prose p,
.doc-prose li {
  text-wrap: pretty;
}

.doc-prose p {
  margin: 0 0 16px;
}

.doc-prose ul,
.doc-prose ol {
  margin: 0 0 18px;
  padding-left: 20px;
}

.doc-prose li {
  margin-bottom: 7px;
}

.doc-prose li > ul,
.doc-prose li > ol {
  margin: 6px 0 4px;
}

.doc-prose a:not(.heading-anchor):not(.entry-col):not(.readme-card-link),
.doc-foot a:not(.pager-link),
.insp-doc-link {
  color: var(--link);
  text-decoration: underline;
  text-decoration-color: var(--link-underline);
  text-underline-offset: 3.5px;
  transition: color var(--ease-fast), text-decoration-color var(--ease-fast);
}
.doc-prose a:not(.heading-anchor):not(.entry-col):not(.readme-card-link):hover,
.doc-foot a:not(.pager-link):hover,
.insp-doc-link:hover {
  color: var(--link-hover);
  text-decoration-color: currentColor;
}

a.ext-link:not(.readme-card-link)::after {
  content: "\\00a0↗";
  font-family: var(--font-mono);
  font-size: 0.78em;
  font-weight: 400;
  display: inline;
  white-space: nowrap;
  text-decoration: none;
}

/* Borderless inline code so Chinese prose flows smoothly */
.doc-prose code {
  font-family: var(--font-mono);
  font-size: 0.86em;
  padding: 2px 5.5px;
  border-radius: 4px;
  background: var(--code-inline);
  color: var(--ink);
}

.doc-prose a code,
.dir-ref-link code {
  color: var(--link);
  background: var(--link-code-bg);
  transition: color var(--ease-fast), background-color var(--ease-fast);
}
.doc-prose a:hover code,
.dir-ref-link:hover code {
  color: var(--link-hover);
  background: var(--link-code-hover);
}

/* Spec drafting dot-grid container (solid 1px border in light & dark) */
.spec-diagram {
  margin: 26px 0 30px;
  border: 1px solid var(--rule);
  border-radius: 6px;
  padding: 22px 24px 14px;
  background-image: radial-gradient(var(--dot) 1px, transparent 1px);
  background-size: 16px 16px;
}

.spec-diagram svg,
.spec-diagram img {
  width: 100%;
  height: auto;
  display: block;
}

.spec-foot {
  margin-top: 14px;
  padding-top: 10px;
  border-top: 1px solid var(--rule);
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12px;
  color: var(--ink-3);
}

.doc-prose .spec-foot a:not(.heading-anchor):not(.entry-col):not(.readme-card-link),
.spec-foot a {
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--link);
  text-decoration: none;
  transition: color var(--ease-fast);
}
.doc-prose .spec-foot a:not(.heading-anchor):not(.entry-col):not(.readme-card-link):hover,
.spec-foot a:hover {
  color: var(--link-hover);
  text-decoration: underline;
  text-decoration-color: currentColor;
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
  border-radius: 6px;
}

/* Swiss horizontal-rule table without gray header slab */
.table-wrapper {
  margin: 12px 0 28px;
  overflow-x: auto;
  max-inline-size: 100%;
}

.table-wrapper table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
  line-height: 1.6;
}

.table-wrapper thead th {
  text-align: left;
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-3);
  padding: 8px 16px 8px 0;
  border-bottom: 1px solid var(--rule-strong);
  white-space: nowrap;
}

.table-wrapper tbody td {
  padding: 11px 16px 11px 0;
  border-bottom: 1px solid var(--rule);
  vertical-align: top;
}

.table-wrapper tbody td:first-child {
  font-weight: 500;
}

.table-wrapper tbody td:first-child a,
.table-wrapper tbody td:first-child code {
  white-space: nowrap;
}

/* Code blocks */
.code-block {
  margin: 16px 0 24px;
  border: 1px solid var(--rule);
  border-radius: 6px;
  background: var(--surface);
  overflow: hidden;
}

.code-block-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 14px;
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
  background: var(--surface-hover);
}
.code-copy.is-copied {
  color: var(--ink);
  font-weight: 500;
}

.code-block pre {
  margin: 0;
  padding: 14px 16px;
  overflow-x: auto;
  max-inline-size: 100%;
  font-family: var(--font-mono);
  font-size: 13px;
  line-height: 1.65;
}

.code-block pre code {
  padding: 0;
  background: none;
  font-size: inherit;
  border-radius: 0;
}

.doc-quote {
  margin: 18px 0;
  padding: 12px 16px;
  border: 1px solid var(--rule);
  border-radius: 6px;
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
  border-radius: 6px;
  background: var(--bg);
  overflow: hidden;
}
.doc-details summary {
  padding: 10px 14px;
  cursor: pointer;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--ink);
  background: var(--surface);
}
.doc-details[open] > summary {
  border-bottom: 1px solid var(--rule);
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
  gap: 3px;
  text-decoration: none !important;
  color: var(--ink);
  border: 1px solid var(--rule);
  border-radius: 6px;
  padding: 12px 16px;
  background: transparent;
  transition: background-color var(--ease-fast), border-color var(--ease-fast);
}
.pager-link:hover {
  background: var(--surface-hover);
  border-color: var(--rule-strong);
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
  color: var(--link);
  text-decoration: none;
  transition: color var(--ease-fast);
}
.pager-link:hover .pager-title {
  color: var(--link-hover);
}

/* Right TOC column (clean outline, no underline rule) */
.col-toc {
  border-left: 1px solid var(--rule);
  padding: 28px 20px 64px;
}

.toc-sticky {
  position: sticky;
  top: 74px;
  max-height: calc(100svh - 96px);
  overflow-y: auto;
  scrollbar-color: var(--scroll-thumb) transparent;
}

.toc-head {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-3);
  margin: 0 0 10px;
}

.outline-toc {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.toc-item {
  display: block;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--ink-3);
  text-decoration: none;
  padding: 4px 0;
  transition: color var(--ease-fast);
}
.toc-item.level-3 {
  padding-left: 11px;
}
.toc-item:hover {
  color: var(--ink-2);
}
.toc-item.active {
  color: var(--ink);
  font-weight: 550;
}

.toc-empty {
  font-size: 12px;
  color: var(--ink-3);
}

/* ---------- Cross-Sectional Architecture Sandbox ---------- */
.grid-sandbox {
  max-width: 1260px;
  margin: 0 auto;
  padding: 32px 36px 96px;
}

.sandbox-subbar {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 12px;
  border-bottom: 1px solid var(--rule);
  padding-bottom: 14px;
  margin-bottom: 28px;
}

.sandbox-tablist {
  display: flex;
  gap: 24px;
}

.subtab-btn {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0 0 14px;
  margin-bottom: -15px;
  font-size: 14.5px;
  color: var(--ink-2);
  cursor: pointer;
  white-space: nowrap;
  border-bottom: 1.5px solid transparent;
  transition: color var(--ease-fast), border-color var(--ease-fast);
}
.subtab-btn:hover {
  color: var(--ink);
}
.subtab-btn[aria-selected="true"] {
  color: var(--ink);
  font-weight: 600;
  border-bottom-color: var(--ink);
}

.sandbox-hint {
  white-space: nowrap;
}

/* Seamless 1px hairline cross-section frame (no nested rounded boxes, no line-clamp) */
.rail-box {
  border: 1px solid var(--rule);
  border-radius: 6px;
  overflow: hidden;
  background: var(--bg);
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
  background: transparent;
  padding: 18px 18px 20px;
  text-align: left;
  cursor: pointer;
  transition: background-color var(--ease-fast), color var(--ease-fast);
}
.rail-step:last-child {
  border-right: 0;
}
.rail-step:hover {
  background: var(--surface-hover);
}
.rail-step.is-related:not([aria-pressed="true"]) {
  background: var(--surface);
}
.rail-step.is-related:not([aria-pressed="true"]) .rail-step-title {
  color: var(--link);
}
.rail-step[aria-pressed="true"] {
  background: var(--solid-bg);
  color: var(--solid-ink);
}

.rail-step-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 7px;
}

.rail-step-title {
  font-size: 14.5px;
  font-weight: 600;
  line-height: 1.35;
}

.rail-step-idx {
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  color: var(--ink-3);
  opacity: 1;
}
.rail-step[aria-pressed="true"] .rail-step-idx {
  color: inherit;
  opacity: 0.78;
}

.rail-step-brief {
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--ink-2);
  opacity: 1;
  display: block;
  text-wrap: pretty;
}
.rail-step[aria-pressed="true"] .rail-step-brief {
  color: inherit;
  opacity: 0.84;
}

.rail-detail {
  display: grid;
  grid-template-columns: 1fr 1.15fr;
}

/* 2x4 seamless crosshair module matrix */
.rail-dirs {
  border-right: 1px solid var(--rule);
  padding: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
}

.dir-cell {
  appearance: none;
  border: 0;
  border-right: 1px solid var(--rule);
  border-bottom: 1px solid var(--rule);
  border-radius: 0;
  background: transparent;
  padding: 16px 18px;
  text-align: left;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 4px;
  transition: background-color var(--ease-fast), color var(--ease-fast);
}
.dir-cell:nth-child(2n) {
  border-right: 0;
}
.dir-cell:nth-last-child(-n+2) {
  border-bottom: 0;
}
.dir-cell:hover {
  background: var(--surface-hover);
}
.dir-cell.is-related:not([aria-pressed="true"]) {
  background: var(--surface);
}
.dir-cell.is-related:not([aria-pressed="true"]) .dir-cell-name {
  color: var(--link);
}
.dir-cell[aria-pressed="true"] {
  background: var(--solid-bg);
  color: var(--solid-ink);
}
.dir-cell[aria-pressed="true"] .mono,
.dir-cell[aria-pressed="true"] .dir-cell-desc {
  color: inherit;
  opacity: 0.78;
}

.dir-cell-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
}

.dir-cell-name {
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 600;
}

.dir-cell-tag {
  white-space: nowrap;
}

.dir-cell-desc {
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--ink-2);
  text-wrap: pretty;
}

.rail-insp {
  padding: 28px 32px;
  min-width: 0;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.insp-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
  margin-bottom: 10px;
}

.insp-title {
  margin: 0;
  font-size: 21px;
  font-weight: 650;
  letter-spacing: -0.015em;
}
.insp-title code {
  font-family: var(--font-mono);
  font-size: 19px;
}

.insp-badge {
  white-space: nowrap;
  flex: none;
}

.insp-summary {
  margin: 0 0 22px;
  color: var(--ink-2);
  font-size: 14px;
  line-height: 1.7;
}

.insp-row {
  padding: 12px 0;
  border-top: 1px solid var(--rule);
  font-size: 13.5px;
}

.insp-row-label {
  display: block;
  font-size: 11.5px;
  color: var(--ink-3);
  margin-bottom: 3px;
}

.insp-row code {
  font-family: var(--font-mono);
  font-size: 12.2px;
  padding: 2px 5.5px;
  border-radius: 4px;
  background: var(--code-inline);
  word-break: break-word;
}

.pre-box {
  margin: 6px 0 0;
  border: 1px solid var(--rule);
  border-radius: 5px;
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

.insp-rel-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 4px;
}

.insp-rel-btn {
  appearance: none;
  border: 1px solid var(--rule);
  background: var(--surface);
  color: var(--link);
  border-radius: 4px;
  padding: 3px 9px;
  font-size: 12px;
  line-height: 1.4;
  cursor: pointer;
  transition: background-color var(--ease-fast), border-color var(--ease-fast), color var(--ease-fast);
}
.insp-rel-btn:hover {
  background: var(--surface-hover);
  border-color: var(--rule-strong);
  color: var(--link-hover);
}
.insp-rel-btn code {
  font-family: var(--font-mono);
  font-size: 11.5px;
  padding: 0;
  background: none;
  color: inherit;
}

/* ---------- 4-Column Swiss Directory Tables (Commands & Skills) ---------- */
.filter-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 22px;
}

.filter-btn {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 4px 11px;
  border-radius: 5px;
  font-size: 13px;
  color: var(--ink-2);
  cursor: pointer;
  transition: background-color var(--ease-fast), color var(--ease-fast);
}
.filter-btn:hover {
  color: var(--ink);
  background: var(--surface-hover);
}
.filter-btn[aria-pressed="true"] {
  background: var(--solid-bg);
  color: var(--solid-ink);
  font-weight: 500;
}

.matrix-section {
  margin-bottom: 32px;
}

.directory-section-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-2);
  margin: 28px 0 8px;
}

.dir-table-wrap {
  container-type: inline-size;
  max-inline-size: 100%;
}

.dir-table {
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;
}

.dir-table thead th {
  text-align: left;
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-3);
  padding: 8px 20px 8px 0;
  border-bottom: 1px solid var(--rule-strong);
  white-space: nowrap;
}

.dir-table thead th:last-child {
  text-align: right;
  padding-right: 0;
}

.dir-table tr.is-linked {
  background: var(--surface);
}

.dir-table td {
  padding: 13px 20px 13px 0;
  border-bottom: 1px solid var(--rule);
  font-size: 13.5px;
  vertical-align: top;
  text-wrap: pretty;
  overflow-wrap: break-word;
}

.dir-cmd {
  font-family: var(--font-mono);
  font-weight: 600;
  font-size: 13.5px;
  width: 34%;
}

.dir-cmd code {
  font-family: inherit;
  font-size: inherit;
  font-weight: inherit;
  background: none;
  padding: 0;
}

.dir-usage {
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.55;
  color: var(--ink-3);
  display: block;
  margin-top: 3px;
  font-weight: 400;
  overflow-wrap: anywhere;
}

.dir-desc {
  width: 38%;
  line-height: 1.65;
}

.dir-skills {
  font-size: 12.5px;
  line-height: 1.6;
  color: var(--ink-2);
  width: 20%;
}

.dir-ref-list {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 6px;
  align-items: baseline;
}

.dir-ref-btn,
.dir-ref-link {
  appearance: none;
  border: 0;
  background: transparent;
  padding: 0;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--link);
  cursor: pointer;
  text-decoration: underline;
  text-decoration-color: var(--link-underline);
  text-underline-offset: 3px;
  transition: color var(--ease-fast), text-decoration-color var(--ease-fast);
}
.dir-ref-btn:hover,
.dir-ref-link:hover {
  color: var(--link-hover);
  text-decoration-color: currentColor;
}
.dir-ref-link code {
  font-family: var(--font-mono);
  font-size: 12px;
  padding: 1px 5px;
  border-radius: 4px;
}

.dir-ref-sep {
  color: var(--ink-3);
  user-select: none;
}

.dir-go {
  text-align: right;
  padding-right: 0 !important;
  width: 8%;
  white-space: nowrap;
  font-family: var(--font-mono);
  font-size: 12px;
}

.dir-go-stack {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}

.dir-go a {
  color: var(--link);
  text-decoration: none;
  transition: color var(--ease-fast);
}
.dir-go a:hover {
  color: var(--link-hover);
  text-decoration: underline;
  text-underline-offset: 3px;
}

@container (width < 680px) {
  .dir-table {
    border-top: 1px solid var(--rule-strong);
  }
  .dir-table,
  .dir-table tbody,
  .dir-table tr,
  .dir-table td {
    display: block;
    width: auto;
  }
  .dir-table thead {
    display: none;
  }
  .dir-table tr {
    padding: 12px 0;
    border-bottom: 1px solid var(--rule);
  }
  .dir-table td {
    padding: 3px 0;
    border-bottom: 0;
  }
  .dir-table td.dir-go {
    text-align: left;
    padding-top: 6px;
  }
  .dir-go-stack {
    flex-direction: row;
    gap: 14px;
    align-items: center;
  }
  .dir-table td.dir-skills::before {
    content: "关联技能：";
    color: var(--ink-3);
    font-size: 11.5px;
  }
  .dir-table.dir-table-skills td.dir-skills::before {
    content: "关联命令：";
  }
  html[lang="en"] .dir-table td.dir-skills::before {
    content: "Skills: ";
  }
  html[lang="en"] .dir-table.dir-table-skills td.dir-skills::before {
    content: "Commands: ";
  }
}

/* ---------- Modal Search Dialog (closedby="any") ---------- */
.search-dialog {
  width: min(580px, calc(100vw - 24px));
  max-height: min(76svh, 580px);
  padding: 0;
  border: 1px solid var(--rule-strong);
  border-radius: 8px;
  background: var(--bg);
  color: var(--ink);
  overflow: hidden;
  margin-top: min(10vh, 72px);
  box-shadow: 0 20px 56px rgba(0, 0, 0, 0.20);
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
  backdrop-filter: blur(2px);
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
  gap: 10px;
  padding: 10px 14px;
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
  border-radius: 5px;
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
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--code-inline);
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
  font-size: 11px;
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
  .ver-badge {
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
  #nav-drawer-open:not([hidden]),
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
  .doc-inline-toc:not([hidden]) {
    display: block;
  }
  .col-main {
    padding: 26px 22px 72px;
  }
  .grid-sandbox {
    padding: 22px 18px 72px;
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
    padding: 22px 20px;
  }
}

@media (max-width: 720px) {
  .search-line-text,
  .search-kbd,
  .sandbox-hint {
    display: none;
  }
  .search-line {
    flex: none;
    width: 29px;
    padding: 0;
    justify-content: center;
    background: transparent;
  }
  .tree-masthead {
    min-height: 132px;
    padding: 4px 0 24px;
    margin-bottom: 24px;
  }
  .tree-masthead h1 {
    font-size: 25px;
  }
  .tree-art {
    width: 300px;
    height: 140px;
    right: -46px;
    top: -6px;
    opacity: 0.24;
  }
  .entry-columns {
    grid-template-columns: minmax(0, 1fr);
    padding-bottom: 8px;
    margin-bottom: 28px;
  }
  .entry-col {
    border-right: 0;
    border-bottom: 1px solid var(--rule);
    padding: 12px 0;
  }
  .entry-col:last-child {
    border-bottom: 0;
  }
  .spec-diagram {
    padding: 14px 12px 10px;
  }
  .doc-pager {
    grid-template-columns: minmax(0, 1fr);
  }
  .pager-link.is-next {
    grid-column: 1;
    text-align: left;
  }
  .doc-prose > h1 {
    font-size: 24px;
  }
  .doc-prose h2 {
    font-size: 17.5px;
  }
}

@media (max-width: 520px) {
  .topbar-brand {
    gap: 6px;
    padding: 0 8px 0 10px;
  }
  .brand-link {
    gap: 7px;
    font-size: 13.5px;
  }
  .topbar-mid {
    padding: 0 4px;
  }
  .grid-tabs {
    gap: 14px;
  }
  .grid-tab {
    font-size: 12.5px;
  }
  .topbar-right {
    padding: 0 10px 0 4px;
    gap: 2px;
  }
  .lang-toggle {
    padding: 0 6px;
    font-size: 10.5px;
  }
  .lang-toggle .lang-sep {
    display: none;
  }
  .lang-toggle .lang-opt[data-active="true"] {
    display: none;
  }
  .rail-dirs {
    grid-template-columns: minmax(0, 1fr);
  }
  .dir-cell {
    border-right: 0;
  }
  .dir-cell:nth-last-child(-n+2) {
    border-bottom: 1px solid var(--rule);
  }
  .dir-cell:last-child {
    border-bottom: 0;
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

  var LOCALES = DATA.locales || {};
  var DOC_PAIRS = DATA.docPairs || {};
  var STORAGE_KEY = 'ygg-docs-theme';
  var LANG_STORAGE_KEY = 'ygg-docs-lang';
  var isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
  var colorSchemeMeta = document.querySelector('meta[name="color-scheme"]');
  var mediaDark = window.matchMedia('(prefers-color-scheme: dark)');

  var UI_TEXT = {
    zh: {
      htmlLang: 'zh-CN',
      pageTitle: DATA.meta.title + ' 文档',
      skipLink: '跳至正文',
      openNav: '打开文档目录',
      closeNav: '关闭目录',
      drawerTitle: '文档目录',
      drawerNavAria: '移动章节导航',
      primaryTabsAria: '主视图',
      modeRead: '文档阅读',
      modeSandbox: '架构沙盘',
      searchAria: '搜索文档',
      searchLineText: '搜索…',
      searchPlaceholder: '搜索文档、章节、命令或关键词…',
      searchClose: '关闭搜索',
      searchResultsAria: '搜索结果',
      searchFooter: '<span><kbd>↑</kbd><kbd>↓</kbd> 选择</span><span><kbd>Enter</kbd> 打开</span><span><kbd>Esc</kbd> 关闭</span>',
      searchEmpty: '未找到匹配内容，请更换关键词。',
      kindDoc: '文档',
      kindCmd: '命令',
      kindSkill: '技能',
      kindSection: '章节',
      switchToLight: '切换至亮色',
      switchToDark: '切换至暗色',
      langSwitchAria: 'Switch to English',
      repoLabel: '代码仓库',
      readViewAria: '文档阅读',
      readNavAria: '章节导航',
      breadcrumbAria: '当前位置',
      breadcrumbHome: '文档总览',
      tocHead: '本页目录',
      tocNavAria: '本页章节',
      tocEmpty: '无二级小节',
      pagerAria: '前后篇导航',
      pagerPrev: '← 上一篇',
      pagerNext: '下一篇 →',
      charCount: function (n) { return n + ' 字'; },
      copy: '复制',
      copied: '已复制',
      sandboxAria: '架构沙盘',
      sandboxTabsAria: '沙盘视图',
      tabWorkspace: '作品与路由',
      tabMatrix: '命令与技能',
      hintWorkspace: '点击工序或目录模块查看读写契约',
      hintMatrix: '按创作板块筛选命令与官方技能',
      matrixFiltersAria: '板块筛选',
      filterAll: '全部',
      cmdHeading: '命令行工具',
      skillHeading: function (tag, boardLabel) {
        return '官方技能集（yggdrasill-skills ' + tag + (boardLabel ? ' · ' + boardLabel : '') + '）';
      },
      thCmdName: '命令',
      thCmdDesc: '职责说明',
      thCmdSkills: '关联技能',
      thCmdRef: '参考',
      thSkillName: '技能',
      thSkillDesc: '职责说明',
      thSkillCmds: '关联命令',
      thSkillEntry: '入口',
      refLink: '参考 →',
      guideLink: '指南 →',
      repoLinkText: '仓库 ↗',
      collabFlow: '协作流程',
      viewGuideAria: function (label) { return '查看指南章节：' + label; },
      viewSkillAria: function (id) { return '查看技能仓库：' + id; },
      inspSteps: '参与路由工序',
      inspModules: '关联目录模块',
      inspStruct: '结构速览',
      inspIO: '关键文件与数据流',
      inspClient: '客户端位置',
      inspCli: '命令行入口',
      inspDocs: '规范文档',
      inspStepBadge: function (step, total) { return '路由工序 ' + step + ' / ' + total; },
      fallbackDir: '目录',
      fallbackFile: '文件',
      homeDocId: 'docs/README.md',
      entryColumns: [
        {
          title: '软件介绍',
          desc: '了解跨平台工作台界面、写作与扮演协同、可视化视图和 AI 助手',
          href: makeHash({doc: 'docs/软件介绍.md'}),
        },
        {
          title: '快速上手',
          desc: '下载客户端并连接模型，完成第一轮创作',
          href: makeHash({doc: 'docs/快速上手.md'}),
        },
        {
          title: '架构沙盘',
          desc: '查看作品目录模块、五步路由工序与命令技能名录',
          href: '#view=sandbox',
        },
      ],
    },
    en: {
      htmlLang: 'en',
      pageTitle: DATA.meta.title + ' Docs',
      skipLink: 'Skip to content',
      openNav: 'Open documentation navigation',
      closeNav: 'Close navigation',
      drawerTitle: 'Documentation',
      drawerNavAria: 'Mobile section navigation',
      primaryTabsAria: 'Primary views',
      modeRead: 'Docs',
      modeSandbox: 'Sandbox',
      searchAria: 'Search documentation',
      searchLineText: 'Search…',
      searchPlaceholder: 'Search docs, sections, commands, or skills…',
      searchClose: 'Close search',
      searchResultsAria: 'Search results',
      searchFooter: '<span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span><span><kbd>Enter</kbd> Open</span><span><kbd>Esc</kbd> Close</span>',
      searchEmpty: 'No matching results found. Try another keyword.',
      kindDoc: 'Doc',
      kindCmd: 'Command',
      kindSkill: 'Skill',
      kindSection: 'Section',
      switchToLight: 'Switch to light theme',
      switchToDark: 'Switch to dark theme',
      langSwitchAria: '切换至简体中文',
      repoLabel: 'Repository',
      readViewAria: 'Documentation reader',
      readNavAria: 'Documentation navigation',
      breadcrumbAria: 'Breadcrumb',
      breadcrumbHome: 'Documentation',
      tocHead: 'On this page',
      tocNavAria: 'Page sections',
      tocEmpty: 'No subsections',
      pagerAria: 'Previous and next pages',
      pagerPrev: '← Previous',
      pagerNext: 'Next →',
      charCount: function (n) { return n + ' chars'; },
      copy: 'Copy',
      copied: 'Copied',
      sandboxAria: 'Architecture Sandbox',
      sandboxTabsAria: 'Sandbox views',
      tabWorkspace: 'Project & Routing',
      tabMatrix: 'Commands & Skills',
      hintWorkspace: 'Select a pipeline step or module to inspect contracts',
      hintMatrix: 'Filter commands and official skills by workflow area',
      matrixFiltersAria: 'Area filter',
      filterAll: 'All',
      cmdHeading: 'CLI Commands',
      skillHeading: function (tag, boardLabel) {
        return 'Official Skills (yggdrasill-skills ' + tag + (boardLabel ? ' · ' + boardLabel : '') + ')';
      },
      thCmdName: 'Command',
      thCmdDesc: 'Description',
      thCmdSkills: 'Skills',
      thCmdRef: 'Reference',
      thSkillName: 'Skill',
      thSkillDesc: 'Description',
      thSkillCmds: 'Commands',
      thSkillEntry: 'Links',
      refLink: 'Ref →',
      guideLink: 'Guide →',
      repoLinkText: 'Repo ↗',
      collabFlow: 'Workflow',
      viewGuideAria: function (label) { return 'Open guide section: ' + label; },
      viewSkillAria: function (id) { return 'Open skill repository: ' + id; },
      inspSteps: 'Routing steps',
      inspModules: 'Related modules',
      inspStruct: 'Layout',
      inspIO: 'Inputs and outputs',
      inspClient: 'Client location',
      inspCli: 'CLI entry',
      inspDocs: 'Reference docs',
      inspStepBadge: function (step, total) { return 'Step ' + step + ' / ' + total; },
      fallbackDir: 'Dir',
      fallbackFile: 'File',
      homeDocId: 'docs/en/README.md',
      entryColumns: [
        {
          title: 'Product Overview',
          desc: 'Explore the cross-platform workbench, Writing and Roleplay sync, visual views, and AI assistant',
          href: makeHash({doc: 'docs/en/overview.md'}),
        },
        {
          title: 'Quickstart',
          desc: 'Download the client, connect a model, and finish your first session',
          href: makeHash({doc: 'docs/en/quickstart.md'}),
        },
        {
          title: 'Architecture Sandbox',
          desc: 'Inspect project modules, the five-step routing pipeline, and the command and skill directory',
          href: '#lang=en&view=sandbox',
        },
      ],
    },
  };

  function buildLocaleIndex(lang) {
    var src = LOCALES[lang] || DATA;
    var docsById = new Map();
    src.docs.forEach(function (d) { docsById.set(d.id, d); });
    var groupsById = new Map();
    src.groups.forEach(function (g) { groupsById.set(g.id, g); });
    var boardsById = new Map();
    src.skillBoards.forEach(function (b) { boardsById.set(b.id, b); });
    var cmdsById = new Map();
    src.commands.forEach(function (c) { cmdsById.set(c.id, c); });
    var skillsById = new Map();
    src.skills.forEach(function (s) { skillsById.set(s.id, s); });
    return {
      data: src,
      docById: docsById,
      groupById: groupsById,
      boardById: boardsById,
      cmdById: cmdsById,
      skillById: skillsById,
    };
  }

  var localeIndex = {
    zh: buildLocaleIndex('zh'),
    en: buildLocaleIndex('en'),
  };

  function detectPreferredLang(langParam) {
    if (langParam === 'zh' || langParam === 'en') return langParam;
    try {
      var saved = localStorage.getItem(LANG_STORAGE_KEY);
      if (saved === 'zh' || saved === 'en') return saved;
    } catch (e) {}
    var navLang = (navigator.language || (navigator.languages && navigator.languages[0]) || '').toLowerCase();
    if (navLang.indexOf('zh') === 0) return 'zh';
    return navLang ? 'en' : 'zh';
  }

  function resolveDocLang(docId, langParam) {
    var inZh = localeIndex.zh.docById.has(docId);
    var inEn = localeIndex.en.docById.has(docId);
    if (inZh && !inEn) return 'zh';
    if (inEn && !inZh) return 'en';
    return detectPreferredLang(langParam);
  }

  function currentLocale() {
    return localeIndex[state.lang] || localeIndex.zh;
  }

  function t() {
    return UI_TEXT[state.lang] || UI_TEXT.zh;
  }

  function defaultDocFor(lang) {
    var loc = localeIndex[lang] || localeIndex.zh;
    var home = (UI_TEXT[lang] || UI_TEXT.zh).homeDocId;
    return loc.docById.has(home) ? home : loc.data.docs[0].id;
  }

  var initialLang = detectPreferredLang(new URLSearchParams(location.hash ? location.hash.slice(1) : '').get('lang'));
  var state = {
    lang: initialLang,
    renderedLang: '',
    mode: 'read',
    subview: 'workspace',
    docId: defaultDocFor(initialLang),
    sandboxTarget: {kind: 'step', id: localeIndex.zh.data.routingSteps[0].id},
    matrixBoard: 'all',
    matrixHighlight: null,
    searchIndex: -1,
    searchResults: [],
  };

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

  /* ---------- Two-State Theme Toggle ---------- */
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
    var text = t();
    var label = isCurrentlyDark() ? text.switchToLight : text.switchToDark;
    btn.setAttribute('aria-label', label);
    btn.title = label;
  }

  function applyLanguageChrome(lang) {
    var changed = state.renderedLang !== lang;
    state.lang = lang;
    var text = t();
    document.documentElement.lang = text.htmlLang;
    document.title = text.pageTitle;

    var setText = function (sel, val) { var el = qs(sel); if (el) el.textContent = val; };
    var setAttr = function (sel, attr, val) { var el = qs(sel); if (el) el.setAttribute(attr, val); };

    setText('#skip-link', text.skipLink);
    setAttr('#nav-drawer-open', 'aria-label', text.openNav);
    setAttr('#nav-drawer-close', 'aria-label', text.closeNav);
    setText('#drawer-title', text.drawerTitle);
    setAttr('#drawer-nav-body', 'aria-label', text.drawerNavAria);
    setAttr('#brand-home', 'href', makeHash({doc: defaultDocFor(lang)}));
    setAttr('#primary-tabs', 'aria-label', text.primaryTabsAria);
    setText('#tab-mode-read', text.modeRead);
    setText('#tab-mode-sandbox', text.modeSandbox);
    setAttr('#search-open-btn', 'aria-label', text.searchAria);
    setText('#search-line-text', text.searchLineText);
    setText('#search-dialog-title', text.searchAria);
    setAttr('#search-input', 'placeholder', text.searchPlaceholder);
    setAttr('#search-close-btn', 'aria-label', text.searchClose);
    setAttr('#search-results', 'aria-label', text.searchResultsAria);
    var footer = qs('#search-footer');
    if (footer) footer.innerHTML = text.searchFooter;
    setAttr('#repo-link', 'title', text.repoLabel);
    setAttr('#repo-link', 'aria-label', text.repoLabel);
    setAttr('#read-view', 'aria-label', text.readViewAria);
    setAttr('#read-nav', 'aria-label', text.readNavAria);
    setAttr('#doc-breadcrumb', 'aria-label', text.breadcrumbAria);
    setText('#inline-toc-summary', text.tocHead);
    setText('#toc-head', text.tocHead);
    setAttr('#read-outline', 'aria-label', text.tocHead);
    setAttr('#outline-toc', 'aria-label', text.tocNavAria);
    setAttr('#doc-pager', 'aria-label', text.pagerAria);
    setAttr('#sandbox-view', 'aria-label', text.sandboxAria);
    setAttr('#sandbox-tablist', 'aria-label', text.sandboxTabsAria);
    setText('#tab-workspace', text.tabWorkspace);
    setText('#tab-matrix', text.tabMatrix);
    setAttr('#matrix-filters', 'aria-label', text.matrixFiltersAria);
    setText('#th-cmd-name', text.thCmdName);
    setText('#th-cmd-desc', text.thCmdDesc);
    setText('#th-cmd-skills', text.thCmdSkills);
    setText('#th-cmd-ref', text.thCmdRef);
    setText('#th-skill-name', text.thSkillName);
    setText('#th-skill-desc', text.thSkillDesc);
    setText('#th-skill-cmds', text.thSkillCmds);
    setText('#th-skill-entry', text.thSkillEntry);

    var langBtn = qs('#lang-toggle-btn');
    if (langBtn) {
      langBtn.setAttribute('aria-label', text.langSwitchAria);
      langBtn.title = text.langSwitchAria;
      qsa('[data-lang-opt]', langBtn).forEach(function (opt) {
        if (opt.getAttribute('data-lang-opt') === lang) opt.setAttribute('data-active', 'true');
        else opt.removeAttribute('data-active');
      });
    }

    syncThemeButton();
    if (changed) {
      state.renderedLang = lang;
      renderSandboxOnce();
      renderMatrixOnce();
    }
  }

  function toggleLanguage() {
    var nextLang = state.lang === 'zh' ? 'en' : 'zh';
    try {
      localStorage.setItem(LANG_STORAGE_KEY, nextLang);
    } catch (e) {}

    if (state.mode === 'read') {
      var targetDoc = DOC_PAIRS[state.docId] || defaultDocFor(nextLang);
      if (targetDoc === state.docId) {
        navigateHash(makeHash({doc: targetDoc, lang: nextLang}));
      } else {
        navigateHash(makeHash({doc: targetDoc}));
      }
      return;
    }

    var params = {lang: nextLang, view: 'sandbox', sub: state.subview};
    if (state.sandboxTarget.kind === 'step') params.step = state.sandboxTarget.id;
    else if (state.sandboxTarget.kind === 'module') params.focus = state.sandboxTarget.id;
    if (state.matrixBoard && state.matrixBoard !== 'all') params.board = state.matrixBoard;
    navigateHash(makeHash(params));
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

    var hintEl = qs('#sandbox-hint');
    if (hintEl) {
      var text = t();
      hintEl.textContent = state.subview === 'workspace' ? text.hintWorkspace : text.hintMatrix;
    }
  }

  /* ---------- Reading Mode ---------- */
  function buildNavHtml(activeDocId) {
    var loc = currentLocale();
    return loc.data.groups.map(function (group) {
      var items = group.docIds.map(function (id) {
        var d = loc.docById.get(id);
        var current = id === activeDocId ? ' aria-current="page"' : '';
        return '<li><a class="nav-row" href="' + esc(makeHash({doc: id})) + '"' + current + '>' +
          esc(d.navLabel || d.shortTitle) + '</a></li>';
      }).join('');
      return '<div class="nav-sec">' +
        '<p class="nav-sec-head">' + esc(group.label) + '</p>' +
        '<ul class="nav-list">' + items + '</ul></div>';
    }).join('');
  }

  function buildReadmeEntryColumnsHtml() {
    var cols = t().entryColumns;
    return '<div class="entry-columns">' + cols.map(function (c) {
      return '<a class="entry-col" href="' + esc(c.href) + '">' +
        '<div class="entry-head"><span class="entry-title">' + esc(c.title) + '</span><span class="entry-arrow">→</span></div>' +
        '<div class="entry-desc">' + esc(c.desc) + '</div>' +
      '</a>';
    }).join('') + '</div>';
  }

  function decorateReadmeHtml(rawHtml) {
    var firstH2 = rawHtml.indexOf('<h2');
    var intro = firstH2 !== -1 ? rawHtml.slice(0, firstH2) : rawHtml;
    var rest = firstH2 !== -1 ? rawHtml.slice(firstH2) : '';
    var treeSvg = DATA.meta && DATA.meta.heroTreeSvg
      ? '<svg class="tree-art" viewBox="300 10 520 300" aria-hidden="true">' + DATA.meta.heroTreeSvg + '</svg>'
      : '';
    return '<div class="tree-masthead"><div class="tree-masthead-copy">' + intro + '</div>' + treeSvg + '</div>' +
      buildReadmeEntryColumnsHtml() + rest;
  }

  var tocHeadingEls = [];
  var tocActiveSlug = '';
  var tocRaf = 0;

  function revealActiveNav(container) {
    if (!container) return;
    var active = qs('.nav-row[aria-current="page"]', container);
    if (!active) return;
    var cRect = container.getBoundingClientRect();
    var aRect = active.getBoundingClientRect();
    if (cRect.height <= 0) return;
    if (aRect.top < cRect.top || aRect.bottom > cRect.bottom) {
      active.scrollIntoView({block: 'nearest'});
    }
  }

  function setActiveTocItem(slug) {
    if (!slug || slug === tocActiveSlug) return;
    tocActiveSlug = slug;
    var tocHost = qs('#outline-toc');
    if (!tocHost) return;
    var activeEl = null;
    qsa('.toc-item', tocHost).forEach(function (a) {
      var match = a.getAttribute('data-toc-slug') === slug;
      a.classList.toggle('active', match);
      if (match) activeEl = a;
    });
    if (activeEl) {
      var stickyBox = activeEl.closest('.toc-sticky');
      if (stickyBox && stickyBox.scrollHeight > stickyBox.clientHeight) {
        var bRect = stickyBox.getBoundingClientRect();
        var iRect = activeEl.getBoundingClientRect();
        if (iRect.top < bRect.top + 8) {
          stickyBox.scrollTop = Math.max(0, stickyBox.scrollTop - (bRect.top + 8 - iRect.top));
        } else if (iRect.bottom > bRect.bottom - 8) {
          stickyBox.scrollTop += (iRect.bottom - (bRect.bottom - 8));
        }
      }
    }
  }

  function syncActiveToc() {
    tocRaf = 0;
    if (state.mode !== 'read' || !tocHeadingEls.length) return;
    var scrollY = window.scrollY || window.pageYOffset || 0;
    var docHeight = document.documentElement.scrollHeight;
    var nextSlug = tocHeadingEls[0].getAttribute('id');
    if (scrollY <= 4) {
      nextSlug = tocHeadingEls[0].getAttribute('id');
    } else if (docHeight - (scrollY + window.innerHeight) <= 24) {
      nextSlug = tocHeadingEls[tocHeadingEls.length - 1].getAttribute('id');
    } else {
      var threshold = 104;
      for (var i = 0; i < tocHeadingEls.length; i++) {
        if (tocHeadingEls[i].getBoundingClientRect().top <= threshold) {
          nextSlug = tocHeadingEls[i].getAttribute('id');
        } else {
          break;
        }
      }
    }
    setActiveTocItem(nextSlug);
  }

  function scheduleTocSync() {
    if (tocRaf) return;
    tocRaf = requestAnimationFrame(syncActiveToc);
  }

  function renderReadDoc(docId, anchor) {
    var loc = currentLocale();
    var text = t();
    var homeId = defaultDocFor(state.lang);
    var doc = loc.docById.get(docId) || loc.docById.get(homeId) || loc.data.docs[0];
    state.docId = doc.id;

    var navEl = qs('#read-nav');
    var prevNavScroll = navEl ? navEl.scrollTop : 0;
    var navHtml = buildNavHtml(doc.id);
    navEl.innerHTML = navHtml;
    navEl.scrollTop = prevNavScroll;
    revealActiveNav(navEl);
    qs('#drawer-nav-body').innerHTML = navHtml;

    var group = loc.groupById.get(doc.group);
    var breadcrumbEl = qs('#doc-breadcrumb');
    if (breadcrumbEl) {
      if (doc.id === homeId) {
        breadcrumbEl.hidden = true;
        breadcrumbEl.innerHTML = '';
      } else {
        breadcrumbEl.hidden = false;
        breadcrumbEl.innerHTML =
          '<a href="' + esc(makeHash({doc: homeId})) + '">' + esc(text.breadcrumbHome) + '</a>' +
          '<span class="doc-breadcrumb-sep" aria-hidden="true">/</span>' +
          '<span>' + esc(group ? group.label : '') + '</span>';
      }
    }

    var prose = qs('#doc-prose');
    var isHome = doc.id === 'docs/README.md' || doc.id === 'docs/en/README.md';
    var html = isHome ? decorateReadmeHtml(doc.html) : doc.html;
    prose.innerHTML = html;
    syncThemePictures(prose);

    qsa('[data-copy-code]', prose).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var block = btn.closest('.code-block');
        var code = block ? qs('pre code', block) : null;
        if (!code) return;
        var codeText = code.textContent || '';
        function done() {
          btn.textContent = text.copied;
          btn.classList.add('is-copied');
          setTimeout(function () {
            btn.textContent = text.copy;
            btn.classList.remove('is-copied');
          }, 1600);
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(codeText).then(done).catch(function () { fallbackCopy(codeText, done); });
        } else {
          fallbackCopy(codeText, done);
        }
      });
    });

    qs('#doc-foot-meta').innerHTML =
      '<span>' + esc(group ? group.label : '') + ' · ' + esc(doc.id) + '</span>' +
      '<span>' + esc(text.charCount(doc.charCount)) + '</span>';

    var idx = doc.order;
    var prev = idx > 0 ? loc.data.docs[idx - 1] : null;
    var next = idx + 1 < loc.data.docs.length ? loc.data.docs[idx + 1] : null;
    var pager = '';
    if (prev) {
      pager += '<a class="pager-link" href="' + esc(makeHash({doc: prev.id})) + '"><span class="pager-dir">' + esc(text.pagerPrev) + '</span><span class="pager-title">' + esc(prev.shortTitle) + '</span></a>';
    }
    if (next) {
      pager += '<a class="pager-link is-next" href="' + esc(makeHash({doc: next.id})) + '"><span class="pager-dir">' + esc(text.pagerNext) + '</span><span class="pager-title">' + esc(next.shortTitle) + '</span></a>';
    }
    qs('#doc-pager').innerHTML = pager;

    var tocHost = qs('#outline-toc');
    var tocHeadings = doc.headings.filter(function (h) { return h.level === 2 || h.level === 3; });
    tocActiveSlug = '';
    if (tocHeadings.length === 0) {
      tocHost.innerHTML = '<span class="toc-empty">' + esc(text.tocEmpty) + '</span>';
      tocHeadingEls = [];
    } else {
      tocHost.innerHTML = tocHeadings.map(function (h, i) {
        var activeCls = i === 0 ? ' active' : '';
        return '<a class="toc-item level-' + h.level + activeCls + '" data-toc-slug="' + esc(h.slug) + '" href="' + esc(makeHash({doc: doc.id, sec: h.slug})) + '">' + esc(h.text) + '</a>';
      }).join('');
      tocActiveSlug = tocHeadings[0].slug;
      tocHeadingEls = qsa('h2[id], h3[id]', prose);
    }

    var inlineToc = qs('#doc-inline-toc');
    var inlineTocBody = qs('#doc-inline-toc-body');
    if (inlineToc && inlineTocBody) {
      if (!isHome && tocHeadings.length >= 2) {
        inlineToc.hidden = false;
        inlineToc.open = false;
        inlineTocBody.innerHTML = tocHeadings.map(function (h) {
          return '<a class="doc-inline-toc-link level-' + h.level + '" data-toc-slug="' + esc(h.slug) + '" href="' + esc(makeHash({doc: doc.id, sec: h.slug})) + '">' + esc(h.text) + '</a>';
        }).join('');
        qsa('a', inlineTocBody).forEach(function (link) {
          link.addEventListener('click', function () {
            inlineToc.open = false;
          });
        });
      } else {
        inlineToc.hidden = true;
        inlineToc.open = false;
        inlineTocBody.innerHTML = '';
      }
    }

    if (anchor) {
      scrollToHeading(anchor, true);
    } else {
      window.scrollTo({top: 0, behavior: 'auto'});
      scheduleTocSync();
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
      setActiveTocItem(anchor);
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
    var loc = currentLocale();
    var text = t();
    var stepsHost = qs('#rail-steps');
    stepsHost.innerHTML = loc.data.routingSteps.map(function (st) {
      return '<button type="button" class="rail-step" data-sandbox-kind="step" data-sandbox-id="' + esc(st.id) + '" aria-pressed="false">' +
        '<div class="rail-step-head"><span class="rail-step-title">' + esc(st.name) + '</span><span class="rail-step-idx">' + esc(st.step) + '</span></div>' +
        '<span class="rail-step-brief">' + esc(st.brief || st.summary) + '</span>' +
      '</button>';
    }).join('');

    var dirsHost = qs('#rail-dirs');
    dirsHost.innerHTML = loc.data.sandboxModules.map(function (mod) {
      var tagText = mod.tag || (mod.kind === 'dir' ? text.fallbackDir : text.fallbackFile);
      return '<button type="button" class="dir-cell" data-sandbox-kind="module" data-sandbox-id="' + esc(mod.id) + '" aria-pressed="false">' +
        '<div class="dir-cell-head"><span class="dir-cell-name">' + esc(mod.name) + '</span><span class="mono dir-cell-tag">' + esc(tagText) + '</span></div>' +
        '<span class="dir-cell-desc">' + esc(mod.brief || mod.summary) + '</span>' +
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
    var loc = currentLocale();
    var text = t();
    qsa('[data-sandbox-id]').forEach(function (btn) {
      var active = btn.getAttribute('data-sandbox-kind') === state.sandboxTarget.kind &&
                   btn.getAttribute('data-sandbox-id') === state.sandboxTarget.id;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.classList.remove('is-related');
    });

    var host = qs('#rail-insp');
    if (state.sandboxTarget.kind === 'module') {
      var mod = loc.data.sandboxModules.find(function (m) { return m.id === state.sandboxTarget.id; }) || loc.data.sandboxModules[0];
      var relatedSteps = loc.data.routingSteps.filter(function (s) {
        return Array.isArray(s.modules) && s.modules.indexOf(mod.id) !== -1;
      });
      relatedSteps.forEach(function (st) {
        var el = qs('[data-sandbox-kind="step"][data-sandbox-id="' + st.id + '"]');
        if (el) el.classList.add('is-related');
      });
      var relStepHtml = relatedSteps.length
        ? '<div class="insp-row"><span class="insp-row-label">' + esc(text.inspSteps) + '</span><div class="insp-rel-list">' +
            relatedSteps.map(function (st) {
              return '<button type="button" class="insp-rel-btn" data-sandbox-jump-kind="step" data-sandbox-jump-id="' + esc(st.id) + '">' + esc(st.step + ' ' + st.name) + '</button>';
            }).join('') +
          '</div></div>'
        : '';
      var mLinks = mod.docLinks.map(function (l) {
        return '<a class="insp-doc-link" href="' + esc(makeHash({doc: l.doc, sec: l.anchor})) + '">' + esc(l.label) + ' →</a>';
      }).join('');
      host.innerHTML =
        '<div>' +
          '<div class="insp-head">' +
            '<h2 class="insp-title"><code>' + esc(mod.name) + '</code></h2>' +
            '<span class="mono insp-badge">' + esc(mod.boundary) + '</span>' +
          '</div>' +
          '<p class="insp-summary">' + esc(mod.summary) + '</p>' +
          '<div class="insp-row"><span class="insp-row-label">' + esc(text.inspStruct) + '</span><pre class="pre-box">' + esc(mod.structure) + '</pre></div>' +
          '<div class="insp-row"><span class="insp-row-label">' + esc(text.inspClient) + '</span><span>' + esc(mod.clientEntry) + '</span></div>' +
          '<div class="insp-row"><span class="insp-row-label">' + esc(text.inspCli) + '</span><code>' + esc(mod.cliEntry) + '</code></div>' +
          relStepHtml +
        '</div>' +
        '<div class="insp-row"><span class="insp-row-label">' + esc(text.inspDocs) + '</span><div class="insp-links">' + mLinks + '</div></div>';
    } else {
      var st = loc.data.routingSteps.find(function (s) { return s.id === state.sandboxTarget.id; }) || loc.data.routingSteps[0];
      var relatedMods = (Array.isArray(st.modules) ? st.modules : []).map(function (mid) {
        return loc.data.sandboxModules.find(function (m) { return m.id === mid; });
      }).filter(Boolean);
      relatedMods.forEach(function (mod) {
        var el = qs('[data-sandbox-kind="module"][data-sandbox-id="' + mod.id + '"]');
        if (el) el.classList.add('is-related');
      });
      var relModHtml = relatedMods.length
        ? '<div class="insp-row"><span class="insp-row-label">' + esc(text.inspModules) + '</span><div class="insp-rel-list">' +
            relatedMods.map(function (mod) {
              return '<button type="button" class="insp-rel-btn" data-sandbox-jump-kind="module" data-sandbox-jump-id="' + esc(mod.id) + '"><code>' + esc(mod.name) + '</code></button>';
            }).join('') +
          '</div></div>'
        : '';
      var sLinks = st.docLinks.map(function (l) {
        return '<a class="insp-doc-link" href="' + esc(makeHash({doc: l.doc, sec: l.anchor})) + '">' + esc(l.label) + ' →</a>';
      }).join('');
      var totalSteps = loc.data.routingSteps.length < 10 ? '0' + loc.data.routingSteps.length : String(loc.data.routingSteps.length);
      host.innerHTML =
        '<div>' +
          '<div class="insp-head">' +
            '<h2 class="insp-title">' + esc(st.name) + '</h2>' +
            '<span class="mono insp-badge">' + esc(text.inspStepBadge(st.step, totalSteps)) + '</span>' +
          '</div>' +
          '<p class="insp-summary">' + esc(st.summary) + '</p>' +
          '<div class="insp-row"><span class="insp-row-label">' + esc(text.inspIO) + '</span><span>' + esc(st.io) + '</span></div>' +
          '<div class="insp-row"><span class="insp-row-label">' + esc(text.inspClient) + '</span><span>' + esc(st.clientEntry) + '</span></div>' +
          '<div class="insp-row"><span class="insp-row-label">' + esc(text.inspCli) + '</span><code>' + esc(st.cliEntry) + '</code></div>' +
          relModHtml +
        '</div>' +
        '<div class="insp-row"><span class="insp-row-label">' + esc(text.inspDocs) + '</span><div class="insp-links">' + sLinks + '</div></div>';
    }

    qsa('[data-sandbox-jump-id]', host).forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.sandboxTarget = {
          kind: btn.getAttribute('data-sandbox-jump-kind'),
          id: btn.getAttribute('data-sandbox-jump-id'),
        };
        updateSandbox();
      });
    });
  }

  /* ---------- Sandbox Subview 2: 4-Column Swiss Directory Tables ---------- */
  function renderMatrixOnce() {
    var loc = currentLocale();
    var text = t();
    var filters = qs('#matrix-filters');
    var items = [{id: 'all', label: text.filterAll}].concat(loc.data.skillBoards);
    filters.innerHTML = items.map(function (b) {
      return '<button type="button" class="filter-btn" data-board-filter="' + esc(b.id) + '" aria-pressed="' + (b.id === state.matrixBoard ? 'true' : 'false') + '">' + esc(b.label) + '</button>';
    }).join('');
    qsa('[data-board-filter]', filters).forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.matrixBoard = btn.getAttribute('data-board-filter');
        state.matrixHighlight = null;
        renderMatrix();
      });
    });
  }

  function formatCommandUsage(cmd) {
    var prefix = cmd.name + ' ';
    var raw = cmd.syntax || '';
    return raw.indexOf(prefix) === 0 ? raw.slice(prefix.length) : raw;
  }

  function renderMatrix() {
    var loc = currentLocale();
    var text = t();
    qsa('[data-board-filter]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-board-filter') === state.matrixBoard ? 'true' : 'false');
    });

    var cmds = loc.data.commands.filter(function (c) { return state.matrixBoard === 'all' || c.board === state.matrixBoard; });
    var skills = loc.data.skills.filter(function (s) { return state.matrixBoard === 'all' || s.board === state.matrixBoard; });

    var activeBoard = state.matrixBoard !== 'all' ? loc.boardById.get(state.matrixBoard) : null;
    qs('#matrix-cmd-heading').textContent = activeBoard ? text.cmdHeading + ' · ' + activeBoard.label : text.cmdHeading;
    qs('#matrix-skill-heading').textContent = text.skillHeading(DATA.meta.skillsTag, activeBoard ? activeBoard.label : '');

    var cmdHost = qs('#matrix-commands');
    cmdHost.innerHTML = cmds.map(function (cmd) {
      var skillHtml = cmd.skills.length
        ? '<div class="dir-ref-list">' + cmd.skills.map(function (sid) {
            var sk = loc.skillById.get(sid);
            return '<button type="button" class="dir-ref-btn" data-matrix-hl-skill="' + esc(sid) + '">' + esc(sk ? sk.name : sid) + '</button>';
          }).join('<span class="dir-ref-sep">·</span>') + '</div>'
        : '<span class="mono">—</span>';
      return '<tr data-cmd-row="' + esc(cmd.id) + '">' +
        '<td class="dir-cmd"><code>' + esc(cmd.name) + '</code><span class="dir-usage">' + esc(formatCommandUsage(cmd)) + '</span></td>' +
        '<td class="dir-desc">' + esc(cmd.summary) + '</td>' +
        '<td class="dir-skills">' + skillHtml + '</td>' +
        '<td class="dir-go"><a href="' + esc(makeHash({doc: cmd.doc, sec: cmd.anchor})) + '">' + esc(text.refLink) + '</a></td>' +
      '</tr>';
    }).join('');

    var skillHost = qs('#matrix-skills');
    skillHost.innerHTML = skills.map(function (sk) {
      var cmdHtml = sk.commands.length
        ? '<div class="dir-ref-list">' + sk.commands.map(function (cid) {
            var c = loc.cmdById.get(cid);
            return '<a class="dir-ref-link" href="' + esc(makeHash({doc: c.doc, sec: c.anchor})) + '"><code>' + esc(c.name) + '</code></a>';
          }).join('<span class="dir-ref-sep">·</span>') + '</div>'
        : '<span class="mono">' + esc(text.collabFlow) + '</span>';
      var guideHref = makeHash({doc: sk.doc.doc, sec: sk.doc.anchor});
      return '<tr data-skill-row="' + esc(sk.id) + '">' +
        '<td class="dir-cmd">' + esc(sk.name) + '<span class="dir-usage">' + esc(sk.id) + '</span></td>' +
        '<td class="dir-desc">' + esc(sk.summary) + '</td>' +
        '<td class="dir-skills">' + cmdHtml + '</td>' +
        '<td class="dir-go"><div class="dir-go-stack">' +
          '<a href="' + esc(guideHref) + '" title="' + esc(sk.doc.label) + '" aria-label="' + esc(text.viewGuideAria(sk.doc.label)) + '">' + esc(text.guideLink) + '</a>' +
          '<a href="' + esc(sk.url) + '" target="_blank" rel="noopener noreferrer" aria-label="' + esc(text.viewSkillAria(sk.id)) + '">' + esc(text.repoLinkText) + '</a>' +
        '</div></td>' +
      '</tr>';
    }).join('');

    qsa('[data-matrix-hl-skill]', cmdHost).forEach(function (btn) {
      btn.addEventListener('click', function () {
        var sid = btn.getAttribute('data-matrix-hl-skill');
        state.matrixHighlight = state.matrixHighlight === sid ? null : sid;
        qsa('[data-skill-row]').forEach(function (row) {
          row.classList.toggle('is-linked', row.getAttribute('data-skill-row') === state.matrixHighlight);
        });
        if (state.matrixHighlight) {
          var target = qs('[data-skill-row="' + state.matrixHighlight + '"]');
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
    var loc = currentLocale();
    var text = t();
    var q = String(rawQuery || '').trim();
    var ql = q.toLowerCase();
    var hits = [];

    if (!q) {
      loc.data.docs.slice(0, 8).forEach(function (d) {
        hits.push({
          kind: text.kindDoc,
          title: d.title,
          snippet: d.summary || d.id,
          hash: makeHash({doc: d.id}),
          score: 1,
        });
      });
    } else {
      loc.data.commands.forEach(function (c) {
        var hay = (c.name + ' ' + c.summary + ' ' + c.syntax).toLowerCase();
        if (hay.indexOf(ql) !== -1) {
          hits.push({
            kind: text.kindCmd,
            title: c.name,
            snippet: c.summary,
            hash: makeHash({doc: c.doc, sec: c.anchor}),
            score: c.name.toLowerCase().indexOf(ql) !== -1 ? 120 : 65,
          });
        }
      });
      loc.data.skills.forEach(function (s) {
        var hay = (s.id + ' ' + s.name + ' ' + s.summary).toLowerCase();
        if (hay.indexOf(ql) !== -1) {
          hits.push({
            kind: text.kindSkill,
            title: state.lang === 'en' ? s.name + ' (' + s.id + ')' : s.name + '（' + s.id + '）',
            snippet: s.summary,
            hash: makeHash({doc: s.doc.doc, sec: s.doc.anchor}),
            score: (s.id.toLowerCase().indexOf(ql) !== -1 || s.name.toLowerCase().indexOf(ql) !== -1) ? 115 : 60,
          });
        }
      });
      loc.data.docs.forEach(function (d) {
        var tScore = d.title.toLowerCase().indexOf(ql) !== -1 ? 110 : (d.id.toLowerCase().indexOf(ql) !== -1 ? 95 : 0);
        if (tScore > 0) {
          hits.push({
            kind: text.kindDoc,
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
              kind: text.kindSection,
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
              kind: text.kindDoc,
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
      searchResultsEl.innerHTML = '<div class="search-empty">' + esc(text.searchEmpty) + '</div>';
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
      var drawerNav = qs('#drawer-nav-body');
      if (typeof CSS !== 'undefined' && CSS.supports && !CSS.supports('scroll-initial-target', 'nearest')) {
        scroller.scrollTo({left: scroller.offsetWidth, behavior: 'instant'});
        requestAnimationFrame(function () {
          requestAnimationFrame(function () {
            scroller.scrollTo({left: 0, behavior: 'auto'});
            revealActiveNav(drawerNav);
          });
        });
      } else {
        scroller.scrollTo({left: 0, behavior: 'auto'});
        requestAnimationFrame(function () { revealActiveNav(drawerNav); });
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

  /* ---------- Hash Routing (bilingual with zh backward compatibility) ---------- */
  function applyRouteFromHash() {
    var raw = location.hash ? location.hash.slice(1) : '';
    var p = new URLSearchParams(raw);
    var docParam = p.get('doc');
    var secParam = p.get('sec') || '';
    var langParam = p.get('lang');
    var viewParam = p.get('view');
    var subParam = p.get('sub');
    var focusParam = p.get('focus');
    var stepParam = p.get('step');
    var boardParam = p.get('board');

    var hasDoc = Boolean(docParam && (localeIndex.zh.docById.has(docParam) || localeIndex.en.docById.has(docParam)));
    if (hasDoc) {
      var prevLang = state.lang;
      var targetLang = resolveDocLang(docParam, langParam);
      applyLanguageChrome(targetLang);
      var sameDoc = state.mode === 'read' && state.docId === docParam && prevLang === targetLang;
      state.mode = 'read';
      syncModeChrome();
      if (!sameDoc) {
        renderReadDoc(docParam, secParam);
      } else if (secParam) {
        scrollToHeading(secParam, false);
      }
      return;
    }

    if (viewParam === 'sandbox' || viewParam === 'atlas') {
      var sandboxLang = detectPreferredLang(langParam);
      applyLanguageChrome(sandboxLang);
      var loc = currentLocale();
      var prevMode = state.mode;
      var prevSub = state.subview;
      state.mode = 'sandbox';
      if (subParam === 'matrix') {
        state.subview = 'matrix';
      } else if (subParam === 'workspace' || subParam === 'sandbox' || subParam === 'map' || !subParam) {
        state.subview = 'workspace';
      }
      if (stepParam && loc.data.routingSteps.some(function (s) { return s.id === stepParam; })) {
        state.sandboxTarget = {kind: 'step', id: stepParam};
      } else if (focusParam && loc.data.sandboxModules.some(function (m) { return m.id === focusParam; })) {
        state.sandboxTarget = {kind: 'module', id: focusParam};
      }
      if (boardParam && (boardParam === 'all' || loc.boardById.has(boardParam))) {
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

    var homeLang = detectPreferredLang(langParam);
    var langChanged = state.renderedLang !== homeLang;
    applyLanguageChrome(homeLang);
    var homeDoc = defaultDocFor(homeLang);
    var needRender = langChanged || state.mode !== 'read' || state.docId !== homeDoc || !qs('#doc-prose').innerHTML;
    state.mode = 'read';
    syncModeChrome();
    if (needRender) {
      renderReadDoc(homeDoc, '');
    }
  }

  /* ---------- Global Controls & Keyboard Tabs ---------- */
  function initControls() {
    var langBtn = qs('#lang-toggle-btn');
    if (langBtn) langBtn.addEventListener('click', toggleLanguage);

    qsa('[data-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var targetMode = btn.getAttribute('data-mode');
        if (targetMode === 'read') {
          var targetDoc = currentLocale().docById.has(state.docId) ? state.docId : defaultDocFor(state.lang);
          if (targetDoc === 'CHANGELOG.md') navigateHash(makeHash({doc: targetDoc, lang: state.lang}));
          else navigateHash(makeHash({doc: targetDoc}));
        } else {
          navigateHash(makeHash({lang: state.lang, view: 'sandbox', sub: state.subview}));
        }
      });
    });

    var subtabs = qsa('.subtab-btn');
    subtabs.forEach(function (btn, idx) {
      btn.addEventListener('click', function () {
        navigateHash(makeHash({lang: state.lang, view: 'sandbox', sub: btn.getAttribute('data-subview')}));
      });
      btn.addEventListener('keydown', function (ev) {
        if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
          ev.preventDefault();
          var dir = ev.key === 'ArrowRight' ? 1 : -1;
          var nextBtn = subtabs[(idx + dir + subtabs.length) % subtabs.length];
          nextBtn.focus();
          navigateHash(makeHash({lang: state.lang, view: 'sandbox', sub: nextBtn.getAttribute('data-subview')}));
        }
      });
    });
    window.addEventListener('scroll', scheduleTocSync, {passive: true});
    window.addEventListener('resize', scheduleTocSync, {passive: true});
  }

  /* ---------- Boot ---------- */
  initTheme();
  applyLanguageChrome(initialLang);
  initSearch();
  initDrawer();
  initControls();

  window.addEventListener('hashchange', applyRouteFromHash);
  applyRouteFromHash();
})();
`;
}
