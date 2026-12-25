#!/usr/bin/env node
/**
 * Deterministic dual-theme vector diagram generator for Yggdrasill docs.
 * Zero external dependencies: pure node:* modules only.
 *
 * Usage:
 *   node scripts/generate-doc-diagrams.mjs          # write all 8 SVG assets
 *   node scripts/generate-doc-diagrams.mjs --check  # verify byte-for-byte match
 */

import * as fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const FONT_TITLE = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'PingFang SC', 'Noto Sans CJK SC', 'Segoe UI', sans-serif";
const FONT_BODY = "'PingFang SC', 'Hiragino Sans GB', 'Noto Sans CJK SC', 'Microsoft YaHei', sans-serif";
const FONT_MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";

export const THEMES = {
  light: {
    name: 'light',
    bg: '#FAFAF8',
    subSurface: '#F3F1EC',
    inkBlock: '#141413',
    inkBlockText: '#FAFAF8',
    ink: '#141413',
    textPrimary: '#141413',
    textSecondary: '#5E5D58',
    textMuted: '#8C8A83',
    borderOp: '0.18',
    hairlineOp: '0.11',
    auxLineOp: '0.28',
    arrowOp: '0.65',
  },
  dark: {
    name: 'dark',
    bg: '#12171E',
    subSurface: '#18202A',
    inkBlock: '#E6EDF3',
    inkBlockText: '#12171E',
    ink: '#E6EDF3',
    textPrimary: '#E6EDF3',
    textSecondary: '#8B949E',
    textMuted: '#6E7681',
    borderOp: '0.20',
    hairlineOp: '0.12',
    auxLineOp: '0.30',
    arrowOp: '0.70',
  },
};

function escXml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmt(n) {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
}

function resolveTheme(theme) {
  if (typeof theme === 'string') {
    const found = THEMES[theme];
    if (!found) throw new Error(`未知主题：${theme}`);
    return found;
  }
  return theme;
}

function rect({x, y, w, h, rx = 0, fill = 'none', fillOpacity, stroke, strokeOpacity, strokeWidth, dash}) {
  const attrs = [
    `x="${fmt(x)}"`,
    `y="${fmt(y)}"`,
    `width="${fmt(w)}"`,
    `height="${fmt(h)}"`,
  ];
  if (rx > 0) attrs.push(`rx="${fmt(rx)}"`);
  attrs.push(`fill="${fill}"`);
  if (fillOpacity !== undefined) attrs.push(`fill-opacity="${fillOpacity}"`);
  if (stroke) {
    attrs.push(`stroke="${stroke}"`);
    if (strokeOpacity !== undefined) attrs.push(`stroke-opacity="${strokeOpacity}"`);
    attrs.push(`stroke-width="${fmt(strokeWidth ?? 1)}"`);
    if (dash) attrs.push(`stroke-dasharray="${dash}"`);
  }
  return `  <rect ${attrs.join(' ')}/>`;
}

function line({x1, y1, x2, y2, stroke, strokeOpacity, strokeWidth = 1.1, dash}) {
  const attrs = [
    `x1="${fmt(x1)}"`,
    `y1="${fmt(y1)}"`,
    `x2="${fmt(x2)}"`,
    `y2="${fmt(y2)}"`,
    `stroke="${stroke}"`,
  ];
  if (strokeOpacity !== undefined) attrs.push(`stroke-opacity="${strokeOpacity}"`);
  attrs.push(`stroke-width="${fmt(strokeWidth)}"`);
  if (dash) attrs.push(`stroke-dasharray="${dash}"`);
  return `  <line ${attrs.join(' ')}/>`;
}

function pathEl({d, fill = 'none', fillOpacity, stroke, strokeOpacity, strokeWidth = 1.2, dash, lineJoin}) {
  const attrs = [`d="${d}"`, `fill="${fill}"`];
  if (fillOpacity !== undefined) attrs.push(`fill-opacity="${fillOpacity}"`);
  if (stroke) {
    attrs.push(`stroke="${stroke}"`);
    if (strokeOpacity !== undefined) attrs.push(`stroke-opacity="${strokeOpacity}"`);
    attrs.push(`stroke-width="${fmt(strokeWidth)}"`);
    if (dash) attrs.push(`stroke-dasharray="${dash}"`);
    if (lineJoin) attrs.push(`stroke-linejoin="${lineJoin}"`);
  }
  return `  <path ${attrs.join(' ')}/>`;
}

function textEl({x, y, content, fill, fillOpacity, font = FONT_BODY, size = 11, weight = 400, anchor, letterSpacing}) {
  const attrs = [
    `x="${fmt(x)}"`,
    `y="${fmt(y)}"`,
  ];
  if (anchor) attrs.push(`text-anchor="${anchor}"`);
  attrs.push(`fill="${fill}"`);
  if (fillOpacity !== undefined) attrs.push(`fill-opacity="${fillOpacity}"`);
  attrs.push(`font-family="${font}"`);
  attrs.push(`font-size="${fmt(size)}"`);
  if (weight !== 400) attrs.push(`font-weight="${weight}"`);
  if (letterSpacing !== undefined) attrs.push(`letter-spacing="${fmt(letterSpacing)}"`);
  return `  <text ${attrs.join(' ')}>${escXml(content)}</text>`;
}

