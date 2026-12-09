#!/usr/bin/env node
/**
 * Deterministic minimalist geometric icon generator for Yggdrasill (Scheme M2-C).
 * Zero external dependencies: analytical SDF + 4×4 supersampled rasterizer + Node zlib.
 *
 * Design (v4 — Scheme M2-C, D-2026-12-09-07):
 *   Flat warm-paper modern emblem ("Open Book & World Tree") defined on normalized
 *   [0, 100] × [0, 100] canvas (y down), with zero blur shadows and zero pseudo-3D gradients:
 *   - Base plate: pure flat warm paper (#F8F4EC) + ultra-thin 1 px rim (#E2D9C9, alpha 0.75);
 *     macOS clips to standard squircle (halfSize = 44.5, p = 4.6), Windows/Android use
 *     platform full-bleed rounded-square plate.
 *   - Deep roast-espresso book cover (#251F1B): symmetric double-curved lower wings.
 *   - Warm stone open book pages (#DDD2C0): symmetric double-curved upper wings with clean
 *     paper-white negative-space gaps from spine and cover.
 *   - Warm terracotta 3-branch tapered World Tree (#A7592E): central trunk nestled into
 *     spine valley (50, 71.5) with elliptical optical rounded apex, flanked by two graceful
 *     sweeping branches with circular optical tips.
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
 * Signed distance approximation to a superellipse (squircle) centered at origin
 * with half-size H and exponent p, normalized by gradient magnitude for uniform AA & rim.
 */
function sdSquircle(px, py, halfSize, p) {
  const ux = Math.abs(px) / halfSize;
  const uy = Math.abs(py) / halfSize;
  if (ux === 0 && uy === 0) return -halfSize;
  const xp = Math.pow(ux, p);
  const yp = Math.pow(uy, p);
  const sum = xp + yp;
  const r = Math.pow(sum, 1 / p);
  const gx = ux > 0 ? Math.pow(ux, p - 1) : 0;
  const gy = uy > 0 ? Math.pow(uy, p - 1) : 0;
  const grad = Math.hypot(gx, gy) / Math.pow(sum, (p - 1) / p);
  return ((r - 1) * halfSize) / (grad || 1);
}

function sdCircle(px, py, cx, cy, r) {
  return Math.hypot(px - cx, py - cy) - r;
}

function sdEllipseApprox(px, py, cx, cy, rx, ry) {
  const dx = (px - cx) / rx;
  const dy = (py - cy) / ry;
  const k0 = Math.hypot(dx, dy);
  if (k0 < 1e-6) return -Math.min(rx, ry);
  const k1 = Math.hypot(dx / rx, dy / ry);
  return (k0 * (k0 - 1.0)) / k1;
}

function quadBezierPoint(p0, p1, p2, t) {
  const mt = 1 - t;
  return [
    mt * mt * p0[0] + 2 * mt * t * p1[0] + t * t * p2[0],
    mt * mt * p0[1] + 2 * mt * t * p1[1] + t * t * p2[1],
  ];
}

function quadBezierTangent(p0, p1, p2, t) {
  const mt = 1 - t;
  return [
    2 * mt * (p1[0] - p0[0]) + 2 * t * (p2[0] - p1[0]),
    2 * mt * (p1[1] - p0[1]) + 2 * t * (p2[1] - p1[1]),
  ];
}

function quadScalar(v0, vMid, v1, t) {
  // Quadratic Bezier through v(0)=v0, v(0.5)=vMid, v(1)=v1
  const vc = 2 * vMid - 0.5 * (v0 + v1);
  const mt = 1 - t;
  return mt * mt * v0 + 2 * mt * t * vc + t * t * v1;
}

