#!/usr/bin/env node
/**
 * Deterministic minimalist pixel-matrix World Tree App Icon generator for Yggdrasill.
 * Zero external dependencies: analytical SDF + 4×4 supersampled rasterizer + Node zlib/crypto.
 *
 * Design (D-2026-12-26-03):
 *   14×14 pixel-matrix World Tree on a 1024×1024 base canvas, aligned to the
 *   Gallery White / Night Ink palette (素白 #FAFAF8 / #141413, 夜墨 #0D1117 / #E6EDF3):
 *   - 5 hierarchical opacity tiers: T = 1.00, C = 0.80, M = 0.56, d = 0.42, f = 0.30.
 *   - macOS 27 Liquid Glass .icon bundle (3 closed-<rect> SVG layers + fill-specializations).
 *   - macOS AppIcon.appiconset fallback PNGs (7 sizes: 824/1024 squircle, p = 4.6).
 *   - Linux hicolor full-bleed rounded-square PNGs (128, 256, 512; 94% plate, r = 10.5%).
 *   - Windows multi-resolution PNG-in-ICO (16, 32, 48, 64, 128, 256; 94% plate).
 *   - Android legacy mipmap PNGs (48, 72, 96, 144, 192; 94% plate) + API 26+ adaptive XMLs
 *     (background, foreground, Android 13+ monochrome scaled 0.635 into the 66dp safe circle).
 *
 * Usage:
 *   node client/scripts/generate-app-icons.mjs          # write all 24 derived icon assets
 *   node client/scripts/generate-app-icons.mjs --check  # verify exact byte match in memory
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.resolve(__dirname, '..');

// --- Palette Tokens ---
const LIGHT_BG_HEX = '#FAFAF8';
const LIGHT_INK_HEX = '#141413';
const LIGHT_BORDER_HEX = '#E3E2DC';
const DARK_INK_HEX = '#FFFFFF'; // Monochrome mask uses white ink with alpha tiers

const EXT_LIGHT_BG = 'extended-srgb:0.98039,0.98039,0.97255,1.00000';
const EXT_DARK_BG = 'extended-srgb:0.05098,0.06667,0.09020,1.00000';
const EXT_DARK_INK = 'extended-srgb:0.90196,0.92941,0.95294,1.00000';

const hexToRgb01 = (hex) => [
  parseInt(hex.slice(1, 3), 16) / 255,
  parseInt(hex.slice(3, 5), 16) / 255,
  parseInt(hex.slice(5, 7), 16) / 255,
];

const LIGHT_BG = hexToRgb01(LIGHT_BG_HEX);
const LIGHT_INK = hexToRgb01(LIGHT_INK_HEX);
const LIGHT_BORDER = hexToRgb01(LIGHT_BORDER_HEX);

// --- 14×14 Pixel-Matrix Grid Parameters (1024×1024 Canvas) ---
const CANVAS = 1024;
const GRID_N = 14;
const CELL_STEP = 50.0;
const CELL_SIZE = 43.0;
const CELL_GAP = CELL_STEP - CELL_SIZE; // 7.0
const GRID_SPAN = GRID_N * CELL_STEP - CELL_GAP; // 693.0
const GRID_ORIGIN = (CANVAS - GRID_SPAN) * 0.5; // 165.5

const TIER_OPACITY = {
  T: 1.00,
  C: 0.80,
  M: 0.56,
  d: 0.42,
  f: 0.30,
};

const DARK_OPACITY_CANOPY = 0.72;
const DARK_OPACITY_DRIFT = 0.38;

// macOS squircle fallback geometry
const SQUIRCLE_SIZE = 824.0;
const SQUIRCLE_SCALE = SQUIRCLE_SIZE / CANVAS; // 0.8046875
const SQUIRCLE_HALF_NORM = SQUIRCLE_SCALE * 50.0; // 40.234375 on [0, 100]
const SQUIRCLE_EXPONENT = 4.6;
const SQUIRCLE_BORDER_NORM = (1.5 / CANVAS) * 100.0; // 1.5 / 1024 normalized to [0, 100]

// Full-bleed rounded-square geometry (Linux / Windows / Android legacy mipmaps)
const FULL_HALF_NORM = 47.0; // 94% plate width/height on [0, 100]
const FULL_CORNER_NORM = 10.5;
const FULL_SCALE = (FULL_HALF_NORM * 2) / 100.0; // 0.94

// Android adaptive icon scale into 66dp safe circle inside 108dp viewport
const ANDROID_ADAPTIVE_SCALE = 0.635;

// --- Build 14×14 World Tree Matrix ---
function sym(row, cols, tier) {
  const out = [];
  for (const c of cols) {
    out.push([row, c, tier]);
    const mirror = GRID_N - 1 - c;
    if (mirror !== c) out.push([row, mirror, tier]);
  }
  return out;
}

function buildMatrix() {
  const cells = new Map();
  const put = (items) => {
    for (const [r, c, t] of items) {
      cells.set(`${r},${c}`, [r, c, t]);
    }
  };

  // 1. Trunk and grounded roots
  put(sym(13, [4, 6], 'T'));
  put(sym(12, [5, 6], 'T'));
  for (const r of [8, 9, 10, 11]) {
    put(sym(r, [6], 'T'));
  }

  // 2. Y-shaped primary branch skeleton
  put(sym(7, [5, 6], 'T'));
  put(sym(6, [4, 6], 'T'));
  put(sym(5, [3, 6], 'T'));
  put(sym(4, [4, 6], 'T'));
  put(sym(3, [6], 'T'));
  put(sym(2, [6], 'T'));

  // 3. Geometric canopy with interior breathing negative space
  put(sym(7, [3], 'M'));
  put(sym(6, [2], 'M'));
  put(sym(6, [3], 'C'));
  put(sym(5, [1], 'M'));
  put(sym(5, [2, 4], 'C'));
  put(sym(4, [1], 'M'));
  put(sym(4, [2, 5], 'C'));
  put(sym(3, [2], 'M'));
  put(sym(3, [3, 4, 5], 'C'));
  put(sym(2, [3], 'M'));
  put(sym(2, [4, 5], 'C'));
  put(sym(1, [5], 'M'));
  put(sym(1, [6], 'C'));

  // 4. Diagonal wind-drift dissolving pixels
  for (const key of ['3,2', '2,3', '2,4', '1,5']) {
    cells.delete(key);
  }
  cells.set('3,1', [3, 1, 'd']);
  cells.set('2,2', [2, 2, 'd']);
  cells.set('1,4', [1, 4, 'd']);
  cells.set('0,5', [0, 5, 'd']);
  cells.set('1,1', [1, 1, 'f']);
  cells.set('0,2', [0, 2, 'f']);
  cells.set('0,0', [0, 0, 'f']);

  return [...cells.values()].sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));
}

const MATRIX = buildMatrix();

// --- Formatting & SVG / XML Builders ---
function fmt(val) {
  const s = val.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  return s === '-0' ? '0' : s;
}

function fmtCoord(val) {
  const s = val.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
  return s === '-0' ? '0' : s;
}

function renderLayerSvg(allowedTiers, color) {
  const rects = [];
  for (const [r, c, t] of MATRIX) {
    if (!(t in allowedTiers)) continue;
    const x = GRID_ORIGIN + c * CELL_STEP;
    const y = GRID_ORIGIN + r * CELL_STEP;
    const op = allowedTiers[t];
    const opAttr = op >= 0.999 ? '' : ` fill-opacity="${op.toFixed(2)}"`;
    rects.push(
      `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(CELL_SIZE)}" height="${fmt(CELL_SIZE)}" fill="${color}"${opAttr}/>`,
    );
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS}" height="${CANVAS}" viewBox="0 0 ${CANVAS} ${CANVAS}">${rects.join('')}</svg>\n`;
}

function buildIconJson() {
  // Top-level omits "fill" and declares only "fill-specializations" for Icon Composer / actool.
  const doc = {
    'fill-specializations': [
      {
        value: {
          solid: EXT_LIGHT_BG,
        },
      },
      {
        appearance: 'dark',
        value: {
          solid: EXT_DARK_BG,
        },
      },
    ],
    groups: [
      {
        name: 'Drift',
        lighting: 'individual',
        'opacity-specializations': [
          {
            appearance: 'dark',
            value: DARK_OPACITY_DRIFT,
          },
        ],
        shadow: {
          kind: 'neutral',
          opacity: 0.08,
        },
        specular: true,
        translucency: {
          enabled: true,
          value: 0.24,
        },
        layers: [
          {
            name: '3-drift',
            'image-name': '3-drift.svg',
            glass: true,
            'fill-specializations': [
              {
                appearance: 'dark',
                value: {
                  solid: EXT_DARK_INK,
                },
              },
            ],
            position: {
              scale: 1,
              'translation-in-points': [0, 0],
            },
          },
        ],
      },
      {
        name: 'Canopy',
        lighting: 'individual',
        'opacity-specializations': [
          {
            appearance: 'dark',
            value: DARK_OPACITY_CANOPY,
          },
        ],
        shadow: {
          kind: 'neutral',
          opacity: 0.14,
        },
        specular: true,
        translucency: {
          enabled: true,
          value: 0.16,
        },
        layers: [
          {
            name: '2-canopy',
            'image-name': '2-canopy.svg',
            glass: true,
            'fill-specializations': [
              {
                appearance: 'dark',
                value: {
                  solid: EXT_DARK_INK,
                },
              },
            ],
            position: {
              scale: 1,
              'translation-in-points': [0, 0],
            },
          },
        ],
      },
      {
        name: 'Trunk',
        lighting: 'individual',
        shadow: {
          kind: 'neutral',
          opacity: 0.22,
        },
        specular: true,
        translucency: {
          enabled: true,
          value: 0.06,
        },
        layers: [
          {
            name: '1-trunk',
            'image-name': '1-trunk.svg',
            glass: true,
            'fill-specializations': [
              {
                appearance: 'dark',
                value: {
                  solid: EXT_DARK_INK,
                },
              },
            ],
            position: {
              scale: 1,
              'translation-in-points': [0, 0],
            },
          },
        ],
      },
    ],
    'supported-platforms': {
      squares: ['macOS'],
    },
  };
  return `${JSON.stringify(doc, null, 2)}\n`;
}

function buildAndroidAdaptiveXml() {
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">',
    '    <background android:drawable="@drawable/ic_launcher_background" />',
    '    <foreground android:drawable="@drawable/ic_launcher_foreground" />',
    '    <monochrome android:drawable="@drawable/ic_launcher_monochrome" />',
    '</adaptive-icon>',
    '',
  ].join('\n');
}

function buildAndroidBackgroundXml() {
  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    `<vector xmlns:android="http://schemas.android.com/apk/res/android"`,
    '    android:width="108dp"',
    '    android:height="108dp"',
    `    android:viewportWidth="${CANVAS}"`,
    `    android:viewportHeight="${CANVAS}">`,
    '    <path',
    `        android:fillColor="${LIGHT_BG_HEX}"`,
    `        android:pathData="M0,0L${CANVAS},0L${CANVAS},${CANVAS}L0,${CANVAS}Z" />`,
    '</vector>',
    '',
  ].join('\n');
}

function buildAndroidTreeVectorXml(fillColor) {
  const cx = CANVAS * 0.5;
  const s = ANDROID_ADAPTIVE_SCALE;
  const tiers = ['T', 'C', 'M', 'd', 'f'];
  const paths = [];

  for (const tier of tiers) {
    const subpaths = [];
    for (const [r, c, t] of MATRIX) {
      if (t !== tier) continue;
      const x0 = cx + (GRID_ORIGIN + c * CELL_STEP - cx) * s;
      const y0 = cx + (GRID_ORIGIN + r * CELL_STEP - cx) * s;
      const x1 = x0 + CELL_SIZE * s;
      const y1 = y0 + CELL_SIZE * s;
      subpaths.push(
        `M${fmtCoord(x0)},${fmtCoord(y0)}L${fmtCoord(x1)},${fmtCoord(y0)}L${fmtCoord(x1)},${fmtCoord(y1)}L${fmtCoord(x0)},${fmtCoord(y1)}Z`,
      );
    }
    const op = TIER_OPACITY[tier];
    const alphaLine = op >= 0.999 ? [] : [`        android:fillAlpha="${op.toFixed(2)}"`];
    paths.push(
      [
        '    <path',
        `        android:fillColor="${fillColor}"`,
        ...alphaLine,
        `        android:pathData="${subpaths.join(' ')}" />`,
      ].join('\n'),
    );
  }

  return [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<vector xmlns:android="http://schemas.android.com/apk/res/android"',
    '    android:width="108dp"',
    '    android:height="108dp"',
    `    android:viewportWidth="${CANVAS}"`,
    `    android:viewportHeight="${CANVAS}">`,
    ...paths,
    '</vector>',
    '',
  ].join('\n');
}

// --- CRC32, PNG & ICO Encoders ---
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

// --- Semantically Equivalent Canonical Payloads (cross-architecture zlib tolerance) ---
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function unfilterPngScanlines(raw, width, height) {
  const bpp = 4;
  const stride = width * bpp;
  const pixels = Buffer.alloc(stride * height);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    if (filter > 4) return null;
    const rowOff = y * stride;
    for (let x = 0; x < stride; x++) {
      const encoded = raw[pos++];
      const left = x >= bpp ? pixels[rowOff + x - bpp] : 0;
      const up = y > 0 ? pixels[rowOff - stride + x] : 0;
      const upLeft = y > 0 && x >= bpp ? pixels[rowOff - stride + x - bpp] : 0;
      let value = encoded;
      if (filter === 1) value = (encoded + left) & 0xff;
      else if (filter === 2) value = (encoded + up) & 0xff;
      else if (filter === 3) value = (encoded + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) value = (encoded + paethPredictor(left, up, upLeft)) & 0xff;
      pixels[rowOff + x] = value;
    }
  }
  return pos === raw.length ? pixels : null;
}

/**
 * Canonical PNG payload: IHDR (13 bytes) + unfiltered RGBA pixels.
 * Returns null on any signature/chunk/CRC/IHDR/inflate/length/filter violation.
 */
