#!/usr/bin/env node
/**
 * Deterministic minimalist geometric icon generator for Yggdrasill (Scheme 2C).
 * Zero external dependencies: exact analytical polygon SDF + 4×4 supersampled rasterizer + Node zlib.
 *
 * Design (v3 — Scheme 2C, D-2026-12-09-03):
 *   All geometry defined on normalized [0, 100] × [0, 100] canvas (y down),
 *   strictly co-sourced with `client/lib/theme/ygg_brand_mark.dart`:
 *   - Base plate: subtle warm paper vertical gradient (#F8F3E8 top -> #EFE8D9 bottom)
 *     clipped to platform rounded-square plate with restrained subtle rim.
 *   - Tapered straight warm tea-ink 3-way rays (#8E5C38, all straight lines, zero curves):
 *       * Main nib stroke:    (43.0, 59.0) -> (35.0, 67.0), width 1.6 -> 3.4
 *       * Upper-left branch:  (35.0, 67.0) -> (-4.0, 36.0), width 2.4 -> 3.0
 *       * Middle-left branch: (35.0, 67.0) -> (-4.0, 78.0), width 3.2 -> 4.4
 *       * Lower-left branch:  (35.0, 67.0) -> (15.0, 104.0), width 2.6 -> 3.4
 *   - Top-right 1/4 razor deep-ink black triangle (#1B1612, straight blade edges):
 *       (43.0, 59.0) -> (54.0, -2.0) -> (102.0, -2.0) -> (102.0, 46.0)
 *   - Near-tip straight warm-white slit (#F6F1E5, strictly clipped inside black triangle):
 *       (42.0, 36.0) -> (65.0, 59.0), width 2.3
 *
 * Outputs (13 assets):
 *   - macOS:   client/macos/Runner/Assets.xcassets/AppIcon.appiconset/app_icon_{16,32,64,128,256,512,1024}.png
 *   - Windows: client/windows/runner/resources/app_icon.ico (multi-res 16,32,48,64,128,256 PNG-in-ICO)
 *   - Android: client/android/app/src/main/res/mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher.png
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDir = path.resolve(__dirname, '..');

// --- CRC32 & PNG Encoder ---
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

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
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

// --- Exact Analytical SDF Helpers ---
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

/**
 * Exact signed distance to a simple closed 2D polygon (negative inside, positive outside).
 * Winding-independent via even-odd crossing parity.
 */
function sdPolygon(px, py, verts) {
  const n = verts.length;
  let dx0 = px - verts[0][0];
  let dy0 = py - verts[0][1];
  let d = dx0 * dx0 + dy0 * dy0;
  let s = 1.0;

  for (let i = 0, j = n - 1; i < n; j = i++) {
    const vx = verts[i][0];
    const vy = verts[i][1];
    const ex = verts[j][0] - vx;
    const ey = verts[j][1] - vy;
    const wx = px - vx;
    const wy = py - vy;
    const ee = ex * ex + ey * ey;
    const t = ee > 0 ? clamp((wx * ex + wy * ey) / ee, 0, 1) : 0;
    const bx = wx - ex * t;
    const by = wy - ey * t;
    const dist2 = bx * bx + by * by;
    if (dist2 < d) d = dist2;

    const c1 = py >= vy;
    const c2 = py < verts[j][1];
    const c3 = ex * wy > ey * wx;
    if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) {
      s = -s;
    }
  }
  return s * Math.sqrt(d);
}

/**
 * Builds the exact 4-vertex trapezoid polygon for a linearly tapered straight stroke
 * from (ax, ay) with width w1 to (bx, by) with width w2.
 */
function makeTaperedQuad(ax, ay, bx, by, w1, w2) {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  const nx = -dy / len;
  const ny = dx / len;
  const h1 = w1 * 0.5;
  const h2 = w2 * 0.5;
  return [
    [ax + nx * h1, ay + ny * h1],
    [bx + nx * h2, by + ny * h2],
    [bx - nx * h2, by - ny * h2],
    [ax - nx * h1, ay - ny * h1],
  ];
}