function makePolyShape(verts) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < verts.length; i++) {
    const x = verts[i][0];
    const y = verts[i][1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { verts, minX, maxX, minY, maxY };
}

/**
 * Exact signed distance to a simple closed 2D polygon with AABB quick reject.
 */
function sdPolyShape(px, py, shape, pad) {
  if (
    px < shape.minX - pad ||
    px > shape.maxX + pad ||
    py < shape.minY - pad ||
    py > shape.maxY + pad
  ) {
    return Infinity;
  }
  const verts = shape.verts;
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

function buildBookWingShape(spec, sideSign, steps = 32) {
  const mapX = (lx) => 50 + sideSign * lx;
  const top0 = [mapX(spec.spineX), spec.spineYTop];
  const top1 = [mapX(spec.ctrlTopX), spec.ctrlTopY];
  const top2 = [mapX(spec.outX), spec.outYTop];
  const bot0 = [mapX(spec.spineX), spec.spineYBot];
  const bot1 = [mapX(spec.ctrlBotX), spec.ctrlBotY];
  const bot2 = [mapX(spec.outX), spec.outYBot];

  const verts = [];
  for (let i = 0; i <= steps; i++) {
    verts.push(quadBezierPoint(top0, top1, top2, i / steps));
  }
  for (let i = steps; i >= 0; i--) {
    verts.push(quadBezierPoint(bot0, bot1, bot2, i / steps));
  }
  return makePolyShape(verts);
}

function buildTrunkShape(steps = 28) {
  // Bottom V-wedge nestled into spine valley (50, 71.5), then smooth taper y = 62.8 -> 21.0
  const yStart = 62.8;
  const yEnd = 21.0;
  const verts = [[50.0, 71.5]];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = yStart + (yEnd - yStart) * t;
    const hw = quadScalar(3.3, 2.6, 1.35, t);
    verts.push([50.0 + hw, y]);
  }
  for (let i = steps; i >= 0; i--) {
    const t = i / steps;
    const y = yStart + (yEnd - yStart) * t;
    const hw = quadScalar(3.3, 2.6, 1.35, t);
    verts.push([50.0 - hw, y]);
  }
  return makePolyShape(verts);
}

function buildBranchShape(p0, p1, p2, steps = 32) {
  const leftSide = [];
  const rightSide = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const pt = quadBezierPoint(p0, p1, p2, t);
    const tg = quadBezierTangent(p0, p1, p2, t);
    const len = Math.hypot(tg[0], tg[1]) || 1;
    const nx = -tg[1] / len;
    const ny = tg[0] / len;
    const hw = quadScalar(3.2, 2.4, 1.25, t);
    leftSide.push([pt[0] + nx * hw, pt[1] + ny * hw]);
    rightSide.push([pt[0] - nx * hw, pt[1] - ny * hw]);
  }
  const verts = [...leftSide];
  for (let i = rightSide.length - 1; i >= 0; i--) {
    verts.push(rightSide[i]);
  }
  return makePolyShape(verts);
}

function blendOver(dst, sr, sg, sb, sa) {
  if (sa <= 0) return;
  const inv = 1 - sa;
  dst[0] = sr * sa + dst[0] * inv;
  dst[1] = sg * sa + dst[1] * inv;
  dst[2] = sb * sa + dst[2] * inv;
  dst[3] = sa + dst[3] * inv;
}

// --- Scheme M2-C Exact Palette Constants ([0..1]) ---
// Pure flat warm paper plate: #F8F4EC
const PAPER_R = 0xf8 / 255;
const PAPER_G = 0xf4 / 255;
const PAPER_B = 0xec / 255;

// Ultra-thin paper rim: #E2D9C9 (alpha 0.75)
const RIM_R = 0xe2 / 255;
const RIM_G = 0xd9 / 255;
const RIM_B = 0xc9 / 255;
const RIM_ALPHA = 0.75;

// Deep roast-espresso book cover: #251F1B
const COVER_R = 0x25 / 255;
const COVER_G = 0x1f / 255;
const COVER_B = 0x1b / 255;

