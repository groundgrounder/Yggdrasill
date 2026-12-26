import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import zlib from 'node:zlib';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..');
const CLIENT_DIR = path.join(REPO_ROOT, 'client');
const GENERATOR = path.join(CLIENT_DIR, 'scripts', 'generate-app-icons.mjs');
const ICON_BUNDLE = path.join(CLIENT_DIR, 'macos', 'Runner', 'AppIcon.icon');
const MAC_ICONSET = path.join(CLIENT_DIR, 'macos', 'Runner', 'Assets.xcassets', 'AppIcon.appiconset');
const LINUX_ICONS = path.join(CLIENT_DIR, 'linux', 'packaging', 'icons');
const WIN_ICO = path.join(CLIENT_DIR, 'windows', 'runner', 'resources', 'app_icon.ico');
const ANDROID_RES = path.join(CLIENT_DIR, 'android', 'app', 'src', 'main', 'res');
const PBXPROJ = path.join(CLIENT_DIR, 'macos', 'Runner.xcodeproj', 'project.pbxproj');

const EXPECTED_ICON_HASHES = {
  'icon.json': '0711d1bc5633b184cbd95da2b539d08cc0cd0f92819db94f6096b6aaabd101a4',
  'Assets/1-trunk.svg': '4b12fe5bdf0bfa91bea729c3b97b40a8f0048466464bb01f58bade5be0760ce0',
  'Assets/2-canopy.svg': '04abc8c0ae34e28407874609c9e613c0e53164db59dc8ffd04c27d74fc7b099b',
  'Assets/3-drift.svg': '3272fc274967a6d78a801e4a2f1ece7716614d7359ccacbe69533427d7eb4e1e',
};

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePngRgba(buf) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(buf.subarray(0, 8).equals(sig), 'invalid PNG signature');
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];
  while (offset < buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buf.subarray(offset + 8, offset + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + len;
  }
  assert.equal(bitDepth, 8, 'expected 8-bit PNG');
  assert.equal(colorType, 6, 'expected RGBA PNG');

  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const bpp = 4;
  const stride = width * bpp;
  const pixels = Buffer.alloc(height * stride);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    const rowOff = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[pos++];
      const left = x >= bpp ? pixels[rowOff + x - bpp] : 0;
      const up = y > 0 ? pixels[rowOff - stride + x] : 0;
      const upLeft = y > 0 && x >= bpp ? pixels[rowOff - stride + x - bpp] : 0;
      let out = val;
      if (filter === 1) out = (val + left) & 0xff;
      else if (filter === 2) out = (val + up) & 0xff;
      else if (filter === 3) out = (val + Math.floor((left + up) / 2)) & 0xff;
      else if (filter === 4) out = (val + paethPredictor(left, up, upLeft)) & 0xff;
      else assert.equal(filter, 0, `unsupported PNG filter ${filter}`);
      pixels[rowOff + x] = out;
    }
  }
  return {width, height, pixels};
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunkForTest(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

const PNG_SIGNATURE_FOR_TEST = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function reencodePng(width, height, pixels, {level = 9, filter = 0, splitIdat = false} = {}) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const bpp = 4;
  const stride = width * bpp;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * stride;
    const rawOff = y * (stride + 1);
    raw[rawOff] = filter;
    for (let x = 0; x < stride; x++) {
      const value = pixels[rowOff + x];
      if (filter === 0) {
        raw[rawOff + 1 + x] = value;
      } else if (filter === 1) {
        const left = x >= bpp ? pixels[rowOff + x - bpp] : 0;
        raw[rawOff + 1 + x] = (value - left) & 0xff;
      } else if (filter === 2) {
        const up = y > 0 ? pixels[rowOff - stride + x] : 0;
        raw[rawOff + 1 + x] = (value - up) & 0xff;
      } else if (filter === 3) {
        const left = x >= bpp ? pixels[rowOff + x - bpp] : 0;
        const up = y > 0 ? pixels[rowOff - stride + x] : 0;
        raw[rawOff + 1 + x] = (value - ((left + up) >> 1)) & 0xff;
      } else if (filter === 4) {
        const left = x >= bpp ? pixels[rowOff + x - bpp] : 0;
        const up = y > 0 ? pixels[rowOff - stride + x] : 0;
        const upLeft = y > 0 && x >= bpp ? pixels[rowOff - stride + x - bpp] : 0;
        raw[rawOff + 1 + x] = (value - paethPredictor(left, up, upLeft)) & 0xff;
      } else {
        throw new Error(`unsupported filter ${filter}`);
      }
    }
  }
  const compressed = zlib.deflateSync(raw, {level});
  const idats =
    splitIdat && compressed.length >= 2
      ? [compressed.subarray(0, Math.floor(compressed.length / 2)), compressed.subarray(Math.floor(compressed.length / 2))]
      : [compressed];
  return Buffer.concat([
    PNG_SIGNATURE_FOR_TEST,
    pngChunkForTest('IHDR', ihdr),
    ...idats.map((part) => pngChunkForTest('IDAT', part)),
    pngChunkForTest('IEND', Buffer.alloc(0)),
  ]);
}

