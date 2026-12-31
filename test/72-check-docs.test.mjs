import {test, assert, fs, path, project} from './helpers.mjs';
import os from 'node:os';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {checkDocs} from '../scripts/check-docs.mjs';

const execFileAsync = promisify(execFile);
const scriptPath = path.join(project, 'scripts', 'check-docs.mjs');

async function createTempDocsRepo(t, files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-check-docs-'));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  for (const [relPath, content] of Object.entries(files)) {
    const absPath = path.join(dir, relPath);
    await fs.mkdir(path.dirname(absPath), {recursive: true});
    await fs.writeFile(absPath, content, 'utf8');
  }
  return dir;
}

async function runCli(args, cwd = project) {
  try {
    const {stdout, stderr} = await execFileAsync(process.execPath, [scriptPath, ...args], {cwd});
    return {code: 0, stdout, stderr};
  } catch (error) {
    return {code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? ''};
  }
}

test('docs-1：当前仓库全量文档门禁通过且统计规模符合预期', async () => {
  const result = await checkDocs(project);
  assert.deepEqual(result.errors, []);
  assert.equal(result.files.length, 57, `应扫描 57 份文档，实际 ${result.files.length}`);
  assert.ok(result.linkCount > 90, `相对链接数应大于 90，实际 ${result.linkCount}`);
  assert.ok(result.anchorCount > 25, `锚点数应大于 25，实际 ${result.anchorCount}`);

  const cli = await runCli([]);
  assert.equal(cli.code, 0, cli.stderr);
  assert.match(cli.stdout, /0 错误/);
});

test('docs-2：失效相对链接被检出且 CLI 返回退出码 1', async t => {
  const root = await createTempDocsRepo(t, {
    'README.md': '# 首页\n\n见 [缺失文件](docs/not-a-file.md)。\n',
  });
  const result = await checkDocs(root);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].rule, 'broken-link');
  assert.equal(result.errors[0].file, 'README.md');
  assert.equal(result.errors[0].line, 3);

  const cli = await runCli([root]);
  assert.equal(cli.code, 1);
  assert.match(cli.stderr, /broken-link/);
});

test('docs-3：失效 #锚点（同文件与跨文件中文锚点）被检出，合法与重名锚点放行', async t => {
  const root = await createTempDocsRepo(t, {
    'README.md': [
      '# 首页',
      '',
      '## 章节',
      '## 章节',
      '',
      '- 有效同文件：[重名](#章节-1)',
      '- 有效跨文件：[命令](docs/指南.md#命令-说明)',
      '- 有效编码：[命令](docs/指南.md#%E5%91%BD%E4%BB%A4-%E8%AF%B4%E6%98%8E)',
      '- 失效同文件：[坏锚点](#不存在的锚点)',
      '- 失效跨文件：[坏跨锚点](docs/指南.md#不存在的中文锚点)',
      '',
    ].join('\n'),
    'docs/指南.md': '# 指南\n\n## 命令 说明\n',
  });
  const result = await checkDocs(root);
  assert.equal(result.errors.length, 2);
  assert.deepEqual(result.errors.map(item => [item.rule, item.line]), [
    ['broken-anchor', 9],
    ['broken-anchor', 10],
  ]);
});

test('docs-4：禁用术语在正文报错，仅在 docs/术语.md 统一用语表“不用”列豁免', async t => {
  const root = await createTempDocsRepo(t, {
    'README.md': '# 说明\n\n这里误用了原著、完整检查和孤立事件。\n',
    'docs/术语.md': [
      '# 术语',
      '',
      '正文误用：原著。',
      '',
      '## 统一用语',
      '',
      '| 不用 | 用 |',
      '|---|---|',
      '| 原著 | 原作 |',
      '| 完整检查 | 全量检查 |',
      '| 孤立事件 | 独立事件 |',
      '| 旧词 | 仍误用完整检查 |',
      '',
    ].join('\n'),
  });
  const result = await checkDocs(root);
  const banned = result.errors.filter(item => item.rule === 'banned-term');
  assert.deepEqual(
    banned.map(item => [item.file, item.line, item.detail]),
    [
      ['README.md', 3, '禁用术语“原著”'],
      ['README.md', 3, '禁用术语“完整检查”'],
      ['README.md', 3, '禁用术语“孤立事件”'],
      ['docs/术语.md', 3, '禁用术语“原著”'],
      ['docs/术语.md', 12, '禁用术语“完整检查”'],
    ],
  );
});