function arrowHead({x, y, dir, color, opacity, size = 4.6}) {
  const half = size * 0.72;
  let d;
  if (dir === 'right') d = `M${fmt(x)},${fmt(y)} L${fmt(x - size)},${fmt(y - half)} L${fmt(x - size)},${fmt(y + half)} Z`;
  else if (dir === 'left') d = `M${fmt(x)},${fmt(y)} L${fmt(x + size)},${fmt(y - half)} L${fmt(x + size)},${fmt(y + half)} Z`;
  else if (dir === 'down') d = `M${fmt(x)},${fmt(y)} L${fmt(x - half)},${fmt(y - size)} L${fmt(x + half)},${fmt(y - size)} Z`;
  else if (dir === 'up') d = `M${fmt(x)},${fmt(y)} L${fmt(x - half)},${fmt(y + size)} L${fmt(x + half)},${fmt(y + size)} Z`;
  else throw new Error(`未知箭头方向：${dir}`);
  return pathEl({d, fill: color, fillOpacity: opacity});
}

function arrowH({x1, x2, y, color, opacity, width = 1.2, dash, both = false, size = 4.6}) {
  const forward = x2 >= x1;
  const lineStart = both ? (forward ? x1 + size : x1 - size) : x1;
  const lineEnd = forward ? x2 - size : x2 + size;
  const out = [line({x1: lineStart, y1: y, x2: lineEnd, y2: y, stroke: color, strokeOpacity: opacity, strokeWidth: width, dash})];
  out.push(arrowHead({x: x2, y, dir: forward ? 'right' : 'left', color, opacity, size}));
  if (both) out.push(arrowHead({x: x1, y, dir: forward ? 'left' : 'right', color, opacity, size}));
  return out;
}

function arrowV({x, y1, y2, color, opacity, width = 1.2, dash, size = 4.6}) {
  const down = y2 >= y1;
  const lineEnd = down ? y2 - size : y2 + size;
  return [
    line({x1: x, y1, x2: x, y2: lineEnd, stroke: color, strokeOpacity: opacity, strokeWidth: width, dash}),
    arrowHead({x, y: y2, dir: down ? 'down' : 'up', color, opacity, size}),
  ];
}

function pixelMotif(x0, y0, color, grid) {
  const out = [];
  for (let row = 0; row < grid.length; row++) {
    for (let col = 0; col < grid[row].length; col++) {
      const op = grid[row][col];
      if (!op) continue;
      out.push(rect({x: x0 + col * 6, y: y0 + row * 6, w: 4.6, h: 4.6, fill: color, fillOpacity: op}));
    }
  }
  return out;
}

function svgShell({width, height, ariaLabel, theme, title, tag, motif, body}) {
  const t = resolveTheme(theme);
  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escXml(ariaLabel)}">`,
    rect({x: 0.75, y: 0.75, w: width - 1.5, h: height - 1.5, rx: 10, fill: t.bg, stroke: t.ink, strokeOpacity: t.borderOp, strokeWidth: 1.2}),
    ...pixelMotif(24, 19, t.ink, motif),
    textEl({x: 52, y: 34, content: title, fill: t.textPrimary, font: FONT_TITLE, size: 16, weight: 600}),
    textEl({x: width - 24, y: 32, content: tag, fill: t.textMuted, font: FONT_MONO, size: 10.5, anchor: 'end', letterSpacing: 0.6}),
    line({x1: 24, y1: 52, x2: width - 24, y2: 52, stroke: t.ink, strokeOpacity: t.hairlineOp, strokeWidth: 1}),
    ...body,
    '</svg>',
    '',
  ];
  return lines.join('\n');
}

function headerBadge(t, {x, y, w = 28, h = 18, label, inverted = false}) {
  return [
    rect({
      x,
      y,
      w,
      h,
      rx: 4,
      fill: inverted ? t.inkBlock : t.bg,
      stroke: inverted ? undefined : t.ink,
      strokeOpacity: inverted ? undefined : t.borderOp,
      strokeWidth: inverted ? undefined : 1,
    }),
    textEl({
      x: x + w / 2,
      y: y + 12.8,
      content: label,
      fill: inverted ? t.inkBlockText : t.textPrimary,
      font: FONT_MONO,
      size: 10,
      weight: 600,
      anchor: 'middle',
    }),
  ];
}

