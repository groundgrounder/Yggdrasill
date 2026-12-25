/**
 * Generates static CSS and vanilla browser JS for the Yggdrasill docs site.
 * Strict design system alignment with client/DESIGN.md:
 * - Paper Light (#F7F4EE / #FCFBF8 / #F3EFE6 / #EFECE4 / #22201D)
 * - Charcoal Dark (#171614 / #1F1E1B / #2F2C27 / #282622 / #EDEAE2)
 * - 90-9-1 neutral ink proportion, borderless flat controls, 42px top bar
 * - Zero external CDN, zero fetch('*.json'), full file:// compatibility
 */

export function renderSiteCss() {
  return `/* Yggdrasill Offline Docs Site — aligned with client/DESIGN.md */

:root {
  color-scheme: light dark;

  --canvas: #F7F4EE;
  --surface: #FCFBF8;
  --surface-elevated: #F3EFE6;
  --surface-subtle: #EFECE4;
  --ink-primary: #22201D;
  --ink-secondary: #6A655D;
  --ink-tertiary: #8F897F;
  --border-subtle: rgba(34, 32, 29, 0.10);
  --border-strong: rgba(34, 32, 29, 0.22);
  --accent-primary: #22201D;
  --accent-on-primary: #FCFBF8;
  --accent-soft: rgba(34, 32, 29, 0.08);
  --semantic-error: #9E3E37;
  --semantic-warning: #A36A2B;
  --semantic-warning-soft: rgba(163, 106, 43, 0.12);
  --semantic-success: #566E59;
  --semantic-info: #476278;
  --mark-bg: rgba(163, 106, 43, 0.20);
  --backdrop-bg: rgba(34, 32, 29, 0.36);
  --map-dot: rgba(34, 32, 29, 0.09);
  --edge-rest: rgba(34, 32, 29, 0.13);
  --edge-active: rgba(34, 32, 29, 0.80);

  --font-ui: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Segoe UI", "Microsoft YaHei UI", "Noto Sans CJK SC", "Hiragino Sans GB", sans-serif;
  --font-mono: "SF Mono", "Cascadia Mono", "Consolas", "Menlo", "Microsoft YaHei UI", ui-monospace, monospace;
  --radius-sm: 6px;
  --radius-md: 10px;
  --radius-lg: 12px;
  --topbar-h: 42px;
  --transition-fast: 160ms cubic-bezier(0.22, 1, 0.36, 1);
}

@media (prefers-color-scheme: dark) {
  :root:not(:has(> head > meta[name="color-scheme"][content="light"])) {
    --canvas: #171614;
    --surface: #1F1E1B;
    --surface-elevated: #2F2C27;
    --surface-subtle: #282622;
    --ink-primary: #EDEAE2;
    --ink-secondary: #9C968B;
    --ink-tertiary: #767066;
    --border-subtle: rgba(237, 234, 226, 0.12);
    --border-strong: rgba(237, 234, 226, 0.24);
    --accent-primary: #EDEAE2;
    --accent-on-primary: #171614;
    --accent-soft: rgba(237, 234, 226, 0.12);
    --semantic-error: #D97A73;
    --semantic-warning: #CFA05E;
    --semantic-warning-soft: rgba(207, 160, 94, 0.16);
    --semantic-success: #88A38B;
    --semantic-info: #8CA8BC;
    --mark-bg: rgba(207, 160, 94, 0.26);
    --backdrop-bg: rgba(0, 0, 0, 0.54);
    --map-dot: rgba(237, 234, 226, 0.08);
    --edge-rest: rgba(237, 234, 226, 0.14);
    --edge-active: rgba(237, 234, 226, 0.86);
  }
}

:root:has(> head > meta[name="color-scheme"][content="dark"]) {
  color-scheme: dark;
  --canvas: #171614;
  --surface: #1F1E1B;
  --surface-elevated: #2F2C27;
  --surface-subtle: #282622;
  --ink-primary: #EDEAE2;
  --ink-secondary: #9C968B;
  --ink-tertiary: #767066;
  --border-subtle: rgba(237, 234, 226, 0.12);
  --border-strong: rgba(237, 234, 226, 0.24);
  --accent-primary: #EDEAE2;
  --accent-on-primary: #171614;
  --accent-soft: rgba(237, 234, 226, 0.12);
  --semantic-error: #D97A73;
  --semantic-warning: #CFA05E;
  --semantic-warning-soft: rgba(207, 160, 94, 0.16);
  --semantic-success: #88A38B;
  --semantic-info: #8CA8BC;
  --mark-bg: rgba(207, 160, 94, 0.26);
  --backdrop-bg: rgba(0, 0, 0, 0.54);
  --map-dot: rgba(237, 234, 226, 0.08);
  --edge-rest: rgba(237, 234, 226, 0.14);
  --edge-active: rgba(237, 234, 226, 0.86);
}

:root:has(> head > meta[name="color-scheme"][content="light"]) {
  color-scheme: light;
}

*, *::before, *::after {
  box-sizing: border-box;
}

html {
  background: var(--canvas);
  color: var(--ink-primary);
  font-family: var(--font-ui);
  font-size: 14px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
  scrollbar-color: var(--border-strong) transparent;
  scrollbar-width: thin;
}

body {
  margin: 0;
  min-height: 100svh;
  background: var(--canvas);
  color: var(--ink-primary);
  caret-color: var(--ink-primary);
  overflow-x: clip;
}

::selection {
  background: var(--accent-soft);
  color: var(--ink-primary);
}

:focus-visible {
  outline: 2px solid var(--border-strong);
  outline-offset: 2px;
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
  border-radius: var(--radius-sm);
  background: var(--accent-primary);
  color: var(--accent-on-primary);
  text-decoration: none;
  font-size: 12px;
}
.skip-link:focus {
  top: 8px;
}

[hidden] {
  display: none !important;
}

.icon {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.65;
  stroke-linecap: round;
  stroke-linejoin: round;
  flex: none;
}

/* ---------- 42px Top Bar ---------- */
.topbar {
  position: sticky;
  top: 0;
  z-index: 60;
  height: var(--topbar-h);
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  background: var(--surface-elevated);
  border-bottom: 1px solid var(--border-subtle);
}

.topbar-left {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.topbar-center {
  display: flex;
  align-items: center;
  gap: 8px;
}

.topbar-right {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  min-width: 0;
}

.brand-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--ink-primary);
  text-decoration: none;
  padding: 4px 6px;
  border-radius: var(--radius-sm);
  white-space: nowrap;
  transition: background-color var(--transition-fast);
}
.brand-link:hover {
  background: var(--accent-soft);
}

.brand-name {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.brand-tag {
  font-size: 11px;
  color: var(--ink-secondary);
  background: var(--surface-subtle);
  padding: 1px 6px;
  border-radius: 4px;
}

/* Borderless flat segmented control */
.segmented {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: var(--radius-sm);
  background: var(--surface-subtle);
}

.seg-btn {
  appearance: none;
  position: relative;
  border: 0;
  background: transparent;
  color: var(--ink-secondary);
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  padding: 6px 10px;
  border-radius: 4px;
  cursor: pointer;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  transition: background-color var(--transition-fast), color var(--transition-fast);
}
.seg-btn:hover {
  color: var(--ink-primary);
  background: var(--accent-soft);
}
.seg-btn[aria-pressed="true"] {
  background: var(--surface);
  color: var(--ink-primary);
}
.seg-btn[aria-pressed="true"]::after {
  content: "";
  position: absolute;
  inset: auto 8px 1px;
  border-block-end: 1.5px solid var(--accent-primary);
  border-radius: 1px;
}

.seg-icon-btn {
  padding: 5px 8px;
}

.icon-btn {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--ink-secondary);
  width: 28px;
  height: 28px;
  padding: 0;
  border-radius: var(--radius-sm);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  text-decoration: none;
  cursor: pointer;
  flex: none;
  transition: background-color var(--transition-fast), color var(--transition-fast);
}
.icon-btn:hover {
  background: var(--accent-soft);
  color: var(--ink-primary);
}

.search-trigger {
  appearance: none;
  border: 0;
  background: var(--surface-subtle);
  color: var(--ink-secondary);
  font-family: inherit;
  font-size: 12px;
  height: 28px;
  padding: 0 8px 0 9px;
  border-radius: var(--radius-sm);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color var(--transition-fast), color var(--transition-fast);
}
.search-trigger:hover {
  background: var(--accent-soft);
  color: var(--ink-primary);
}

kbd {
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 1;
  padding: 2px 5px;
  border-radius: 4px;
  background: var(--surface);
  color: var(--ink-secondary);
  border: 1px solid var(--border-subtle);
}

.theme-cycle-btn {
  display: none;
}

.mobile-nav-trigger {
  display: none;
}

/* ---------- Buttons & Pills ---------- */
.primary-btn {
  appearance: none;
  border: 0;
  background: var(--accent-primary);
  color: var(--accent-on-primary);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  padding: 7px 14px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  transition: opacity var(--transition-fast);
}
.primary-btn:hover {
  opacity: 0.88;
}

.ghost-btn {
  appearance: none;
  border: 0;
  background: var(--surface-subtle);
  color: var(--ink-primary);
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  padding: 5px 10px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  white-space: nowrap;
  transition: background-color var(--transition-fast);
}
.ghost-btn:hover {
  background: var(--accent-soft);
}
.ghost-btn[aria-pressed="true"] {
  background: var(--accent-primary);
  color: var(--accent-on-primary);
}

.full-width-btn {
  width: 100%;
}

.chip-btn {
  appearance: none;
  border: 0;
  background: var(--surface-subtle);
  color: var(--ink-primary);
  font-family: inherit;
  font-size: 12px;
  line-height: 1.3;
  padding: 4px 9px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  text-decoration: none;
  text-align: left;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  transition: background-color var(--transition-fast);
}
.chip-btn:hover {
  background: var(--accent-soft);
}

.chip-index {
  font-family: var(--font-mono);
  font-size: 10px;
  color: var(--semantic-warning);
  font-variant-numeric: tabular-nums;
}

/* ---------- Main Container ---------- */
.app-main {
  min-height: calc(100svh - var(--topbar-h));
}

/* ---------- Atlas Mode ---------- */
.atlas-view {
  display: flex;
  flex-direction: column;
  min-height: calc(100svh - var(--topbar-h));
}

.atlas-subbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 20px;
  min-height: 40px;
  background: var(--surface);
  border-bottom: 1px solid var(--border-subtle);
}

.subtab-list {
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  scrollbar-width: none;
}

.subtab-btn {
  appearance: none;
  position: relative;
  border: 0;
  background: transparent;
  color: var(--ink-secondary);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  padding: 10px 12px;
  cursor: pointer;
  white-space: nowrap;
  flex: none;
  transition: color var(--transition-fast);
}
.subtab-btn:hover {
  color: var(--ink-primary);
}
.subtab-btn[aria-selected="true"] {
  color: var(--ink-primary);
}
.subtab-btn[aria-selected="true"]::after {
  content: "";
  position: absolute;
  inset: auto 8px 0;
  border-block-end: 2px solid var(--accent-primary);
}

.atlas-stats {
  font-size: 12px;
  color: var(--ink-secondary);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.atlas-panel {
  padding: 16px 20px 32px;
  max-width: 1480px;
  width: 100%;
  margin: 0 auto;
}

.map-toolbar,
.matrix-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 14px;
}

.route-strip,
.filter-strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.strip-label {
  font-size: 12px;
  color: var(--ink-secondary);
  margin-right: 2px;
}

.split-workspace {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 332px;
  gap: 16px;
  align-items: start;
}

/* ---------- Star Map ---------- */
.map-canvas-column {
  min-width: 0;
}

.star-map-viewport {
  background-color: var(--surface);
  background-image: radial-gradient(var(--map-dot) 1px, transparent 1px);
  background-size: 20px 20px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  overflow-x: auto;
  overflow-y: hidden;
  max-inline-size: 100%;
}

.star-map-svg {
  display: block;
  width: 100%;
  min-width: 780px;
  height: auto;
}

.map-col-header {
  font-size: 12px;
  font-weight: 600;
  fill: var(--ink-primary);
}

.map-col-sub {
  font-size: 10.5px;
  fill: var(--ink-tertiary);
  font-variant-numeric: tabular-nums;
}

.map-col-divider {
  stroke: var(--border-subtle);
  stroke-width: 1;
}

.map-edge {
  fill: none;
  stroke: var(--edge-rest);
  stroke-width: 1;
  transition: stroke var(--transition-fast), opacity var(--transition-fast), stroke-width var(--transition-fast);
}

.map-edge.is-dim {
  opacity: 0.16;
}

.map-edge.is-active {
  stroke: var(--edge-active);
  stroke-width: 1.65;
  opacity: 1;
}

.map-edge.is-route {
  stroke: var(--semantic-warning);
  stroke-width: 2;
  opacity: 0.95;
}

.map-node {
  cursor: pointer;
  outline: none;
  transition: opacity var(--transition-fast);
}

.map-node rect.node-box {
  fill: var(--surface);
  stroke: var(--border-subtle);
  stroke-width: 1;
  transition: fill var(--transition-fast), stroke var(--transition-fast);
}

.map-node:hover rect.node-box,
.map-node:focus-visible rect.node-box {
  fill: var(--surface-elevated);
  stroke: var(--border-strong);
  stroke-width: 1.4;
}

.map-node.is-selected rect.node-box {
  fill: var(--accent-soft);
  stroke: var(--accent-primary);
  stroke-width: 1.6;
}

.map-node.is-connected rect.node-box {
  fill: var(--surface-elevated);
  stroke: var(--border-strong);
}

.map-node.is-route rect.node-box {
  fill: var(--semantic-warning-soft);
  stroke: var(--semantic-warning);
  stroke-width: 1.5;
}

.map-node.is-dim {
  opacity: 0.42;
}

.map-node text.node-title {
  font-size: 11.5px;
  font-weight: 500;
  fill: var(--ink-primary);
  pointer-events: none;
}

.map-node text.node-meta {
  font-size: 9.5px;
  fill: var(--ink-tertiary);
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}

.map-node circle.route-step-bg {
  fill: var(--semantic-warning);
}

.map-node text.route-step-num {
  font-size: 9px;
  font-weight: 600;
  fill: #FCFBF8;
  text-anchor: middle;
  dominant-baseline: central;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}

.map-hint {
  margin: 8px 2px 0;
  font-size: 12px;
  color: var(--ink-secondary);
}

.mobile-node-index {
  display: none;
  margin-top: 14px;
}

/* ---------- Inspector Panel ---------- */
.inspector-panel {
  position: sticky;
  top: calc(var(--topbar-h) + 16px);
  background: var(--surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  max-height: calc(100svh - var(--topbar-h) - 36px);
  overflow-y: auto;
}

.inspector-header {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.inspector-title {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
  line-height: 1.3;
  letter-spacing: -0.015em;
}

.inspector-meta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: var(--ink-secondary);
  font-variant-numeric: tabular-nums;
}

.meta-pill {
  display: inline-flex;
  align-items: center;
  font-size: 11px;
  line-height: 1;
  padding: 4px 7px;
  border-radius: 4px;
  background: var(--surface-subtle);
  color: var(--ink-secondary);
  white-space: nowrap;
}

.meta-pill.tone-engine {
  color: var(--ink-primary);
  background: var(--accent-soft);
}

.meta-pill.tone-creative {
  color: var(--semantic-success);
  background: var(--surface-subtle);
}

.meta-pill.tone-export {
  color: var(--semantic-info);
  background: var(--surface-subtle);
}

.inspector-summary {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--ink-secondary);
}

.inspector-block {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding-top: 10px;
  border-top: 1px solid var(--border-subtle);
}

.inspector-label {
  margin: 0;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.inspector-value {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--ink-primary);
  word-break: break-word;
}

.inspector-code {
  margin: 0;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: var(--canvas);
  border: 1px solid var(--border-subtle);
  font-family: var(--font-mono);
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--ink-primary);
  overflow-x: auto;
  white-space: pre;
}

.chip-wrap {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

/* ---------- Work Sandbox ---------- */
.sandbox-canvas-column {
  display: flex;
  flex-direction: column;
  gap: 20px;
  min-width: 0;
}

.sandbox-section {
  background: var(--surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  padding: 16px;
}

.sandbox-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}

.section-heading {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.legend-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  font-size: 11.5px;
  color: var(--ink-secondary);
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.legend-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.dot-engine { background: var(--accent-primary); }
.dot-creative { background: var(--semantic-success); }
.dot-export { background: var(--semantic-info); }

.module-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(195px, 1fr));
  gap: 10px;
}

.sandbox-tile {
  appearance: none;
  border: 1px solid var(--border-subtle);
  background: var(--canvas);
  color: var(--ink-primary);
  font-family: inherit;
  border-radius: var(--radius-md);
  padding: 12px;
  text-align: left;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 6px;
  transition: background-color var(--transition-fast), border-color var(--transition-fast);
}
.sandbox-tile:hover {
  background: var(--surface-elevated);
  border-color: var(--border-strong);
}
.sandbox-tile[aria-pressed="true"] {
  background: var(--accent-soft);
  border-color: var(--accent-primary);
}

.tile-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.tile-name {
  font-family: var(--font-mono);
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-primary);
}

.tile-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: var(--ink-secondary);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.pipeline-strip {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 10px;
}

.stage-card {
  appearance: none;
  border: 1px solid var(--border-subtle);
  background: var(--canvas);
  color: var(--ink-primary);
  font-family: inherit;
  border-radius: var(--radius-md);
  padding: 12px 10px;
  text-align: left;
  cursor: pointer;
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 4px;
  transition: background-color var(--transition-fast), border-color var(--transition-fast);
}
.stage-card:hover {
  background: var(--surface-elevated);
  border-color: var(--border-strong);
}
.stage-card[aria-pressed="true"] {
  background: var(--accent-soft);
  border-color: var(--accent-primary);
}

.stage-num {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-tertiary);
  font-variant-numeric: tabular-nums;
}

.stage-name {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--ink-primary);
}

.stage-brief {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.45;
  color: var(--ink-secondary);
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* ---------- Command & Skill Matrix ---------- */
.matrix-summary {
  font-size: 12px;
  color: var(--ink-secondary);
  font-variant-numeric: tabular-nums;
}

.matrix-section {
  margin-top: 18px;
}
.matrix-section > .section-heading {
  margin-bottom: 10px;
}

.matrix-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
  gap: 10px;
}

.matrix-card {
  background: var(--surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  padding: 13px 14px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
  transition: border-color var(--transition-fast), background-color var(--transition-fast);
}
.matrix-card .inspector-code {
  white-space: pre-wrap;
  word-break: break-word;
  overflow-x: visible;
}
.matrix-card:hover {
  border-color: var(--border-strong);
}
.matrix-card.is-linked {
  border-color: var(--accent-primary);
  background: var(--accent-soft);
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
  color: var(--ink-primary);
}
.matrix-card-title code {
  font-family: var(--font-mono);
  font-size: 13px;
}

.matrix-card-sub {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-tertiary);
}

.matrix-card-desc {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--ink-secondary);
}

.matrix-card-foot {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 10px;
  margin-top: auto;
  padding-top: 8px;
  border-top: 1px solid var(--border-subtle);
}

.matrix-card-foot .text-link {
  white-space: nowrap;
  flex: none;
}

.matrix-inline-links {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  min-width: 0;
}

.text-link {
  color: var(--semantic-info);
  text-decoration: none;
  font-size: 12px;
  font-weight: 500;
  text-underline-offset: 3px;
}
.text-link:hover {
  text-decoration: underline;
}

/* ---------- Reading Mode (3-column book page) ---------- */
.read-view {
  display: grid;
  grid-template-columns: 248px minmax(0, 1fr) 224px;
  min-height: calc(100svh - var(--topbar-h));
}

.read-nav {
  position: sticky;
  top: var(--topbar-h);
  height: calc(100svh - var(--topbar-h));
  overflow-y: auto;
  padding: 14px 10px 28px;
  background: var(--surface-subtle);
  border-right: 1px solid var(--border-subtle);
}

.nav-group {
  margin-bottom: 14px;
}

.nav-group-title {
  margin: 0 0 4px;
  padding: 0 8px;
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.nav-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.nav-item-link {
  display: block;
  padding: 5px 8px;
  border-radius: var(--radius-sm);
  color: var(--ink-secondary);
  text-decoration: none;
  font-size: 13px;
  line-height: 1.4;
  transition: background-color var(--transition-fast), color var(--transition-fast);
}
.nav-item-link:hover {
  background: var(--accent-soft);
  color: var(--ink-primary);
}
.nav-item-link[aria-current="page"] {
  background: var(--surface);
  color: var(--ink-primary);
  font-weight: 600;
}

.read-paper-wrap {
  min-width: 0;
  padding: 20px 24px 48px;
  background: var(--canvas);
}

.read-paper {
  max-width: 780px;
  margin: 0 auto;
  background: var(--surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  padding: 32px 38px 36px;
}

.doc-meta-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 18px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--border-subtle);
  font-size: 12px;
  color: var(--ink-secondary);
  font-variant-numeric: tabular-nums;
}

.doc-prose {
  max-width: 720px;
  font-size: 16px;
  line-height: 1.75;
  color: var(--ink-primary);
  overflow-wrap: break-word;
}

.doc-prose > :first-child {
  margin-top: 0;
}

.doc-prose h1 {
  font-size: 26px;
  font-weight: 700;
  line-height: 1.28;
  letter-spacing: -0.02em;
  margin: 0 0 18px;
  text-wrap: balance;
}

.doc-prose h2 {
  font-size: 20px;
  font-weight: 600;
  line-height: 1.35;
  letter-spacing: -0.015em;
  margin: 34px 0 12px;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--border-subtle);
  scroll-margin-top: calc(var(--topbar-h) + 20px);
}

.doc-prose h3 {
  font-size: 16.5px;
  font-weight: 600;
  line-height: 1.4;
  margin: 24px 0 8px;
  scroll-margin-top: calc(var(--topbar-h) + 20px);
}

.doc-prose h4,
.doc-prose h5,
.doc-prose h6 {
  font-size: 15px;
  font-weight: 600;
  margin: 18px 0 6px;
  scroll-margin-top: calc(var(--topbar-h) + 20px);
}

.heading-anchor {
  margin-left: 6px;
  font-weight: 400;
  color: var(--ink-tertiary);
  text-decoration: none;
  opacity: 0;
  transition: opacity var(--transition-fast);
}
.doc-prose h2:hover .heading-anchor,
.doc-prose h3:hover .heading-anchor,
.heading-anchor:focus-visible {
  opacity: 1;
}

.doc-prose p {
  margin: 0 0 14px;
}

.doc-prose ul,
.doc-prose ol {
  margin: 0 0 14px;
  padding-left: 22px;
}

.doc-prose li {
  margin-bottom: 5px;
}

.doc-prose li > ul,
.doc-prose li > ol {
  margin: 6px 0 4px;
}

.doc-prose a {
  color: var(--semantic-info);
  text-decoration: underline;
  text-decoration-color: var(--border-strong);
  text-underline-offset: 3px;
}
.doc-prose a:hover {
  text-decoration-color: currentColor;
}

.doc-prose code {
  font-family: var(--font-mono);
  font-size: 0.87em;
  background: var(--surface-subtle);
  padding: 1.5px 5px;
  border-radius: 4px;
  color: var(--ink-primary);
}

.code-block {
  margin: 14px 0 18px;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--canvas);
  overflow: hidden;
}

.code-block-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 10px 5px 12px;
  background: var(--surface-subtle);
  border-bottom: 1px solid var(--border-subtle);
}

.code-lang {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--ink-secondary);
}

.code-copy {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--ink-secondary);
  font-family: inherit;
  font-size: 11.5px;
  padding: 3px 8px;
  border-radius: 4px;
  cursor: pointer;
  transition: background-color var(--transition-fast), color var(--transition-fast);
}
.code-copy:hover {
  background: var(--accent-soft);
  color: var(--ink-primary);
}
.code-copy.is-copied {
  color: var(--semantic-success);
}

.code-block pre {
  margin: 0;
  padding: 12px 14px;
  overflow-x: auto;
  max-inline-size: 100%;
  font-family: var(--font-mono);
  font-size: 13px;
  line-height: 1.6;
}

.code-block pre code {
  background: transparent;
  padding: 0;
  font-size: inherit;
}

.doc-quote {
  margin: 16px 0;
  padding: 12px 16px;
  background: var(--surface-subtle);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  color: var(--ink-secondary);
  font-size: 14.5px;
}
.doc-quote > :last-child {
  margin-bottom: 0;
}

.doc-rule {
  border: 0;
  border-top: 1px solid var(--border-subtle);
  margin: 24px 0;
}

.doc-details {
  margin: 14px 0;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  background: var(--canvas);
  overflow: hidden;
}
.doc-details summary {
  padding: 10px 14px;
  cursor: pointer;
  font-size: 14px;
  font-weight: 500;
  color: var(--ink-primary);
  background: var(--surface-subtle);
  list-style-position: inside;
}
.doc-details-body {
  padding: 12px 14px 4px;
  font-size: 14.5px;
}

/* Responsive table wrapper (modern-web-guidance) */
.table-wrapper {
  margin: 16px 0 20px;
  overflow-x: auto;
  max-inline-size: 100%;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  container-type: inline-size;
}

.table-wrapper table {
  width: 100%;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 13.5px;
  line-height: 1.55;
}

.table-wrapper thead th {
  position: sticky;
  inset-block-start: 0;
  background: var(--surface-subtle);
  color: var(--ink-primary);
  font-weight: 600;
  text-align: left;
  padding: 9px 12px;
  border-bottom: 1px solid var(--border-subtle);
  white-space: nowrap;
}

.table-wrapper tbody td {
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-subtle);
  vertical-align: top;
}

.table-wrapper tbody td:first-child a,
.table-wrapper tbody td:first-child code {
  white-space: nowrap;
}

.table-wrapper tbody tr:last-child td {
  border-bottom: 0;
}

.table-wrapper tbody tr:hover td {
  background: var(--canvas);
}

/* Theme-linked figures & README cards */
.doc-figure,
.doc-centered {
  margin: 18px 0;
  text-align: center;
}

.doc-figure img,
.doc-centered img,
.doc-inline-img {
  display: block;
  max-width: 100%;
  height: auto;
  margin: 0 auto;
  border-radius: var(--radius-md);
  border: 1px solid var(--border-subtle);
}

.readme-card-row {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  margin: 14px 0 22px;
}

.readme-card-link {
  display: block;
  border-radius: var(--radius-md);
  overflow: hidden;
  border: 1px solid var(--border-subtle);
  transition: border-color var(--transition-fast);
}
.readme-card-link:hover {
  border-color: var(--border-strong);
}
.readme-card-link img {
  display: block;
  width: 100%;
  height: auto;
}

/* Prev / Next pager */
.doc-pager {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin-top: 32px;
  padding-top: 18px;
  border-top: 1px solid var(--border-subtle);
}

.pager-link {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px 14px;
  border-radius: var(--radius-md);
  background: var(--canvas);
  border: 1px solid var(--border-subtle);
  text-decoration: none;
  color: var(--ink-primary);
  transition: background-color var(--transition-fast), border-color var(--transition-fast);
}
.pager-link:hover {
  background: var(--surface-elevated);
  border-color: var(--border-strong);
}
.pager-link.is-next {
  text-align: right;
  grid-column: 2;
}
.pager-dir {
  font-size: 11px;
  color: var(--ink-secondary);
}
.pager-title {
  font-size: 13.5px;
  font-weight: 600;
}

/* Right outline column */
.read-outline {
  position: sticky;
  top: var(--topbar-h);
  height: calc(100svh - var(--topbar-h));
  overflow-y: auto;
  padding: 18px 14px 28px;
  border-left: 1px solid var(--border-subtle);
  background: var(--canvas);
}

.outline-inner {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.outline-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.outline-title {
  margin: 0;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--ink-secondary);
}

.outline-toc {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.toc-link {
  display: block;
  padding: 3px 8px;
  border-radius: 4px;
  color: var(--ink-secondary);
  text-decoration: none;
  font-size: 12px;
  line-height: 1.45;
  transition: background-color var(--transition-fast), color var(--transition-fast);
}
.toc-link.level-3 {
  padding-left: 18px;
  font-size: 11.5px;
}
.toc-link:hover {
  background: var(--accent-soft);
  color: var(--ink-primary);
}
.toc-link.is-active {
  background: var(--accent-soft);
  color: var(--ink-primary);
  font-weight: 600;
}

.outline-relations {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.rel-sub {
  font-size: 11px;
  color: var(--ink-tertiary);
  margin-bottom: 4px;
}

/* ---------- Modal Search Dialog (modern-web-guidance) ---------- */
.search-dialog {
  width: min(640px, calc(100vw - 24px));
  max-height: min(76svh, 580px);
  padding: 0;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-lg);
  background: var(--surface);
  color: var(--ink-primary);
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.22);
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
}

.search-input-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px 10px 14px;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--surface);
}

.search-input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--ink-primary);
  font-family: inherit;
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
  color: var(--ink-secondary);
}

.search-results {
  overflow-y: auto;
  padding: 6px;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.search-item {
  appearance: none;
  border: 0;
  background: transparent;
  color: var(--ink-primary);
  font-family: inherit;
  width: 100%;
  text-align: left;
  padding: 9px 11px;
  border-radius: var(--radius-sm);
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.search-item:hover,
.search-item[aria-selected="true"] {
  background: var(--accent-soft);
}

.search-item-top {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.search-kind {
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--surface-subtle);
  color: var(--ink-secondary);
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
  color: var(--ink-secondary);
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
  color: var(--ink-secondary);
}

.search-footer {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 7px 14px;
  background: var(--surface-subtle);
  border-top: 1px solid var(--border-subtle);
  font-size: 11px;
  color: var(--ink-secondary);
}
.search-footer kbd {
  margin-right: 2px;
}

/* ---------- Mobile Navigation Drawer (modern-web-guidance) ---------- */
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
  background: var(--surface);
  color: var(--ink-primary);
  border-right: 1px solid var(--border-subtle);
  overflow-y: auto;
  scroll-snap-align: start;
}

.drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 10px 8px 14px;
  border-bottom: 1px solid var(--border-subtle);
  background: var(--surface-elevated);
}

.drawer-title {
  font-size: 13.5px;
  font-weight: 600;
}

.drawer-nav-body {
  padding: 12px 10px 28px;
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
  color: var(--ink-primary);
}

/* ---------- Responsive Breakpoints ---------- */
@media (max-width: 1180px) {
  .read-view {
    grid-template-columns: 236px minmax(0, 1fr);
  }
  .read-outline {
    display: none;
  }
  .split-workspace {
    grid-template-columns: minmax(0, 1fr);
  }
  .inspector-panel {
    position: static;
    max-height: none;
  }
}

@media (max-width: 900px) {
  .read-view {
    grid-template-columns: minmax(0, 1fr);
  }
  .read-nav {
    display: none;
  }
  .mobile-nav-trigger:not([hidden]) {
    display: inline-flex;
  }
  .pipeline-strip {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .read-paper-wrap {
    padding: 12px 12px 36px;
  }
  .read-paper {
    padding: 20px 18px 26px;
  }
  .mobile-node-index {
    display: block;
  }
}

@media (max-width: 720px) {
  .topbar {
    grid-template-columns: auto minmax(0, 1fr) auto;
    padding: 0 8px;
    gap: 6px;
  }
  .brand-tag,
  .search-trigger-label,
  .search-kbd,
  .theme-switch {
    display: none;
  }
  .theme-cycle-btn {
    display: inline-flex;
  }
  .brand-name {
    font-size: 13px;
  }
  .brand-link {
    padding: 4px 2px;
  }
  .seg-btn {
    font-size: 11.5px;
    padding: 5px 8px;
  }
  .search-trigger {
    width: 28px;
    padding: 0;
    justify-content: center;
  }
  .topbar-center {
    justify-content: center;
    gap: 4px;
  }
  .atlas-subbar {
    padding: 0 10px;
  }
  .atlas-stats {
    display: none;
  }
  .atlas-panel {
    padding: 12px 12px 28px;
  }
  .pipeline-strip {
    grid-template-columns: minmax(0, 1fr);
  }
  .module-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .matrix-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .readme-card-row {
    grid-template-columns: minmax(0, 1fr);
  }
  .doc-pager {
    grid-template-columns: minmax(0, 1fr);
  }
  .pager-link.is-next {
    grid-column: 1;
    text-align: left;
  }
  .doc-prose {
    font-size: 15.5px;
  }
  .doc-prose h1 {
    font-size: 22px;
  }
  .doc-prose h2 {
    font-size: 18px;
  }
}

@media (max-width: 440px) {
  .brand-name {
    font-size: 12.5px;
  }
  .topbar {
    gap: 4px;
    padding: 0 6px;
  }
  .repo-link {
    width: 26px;
    height: 26px;
  }
  .icon-btn {
    width: 26px;
    height: 26px;
  }
  .search-trigger {
    width: 26px;
    height: 26px;
  }
  .seg-btn {
    padding: 5px 6px;
    font-size: 11px;
  }
}

.mobile-node-group {
  margin-bottom: 12px;
}
.mobile-node-group-title {
  margin: 0 0 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-secondary);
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
  var routeById = new Map();
  DATA.routes.forEach(function (r) { routeById.set(r.id, r); });
  var boardById = new Map();
  DATA.skillBoards.forEach(function (b) { boardById.set(b.id, b); });
  var cmdById = new Map();
  DATA.commands.forEach(function (c) { cmdById.set(c.id, c); });
  var skillById = new Map();
  DATA.skills.forEach(function (s) { skillById.set(s.id, s); });

  var state = {
    mode: 'atlas',
    subview: 'map',
    docId: docById.has('docs/README.md') ? 'docs/README.md' : DATA.docs[0].id,
    anchor: '',
    selectedNodeId: docById.has('docs/README.md') ? 'docs/README.md' : DATA.docs[0].id,
    hoverNodeId: null,
    activeRouteId: null,
    sandboxTarget: {kind: 'module', id: 'worldbook'},
    matrixBoard: 'all',
    matrixHighlight: null,
    themePref: 'system',
    searchIndex: -1,
    searchResults: [],
  };

  var SVG_NS = 'http://www.w3.org/2000/svg';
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

  /* ---------- Theme Management ---------- */
  var ICON_PATHS = {
    light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/>',
    dark: '<path d="M21 12.79A9 9 0 1 1 11.21 3a7 7 0 0 0 9.79 9.79Z"/>',
    system: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8m-4-4v4"/>',
  };

  function getResolvedTheme(pref) {
    if (pref === 'light' || pref === 'dark') return pref;
    return mediaDark.matches ? 'dark' : 'light';
  }

  function syncThemePictures(root) {
    var resolved = getResolvedTheme(state.themePref);
    qsa('picture.ygg-theme-picture', root).forEach(function (pic) {
      var lightSrc = pic.getAttribute('data-light-src');
      var darkSrc = pic.getAttribute('data-dark-src');
      var targetSrc = resolved === 'dark' ? darkSrc : lightSrc;
      var sDark = qs('source[data-theme-source="dark"]', pic);
      var sLight = qs('source[data-theme-source="light"]', pic);
      var img = qs('img', pic);
      if (sDark) sDark.media = resolved === 'dark' ? 'all' : 'not all';
      if (sLight) sLight.media = resolved === 'light' ? 'all' : 'not all';
      if (img && targetSrc && img.getAttribute('src') !== targetSrc) {
        img.setAttribute('src', targetSrc);
      }
    });
  }

  function applyTheme(pref, persist) {
    state.themePref = (pref === 'light' || pref === 'dark') ? pref : 'system';
    var resolved = getResolvedTheme(state.themePref);
    if (colorSchemeMeta) {
      colorSchemeMeta.content = state.themePref === 'system' ? 'light dark' : state.themePref;
    }
    document.documentElement.dataset.themePref = state.themePref;
    document.documentElement.dataset.resolvedTheme = resolved;

    if (persist) {
      try {
        if (state.themePref === 'system') localStorage.removeItem('ygg-docs-theme');
        else localStorage.setItem('ygg-docs-theme', state.themePref);
      } catch (e) {
        // Ignore storage errors under restricted file:// contexts
      }
    }

    qsa('[data-theme-choice]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-theme-choice') === state.themePref ? 'true' : 'false');
    });
    var cycleBtn = qs('#theme-cycle-btn');
    if (cycleBtn) {
      var svg = qs('svg', cycleBtn);
      if (svg) svg.innerHTML = ICON_PATHS[state.themePref] || ICON_PATHS.system;
      var labels = {light: '当前：暖纸亮色，点击切换', dark: '当前：深炭暗色，点击切换', system: '当前：跟随系统，点击切换'};
      cycleBtn.setAttribute('aria-label', labels[state.themePref]);
      cycleBtn.title = labels[state.themePref];
    }
    syncThemePictures(document);
  }

  function initTheme() {
    var stored = 'system';
    try {
      var v = localStorage.getItem('ygg-docs-theme');
      if (v === 'light' || v === 'dark') stored = v;
    } catch (e) {}
    applyTheme(stored, false);

    qsa('[data-theme-choice]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        applyTheme(btn.getAttribute('data-theme-choice'), true);
      });
    });

    var cycleBtn = qs('#theme-cycle-btn');
    if (cycleBtn) {
      cycleBtn.addEventListener('click', function () {
        var order = ['light', 'dark', 'system'];
        var next = order[(order.indexOf(state.themePref) + 1) % order.length];
        applyTheme(next, true);
      });
    }

    if (mediaDark.addEventListener) {
      mediaDark.addEventListener('change', function () {
        if (state.themePref === 'system') applyTheme('system', false);
      });
    }
    window.addEventListener('storage', function (ev) {
      if (ev.key === 'ygg-docs-theme') {
        applyTheme(ev.newValue === 'light' || ev.newValue === 'dark' ? ev.newValue : 'system', false);
      }
    });
  }

  /* ---------- Mode & Subview Chrome ---------- */
  function syncModeChrome() {
    qsa('[data-mode]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-mode') === state.mode ? 'true' : 'false');
    });
    qs('#atlas-view').hidden = state.mode !== 'atlas';
    qs('#read-view').hidden = state.mode !== 'read';
    var drawerBtn = qs('#nav-drawer-open');
    if (drawerBtn) drawerBtn.hidden = state.mode !== 'read';

    qsa('.subtab-btn').forEach(function (btn) {
      var active = btn.getAttribute('data-subview') === state.subview;
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    qs('#panel-map').hidden = state.subview !== 'map';
    qs('#panel-sandbox').hidden = state.subview !== 'sandbox';
    qs('#panel-matrix').hidden = state.subview !== 'matrix';

    var statsEl = qs('#atlas-stats');
    if (statsEl) {
      if (state.subview === 'map') {
        statsEl.textContent = DATA.meta.docCount + ' 篇文档 · ' + DATA.meta.edgeCount + ' 条引用';
      } else if (state.subview === 'sandbox') {
        statsEl.textContent = DATA.sandboxModules.length + ' 项模块 · ' + DATA.routingSteps.length + ' 道工序';
      } else {
        statsEl.textContent = DATA.meta.commandCount + ' 项命令 · ' + DATA.meta.skillsCount + ' 项技能（' + DATA.meta.skillsTag + '）';
      }
    }
  }

  /* ---------- Subview 1: Document Star Map ---------- */
  var mapLayout = null;
  var mapSvgRefs = {nodes: new Map(), edges: []};

  function computeStarMapLayout() {
    var colCount = DATA.groups.length;
    var width = 1080;
    var padX = 24;
    var colGap = 26;
    var colW = (width - padX * 2 - colGap * (colCount - 1)) / colCount;
    var headerY = 30;
    var startY = 66;
    var nodeH = 42;
    var maxItems = 0;
    DATA.groups.forEach(function (g) { if (g.docIds.length > maxItems) maxItems = g.docIds.length; });
    var rowGap = 14;
    var contentH = maxItems * nodeH + Math.max(0, maxItems - 1) * rowGap;
    var height = startY + contentH + 34;

    var nodes = new Map();
    var columns = DATA.groups.map(function (g, ci) {
      var x = padX + ci * (colW + colGap);
      var colTotal = g.docIds.length * nodeH + Math.max(0, g.docIds.length - 1) * rowGap;
      var y0 = startY + (contentH - colTotal) / 2;
      g.docIds.forEach(function (id, ri) {
        nodes.set(id, {
          id: id,
          col: ci,
          x: x,
          y: y0 + ri * (nodeH + rowGap),
          w: colW,
          h: nodeH,
          cx: x + colW / 2,
          cy: y0 + ri * (nodeH + rowGap) + nodeH / 2,
        });
      });
      return {group: g, x: x, w: colW, headerY: headerY};
    });

    return {width: width, height: height, columns: columns, nodes: nodes};
  }

  function buildEdgePath(a, b) {
    if (a.col === b.col) {
      var side = a.col === DATA.groups.length - 1 ? -1 : 1;
      var ax = side > 0 ? a.x + a.w : a.x;
      var bx = side > 0 ? b.x + b.w : b.x;
      var dist = Math.abs(b.cy - a.cy);
      var bow = Math.min(48, 18 + dist * 0.12) * side;
      return 'M ' + ax + ' ' + a.cy + ' C ' + (ax + bow) + ' ' + a.cy + ', ' + (bx + bow) + ' ' + b.cy + ', ' + bx + ' ' + b.cy;
    }
    var goingRight = b.col > a.col;
    var x1 = goingRight ? a.x + a.w : a.x;
    var x2 = goingRight ? b.x : b.x + b.w;
    var dx = Math.abs(x2 - x1);
    var c = Math.max(24, dx * 0.42);
    var cx1 = goingRight ? x1 + c : x1 - c;
    var cx2 = goingRight ? x2 - c : x2 + c;
    return 'M ' + x1 + ' ' + a.cy + ' C ' + cx1 + ' ' + a.cy + ', ' + cx2 + ' ' + b.cy + ', ' + x2 + ' ' + b.cy;
  }

  function svgEl(tag, attrs, parent) {
    var el = document.createElementNS(SVG_NS, tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        el.setAttribute(k, String(attrs[k]));
      });
    }
    if (parent) parent.appendChild(el);
    return el;
  }

  function renderStarMapOnce() {
    var strip = qs('#route-strip');
    strip.innerHTML = '<span class="strip-label">阅读路线</span>';
    DATA.routes.forEach(function (route) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ghost-btn';
      btn.setAttribute('data-route-id', route.id);
      btn.setAttribute('aria-pressed', 'false');
      btn.title = route.description;
      btn.textContent = route.label;
      btn.addEventListener('click', function () {
        state.activeRouteId = state.activeRouteId === route.id ? null : route.id;
        if (state.activeRouteId) {
          state.selectedNodeId = route.docs[0];
        }
        updateStarMapState();
        renderMapInspector();
      });
      strip.appendChild(btn);
    });

    qs('#route-clear-btn').addEventListener('click', function () {
      state.activeRouteId = null;
      updateStarMapState();
      renderMapInspector();
    });

    mapLayout = computeStarMapLayout();
    var svg = svgEl('svg', {
      viewBox: '0 0 ' + mapLayout.width + ' ' + mapLayout.height,
      class: 'star-map-svg',
      role: 'img',
      'aria-label': '文档分层引用星图',
    });

    var defs = svgEl('defs', null, svg);
    var mkActive = svgEl('marker', {id: 'arr-active', viewBox: '0 0 8 8', refX: '7', refY: '4', markerWidth: '6', markerHeight: '6', orient: 'auto-start-reverse'}, defs);
    svgEl('path', {d: 'M 0 1 L 7 4 L 0 7 z', fill: 'currentColor', style: 'color:var(--edge-active)'}, mkActive);
    var mkRoute = svgEl('marker', {id: 'arr-route', viewBox: '0 0 8 8', refX: '7', refY: '4', markerWidth: '6', markerHeight: '6', orient: 'auto-start-reverse'}, defs);
    svgEl('path', {d: 'M 0 1 L 7 4 L 0 7 z', fill: 'currentColor', style: 'color:var(--semantic-warning)'}, mkRoute);

    // Column headers & subtle dividers
    mapLayout.columns.forEach(function (col, idx) {
      var ht = svgEl('text', {x: col.x + col.w / 2, y: col.headerY, 'text-anchor': 'middle', class: 'map-col-header'}, svg);
      ht.textContent = col.group.label;
      var st = svgEl('text', {x: col.x + col.w / 2, y: col.headerY + 15, 'text-anchor': 'middle', class: 'map-col-sub'}, svg);
      st.textContent = col.group.docIds.length + ' 篇';
      if (idx > 0) {
        svgEl('line', {x1: col.x - 13, y1: 16, x2: col.x - 13, y2: mapLayout.height - 16, class: 'map-col-divider'}, svg);
      }
    });

    var edgeLayer = svgEl('g', {class: 'map-edges'}, svg);
    mapSvgRefs.edges = [];
    DATA.edges.forEach(function (edge) {
      var a = mapLayout.nodes.get(edge.from);
      var b = mapLayout.nodes.get(edge.to);
      if (!a || !b) return;
      var p = svgEl('path', {
        d: buildEdgePath(a, b),
        class: 'map-edge',
        'data-from': edge.from,
        'data-to': edge.to,
      }, edgeLayer);
      mapSvgRefs.edges.push({el: p, from: edge.from, to: edge.to, isRoute: false});
    });

    var routeEdgeLayer = svgEl('g', {class: 'map-route-edges'}, svg);
    routeEdgeLayer.setAttribute('id', 'map-route-edges');

    var nodeLayer = svgEl('g', {class: 'map-nodes'}, svg);
    mapSvgRefs.nodes = new Map();
    DATA.docs.forEach(function (doc) {
      var pos = mapLayout.nodes.get(doc.id);
      if (!pos) return;
      var g = svgEl('g', {
        class: 'map-node',
        tabindex: '0',
        role: 'button',
        'data-doc-id': doc.id,
        'aria-label': doc.shortTitle + '，引用 ' + doc.outgoing.length + ' 篇，被引用 ' + doc.incoming.length + ' 篇',
      }, nodeLayer);
      svgEl('rect', {x: pos.x, y: pos.y, width: pos.w, height: pos.h, rx: 8, class: 'node-box'}, g);
      var label = doc.shortTitle;
      if (label.length > 10) label = label.slice(0, 9) + '…';
      var t = svgEl('text', {x: pos.x + 11, y: pos.y + 18, class: 'node-title'}, g);
      t.textContent = label;
      var m = svgEl('text', {x: pos.x + 11, y: pos.y + 33, class: 'node-meta'}, g);
      m.textContent = '入 ' + doc.incoming.length + ' · 出 ' + doc.outgoing.length;

      var badgeBg = svgEl('circle', {cx: pos.x + pos.w - 13, cy: pos.y + 13, r: 9, class: 'route-step-bg', visibility: 'hidden'}, g);
      var badgeTx = svgEl('text', {x: pos.x + pos.w - 13, y: pos.y + 13, class: 'route-step-num', visibility: 'hidden'}, g);

      g.addEventListener('mouseenter', function () {
        state.hoverNodeId = doc.id;
        updateStarMapState();
      });
      g.addEventListener('mouseleave', function () {
        if (state.hoverNodeId === doc.id) {
          state.hoverNodeId = null;
          updateStarMapState();
        }
      });
      g.addEventListener('focus', function () {
        state.hoverNodeId = doc.id;
        updateStarMapState();
      });
      g.addEventListener('blur', function () {
        if (state.hoverNodeId === doc.id) {
          state.hoverNodeId = null;
          updateStarMapState();
        }
      });
      g.addEventListener('click', function () {
        state.selectedNodeId = doc.id;
        updateStarMapState();
        renderMapInspector();
      });
      g.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          state.selectedNodeId = doc.id;
          updateStarMapState();
          renderMapInspector();
        }
      });

      mapSvgRefs.nodes.set(doc.id, {el: g, badgeBg: badgeBg, badgeTx: badgeTx});
    });

    qs('#star-map-host').appendChild(svg);

    // Compact node list for mobile reading ease
    var mobileHost = qs('#mobile-node-index');
    mobileHost.innerHTML = DATA.groups.map(function (g) {
      var chips = g.docIds.map(function (id) {
        var d = docById.get(id);
        return '<button type="button" class="chip-btn" data-mobile-node="' + esc(id) + '">' + esc(d.shortTitle) + '</button>';
      }).join('');
      return '<div class="mobile-node-group"><h3 class="mobile-node-group-title">' + esc(g.label) + '</h3><div class="chip-wrap">' + chips + '</div></div>';
    }).join('');
    qsa('[data-mobile-node]', mobileHost).forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.selectedNodeId = btn.getAttribute('data-mobile-node');
        updateStarMapState();
        renderMapInspector();
      });
    });
  }

  function updateStarMapState() {
    var route = state.activeRouteId ? routeById.get(state.activeRouteId) : null;
    var routeMap = new Map();
    if (route) {
      route.docs.forEach(function (id, idx) { routeMap.set(id, idx + 1); });
    }
    qsa('[data-route-id]').forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-route-id') === state.activeRouteId ? 'true' : 'false');
    });
    qs('#route-clear-btn').hidden = !route;

    var routeLayer = qs('#map-route-edges');
    if (routeLayer) {
      routeLayer.innerHTML = '';
      if (route) {
        for (var i = 0; i < route.docs.length - 1; i++) {
          var a = mapLayout.nodes.get(route.docs[i]);
          var b = mapLayout.nodes.get(route.docs[i + 1]);
          if (!a || !b) continue;
          var p = svgEl('path', {d: buildEdgePath(a, b), class: 'map-edge is-route'}, routeLayer);
          p.setAttribute('marker-end', 'url(#arr-route)');
        }
      }
    }

    var focusId = state.hoverNodeId || state.selectedNodeId;
    var focusDoc = focusId ? docById.get(focusId) : null;
    var neighbors = new Set();
    if (focusDoc) {
      neighbors.add(focusDoc.id);
      focusDoc.incoming.forEach(function (id) { neighbors.add(id); });
      focusDoc.outgoing.forEach(function (id) { neighbors.add(id); });
    }

    mapSvgRefs.edges.forEach(function (ref) {
      var connected = !route && focusDoc && (ref.from === focusDoc.id || ref.to === focusDoc.id);
      var hoverConnected = state.hoverNodeId && (ref.from === state.hoverNodeId || ref.to === state.hoverNodeId);
      var isActive = Boolean(hoverConnected || connected);
      ref.el.classList.toggle('is-active', isActive);
      ref.el.classList.toggle('is-dim', Boolean((route || focusDoc) && !isActive));
      if (isActive) ref.el.setAttribute('marker-end', 'url(#arr-active)');
      else ref.el.removeAttribute('marker-end');
    });

    mapSvgRefs.nodes.forEach(function (ref, id) {
      var step = routeMap.get(id);
      var isSelected = id === state.selectedNodeId;
      var isConnected = !route && focusDoc && neighbors.has(id) && !isSelected;
      var dim = route ? !step : Boolean(focusDoc && !neighbors.has(id));
      ref.el.classList.toggle('is-selected', isSelected);
      ref.el.classList.toggle('is-connected', isConnected);
      ref.el.classList.toggle('is-route', Boolean(step));
      ref.el.classList.toggle('is-dim', dim && !isSelected);
      ref.badgeBg.setAttribute('visibility', step ? 'visible' : 'hidden');
      ref.badgeTx.setAttribute('visibility', step ? 'visible' : 'hidden');
      if (step) ref.badgeTx.textContent = String(step);
    });
  }

  function renderMapInspector() {
    var doc = docById.get(state.selectedNodeId) || DATA.docs[0];
    var group = groupById.get(doc.group);
    var host = qs('#map-inspector');
    var h2s = doc.headings.filter(function (h) { return h.level === 2; }).slice(0, 12);
    var route = state.activeRouteId ? routeById.get(state.activeRouteId) : null;

    var routeHtml = '';
    if (route) {
      var rChips = route.docs.map(function (id, idx) {
        var rd = docById.get(id);
        return '<button type="button" class="chip-btn" data-select-node="' + esc(id) + '"><span class="chip-index">' + (idx + 1) + '</span>' + esc(rd.shortTitle) + '</button>';
      }).join('');
      routeHtml = '<div class="inspector-block"><h3 class="inspector-label">当前路线：' + esc(route.label) + '</h3><p class="inspector-value">' + esc(route.description) + '</p><div class="chip-wrap">' + rChips + '</div></div>';
    }

    var h2Html = h2s.length
      ? '<div class="inspector-block"><h3 class="inspector-label">章节直跳</h3><div class="chip-wrap">' +
        h2s.map(function (h) {
          return '<a class="chip-btn" href="' + esc(makeHash({doc: doc.id, sec: h.slug})) + '">' + esc(h.text) + '</a>';
        }).join('') + '</div></div>'
      : '';

    var relOut = doc.outgoing.length
      ? doc.outgoing.map(function (id) {
          var target = docById.get(id);
          return '<button type="button" class="chip-btn" data-select-node="' + esc(id) + '">' + esc(target.shortTitle) + '</button>';
        }).join('')
      : '<span class="inspector-value">无</span>';
    var relIn = doc.incoming.length
      ? doc.incoming.map(function (id) {
          var target = docById.get(id);
          return '<button type="button" class="chip-btn" data-select-node="' + esc(id) + '">' + esc(target.shortTitle) + '</button>';
        }).join('')
      : '<span class="inspector-value">无</span>';

    host.innerHTML =
      '<div class="inspector-header">' +
        '<h2 class="inspector-title">' + esc(doc.title) + '</h2>' +
        '<div class="inspector-meta-row">' +
          '<span class="meta-pill">' + esc(group ? group.label : '') + '</span>' +
          '<span>' + doc.charCount + ' 字</span>' +
          '<span>入 ' + doc.incoming.length + ' · 出 ' + doc.outgoing.length + '</span>' +
        '</div>' +
        '<div class="inspector-meta-row"><code>' + esc(doc.id) + '</code></div>' +
      '</div>' +
      '<p class="inspector-summary">' + esc(doc.summary || '点击下方按钮阅读正文。') + '</p>' +
      '<a class="primary-btn full-width-btn" href="' + esc(makeHash({doc: doc.id})) + '">打开正文</a>' +
      h2Html +
      '<div class="inspector-block"><h3 class="inspector-label">引用文档</h3><div class="chip-wrap">' + relOut + '</div></div>' +
      '<div class="inspector-block"><h3 class="inspector-label">被引用来源</h3><div class="chip-wrap">' + relIn + '</div></div>' +
      routeHtml;

    qsa('[data-select-node]', host).forEach(function (btn) {
      btn.addEventListener('click', function () {
        state.selectedNodeId = btn.getAttribute('data-select-node');
        updateStarMapState();
        renderMapInspector();
      });
    });
  }

  /* ---------- Subview 2: Work Sandbox ---------- */
  function renderSandboxOnce() {
    var modHost = qs('#sandbox-modules');
    modHost.innerHTML = DATA.sandboxModules.map(function (mod) {
      return '<button type="button" class="sandbox-tile" data-sandbox-kind="module" data-sandbox-id="' + esc(mod.id) + '" aria-pressed="false">' +
        '<div class="tile-top"><span class="tile-name">' + esc(mod.name) + '</span><span class="meta-pill tone-' + esc(mod.zone) + '">' + esc(mod.kind === 'dir' ? '目录' : '文件') + '</span></div>' +
        '<p class="tile-desc">' + esc(mod.summary) + '</p>' +
      '</button>';
    }).join('');

    var pipeHost = qs('#routing-pipeline');
    pipeHost.innerHTML = DATA.routingSteps.map(function (st) {
      return '<button type="button" class="stage-card" data-sandbox-kind="step" data-sandbox-id="' + esc(st.id) + '" aria-pressed="false">' +
        '<span class="stage-num">' + esc(st.step) + '</span>' +
        '<span class="stage-name">' + esc(st.name) + '</span>' +
        '<p class="stage-brief">' + esc(st.summary) + '</p>' +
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

    var host = qs('#sandbox-inspector');
    var item = null;
    if (state.sandboxTarget.kind === 'step') {
      item = DATA.routingSteps.find(function (s) { return s.id === state.sandboxTarget.id; }) || DATA.routingSteps[0];
      var sLinks = item.docLinks.map(function (l) {
        return '<a class="chip-btn" href="' + esc(makeHash({doc: l.doc, sec: l.anchor})) + '">' + esc(l.label) + '</a>';
      }).join('');
      host.innerHTML =
        '<div class="inspector-header">' +
          '<h2 class="inspector-title">' + esc(item.step + ' · ' + item.name) + '</h2>' +
          '<div class="inspector-meta-row"><span class="meta-pill tone-engine">路由阶段</span></div>' +
        '</div>' +
        '<p class="inspector-summary">' + esc(item.summary) + '</p>' +
        '<div class="inspector-block"><h3 class="inspector-label">数据流向</h3><p class="inspector-value">' + esc(item.io) + '</p></div>' +
        '<div class="inspector-block"><h3 class="inspector-label">客户端入口</h3><p class="inspector-value">' + esc(item.clientEntry) + '</p></div>' +
        '<div class="inspector-block"><h3 class="inspector-label">命令行入口</h3><p class="inspector-value"><code>' + esc(item.cliEntry) + '</code></p></div>' +
        '<div class="inspector-block"><h3 class="inspector-label">规范文档</h3><div class="chip-wrap">' + sLinks + '</div></div>';
      return;
    }

    item = DATA.sandboxModules.find(function (m) { return m.id === state.sandboxTarget.id; }) || DATA.sandboxModules[0];
    var mLinks = item.docLinks.map(function (l) {
      return '<a class="chip-btn" href="' + esc(makeHash({doc: l.doc, sec: l.anchor})) + '">' + esc(l.label) + '</a>';
    }).join('');
    host.innerHTML =
      '<div class="inspector-header">' +
        '<h2 class="inspector-title"><code>' + esc(item.name) + '</code></h2>' +
        '<div class="inspector-meta-row"><span class="meta-pill tone-' + esc(item.zone) + '">' + esc(item.boundary) + '</span></div>' +
      '</div>' +
      '<p class="inspector-summary">' + esc(item.summary) + '</p>' +
      '<div class="inspector-block"><h3 class="inspector-label">结构速览</h3><pre class="inspector-code">' + esc(item.structure) + '</pre></div>' +
      '<div class="inspector-block"><h3 class="inspector-label">客户端入口</h3><p class="inspector-value">' + esc(item.clientEntry) + '</p></div>' +
      '<div class="inspector-block"><h3 class="inspector-label">命令行入口</h3><p class="inspector-value"><code>' + esc(item.cliEntry) + '</code></p></div>' +
      '<div class="inspector-block"><h3 class="inspector-label">规范文档</h3><div class="chip-wrap">' + mLinks + '</div></div>';
  }

  /* ---------- Subview 3: Commands & Skills Matrix ---------- */
  function renderMatrixOnce() {
    var filters = qs('#matrix-filters');
    var items = [{id: 'all', label: '全部'}].concat(DATA.skillBoards);
    filters.innerHTML = items.map(function (b) {
      return '<button type="button" class="ghost-btn" data-board-filter="' + esc(b.id) + '" aria-pressed="' + (b.id === 'all' ? 'true' : 'false') + '">' + esc(b.label) + '</button>';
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

    qs('#matrix-summary').textContent = '当前显示 ' + cmds.length + ' 项命令 · ' + skills.length + ' 项技能（锁定 ' + DATA.meta.skillsTag + '）';
    qs('#matrix-cmd-heading').textContent = 'ygg 命令（' + cmds.length + '）';
    qs('#matrix-skill-heading').textContent = '官方技能（' + skills.length + '）';

    var cmdHost = qs('#matrix-commands');
    cmdHost.innerHTML = cmds.map(function (cmd) {
      var board = boardById.get(cmd.board);
      var skillChips = cmd.skills.map(function (sid) {
        var sk = skillById.get(sid);
        return '<button type="button" class="chip-btn" data-matrix-hl-skill="' + esc(sid) + '">' + esc(sk ? sk.name : sid) + '</button>';
      }).join('');
      return '<article class="matrix-card" data-cmd-card="' + esc(cmd.id) + '">' +
        '<div class="matrix-card-head"><h3 class="matrix-card-title"><code>' + esc(cmd.name) + '</code></h3><span class="meta-pill">' + esc(cmd.mode) + '</span></div>' +
        '<div class="matrix-card-sub">' + esc(board ? board.label : '') + '</div>' +
        '<p class="matrix-card-desc">' + esc(cmd.summary) + '</p>' +
        '<pre class="inspector-code">' + esc(cmd.syntax) + '</pre>' +
        '<div class="matrix-card-foot">' +
          '<div class="matrix-inline-links">' + (skillChips || '<span class="matrix-card-sub">无直连技能</span>') + '</div>' +
          '<a class="text-link" href="' + esc(makeHash({doc: cmd.doc, sec: cmd.anchor})) + '">查看参考</a>' +
        '</div>' +
      '</article>';
    }).join('');

    var skillHost = qs('#matrix-skills');
    skillHost.innerHTML = skills.map(function (sk) {
      var board = boardById.get(sk.board);
      var cmdChips = sk.commands.map(function (cid) {
        var c = cmdById.get(cid);
        return '<a class="chip-btn" href="' + esc(makeHash({doc: c.doc, sec: c.anchor})) + '"><code>' + esc(c.name) + '</code></a>';
      }).join('');
      return '<article class="matrix-card" data-skill-card="' + esc(sk.id) + '">' +
        '<div class="matrix-card-head"><h3 class="matrix-card-title">' + esc(sk.name) + '</h3><span class="meta-pill">' + esc(sk.id) + '</span></div>' +
        '<div class="matrix-card-sub">' + esc(board ? board.label : '') + '</div>' +
        '<p class="matrix-card-desc">' + esc(sk.summary) + '</p>' +
        '<div class="matrix-card-foot">' +
          '<div class="matrix-inline-links">' + (cmdChips || '<span class="matrix-card-sub">纯协作流程</span>') + '</div>' +
          '<a class="text-link" href="' + esc(makeHash({doc: sk.doc.doc, sec: sk.doc.anchor})) + '">' + esc(sk.doc.label) + '</a>' +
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

  /* ---------- Mode 2: Reading Mode ---------- */
  function buildNavHtml(activeDocId) {
    return DATA.groups.map(function (group) {
      var lis = group.docIds.map(function (id) {
        var d = docById.get(id);
        var current = id === activeDocId ? ' aria-current="page"' : '';
        return '<li><a class="nav-item-link" href="' + esc(makeHash({doc: id})) + '"' + current + '>' + esc(d.shortTitle) + '</a></li>';
      }).join('');
      return '<div class="nav-group"><h2 class="nav-group-title">' + esc(group.label) + '</h2><ul class="nav-list">' + lis + '</ul></div>';
    }).join('');
  }

  var outlineObserver = null;

  function renderReadDoc(docId, anchor) {
    var doc = docById.get(docId) || DATA.docs[0];
    state.docId = doc.id;
    state.selectedNodeId = doc.id;

    var navHtml = buildNavHtml(doc.id);
    qs('#read-nav').innerHTML = navHtml;
    qs('#drawer-nav-body').innerHTML = navHtml;

    var group = groupById.get(doc.group);
    qs('#doc-meta-bar').innerHTML =
      '<span>' + esc(group ? group.label : '') + ' · <code>' + esc(doc.id) + '</code></span>' +
      '<span>' + doc.charCount + ' 字</span>';

    var prose = qs('#doc-prose');
    prose.innerHTML = doc.html;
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

    // Prev / Next pager
    var idx = doc.order;
    var prev = idx > 0 ? DATA.docs[idx - 1] : null;
    var next = idx + 1 < DATA.docs.length ? DATA.docs[idx + 1] : null;
    var pager = '';
    if (prev) {
      pager += '<a class="pager-link" href="' + esc(makeHash({doc: prev.id})) + '"><span class="pager-dir">上一篇</span><span class="pager-title">' + esc(prev.shortTitle) + '</span></a>';
    }
    if (next) {
      pager += '<a class="pager-link is-next" href="' + esc(makeHash({doc: next.id})) + '"><span class="pager-dir">下一篇</span><span class="pager-title">' + esc(next.shortTitle) + '</span></a>';
    }
    qs('#doc-pager').innerHTML = pager;

    // Right outline TOC
    var tocHost = qs('#outline-toc');
    var tocHeadings = doc.headings.filter(function (h) { return h.level === 2 || h.level === 3; });
    if (tocHeadings.length === 0) {
      tocHost.innerHTML = '<span class="inspector-value">无二级小节</span>';
    } else {
      tocHost.innerHTML = tocHeadings.map(function (h) {
        return '<a class="toc-link level-' + h.level + '" data-toc-slug="' + esc(h.slug) + '" href="' + esc(makeHash({doc: doc.id, sec: h.slug})) + '">' + esc(h.text) + '</a>';
      }).join('');
    }

    // Related docs
    var relHost = qs('#outline-relations');
    var relParts = [];
    if (doc.outgoing.length) {
      relParts.push('<div><div class="rel-sub">引用文档</div><div class="chip-wrap">' +
        doc.outgoing.map(function (id) {
          return '<a class="chip-btn" href="' + esc(makeHash({doc: id})) + '">' + esc(docById.get(id).shortTitle) + '</a>';
        }).join('') + '</div></div>');
    }
    if (doc.incoming.length) {
      relParts.push('<div><div class="rel-sub">被引用来源</div><div class="chip-wrap">' +
        doc.incoming.map(function (id) {
          return '<a class="chip-btn" href="' + esc(makeHash({doc: id})) + '">' + esc(docById.get(id).shortTitle) + '</a>';
        }).join('') + '</div></div>');
    }
    relHost.innerHTML = relParts.length ? relParts.join('') : '<span class="inspector-value">暂无关联</span>';

    // Scroll spy
    if (outlineObserver) outlineObserver.disconnect();
    if ('IntersectionObserver' in window && tocHeadings.length > 0) {
      var headingsEls = qsa('h2[id], h3[id]', prose);
      outlineObserver = new IntersectionObserver(function (entries) {
        var visible = entries.filter(function (e) { return e.isIntersecting; });
        if (!visible.length) return;
        var slug = visible[0].target.getAttribute('id');
        qsa('.toc-link', tocHost).forEach(function (a) {
          a.classList.toggle('is-active', a.getAttribute('data-toc-slug') === slug);
        });
      }, {rootMargin: '-60px 0px -70% 0px', threshold: 0});
      headingsEls.forEach(function (el) { outlineObserver.observe(el); });
    }

    // Scroll to target anchor or top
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
      qsa('.toc-link').forEach(function (a) {
        a.classList.toggle('is-active', a.getAttribute('data-toc-slug') === anchor);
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

  /* ---------- Search Modal ---------- */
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
            var snip = sec.text;
            if (bIdx > 24) snip = '…' + sec.text.slice(Math.max(0, bIdx - 24), bIdx + 90);
            else snip = sec.text.slice(0, 114);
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
        var idx = Number(btn.getAttribute('data-search-idx'));
        chooseSearchResult(idx);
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
    if (!searchDialog.open) {
      searchDialog.showModal();
    }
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

    // Light dismiss fallback for browsers lacking <dialog closedby>
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      var outside = function (e, dlg) {
        var r = dlg.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      var pressedOut = false;
      searchDialog.addEventListener('pointerdown', function (e) { pressedOut = outside(e, searchDialog); });
      searchDialog.addEventListener('pointerup', function (e) { if (pressedOut && outside(e, searchDialog)) searchDialog.close(); });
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

    function openDrawer() {
      drawer.showModal();
      openBtn.setAttribute('aria-expanded', 'true');
      scroller.scrollTo({left: 0, behavior: 'auto'});
    }

    function closeDrawer() {
      if (drawer.open) drawer.close();
      openBtn.setAttribute('aria-expanded', 'false');
    }

    openBtn.addEventListener('click', openDrawer);
    closeBtn.addEventListener('click', closeDrawer);
    drawer.addEventListener('click', function (ev) {
      if (!sheet.contains(ev.target)) closeDrawer();
      var link = ev.target.closest ? ev.target.closest('a[href^="#"]') : null;
      if (link) closeDrawer();
    });
    drawer.addEventListener('close', function () {
      openBtn.setAttribute('aria-expanded', 'false');
    });

    if (!CSS.supports('animation-timeline', 'scroll()')) {
      scroller.addEventListener('scroll', function () {
        var w = sheet.offsetWidth || 1;
        var ratio = Math.max(0, Math.min(1, 1 - scroller.scrollLeft / w));
        drawer.style.setProperty('--drawer-backdrop', String(ratio));
      });
    }
  }

  /* ---------- Hash Routing ---------- */
  function applyRouteFromHash() {
    var raw = location.hash ? location.hash.slice(1) : '';
    var p = new URLSearchParams(raw);
    var docParam = p.get('doc');
    var secParam = p.get('sec') || '';
    var viewParam = p.get('view');
    var subParam = p.get('sub');
    var focusParam = p.get('focus');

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

    var prevSub = state.subview;
    var prevMode = state.mode;
    state.mode = viewParam === 'read' ? 'read' : 'atlas';
    if (subParam === 'map' || subParam === 'sandbox' || subParam === 'matrix') {
      state.subview = subParam;
    }
    if (focusParam && docById.has(focusParam)) {
      state.selectedNodeId = focusParam;
      state.activeRouteId = null;
    }
    syncModeChrome();
    if (state.mode === 'atlas') {
      updateStarMapState();
      renderMapInspector();
      updateSandbox();
      renderMatrix();
      if (prevMode !== 'atlas' || prevSub !== state.subview) {
        window.scrollTo({top: 0, behavior: 'auto'});
      }
    } else {
      renderReadDoc(state.docId, secParam);
    }
  }

  /* ---------- Global Click Controls ---------- */
  function initControls() {
    qsa('[data-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var targetMode = btn.getAttribute('data-mode');
        if (targetMode === 'read') {
          navigateHash(makeHash({doc: state.docId}));
        } else {
          navigateHash(makeHash({view: 'atlas', sub: state.subview, focus: state.selectedNodeId}));
        }
      });
    });

    qsa('.subtab-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var sub = btn.getAttribute('data-subview');
        navigateHash(makeHash({view: 'atlas', sub: sub}));
      });
    });

    qs('#locate-in-graph-btn').addEventListener('click', function () {
      navigateHash(makeHash({view: 'atlas', sub: 'map', focus: state.docId}));
    });
  }

  /* ---------- Boot ---------- */
  initTheme();
  renderStarMapOnce();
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
