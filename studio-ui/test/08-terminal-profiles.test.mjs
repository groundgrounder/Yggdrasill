import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {rmSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath, pathToFileURL} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = path.resolve(HERE, '..');
const REPO_ROOT = path.resolve(STUDIO_ROOT, '..');
const PANEL_PATH = path.join(STUDIO_ROOT, 'src', 'components', 'BottomTerminalPanel.tsx');

let cachedPanelModule = null;

function loadEsbuild() {
  const req = createRequire(import.meta.url);
  for (const candidate of [
    path.join(REPO_ROOT, 'node_modules', 'esbuild'),
    path.join(STUDIO_ROOT, 'node_modules', 'esbuild'),
  ]) {
    try {
      return req(candidate);
    } catch {
      // 继续尝试下一个候选位置
    }
  }
  return req('esbuild');
}

async function loadPanelHelpers() {
  if (!cachedPanelModule) {
    cachedPanelModule = (async () => {
      const esbuild = loadEsbuild();
      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-studio-term-profile-test-'));
      process.once('exit', () => {
        try {
          rmSync(tmpDir, {recursive: true, force: true});
        } catch {
          // 忽略退出清理失败
        }
      });
      const outFile = path.join(tmpDir, 'panel-helpers.mjs');
      const stubPlugin = {
        name: 'stub-ui-deps',
        setup(build) {
          build.onResolve({filter: /\.css$/}, args => ({
            path: args.path,
            namespace: 'stub-empty',
          }));
          build.onResolve(
            {filter: /^(react|react\/jsx-runtime|@xterm\/xterm|@xterm\/addon-fit|lucide-react|\.\.\/bridge\/context)$/},
            args => ({
              path: args.path,
              namespace: 'stub-mod',
            }),
          );
          build.onLoad({filter: /.*/, namespace: 'stub-empty'}, () => ({
            contents: '',
            loader: 'js',
          }));
          build.onLoad({filter: /.*/, namespace: 'stub-mod'}, args => {
            if (args.path === 'react/jsx-runtime') {
              return {
                contents: 'export const jsx = () => null; export const jsxs = () => null; export const Fragment = Symbol("Fragment");',
                loader: 'js',
              };
            }
            if (args.path === 'react') {
              return {
                contents: 'export const useEffect = () => {}; export const useRef = v => ({current: v}); export const useState = v => [typeof v === "function" ? v() : v, () => {}];',
                loader: 'js',
              };
            }
            if (args.path === '@xterm/xterm') {
              return {contents: 'export class Terminal {}', loader: 'js'};
            }
            if (args.path === '@xterm/addon-fit') {
              return {contents: 'export class FitAddon {}', loader: 'js'};
            }
            if (args.path === 'lucide-react') {
              return {
                contents: 'const I = () => null; export {I as Copy, I as Pencil, I as Plus, I as RotateCw, I as Settings2, I as Terminal, I as Trash2, I as X};',
                loader: 'js',
              };
            }
            return {
              contents: 'export const useStudioBridge = () => ({});',
              loader: 'js',
            };
          });
        },
      };

      await esbuild.build({
        entryPoints: [PANEL_PATH],
        bundle: true,
        format: 'esm',
        platform: 'neutral',
        target: 'es2022',
        jsx: 'automatic',
        outfile: outFile,
        plugins: [stubPlugin],
      });

      return import(pathToFileURL(outFile).href);
    })();
  }
  return cachedPanelModule;
}

test('A4 parseArgsInput 与 formatArgsInput 支持引号参数、转义与纯 argv 无损往返', async () => {
  const {parseArgsInput, formatArgsInput} = await loadPanelHelpers();

  assert.deepEqual(parseArgsInput(''), []);
  assert.deepEqual(parseArgsInput('   \t  '), []);
  assert.deepEqual(parseArgsInput('--model default --verbose'), ['--model', 'default', '--verbose']);
  assert.deepEqual(
    parseArgsInput(`--prompt "hello world" --dir '/path/with spaces/dir'`),
    ['--prompt', 'hello world', '--dir', '/path/with spaces/dir'],
  );
  assert.deepEqual(
    parseArgsInput('--msg "say \\"hi\\" \\\\ ok"'),
    ['--msg', 'say "hi" \\ ok'],
  );
  assert.deepEqual(
    parseArgsInput('--label="my value" --empty "" --escaped foo\\ bar'),
    ['--label=my value', '--empty', '', '--escaped', 'foo bar'],
  );
  // shell 元字符原样保留为单个 argv 元素，不经 shell 拼接展开
  assert.deepEqual(
    parseArgsInput(`--raw "hello; rm -rf /" '$(whoami)'`),
    ['--raw', 'hello; rm -rf /', '$(whoami)'],
  );

  assert.throws(() => parseArgsInput('--prompt "unclosed'), /引号未闭合/);
  assert.throws(() => parseArgsInput("--prompt 'unclosed"), /引号未闭合/);

  const roundTripCases = [
    [],
    ['--flag', 'simple'],
    ['--prompt', 'hello world', '--note', 'say "hi"', '--empty', '', '--slash', 'a\\b', '--single', "it's ok"],
    ['--raw', 'hello; rm -rf / && echo $(id)'],
  ];
  for (const original of roundTripCases) {
    const formatted = formatArgsInput(original);
    assert.deepEqual(parseArgsInput(formatted), original, `往返应无损：${formatted}`);
  }
});