function readIcoEntries(buf) {
  const count = buf.readUInt16LE(4);
  const entries = [];
  for (let i = 0; i < count; i++) {
    const entryOff = 6 + i * 16;
    const bytesInRes = buf.readUInt32LE(entryOff + 8);
    const imageOffset = buf.readUInt32LE(entryOff + 12);
    entries.push({
      widthByte: buf[entryOff],
      heightByte: buf[entryOff + 1],
      png: buf.subarray(imageOffset, imageOffset + bytesInRes),
    });
  }
  return entries;
}

function encodeIcoForTest(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  const dirs = [];
  let offset = 6 + entries.length * 16;
  for (const entry of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = entry.widthByte;
    dir[1] = entry.heightByte;
    dir[2] = 0;
    dir[3] = 0;
    dir.writeUInt16LE(1, 4);
    dir.writeUInt16LE(32, 6);
    dir.writeUInt32LE(entry.png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirs.push(dir);
    offset += entry.png.length;
  }
  return Buffer.concat([header, ...dirs, ...entries.map((entry) => entry.png)]);
}

function rebuildIco(buf, transformPng) {
  return encodeIcoForTest(
    readIcoEntries(buf).map((entry, index) => ({
      widthByte: entry.widthByte,
      heightByte: entry.heightByte,
      png: transformPng(entry.png, index),
    })),
  );
}

function createTempIconTree(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ygg-icon-tree-'));
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  const clientRoot = path.join(root, 'client');
  const scriptsDir = path.join(clientRoot, 'scripts');
  fs.mkdirSync(scriptsDir, {recursive: true});
  const generator = path.join(scriptsDir, 'generate-app-icons.mjs');
  fs.copyFileSync(GENERATOR, generator);
  for (const rel of [
    path.join('macos', 'Runner', 'AppIcon.icon'),
    path.join('macos', 'Runner', 'Assets.xcassets', 'AppIcon.appiconset'),
    path.join('linux', 'packaging', 'icons'),
    path.join('windows', 'runner', 'resources', 'app_icon.ico'),
    path.join('android', 'app', 'src', 'main', 'res'),
  ]) {
    const src = path.join(CLIENT_DIR, rel);
    const dst = path.join(clientRoot, rel);
    fs.mkdirSync(path.dirname(dst), {recursive: true});
    if (fs.statSync(src).isDirectory()) {
      fs.cpSync(src, dst, {recursive: true});
    } else {
      fs.copyFileSync(src, dst);
    }
  }
  return {root, clientRoot, generator};
}

function runGeneratorCheck(generator) {
  return spawnSync(process.execPath, [generator, '--check'], {encoding: 'utf8'});
}

function opaqueStats(png) {
  const {width, height, pixels} = png;
  const alphaAt = (x, y) => pixels[(y * width + x) * 4 + 3];
  const corners = [
    alphaAt(0, 0),
    alphaAt(width - 1, 0),
    alphaAt(0, height - 1),
    alphaAt(width - 1, height - 1),
  ];
  let opaqueCount = 0;
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] >= 250) opaqueCount += 1;
  }
  return {
    corners,
    opaqueRatio: opaqueCount / (width * height),
  };
}