export function buildDocMapSvg(theme) {
  const t = resolveTheme(theme);
  const cards = [
    {
      num: '01',
      inverted: true,
      title: '入门指南',
      files: ['快速上手.md', '创作指南.md'],
      desc: ['安装配置、日常写作扮演', '创作规范和空间地图'],
    },
    {
      num: '02',
      inverted: false,
      title: '世界书构筑',
      files: ['作者指南.md', '写作规范.md'],
      desc: ['分层建书协作、审树门禁', '文本准则和按级局部修订'],
    },
    {
      num: '03',
      inverted: false,
      title: '引擎机制',
      files: ['00-概述 至 05-路由', '06-酒馆适配（可选）'],
      desc: ['五层结构、事件树和封卷', '防剧透路由和兼容导出'],
    },
    {
      num: '04',
      inverted: false,
      title: '参考手册',
      files: ['参考/*.md · 术语.md', 'client/README.md'],
      desc: ['字段取值、检查规则', '16 个 ygg 命令和工程自检'],
    },
  ];

  const cardW = 198;
  const cardH = 166;
  const cardY = 72;
  const gap = 24;
  const startX = 28;
  const body = [];

  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    const x = startX + i * (cardW + gap);
    body.push(
      rect({x, y: cardY, w: cardW, h: cardH, rx: 8, fill: t.subSurface, stroke: t.ink, strokeOpacity: t.borderOp, strokeWidth: 1.1}),
      ...headerBadge(t, {x: x + 16, y: cardY + 16, w: 30, h: 19, label: c.num, inverted: c.inverted}),
      textEl({x: x + 16, y: cardY + 60, content: c.title, fill: t.textPrimary, font: FONT_TITLE, size: 15, weight: 600}),
      line({x1: x + 16, y1: cardY + 72, x2: x + cardW - 16, y2: cardY + 72, stroke: t.ink, strokeOpacity: t.hairlineOp, strokeWidth: 1}),
      textEl({x: x + 16, y: cardY + 94, content: c.files[0], fill: t.textPrimary, font: FONT_MONO, size: 10.5}),
      textEl({x: x + 16, y: cardY + 112, content: c.files[1], fill: t.textPrimary, font: FONT_MONO, size: 10.5}),
      textEl({x: x + 16, y: cardY + 136, content: c.desc[0], fill: t.textSecondary, font: FONT_BODY, size: 10.5}),
      textEl({x: x + 16, y: cardY + 153, content: c.desc[1], fill: t.textSecondary, font: FONT_BODY, size: 10.5}),
    );
    if (i < cards.length - 1) {
      body.push(...arrowH({
        x1: x + cardW + 3,
        x2: x + cardW + gap - 3,
        y: cardY + cardH / 2,
        color: t.ink,
        opacity: t.arrowOp,
        width: 1.2,
      }));
    }
  }

  // Bottom reading routes bar
  const barY = 256;
  const barH = 36;
  body.push(
    rect({x: 28, y: barY, w: 864, h: barH, rx: 6, fill: t.subSurface, stroke: t.ink, strokeOpacity: t.borderOp, strokeWidth: 1}),
    textEl({x: 44, y: barY + 22, content: '阅读路线', fill: t.textMuted, font: FONT_BODY, size: 10.5, weight: 500}),
    line({x1: 112, y1: barY + 10, x2: 112, y2: barY + barH - 10, stroke: t.ink, strokeOpacity: t.hairlineOp, strokeWidth: 1}),
    textEl({x: 132, y: barY + 22, content: '初次上手', fill: t.textSecondary, font: FONT_BODY, size: 11}),
    textEl({x: 194, y: barY + 22, content: '01', fill: t.textPrimary, font: FONT_MONO, size: 11, weight: 600}),
    line({x1: 256, y1: barY + 10, x2: 256, y2: barY + barH - 10, stroke: t.ink, strokeOpacity: t.hairlineOp, strokeWidth: 1}),
    textEl({x: 288, y: barY + 22, content: '构筑和维护世界书', fill: t.textSecondary, font: FONT_BODY, size: 11}),
    textEl({x: 398, y: barY + 22, content: '01 → 02 → 04', fill: t.textPrimary, font: FONT_MONO, size: 11, weight: 600}),
    line({x1: 576, y1: barY + 10, x2: 576, y2: barY + barH - 10, stroke: t.ink, strokeOpacity: t.hairlineOp, strokeWidth: 1}),
    textEl({x: 612, y: barY + 22, content: '深入引擎或开发', fill: t.textSecondary, font: FONT_BODY, size: 11}),
    textEl({x: 710, y: barY + 22, content: '03 → 04', fill: t.textPrimary, font: FONT_MONO, size: 11, weight: 600}),
  );

  return svgShell({
    width: 920,
    height: 310,
    ariaLabel: 'Yggdrasill 四层文档阅读导览图',
    theme: t,
    title: '四层文档阅读导览',
    tag: 'FIG 01 · DOCS',
    motif: [
      [0.32, 0.32, 1.0],
      [0.32, 1.0, 0.60],
      [1.0, 0.60, 0],
    ],
    body,
  });
}