test('A4 parseEnvInput 与 formatEnvInput 支持多行 KEY=VALUE、注释忽略与错误校验', async () => {
  const {parseEnvInput, formatEnvInput} = await loadPanelHelpers();

  assert.deepEqual(parseEnvInput(''), {env: {}});
  assert.deepEqual(parseEnvInput('\n  # 注释行\n   \n# 另一条注释\n'), {env: {}});

  const parsed = parseEnvInput([
    '# 终端环境配置',
    '  FOO =bar=baz',
    '',
    'GREETING=hello world',
    'EMPTY_VAL=',
  ].join('\n'));
  assert.equal(parsed.error, undefined);
  assert.deepEqual(parsed.env, {
    FOO: 'bar=baz',
    GREETING: 'hello world',
    EMPTY_VAL: '',
  });

  const formatted = formatEnvInput(parsed.env);
  assert.equal(formatted, 'EMPTY_VAL=\nFOO=bar=baz\nGREETING=hello world');
  assert.deepEqual(parseEnvInput(formatted), {env: parsed.env});

  const missingEq = parseEnvInput('GOOD=1\nBROKEN_LINE');
  assert.match(missingEq.error ?? '', /第 2 行/);

  const emptyKey = parseEnvInput('=value');
  assert.match(emptyKey.error ?? '', /第 1 行.*不能为空/);

  const spaceKey = parseEnvInput('BAD KEY=1');
  assert.match(spaceKey.error ?? '', /第 1 行.*非法/);

  const nullVal = parseEnvInput('OK_KEY=bad\0val');
  assert.match(nullVal.error ?? '', /第 1 行.*空字符/);
});

test('M-15 argv 保留 UNC 前缀与 Windows 引号路径尾部反斜杠', async () => {
  const {parseArgsInput, formatArgsInput} = await loadPanelHelpers();
  const unc = String.raw`\\server\share\proj`;
  const uncWithSpaces = '\\\\server\\share\\my files\\';
  const drive = 'D:\\作品\\我的世界书\\';
  assert.deepEqual(parseArgsInput(unc), [unc]);
  assert.deepEqual(parseArgsInput('--dir=' + unc), ['--dir=' + unc]);
  assert.deepEqual(
    parseArgsInput('--dir="' + drive + '" --next "two words" "' + uncWithSpaces + '"'),
    ['--dir=' + drive, '--next', 'two words', uncWithSpaces],
  );
  assert.throws(() => parseArgsInput('"D:\\作品'), /引号未闭合/);
  const args = [drive, uncWithSpaces, "D:\\it's a \\\" path\\", 'a\\b'];
  assert.deepEqual(parseArgsInput(formatArgsInput(args)), args);
});

