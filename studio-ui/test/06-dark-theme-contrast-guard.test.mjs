import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = path.resolve(HERE, '..');

function relativeLuminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(hexA, hexB) {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function extractCssVar(block, name) {
  const m = block.match(new RegExp(`${name}\\s*:\\s*(#[0-9a-fA-F]{6})\\s*;`));
  assert.ok(m, `未在暗色主题块找到十六进制颜色变量 ${name}`);
  return m[1].toLowerCase();
}

test('R2 studio.css 暗色模式 color-scheme、option 样式、按钮 appearance 与 WCAG AA 对比度守卫', async () => {
  const css = await fs.readFile(path.join(STUDIO_ROOT, 'src', 'styles', 'studio.css'), 'utf8');

  const darkBlockMatch = css.match(/:root,\s*\[data-theme="dark"\]\s*\{([\s\S]*?)\}/);
  assert.ok(darkBlockMatch, 'studio.css 须包含 :root, [data-theme="dark"] 块');
  const darkBlock = darkBlockMatch[1];

  const lightBlockMatch = css.match(/\[data-theme="light"\]\s*\{([\s\S]*?)\}/);
  assert.ok(lightBlockMatch, 'studio.css 须包含 [data-theme="light"] 块');
  const lightBlock = lightBlockMatch[1];

  // 1. color-scheme 声明
  assert.match(darkBlock, /color-scheme\s*:\s*dark\s*;/, '暗色主题须声明 color-scheme: dark');
  assert.match(lightBlock, /color-scheme\s*:\s*light\s*;/, '浅色主题须声明 color-scheme: light');

  // 2. select option / .select option 显式深色背景与前景色
  const optionMatch = css.match(/select option\s*,\s*\.select option\s*\{([\s\S]*?)\}/);
  assert.ok(optionMatch, 'studio.css 须声明 select option, .select option 样式');
  assert.match(optionMatch[1], /background\s*:\s*var\(--bg-surface\)\s*;/);
  assert.match(optionMatch[1], /color\s*:\s*var\(--text\)\s*;/);

  // 3. placeholder 高可读样式
  assert.match(css, /::placeholder[\s\S]*?color\s*:\s*var\(--text-faint\)\s*;/);

  // 4. 关键交互控件声明 appearance: none，阻断 WebKitGTK 浅色按钮样式渗透
  for (const selector of [
    '.btn',
    '.card',
    '.tree-row',
    '.panel-tab',
    '.editor-tab',
    '.dropdown-item',
    '.welcome-recent-item',
    '.cmd-chip',
  ]) {
    const escaped = selector.replace('.', '\\.');
    const rule = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`));
    assert.ok(rule, `未找到样式规则 ${selector}`);
    assert.match(rule[1], /appearance\s*:\s*none\s*;/, `${selector} 须声明 appearance: none`);
    assert.match(rule[1], /color\s*:\s*var\(--/, `${selector} 须显式声明文字颜色变量`);
  }

  // 5. 暗色令牌对比度 >= WCAG AA (4.5:1)
  const bgs = [
    extractCssVar(darkBlock, '--bg-app'),
    extractCssVar(darkBlock, '--bg-surface'),
    extractCssVar(darkBlock, '--bg-elevated'),
    extractCssVar(darkBlock, '--bg-input'),
  ];
  for (const token of ['--text', '--text-muted', '--text-faint', '--accent-text', '--info', '--warn', '--err']) {
    const fg = extractCssVar(darkBlock, token);
    for (const bg of bgs) {
      const ratio = contrastRatio(fg, bg);
      assert.ok(ratio >= 4.5, `暗色令牌 ${token}(${fg}) 在背景 ${bg} 上对比度不足：${ratio.toFixed(2)}:1 < 4.5:1`);
    }
  }

  const btnPrimaryBg = extractCssVar(darkBlock, '--btn-primary-bg');
  assert.ok(
    contrastRatio(btnPrimaryBg, '#ffffff') >= 4.5,
    `暗色 .btn-primary(${btnPrimaryBg} + #ffffff) 对比度须 >= 4.5:1`,
  );
  assert.match(css, /\.btn-primary\s*\{[\s\S]*?background\s*:\s*var\(--btn-primary-bg\)\s*;/);
});

test('R2 YamlEditor.tsx 暗色分支不得挂载 defaultHighlightStyle 且具备暗色 YAML 覆写', async () => {
  const src = await fs.readFile(path.join(STUDIO_ROOT, 'src', 'components', 'YamlEditor.tsx'), 'utf8');

  // 1. EditorState.create 公共 extensions 不得常驻挂载 defaultHighlightStyle
  const createMatch = src.match(/EditorState\.create\(\{([\s\S]*?)\}\);/);
  assert.ok(createMatch, '未找到 EditorState.create');
  assert.equal(
    createMatch[1].includes('defaultHighlightStyle'),
    false,
    'EditorState.create 公共扩展中不得常驻挂载 defaultHighlightStyle',
  );

  // 2. darkThemeExtensions 不得包含 defaultHighlightStyle，且须包含 oneDark + darkEditorTheme + darkYamlHighlightStyle
  const darkExtMatch = src.match(/const darkThemeExtensions\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(darkExtMatch, '未找到 darkThemeExtensions 定义');
  assert.equal(
    darkExtMatch[1].includes('defaultHighlightStyle'),
    false,
    'darkThemeExtensions 不得挂载 defaultHighlightStyle',
  );
  assert.ok(darkExtMatch[1].includes('oneDark'), 'darkThemeExtensions 须基于 oneDark');
  assert.ok(darkExtMatch[1].includes('darkEditorTheme'), 'darkThemeExtensions 须叠加 darkEditorTheme');
  assert.ok(darkExtMatch[1].includes('darkYamlHighlightStyle'), 'darkThemeExtensions 须叠加 darkYamlHighlightStyle');

  // 3. lightThemeExtensions 保留 defaultHighlightStyle 浅色回退
  const lightExtMatch = src.match(/const lightThemeExtensions\s*=\s*\[([\s\S]*?)\];/);
  assert.ok(lightExtMatch, '未找到 lightThemeExtensions 定义');
  assert.ok(
    lightExtMatch[1].includes('syntaxHighlighting(defaultHighlightStyle, {fallback: true})'),
    'lightThemeExtensions 须保留浅色 defaultHighlightStyle 回退',
  );
});

test('R2 BottomTerminalPanel.tsx 与 ThemePreviewView.tsx 暗色高对比守卫', async () => {
  const termSrc = await fs.readFile(
    path.join(STUDIO_ROOT, 'src', 'components', 'BottomTerminalPanel.tsx'),
    'utf8',
  );
  assert.match(termSrc, /selectionBackground\s*:/, 'xterm.js 暗色主题须声明选区高亮 selectionBackground');
  for (const ansi of ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'brightBlue']) {
    assert.match(termSrc, new RegExp(`\\b${ansi}\\s*:`), `xterm.js 主题须声明 ANSI 色 ${ansi}`);
  }

  const previewSrc = await fs.readFile(
    path.join(STUDIO_ROOT, 'src', 'components', 'views', 'ThemePreviewView.tsx'),
    'utf8',
  );
  assert.equal(previewSrc.includes('#3b7a68'), false, 'ThemePreviewView 暗底预览不得回退至低对比暗绿 #3b7a68');
  assert.ok(previewSrc.includes('#7dd3ac'), 'ThemePreviewView 暗底预览应使用高对比亮绿回退色 #7dd3ac');
});