function canonicalPngPayload(buf) {
  if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  let offset = 8;
  let ihdr = null;
  let width = 0;
  let height = 0;
  let sawIend = false;
  const idatChunks = [];
  while (offset < buf.length) {
    if (offset + 12 > buf.length) return null;
    const len = buf.readUInt32BE(offset);
    if (len > 0x7fffffff) return null;
    const typeStart = offset + 4;
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > buf.length) return null;
    const type = buf.subarray(typeStart, dataStart).toString('ascii');
    if (buf.readUInt32BE(dataEnd) !== crc32(buf.subarray(typeStart, dataEnd))) return null;
    const data = buf.subarray(dataStart, dataEnd);
    if (type === 'IHDR') {
      if (ihdr !== null || offset !== 8 || len !== 13) return null;
      if (data[8] !== 8 || data[9] !== 6 || data[10] !== 0 || data[11] !== 0 || data[12] !== 0) return null;
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (width === 0 || height === 0 || width > 0x7fffffff || height > 0x7fffffff) return null;
      ihdr = Buffer.from(data);
    } else if (type === 'IDAT') {
      if (ihdr === null || sawIend) return null;
      idatChunks.push(data);
    } else if (type === 'IEND') {
      if (ihdr === null || len !== 0 || sawIend) return null;
      sawIend = true;
      offset = dataEnd + 4;
      break;
    } else {
      return null;
    }
    offset = dataEnd + 4;
  }
  if (ihdr === null || !sawIend || offset !== buf.length || idatChunks.length === 0) return null;

  const stride = width * 4;
  const expectedRawLength = (stride + 1) * height;
  if (!Number.isSafeInteger(expectedRawLength)) return null;

  let raw;
  try {
    raw = zlib.inflateSync(Buffer.concat(idatChunks));
  } catch {
    return null;
  }
  if (raw.length !== expectedRawLength) return null;
  const rgba = unfilterPngScanlines(raw, width, height);
  if (rgba === null) return null;
  return Buffer.concat([ihdr, rgba]);
}