function blendOver(dst, sr, sg, sb, sa) {
  if (sa <= 0) return;
  const inv = 1 - sa;
  dst[0] = sr * sa + dst[0] * inv;
  dst[1] = sg * sa + dst[1] * inv;
  dst[2] = sb * sa + dst[2] * inv;
  dst[3] = sa + dst[3] * inv;
}

// --- Scheme 2C Exact Palette Constants ([0..1]) ---
// Warm paper vertical gradient: #F8F3E8 (top) -> #EFE8D9 (bottom)
const PAPER_TOP_R = 0xf8 / 255;
const PAPER_TOP_G = 0xf3 / 255;
const PAPER_TOP_B = 0xe8 / 255;

const PAPER_BOT_R = 0xef / 255;
const PAPER_BOT_G = 0xe8 / 255;
const PAPER_BOT_B = 0xd9 / 255;

// Warm tea-ink tapered 3-way rays: #8E5C38
const TEA_R = 0x8e / 255;
const TEA_G = 0x5c / 255;
const TEA_B = 0x38 / 255;

// Razor deep-ink black triangle: #1B1612
const INK_R = 0x1b / 255;
const INK_G = 0x16 / 255;
const INK_B = 0x12 / 255;

// Near-tip warm-white slit: #F6F1E5
const SLIT_R = 0xf6 / 255;
const SLIT_G = 0xf1 / 255;
const SLIT_B = 0xe5 / 255;

// --- Scheme 2C Exact Normalized [0, 100] Geometry ---
const RAY_MAIN = makeTaperedQuad(43.0, 59.0, 35.0, 67.0, 1.6, 3.4);
const RAY_UPPER = makeTaperedQuad(35.0, 67.0, -4.0, 36.0, 2.4, 3.0);
const RAY_MIDDLE = makeTaperedQuad(35.0, 67.0, -4.0, 78.0, 3.2, 4.4);
const RAY_LOWER = makeTaperedQuad(35.0, 67.0, 15.0, 104.0, 2.6, 3.4);
const RAYS = [RAY_MAIN, RAY_UPPER, RAY_MIDDLE, RAY_LOWER];

const BLACK_TRIANGLE = [
  [43.0, 59.0],
  [54.0, -2.0],
  [102.0, -2.0],
  [102.0, 46.0],
];

const WHITE_SLIT = makeTaperedQuad(42.0, 36.0, 65.0, 59.0, 2.3, 2.3);

/**
 * Evaluates Scheme 2C icon at normalized coords (u, v) in [-1, 1] × [-1, 1] (y down).
 * mode: 'macos' (HIG squircle inset) | 'full' (rounded square full-bleed for Android/Windows)
 */
function sampleIcon(u, v, pixelSize, mode) {
  const aaPlate = pixelSize * 0.6;
  const px = [0, 0, 0, 0];

  const inset = mode === 'macos' ? 0.825 : 0.94;
  const corner = mode === 'macos' ? 0.22 : 0.21;
  const dPlate = sdRoundedBox(u, v, inset, inset, corner);

  const plateCov = 1 - smoothstep(-aaPlate, aaPlate, dPlate);
  if (plateCov <= 0.001) return px;

  // Map plate interior [-inset, +inset] to exact [0, 100] design coordinates
  const invSpan = 50.0 / inset;
  const x = (u + inset) * invSpan;
  const y = (v + inset) * invSpan;
  const aaDesign = pixelSize * invSpan * 0.55;

  // 1. Subtle warm paper vertical gradient (#F8F3E8 -> #EFE8D9)
  const gy = clamp(y / 100.0, 0, 1);
  const bgR = PAPER_TOP_R + (PAPER_BOT_R - PAPER_TOP_R) * gy;
  const bgG = PAPER_TOP_G + (PAPER_BOT_G - PAPER_TOP_G) * gy;
  const bgB = PAPER_TOP_B + (PAPER_BOT_B - PAPER_TOP_B) * gy;
  blendOver(px, bgR, bgG, bgB, plateCov);

  // 2. Tapered straight warm tea-ink 3-way rays (#8E5C38), clipped to plate
  let dRays = Infinity;
  for (let i = 0; i < RAYS.length; i++) {
    const dr = sdPolygon(x, y, RAYS[i]);
    if (dr < dRays) dRays = dr;
  }
  const rayCov = (1 - smoothstep(-aaDesign, aaDesign, dRays)) * plateCov;
  if (rayCov > 0.001) {
    blendOver(px, TEA_R, TEA_G, TEA_B, rayCov);
  }

  // 3. Top-right 1/4 razor deep-ink black triangle (#1B1612), clipped to plate
  const dTri = sdPolygon(x, y, BLACK_TRIANGLE);
  const triCov = (1 - smoothstep(-aaDesign, aaDesign, dTri)) * plateCov;
  if (triCov > 0.001) {
    blendOver(px, INK_R, INK_G, INK_B, triCov);
  }

  // 4. Near-tip straight warm-white slit (#F6F1E5), strictly clipped INSIDE black triangle
  const dSlitRaw = sdPolygon(x, y, WHITE_SLIT);
  const dSlitClipped = Math.max(dSlitRaw, dTri);
  const slitCov = (1 - smoothstep(-aaDesign, aaDesign, dSlitClipped)) * plateCov;
  if (slitCov > 0.001) {
    blendOver(px, SLIT_R, SLIT_G, SLIT_B, slitCov);
  }

  // 5. Restrained subtle rim inside plate edge for crispness on light wallpapers
  const rimWidth = Math.max(pixelSize * 1.0, inset * 0.012);
  if (dPlate > -rimWidth * 2.0 && dPlate < aaPlate) {
    const innerEdge = smoothstep(-rimWidth - aaPlate, -rimWidth + aaPlate, dPlate);
    const rimCov = innerEdge * plateCov * 0.10;
    if (rimCov > 0.001) {
      blendOver(px, INK_R, INK_G, INK_B, rimCov);
    }
  }

  return px;
}

