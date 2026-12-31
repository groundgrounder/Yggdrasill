import {test, assert, fs, path, project} from './helpers.mjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {renderAllDiagrams} from '../scripts/generate-doc-diagrams.mjs';

const execFileAsync = promisify(execFile);
const generatorPath = path.join(project, 'scripts', 'generate-doc-diagrams.mjs');
const glossaryPath = path.join(project, 'client', 'lib', 'l10n', 'copy-glossary.json');

const EXPECTED_FILES = [
  'docs/assets/vis-flywheel-light.svg',
  'docs/assets/vis-flywheel-dark.svg',
  'docs/assets/vis-routing-light.svg',
  'docs/assets/vis-routing-dark.svg',
  'docs/assets/vis-layers-light.svg',
  'docs/assets/vis-layers-dark.svg',
  'docs/assets/vis-flywheel-en-light.svg',
  'docs/assets/vis-flywheel-en-dark.svg',
  'docs/assets/vis-routing-en-light.svg',
  'docs/assets/vis-routing-en-dark.svg',
  'docs/assets/vis-layers-en-light.svg',
  'docs/assets/vis-layers-en-dark.svg',
];

function isEnDiagram(relPath) {
  return relPath.includes('-en-');
}

function buildEnPhraseRegex(phrase) {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  const startBoundary = /^[A-Za-z0-9]/.test(phrase) ? '(?<![A-Za-z0-9_-])' : '';
  const endBoundary = /[A-Za-z0-9]$/.test(phrase) ? '(?![A-Za-z0-9_-])' : '';
  return new RegExp(`${startBoundary}${escaped}${endBoundary}`, 'i');
}

function unescapeXml(value) {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function parseAttrs(raw) {
  const attrs = {};
  for (const match of raw.matchAll(/([A-Za-z_:][A-Za-z0-9_.:-]*)\s*=\s*"([^"]*)"/g)) {
    attrs[match[1]] = unescapeXml(match[2]);
  }
  return attrs;
}

function estimateCharWidth(ch, fontSize) {
  if (/[\u2e80-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]/.test(ch)) {
    return fontSize * 1.0;
  }
  if ('→←↔↗–—…·'.includes(ch)) {
    return fontSize * 0.85;
  }
  return fontSize * 0.62;
}

function estimateTextWidth(text, fontSize, letterSpacing = 0) {
  const chars = [...text];
  let width = 0;
  for (const ch of chars) width += estimateCharWidth(ch, fontSize);
  if (chars.length > 1 && letterSpacing) width += (chars.length - 1) * letterSpacing;
  return width;
}

function parseSvgElements(svg) {
  const rootMatch = svg.match(/<svg\b([^>]*)>/);
  assert.ok(rootMatch, '缺少 <svg> 根元素');
  const rootAttrs = parseAttrs(rootMatch[1]);

  const rects = [];
  for (const match of svg.matchAll(/<rect\b([^>]*)\/>/g)) {
    const a = parseAttrs(match[1]);
    rects.push({
      x: Number(a.x ?? 0),
      y: Number(a.y ?? 0),
      width: Number(a.width ?? 0),
      height: Number(a.height ?? 0),
      raw: a,
    });
  }

  const texts = [];
  for (const match of svg.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)) {
    const a = parseAttrs(match[1]);
    const content = unescapeXml(match[2]);
    const x = Number(a.x);
    const y = Number(a.y);
    const fontSize = Number(a['font-size']);
    const letterSpacing = Number(a['letter-spacing'] ?? 0);
    const anchor = a['text-anchor'] ?? 'start';
    const w = estimateTextWidth(content, fontSize, letterSpacing);
    let x0 = x;
    if (anchor === 'middle') x0 = x - w / 2;
    else if (anchor === 'end') x0 = x - w;
    texts.push({
      content,
      x0,
      x1: x0 + w,
      y0: y - fontSize * 0.85,
      y1: y + fontSize * 0.22,
      fontSize,
      anchor,
    });
  }

  return {rootAttrs, rects, texts};
}

function boxesOverlap(a, b) {
  return !(a.x1 <= b.x0 || b.x1 <= a.x0 || a.y1 <= b.y0 || b.y1 <= a.y0);
}