// Warm stone open book pages: #DDD2C0
const PAGE_R = 0xdd / 255;
const PAGE_G = 0xd2 / 255;
const PAGE_B = 0xc0 / 255;

// Warm terracotta 3-branch World Tree: #A7592E
const TREE_R = 0xa7 / 255;
const TREE_G = 0x59 / 255;
const TREE_B = 0x2e / 255;

// --- Scheme M2-C Exact Normalized [0, 100] Geometry ---
const COVER_SPEC = {
  spineX: -0.3,
  spineYTop: 73.6,
  spineYBot: 77.2,
  outX: 29.5,
  outYTop: 67.4,
  outYBot: 71.0,
  ctrlTopX: 13.8,
  ctrlTopY: 64.0,
  ctrlBotX: 13.8,
  ctrlBotY: 67.6,
};

const PAGE_SPEC = {
  spineX: 3.8,
  spineYTop: 62.6,
  spineYBot: 71.2,
  outX: 26.8,
  outYTop: 56.8,
  outYBot: 65.2,
  ctrlTopX: 13.0,
  ctrlTopY: 53.8,
  ctrlBotX: 13.5,
  ctrlBotY: 61.8,
};

function buildMergedCoverShape(spec, steps = 32) {
  // Use exact spec with spineX = -0.3 for zero-seam curve profile, intersecting cleanly at x = 50
  const findCenterT = (p0x, p1x, p2x) => {
    // Solve (1-t)^2*p0x + 2(1-t)t*p1x + t^2*p2x = 0 for t in [0, 1]
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 32; i++) {
      const mid = (lo + hi) * 0.5;
      const mt = 1 - mid;
      const val = mt * mt * p0x + 2 * mt * mid * p1x + mid * mid * p2x;
      if (val < 0) lo = mid;
      else hi = mid;
    }
    return (lo + hi) * 0.5;
  };
  const tTop0 = spec.spineX < 0 ? findCenterT(spec.spineX, spec.ctrlTopX, spec.outX) : 0;
  const tBot0 = spec.spineX < 0 ? findCenterT(spec.spineX, spec.ctrlBotX, spec.outX) : 0;

  const topP0 = [spec.spineX, spec.spineYTop];
  const topP1 = [spec.ctrlTopX, spec.ctrlTopY];
  const topP2 = [spec.outX, spec.outYTop];
  const botP0 = [spec.spineX, spec.spineYBot];
  const botP1 = [spec.ctrlBotX, spec.ctrlBotY];
  const botP2 = [spec.outX, spec.outYBot];

  const verts = [];
  // Left top: outer -> center
  for (let i = steps; i >= 0; i--) {
    const t = tTop0 + (1 - tTop0) * (i / steps);
    const p = quadBezierPoint(topP0, topP1, topP2, t);
    verts.push([50 - p[0], p[1]]);
  }
  // Right top: center -> outer (skip duplicate center point)
  for (let i = 1; i <= steps; i++) {
    const t = tTop0 + (1 - tTop0) * (i / steps);
    const p = quadBezierPoint(topP0, topP1, topP2, t);
    verts.push([50 + p[0], p[1]]);
  }
  // Right bottom: outer -> center
  for (let i = steps; i >= 0; i--) {
    const t = tBot0 + (1 - tBot0) * (i / steps);
    const p = quadBezierPoint(botP0, botP1, botP2, t);
    verts.push([50 + p[0], p[1]]);
  }
  // Left bottom: center -> outer (skip duplicate center point)
  for (let i = 1; i <= steps; i++) {
    const t = tBot0 + (1 - tBot0) * (i / steps);
    const p = quadBezierPoint(botP0, botP1, botP2, t);
    verts.push([50 - p[0], p[1]]);
  }
  return makePolyShape(verts);
}

const COVER_SHAPE = buildMergedCoverShape(COVER_SPEC);
const PAGE_LEFT = buildBookWingShape(PAGE_SPEC, -1);
const PAGE_RIGHT = buildBookWingShape(PAGE_SPEC, 1);