test('docs-5：隐私路径、本机绝对路径与旧 examples/雾港 路径被检出，归档目录豁免', async t => {
  const root = await createTempDocsRepo(t, {
    'README.md': [
      '# 路径测试',
      '',
      '- /home/alice/repo',
      '- /Users/bob/notes',
      '- C:\\Users\\carol\\work',
      '- ~/syncL/dev/yggdrasill',
      '- reports/YG-VIEW-01.md',
      '- examples/雾港/世界书',
      '',
    ].join('\n'),
    'docs/归档/历史.md': '# 归档\n\n这里提到 examples/雾港 不应报错。\n',
  });
  const result = await checkDocs(root);
  assert.deepEqual(
    result.errors.map(item => [item.rule, item.line]),
    [
      ['privacy-path', 3],
      ['privacy-path', 4],
      ['privacy-path', 5],
      ['privacy-path', 6],
      ['privacy-path', 7],
      ['legacy-path', 8],
    ],
  );
});

test('docs-6：fenced code block 内的伪链接与代码示例不误报', async t => {
  const root = await createTempDocsRepo(t, {
    'README.md': [
      '# 示例',
      '',
      '```markdown',
      '[x](not-a-file.md)',
      '[bad](#missing-anchor)',
      '```',
      '',
      '~~~markdown',
      '[y](also-not-a-file.md)',
      '~~~',
      '',
    ].join('\n'),
  });
  const result = await checkDocs(root);
  assert.deepEqual(result.errors, []);
});

test('docs-7：加载 copy-glossary.json 时准确检出废弃词、禁用词与格式标点违规，且忽略代码与引语示例', async t => {
  const root = await createTempDocsRepo(t, {
    'client/lib/l10n/copy-glossary.json': JSON.stringify({
      preferred: {
        扮演: ['游玩'],
        写作: ['小说'],
      },
      forbidden: ['零污染', '绝不'],
    }),
    'docs/guide.md': [
      '# 标题末尾句号。',
      '',
      '正文误用游玩和 agent，还写了零污染与绝不。',
      '正文感叹号！',
      '冒号：说明：再冒号。',
      '并列 `foo`、`bar` 与 1、2 和 alpha、beta 应改逗号。',
      '合规：[写作目录](novel.md)、`游玩`、`绝不`、「游玩」、“绝不”和 "agent"。',
      '> 引用中的感叹号！应放行。',
      '',
      '```text',
      '代码块里的游玩、零污染、感叹号！和 `foo`、`bar` 应放行。',
      '```',
      '',
    ].join('\n'),
    'docs/novel.md': '# 写作目录\n',
    'docs/术语.md': [
      '# 术语',
      '',
      '## 统一用语',
      '',
      '| 不用 | 用 |',
      '|---|---|',
      '| 游玩 | 扮演 |',
      '| 旧词 | 仍误用零污染 |',
      '',
    ].join('\n'),
  });
  const result = await checkDocs(root);
  const actual = result.errors.map(item => [item.rule, item.file, item.line]);
  assert.deepEqual(actual, [
    ['format-punctuation', 'docs/guide.md', 1],
    ['glossary-preferred', 'docs/guide.md', 3],
    ['glossary-preferred', 'docs/guide.md', 3],
    ['glossary-forbidden', 'docs/guide.md', 3],
    ['glossary-forbidden', 'docs/guide.md', 3],
    ['format-punctuation', 'docs/guide.md', 4],
    ['format-punctuation', 'docs/guide.md', 5],
    ['format-punctuation', 'docs/guide.md', 6],
    ['glossary-forbidden', 'docs/术语.md', 8],
  ]);
});

test('docs-8：HTML <img> src 与 <source> srcset 缺失相对静态资源被检出且合法资源、外链与代码放行', async t => {
  const root = await createTempDocsRepo(t, {
    'docs/assets/ok-light.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n',
    'docs/assets/ok-dark.svg': '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n',
    'docs/page.md': [
      '# 图示页面',
      '',
      '<picture>',
      '  <source media="(prefers-color-scheme: dark)" srcset="assets/ok-dark.svg">',
      '  <img alt="有效图示" src="assets/ok-light.svg">',
      '</picture>',
      '',
      '<picture>',
      '  <source media="(prefers-color-scheme: dark)" srcset="assets/missing-dark.svg">',
      '  <img alt="缺失图示" src="assets/missing.svg">',
      '</picture>',
      '',
      '<source srcset="assets/ok-light.svg 1x, assets/missing-2x.svg 2x">',
      '<img alt="外链图示" src="https://example.com/demo.svg">',
      '行内示例：`<img src="assets/ignored.svg">`',
      '',
      '```html',
      '<img src="assets/in-fence.svg">',
      '<source srcset="assets/in-fence-dark.svg">',
      '```',
      '',
    ].join('\n'),
  });
  const result = await checkDocs(root);
  assert.deepEqual(
    result.errors.map(item => [item.rule, item.file, item.line]),
    [
      ['broken-asset', 'docs/page.md', 9],
      ['broken-asset', 'docs/page.md', 10],
      ['broken-asset', 'docs/page.md', 13],
    ],
  );
  assert.equal(result.assetCount, 6);

  const cli = await runCli([root]);
  assert.equal(cli.code, 1);
  assert.match(cli.stderr, /broken-asset/);
});

