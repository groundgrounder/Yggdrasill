import os from 'node:os';
import {test, assert, fs, path, project} from './helpers.mjs';
import {parseYaml} from '../core/yaml.mjs';
import {packCard} from '../adapter/pack.mjs';
import {validateThemeCss, validateThemeEntry} from '../adapter/themes.mjs';

test('YG-THEME-02：adapter/themes.mjs 核心边界校验（令牌、布局、安全 CSS 与非法输入拦截）', () => {
  const parsed = parseYaml(`
# 注释
id: ink-scroll # 行内注释
name: "墨韵书卷"
default: true
base: classic
layout:
  每楼形态: card
  正文美化: true
  对白高亮: true
  首行缩进: false
tokens:
  --ygg-accent: "#b93a28"
  --ygg-dialogue-color: "color-mix(in srgb, #b93a28 58%, var(--ygg-text))"
css: |
  .ygg-prose-host[data-ygg-theme="ink-scroll"] p {
    letter-spacing: 0.03em;
  }
`);
  const validated = validateThemeEntry(parsed);
  assert.equal(validated.id, 'ink-scroll');
  assert.equal(validated.default, true);
  assert.equal(validated.base, 'classic');
  assert.equal(validated.layout.每楼形态, 'card');
  assert.equal(validated.tokens['--ygg-accent'], '#b93a28');
  assert.match(validated.css, /letter-spacing:\s*0\.03em/u);

  assert.equal(validateThemeCss('body { color: red; }').ok, false);
  assert.equal(validateThemeCss('@import "x.css";').ok, false);
  assert.equal(validateThemeCss('.ygg-panel { background: url(https://example.com/a.png); }').ok, false);

  assert.throws(() => validateThemeEntry({id: 'auto', name: '保留字'}), /保留字|不合法/u);
  assert.throws(() => validateThemeEntry({id: 'classic', name: '重名内置'}), /内置主题|重名/u);
  assert.throws(() => validateThemeEntry({id: 'bad-tok', name: '非法令牌', tokens: {'--other-color': '#fff'}}), /令牌/u);
  const existing = new Set(['dup-one']);
  assert.throws(() => validateThemeEntry({id: 'dup-one', name: '重复'}, {existingIds: existing}), /重复/u);
});

test('YG-THEME-02：《三国演义》示范主题校验、打包内嵌与世界书哈希逐字节不变式', async t => {
  const sanguoDir = path.join(project, 'examples', 'three-kingdoms');
  const rawYaml = parseYaml(await fs.readFile(path.join(sanguoDir, 'appearance', 'theme.yaml'), 'utf8'));
  const rawCss = await fs.readFile(path.join(sanguoDir, 'appearance', 'theme.css'), 'utf8');
  const validated = validateThemeEntry({...rawYaml, css: rawCss});
  assert.equal(validated.id, 'sanguo-scroll');
  assert.equal(validated.default, true);
  assert.equal(validated.base, 'classic');
  assert.equal(validateThemeCss(rawCss).ok, true);

  // 1. 带外观目录 prepareOnly 打包
  const outWith = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-sanguo-with-theme-'));
  const outWithout = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-sanguo-no-theme-'));
  const clonedProj = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-sanguo-clone-'));
  t.after(() => fs.rm(outWith, {recursive: true, force: true}));
  t.after(() => fs.rm(outWithout, {recursive: true, force: true}));
  t.after(() => fs.rm(clonedProj, {recursive: true, force: true}));

  const quiet = {write: () => {}};
  const resWith = await packCard({
    projectDir: sanguoDir,
    faceFile: path.join(sanguoDir, 'card.yaml'),
    prepareOnly: true,
    repo: project,
    adapterDir: outWith,
    stdout: quiet,
    stderr: quiet,
  });
  const bundleWith = JSON.parse(await fs.readFile(resWith.bundleFile, 'utf8'));
  const sanguoTheme = bundleWith.themes.find(item => item.id === 'sanguo-scroll');
  assert.ok(sanguoTheme, 'bundle.themes 应包含 sanguo-scroll');
  assert.equal(sanguoTheme.default, true);
  assert.equal(sanguoTheme.source, 'card');
  assert.equal(sanguoTheme.base, 'classic');
  assert.equal(Object.keys(bundleWith.files).some(file => file.includes('appearance') || file.includes('外观')), false, 'bundle.files 不得包含 appearance/外观');

  // 2. 复制三国项目并删去 appearance/ 后再次打包，世界书哈希须逐字节一致
  await fs.cp(sanguoDir, clonedProj, {recursive: true});
  await fs.rm(path.join(clonedProj, 'appearance'), {recursive: true, force: true});
  const resWithout = await packCard({
    projectDir: clonedProj,
    faceFile: path.join(clonedProj, 'card.yaml'),
    prepareOnly: true,
    repo: project,
    adapterDir: outWithout,
    stdout: quiet,
    stderr: quiet,
  });
  const bundleWithout = JSON.parse(await fs.readFile(resWithout.bundleFile, 'utf8'));
  assert.deepEqual(bundleWithout.themes, []);
  assert.equal(resWith.manifest.世界书哈希, resWithout.manifest.世界书哈希, '增删外观目录不得改变世界书哈希');
});
