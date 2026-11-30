import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = path.resolve(HERE, '..');

async function walkFiles(dir) {
  const results = [];
  const entries = await fs.readdir(dir, {withFileTypes: true});
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...await walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

test('A2 抽象纯净度：src/components 与 App.tsx 严禁直接调用 fetch / Node / Tauri / DSH API', async () => {
  const uiFiles = [
    path.join(STUDIO_ROOT, 'src', 'App.tsx'),
    ...await walkFiles(path.join(STUDIO_ROOT, 'src', 'components')),
  ];

  const forbidden = [
    {re: /\bfetch\s*\(/, label: '直接 fetch()'},
    {re: /from\s+['"]node:/, label: 'Node 内置模块'},
    {re: /@tauri-apps\//, label: 'Tauri API'},
    {re: /__TAURI__/, label: 'Tauri 全局对象'},
    {re: /\bcordis\b|deepseek-harness/i, label: 'DSH 宿主耦合'},
  ];

  for (const file of uiFiles) {
    const text = await fs.readFile(file, 'utf8');
    const rel = path.relative(STUDIO_ROOT, file);
    for (const rule of forbidden) {
      assert.equal(rule.re.test(text), false, `${rel} 违反抽象纯净度约束（命中 ${rule.label}）`);
    }
  }
});

test('A6 零外链：index.html 与 src/ 中不含第三方 CDN 或外部字体外链', async () => {
  const targets = [
    path.join(STUDIO_ROOT, 'index.html'),
    ...await walkFiles(path.join(STUDIO_ROOT, 'src')),
  ];
  for (const file of targets) {
    const text = await fs.readFile(file, 'utf8');
    const rel = path.relative(STUDIO_ROOT, file);
    assert.equal(/https?:\/\//i.test(text), false, `${rel} 不得包含外部 http(s) 链接`);
  }
});