function parseActoolMajor(stdout) {
  const match = stdout.match(/<key>short-bundle-version<\/key>\s*<string>(\d+)/);
  return match ? Number(match[1]) : 0;
}

test('generate-app-icons.mjs --check exits 0 and contains no host-specific paths', () => {
  const res = spawnSync(process.execPath, [GENERATOR, '--check'], {encoding: 'utf8'});
  assert.equal(res.status, 0, `--check failed:\n${res.stdout}\n${res.stderr}`);
  assert.match(res.stdout, /24 files match deterministically/);

  const forbidden = [
    ['/', 'Users', '/'].join(''),
    ['/', 'home', '/'].join(''),
    ['C:', '\\', 'Users'].join(''),
    ['sync', 'L'].join(''),
    ['sync', 'D'].join(''),
  ];
  for (const file of [GENERATOR, fileURLToPath(import.meta.url)]) {
    const content = fs.readFileSync(file, 'utf8');
    for (const token of forbidden) {
      assert.equal(content.includes(token), false, `unexpected host-specific token in ${file}: ${token}`);
    }
  }
});

test('macOS AppIcon.icon matches signed master SHA-256 and Liquid Glass constraints', () => {
  for (const [rel, expectedHash] of Object.entries(EXPECTED_ICON_HASHES)) {
    const buf = fs.readFileSync(path.join(ICON_BUNDLE, rel));
    assert.equal(sha256(buf), expectedHash, `SHA-256 mismatch for AppIcon.icon/${rel}`);
  }

  const iconJson = JSON.parse(fs.readFileSync(path.join(ICON_BUNDLE, 'icon.json'), 'utf8'));
  assert.equal('fill' in iconJson, false, 'top-level icon.json must omit fill when fill-specializations is set');
  assert.ok(Array.isArray(iconJson['fill-specializations']) && iconJson['fill-specializations'].length >= 2);
  assert.deepEqual(
    iconJson.groups.map((g) => g.name),
    ['Drift', 'Canopy', 'Trunk'],
  );

  for (const svgName of ['1-trunk.svg', '2-canopy.svg', '3-drift.svg']) {
    const svg = fs.readFileSync(path.join(ICON_BUNDLE, 'Assets', svgName), 'utf8');
    assert.equal(/\bstroke\s*=/.test(svg), false, `${svgName} must not contain stroke attributes`);
    assert.equal(/\bfilter\s*=/.test(svg), false, `${svgName} must not contain filter attributes`);
    const inner = svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
    const stripped = inner.replace(/<rect\b[^>]*\/>/g, '');
    assert.equal(stripped, '', `${svgName} must contain only closed <rect/> elements`);
  }
});

test('macOS 7 sizes and Linux 3 full-bleed sizes have valid RGBA dimensions, transparent corners, and distinct coverage', () => {
  for (const size of [16, 32, 64, 128, 256, 512, 1024]) {
    const macPath = path.join(MAC_ICONSET, `app_icon_${size}.png`);
    const mac = decodePngRgba(fs.readFileSync(macPath));
    assert.equal(mac.width, size);
    assert.equal(mac.height, size);
    const macStats = opaqueStats(mac);
    assert.deepEqual(macStats.corners, [0, 0, 0, 0], `macOS ${size}px corners must be transparent`);
  }

  for (const size of [128, 256, 512]) {
    const mac = decodePngRgba(fs.readFileSync(path.join(MAC_ICONSET, `app_icon_${size}.png`)));
    const linux = decodePngRgba(fs.readFileSync(path.join(LINUX_ICONS, `app_icon_${size}.png`)));
    assert.equal(linux.width, size);
    assert.equal(linux.height, size);
    const macStats = opaqueStats(mac);
    const linuxStats = opaqueStats(linux);
    assert.deepEqual(linuxStats.corners, [0, 0, 0, 0], `Linux ${size}px corners must be transparent`);
    assert.ok(
      linuxStats.opaqueRatio - macStats.opaqueRatio > 0.20,
      `Linux ${size}px opaque ratio (${linuxStats.opaqueRatio.toFixed(3)}) must significantly exceed macOS squircle (${macStats.opaqueRatio.toFixed(3)})`,
    );
  }
});