/**
 * Canonical ICO payload: concatenated canonical PNG payloads of all entries.
 * Returns null on header/directory/metadata/bounds/contiguity/PNG violations.
 */
function canonicalIcoPayload(buf) {
  if (buf.length < 6) return null;
  if (buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return null;
  const count = buf.readUInt16LE(4);
  if (count === 0) return null;
  const dirEnd = 6 + count * 16;
  if (dirEnd > buf.length) return null;

  const entries = [];
  for (let i = 0; i < count; i++) {
    const entryOff = 6 + i * 16;
    const widthByte = buf[entryOff];
    const heightByte = buf[entryOff + 1];
    if (buf[entryOff + 2] !== 0 || buf[entryOff + 3] !== 0) return null;
    if (buf.readUInt16LE(entryOff + 4) !== 1 || buf.readUInt16LE(entryOff + 6) !== 32) return null;
    const bytesInRes = buf.readUInt32LE(entryOff + 8);
    const imageOffset = buf.readUInt32LE(entryOff + 12);
    if (bytesInRes === 0 || imageOffset < dirEnd || imageOffset + bytesInRes > buf.length) return null;
    entries.push({widthByte, heightByte, bytesInRes, imageOffset});
  }

  const sorted = [...entries].sort((a, b) => a.imageOffset - b.imageOffset);
  let cursor = dirEnd;
  for (const entry of sorted) {
    if (entry.imageOffset !== cursor) return null;
    cursor = entry.imageOffset + entry.bytesInRes;
  }
  if (cursor !== buf.length) return null;

  const payloads = [];
  for (const entry of entries) {
    const png = canonicalPngPayload(buf.subarray(entry.imageOffset, entry.imageOffset + entry.bytesInRes));
    if (png === null) return null;
    const width = png.readUInt32BE(0);
    const height = png.readUInt32BE(4);
    const expectedWidthByte = width >= 256 ? 0 : width;
    const expectedHeightByte = height >= 256 ? 0 : height;
    if (entry.widthByte !== expectedWidthByte || entry.heightByte !== expectedHeightByte) return null;
    payloads.push(png);
  }
  return Buffer.concat(payloads);
}

function canonicalPayload(relPath, buf) {
  if (relPath.endsWith('.png')) return canonicalPngPayload(buf);
  if (relPath.endsWith('.ico')) return canonicalIcoPayload(buf);
  return buf;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = 1 (ICO)
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  let offset = 6 + entries.length * 16;
  for (const e of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = e.size >= 256 ? 0 : e.size;
    dir[1] = e.size >= 256 ? 0 : e.size;
    dir[2] = 0;
    dir[3] = 0;
    dir.writeUInt16LE(1, 4);
    dir.writeUInt16LE(32, 6);
    dir.writeUInt32LE(e.png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    offset += e.png.length;
  }
  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.png)]);
}