test('docs-9：英文文档启用 copy-glossary.json en 词表、标题句号/感叹号拦截与 docs/en/glossary.md 首列豁免', async t => {
  const root = await createTempDocsRepo(t, {
    'client/lib/l10n/copy-glossary.json': JSON.stringify({
      preferred: {
        写作: ['小说'],
      },
      forbidden: ['零污染'],
      en: {
        slogan: 'Create stories, create worlds.',
        preferred: {
          Worldbook: ['world book'],
          Workbench: ['IDE'],
          'Writing Rules': ['text norms'],
        },
        forbidden: ['seamless', 'revolutionary'],
      },
    }),
    'README.md': [
      '<p align="right"><sub><a href="README.zh-CN.md">简体中文</a></sub></p>',
      '',
      '# Yggdrasill',
      '',
      'A seamless desktop IDE for managing a world book.',
      '',
    ].join('\n'),
    'README.zh-CN.md': '# 首页\n\n这里是中文说明，不触发英文规则。\n',
    'client/README.md': [
      '<p align="right"><sub><b>English</b> · <a href="README.zh-CN.md">简体中文</a></sub></p>',
      '',
      '# Client',
      '',
      'A seamless desktop IDE for a world book!',
      '',
    ].join('\n'),
    'client/README.zh-CN.md': '# 客户端\n\n这里是中文说明，不触发英文规则。\n',
    'client/DESIGN.en.md': [
      '# Design.',
      '',
      'Avoid revolutionary text norms here.',
      '',
    ].join('\n'),
    'presets/README.md': [
      '<p align="right"><sub><b>English</b> · <a href="README.zh-CN.md">简体中文</a></sub></p>',
      '',
      '# Preset!',
      '',
      'Keep `主提示：叙述者` intact, avoid seamless copy.',
      '',
    ].join('\n'),
    'presets/README.zh-CN.md': '# 预设说明\n\n这里是中文说明，不触发英文规则。\n',
    'docs/en/guide.md': [
      '# Bad heading.',
      '',
      'Another bad heading!',
      '',
      'Avoid text norms and revolutionary claims here!',
      'Safe: `world book`, `IDE`, "seamless", and an idea inside a guide.',
      '> Quoted exclamation! stays allowed.',
      '![Diagram](../assets/ok.png)',
      '',
      '```text',
      'seamless IDE world book!',
      '```',
      '',
      '## Exciting heading!',
      '',
    ].join('\n'),
    'docs/assets/ok.png': 'png',
    'docs/en/glossary.md': [
      '# Glossary',
      '',
      '## Unified Terminology',
      '',
      '| Avoid / Do Not Use | Preferred Term |',
      '|---|---|',
      '| world book, IDE | Worldbook, Workbench |',
      '| old phrase | still uses seamless here |',
      '',
    ].join('\n'),
  });
  const result = await checkDocs(root);
  assert.deepEqual(
    result.errors.map(item => [item.rule, item.file, item.line]),
    [
      ['glossary-preferred', 'README.md', 5],
      ['glossary-preferred', 'README.md', 5],
      ['glossary-forbidden', 'README.md', 5],
      ['format-punctuation', 'client/DESIGN.en.md', 1],
      ['glossary-preferred', 'client/DESIGN.en.md', 3],
      ['glossary-forbidden', 'client/DESIGN.en.md', 3],
      ['glossary-preferred', 'client/README.md', 5],
      ['glossary-preferred', 'client/README.md', 5],
      ['glossary-forbidden', 'client/README.md', 5],
      ['format-punctuation', 'client/README.md', 5],
      ['glossary-forbidden', 'docs/en/glossary.md', 8],
      ['format-punctuation', 'docs/en/guide.md', 1],
      ['format-punctuation', 'docs/en/guide.md', 3],
      ['glossary-preferred', 'docs/en/guide.md', 5],
      ['glossary-forbidden', 'docs/en/guide.md', 5],
      ['format-punctuation', 'docs/en/guide.md', 5],
      ['format-punctuation', 'docs/en/guide.md', 14],
      ['format-punctuation', 'docs/en/guide.md', 14],
      ['format-punctuation', 'presets/README.md', 3],
      ['format-punctuation', 'presets/README.md', 3],
      ['glossary-forbidden', 'presets/README.md', 5],
    ],
  );
});