export function buildFlywheelSvg(theme) {
  const t = resolveTheme(theme);
  const body = [];

  // Top return arc: 写作 -> 扮演
  body.push(
    pathEl({
      d: 'M622,126 L622,82 L116,82 L116,120',
      stroke: t.ink,
      strokeOpacity: t.arrowOp,
      strokeWidth: 1.25,
      lineJoin: 'round',
    }),
    arrowHead({x: 116, y: 126, dir: 'down', color: t.ink, opacity: t.arrowOp}),
    rect({x: 204, y: 69, w: 330, h: 26, rx: 13, fill: t.bg, stroke: t.ink, strokeOpacity: t.auxLineOp, strokeWidth: 1}),
    textEl({x: 369, y: 85.8, content: '从本章扮演 · 按章节时间与视角创建扮演存档探索分支', fill: t.textPrimary, font: FONT_BODY, size: 10.5, anchor: 'middle'}),
  );

  // Bottom return arc: 扮演 -> 写作 + writeback arrow to 世界书/
  body.push(
    pathEl({
      d: 'M116,272 L116,316 L622,316 L622,278',
      stroke: t.ink,
      strokeOpacity: t.arrowOp,
      strokeWidth: 1.25,
      lineJoin: 'round',
    }),
    arrowHead({x: 622, y: 272, dir: 'up', color: t.ink, opacity: t.arrowOp}),
    ...arrowV({x: 369, y1: 303, y2: 282, color: t.ink, opacity: t.arrowOp, width: 1.15, size: 4.2}),
    rect({x: 184, y: 303, w: 370, h: 26, rx: 13, fill: t.bg, stroke: t.ink, strokeOpacity: t.auxLineOp, strokeWidth: 1}),
    textEl({x: 369, y: 319.8, content: '从扮演改编 · 同步设定（整理章节并预演回写世界书/）', fill: t.textPrimary, font: FONT_BODY, size: 10.5, anchor: 'middle'}),
  );

  // Left card: 扮演
  body.push(
    rect({x: 28, y: 128, w: 176, h: 142, rx: 8, fill: t.subSurface, stroke: t.ink, strokeOpacity: t.borderOp, strokeWidth: 1.1}),
    textEl({x: 116, y: 152, content: 'PLAY WORKFLOW', fill: t.textMuted, font: FONT_MONO, size: 9.5, anchor: 'middle', letterSpacing: 0.4}),
    textEl({x: 116, y: 179, content: '扮演', fill: t.textPrimary, font: FONT_TITLE, size: 18, weight: 600, anchor: 'middle'}),
    rect({x: 46, y: 192, w: 140, h: 22, rx: 4, fill: t.bg, stroke: t.ink, strokeOpacity: t.hairlineOp, strokeWidth: 1}),
    textEl({x: 116, y: 206.8, content: 'saves/ · ygg play', fill: t.textPrimary, font: FONT_MONO, size: 10, anchor: 'middle'}),
    textEl({x: 116, y: 235, content: '预设开局或从零开局', fill: t.textSecondary, font: FONT_BODY, size: 10.5, anchor: 'middle'}),
    textEl({x: 116, y: 253, content: '独立存档探索分支', fill: t.textSecondary, font: FONT_BODY, size: 10.5, anchor: 'middle'}),
  );

  // Bidirectional arrow: 扮演 <-> 作品目录
  body.push(
    textEl({x: 223, y: 190, content: '读写', fill: t.textMuted, font: FONT_BODY, size: 9.5, anchor: 'middle'}),
    ...arrowH({x1: 206, x2: 240, y: 200, color: t.ink, opacity: t.arrowOp, width: 1.2, both: true, size: 4.2}),
  );

  // Center shared base: <作品目录>/
  body.push(
    rect({x: 242, y: 118, w: 254, h: 162, rx: 8, fill: t.subSurface, stroke: t.ink, strokeOpacity: t.auxLineOp, strokeWidth: 1.2}),
    rect({x: 242, y: 118, w: 254, h: 38, rx: 8, fill: t.inkBlock}),
    rect({x: 242, y: 148, w: 254, h: 8, fill: t.inkBlock}),
    textEl({x: 256, y: 142, content: '<作品目录>/', fill: t.inkBlockText, font: FONT_MONO, size: 12.5, weight: 600}),
    textEl({x: 482, y: 141, content: '共享纯文本底座', fill: t.inkBlockText, fillOpacity: '0.82', font: FONT_BODY, size: 10.5, anchor: 'end'}),
    // Row 1: 世界书/
    rect({x: 254, y: 166, w: 230, h: 42, rx: 5, fill: t.bg, stroke: t.ink, strokeOpacity: t.hairlineOp, strokeWidth: 1}),
    textEl({x: 266, y: 184, content: '世界书/', fill: t.textPrimary, font: FONT_MONO, size: 10.5, weight: 600}),
    textEl({x: 318, y: 184, content: '角色档案、事件树、公共条目', fill: t.textSecondary, font: FONT_BODY, size: 10}),
    textEl({x: 318, y: 200, content: '设定/空间.yaml', fill: t.textMuted, font: FONT_MONO, size: 9.5}),
    // Row 2: 规范/
    rect({x: 254, y: 214, w: 230, h: 28, rx: 5, fill: t.bg, stroke: t.ink, strokeOpacity: t.hairlineOp, strokeWidth: 1}),
    textEl({x: 266, y: 232, content: '规范/', fill: t.textPrimary, font: FONT_MONO, size: 10.5, weight: 600}),
    textEl({x: 318, y: 232, content: '配置.yaml、文本规范、文风、旁白', fill: t.textSecondary, font: FONT_BODY, size: 9.5}),
    // Row 3: 地图/
    rect({x: 254, y: 248, w: 230, h: 24, rx: 5, fill: t.bg, stroke: t.ink, strokeOpacity: t.hairlineOp, strokeWidth: 1}),
    textEl({x: 266, y: 264, content: '地图/', fill: t.textPrimary, font: FONT_MONO, size: 10.5, weight: 600}),
    textEl({x: 318, y: 264, content: '静态底图（辅助空间展示）', fill: t.textSecondary, font: FONT_BODY, size: 10}),
  );

  // Bidirectional arrow: 作品目录 <-> 写作
  body.push(
    textEl({x: 515, y: 190, content: '读写', fill: t.textMuted, font: FONT_BODY, size: 9.5, anchor: 'middle'}),
    ...arrowH({x1: 498, x2: 532, y: 200, color: t.ink, opacity: t.arrowOp, width: 1.2, both: true, size: 4.2}),
  );

  // Right card: 写作
  body.push(
    rect({x: 534, y: 128, w: 176, h: 142, rx: 8, fill: t.subSurface, stroke: t.ink, strokeOpacity: t.borderOp, strokeWidth: 1.1}),
    textEl({x: 622, y: 152, content: 'WRITE WORKFLOW', fill: t.textMuted, font: FONT_MONO, size: 9.5, anchor: 'middle', letterSpacing: 0.4}),
    textEl({x: 622, y: 179, content: '写作', fill: t.textPrimary, font: FONT_TITLE, size: 18, weight: 600, anchor: 'middle'}),
    rect({x: 552, y: 192, w: 140, h: 22, rx: 4, fill: t.bg, stroke: t.ink, strokeOpacity: t.hairlineOp, strokeWidth: 1}),
    textEl({x: 622, y: 206.8, content: '小说/ · ygg novel', fill: t.textPrimary, font: FONT_MONO, size: 10, anchor: 'middle'}),
    textEl({x: 622, y: 235, content: '平权故事线和章节锚点', fill: t.textSecondary, font: FONT_BODY, size: 10.5, anchor: 'middle'}),
    textEl({x: 622, y: 253, content: '防吃书检查和导出成书', fill: t.textSecondary, font: FONT_BODY, size: 10.5, anchor: 'middle'}),
  );

  // Optional SillyTavern export box (independent dashed frame on the right)
  body.push(
    rect({x: 736, y: 74, w: 156, h: 252, rx: 8, fill: t.subSurface, fillOpacity: '0.45', stroke: t.ink, strokeOpacity: t.auxLineOp, strokeWidth: 1.1, dash: '5 4'}),
    textEl({x: 814, y: 100, content: '可选扩展', fill: t.textMuted, font: FONT_BODY, size: 10, anchor: 'middle', weight: 500}),
    line({x1: 754, y1: 112, x2: 874, y2: 112, stroke: t.ink, strokeOpacity: t.hairlineOp, strokeWidth: 1}),
    textEl({x: 814, y: 136, content: 'SillyTavern', fill: t.textPrimary, font: FONT_TITLE, size: 13.5, weight: 600, anchor: 'middle'}),
    textEl({x: 814, y: 155, content: '角色卡导出', fill: t.textPrimary, font: FONT_TITLE, size: 13.5, weight: 600, anchor: 'middle'}),
    rect({x: 754, y: 174, w: 120, h: 48, rx: 5, fill: t.bg, stroke: t.ink, strokeOpacity: t.borderOp, strokeWidth: 1}),
    textEl({x: 814, y: 194, content: '卡面.yaml', fill: t.textPrimary, font: FONT_MONO, size: 10.5, anchor: 'middle'}),
    textEl({x: 814, y: 211, content: '+ 外观/', fill: t.textSecondary, font: FONT_MONO, size: 10.5, anchor: 'middle'}),
    ...arrowV({x: 814, y1: 224, y2: 246, color: t.ink, opacity: t.auxLineOp, width: 1.1, dash: '3 2', size: 4}),
    rect({x: 754, y: 248, w: 120, h: 28, rx: 5, fill: t.bg, stroke: t.ink, strokeOpacity: t.borderOp, strokeWidth: 1}),
    textEl({x: 814, y: 266, content: 'ygg pack', fill: t.textPrimary, font: FONT_MONO, size: 10.5, anchor: 'middle'}),
    textEl({x: 814, y: 298, content: '不介入日常', fill: t.textSecondary, font: FONT_BODY, size: 10, anchor: 'middle'}),
    textEl({x: 814, y: 314, content: '写作和扮演', fill: t.textSecondary, font: FONT_BODY, size: 10, anchor: 'middle'}),
  );

  return svgShell({
    width: 920,
    height: 350,
    ariaLabel: 'Yggdrasill 作品目录与双引擎创作循环图',
    theme: t,
    title: '作品目录与双引擎创作循环',
    tag: 'FIG 02 · WORKSPACE',
    motif: [
      [0.60, 1.0, 0.32],
      [1.0, 0, 1.0],
      [0.32, 1.0, 0.60],
    ],
    body,
  });
}