// --- Analytical SDF Helpers ---
function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - r;
}

function sdSquircle(px, py, halfSize, p) {
  const ux = Math.abs(px) / halfSize;
  const uy = Math.abs(py) / halfSize;
  if (ux === 0 && uy === 0) return -halfSize;
  const sum = Math.pow(ux, p) + Math.pow(uy, p);
  const r = Math.pow(sum, 1 / p);
  const gx = ux > 0 ? Math.pow(ux, p - 1) : 0;
  const gy = uy > 0 ? Math.pow(uy, p - 1) : 0;
  const grad = Math.hypot(gx, gy) / Math.pow(sum, (p - 1) / p);
  return ((r - 1) * halfSize) / (grad || 1);
}

function buildScaledCells(scale) {
  const cx = CANVAS * 0.5;
  const factor = 100.0 / CANVAS;
  return MATRIX.map(([r, c, t]) => {
    const x0 = (cx + (GRID_ORIGIN + c * CELL_STEP - cx) * scale) * factor;
    const y0 = (cx + (GRID_ORIGIN + r * CELL_STEP - cx) * scale) * factor;
    const size = CELL_SIZE * scale * factor;
    return {
      x0,
      y0,
      x1: x0 + size,
      y1: y0 + size,
      opacity: TIER_OPACITY[t],
    };
  });
}