test('Windows app_icon.ico contains 6 PNG-in-ICO entries (16..256)', () => {
  const buf = fs.readFileSync(WIN_ICO);
  assert.equal(buf.readUInt16LE(0), 0, 'ICO reserved word must be 0');
  assert.equal(buf.readUInt16LE(2), 1, 'ICO type must be 1');
  const count = buf.readUInt16LE(4);
  assert.equal(count, 6, 'expected 6 ICO entries');

  const expectedSizes = [16, 32, 48, 64, 128, 256];
  const actualSizes = [];
  for (let i = 0; i < count; i++) {
    const entryOff = 6 + i * 16;
    const w = buf[entryOff] === 0 ? 256 : buf[entryOff];
    const h = buf[entryOff + 1] === 0 ? 256 : buf[entryOff + 1];
    assert.equal(w, h, `ICO entry ${i} must be square`);
    assert.equal(buf.readUInt16LE(entryOff + 4), 1, `ICO entry ${i} planes must be 1`);
    assert.equal(buf.readUInt16LE(entryOff + 6), 32, `ICO entry ${i} must be 32-bit`);
    const bytesInRes = buf.readUInt32LE(entryOff + 8);
    const imageOffset = buf.readUInt32LE(entryOff + 12);
    const pngBuf = buf.subarray(imageOffset, imageOffset + bytesInRes);
    const decoded = decodePngRgba(pngBuf);
    assert.equal(decoded.width, w);
    assert.equal(decoded.height, h);
    assert.deepEqual(opaqueStats(decoded).corners, [0, 0, 0, 0]);
    actualSizes.push(w);
  }
  assert.deepEqual(actualSizes, expectedSizes);
});