export function buildRoutingSvg(theme) {
  const t = resolveTheme(theme);
  const stages = [
    {
      num: '01',
      title: '时间与视角封卷',
      lines: ['锁定纪年和世界线', '锚定当前章节事件', '排除未发生后期事件', '过滤他方私密信息'],
      inverted: false,
    },
    {
      num: '02',
      title: '现场裁剪与空间',
      lines: ['装配在场角色档案', '注入周边空间切片', '方位、距离和耗时', '按预算挑经历与条目'],
      inverted: false,
    },
    {
      num: '03',
      title: '三级规范继承',
      lines: ['逐级覆盖缺省回退', '解析文本规范和文风', '按需附加可选旁白', '详见下方继承顺序'],
      inverted: false,
    },
    {
      num: '04',
      title: '模型叙事生成',
      lines: ['输入已组装上下文', '生成当轮叙事正文', '扮演结尾可剥离选项', '2–4 项剥离为按钮'],
      inverted: true,
    },
    {
      num: '05',
      title: '状态校验回写',
      lines: ['后台模型或同步设定', '经协议规则校验提案', '更新本局变量和状态', '或预演回写世界书/'],
      inverted: false,
    },
  ];

  const body = [];

  // Phase brackets above cards
  body.push(
    pathEl({d: 'M28,82 L28,74 L538,74 L538,82', stroke: t.ink, strokeOpacity: t.auxLineOp, strokeWidth: 1}),
    rect({x: 193, y: 65, w: 180, h: 16, fill: t.bg}),
    textEl({x: 283, y: 76.5, content: '只读确定性装配（同输入同输出）', fill: t.textMuted, font: FONT_BODY, size: 10, anchor: 'middle'}),
    pathEl({d: 'M559,82 L559,74 L715,74 L715,82', stroke: t.ink, strokeOpacity: t.auxLineOp, strokeWidth: 1}),
    rect({x: 604, y: 65, w: 66, h: 16, fill: t.bg}),
    textEl({x: 637, y: 76.5, content: '叙事生成', fill: t.textMuted, font: FONT_BODY, size: 10, anchor: 'middle'}),
    pathEl({d: 'M736,82 L736,74 L892,74 L892,82', stroke: t.ink, strokeOpacity: t.auxLineOp, strokeWidth: 1}),
    rect({x: 781, y: 65, w: 66, h: 16, fill: t.bg}),
    textEl({x: 814, y: 76.5, content: '校验回写', fill: t.textMuted, font: FONT_BODY, size: 10, anchor: 'middle'}),
  );

  const cardW = 156;
  const cardH = 160;
  const cardY = 92;
  const gap = 21;
  const startX = 28;

  for (let i = 0; i < stages.length; i++) {
    const s = stages[i];
    const x = startX + i * (cardW + gap);
    body.push(
      rect({x, y: cardY, w: cardW, h: cardH, rx: 8, fill: t.subSurface, stroke: t.ink, strokeOpacity: s.inverted ? t.auxLineOp : t.borderOp, strokeWidth: s.inverted ? 1.25 : 1.1}),
      ...headerBadge(t, {x: x + 14, y: cardY + 14, w: 28, h: 18, label: s.num, inverted: s.inverted}),
      textEl({x: x + 14, y: cardY + 53, content: s.title, fill: t.textPrimary, font: FONT_TITLE, size: 12.5, weight: 600}),
      line({x1: x + 14, y1: cardY + 64, x2: x + cardW - 14, y2: cardY + 64, stroke: t.ink, strokeOpacity: t.hairlineOp, strokeWidth: 1}),
    );
    for (let j = 0; j < s.lines.length; j++) {
      body.push(textEl({x: x + 14, y: cardY + 86 + j * 19, content: s.lines[j], fill: t.textSecondary, font: FONT_BODY, size: 10.5}));
    }
    if (i < stages.length - 1) {
      body.push(...arrowH({
        x1: x + cardW + 2,
        x2: x + cardW + gap - 2,
        y: cardY + cardH / 2,
        color: t.ink,
        opacity: t.arrowOp,
        width: 1.2,
      }));
    }
  }

  // Bottom bar: 三级规范继承链 with arrow pointing up into stage 03 (center x = 460)
  const barY = 278;
  const barH = 40;
  body.push(
    ...arrowV({x: 460, y1: barY, y2: cardY + cardH + 2, color: t.ink, opacity: t.arrowOp, width: 1.15, size: 4.2}),
    rect({x: 28, y: barY, w: 864, h: barH, rx: 6, fill: t.subSurface, stroke: t.ink, strokeOpacity: t.borderOp, strokeWidth: 1}),
    textEl({x: 44, y: barY + 24, content: '规范继承', fill: t.textMuted, font: FONT_BODY, size: 10.5, weight: 500}),
    line({x1: 112, y1: barY + 11, x2: 112, y2: barY + barH - 11, stroke: t.ink, strokeOpacity: t.hairlineOp, strokeWidth: 1}),
    rect({x: 130, y: barY + 8, w: 204, h: 24, rx: 4, fill: t.bg, stroke: t.ink, strokeOpacity: t.hairlineOp, strokeWidth: 1}),
    textEl({x: 232, y: barY + 23.8, content: '支线.yaml 或 session.json', fill: t.textPrimary, font: FONT_MONO, size: 10.5, anchor: 'middle'}),
    ...arrowH({x1: 338, x2: 368, y: barY + 20, color: t.ink, opacity: t.arrowOp, width: 1.15, size: 4}),
    rect({x: 372, y: barY + 8, w: 98, h: 24, rx: 4, fill: t.bg, stroke: t.ink, strokeOpacity: t.hairlineOp, strokeWidth: 1}),
    textEl({x: 421, y: barY + 23.8, content: '书目.yaml', fill: t.textPrimary, font: FONT_MONO, size: 10.5, anchor: 'middle'}),
    ...arrowH({x1: 474, x2: 504, y: barY + 20, color: t.ink, opacity: t.arrowOp, width: 1.15, size: 4}),
    rect({x: 508, y: barY + 8, w: 126, h: 24, rx: 4, fill: t.bg, stroke: t.ink, strokeOpacity: t.hairlineOp, strokeWidth: 1}),
    textEl({x: 571, y: barY + 23.8, content: '规范/配置.yaml', fill: t.textPrimary, font: FONT_MONO, size: 10.5, anchor: 'middle'}),
    line({x1: 654, y1: barY + 11, x2: 654, y2: barY + barH - 11, stroke: t.ink, strokeOpacity: t.hairlineOp, strokeWidth: 1}),
    textEl({x: 672, y: barY + 24, content: '缺省或设为 inherit 自动沿用上级', fill: t.textSecondary, font: FONT_BODY, size: 10.5}),
  );

  return svgShell({
    width: 920,
    height: 340,
    ariaLabel: 'Yggdrasill 单轮防剧透路由与三级规范继承流水线图',
    theme: t,
    title: '单轮防剧透路由与三级规范继承',
    tag: 'FIG 03 · ROUTING',
    motif: [
      [0.32, 0, 0.60],
      [1.0, 1.0, 1.0],
      [0.32, 0, 0.60],
    ],
    body,
  });
}