const MACOS_CELLS = buildScaledCells(SQUIRCLE_SCALE);
const FULL_CELLS = buildScaledCells(FULL_SCALE);

function blendOver(dst, rgb, sa) {
  if (sa <= 0) return;
  const inv = 1 - sa;
  dst[0] = rgb[0] * sa + dst[0] * inv;
  dst[1] = rgb[1] * sa + dst[1] * inv;
  dst[2] = rgb[2] * sa + dst[2] * inv;
  dst[3] = sa + dst[3] * inv;
}

/**
 * Sample the icon at normalized coords (x, y) in [0, 100] × [0, 100].
 * mode: 'macos' (824/1024 squircle, p = 4.6) | 'full' (94% rounded square, r = 10.5)
 */
function sampleIcon(x, y, designPixelSize, mode) {
  const aa = designPixelSize * 0.05;
  const px = [0, 0, 0, 0];

  const dPlate =
    mode === 'macos'
      ? sdSquircle(x - 50.0, y - 50.0, SQUIRCLE_HALF_NORM, SQUIRCLE_EXPONENT)
      : sdRoundedBox(x - 50.0, y - 50.0, FULL_HALF_NORM, FULL_HALF_NORM, FULL_CORNER_NORM);

  const plateCov = 1 - smoothstep(-aa, aa, dPlate);
  if (plateCov <= 0.001) return px;

  // Base plate (#FAFAF8)
  blendOver(px, LIGHT_BG, plateCov);

  // Inner hairline border (#E3E2DC, 1.5 / 1024 normalized)
  const rimWidth = SQUIRCLE_BORDER_NORM;
  if (dPlate > -rimWidth - aa) {
    const innerEdge = smoothstep(-rimWidth - aa, -rimWidth + aa, dPlate);
    blendOver(px, LIGHT_BORDER, innerEdge * plateCov);
  }

  // 14×14 pixel-matrix World Tree (#141413 with 5 opacity tiers)
  const cells = mode === 'macos' ? MACOS_CELLS : FULL_CELLS;
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    if (x >= cell.x0 && x <= cell.x1 && y >= cell.y0 && y <= cell.y1) {
      blendOver(px, LIGHT_INK, cell.opacity * plateCov);
      break;
    }
  }

  return px;
}

