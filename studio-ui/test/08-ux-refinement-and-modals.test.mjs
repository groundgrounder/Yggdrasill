import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = path.resolve(HERE, '..');

async function loadPureHelpersFromTsx(relPath) {
  const stubPlugin = {
    name: 'stub-ui-deps',
    setup(b) {
      b.onResolve({filter: /^(react|react\/jsx-runtime|lucide-react)$/}, args => ({
        path: args.path,
        namespace: 'stub',
      }));
      b.onResolve({filter: /\/bridge\/context$/}, args => ({
        path: args.path,
        namespace: 'stub',
      }));
      b.onLoad({filter: /.*/, namespace: 'stub'}, () => ({
        contents: `
          export const jsx = () => null;
          export const jsxs = () => null;
          export const Fragment = null;
          export const useState = () => [null, () => {}];
          export const useMemo = fn => fn();
          export const useEffect = () => {};
          export const useCallback = fn => fn;
          export const useRef = () => ({current: null});
          export const useStudioBridge = () => ({});
          export const AlertTriangle = null;
          export const FileArchive = null;
          export const FolderOpen = null;
          export const FolderPlus = null;
          export const Image = null;
          export const Package = null;
          export const PackageOpen = null;
          export const Plus = null;
          export const Save = null;
          export const Trash2 = null;
          export const Upload = null;
          export const X = null;
          export const ChevronDown = null;
          export const ChevronRight = null;
        `,
        loader: 'js',
      }));
    },
  };
  const res = await build({
    entryPoints: [path.join(STUDIO_ROOT, relPath)],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    jsx: 'automatic',
    plugins: [stubPlugin],
  });
  const dataUrl = `data:text/javascript;base64,${Buffer.from(res.outputFiles[0].text, 'utf8').toString('base64')}`;
  return import(dataUrl);
}

test('A2 顶栏左侧合并为单个「打开」下拉菜单，右侧顺序为 快速打开 / Skill 与指南 / 打包角色卡（无独立解包）', async () => {
  const topBar = await fs.readFile(path.join(STUDIO_ROOT, 'src/components/TopBar.tsx'), 'utf8');

  // 左侧单一「打开」菜单含四段：新建项目 / 打开项目目录 / 打开成品卡 / 最近打开
  assert.match(topBar, /<span>打开<\/span>/);
  assert.match(topBar, /<span>新建项目…<\/span>/);
  assert.match(topBar, /<span>打开项目目录…<\/span>/);
  assert.match(topBar, /<span>打开成品卡…<\/span>/);
  assert.match(topBar, /className="dropdown-divider"/);
  assert.match(topBar, /<span>最近打开<\/span>/);
  assert.match(topBar, /暂无最近打开的项目/);

  // 旧的独立左侧按钮文案已移除
  assert.equal(topBar.includes('<span>打开目录</span>'), false, '顶栏不应再保留独立「打开目录」按钮');
  assert.equal(topBar.includes('<span>打开成品卡</span>'), false, '顶栏不应再保留独立「打开成品卡」按钮');
  assert.equal(topBar.includes('<span>最近</span>'), false, '顶栏不应再保留独立「最近」按钮');

  // 右侧：快开 -> 快速打开，新增 Skill 与指南，移除独立解包角色卡
  assert.equal(topBar.includes('<span>快开</span>'), false, '「快开」应改名为「快速打开」');
  assert.equal(topBar.includes('解包角色卡'), false, '顶栏不得保留独立「解包角色卡」按钮');

  const quickIdx = topBar.indexOf('<span>快速打开</span>');
  const kitIdx = topBar.indexOf('<span>Skill 与指南</span>');
  const packIdx = topBar.indexOf('<span>打包角色卡</span>');
  assert.ok(quickIdx > 0 && kitIdx > quickIdx && packIdx > kitIdx, '顶栏右侧按钮顺序须为 快速打开 -> Skill 与指南 -> 打包角色卡');
  assert.ok(
    topBar.includes('一键拉取最新 Yggdrasill 作者 Skill 与作者指南到当前项目目录'),
    'Skill 与指南按钮须包含规范 tooltip',
  );
});