export function buildLayersSvg(theme) {
  const t = resolveTheme(theme);
  const body = [];

  // Upper zone header
  body.push(
    textEl({x: 28, y: 76, content: '建书流程 · 先立事实坐标和逻辑骨架，确认后再补正文', fill: t.textMuted, font: FONT_BODY, size: 10.5}),
  );

  const nodes = [
    {x: 28, w: 100, tag: '第 0 层', title: '全局总账', sub: '五份总账', style: 'normal'},
    {x: 142, w: 100, tag: '第 1 层', title: '基础设定', sub: '设定/ 声明', style: 'normal'},
    {x: 256, w: 102, tag: '第 2 层', title: '公共条目', sub: '地点/装备等', style: 'normal'},
    {x: 372, w: 102, tag: '第 3 层', title: '故事骨架', sub: '档案壳和分支', style: 'normal'},
    {x: 488, w: 118, tag: '审树门禁', title: 'check · if', sub: 'tree', style: 'gate'},
    {x: 620, w: 126, tag: '第 4 层', title: '角色档案', sub: '事件正文', style: 'normal'},
    {x: 770, w: 122, tag: '可选 · 第 5 层', title: '角色卡打包', sub: '离线检查', style: 'optional'},
  ];

  const nodeY = 90;
  const nodeH = 86;

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const cx = n.x + n.w / 2;
    const isGate = n.style === 'gate';
    const isOpt = n.style === 'optional';
    body.push(
      rect({
        x: n.x,
        y: nodeY,
        w: n.w,
        h: nodeH,
        rx: 7,
        fill: isGate ? t.inkBlock : t.subSurface,
        fillOpacity: isOpt ? '0.45' : undefined,
        stroke: isGate ? undefined : t.ink,
        strokeOpacity: isGate ? undefined : (isOpt ? t.auxLineOp : t.borderOp),
        strokeWidth: isGate ? undefined : 1.1,
        dash: isOpt ? '4 3' : undefined,
      }),
      textEl({
        x: cx,
        y: nodeY + 24,
        content: n.tag,
        fill: isGate ? t.inkBlockText : t.textMuted,
        fillOpacity: isGate ? '0.78' : undefined,
        font: FONT_BODY,
        size: 9.5,
        anchor: 'middle',
      }),
      textEl({
        x: cx,
        y: nodeY + 49,
        content: n.title,
        fill: isGate ? t.inkBlockText : t.textPrimary,
        font: isGate ? FONT_MONO : FONT_TITLE,
        size: isGate ? 12 : 13,
        weight: 600,
        anchor: 'middle',
      }),
      textEl({
        x: cx,
        y: nodeY + 69,
        content: n.sub,
        fill: isGate ? t.inkBlockText : t.textSecondary,
        fillOpacity: isGate ? '0.88' : undefined,
        font: isGate ? FONT_MONO : FONT_BODY,
        size: 10,
        anchor: 'middle',
      }),
    );

    if (i < nodes.length - 1) {
      const next = nodes[i + 1];
      const dashed = next.style === 'optional';
      body.push(...arrowH({
        x1: n.x + n.w + 2,
        x2: next.x - 2,
        y: nodeY + nodeH / 2,
        color: t.ink,
        opacity: dashed ? t.auxLineOp : t.arrowOp,
        width: 1.15,
        dash: dashed ? '3 2' : undefined,
        size: 4,
      }));
    }
  }

  // Divider between build flow and revision tiers
  body.push(
    line({x1: 28, y1: 196, x2: 892, y2: 196, stroke: t.ink, strokeOpacity: t.hairlineOp, strokeWidth: 1}),
    textEl({x: 28, y: 219, content: '局部修订 · 按改动字段分级执行（混合改动取最高级）', fill: t.textMuted, font: FONT_BODY, size: 10.5}),
  );

  // Lower zone: 3 revision tier cards
  const tiers = [
    {
      name: '设定级',
      scope: '对应第 1 层',
      line1: '改 设定/ 中的第二层声明',
      line2: '查全部影响并显式迁移',
    },
    {
      name: '结构级',
      scope: '对应第 2–3 层',
      line1: '改事件、角色或条目 ID',
      line2: '先 ygg trace，再跑 check, if, preview',
    },
    {
      name: '文本级',
      scope: '对应第 4–5 层',
      line1: '改第 4 / 5 层正文和条件文本',
      line2: '核对适用范围，再跑 check, format',
    },
  ];

  const tierW = 272;
  const tierH = 74;
  const tierY = 232;
  const tierGap = 24;

  for (let i = 0; i < tiers.length; i++) {
    const tr = tiers[i];
    const x = 28 + i * (tierW + tierGap);
    body.push(
      rect({x, y: tierY, w: tierW, h: tierH, rx: 7, fill: t.subSurface, stroke: t.ink, strokeOpacity: t.borderOp, strokeWidth: 1.1}),
      textEl({x: x + 16, y: tierY + 24, content: tr.name, fill: t.textPrimary, font: FONT_TITLE, size: 13, weight: 600}),
      textEl({x: x + tierW - 16, y: tierY + 23, content: tr.scope, fill: t.textMuted, font: FONT_BODY, size: 9.5, anchor: 'end'}),
      line({x1: x + 16, y1: tierY + 32, x2: x + tierW - 16, y2: tierY + 32, stroke: t.ink, strokeOpacity: t.hairlineOp, strokeWidth: 1}),
      textEl({x: x + 16, y: tierY + 48, content: tr.line1, fill: t.textSecondary, font: FONT_BODY, size: 10.5}),
      textEl({x: x + 16, y: tierY + 64, content: tr.line2, fill: t.textPrimary, font: FONT_BODY, size: 10.5}),
    );
  }

  return svgShell({
    width: 920,
    height: 330,
    ariaLabel: 'Yggdrasill 世界书分层构筑与按级修订门禁图',
    theme: t,
    title: '世界书分层构筑与按级修订门禁',
    tag: 'FIG 04 · LAYERS',
    motif: [
      [1.0, 1.0, 1.0],
      [0.60, 0.60, 0.60],
      [0.32, 0.32, 0.32],
    ],
    body,
  });
}