function renderIcon(size, mode) {
  const rgba = Buffer.alloc(size * size * 4);
  const ss = 4; // 4×4 supersampling at every resolution
  const designPixelSize = 100.0 / size;
  const invSS2 = 1 / (ss * ss);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < ss; sy++) {
        const y = ((py + (sy + 0.5) / ss) / size) * 100.0;
        for (let sx = 0; sx < ss; sx++) {
          const x = ((px + (sx + 0.5) / ss) / size) * 100.0;
          const c = sampleIcon(x, y, designPixelSize, mode);
          r += c[0];
          g += c[1];
          b += c[2];
          a += c[3];
        }
      }
      r *= invSS2;
      g *= invSS2;
      b *= invSS2;
      a *= invSS2;

      const idx = (py * size + px) * 4;
      if (a > 0.0001) {
        rgba[idx] = Math.round(clamp(r / a, 0, 1) * 255);
        rgba[idx + 1] = Math.round(clamp(g / a, 0, 1) * 255);
        rgba[idx + 2] = Math.round(clamp(b / a, 0, 1) * 255);
        rgba[idx + 3] = Math.round(clamp(a, 0, 1) * 255);
      }
    }
  }
  return encodePng(size, size, rgba);
}

// --- Build Complete Asset Map (24 Files, Relative to client/) ---
function buildAllAssets() {
  const assets = new Map();

  // 1. macOS 27 Liquid Glass .icon bundle (4 files, byte-identical to signed master)
  assets.set('macos/Runner/AppIcon.icon/icon.json', Buffer.from(buildIconJson(), 'utf8'));
  assets.set(
    'macos/Runner/AppIcon.icon/Assets/1-trunk.svg',
    Buffer.from(renderLayerSvg({ T: TIER_OPACITY.T }, LIGHT_INK_HEX), 'utf8'),
  );
  assets.set(
    'macos/Runner/AppIcon.icon/Assets/2-canopy.svg',
    Buffer.from(renderLayerSvg({ C: TIER_OPACITY.C, M: TIER_OPACITY.M }, LIGHT_INK_HEX), 'utf8'),
  );
  assets.set(
    'macos/Runner/AppIcon.icon/Assets/3-drift.svg',
    Buffer.from(renderLayerSvg({ d: TIER_OPACITY.d, f: TIER_OPACITY.f }, LIGHT_INK_HEX), 'utf8'),
  );

  // 2. macOS AppIcon.appiconset fallback PNGs (7 sizes)
  for (const size of [16, 32, 64, 128, 256, 512, 1024]) {
    assets.set(
      `macos/Runner/Assets.xcassets/AppIcon.appiconset/app_icon_${size}.png`,
      renderIcon(size, 'macos'),
    );
  }

  // 3. Linux standalone full-bleed hicolor PNGs (3 sizes)
  for (const size of [128, 256, 512]) {
    assets.set(`linux/packaging/icons/app_icon_${size}.png`, renderIcon(size, 'full'));
  }

  // 4. Windows multi-resolution ICO (6 PNG-in-ICO sizes)
  const winEntries = [16, 32, 48, 64, 128, 256].map((size) => ({
    size,
    png: renderIcon(size, 'full'),
  }));
  assets.set('windows/runner/resources/app_icon.ico', encodeIco(winEntries));

  // 5. Android legacy mipmap PNGs (5 densities)
  for (const [dir, size] of [
    ['mipmap-mdpi', 48],
    ['mipmap-hdpi', 72],
    ['mipmap-xhdpi', 96],
    ['mipmap-xxhdpi', 144],
    ['mipmap-xxxhdpi', 192],
  ]) {
    assets.set(`android/app/src/main/res/${dir}/ic_launcher.png`, renderIcon(size, 'full'));
  }

  // 6. Android API 26+ adaptive icon & Android 13+ monochrome XMLs (4 files)
  assets.set(
    'android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml',
    Buffer.from(buildAndroidAdaptiveXml(), 'utf8'),
  );
  assets.set(
    'android/app/src/main/res/drawable/ic_launcher_background.xml',
    Buffer.from(buildAndroidBackgroundXml(), 'utf8'),
  );
  assets.set(
    'android/app/src/main/res/drawable/ic_launcher_foreground.xml',
    Buffer.from(buildAndroidTreeVectorXml(LIGHT_INK_HEX), 'utf8'),
  );
  assets.set(
    'android/app/src/main/res/drawable/ic_launcher_monochrome.xml',
    Buffer.from(buildAndroidTreeVectorXml(DARK_INK_HEX), 'utf8'),
  );

  return assets;
}

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function main() {
  const args = process.argv.slice(2);
  const checkOnly = args.includes('--check');
  const unknown = args.filter((arg) => arg !== '--check');
  if (unknown.length > 0) {
    console.error(`[icon] Unknown arguments: ${unknown.join(' ')}`);
    process.exit(2);
  }

  const assets = buildAllAssets();

  if (checkOnly) {
    const diffs = [];
    for (const [relPath, expected] of assets) {
      const abs = path.join(clientDir, relPath);
      if (!fs.existsSync(abs)) {
        diffs.push(`MISSING  client/${relPath}`);
        continue;
      }
      const expectedCanon = canonicalPayload(relPath, expected);
      const actual = fs.readFileSync(abs);
      const actualCanon = canonicalPayload(relPath, actual);
      if (actualCanon === null || !actualCanon.equals(expectedCanon)) {
        const diskHash = sha256(actualCanon ?? actual).slice(0, 12);
        diffs.push(`DRIFT    client/${relPath} (disk=${diskHash}, expected=${sha256(expectedCanon).slice(0, 12)})`);
      }
    }
    if (diffs.length > 0) {
      console.error(`[icon] Check failed (${diffs.length}/${assets.size} file(s) out of date):`);
      for (const line of diffs) console.error(`  ${line}`);
      process.exit(1);
    }
    console.log(`[icon] Check passed: ${assets.size} files match deterministically.`);
    return;
  }

  for (const [relPath, buf] of assets) {
    const abs = path.join(clientDir, relPath);
    if (fs.existsSync(abs)) {
      const expectedCanon = canonicalPayload(relPath, buf);
      const diskCanon = canonicalPayload(relPath, fs.readFileSync(abs));
      if (diskCanon !== null && diskCanon.equals(expectedCanon)) {
        console.log(`[icon] client/${relPath} (unchanged)`);
        continue;
      }
    }
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, buf);
    console.log(`[icon] client/${relPath} (${buf.length} bytes)`);
  }
  console.log(`[icon] Generated ${assets.size} Yggdrasill pixel-matrix app icon assets.`);
}

main();