test('vis-1：生成脚本 --check 退出码为 0 且 12 张 SVG 逐字节一致（旧导览图已删除）', async () => {
  const {stdout, stderr} = await execFileAsync(process.execPath, [generatorPath, '--check'], {cwd: project});
  assert.equal(stderr, '');
  assert.match(stdout, /12 张 SVG 图谱逐字节一致/);

  const expected = renderAllDiagrams();
  assert.deepEqual(expected.map(item => item.relPath), EXPECTED_FILES);
  for (const item of expected) {
    const actual = await fs.readFile(path.join(project, item.relPath), 'utf8');
    assert.equal(actual, item.content, `${item.relPath} 与生成器输出不一致`);
  }
  for (const removed of ['docs/assets/vis-doc-map-light.svg', 'docs/assets/vis-doc-map-dark.svg']) {
    await assert.rejects(fs.access(path.join(project, removed)));
  }
});

test('vis-2：全部 12 张 SVG 符合离线安全规范、透明画布、微圆角与双主题测绘色板约束', async () => {
  const lightTokens = ['#FAFAF8', '#141413', '#595853', '#8C8A83'];
  const darkTokens = ['#0D1117', '#E6EDF3', '#8B949E', '#6E7681'];

  for (const relPath of EXPECTED_FILES) {
    const svg = await fs.readFile(path.join(project, relPath), 'utf8');
    const {rootAttrs, rects} = parseSvgElements(svg);
    const width = Number(rootAttrs.width);
    const height = Number(rootAttrs.height);

    assert.equal(rootAttrs.xmlns, 'http://www.w3.org/2000/svg', `${relPath} 缺少标准 xmlns`);
    assert.equal(rootAttrs.role, 'img', `${relPath} 缺少 role="img"`);
    if (isEnDiagram(relPath)) {
      assert.ok(rootAttrs['aria-label'] && rootAttrs['aria-label'].trim().length > 0 && !/[\u4e00-\u9fff]/.test(rootAttrs['aria-label']), `${relPath} 缺少纯英文 aria-label`);
    } else {
      assert.ok(rootAttrs['aria-label'] && /[\u4e00-\u9fff]/.test(rootAttrs['aria-label']), `${relPath} 缺少中文 aria-label`);
    }
    assert.ok(width > 0 && height > 0, `${relPath} 宽高无效`);
    assert.equal(rootAttrs.viewBox, `0 0 ${rootAttrs.width} ${rootAttrs.height}`, `${relPath} viewBox 与宽高不匹配`);

    // 透明底校验：不允许存在覆盖整张画布的实心底板矩形，且矩形圆角收敛至 rx <= 6
    for (const r of rects) {
      const coversCanvas = r.width >= width - 4 && r.height >= height - 4;
      const fill = (r.raw.fill ?? 'none').toLowerCase();
      assert.equal(coversCanvas && fill !== 'none', false, `${relPath} 含不透明根画布底板矩形：${JSON.stringify(r.raw)}`);
      if (r.raw.rx !== undefined) {
        assert.ok(Number(r.raw.rx) <= 6, `${relPath} 圆角超过微圆角上限 rx<=6：${JSON.stringify(r.raw)}`);
      }
    }

    const withoutXmlns = svg.replace('xmlns="http://www.w3.org/2000/svg"', '');
    assert.doesNotMatch(withoutXmlns, /<script\b/i, `${relPath} 含 <script>`);
    assert.doesNotMatch(withoutXmlns, /<!ENTITY\b/i, `${relPath} 含 <!ENTITY>`);
    assert.doesNotMatch(withoutXmlns, /<!DOCTYPE\b/i, `${relPath} 含 <!DOCTYPE>`);
    assert.doesNotMatch(withoutXmlns, /\bon[a-z]+\s*=/i, `${relPath} 含事件处理器属性`);
    assert.doesNotMatch(withoutXmlns, /https?:\/\//i, `${relPath} 含外链 URL`);
    assert.doesNotMatch(withoutXmlns, /@import\b/i, `${relPath} 含 @import`);
    assert.doesNotMatch(withoutXmlns, /url\s*\(/i, `${relPath} 含外部 url()`);
    assert.doesNotMatch(withoutXmlns, /<foreignObject\b/i, `${relPath} 含 <foreignObject>`);

    const hexes = new Set([...svg.matchAll(/#[0-9A-Fa-f]{6}\b/g)].map(m => m[0].toUpperCase()));
    const allowed = new Set(relPath.endsWith('-light.svg') ? lightTokens : darkTokens);
    for (const hex of hexes) {
      assert.ok(allowed.has(hex), `${relPath} 使用了色板外颜色 ${hex}`);
    }

    // 主节点卡片底色须为不透明画布色，防止点阵穿透节点文字；移除重复英文图号与眉标
    const canvasBg = relPath.endsWith('-light.svg') ? '#FAFAF8' : '#0D1117';
    const opaqueNodeCount = rects.filter(r =>
      r.width >= 100 && r.height >= 40 && (r.raw.fill ?? '').toUpperCase() === canvasBg && r.raw['fill-opacity'] === undefined,
    ).length;
    assert.ok(opaqueNodeCount >= 3, `${relPath} 应包含 >= 3 个不透明底色节点卡片，实际 ${opaqueNodeCount}`);
    assert.doesNotMatch(svg, /\bFIG\s+0[1-3]\b/, `${relPath} 不应再包含重复英文图号 FIG 01..03`);
    assert.doesNotMatch(svg, /\b(?:PLAY|WRITE) WORKFLOW\b/, `${relPath} 不应再包含英文眉标`);
  }
});

test('vis-3：全部 12 张 SVG 的文字包围盒无越界且互不重叠', async () => {
  for (const relPath of EXPECTED_FILES) {
    const svg = await fs.readFile(path.join(project, relPath), 'utf8');
    const {rootAttrs, rects, texts} = parseSvgElements(svg);
    const width = Number(rootAttrs.width);
    const height = Number(rootAttrs.height);

    assert.ok(rects.length > 0, `${relPath} 应包含容器矩形`);
    assert.ok(texts.length >= 10, `${relPath} 应包含足够文字标签`);

    for (const r of rects) {
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width <= width && r.y + r.height <= height,
        `${relPath} 矩形越界：${JSON.stringify(r)}`);
    }

    for (const item of texts) {
      assert.ok(item.x0 >= 8 && item.x1 <= width - 8 && item.y0 >= 8 && item.y1 <= height - 8,
        `${relPath} 文字越界「${item.content}」：[${item.x0.toFixed(1)}, ${item.x1.toFixed(1)}] × [${item.y0.toFixed(1)}, ${item.y1.toFixed(1)}]`);
    }

    for (let i = 0; i < texts.length; i++) {
      for (let j = i + 1; j < texts.length; j++) {
        assert.equal(
          boxesOverlap(texts[i], texts[j]),
          false,
          `${relPath} 文字重叠：「${texts[i].content}」与「${texts[j].content}」`,
        );
      }
    }
  }
});

test('vis-4：全部 12 张 SVG 的中英文标签符合 copy-glossary.json 词典约束', async () => {
  const glossary = JSON.parse(await fs.readFile(glossaryPath, 'utf8'));
  const forbidden = Array.isArray(glossary.forbidden) ? glossary.forbidden : [];
  const preferredEntries = [];
  for (const [pref, badList] of Object.entries(glossary.preferred ?? {})) {
    for (const bad of badList) {
      if (typeof bad === 'string' && bad) preferredEntries.push({bad, pref});
    }
  }
  const enForbidden = (Array.isArray(glossary.en?.forbidden) ? glossary.en.forbidden : [])
    .filter(word => typeof word === 'string' && word)
    .map(word => ({word, regex: buildEnPhraseRegex(word)}));
  const enPreferredEntries = [];
  for (const [pref, badList] of Object.entries(glossary.en?.preferred ?? {})) {
    for (const bad of badList) {
      if (typeof bad === 'string' && bad) enPreferredEntries.push({bad, pref, regex: buildEnPhraseRegex(bad)});
    }
  }

  for (const relPath of EXPECTED_FILES) {
    const svg = await fs.readFile(path.join(project, relPath), 'utf8');
    const {rootAttrs, texts} = parseSvgElements(svg);
    const allLabels = [rootAttrs['aria-label'], ...texts.map(t => t.content)];

    if (isEnDiagram(relPath)) {
      for (const label of allLabels) {
        for (const {word, regex} of enForbidden) {
          assert.equal(regex.test(label), false, `${relPath} hit forbidden English term "${word}": ${label}`);
        }
        for (const {bad, pref, regex} of enPreferredEntries) {
          assert.equal(regex.test(label), false, `${relPath} hit deprecated English term "${bad}" (use "${pref}"): ${label}`);
        }
      }
      continue;
    }

    for (const label of allLabels) {
      if (!/[\u4e00-\u9fff]/.test(label)) continue;
      const sanitized = label.replaceAll('小说/', '');
      for (const word of forbidden) {
        assert.equal(sanitized.includes(word), false, `${relPath} 命中禁用词「${word}」：${label}`);
      }
      for (const {bad, pref} of preferredEntries) {
        assert.equal(sanitized.includes(bad), false, `${relPath} 命中废弃词「${bad}」（应改为「${pref}」）：${label}`);
      }
    }
  }
});
