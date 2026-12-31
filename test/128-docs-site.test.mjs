import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {test, assert, fs, path, project} from './helpers.mjs';
import {buildDocsSite, validateBuiltBundle} from '../scripts/build-docs-site.mjs';
import {collectSiteData} from '../scripts/docs-site/graph-data.mjs';
import {parseYaml} from '../core/yaml.mjs';

const execFileAsync = promisify(execFile);
const scriptPath = path.join(project, 'scripts', 'build-docs-site.mjs');
const glossaryPath = path.join(project, 'client', 'lib', 'l10n', 'copy-glossary.json');

async function makeTempDir(t, prefix = 'ygg-docs-site-test-') {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  return dir;
}

function loadSiteDataFromJs(jsText) {
  const prefix = 'window.YGG_DOCS_SITE_DATA = ';
  assert.ok(jsText.startsWith(prefix), 'site-data.js 应以 window.YGG_DOCS_SITE_DATA = 开头');
  const jsonText = jsText.slice(prefix.length).trim().replace(/;\s*$/, '');
  return JSON.parse(jsonText);
}

test('docs-site-1：构建速度 < 3s，--check 退出码为 0 且不污染工作树', async t => {
  const outDir = await makeTempDir(t);
  const res = await buildDocsSite({root: project, outDir});
  assert.ok(res.elapsedMs < 3000, `构建耗时应小于 3000 ms，实际 ${res.elapsedMs} ms`);
  assert.equal(res.meta.docCount, 55);
  assert.equal(res.meta.zhDocCount, 28);
  assert.equal(res.meta.enDocCount, 28);
  assert.ok(res.meta.edgeCount >= 120, `跨文档引用边应 >= 120，实际 ${res.meta.edgeCount}`);
  assert.equal(res.meta.commandCount, 17);
  assert.equal(res.meta.skillsCount, 16);

  const {stdout, stderr} = await execFileAsync(process.execPath, [scriptPath, '--check'], {cwd: project});
  assert.equal(stderr, '');
  assert.match(stdout, /55 篇文档/);
  assert.match(stdout, /17 项命令/);
  assert.match(stdout, /16 项技能/);
});

