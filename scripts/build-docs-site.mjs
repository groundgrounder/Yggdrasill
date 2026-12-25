#!/usr/bin/env node
/**
 * Zero-dependency offline documentation visualization site generator for Yggdrasill.
 *
 * Usage:
 *   node scripts/build-docs-site.mjs [--out <dir>] [--check] [--root <repoRoot>]
 */

import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {collectSiteData} from './docs-site/graph-data.mjs';
import {renderIndexHtml} from './docs-site/template.mjs';
import {renderSiteCss, renderSiteAppJs} from './docs-site/client-assets.mjs';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT = 'build/docs-site';

function parseArgs(argv) {
  let out = DEFAULT_OUT;
  let root = DEFAULT_ROOT;
  let check = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--check') {
      check = true;
    } else if (arg === '--out') {
      const next = argv[++i];
      if (!next) throw new Error('参数 --out 缺少目录值');
      out = next;
    } else if (arg === '--root') {
      const next = argv[++i];
      if (!next) throw new Error('参数 --root 缺少目录值');
      root = path.resolve(next);
    } else {
      throw new Error(`未知参数：${arg}`);
    }
  }
  return {out, root, check};
}

function serializeSiteData(data) {
  // Escape </script> sequences safely inside JSON payload
  const json = JSON.stringify(data).replace(/<\//g, '<\\/');
  return `window.YGG_DOCS_SITE_DATA = ${json};\n`;
}

export function validateBuiltBundle(indexHtml, siteCss, siteAppJs, siteData) {
  const errors = [];
  const checkFiles = [
    {name: 'index.html', text: indexHtml},
    {name: 'assets/site.css', text: siteCss},
    {name: 'assets/site-app.js', text: siteAppJs},
  ];
  for (const f of checkFiles) {
    if (/https?:\/\/[^\s"'<>)]*(?:cdn|fonts\.googleapis|unpkg|jsdelivr|cdnjs)/i.test(f.text)) {
      errors.push(`${f.name} 含有外部 CDN 引用`);
    }
    if (/<(?:script|link)\b[^>]+(?:src|href)\s*=\s*["']https?:\/\//i.test(f.text)) {
      errors.push(`${f.name} 含有外部脚本或样式资源引用`);
    }
    if (/<(?:script|link)\b[^>]+(?:src|href)\s*=\s*["']\//i.test(f.text)) {
      errors.push(`${f.name} 含有绝对根路径静态资源引用，无法兼容子路径与 file://`);
    }
    if (/\bfetch\s*\(\s*["'][^"']*\.json/i.test(f.text)) {
      errors.push(`${f.name} 含有 file:// 不兼容的裸 fetch('*.json') 调用`);
    }
  }

  // Verify all data doc links & anchors resolve within the compiled dataset
  const docMap = new Map(siteData.docs.map(d => [d.id, new Set(d.anchors)]));
  for (const edge of siteData.edges) {
    if (!docMap.has(edge.from) || !docMap.has(edge.to)) {
      errors.push(`引用边指向缺失文档：${edge.from} -> ${edge.to}`);
    }
  }
  return errors;
}

export async function buildDocsSite({root = DEFAULT_ROOT, outDir, check = false} = {}) {
  const startMs = performance.now();
  const absRoot = path.resolve(root);
  const {data, assetFiles, fileEntries, validationErrors} = await collectSiteData(absRoot);

  const indexHtml = renderIndexHtml(data.meta);
  const siteCss = renderSiteCss();
  const siteAppJs = renderSiteAppJs();
  const siteDataJs = serializeSiteData(data);

  const bundleErrors = validateBuiltBundle(indexHtml, siteCss, siteAppJs, data);
  const allErrors = [...validationErrors, ...bundleErrors];
  if (allErrors.length > 0) {
    const err = new Error(`文档站构建自检失败：\n${allErrors.join('\n')}`);
    err.validationErrors = allErrors;
    throw err;
  }

  let targetDir = null;
  let ownsTemp = false;
  if (check) {
    targetDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-docs-site-check-'));
    ownsTemp = true;
  } else {
    targetDir = path.resolve(absRoot, outDir ?? DEFAULT_OUT);
  }

  try {
    if (!check) {
      await fs.rm(targetDir, {recursive: true, force: true});
    }
    await fs.mkdir(path.join(targetDir, 'assets'), {recursive: true});
    await fs.writeFile(path.join(targetDir, 'index.html'), indexHtml, 'utf8');
    await fs.writeFile(path.join(targetDir, 'assets', 'site.css'), siteCss, 'utf8');
    await fs.writeFile(path.join(targetDir, 'assets', 'site-app.js'), siteAppJs, 'utf8');
    await fs.writeFile(path.join(targetDir, 'assets', 'site-data.js'), siteDataJs, 'utf8');

    if (assetFiles.length > 0) {
      await fs.mkdir(path.join(targetDir, 'media'), {recursive: true});
      await Promise.all(assetFiles.map(item =>
        fs.copyFile(path.join(absRoot, item.repoPath), path.join(targetDir, item.builtPath)),
      ));
    }
    if (fileEntries.length > 0) {
      await fs.mkdir(path.join(targetDir, 'files'), {recursive: true});
      await Promise.all(fileEntries.map(item =>
        fs.copyFile(path.join(absRoot, item.repoPath), path.join(targetDir, item.builtPath)),
      ));
    }
  } finally {
    if (ownsTemp && targetDir) {
      await fs.rm(targetDir, {recursive: true, force: true});
    }
  }

  const elapsedMs = Math.round(performance.now() - startMs);
  return {
    outDir: check ? null : targetDir,
    check,
    elapsedMs,
    meta: data.meta,
    assetFiles: assetFiles.map(a => a.builtPath),
    fileEntries: fileEntries.map(f => f.builtPath),
  };
}

async function main(argv) {
  const args = parseArgs(argv);
  const res = await buildDocsSite({root: args.root, outDir: args.out, check: args.check});
  const modeLabel = res.check ? 'build-docs-site --check' : `build-docs-site -> ${path.relative(args.root, res.outDir) || res.outDir}`;
  process.stdout.write(
    `${modeLabel}: ${res.meta.docCount} 篇文档，${res.meta.edgeCount} 条引用边，${res.meta.assetFileCount} 个静态资产文件（覆盖 ${res.meta.assetRefCount} 处引用），${res.meta.commandCount} 项命令，${res.meta.skillsCount} 项技能，耗时 ${res.elapsedMs} ms\n`,
  );
  return 0;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
