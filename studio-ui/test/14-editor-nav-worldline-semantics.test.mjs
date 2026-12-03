import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {EditorState} from '@codemirror/state';
import {history, undo, redo} from '@codemirror/commands';
import {
  EDITOR_WORD_WRAP_STORAGE_KEY,
  EditorSessionCache,
  makeEditorSessionKey,
  readEditorWordWrap,
  resolveNextDiagnosticLine,
  writeEditorWordWrap,
} from '../src/utils/editorSessionCache.ts';
import {
  buildQuickOpenCandidates,
  searchQuickOpenCandidates,
  tokenizeQuickOpenQuery,
} from '../src/utils/quickOpenSearch.ts';
import {
  extractWorldlineIds,
  filterEventsByQuery,
  filterGroupsByQuery,
} from '../src/utils/worldlineOptions.ts';
import {
  formatDiagnosticPromptForTerminal,
  formatDiagnosticsForAgent,
  groupDiagnostics,
} from '../src/utils/diagnosticsTools.ts';
import {
  buildStudioSymbolIndex,
  computeYamlCompletions,
  resolveReferenceAtPosition,
} from '../src/utils/yamlSemantics.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = path.resolve(HERE, '..');

async function loadTerminalPoolModule() {
  const stubPlugin = {
    name: 'stub-xterm-for-write-test',
    setup(b) {
      b.onResolve({filter: /\.css$/}, args => ({path: args.path, namespace: 'stub-css'}));
      b.onResolve(
        {filter: /^(react|react\/jsx-runtime|@xterm\/xterm|@xterm\/addon-fit|lucide-react|\.\.\/bridge\/context|\.\/TerminalProfileModal)$/},
        args => ({path: args.path, namespace: 'stub-mod'}),
      );
      b.onLoad({filter: /.*/, namespace: 'stub-css'}, () => ({contents: '', loader: 'js'}));
      b.onLoad({filter: /.*/, namespace: 'stub-mod'}, args => {
        if (args.path === 'react/jsx-runtime') {
          return {
            contents: 'export const jsx = () => null; export const jsxs = () => null; export const Fragment = null;',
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
            contents: 'const I = () => null; export {I as Copy, I as RotateCw, I as Settings2, I as Terminal, I as X};',
            loader: 'js',
          };
        }
        if (args.path === './TerminalProfileModal') {
          return {contents: 'export const TerminalProfileModal = () => null;', loader: 'js'};
        }
        return {contents: 'export const useStudioBridge = () => ({});', loader: 'js'};
      });
    },
  };

  const res = await build({
    entryPoints: [path.join(STUDIO_ROOT, 'src', 'components', 'BottomTerminalPanel.tsx')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'es2022',
    jsx: 'automatic',
    plugins: [stubPlugin],
  });
  const url = `data:text/javascript;base64,${Buffer.from(res.outputFiles[0].text, 'utf8').toString('base64')}`;
  return import(url);
}

function createMockDomNode(name, size = {width: 800, height: 220}) {
  const children = [];
  const viewport = {scrollTop: 0, scrollHeight: 400, clientHeight: size.height};
  const node = {
    name,
    className: '',
    hidden: false,
    clientWidth: size.width,
    clientHeight: size.height,
    parentElement: null,
    dataset: {},
    children,
    appendChild(child) {
      if (child.parentElement) {
        const idx = child.parentElement.children.indexOf(child);
        if (idx !== -1) child.parentElement.children.splice(idx, 1);
      }
      child.parentElement = node;
      children.push(child);
      return child;
    },
    remove() {
      if (node.parentElement) {
        const idx = node.parentElement.children.indexOf(node);
        if (idx !== -1) node.parentElement.children.splice(idx, 1);
        node.parentElement = null;
      }
    },
    querySelector(sel) {
      return sel === '.xterm-viewport' ? viewport : null;
    },
  };
  return node;
}

function makeFixtureSnapshot() {
  return {
    事件: [
      {
        事件ID: '桃园结义',
        文件: '历史/事件/桃园结义/事件.txt',
        事件标题: '桃园结义',
        主类型: '结交',
        标签: ['结义', '开篇'],
        分支: [
          {分支ID: '结义', 默认: true},
          {分支ID: '失约', 默认: false},
        ],
      },
      {
        事件ID: '庄上聚议',
        文件: '历史/事件/庄上聚议/事件.txt',
        事件标题: '张飞庄后聚议',
        主类型: '筹谋',
        标签: ['结义'],
        分支: [{分支ID: '成议', 默认: true}],
      },
      {
        事件ID: '黄巾举事',
        文件: '历史/事件/黄巾举事/事件.txt',
        事件标题: '张角举事',
        主类型: '战事',
        标签: ['黄巾'],
        分支: [],
      },
    ],
    角色组: [
      {
        角色组ID: '刘备',
        文件: '角色/刘备/角色组.yaml',
        显示名: '刘备',
        别名: ['玄德', '刘皇叔'],
        分类: '结义兄弟',
        档案: [
          {
            档案ID: '刘备·白身期',
            目录: '角色/刘备/档案/刘备·白身期',
            文档: {基本信息: {文件: '角色/刘备/档案/刘备·白身期/基本信息.txt', 原文: ''}},
          },
          {
            档案ID: '刘备·结义起兵期',
            目录: '角色/刘备/档案/刘备·结义起兵期',
            文档: {},
          },
        ],
      },
      {
        角色组ID: '关羽',
        文件: '角色/关羽/角色组.yaml',
        显示名: '关羽',
        别名: ['云长'],
        分类: '结义兄弟',
        档案: [],
      },
      {
        角色组ID: '张飞',
        文件: '角色/张飞/角色组.yaml',
        显示名: '张飞',
        别名: ['翼德'],
        分类: '结义兄弟',
        档案: [],
      },
    ],
    事件串: [
      {
        事件串ID: '榜文聚义',
        文件: '历史/事件串/榜文聚义.yaml',
        概述: '幽州榜文招军与桃园三结义主线',
        事件: ['庄上聚议', '桃园结义'],
      },
    ],
    条目库: {
      地点: {数量: 3, 标识: ['桃园', '涿县', '中山']},
      势力: {数量: 1, 标识: ['汉室']},
      装备: {数量: 1, 标识: ['青龙偃月刀']},
    },
  };
}

function makeFixtureFiles() {
  return [
    {path: '世界书/历史/事件/桃园结义/事件.txt', name: '事件.txt', group: '事件', size: 120, readonly: false},
    {path: '世界书/历史/事件/庄上聚议/事件.txt', name: '事件.txt', group: '事件', size: 120, readonly: false},
    {path: '世界书/历史/事件/黄巾举事/事件.txt', name: '事件.txt', group: '事件', size: 120, readonly: false},
    {path: '世界书/历史/事件串/榜文聚义.yaml', name: '榜文聚义.yaml', group: '事件串', size: 90, readonly: false},
    {path: '世界书/角色/刘备/角色组.yaml', name: '角色组.yaml', group: '角色', size: 200, readonly: false},
    {path: '世界书/角色/刘备/档案/刘备·白身期/基本信息.txt', name: '基本信息.txt', group: '角色', size: 100, readonly: false},
    {path: '世界书/角色/关羽/角色组.yaml', name: '角色组.yaml', group: '角色', size: 180, readonly: false},
    {path: '世界书/角色/张飞/角色组.yaml', name: '角色组.yaml', group: '角色', size: 180, readonly: false},
    {path: '世界书/地点/桃园.txt', name: '桃园.txt', group: '条目', size: 80, readonly: false},
    {path: '世界书/地点/涿县.txt', name: '涿县.txt', group: '条目', size: 80, readonly: false},
    {path: '世界书/地点/中山/中山.txt', name: '中山.txt', group: '条目', size: 80, readonly: false},
    {path: '世界书/势力/汉室.txt', name: '汉室.txt', group: '条目', size: 80, readonly: false},
    {path: '世界书/装备/兵器/青龙偃月刀.txt', name: '青龙偃月刀.txt', group: '条目', size: 80, readonly: false},
  ];
}

// =========================================================================
// A2: 编辑器切签保活、软换行、Ctrl+P 语义导航与多世界线选择器
// =========================================================================

test('A2-1 editorSessionCache 切签保活（完整保留 CodeMirror 撤销/重做历史与滚动位）及多工作区隔离释放', () => {
  const cache = new EditorSessionCache();
  assert.equal(makeEditorSessionKey('dir:/a', '世界书/a.txt'), 'dir:/a::世界书/a.txt');

  // 真实 CodeMirror EditorState：输入两步编辑后存入缓存
  let stateA = EditorState.create({
    doc: '事件ID: 桃园结义\n',
    extensions: [history()],
  });
  stateA = stateA.update({changes: {from: stateA.doc.length, insert: '主类型: 结交\n'}}).state;
  stateA = stateA.update({changes: {from: stateA.doc.length, insert: '地点:\n  - 桃园\n'}}).state;

  cache.set('ws:one', '世界书/历史/事件/桃园结义/事件.txt', {
    state: stateA,
    scrollTop: 320,
    scrollLeft: 12,
    lastJumpSeq: 2,
  });

  // 同路径在不同工作区完全隔离，绝不串改
  assert.equal(cache.has('ws:two', '世界书/历史/事件/桃园结义/事件.txt'), false);

  // 模拟切去其他文件再切回：从缓存取出并执行真实 undo/redo 验证撤销栈完好
  const restored = cache.get('ws:one', '世界书/历史/事件/桃园结义/事件.txt');
  assert.ok(restored);
  assert.equal(restored.scrollTop, 320);
  assert.equal(restored.scrollLeft, 12);
  assert.equal(restored.lastJumpSeq, 2);

  let current = restored.state;
  const dispatch = tr => {
    current = tr.state;
  };
  assert.equal(undo({state: current, dispatch}), true, '切回后应可执行撤销');
  assert.equal(current.doc.toString().includes('地点:'), false);
  assert.equal(redo({state: current, dispatch}), true, '切回后应可执行重做');
  assert.equal(current.doc.toString().includes('地点:'), true);

  // 外部强制重载检测：当缓存 doc 与磁盘最新 content 不一致时可精准识别并同步
  const externalContent = '事件ID: 桃园结义\n事件概要: 磁盘最新内容\n';
  assert.notEqual(current.doc.toString(), externalContent);
  const synced = current.update({
    changes: {from: 0, to: current.doc.length, insert: externalContent},
  }).state;
  assert.equal(synced.doc.toString(), externalContent);

  // 单标签关闭、批量关闭与切换工作区精准释放
  cache.set('ws:one', '世界书/b.txt', {state: stateA, scrollTop: 10, scrollLeft: 0});
  cache.set('ws:one', '世界书/c.txt', {state: stateA, scrollTop: 20, scrollLeft: 0});
  cache.set('ws:two', '世界书/a.txt', {state: stateA, scrollTop: 50, scrollLeft: 0});
  assert.equal(cache.size(), 4);

  assert.equal(cache.delete('ws:one', '世界书/b.txt'), true);
  assert.equal(cache.deletePaths('ws:one', ['世界书/c.txt', '世界书/not-exist.txt']), 1);
  assert.equal(cache.size(), 2);

  assert.equal(cache.clearWorkspace('ws:one'), 1);
  assert.equal(cache.has('ws:one', '世界书/历史/事件/桃园结义/事件.txt'), false);
  assert.equal(cache.has('ws:two', '世界书/a.txt'), true, '清理 ws:one 不得影响 ws:two');

  cache.clearAll();
  assert.equal(cache.size(), 0);
});

test('A2-2 软换行偏好读写容错、诊断步进循环与 YamlEditor 接入守卫', async () => {
  // 默认开启，坏值/异常存储安全降级为 true
  assert.equal(readEditorWordWrap(null), true);
  assert.equal(readEditorWordWrap({getItem: () => null}), true);
  assert.equal(readEditorWordWrap({getItem: () => 'corrupt-value'}), true);
  assert.equal(readEditorWordWrap({getItem: () => { throw new Error('blocked'); }}), true);

  const store = new Map();
  const mockStorage = {
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  };
  writeEditorWordWrap(mockStorage, false);
  assert.equal(store.get(EDITOR_WORD_WRAP_STORAGE_KEY), 'false');
  assert.equal(readEditorWordWrap(mockStorage), false);
  writeEditorWordWrap(mockStorage, true);
  assert.equal(readEditorWordWrap(mockStorage), true);

  // 写入异常不抛错
  assert.doesNotThrow(() => {
    writeEditorWordWrap({setItem: () => { throw new Error('quota'); }}, false);
  });

  // 诊断行号步进（按行号排序、去重、首尾循环）
  const lines = [24, 5, 12, 12];
  assert.equal(resolveNextDiagnosticLine(lines, 1, 'next'), 5);
  assert.equal(resolveNextDiagnosticLine(lines, 5, 'next'), 12);
  assert.equal(resolveNextDiagnosticLine(lines, 24, 'next'), 5, '末条向后应循环回到首条');
  assert.equal(resolveNextDiagnosticLine(lines, 5, 'prev'), 24, '首条向前应循环回到末条');
  assert.equal(resolveNextDiagnosticLine(lines, 20, 'prev'), 12);
  assert.equal(resolveNextDiagnosticLine([], 1, 'next'), null);

  // YamlEditor 与 App 源码接入守卫
  const [editorSrc, appSrc] = await Promise.all([
    fs.readFile(path.join(STUDIO_ROOT, 'src/components/YamlEditor.tsx'), 'utf8'),
    fs.readFile(path.join(STUDIO_ROOT, 'src/App.tsx'), 'utf8'),
  ]);
  assert.match(editorSrc, /const wrapCompartment = new Compartment\(\)/);
  assert.match(editorSrc, /EditorView\.lineWrapping/);
  assert.match(editorSrc, /aria-pressed=\{wordWrap\}/);
  assert.match(editorSrc, /data-diag-stepper="true"/);
  assert.match(editorSrc, /effectiveCache\.get\(workspaceKey,\s*path\)/);
  assert.match(appSrc, /editorSessionCacheRef\.current\.clearAll\(\)/);
  assert.match(appSrc, /editorSessionCacheRef\.current\.delete\(workspaceKeyRef\.current,\s*closing\.path\)/);
  assert.match(appSrc, /editorSessionCacheRef\.current\.deletePaths\(workspaceKeyRef\.current,\s*res\.closedFilePaths\)/);
});

test('A2-3 Ctrl+P 快速打开多词分词匹配、排序质量与 viewSnapshot 语义直达', async () => {
  assert.deepEqual(tokenizeQuickOpenQuery('  桃园   事件  桃园 '), ['桃园', '事件']);

  const snapshot = makeFixtureSnapshot();
  const files = makeFixtureFiles();
  const all = buildQuickOpenCandidates(files, snapshot);

  // 1. 多词匹配：`桃园 事件` 精准命中 桃园结义 事件.txt
  const multiHits = searchQuickOpenCandidates(all, '桃园 事件');
  assert.ok(multiHits.length >= 1);
  assert.ok(
    multiHits.some(item => item.targetPath === '世界书/历史/事件/桃园结义/事件.txt'),
    '多词查询「桃园 事件」应命中 世界书/历史/事件/桃园结义/事件.txt',
  );
  assert.equal(
    multiHits[0].targetPath,
    '世界书/历史/事件/桃园结义/事件.txt',
    '标题前缀命中的事件应排在首位',
  );

  // 2. 角色组别名直达：输入 `玄德` 或 `云长` 直接打开对应 角色组.yaml
  const aliasHits = searchQuickOpenCandidates(all, '玄德');
  assert.ok(aliasHits.some(item => item.kind === 'group' && item.targetPath === '世界书/角色/刘备/角色组.yaml'));

  // 3. 事件标题/标签直达：输入 `张飞 聚议` 命中 庄上聚议
  const titleHits = searchQuickOpenCandidates(all, '张飞 聚议');
  assert.ok(titleHits.some(item => item.kind === 'event' && item.targetPath === '世界书/历史/事件/庄上聚议/事件.txt'));

  // 4. 事件串概述直达：输入 `幽州 主线` 命中 榜文聚义.yaml
  const chainHits = searchQuickOpenCandidates(all, '幽州 主线');
  assert.ok(chainHits.some(item => item.kind === 'chain' && item.targetPath === '世界书/历史/事件串/榜文聚义.yaml'));

  // 5. 标题前缀 > 标题包含 > 路径命中排序
  const rankCandidates = [
    {kind: 'file', id: 'f1', label: '其他.txt', sub: '世界书/a/桃园/其他.txt', badge: '文件', targetPath: '世界书/a/桃园/其他.txt', searchTitle: '其他.txt', searchSecondary: '世界书/a/桃园/其他.txt'},
    {kind: 'file', id: 'f2', label: '大桃园记.txt', sub: '世界书/大桃园记.txt', badge: '文件', targetPath: '世界书/大桃园记.txt', searchTitle: '大桃园记.txt', searchSecondary: '世界书/大桃园记.txt'},
    {kind: 'file', id: 'f3', label: '桃园.txt', sub: '世界书/地点/桃园.txt', badge: '文件', targetPath: '世界书/地点/桃园.txt', searchTitle: '桃园.txt', searchSecondary: '世界书/地点/桃园.txt'},
  ];
  const ranked = searchQuickOpenCandidates(rankCandidates, '桃园');
  assert.deepEqual(ranked.map(r => r.id), ['f3', 'f2', 'f1']);

  // 6. 大项目 700+ 文件支持 60 条上限不截断过早
  const bigFiles = Array.from({length: 120}, (_, idx) => ({
    path: `世界书/历史/事件/测试事件${idx}/事件.txt`,
    name: '事件.txt',
    group: '事件',
    size: 10,
    readonly: false,
  }));
  const bigRes = searchQuickOpenCandidates(buildQuickOpenCandidates(bigFiles, null), '测试事件');
  assert.equal(bigRes.length, 60);

  // QuickOpenModal 源码守卫：支持 scrollIntoView({block: 'nearest'}) 与 snapshot 接入
  const modalSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/components/QuickOpenModal.tsx'), 'utf8');
  assert.match(modalSrc, /scrollIntoView\(\{block:\s*'nearest'\}\)/);
  assert.match(modalSrc, /buildQuickOpenCandidates\(files,\s*snapshot\)/);
});

test('A2-4 extractWorldlineIds 精确匹配与 WhatIf/ContextPreview 多世界线及搜索过滤选择器', async () => {
  const sampleFiles = [
    {path: '世界书/历史/世界线/赤壁胜.yaml'},
    {path: '历史/世界线/官渡败.yaml'},
    {path: '世界书/历史/世界线/赤壁胜.yaml'}, // 重复去重
    {path: '世界书/历史/世界线/子目录/不应匹配.yaml'},
    {path: '世界书/历史/世界线/说明.txt'},
    {path: '世界书/历史/开局方案/正史.yaml'},
  ];
  assert.deepEqual(extractWorldlineIds(sampleFiles), ['官渡败', '赤壁胜']);
  assert.deepEqual(extractWorldlineIds([]), []);

  const snapshot = makeFixtureSnapshot();
  assert.deepEqual(
    filterEventsByQuery(snapshot.事件, '结义').map(e => e.事件ID),
    ['桃园结义', '庄上聚议'],
  );
  assert.deepEqual(
    filterGroupsByQuery(snapshot.角色组, '云长').map(g => g.角色组ID),
    ['关羽'],
  );

  // WhatIfView & ContextPreviewView 透传 世界线、重置清空 worldline、紧凑搜索选择器守卫
  const [whatIfSrc, ctxSrc] = await Promise.all([
    fs.readFile(path.join(STUDIO_ROOT, 'src/components/views/WhatIfView.tsx'), 'utf8'),
    fs.readFile(path.join(STUDIO_ROOT, 'src/components/views/ContextPreviewView.tsx'), 'utf8'),
  ]);
  assert.match(whatIfSrc, /\.\.\.\(worldline \? \{世界线: worldline\} : \{\}\)/);
  assert.match(whatIfSrc, /setWorldline\(''\)/);
  assert.match(whatIfSrc, /data-whatif-filter="exclude"/);
  assert.match(whatIfSrc, /data-whatif-filter="group"/);
  assert.match(whatIfSrc, /data-whatif-filter="branch"/);

  assert.match(ctxSrc, /\.\.\.\(worldline \? \{世界线: worldline\} : \{\}\)/);
  assert.match(ctxSrc, /setWorldline\(''\)/);
  assert.match(ctxSrc, /data-present-selected="true"/);
  assert.match(ctxSrc, /data-context-present-filter="true"/);
  assert.match(ctxSrc, /compact-role-picker-list/);
});

// =========================================================================
// A3: 诊断分组、发往终端与 YAML 语义跳转/补全
// =========================================================================

test('A3-1 诊断按文件/按规则分组、formatDiagnosticsForAgent 截断摘要与 Web 隐藏发往终端守卫', async () => {
  const issues = [
    {级别: '提示', 规则: '标签建议', 文件: '历史/事件/A/事件.txt', 行号: 4, 说明: '建议补充标签'},
    {级别: '错误', 规则: '引用缺失', 文件: '历史/事件/B/事件.txt', 行号: 12, 说明: '未找到角色组 未知人'},
    {级别: '错误', 规则: '引用缺失', 文件: '历史/事件/A/事件.txt', 行号: 8, 说明: '未找到地点 未知地'},
    {级别: '提示', 规则: '格式建议', 文件: '历史/事件/B/事件.txt', 行号: 20, 说明: '字段顺序可优化'},
  ];

  const byFile = groupDiagnostics(issues, 'file');
  assert.equal(byFile.length, 2);
  assert.equal(byFile[0].errorCount, 1);
  assert.equal(byFile[0].hintCount, 1);
  assert.equal(byFile[0].issues.length, 2);

  const byRule = groupDiagnostics(issues, 'rule');
  assert.equal(byRule[0].key, '引用缺失', '错误数最多的规则应排在首位');
  assert.equal(byRule[0].errorCount, 2);
  assert.equal(byRule[0].hintCount, 0);

  // 超过 30 条自动摘要截断并标注总数
  const manyIssues = Array.from({length: 37}, (_, idx) => ({
    级别: idx % 3 === 0 ? '错误' : '提示',
    规则: `规则${idx}`,
    文件: `历史/事件/E${idx}/事件.txt`,
    行号: idx + 1,
    说明: `说明 ${idx}`,
  }));
  const formatted = formatDiagnosticsForAgent(manyIssues, '全部');
  assert.match(formatted, /共 37 条/);
  assert.match(formatted, /\.\.\. 其余 7 条已省略（总计 37 条）/);
  const bulletLines = formatted.split('\n').filter(line => line.startsWith('- '));
  assert.equal(bulletLines.length, 30);

  // 发往终端文本无换行/回车，防止误执行破坏性命令
  const termPayload = formatDiagnosticPromptForTerminal(formatted);
  assert.equal(termPayload.startsWith('# '), true);
  assert.equal(/[\r\n]/.test(termPayload), false);

  // RightSidebar 守卫：Web 模式（canTerminal=false）隐藏发往终端按钮，保留复制诊断与分组
  const rightSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/components/RightSidebar.tsx'), 'utf8');
  assert.match(rightSrc, /canTerminal && onSendToTerminal/);
  assert.match(rightSrc, /data-diag-action="copy"/);
  assert.match(rightSrc, /data-diag-action="send-terminal"/);
  assert.match(rightSrc, /按文件/);
  assert.match(rightSrc, /按规则/);
});

test('A3-2 TerminalPoolManager.writeToSession 精准写入活终端且已退出/不存在安全返回 false', async () => {
  const {TerminalPoolManager} = await loadTerminalPoolModule();

  let ptySeq = 0;
  const spawns = [];
  const writes = [];
  const kills = [];
  const exitHandlers = new Map();

  const mockTermBridge = {
    async spawn(opts) {
      const id = `pty-${++ptySeq}`;
      spawns.push({id, ...opts});
      return {id};
    },
    async write(sessionId, data) {
      writes.push({sessionId, data});
    },
    async resize() {},
    async kill(sessionId) {
      kills.push(sessionId);
    },
    onData() {
      return () => {};
    },
    onExit(sessionId, handler) {
      exitHandlers.set(sessionId, handler);
      return () => exitHandlers.delete(sessionId);
    },
  };

  const parking = createMockDomNode('parking', {width: 0, height: 0});
  const hosts = {
    left: createMockDomNode('left'),
    right: createMockDomNode('right'),
    bottom: createMockDomNode('bottom'),
  };

  const manager = new TerminalPoolManager({
    termBridge: mockTermBridge,
    parking,
    theme: 'dark',
    onStatusChange: () => {},
    onNotify: () => {},
    deps: {
      createContainer: () => createMockDomNode('terminal-container'),
      createTerm: () => ({
        cols: 80,
        rows: 24,
        options: {},
        loadAddon() {},
        open() {},
        write() {},
        writeln() {},
        onData() { return {dispose() {}}; },
        attachCustomKeyEventHandler() {},
        dispose() {},
      }),
      createFitAddon: () => ({fit() {}}),
      createResizeObserver: () => ({observe() {}, disconnect() {}}),
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
      setTimeout: () => 1,
      clearTimeout: () => {},
      platform: 'Linux',
    },
  });

  const sessions = [
    {id: 't1', profileId: 'shell', title: 'Shell', status: 'starting', nonce: 0},
    {id: 't2', profileId: 'agent', title: 'Agent', status: 'starting', nonce: 0},
  ];
  manager.sync(sessions, {left: null, right: 't2', bottom: 't1'}, hosts);
  await Promise.resolve();

  assert.equal(spawns.length, 2);
  assert.equal(manager.isSessionConnected('t1'), true);
  assert.equal(manager.isSessionConnected('t2'), true);

  // 精准写入 t2 对应 pty-2，不重启 PTY
  const ok = await manager.writeToSession('t2', '# diagnostic payload');
  assert.equal(ok, true);
  assert.deepEqual(writes, [{sessionId: 'pty-2', data: '# diagnostic payload'}]);
  assert.equal(spawns.length, 2, '写入终端不得触发重新 spawn');
  assert.equal(kills.length, 0);

  // 不存在的终端安全返回 false
  assert.equal(await manager.writeToSession('t-missing', 'hello'), false);

  // 模拟 t2 退出：再次写入安全返回 false 且不写入
  exitHandlers.get('pty-2')(0);
  assert.equal(manager.isSessionConnected('t2'), false);
  assert.equal(await manager.writeToSession('t2', 'after-exit'), false);
  assert.equal(writes.length, 1);

  manager.disposeAll();
});

test('A3-3 yamlSemantics 符号表构建、引用解析跳转与上下文相关轻量补全', async () => {
  const snapshot = makeFixtureSnapshot();
  const files = makeFixtureFiles();
  const index = buildStudioSymbolIndex(snapshot, files);

  assert.equal(index.groups.length, 3);
  assert.equal(index.events.length, 3);
  assert.equal(index.chains.length, 1);
  assert.equal(index.profiles.length, 2);
  assert.equal(index.entriesByCategory.get('地点')?.length, 3);

  // 1. 各类 YAML 引用解析与跳转目标定位
  const evLine = '    事件ID: 桃园结义';
  const evRef = resolveReferenceAtPosition(evLine, evLine.indexOf('桃园结义') + 1, index);
  assert.ok(evRef);
  assert.equal(evRef.kind, 'event');
  assert.equal(evRef.targetPath, '世界书/历史/事件/桃园结义/事件.txt');

  // 光标在键名上不误触发跳转
  assert.equal(resolveReferenceAtPosition(evLine, evLine.indexOf('事件ID') + 1, index), null);

  // 角色列表项与行内数组地点
  const roleLine = '  - 刘备';
  const roleRef = resolveReferenceAtPosition(roleLine, roleLine.indexOf('刘备') + 1, index);
  assert.equal(roleRef?.kind, 'group');
  assert.equal(roleRef?.targetPath, '世界书/角色/刘备/角色组.yaml');

  const locLine = '地点: [桃园, 中山]';
  const locRef = resolveReferenceAtPosition(locLine, locLine.indexOf('中山') + 1, index);
  assert.equal(locRef?.kind, 'entry');
  assert.equal(locRef?.targetPath, '世界书/地点/中山/中山.txt');

  // 装备深层嵌套目录条目
  const equipLine = '装备: 青龙偃月刀';
  const equipRef = resolveReferenceAtPosition(equipLine, equipLine.indexOf('青龙偃月刀') + 2, index);
  assert.equal(equipRef?.kind, 'entry');
  assert.equal(equipRef?.targetPath, '世界书/装备/兵器/青龙偃月刀.txt');

  // 前置档案引用（含中点符号 `·`）
  const profileLine = '    前置档案: 刘备·白身期';
  const profileRef = resolveReferenceAtPosition(profileLine, profileLine.indexOf('白身期'), index);
  assert.equal(profileRef?.kind, 'profile');
  assert.equal(profileRef?.targetPath, '世界书/角色/刘备/档案/刘备·白身期/基本信息.txt');

  // 事件串引用
  const chainLine = '事件串ID: 榜文聚义';
  const chainRef = resolveReferenceAtPosition(chainLine, chainLine.indexOf('榜文聚义') + 1, index);
  assert.equal(chainRef?.kind, 'chain');
  assert.equal(chainRef?.targetPath, '世界书/历史/事件串/榜文聚义.yaml');

  // 变化路径点号引用 `角色.刘备.关系.关羽`
  const pathLine = '      - 路径: 角色.刘备.关系.关羽';
  const pathRef = resolveReferenceAtPosition(pathLine, pathLine.indexOf('关羽') + 1, index);
  assert.equal(pathRef?.kind, 'group');
  assert.equal(pathRef?.targetPath, '世界书/角色/关羽/角色组.yaml');

  // 注释中不触发跳转
  const commentLine = '事件ID: 未知 # 桃园结义';
  assert.equal(resolveReferenceAtPosition(commentLine, commentLine.indexOf('桃园结义') + 1, index), null);

  // 2. 上下文相关轻量补全（避免噪音）
  const eventCompletions = computeYamlCompletions('    事件ID: 桃', index);
  assert.equal(eventCompletions.length, 1);
  assert.equal(eventCompletions[0].label, '桃园结义');

  const groupListCompletions = computeYamlCompletions('  - 玄', index, ['核心参与者:']);
  assert.ok(groupListCompletions.some(c => c.label === '刘备'), '角色补全支持按别名过滤并输出角色组ID');

  const locCompletions = computeYamlCompletions('初始所在: ', index);
  assert.deepEqual(locCompletions.map(c => c.label), ['中山', '桃园', '涿县']);

  const branchCompletions = computeYamlCompletions('        分支ID: ', index, [
    '      事件确认:',
    '        事件ID: 桃园结义',
  ]);
  assert.deepEqual(branchCompletions.map(c => c.label), ['结义', '失约']);

  // 无关自由文本字段不弹出噪音补全
  assert.deepEqual(computeYamlCompletions('事件概要: 桃园', index), []);

  // YamlEditor 源码接入守卫：autocompletion + Ctrl/Cmd+点击 + 暗/亮补全浮层样式
  const editorSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/components/YamlEditor.tsx'), 'utf8');
  assert.match(editorSrc, /from '@codemirror\/autocomplete'/);
  assert.match(editorSrc, /autocompletion\(/);
  assert.match(editorSrc, /resolveReferenceAtPosition/);
  assert.match(editorSrc, /\.cm-tooltip\.cm-tooltip-autocomplete/);
});