const TRUNK_SHAPE = buildTrunkShape();
const BRANCH_LEFT = buildBranchShape([50.0, 54.5], [34.0, 48.0], [25.0, 28.5]);
const BRANCH_RIGHT = buildBranchShape([50.0, 54.5], [66.0, 48.0], [75.0, 28.5]);

/**
 * Evaluates Scheme M2-C icon at normalized design coords (x, y) in [0, 100] × [0, 100] (y down).
 * mode: 'macos' (squircle halfSize = 44.5, p = 4.6) | 'full' (rounded square full-bleed for Android/Windows)
 */
function sampleIcon(x, y, designPixelSize, mode) {
  const aa = designPixelSize * 0.55;
  const pad = aa * 2.5;
  const px = [0, 0, 0, 0];

  const dPlate =
    mode === 'macos'
      ? sdSquircle(x - 50.0, y - 50.0, 44.5, 4.6)
      : sdRoundedBox(x - 50.0, y - 50.0, 47.0, 47.0, 10.5);

  const plateCov = 1 - smoothstep(-aa, aa, dPlate);
  if (plateCov <= 0.001) return px;

  // 1. Pure flat warm paper base (#F8F4EC), zero shadow, zero gradient
  blendOver(px, PAPER_R, PAPER_G, PAPER_B, plateCov);

  // 2. Deep roast-espresso book cover (#251F1B)
  const dCover = sdPolyShape(x, y, COVER_SHAPE, pad);
  if (dCover < aa) {
    const cov = (1 - smoothstep(-aa, aa, dCover)) * plateCov;
    if (cov > 0.001) {
      blendOver(px, COVER_R, COVER_G, COVER_B, cov);
    }
  }

  // 3. Warm stone open book pages (#DDD2C0)
  const dPage = Math.min(
    sdPolyShape(x, y, PAGE_LEFT, pad),
    sdPolyShape(x, y, PAGE_RIGHT, pad),
  );
  if (dPage < aa) {
    const cov = (1 - smoothstep(-aa, aa, dPage)) * plateCov;
    if (cov > 0.001) {
      blendOver(px, PAGE_R, PAGE_G, PAGE_B, cov);
    }
  }

  // 4. Warm terracotta 3-branch tapered World Tree (#A7592E) with optical rounded tips
  const dTrunk = Math.min(
    sdPolyShape(x, y, TRUNK_SHAPE, pad),
    sdEllipseApprox(x, y, 50.0, 21.0, 1.35, 1.35 * 1.1),
  );
  const dLeftBranch = Math.min(
    sdPolyShape(x, y, BRANCH_LEFT, pad),
    sdCircle(x, y, 25.0, 28.5, 1.25),
  );
  const dRightBranch = Math.min(
    sdPolyShape(x, y, BRANCH_RIGHT, pad),
    sdCircle(x, y, 75.0, 28.5, 1.25),
  );
  const dTree = Math.min(dTrunk, dLeftBranch, dRightBranch);
  if (dTree < aa) {
    const cov = (1 - smoothstep(-aa, aa, dTree)) * plateCov;
    if (cov > 0.001) {
      blendOver(px, TREE_R, TREE_G, TREE_B, cov);
    }
  }

  // 5. Ultra-thin 1 px warm paper rim (#E2D9C9, alpha 0.75) inside plate boundary
  const rimWidth = Math.max(designPixelSize * 1.0, 0.55);
  if (dPlate > -rimWidth - aa && dPlate < aa) {
    const innerEdge = smoothstep(-rimWidth - aa, -rimWidth + aa, dPlate);
    const rimCov = innerEdge * plateCov * RIM_ALPHA;
    if (rimCov > 0.001) {
      blendOver(px, RIM_R, RIM_G, RIM_B, rimCov);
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

console.log('[icon] All Scheme M2-C Yggdrasill icons generated successfully.');