function renderIcon(size, mode) {
  const rgba = Buffer.alloc(size * size * 4);
  const ss = 4; // 4×4 supersampling at every resolution
  const pixelSize = 2.0 / size;
  const invSS2 = 1 / (ss * ss);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < ss; sy++) {
        const v = ((y + (sy + 0.5) / ss) / size) * 2 - 1;
        for (let sx = 0; sx < ss; sx++) {
          const u = ((x + (sx + 0.5) / ss) / size) * 2 - 1;
          const c = sampleIcon(u, v, pixelSize, mode);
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

      const idx = (y * size + x) * 4;
      if (a > 0.0001) {
        rgba[idx] = Math.round(clamp(r / a, 0, 1) * 255);
        rgba[idx + 1] = Math.round(clamp(g / a, 0, 1) * 255);
        rgba[idx + 2] = Math.round(clamp(b / a, 0, 1) * 255);
        rgba[idx + 3] = Math.round(clamp(a, 0, 1) * 255);
      } else {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
      }
    }
  }
  return encodePng(size, size, rgba);
}

function writeTarget(relPath, buf) {
  const abs = path.join(clientDir, relPath);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, buf);
  console.log(`[icon] ${relPath} (${buf.length} bytes)`);
}

// 1. macOS 7 sizes
const macSizes = [16, 32, 64, 128, 256, 512, 1024];
for (const size of macSizes) {
  const png = renderIcon(size, 'macos');
  writeTarget(
    `macos/Runner/Assets.xcassets/AppIcon.appiconset/app_icon_${size}.png`,
    png,
  );
}

// 2. Windows multi-resolution ICO
const winSizes = [16, 32, 48, 64, 128, 256];
const winEntries = winSizes.map((size) => ({
  size,
  png: renderIcon(size, 'full'),
}));
writeTarget('windows/runner/resources/app_icon.ico', encodeIco(winEntries));

// 3. Android 5 mipmap densities
const androidTargets = [
  { dir: 'mipmap-mdpi', size: 48 },
  { dir: 'mipmap-hdpi', size: 72 },
  { dir: 'mipmap-xhdpi', size: 96 },
  { dir: 'mipmap-xxhdpi', size: 144 },
  { dir: 'mipmap-xxxhdpi', size: 192 },
];
for (const { dir, size } of androidTargets) {
  const png = renderIcon(size, 'full');
  writeTarget(`android/app/src/main/res/${dir}/ic_launcher.png`, png);
}

console.log('[icon] All Scheme 2C Yggdrasill icons generated successfully.');