export const DIAGRAM_SPECS = [
  {id: 'doc-map', build: buildDocMapSvg},
  {id: 'flywheel', build: buildFlywheelSvg},
  {id: 'routing', build: buildRoutingSvg},
  {id: 'layers', build: buildLayersSvg},
];

export function renderAllDiagrams() {
  const outputs = [];
  for (const spec of DIAGRAM_SPECS) {
    for (const themeName of ['light', 'dark']) {
      outputs.push({
        relPath: `docs/assets/vis-${spec.id}-${themeName}.svg`,
        content: spec.build(themeName),
      });
    }
  }
  return outputs;
}

async function main(argv) {
  let checkOnly = false;
  let root = DEFAULT_ROOT;
  for (const arg of argv) {
    if (arg === '--check') checkOnly = true;
    else if (arg.startsWith('--')) throw new Error(`未知参数：${arg}`);
    else root = path.resolve(arg);
  }

  const diagrams = renderAllDiagrams();
  if (!checkOnly) {
    for (const item of diagrams) {
      const absPath = path.join(root, item.relPath);
      await fs.mkdir(path.dirname(absPath), {recursive: true});
      await fs.writeFile(absPath, item.content, 'utf8');
    }
    process.stdout.write(`generate-doc-diagrams: 已生成 ${diagrams.length} 张 SVG 图谱\n`);
    return 0;
  }

  const mismatches = [];
  for (const item of diagrams) {
    const absPath = path.join(root, item.relPath);
    let existing = null;
    try {
      existing = await fs.readFile(absPath, 'utf8');
    } catch {
      mismatches.push(`${item.relPath}: 文件缺失`);
      continue;
    }
    if (existing !== item.content) {
      mismatches.push(`${item.relPath}: 内容与生成器输出不一致`);
    }
  }

  if (mismatches.length > 0) {
    for (const msg of mismatches) {
      process.stderr.write(`mismatch ${msg}\n`);
    }
    process.stderr.write(`generate-doc-diagrams --check: ${mismatches.length} 项不一致\n`);
    return 1;
  }
  process.stdout.write(`generate-doc-diagrams --check: ${diagrams.length} 张 SVG 图谱逐字节一致\n`);
  return 0;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  process.exitCode = await main(process.argv.slice(2));
}