test('Android legacy mipmaps and API 26+ adaptive/monochrome XMLs satisfy 66dp safe circle geometry', () => {
  for (const [dir, size] of [
    ['mipmap-mdpi', 48],
    ['mipmap-hdpi', 72],
    ['mipmap-xhdpi', 96],
    ['mipmap-xxhdpi', 144],
    ['mipmap-xxxhdpi', 192],
  ]) {
    const png = decodePngRgba(fs.readFileSync(path.join(ANDROID_RES, dir, 'ic_launcher.png')));
    assert.equal(png.width, size);
    assert.equal(png.height, size);
    assert.deepEqual(opaqueStats(png).corners, [0, 0, 0, 0], `${dir} corners must be transparent`);
  }

  const adaptiveXml = fs.readFileSync(path.join(ANDROID_RES, 'mipmap-anydpi-v26', 'ic_launcher.xml'), 'utf8');
  assert.match(adaptiveXml, /<background\s+android:drawable="@drawable\/ic_launcher_background"\s*\/>/);
  assert.match(adaptiveXml, /<foreground\s+android:drawable="@drawable\/ic_launcher_foreground"\s*\/>/);
  assert.match(adaptiveXml, /<monochrome\s+android:drawable="@drawable\/ic_launcher_monochrome"\s*\/>/);

  const bgXml = fs.readFileSync(path.join(ANDROID_RES, 'drawable', 'ic_launcher_background.xml'), 'utf8');
  assert.match(bgXml, /android:width="108dp"/);
  assert.match(bgXml, /android:height="108dp"/);
  assert.match(bgXml, /android:fillColor="#FAFAF8"/);
  assert.match(bgXml, /Z"\s*\/>/);

  const maxSafeRadius = (66 / 108) * 512; // ~312.8889
  for (const [fileName, expectedColor] of [
    ['ic_launcher_foreground.xml', '#141413'],
    ['ic_launcher_monochrome.xml', '#FFFFFF'],
  ]) {
    const xml = fs.readFileSync(path.join(ANDROID_RES, 'drawable', fileName), 'utf8');
    assert.match(xml, /android:width="108dp"/);
    assert.match(xml, /android:height="108dp"/);
    assert.match(xml, /android:viewportWidth="1024"/);
    assert.match(xml, /android:viewportHeight="1024"/);
    assert.ok(xml.includes(`android:fillColor="${expectedColor}"`), `${fileName} must use ${expectedColor}`);
    for (const alpha of ['0.80', '0.56', '0.42', '0.30']) {
      assert.ok(xml.includes(`android:fillAlpha="${alpha}"`), `${fileName} missing alpha tier ${alpha}`);
    }

    const pts = [...xml.matchAll(/[ML](-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g)].map((m) => [
      Number(m[1]),
      Number(m[2]),
    ]);
    assert.equal(pts.length, 300, `${fileName} expected 300 corner vertices (75 cells × 4)`);
    let maxRadius = 0;
    for (const [x, y] of pts) {
      const r = Math.hypot(x - 512, y - 512);
      if (r > maxRadius) maxRadius = r;
    }
    assert.ok(
      maxRadius <= 311.5 && maxRadius < maxSafeRadius,
      `${fileName} max radius ${maxRadius.toFixed(4)} exceeds safe circle limit (${maxSafeRadius.toFixed(4)})`,
    );
  }
});

test('Xcode project build phase compiles AppIcon.icon on actool >= 26 and falls back gracefully on older actool', (t) => {
  if (process.platform !== 'darwin') {
    t.skip('macOS-only Xcode/actool verification');
    return;
  }

  const lint = spawnSync('plutil', ['-lint', PBXPROJ], {encoding: 'utf8'});
  assert.equal(lint.status, 0, `plutil -lint failed:\n${lint.stdout}\n${lint.stderr}`);

  const jsonRes = spawnSync('plutil', ['-convert', 'json', '-o', '-', PBXPROJ], {encoding: 'utf8'});
  assert.equal(jsonRes.status, 0, jsonRes.stderr);
  const pbx = JSON.parse(jsonRes.stdout);
  const phase = Object.values(pbx.objects).find(
    (obj) => obj.isa === 'PBXShellScriptBuildPhase' && obj.name === '[Icon] Compile macOS 27 Liquid Glass AppIcon',
  );
  assert.ok(phase, 'missing [Icon] Compile macOS 27 Liquid Glass AppIcon build phase');
  assert.equal(phase.alwaysOutOfDate, '1');
  assert.equal(
    (phase.outputPaths ?? []).some((p) => p.includes('Assets.car')),
    false,
    'outputPaths must not declare Assets.car to avoid duplicate producer conflicts',
  );

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ygg-actool-test-'));
  t.after(() => fs.rmSync(tmpDir, {recursive: true, force: true}));

  // 1. Simulated older Xcode (actool 16.4) must exit 0 with fallback notice
  const fakeBin = path.join(tmpDir, 'fake-bin');
  const fakeOut = path.join(tmpDir, 'fake-out');
  const fakeDerived = path.join(tmpDir, 'fake-derived');
  fs.mkdirSync(fakeBin, {recursive: true});
  const fakeXcrun = path.join(fakeBin, 'xcrun');
  fs.writeFileSync(
    fakeXcrun,
    `#!/bin/sh
if [ "$1" = "actool" ] && [ "$2" = "--version" ]; then
  cat <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict><key>com.apple.actool.version</key><dict><key>short-bundle-version</key><string>16.4</string></dict></dict></plist>
PLIST
  exit 0
fi
exit 99
`,
    'utf8',
  );
  fs.chmodSync(fakeXcrun, 0o755);

  const fallbackRes = spawnSync('/bin/sh', ['-c', phase.shellScript], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${fakeBin}:${process.env.PATH ?? ''}`,
      PROJECT_DIR: path.join(CLIENT_DIR, 'macos'),
      BUILT_PRODUCTS_DIR: fakeOut,
      UNLOCALIZED_RESOURCES_FOLDER_PATH: 'Yggdrasill.app/Contents/Resources',
      DERIVED_FILE_DIR: fakeDerived,
      MACOSX_DEPLOYMENT_TARGET: '12.0',
    },
  });
  assert.equal(fallbackRes.status, 0, `fallback run failed:\n${fallbackRes.stdout}\n${fallbackRes.stderr}`);
  assert.match(fallbackRes.stdout, /keeping Assets\.xcassets fallback/);

  // 2. Real xcrun actool >= 26 end-to-end compilation
  const verRes = spawnSync('xcrun', ['actool', '--version'], {encoding: 'utf8'});
  const major = verRes.status === 0 ? parseActoolMajor(verRes.stdout) : 0;
  if (major < 26) {
    t.skip(`host actool major version ${major} < 26`);
    return;
  }

  const realOut = path.join(tmpDir, 'real-out');
  const realDerived = path.join(tmpDir, 'real-derived');
  const compileRes = spawnSync('/bin/sh', ['-c', phase.shellScript], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PROJECT_DIR: path.join(CLIENT_DIR, 'macos'),
      BUILT_PRODUCTS_DIR: realOut,
      UNLOCALIZED_RESOURCES_FOLDER_PATH: 'Yggdrasill.app/Contents/Resources',
      DERIVED_FILE_DIR: realDerived,
      MACOSX_DEPLOYMENT_TARGET: '12.0',
    },
  });
  assert.equal(compileRes.status, 0, `actool compile failed:\n${compileRes.stdout}\n${compileRes.stderr}`);
  assert.equal(compileRes.stderr, '', `unexpected actool stderr:\n${compileRes.stderr}`);

  const resourcesDir = path.join(realOut, 'Yggdrasill.app', 'Contents', 'Resources');
  const icnsPath = path.join(resourcesDir, 'AppIcon.icns');
  const carPath = path.join(resourcesDir, 'Assets.car');
  assert.ok(fs.existsSync(icnsPath) && fs.statSync(icnsPath).size > 0, 'missing AppIcon.icns');
  assert.ok(fs.existsSync(carPath) && fs.statSync(carPath).size > 0, 'missing Assets.car');

  const assetInfo = spawnSync('xcrun', ['assetutil', '--info', carPath], {encoding: 'utf8'});
  assert.equal(assetInfo.status, 0, assetInfo.stderr);
  assert.match(assetInfo.stdout, /"IconGroup"/);
  assert.match(assetInfo.stdout, /"IconImageStack"/);
});

test('generate-app-icons.mjs --check accepts cross-zlib recompression, split IDAT chunks, and non-zero row filters', (t) => {
  const tree = createTempIconTree(t);

  const pngAbs = path.join(tree.clientRoot, 'linux', 'packaging', 'icons', 'app_icon_128.png');
  const pngOriginal = fs.readFileSync(pngAbs);
  const decodedPng = decodePngRgba(pngOriginal);
  const reencodedPng = reencodePng(decodedPng.width, decodedPng.height, decodedPng.pixels, {
    level: 1,
    filter: 1,
    splitIdat: true,
  });
  assert.equal(
    reencodedPng.equals(pngOriginal),
    false,
    're-encoded PNG bytes must differ from the deterministic baseline',
  );
  fs.writeFileSync(pngAbs, reencodedPng);

  const icoAbs = path.join(tree.clientRoot, 'windows', 'runner', 'resources', 'app_icon.ico');
  const icoOriginal = fs.readFileSync(icoAbs);
  const rebuiltIco = rebuildIco(icoOriginal, (pngBuf) => {
    const decoded = decodePngRgba(pngBuf);
    return reencodePng(decoded.width, decoded.height, decoded.pixels, {level: 6, splitIdat: true});
  });
  assert.equal(rebuiltIco.equals(icoOriginal), false, 'rebuilt ICO bytes must differ from the deterministic baseline');
  fs.writeFileSync(icoAbs, rebuiltIco);

  const res = runGeneratorCheck(tree.generator);
  assert.equal(res.status, 0, `--check should accept semantically equivalent payloads:\n${res.stdout}\n${res.stderr}`);
  assert.match(res.stdout, /24 files match deterministically/);
});

test('generate-app-icons.mjs --check rejects a single-pixel ±1 RGBA drift in PNG and ICO payloads', (t) => {
  const tree = createTempIconTree(t);

  const pngAbs = path.join(
    tree.clientRoot,
    'macos',
    'Runner',
    'Assets.xcassets',
    'AppIcon.appiconset',
    'app_icon_16.png',
  );
  const pngOriginal = fs.readFileSync(pngAbs);
  const decoded = decodePngRgba(pngOriginal);
  let target = 0;
  for (let i = 0; i < decoded.pixels.length; i += 4) {
    if (decoded.pixels[i + 3] > 0) {
      target = i;
      break;
    }
  }
  decoded.pixels[target] = decoded.pixels[target] > 0 ? decoded.pixels[target] - 1 : decoded.pixels[target] + 1;
  fs.writeFileSync(pngAbs, reencodePng(decoded.width, decoded.height, decoded.pixels, {level: 9}));

  let res = runGeneratorCheck(tree.generator);
  assert.equal(res.status, 1, `expected drift failure:\n${res.stdout}\n${res.stderr}`);
  assert.match(res.stderr, /DRIFT\s+client\/macos\/Runner\/Assets\.xcassets\/AppIcon\.appiconset\/app_icon_16\.png/);

  fs.writeFileSync(pngAbs, pngOriginal);

  const icoAbs = path.join(tree.clientRoot, 'windows', 'runner', 'resources', 'app_icon.ico');
  const icoOriginal = fs.readFileSync(icoAbs);
  const icoDrifted = rebuildIco(icoOriginal, (pngBuf, index) => {
    if (index !== 0) return pngBuf;
    const entry = decodePngRgba(pngBuf);
    let entryTarget = 0;
    for (let i = 0; i < entry.pixels.length; i += 4) {
      if (entry.pixels[i + 3] > 0) {
        entryTarget = i;
        break;
      }
    }
    entry.pixels[entryTarget] =
      entry.pixels[entryTarget] > 0 ? entry.pixels[entryTarget] - 1 : entry.pixels[entryTarget] + 1;
    return reencodePng(entry.width, entry.height, entry.pixels, {level: 9});
  });
  assert.equal(icoDrifted.equals(icoOriginal), false);
  fs.writeFileSync(icoAbs, icoDrifted);

  res = runGeneratorCheck(tree.generator);
  assert.equal(res.status, 1, `expected ICO drift failure:\n${res.stdout}\n${res.stderr}`);
  assert.match(res.stderr, /DRIFT\s+client\/windows\/runner\/resources\/app_icon\.ico/);
});

test('generate-app-icons.mjs --check rejects a PNG with a corrupted chunk CRC32', (t) => {
  const tree = createTempIconTree(t);
  const pngAbs = path.join(tree.clientRoot, 'android', 'app', 'src', 'main', 'res', 'mipmap-mdpi', 'ic_launcher.png');
  const buf = Buffer.from(fs.readFileSync(pngAbs));
  let offset = 8;
  let corrupted = false;
  while (offset + 12 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    if (type === 'IDAT') {
      buf[offset + 8 + len + 3] ^= 0x01;
      corrupted = true;
      break;
    }
    offset += 12 + len;
  }
  assert.equal(corrupted, true, 'expected an IDAT chunk to corrupt');
  fs.writeFileSync(pngAbs, buf);

  const res = runGeneratorCheck(tree.generator);
  assert.equal(res.status, 1, `expected CRC failure:\n${res.stdout}\n${res.stderr}`);
  assert.match(res.stderr, /DRIFT\s+client\/android\/app\/src\/main\/res\/mipmap-mdpi\/ic_launcher\.png/);
});

test('generate-app-icons.mjs --check reports missing icon assets', (t) => {
  const tree = createTempIconTree(t);
  const target = path.join(tree.clientRoot, 'android', 'app', 'src', 'main', 'res', 'mipmap-anydpi-v26', 'ic_launcher.xml');
  fs.rmSync(target);

  const res = runGeneratorCheck(tree.generator);
  assert.equal(res.status, 1, `expected missing-file failure:\n${res.stdout}\n${res.stderr}`);
  assert.match(res.stderr, /MISSING\s+client\/android\/app\/src\/main\/res\/mipmap-anydpi-v26\/ic_launcher\.xml/);
});
