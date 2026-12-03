import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {
  clampLayoutSizes,
  DEFAULT_LAYOUT_SIZES,
  LAYOUT_STORAGE_KEY,
  loadLayoutSizes,
  resizeLayoutPanel,
  restoredPanelSize,
  saveLayoutSizes,
} from '../src/utils/layoutSizes.ts';

const both = {left: true, right: true};
const desktop = {width: 1600, height: 800};

test('三栏默认、比例上限、最小尺寸及窄窗口编辑区余量', () => {
  assert.deepEqual(clampLayoutSizes(DEFAULT_LAYOUT_SIZES, desktop, both), {left: 276, right: 320, bottom: 204});
  assert.deepEqual(clampLayoutSizes({left: 1, right: 2, bottom: 3}, desktop, both), {left: 180, right: 220, bottom: 120});
  assert.deepEqual(clampLayoutSizes({left: 1000, right: 1000, bottom: 1000}, desktop, both), {left: 520, right: 560, bottom: 520});

  const narrower = {width: 1000, height: 420};
  const start = {left: 276, right: 220, bottom: 204};
  assert.equal(resizeLayoutPanel('left', 1000, start, narrower), 400);
  assert.equal(resizeLayoutPanel('right', 1000, start, narrower), 444);
  assert.equal(resizeLayoutPanel('right', 1000, {...start, left: 180}, narrower), 450);
  assert.equal(resizeLayoutPanel('bottom', 1000, start, narrower), 212);
  assert.equal(resizeLayoutPanel('bottom', 1000, start, {width: 1000, height: 468}), 260);

  for (const width of [1000, 680, 500, 280, 250]) {
    const sizes = clampLayoutSizes({left: 520, right: 560, bottom: 500}, {width, height: 290}, both);
    assert.ok(width - sizes.left - sizes.right >= Math.min(280, width));
    assert.ok(sizes.left >= 0 && sizes.right >= 0 && sizes.bottom === 82);
  }

  const hidden = clampLayoutSizes({left: 520, right: 560, bottom: 204}, narrower, {left: false, right: true});
  assert.equal(hidden.left, 0);
  assert.equal(hidden.right, 450);
});

test('复位仅重置双击目标，尺寸存储记忆与损坏/禁用容错', () => {
  const saved = {left: 340, right: 365, bottom: 275};
  assert.deepEqual(restoredPanelSize(saved, 'left'), {...saved, left: 276});
  assert.deepEqual(restoredPanelSize(saved, 'right'), {...saved, right: 320});
  assert.deepEqual(restoredPanelSize(saved, 'bottom'), {...saved, bottom: 204});

  const local = new Map();
  const storage = {setItem: (key, value) => local.set(key, value), getItem: key => local.get(key) ?? null};
  assert.deepEqual(loadLayoutSizes(storage), DEFAULT_LAYOUT_SIZES);
  saveLayoutSizes(storage, saved);
  assert.deepEqual(JSON.parse(local.get('ygg-studio:layout-sizes')), saved);
  assert.deepEqual(loadLayoutSizes(storage), saved);

  local.set(LAYOUT_STORAGE_KEY, '{');
  assert.deepEqual(loadLayoutSizes(storage), DEFAULT_LAYOUT_SIZES);
  local.set(LAYOUT_STORAGE_KEY, '{"left":"240","right":340,"bottom":-1}');
  assert.deepEqual(loadLayoutSizes(storage), {left: 276, right: 340, bottom: 204});
  assert.deepEqual(loadLayoutSizes({getItem() { throw new Error('blocked'); }}), DEFAULT_LAYOUT_SIZES);
  assert.doesNotThrow(() => saveLayoutSizes({setItem() { throw new Error('full'); }}, saved));
});

test('三个分隔条的交互和暗亮主题样式，终端由 ResizeObserver 原地调整', async () => {
  const [app, css, terminal] = await Promise.all([
    readFile(new URL('../src/App.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/styles/studio.css', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/BottomTerminalPanel.tsx', import.meta.url), 'utf8'),
  ]);
  for (const panel of ['left', 'right', 'bottom']) assert.ok(app.includes(`renderSeparator('${panel}')`));
  assert.match(app, /role="separator"/);
  assert.match(app, /aria-orientation=\{bottom \? 'horizontal' : 'vertical'\}/);
  assert.match(app, /onDoubleClick=.*restoredPanelSize/);
  assert.match(app, /setPointerCapture/);
  assert.match(app, /onLostPointerCapture/);
  assert.match(app, /addEventListener\('resize'/);
  assert.match(css, /\.studio-resize-column\s*\{[^}]*width: 6px;[^}]*cursor: col-resize;/);
  assert.match(css, /\.studio-resize-row\s*\{[^}]*height: 6px;[^}]*cursor: row-resize;/);
  assert.match(css, /\.studio-resize-handle\[data-dragging\]::before\s*\{[^}]*background: var\(--accent\)/);
  assert.match(css, /\[data-theme="dark"\]\s*\{[^}]*--accent:\s*#[a-f\d]{6};/i);
  assert.match(css, /\[data-theme="light"\]\s*\{[^}]*--accent:\s*#[a-f\d]{6};/i);
  assert.match(css, /\.studio-shell\.is-resizing \*\s*\{[^}]*user-select: none/);
  assert.match(terminal, /const resizeSession = \(\) => \{[^}]*if \(!sessionId[^}]*void termBridge\.resize\(sessionId,\s*lastCols,\s*lastRows\)/);
  assert.match(terminal, /const fit = \(\) => \{\s*if \(mount\.clientWidth === 0 \|\| mount\.clientHeight === 0\) return;\s*try \{\s*fitAddon\.fit\(\);\s*\} catch \{\s*return;\s*\}\s*resizeSession\(\);\s*\};/);
  assert.match(terminal, /const scheduleFit = \(\) => \{[^}]*requestAnimationFrame\(\(\) => \{\s*fitFrame = undefined;\s*fit\(\);\s*\}\);\s*\};/);
  assert.match(terminal, /new ResizeObserver\(cb\)/);
  assert.match(terminal, /const resizeObserver = this\.deps\.createResizeObserver\(\(\) => \{\s*this\.deps\.clearTimeout\(fitTimer\);\s*if \(mount\.clientWidth === 0 \|\| mount\.clientHeight === 0\) return;\s*fitTimer = this\.deps\.setTimeout\(scheduleFit, 80\);\s*\}\);\s*resizeObserver\.observe\(mount\);/);
  assert.ok(!/<BottomTerminalPanel\s+key=/.test(app), '尺寸变更不应导致终端重新挂载');
  assert.ok(!/<TerminalSessionPool\s+key=/.test(app), '尺寸变更不应导致终端池重新挂载');
});