test('A2 欢迎页同步精简，且旧 recent 中 mode=card 条目降级引导至 OpenCardModal', async () => {
  const appSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/App.tsx'), 'utf8');

  // 欢迎页三按钮：新建项目 / 打开项目目录 / 打开成品卡；无独立解包与只读误导文案
  assert.match(appSrc, /<span>新建项目<\/span>/);
  assert.match(appSrc, /<span>打开项目目录<\/span>/);
  assert.match(appSrc, /<span>打开成品卡<\/span>/);
  assert.equal(appSrc.includes('解包成品卡'), false, '欢迎页不得保留独立「解包成品卡」按钮');
  assert.equal(appSrc.includes('只读模式检查'), false, '欢迎页不得保留「以只读模式检查成品卡」误导文案');
  assert.equal(/\bUnpackModal\b/.test(appSrc), false, 'App.tsx 不应再引用旧 UnpackModal');
  assert.ok(appSrc.includes('OpenCardModal'), 'App.tsx 须挂载 OpenCardModal');
  assert.ok(appSrc.includes('NewProjectModal'), 'App.tsx 须挂载 NewProjectModal');
  assert.ok(appSrc.includes('AuthorKitModal'), 'App.tsx 须挂载 AuthorKitModal');

  // 方案 A：旧 recent 中 card 条目不进入只读模式，直接打开 OpenCardModal
  assert.match(
    appSrc,
    /if\s*\(\s*item\.mode\s*===\s*'card'\s*\)\s*\{\s*setOpenCardPath\(item\.path\);\s*return;\s*\}/,
    '旧 recent 中的 card 条目须自动引导打开 OpenCardModal',
  );
  // 解包完成后直接以 directory 模式打开工作区
  assert.match(
    appSrc,
    /bridge\.openWorkspacePath\(outputDir,\s*'directory'\)/,
    'OpenCardModal 解包后须调用 openWorkspacePath(outputDir, "directory")',
  );
});

test('A2 / A3 路径推导与纪年参数校验纯函数：兼容 POSIX 与 Windows 且无 \\\\?\\\\ 前缀', async () => {
  const packHelpers = await loadPureHelpersFromTsx('src/components/PackUnpackModals.tsx');
  const newProjHelpers = await loadPureHelpersFromTsx('src/components/NewProjectModal.tsx');

  // POSIX 路径与大小写后缀
  assert.equal(
    packHelpers.deriveDefaultUnpackDir('/home/author/cards/雾港.json'),
    '/home/author/cards/雾港',
  );
  assert.equal(
    packHelpers.deriveDefaultUnpackDir('/home/author/cards/三国演义.PNG'),
    '/home/author/cards/三国演义',
  );
  // Windows 路径与 \\?\ 逐字前缀剥离
  assert.equal(
    packHelpers.deriveDefaultUnpackDir('C:\\Users\\demo\\cards\\雾港.json'),
    'C:\\Users\\demo\\cards\\雾港',
  );
  assert.equal(
    packHelpers.deriveDefaultUnpackDir('\\\\?\\C:\\Users\\demo\\cards\\三国.png'),
    'C:\\Users\\demo\\cards\\三国',
  );
  assert.equal(
    packHelpers.deriveDefaultUnpackDir('\\\\?\\UNC\\server\\share\\卡.json'),
    '\\\\server\\share\\卡',
  );

  // 新建项目路径拼接
  assert.equal(
    newProjHelpers.joinProjectDir('/home/author/projects/', '新世界书'),
    '/home/author/projects/新世界书',
  );
  assert.equal(
    newProjHelpers.joinProjectDir('D:\\Worldbooks\\', '三国二创'),
    'D:\\Worldbooks\\三国二创',
  );
  assert.equal(
    newProjHelpers.joinProjectDir('/home/author/empty-dir', ''),
    '/home/author/empty-dir',
  );

  // 纪年校验与 cli/init.mjs 对齐
  assert.deepEqual(
    newProjHelpers.validateCalendarDraft({
      prefix: '纪元',
      yearDigits: '4',
      months: '12',
      daysPerMonth: '30',
    }),
    {ok: true, value: {prefix: '纪元', yearDigits: 4, months: 12, daysPerMonth: 30}},
  );
  assert.equal(
    newProjHelpers.validateCalendarDraft({
      prefix: ' 纪元',
      yearDigits: '4',
      months: '12',
      daysPerMonth: '30',
    }).ok,
    false,
  );
  assert.equal(
    newProjHelpers.validateCalendarDraft({
      prefix: '纪元',
      yearDigits: '12',
      months: '12',
      daysPerMonth: '30',
    }).ok,
    false,
  );
  assert.equal(
    newProjHelpers.validateCalendarDraft({
      prefix: '纪元',
      yearDigits: '4',
      months: '100',
      daysPerMonth: '30',
    }).ok,
    false,
  );
});

test('A2 新增下拉动作项与折叠控件满足暗色高对比与 appearance: none 守卫', async () => {
  const css = await fs.readFile(path.join(STUDIO_ROOT, 'src/styles/studio.css'), 'utf8');
  for (const selector of ['.dropdown-action-item', '.modal-collapsible-toggle']) {
    const escaped = selector.replace('.', '\\.');
    const rule = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`));
    assert.ok(rule, `未找到样式规则 ${selector}`);
    assert.match(rule[1], /appearance\s*:\s*none\s*;/, `${selector} 须声明 appearance: none`);
    assert.match(rule[1], /color\s*:\s*var\(--/, `${selector} 须使用主题文字变量`);
  }
  assert.match(css, /\.dropdown-divider\s*\{[\s\S]*?background\s*:\s*var\(--border\)\s*;/);
});