test('docs-site-2：产出包完整、兼容 file:// 与子路径托管，零外部 CDN 与裸 fetch JSON', async t => {
  const outDir = await makeTempDir(t);
  await buildDocsSite({root: project, outDir});

  const indexHtml = await fs.readFile(path.join(outDir, 'index.html'), 'utf8');
  const siteCss = await fs.readFile(path.join(outDir, 'assets', 'site.css'), 'utf8');
  const siteAppJs = await fs.readFile(path.join(outDir, 'assets', 'site-app.js'), 'utf8');
  const siteDataJs = await fs.readFile(path.join(outDir, 'assets', 'site-data.js'), 'utf8');
  const siteData = loadSiteDataFromJs(siteDataJs);

  assert.deepEqual(validateBuiltBundle(indexHtml, siteCss, siteAppJs, siteData), []);

  // 确认仅使用相对路径加载脚本与样式
  assert.match(indexHtml, /<link rel="stylesheet" href="assets\/site\.css">/);
  assert.match(indexHtml, /<script src="assets\/site-data\.js"><\/script>/);
  assert.match(indexHtml, /<script src="assets\/site-app\.js"><\/script>/);
  assert.doesNotMatch(indexHtml, /<(?:script|link)\b[^>]+(?:src|href)\s*=\s*["']https?:\/\//i);
  assert.doesNotMatch(siteCss, /url\s*\(\s*["']?https?:\/\//i);
  assert.doesNotMatch(siteCss, /@import\b/i);
  assert.doesNotMatch(siteAppJs, /\bfetch\s*\(/i);

  // 确认 docs/assets/ 全部 32 个唯一媒体文件均已复制且覆盖所有 HTML <img>/<source> 引用
  const sourceAssets = (await fs.readdir(path.join(project, 'docs', 'assets'))).filter(n => !n.startsWith('.')).sort();
  const builtMedia = (await fs.readdir(path.join(outDir, 'media'))).sort();
  assert.deepEqual(builtMedia, sourceAssets);
  assert.equal(builtMedia.length, 32);

  // 确认全部 55 篇文档中引用的 media/* 与 files/* 在构建目录实际存在
  for (const doc of siteData.docs) {
    for (const m of doc.html.matchAll(/(?:src|srcset|href)="((?:media|files)\/[^"]+)"/g)) {
      const target = path.join(outDir, m[1]);
      await fs.access(target);
    }
  }
});

test('docs-site-3：数据包收录 55 篇双语文档（zh 28 + en 28 共享 CHANGELOG.md）、17 命令与 16 技能，docPairs 与中英文锚点 100% 闭合', async () => {
  const {data, validationErrors} = await collectSiteData(project);
  assert.deepEqual(validationErrors, []);
  assert.equal(data.docs.length, 55);
  assert.equal(data.locales.zh.docs.length, 28);
  assert.equal(data.locales.en.docs.length, 28);
  assert.equal(data.docs.some(d => d.id === 'README.md' || d.id === 'README.zh-CN.md'), false, '站内不应收录根 README.md 或 README.zh-CN.md');
  assert.equal(data.groups.flatMap(g => g.docIds).includes('README.md'), false);
  assert.deepEqual(data.locales.zh.groups.map(g => g.docIds.length), [5, 2, 7, 10, 4]);
  assert.deepEqual(data.locales.en.groups.map(g => g.docIds.length), [5, 2, 7, 10, 4]);
  assert.ok(data.edges.length >= 120, `期望 >= 120 条引用边，实际 ${data.edges.length}`);
  assert.equal(data.locales.zh.commands.length, 17);
  assert.equal(data.locales.en.commands.length, 17);
  assert.equal(data.locales.zh.skills.length, 16);
  assert.equal(data.locales.en.skills.length, 16);
  assert.equal(data.locales.zh.sandboxModules.length, 8);
  assert.equal(data.locales.en.sandboxModules.length, 8);
  assert.equal(data.locales.zh.routingSteps.length, 5);
  assert.equal(data.locales.en.routingSteps.length, 5);
  assert.deepEqual(data.locales.zh.skillBoards.map(b => b.label), ['世界构筑', '扮演', '写作', 'SillyTavern 适配']);
  assert.deepEqual(data.locales.en.skillBoards.map(b => b.label), ['Worldbuilding', 'Roleplay', 'Writing', 'SillyTavern Adapter']);

  // 验证 docPairs 28 对双向 1:1 映射闭合（55 个键，CHANGELOG.md 自映射）
  const zhIds = new Set(data.locales.zh.docs.map(d => d.id));
  const enIds = new Set(data.locales.en.docs.map(d => d.id));
  assert.equal(Object.keys(data.docPairs).length, 55);
  assert.equal(data.docPairs['CHANGELOG.md'], 'CHANGELOG.md');
  for (const zhId of zhIds) {
    const enId = data.docPairs[zhId];
    assert.ok(enIds.has(enId), `docPairs[${zhId}] 应指向英文文档，实际 ${enId}`);
    assert.equal(data.docPairs[enId], zhId, `docPairs 应对称闭合：${zhId} <-> ${enId}`);
  }
  for (const enId of enIds) {
    const zhId = data.docPairs[enId];
    assert.ok(zhIds.has(zhId), `docPairs[${enId}] 应指向中文文档，实际 ${zhId}`);
    assert.equal(data.docPairs[zhId], enId, `docPairs 应对称闭合：${enId} <-> ${zhId}`);
  }

  // 校验 skills-lock.json 16 项技能精确一致
  const lock = JSON.parse(await fs.readFile(path.join(project, 'client', 'skills-lock.json'), 'utf8'));
  const lockedIds = [...new Set(lock.files.map(f => /^skills\/([^/]+)\//.exec(f.path)?.[1]).filter(Boolean))].sort();
  assert.deepEqual(data.locales.zh.skills.map(s => s.id).sort(), lockedIds);
  assert.deepEqual(data.locales.en.skills.map(s => s.id).sort(), lockedIds);

  // 校验全部 55 篇文档的站内 #doc=...&sec=... 链接均可命中目标文档与真实锚点
  const docAnchors = new Map(data.docs.map(d => [d.id, new Set(d.anchors)]));
  let internalLinks = 0;
  for (const doc of data.docs) {
    for (const m of doc.html.matchAll(/href="#(doc=[^"]+)"/g)) {
      internalLinks += 1;
      const params = new URLSearchParams(m[1].replace(/&amp;/g, '&'));
      const targetId = params.get('doc');
      const targetSec = params.get('sec') ?? '';
      assert.ok(docAnchors.has(targetId), `${doc.id} 引用了不存在的文档：${targetId}`);
      if (targetSec) {
        assert.ok(docAnchors.get(targetId).has(targetSec), `${doc.id} 引用了不存在的锚点：${targetId}#${targetSec}`);
      }
    }
    assert.equal(doc.html.includes('&lt;a href='), false, `${doc.id} 不应残留被转义的顶部语言切换 HTML`);
  }
  assert.ok(internalLinks > 200, `期望双语站内链接 > 200，实际 ${internalLinks}`);

  // 验证双语工程入口文档与跨语种互链
  const docsReadme = data.docs.find(d => d.id === 'docs/README.md');
  assert.ok(docsReadme.outgoing.includes('docs/参考/小说.md'));
  assert.ok(docsReadme.outgoing.includes('docs/en/README.md'));
  assert.ok(docsReadme.outgoing.includes('client/README.zh-CN.md'));
  assert.ok(docsReadme.outgoing.includes('client/DESIGN.md'));
  assert.ok(docsReadme.outgoing.includes('presets/README.zh-CN.md'));
  assert.ok(docsReadme.outgoing.includes('CHANGELOG.md'));
  assert.ok(docsReadme.html.includes('工程说明'), 'docs/README.md 应覆盖全部 5 组');
  assert.equal(docsReadme.html.includes('vis-doc-map'), false, 'docs/README.md 不应再包含已移除的 vis-doc-map');
  assert.equal(docsReadme.html.includes('可视化文档站'), false);

  const enReadme = data.docs.find(d => d.id === 'docs/en/README.md');
  assert.ok(enReadme.outgoing.includes('docs/README.md'));
  assert.ok(enReadme.outgoing.includes('docs/en/reference/novel.md'));
  assert.ok(enReadme.outgoing.includes('client/README.md'));
  assert.ok(enReadme.outgoing.includes('client/DESIGN.en.md'));
  assert.ok(enReadme.outgoing.includes('presets/README.md'));
  assert.ok(enReadme.outgoing.includes('CHANGELOG.md'));
  assert.equal(enReadme.html.includes('(Chinese)'), false, 'docs/en/README.md 不应残留 (Chinese)');

  const presetsReadmeZh = data.docs.find(d => d.id === 'presets/README.zh-CN.md');
  assert.match(presetsReadmeZh.html, /href="https:\/\/github\.com\/groundgrounder\/Yggdrasill\/blob\/main\/README\.zh-CN\.md"[^>]*>项目首页<\/a>/);
  const presetsReadmeEn = data.docs.find(d => d.id === 'presets/README.md');
  assert.match(presetsReadmeEn.html, /href="https:\/\/github\.com\/groundgrounder\/Yggdrasill"[^>]*>project homepage<\/a>/);

  // 验证中英文共 6 组机制 SVG 均包裹在 .spec-diagram 测绘点阵图框内并指向沙盘
  for (const [docId, lightAsset, darkAsset, caption, linkText] of [
    ['docs/创作指南.md', 'media/vis-flywheel-light.svg', 'media/vis-flywheel-dark.svg', '作品目录分工与写作、扮演双工作流联动（SillyTavern 角色卡导出为可选扩展）', '在架构沙盘中查看 →'],
    ['docs/05-路由.md', 'media/vis-routing-light.svg', 'media/vis-routing-dark.svg', '单轮防剧透路由五道工序与三级创作规范继承顺序', '在架构沙盘中查看 →'],
    ['docs/作者指南.md', 'media/vis-layers-light.svg', 'media/vis-layers-dark.svg', '第 0–5 层世界书构筑审树门禁与三级局部修订范围', '在架构沙盘中查看 →'],
    ['docs/en/creative-guide.md', 'media/vis-flywheel-en-light.svg', 'media/vis-flywheel-en-dark.svg', 'Project directory layout and dual Writing and Roleplay workflows (SillyTavern export is optional)', 'View in Architecture Sandbox →'],
    ['docs/en/05-routing.md', 'media/vis-routing-en-light.svg', 'media/vis-routing-en-dark.svg', 'Five-step single-turn spoiler-free routing pipeline and three-level guideline inheritance', 'View in Architecture Sandbox →'],
    ['docs/en/authoring-guide.md', 'media/vis-layers-en-light.svg', 'media/vis-layers-en-dark.svg', 'Layers 0–5 Worldbook authoring tree gate and three-tier scoped revision boundaries', 'View in Architecture Sandbox →'],
  ]) {
    const doc = data.docs.find(d => d.id === docId);
    assert.ok(doc.html.includes('<figure class="spec-diagram">'), `${docId} 应使用 .spec-diagram 图框`);
    assert.ok(doc.html.includes(`data-light-src="${lightAsset}"`), `${docId} 缺少亮色图 ${lightAsset}`);
    assert.ok(doc.html.includes(`data-dark-src="${darkAsset}"`), `${docId} 缺少暗色图 ${darkAsset}`);
    assert.ok(doc.html.includes(caption), `${docId} 缺少图注 ${caption}`);
    assert.ok(doc.html.includes(linkText), `${docId} 缺少沙盘跳转文案 ${linkText}`);
    assert.equal(doc.html.includes('FIG 01'), false, `${docId} 不应保留旧 FIG 01 英文图号`);
    assert.equal(doc.html.includes('FIG 02'), false, `${docId} 不应保留旧 FIG 02 英文图号`);
    assert.equal(doc.html.includes('FIG 03'), false, `${docId} 不应保留旧 FIG 03 英文图号`);
    assert.ok(doc.html.includes('view=sandbox'), `${docId} 缺少跳转架构沙盘链接`);
  }

  // 验证首页像素粒子世界树提取结果与参考手册导航消歧
  assert.ok(data.meta.heroTreeSvg.includes('<rect '), '应从 hero-light.svg 提取像素粒子世界树');
  assert.ok(data.meta.heroTreeSvg.includes('fill="currentColor"'), '像素粒子应使用 currentColor 以适配亮暗主题');
  assert.equal(/fill="#141413"/i.test(data.meta.heroTreeSvg), false, '不应残留硬编码亮色 fill="#141413"');

  const navById = new Map(data.docs.map(d => [d.id, d.navLabel]));
  for (const [docId, expectedLabel] of [
    ['docs/参考/世界书.md', '世界书参考'],
    ['docs/参考/角色.md', '角色参考'],
    ['docs/参考/事件.md', '事件参考'],
    ['docs/参考/协议.md', '协议参考'],
    ['docs/参考/路由.md', '路由参考'],
    ['docs/参考/小说.md', '写作目录参考'],
    ['docs/参考/规范与扮演.md', '规范与扮演参考'],
    ['docs/en/reference/worldbook.md', 'Worldbook Reference'],
    ['docs/en/reference/characters.md', 'Character Reference'],
    ['docs/en/reference/events.md', 'Event Reference'],
    ['docs/en/reference/protocol.md', 'Protocol Reference'],
    ['docs/en/reference/routing.md', 'Routing Reference'],
    ['docs/en/reference/novel.md', 'Writing Directory'],
    ['docs/en/reference/guidelines-and-play.md', 'Guidelines & Roleplay'],
  ]) {
    assert.equal(navById.get(docId), expectedLabel, `${docId} 导航名应消歧为 ${expectedLabel}`);
  }
  const expectedSandboxNames = [
    'worldbook/',
    'novel/',
    'guidelines/',
    'saves/',
    'maps/',
    'appearance/',
    'card.yaml',
    'yggdrasill.yaml',
  ];
  const legacyDiskPaths = ['世界书/', '小说/', '规范/', '地图/', '外观/', '卡面.yaml', '规范/配置.yaml'];
  for (const [localeName, locale] of [['zh', data.locales.zh], ['en', data.locales.en]]) {
    assert.deepEqual(
      locale.sandboxModules.map(m => m.name),
      expectedSandboxNames,
      `${localeName} sandbox module names should use canonical English disk paths`,
    );
    for (const mod of locale.sandboxModules) {
      assert.ok(mod.tag && mod.brief, `模块 ${mod.id} 应提供 tag 与 brief`);
      for (const legacy of legacyDiskPaths) {
        assert.equal(mod.name.includes(legacy), false, `${localeName} module ${mod.id} name leaked ${legacy}`);
        assert.equal(mod.structure.includes(legacy), false, `${localeName} module ${mod.id} structure leaked ${legacy}`);
      }
    }
    const moduleIds = new Set(locale.sandboxModules.map(m => m.id));
    for (const step of locale.routingSteps) {
      assert.ok(step.brief, `路由工序 ${step.id} 应提供 brief`);
      assert.ok(Array.isArray(step.modules) && step.modules.length > 0, `路由工序 ${step.id} 应提供非空 modules`);
      for (const legacy of legacyDiskPaths) {
        assert.equal(step.io.includes(legacy), false, `${localeName} routing step ${step.id} io leaked ${legacy}`);
      }
      for (const modId of step.modules) {
        assert.ok(moduleIds.has(modId), `路由工序 ${step.id} 引用了未知模块 ${modId}`);
      }
    }
  }

  // 验证快速上手新结构锚点、外部接入收录与双向链接，以及重名标题 -1 递增与 check-docs 规则一致
  const quickstart = data.docs.find(d => d.id === 'docs/快速上手.md');
  assert.ok(quickstart.anchors.includes('下载安装'));
  assert.ok(quickstart.anchors.includes('连接模型'));
  assert.ok(quickstart.anchors.includes('开始创作'));
  const intro = data.docs.find(d => d.id === 'docs/软件介绍.md');
  assert.ok(intro, '站内应收录 docs/软件介绍.md');
  assert.equal(intro.navLabel, '软件介绍');
  assert.ok(data.groups.find(g => g.id === 'guide').docIds.includes('docs/软件介绍.md'), '软件介绍应收录在入门指南分组');
  assert.ok(intro.html.includes('media/workbench-light.png'), '软件介绍应包含亮色实机截图');
  assert.ok(intro.html.includes('media/workbench-dark.png'), '软件介绍应包含暗色实机截图');
  assert.ok(intro.html.includes('data-light-src="media/map-light.png"'), '软件介绍应包含亮色地图截图');
  assert.ok(intro.html.includes('data-dark-src="media/map-dark.png"'), '软件介绍应包含暗色地图截图');
  const creationGuide = data.docs.find(d => d.id === 'docs/创作指南.md');
  assert.ok(creationGuide.html.includes('data-light-src="media/map-light.png"'), '创作指南应包含亮色地图截图');
  assert.ok(creationGuide.html.includes('data-dark-src="media/map-dark.png"'), '创作指南应包含暗色地图截图');
  const authorGuide = data.docs.find(d => d.id === 'docs/作者指南.md');
  assert.ok(authorGuide.html.includes('导入来源资料'), '作者指南应包含导入来源资料客户端指引');
  assert.ok(authorGuide.html.includes('打开所在文件夹'), '作者指南应包含打开所在文件夹客户端指引');
  assert.equal(authorGuide.html.includes('37 角色组'), false, '作者指南不应残留机械计数');
  assert.equal(authorGuide.html.includes('45 档案'), false, '作者指南不应残留机械计数');
  assert.equal(authorGuide.html.includes('80 条目'), false, '作者指南不应残留机械计数');
  assert.equal(authorGuide.html.includes('150 事件'), false, '作者指南不应残留机械计数');
  assert.ok(docsReadme.outgoing.includes('docs/软件介绍.md'), '文档总览应链向软件介绍');
  assert.ok(quickstart.outgoing.includes('docs/软件介绍.md'), '快速上手应链向软件介绍');
  assert.ok(intro.outgoing.includes('docs/快速上手.md'), '软件介绍应链向快速上手');
  const overview = data.docs.find(d => d.id === 'docs/00-概述.md');
  assert.ok(overview.outgoing.includes('docs/软件介绍.md'), '概述应链向软件介绍');
  assert.equal(overview.html.includes('3 张分层'), false, '概述不应残留机械计数');
  const external = data.docs.find(d => d.id === 'docs/外部接入.md');
  assert.ok(external, '站内应收录 docs/外部接入.md');
  assert.equal(external.navLabel, '外部接入');
  assert.ok(quickstart.outgoing.includes('docs/外部接入.md'), '快速上手应链向外部接入');
  assert.ok(external.outgoing.includes('docs/快速上手.md'), '外部接入应链回快速上手');
  const charDoc = data.docs.find(d => d.id === 'docs/02-角色.md');
  assert.ok(charDoc.anchors.includes('初始化-1'), '重名标题应按 -1 递增去重');
});

test('docs-site-4：站点 UI 静态文案与中英文结构元数据遵守 copy-glossary.json（0 禁用词、0 废弃同义词）', async () => {
  const glossary = JSON.parse(await fs.readFile(glossaryPath, 'utf8'));
  const forbidden = (glossary.forbidden ?? []).filter(Boolean);
  const preferredPairs = Object.entries(glossary.preferred ?? {}).flatMap(([pref, list]) =>
    (Array.isArray(list) ? list : []).filter(Boolean).map(bad => ({bad, pref})),
  );
  const buildEnRe = phrase => {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const start = /^[A-Za-z0-9]/.test(phrase) ? '(?<![A-Za-z0-9_-])' : '';
    const end = /[A-Za-z0-9]$/.test(phrase) ? '(?![A-Za-z0-9_-])' : '';
    return new RegExp(`${start}${escaped}${end}`, 'i');
  };
  const enForbidden = (glossary.en?.forbidden ?? []).filter(Boolean).map(word => ({word, regex: buildEnRe(word)}));
  const enPreferredPairs = Object.entries(glossary.en?.preferred ?? {}).flatMap(([pref, list]) =>
    (Array.isArray(list) ? list : []).filter(Boolean).map(bad => ({bad, pref, regex: buildEnRe(bad)})),
  );

  const {data} = await collectSiteData(project);
  const uiSources = [
    await fs.readFile(path.join(project, 'scripts', 'docs-site', 'template.mjs'), 'utf8'),
    await fs.readFile(path.join(project, 'scripts', 'docs-site', 'client-assets.mjs'), 'utf8'),
  ];

  // 提取中文结构数据中的全部用户可见中文文本（目录路径如 小说/、番外/ 仅作文件系统字面量剥离）
  const zh = data.locales.zh;
  const structuredTextsZh = [
    ...zh.groups.flatMap(g => [g.label, g.shortLabel, g.description]),
    ...zh.routes.flatMap(r => [r.label, r.description]),
    ...zh.sandboxModules.flatMap(m => [m.tag, m.brief, m.boundary, m.summary, m.clientEntry, ...m.docLinks.map(l => l.label)]),
    ...zh.routingSteps.flatMap(s => [s.name, s.brief, s.summary, s.io, s.clientEntry, ...s.docLinks.map(l => l.label)]),
    ...zh.skillBoards.flatMap(b => [b.label, b.description]),
    ...zh.commands.flatMap(c => [c.mode, c.summary]),
    ...zh.skills.flatMap(s => [s.name, s.summary, s.doc.label]),
  ];

  const sanitize = text => text
    .replaceAll('小说/', '')
    .replaceAll('番外/', '')
    .replaceAll('参考/小说.md', '')
    .replaceAll('docs/参考/小说.md', '')
    .replaceAll('《三国演义》', '')
    .replace(/`[^`]*`/g, '');

  for (const label of structuredTextsZh) {
    if (!/[\u4e00-\u9fff]/.test(label)) continue;
    const cleaned = sanitize(label);
    for (const word of forbidden) {
      assert.equal(cleaned.includes(word), false, `中文结构文案命中禁用词「${word}」：${label}`);
    }
    for (const {bad, pref} of preferredPairs) {
      assert.equal(cleaned.includes(bad), false, `中文结构文案命中废弃词「${bad}」（应改为「${pref}」）：${label}`);
    }
  }

  // 提取英文结构数据中的全部用户可见英文文本并对照 copy-glossary.json "en"
  const en = data.locales.en;
  const structuredTextsEn = [
    ...en.groups.flatMap(g => [g.label, g.shortLabel, g.description]),
    ...en.routes.flatMap(r => [r.label, r.description]),
    ...en.sandboxModules.flatMap(m => [m.tag, m.brief, m.boundary, m.summary, m.clientEntry, ...m.docLinks.map(l => l.label)]),
    ...en.routingSteps.flatMap(s => [s.name, s.brief, s.summary, s.io, s.clientEntry, ...s.docLinks.map(l => l.label)]),
    ...en.skillBoards.flatMap(b => [b.label, b.description]),
    ...en.commands.flatMap(c => [c.mode, c.summary]),
    ...en.skills.flatMap(s => [s.name, s.summary, s.doc.label]),
  ];
  for (const label of structuredTextsEn) {
    const cleaned = label.replace(/`[^`]*`/g, '');
    for (const {word, regex} of enForbidden) {
      assert.equal(regex.test(cleaned), false, `English metadata hit forbidden term "${word}": ${label}`);
    }
    for (const {bad, pref, regex} of enPreferredPairs) {
      assert.equal(regex.test(cleaned), false, `English metadata hit deprecated term "${bad}" (use "${pref}"): ${label}`);
    }
  }

  for (const src of uiSources) {
    const lines = src.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/^\s*(?:\/\/|\*|\/\*)/.test(line)) continue;
      if (/[\u4e00-\u9fff]/.test(line)) {
        const cleaned = sanitize(line);
        for (const word of forbidden) {
          assert.equal(cleaned.includes(word), false, `UI 模板第 ${i + 1} 行命中禁用词「${word}」：${line.trim()}`);
        }
        for (const {bad, pref} of preferredPairs) {
          assert.equal(cleaned.includes(bad), false, `UI 模板第 ${i + 1} 行命中废弃词「${bad}」（应改为「${pref}」）：${line.trim()}`);
        }
      }
      for (const m of line.matchAll(/'([^'\n]*[A-Za-z][^'\n]*)'/g)) {
        const literal = m[1];
        for (const {word, regex} of enForbidden) {
          assert.equal(regex.test(literal), false, `UI 源码第 ${i + 1} 行命中英文禁用词 "${word}": ${literal}`);
        }
        for (const {bad, pref, regex} of enPreferredPairs) {
          assert.equal(regex.test(literal), false, `UI 源码第 ${i + 1} 行命中英文废弃词 "${bad}" (use "${pref}"): ${literal}`);
        }
      }
    }
  }
});

test('docs-site-5：GitHub Pages 部署工作流具备最小权限、部署前门禁与 Pages 发布步骤', async () => {
  const workflowText = await fs.readFile(path.join(project, '.github', 'workflows', 'docs-pages.yml'), 'utf8');
  const workflow = parseYaml(workflowText);

  assert.deepEqual(workflow.permissions, {contents: 'read', pages: 'write', 'id-token': 'write'});
  assert.deepEqual(workflow.concurrency, {group: 'pages', 'cancel-in-progress': false});

  const buildSteps = workflow.jobs.build.steps;
  const buildRunCommands = buildSteps.map(step => step.run).filter(Boolean);
  assert.equal(buildSteps[0].uses, 'actions/checkout@v4');
  assert.equal(buildSteps[1].uses, 'actions/setup-node@v4');
  assert.equal(buildSteps[1].with['node-version'], 22);
  assert.ok(buildRunCommands.includes('node scripts/check-docs.mjs'));
  assert.ok(buildRunCommands.includes('node scripts/generate-doc-diagrams.mjs --check'));
  assert.equal(buildRunCommands.at(-1), 'node scripts/build-docs-site.mjs --out build/docs-site');

  const configureIdx = buildSteps.findIndex(step => step.uses === 'actions/configure-pages@v5');
  const uploadIdx = buildSteps.findIndex(step => step.uses === 'actions/upload-pages-artifact@v3');
  assert.ok(configureIdx > buildSteps.findIndex(step => step.run === 'node scripts/build-docs-site.mjs --out build/docs-site'));
  assert.ok(uploadIdx > configureIdx);
  assert.equal(buildSteps[uploadIdx].with.path, 'build/docs-site');

  const deploySteps = workflow.jobs.deploy.steps;
  assert.equal(workflow.jobs.deploy['runs-on'], 'ubuntu-latest');
  assert.equal(workflow.jobs.deploy.needs, 'build');
  assert.equal(workflow.jobs.deploy.environment.name, 'github-pages');
  const deployStep = deploySteps.find(step => step.uses === 'actions/deploy-pages@v4');
  assert.ok(deployStep, 'deploy 作业应使用 actions/deploy-pages@v4');
  assert.equal(workflow.jobs.deploy.environment.url, '${{ steps.' + deployStep.id + '.outputs.page_url }}');
});

test('docs-site-6：精密测绘网格风模板、双态主题架构、无星图剖面沙盘与兼容路由契约', async t => {
  const outDir = await makeTempDir(t);
  await buildDocsSite({root: project, outDir});

  const indexHtml = await fs.readFile(path.join(outDir, 'index.html'), 'utf8');
  const siteCss = await fs.readFile(path.join(outDir, 'assets', 'site.css'), 'utf8');
  const siteAppJs = await fs.readFile(path.join(outDir, 'assets', 'site-app.js'), 'utf8');

  // 默认进入文档阅读模式，隐藏架构沙盘；移除旧星图与右栏关联胶囊墙
  assert.match(indexHtml, /<section id="read-view" class="grid-read"[^>]*>(?!.*hidden)/);
  assert.match(indexHtml, /<section id="sandbox-view" class="grid-sandbox"[^>]*hidden>/);
  assert.ok(indexHtml.includes('文档阅读'));
  assert.ok(indexHtml.includes('架构沙盘'));
  assert.ok(indexHtml.includes('作品与路由'));
  assert.ok(indexHtml.includes('命令与技能'));
  assert.ok(indexHtml.includes('本页目录'));
  assert.equal(indexHtml.includes('文档星图'), false);
  assert.equal(indexHtml.includes('star-map'), false);
  assert.equal(indexHtml.includes('关联文档'), false);
  assert.equal(indexHtml.includes('outline-relations'), false);
  assert.match(indexHtml, /<dialog id="search-dialog"[^>]*closedby="any"/);

  // 现代 CSS 主题架构、A1 画廊黑白夜墨色板与原生界面着色
  assert.match(siteCss, /color-scheme:\s*light dark;/);
  assert.match(siteCss, /:has\(> head > meta\[name="color-scheme"\]\[content="dark"\]\)/);
  assert.match(siteCss, /light-dark\(/);
  assert.ok(siteCss.includes('#FAFAF8'));
  assert.ok(siteCss.includes('#0D1117'));
  assert.ok(siteCss.includes('#2B506E'));
  assert.ok(siteCss.includes('#8AB0CC'));
  assert.ok(siteCss.includes('.doc-prose a code'));
  assert.ok(siteCss.includes('a.ext-link'));
  assert.match(siteCss, /\.doc-details\s*\{[^}]*overflow:\s*hidden;/);
  assert.ok(siteCss.includes('::selection'));
  assert.ok(siteCss.includes('scrollbar-color'));
  assert.ok(siteCss.includes('accent-color'));
  assert.equal(siteCss.includes('#476278'), false);
  assert.equal(siteCss.includes('#8CA8BC'), false);

  // 两张目录表表头可见且标题不含机械计数
  assert.doesNotMatch(indexHtml, /<table class="dir-table[^"]*"[^>]*>\s*<thead class="visually-hidden">/);
  assert.equal(indexHtml.includes('17 项'), false);
  assert.equal(indexHtml.includes('16 项'), false);

  // Safari 对话框背景点击回退与旧 #view=atlas 兼容映射
  assert.match(siteAppJs, /closedBy['"]?\s+in\s+HTMLDialogElement\.prototype/);
  assert.match(siteAppJs, /viewParam === 'sandbox' \|\| viewParam === 'atlas'/);

  // 顶栏 EN / 中文 切换器与向后兼容 #doc=docs/... 中文路由契约
  assert.ok(indexHtml.includes('id="lang-toggle-btn"'), '顶栏应包含语言切换按钮 #lang-toggle-btn');
  assert.ok(indexHtml.includes('data-lang-opt="en"') && indexHtml.includes('data-lang-opt="zh"'), '语言切换按钮应展示 EN / 中文 选项');
  assert.ok(siteAppJs.includes("LANG_STORAGE_KEY = 'ygg-docs-lang'"), '应持久化语言偏好到 localStorage("ygg-docs-lang")');
  assert.match(siteAppJs, /if \(inZh && !inEn\) return 'zh';/, '仅属于中文的 #doc=docs/... 外链必须自动切至中文视图');
  assert.match(siteAppJs, /if \(inEn && !inZh\) return 'en';/, '仅属于英文的 #doc=docs/en/... 外链必须自动切至英文视图');
  assert.ok(siteAppJs.includes("doc.id === 'docs/en/README.md'"), '英文首页应复用像素粒子世界树题头与三列入口卡片');
  assert.ok(siteAppJs.includes('DOC_PAIRS[state.docId]'), '阅读模式切换语言应通过 docPairs 原位跳转对应篇章');
  assert.match(siteCss, /\.lang-toggle\s*\{/);
  assert.match(siteCss, /html\[lang="en"\]\s+\.dir-table\s+td\.dir-skills::before/);

  // 精修样张关键结构契约：去 DOCS 标签、去伪缩写、去嵌套顶条与卡片墙、4 列横线名录与像素世界树题头
  assert.equal(indexHtml.includes('brand-tag'), false);
  assert.equal(indexHtml.includes('rail-header'), false);
  assert.equal(indexHtml.includes('matrix-grid'), false);
  assert.equal(indexHtml.includes('matrix-summary'), false);
  assert.ok(indexHtml.includes('class="dir-table"'));
  assert.ok(siteAppJs.includes('tree-masthead'));
  assert.ok(siteAppJs.includes('entry-columns'));
  assert.match(siteAppJs, /title:\s*'软件介绍'[\s\S]*?makeHash\(\{doc:\s*'docs\/软件介绍\.md'\}\)/);
  assert.equal(siteAppJs.includes('navCode'), false);
  assert.equal(siteAppJs.includes('insp-kicker'), false);
  assert.equal(siteAppJs.includes('readme-quick-grid'), false);
  assert.match(siteCss, /#nav-drawer-open,\s*\.mobile-nav-trigger\s*\{\s*display:\s*none;/);
  assert.match(siteCss, /prefers-reduced-motion:\s*no-preference/);
  assert.match(siteCss, /\.dir-table\s*\{[^}]*table-layout:\s*fixed;/);
  assert.doesNotMatch(siteCss, /\.rail-step-brief\s*\{[^}]*line-clamp/);
  assert.doesNotMatch(siteCss, /\.dir-cell-desc\s*\{[^}]*line-clamp/);
});

test('docs-site-7：README 顶图与导航卡片 SVG 移动端 @media 自适应、亮暗对称与粒子树提取兼容', async () => {
  const assetsDir = path.join(project, 'docs', 'assets');
  const normalizeHero = (svg, mode) => (mode === 'light'
    ? svg.replaceAll('#141413', '{INK}').replaceAll('#6E6D68', '{SUB}')
    : svg.replaceAll('#E6EDF3', '{INK}').replaceAll('#8B949E', '{SUB}'));
  const normalizeCard = (svg, mode) => (mode === 'light'
    ? svg
      .replaceAll('#FAFAF8', '{CARD_BG}')
      .replaceAll('#141413', '{INK}')
      .replaceAll('stroke-opacity="0.18"', 'stroke-opacity="{BORDER_OP}"')
      .replaceAll('#8C8A83', '{INDEX}')
      .replaceAll('#5E5D58', '{SUB}')
    : svg
      .replaceAll('#12171E', '{CARD_BG}')
      .replaceAll('#E6EDF3', '{INK}')
      .replaceAll('stroke-opacity="0.22"', 'stroke-opacity="{BORDER_OP}"')
      .replaceAll('#6E7681', '{INDEX}')
      .replaceAll('#8B949E', '{SUB}'));

  const heroLight = await fs.readFile(path.join(assetsDir, 'hero-light.svg'), 'utf8');
  const heroDark = await fs.readFile(path.join(assetsDir, 'hero-dark.svg'), 'utf8');
  for (const [name, svg] of [['hero-light.svg', heroLight], ['hero-dark.svg', heroDark]]) {
    assert.ok(svg.includes('@media (max-width: 520px)'), `${name} 应包含 @media (max-width: 520px)`);
    assert.ok(svg.includes('.hero-copy-desktop'), `${name} 应包含 .hero-copy-desktop`);
    assert.ok(svg.includes('.hero-copy-mobile'), `${name} 应包含 .hero-copy-mobile`);
    const firstG = svg.match(/<g\b[^>]*>/);
    assert.equal(firstG?.[0], '<g>', `${name} 首个 <g> 标签必须保持无属性以兼容粒子树提取`);
  }
  assert.equal(
    normalizeHero(heroLight, 'light'),
    normalizeHero(heroDark, 'dark'),
    'hero-light.svg 与 hero-dark.svg 归一化色板后应逐字节一致',
  );

  const {data} = await collectSiteData(project);
  const heroTreeRects = data.meta.heroTreeSvg.match(/<rect\b/g) ?? [];
  assert.equal(heroTreeRects.length, 560, `data.meta.heroTreeSvg 应完整包含 560 个 <rect，实际 ${heroTreeRects.length}`);
  assert.equal(data.meta.heroTreeSvg.includes('<text'), false, 'data.meta.heroTreeSvg 不应包含 <text');

  const heroEnLight = await fs.readFile(path.join(assetsDir, 'hero-en-light.svg'), 'utf8');
  const heroEnDark = await fs.readFile(path.join(assetsDir, 'hero-en-dark.svg'), 'utf8');
  for (const [name, svg] of [['hero-en-light.svg', heroEnLight], ['hero-en-dark.svg', heroEnDark]]) {
    assert.ok(svg.includes('@media (max-width: 520px)'), `${name} 应包含 @media (max-width: 520px)`);
    assert.ok(svg.includes('.hero-copy-desktop'), `${name} 应包含 .hero-copy-desktop`);
    assert.ok(svg.includes('.hero-copy-mobile'), `${name} 应包含 .hero-copy-mobile`);
    const firstG = svg.match(/<g\b[^>]*>/);
    assert.equal(firstG?.[0], '<g>', `${name} 首个 <g> 标签必须保持无属性以兼容粒子树提取`);
  }
  assert.equal(
    normalizeHero(heroEnLight, 'light'),
    normalizeHero(heroEnDark, 'dark'),
    'hero-en-light.svg 与 hero-en-dark.svg 归一化色板后应逐字节一致',
  );

  for (const card of ['quickstart', 'docs', 'skill']) {
    const light = await fs.readFile(path.join(assetsDir, `card-${card}-light.svg`), 'utf8');
    const dark = await fs.readFile(path.join(assetsDir, `card-${card}-dark.svg`), 'utf8');
    for (const [name, svg] of [[`card-${card}-light.svg`, light], [`card-${card}-dark.svg`, dark]]) {
      assert.ok(svg.includes('@media (max-width: 175px)'), `${name} 应包含 @media (max-width: 175px)`);
      assert.ok(svg.includes('.card-desktop'), `${name} 应包含 .card-desktop`);
      assert.ok(svg.includes('.card-mobile'), `${name} 应包含 .card-mobile`);
    }
    assert.equal(
      normalizeCard(light, 'light'),
      normalizeCard(dark, 'dark'),
      `card-${card}-{light,dark}.svg 归一化色板后应逐字节一致`,
    );

    const enLight = await fs.readFile(path.join(assetsDir, `card-${card}-en-light.svg`), 'utf8');
    const enDark = await fs.readFile(path.join(assetsDir, `card-${card}-en-dark.svg`), 'utf8');
    for (const [name, svg] of [[`card-${card}-en-light.svg`, enLight], [`card-${card}-en-dark.svg`, enDark]]) {
      assert.ok(svg.includes('@media (max-width: 175px)'), `${name} 应包含 @media (max-width: 175px)`);
      assert.ok(svg.includes('.card-desktop'), `${name} 应包含 .card-desktop`);
      assert.ok(svg.includes('.card-mobile'), `${name} 应包含 .card-mobile`);
    }
    assert.equal(
      normalizeCard(enLight, 'light'),
      normalizeCard(enDark, 'dark'),
      `card-${card}-en-{light,dark}.svg 归一化色板后应逐字节一致`,
    );
  }

  const expectedCardHrefs = new Map([
    ['README.md', [
      'https://groundgrounder.github.io/Yggdrasill/#doc=docs/en/quickstart.md',
      'https://groundgrounder.github.io/Yggdrasill/#doc=docs/en/README.md',
      'https://github.com/groundgrounder/yggdrasill-skills',
    ]],
    ['README.zh-CN.md', [
      'https://groundgrounder.github.io/Yggdrasill/#doc=docs/%E5%BF%AB%E9%80%9F%E4%B8%8A%E6%89%8B.md',
      'https://groundgrounder.github.io/Yggdrasill/#doc=docs/README.md',
      'https://github.com/groundgrounder/yggdrasill-skills',
    ]],
  ]);
  for (const [relPath, marker] of [
    ['README.md', 'card-quickstart-en-light.svg'],
    ['README.zh-CN.md', 'card-quickstart-light.svg'],
  ]) {
    const readme = await fs.readFile(path.join(project, relPath), 'utf8');
    const cardLine = readme.split(/\r?\n/).find(line => line.includes(marker));
    assert.ok(cardLine, `${relPath} 应包含首屏导航卡片行`);
    assert.equal((cardLine.match(/width="31\.8%"/g) ?? []).length, 3, `${relPath} 三张卡片应保持 width="31.8%"`);
    assert.equal((cardLine.match(/<\/a>&nbsp;<a /g) ?? []).length, 2, `${relPath} 三张卡片之间应以单个 &nbsp; 分隔`);
    assert.equal(cardLine.includes('&nbsp;&nbsp;'), false, `${relPath} 不应残留导致窄屏孤行折行的 &nbsp;&nbsp;`);
    const cardHrefs = [...cardLine.matchAll(/<a href="([^"]+)"/g)].map(match => match[1]);
    assert.deepEqual(cardHrefs, expectedCardHrefs.get(relPath), `${relPath} 三张卡片链接应精确指向在线文档站对应语言页面`);
  }
});