test('M-13 终端池单一常驻挂载且隔离全局快捷键', async () => {
  const [app, css, panel] = await Promise.all([
    fs.readFile(path.join(STUDIO_ROOT, 'src/App.tsx'), 'utf8'),
    fs.readFile(path.join(STUDIO_ROOT, 'src/styles/studio.css'), 'utf8'),
    fs.readFile(PANEL_PATH, 'utf8'),
  ]);
  assert.equal([...app.matchAll(/<TerminalSessionPool\b/g)].length, 1);
  assert.match(app, /<TerminalSessionPool[\s\S]*?sessions=\{terminalSessions\}[\s\S]*?activeTerminalByRegion=\{activeTerminalByRegion\}[\s\S]*?hostElements=\{terminalHosts\}/);
  assert.match(app, /handleCollapseDockRegion/);
  assert.match(css, /\.studio-terminal-slot\[hidden\]\s*\{\s*display:\s*none;/);
  assert.match(css, /\.dock-terminal-host\[hidden\]\s*\{\s*display:\s*none;/);
  assert.match(app, /target instanceof HTMLElement && target\.closest\('\.xterm, \.xterm-mount'\)[\s\S]*?if \(!\(isMac && event\.metaKey && !event\.ctrlKey\)\) return;/);
  assert.match(panel, /managerRef\.current\?\.setTheme\(theme\);[\s\S]*?\[theme\]/);
  assert.match(panel, /if \(isVisible && \(parentChanged \|\| prevRegion !== targetRegion\)\) \{\s*record\.scheduleFit\(\);\s*\}/);
});

test('M-15 终端复制粘贴、退出、调整尺寸与配置档弹窗具备守卫', async () => {
  const [panel, modal] = await Promise.all([
    fs.readFile(PANEL_PATH, 'utf8'),
    fs.readFile(path.join(STUDIO_ROOT, 'src/components/TerminalProfileModal.tsx'), 'utf8'),
  ]);
  assert.match(panel, /if \(!this\.deps\.platform\.startsWith\('Mac'\) && term\.attachCustomKeyEventHandler\) \{\s*term\.attachCustomKeyEventHandler/);
  assert.match(panel, /if \(key === 'v'\) return false/);
  assert.match(panel, /if \(!term\.hasSelection\?\.\(\)\) return !event\.shiftKey/);
  assert.match(panel, /navigator\.clipboard\.writeText\(selection\)\.then\(clearSelection\)/);
  assert.match(panel, /term\.clearSelection\?\.\(\)/);
  assert.match(panel, /onExit\(spawned\.id, code => \{\s*sessionId = null;/);
  for (const request of ['write', 'resize', 'kill']) {
    assert.match(panel, new RegExp('termBridge\\.' + request + '\\([^\\n]*\\)\\.catch\\(\\(\\) => undefined\\)'));
  }
  assert.match(panel, /mount\.clientWidth === 0 \|\| mount\.clientHeight === 0/);
  assert.match(panel, /term\.cols === lastCols && term\.rows === lastRows/);
  assert.match(panel, /try \{\s*fitAddon\.fit\(\);\s*\} catch/);
  assert.match(panel, /requestAnimationFrame/);
  assert.match(panel, /setTimeout\(scheduleFit, 80\)/);
  assert.match(modal, /const closeProfileModal = \(\) => \{\s*if \(savingProfiles\) return;/);
  assert.match(modal, /if \(savingProfiles\) return;[\s\S]*?event\.key !== 'Escape'[\s\S]*?closeProfileModal\(\);/);
});

test('A4 终端配置档模块仅内置 Shell、清除旧预设/DSH 文案并具备完整编辑与记忆守卫', async () => {
  const {FALLBACK_PROFILES, TERMINAL_PROFILE_STORAGE_KEY} = await loadPanelHelpers();

  assert.equal(TERMINAL_PROFILE_STORAGE_KEY, 'ygg-studio:terminal-profile-id');
  assert.equal(FALLBACK_PROFILES.length, 1, 'FALLBACK_PROFILES 仅允许包含 1 项内置 Shell');
  assert.equal(FALLBACK_PROFILES[0].id, 'shell');
  assert.equal(FALLBACK_PROFILES[0].name, 'Shell');
  assert.equal(FALLBACK_PROFILES[0].command, '');
  assert.equal(FALLBACK_PROFILES[0].builtin, true);

  const [panelSrc, modalSrc, utilSrc] = await Promise.all([
    fs.readFile(PANEL_PATH, 'utf8'),
    fs.readFile(path.join(STUDIO_ROOT, 'src/components/TerminalProfileModal.tsx'), 'utf8'),
    fs.readFile(path.join(STUDIO_ROOT, 'src/utils/terminalProfiles.ts'), 'utf8'),
  ]);
  const combined = `${panelSrc}\n${modalSrc}\n${utilSrc}`;
  assert.equal(combined.includes('Claude Code'), false, '终端配置档模块不得硬编码 Claude Code 预设');
  assert.equal(combined.includes('Codex'), false, '终端配置档模块不得硬编码 Codex 预设');
  assert.equal(/\bDSH\b/.test(combined), false, '终端配置档模块不得保留过时的 DSH 预设或文案');
  assert.ok(modalSrc.includes('系统登录 Shell（自动加载登录 PATH 与环境）'), '内置 Shell 须清晰标注登录环境说明');
  assert.ok(utilSrc.includes('storage?.getItem(TERMINAL_PROFILE_STORAGE_KEY)'), '须从 localStorage 读取上次选中配置档');
  assert.ok(utilSrc.includes('storage?.setItem(TERMINAL_PROFILE_STORAGE_KEY'), '须向 localStorage 记住选中配置档');
  assert.ok(modalSrc.includes('编辑自定义配置档'), '配置档弹窗须支持原地切换为编辑态');
  assert.ok(modalSrc.includes('取消编辑'), '配置档弹窗须支持取消编辑');
  assert.ok(modalSrc.includes('自定义环境变量'), '配置档表单须包含自定义环境变量输入');
  assert.ok(modalSrc.includes('工作目录'), '配置档表单须包含工作目录输入');
});
