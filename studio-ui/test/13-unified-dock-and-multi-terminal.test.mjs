import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {
  addOrMoveStaticTool,
  closeDockTab,
  createDefaultDockLayout,
  DOCK_LAYOUT_STORAGE_KEY,
  findDockTabRegion,
  focusStaticTool,
  insertTerminalTab,
  loadDockLayout,
  moveDockTab,
  resetDockLayout,
  saveDockLayout,
  serializeDockLayout,
  setActiveDockTab,
  toggleDockRegion,
} from '../src/utils/dockLayout.ts';
import {
  computeBatchCloseTabs,
  computeEditorTabDisplayLabels,
} from '../src/utils/editorTabs.ts';
import {
  clampMenuPosition,
  computePopoverPosition,
} from '../src/utils/floatingMenu.ts';
import {
  allocateTerminalTitle,
} from '../src/utils/terminalProfiles.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = path.resolve(HERE, '..');

async function loadTerminalPoolModule() {
  const stubPlugin = {
    name: 'stub-xterm-for-pool-test',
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

async function loadToolDockHelpers() {
  const stubPlugin = {
    name: 'stub-dock-helpers',
    setup(b) {
      b.onResolve({filter: /^(react|react\/jsx-runtime|lucide-react)$/}, args => ({
        path: args.path,
        namespace: 'stub',
      }));
      b.onLoad({filter: /.*/, namespace: 'stub'}, () => ({
        contents: `
          export const jsx = () => null;
          export const jsxs = () => null;
          export const Fragment = null;
          export const memo = fn => fn;
          export const useEffect = () => {};
          export const useLayoutEffect = () => {};
          export const useRef = v => ({current: v});
          export const useState = v => [typeof v === 'function' ? v() : v, () => {}];
          const I = () => null;
          export {
            I as ArrowDownToLine,
            I as ArrowLeftToLine,
            I as ArrowRightToLine,
            I as ChevronDown,
            I as ChevronLeft,
            I as ChevronRight,
            I as FolderTree,
            I as GitCompare,
            I as Layers,
            I as Plus,
            I as RotateCcw,
            I as RotateCw,
            I as Search,
            I as Settings2,
            I as ShieldAlert,
            I as Terminal,
            I as X,
          };
        `,
        loader: 'js',
      }));
    },
  };

  const res = await build({
    entryPoints: [path.join(STUDIO_ROOT, 'src', 'components', 'ToolDockRegion.tsx')],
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
    viewport,
    appendChild(child) {
      if (child.parentElement) {
        const oldList = child.parentElement.children;
        const idx = oldList.indexOf(child);
        if (idx !== -1) oldList.splice(idx, 1);
      }
      child.parentElement = node;
      children.push(child);
      if (child.name === 'terminal-container') {
        child.clientWidth = node.clientWidth;
        child.clientHeight = node.clientHeight;
      }
      return child;
    },
    remove() {
      if (node.parentElement) {
        const idx = node.parentElement.children.indexOf(node);
        if (idx !== -1) node.parentElement.children.splice(idx, 1);
        node.parentElement = null;
      }
    },
    querySelector(selector) {
      return selector === '.xterm-viewport' ? viewport : null;
    },
  };
  return node;
}

test('A2-1 默认布局与静态工具全局唯一性（添加/跨区移入至多存在 1 份）', () => {
  const def = createDefaultDockLayout();
  assert.deepEqual(def.regions.left, {
    tabs: ['static:semantic', 'static:directory', 'static:search'],
    activeTab: 'static:semantic',
    visible: true,
  });
  assert.deepEqual(def.regions.right, {
    tabs: ['static:diagnostics', 'static:changes'],
    activeTab: 'static:diagnostics',
    visible: true,
  });
  assert.deepEqual(def.regions.bottom, {
    tabs: [],
    activeTab: null,
    visible: false,
  });
  assert.equal(def.preferredTerminalRegion, 'bottom');

  // 将已在右侧的「改动」移入底栏 -> 自动从右侧移出、底栏展开并激活，全局仍仅出现 1 次
  const movedToBottom = addOrMoveStaticTool(def, 'changes', 'bottom');
  assert.deepEqual(movedToBottom.regions.right.tabs, ['static:diagnostics']);
  assert.deepEqual(movedToBottom.regions.bottom.tabs, ['static:changes']);
  assert.equal(movedToBottom.regions.bottom.activeTab, 'static:changes');
  assert.equal(movedToBottom.regions.bottom.visible, true);

  // 再次对「改动」执行 addOrMoveStaticTool(..., 'bottom') 保持唯一不重复
  const again = addOrMoveStaticTool(movedToBottom, 'changes', 'bottom');
  assert.deepEqual(again.regions.bottom.tabs, ['static:changes']);

  // 再将「诊断」也移入底栏 -> 原右侧区变空自动折叠
  const rightEmptied = addOrMoveStaticTool(again, 'diagnostics', 'bottom');
  assert.deepEqual(rightEmptied.regions.right, {tabs: [], activeTab: null, visible: false});
  assert.deepEqual(rightEmptied.regions.bottom.tabs, ['static:changes', 'static:diagnostics']);
  assert.equal(rightEmptied.regions.bottom.activeTab, 'static:diagnostics');

  // 关闭「搜索」后重新添加到右侧 -> 自动展开右侧并聚焦
  const closedSearch = closeDockTab(rightEmptied, 'static:search');
  assert.equal(findDockTabRegion(closedSearch, 'static:search'), null);
  const reAdded = addOrMoveStaticTool(closedSearch, 'search', 'right');
  assert.equal(findDockTabRegion(reAdded, 'static:search'), 'right');
  assert.equal(reAdded.regions.right.visible, true);
  assert.equal(reAdded.regions.right.activeTab, 'static:search');
});

test('A2-2 同区拖拽重排、跨区拖拽迁移、关闭与区域清空自动折叠', async () => {
  const {serializeDockDragPayload, parseDockDragPayload} = await loadToolDockHelpers();

  // 拖拽载荷编解码与受限 WebView ref 兜底
  const payload = {tabId: 'term:t1', fromRegion: 'bottom'};
  const encoded = serializeDockDragPayload(payload);
  assert.deepEqual(
    parseDockDragPayload({getData: () => encoded}, null),
    payload,
  );
  assert.deepEqual(
    parseDockDragPayload({getData: () => ''}, payload),
    payload,
    'WebView 读不到 MIME 时须自动回退至 ref 载荷',
  );

  // 同区向前/向后拖拽重排
  let layout = createDefaultDockLayout();
  // left 初始：[semantic, directory, search]
  // 将 semantic(0) 拖到 search(2) 之后（insertIndex = 3） -> [directory, search, semantic]
  layout = moveDockTab(layout, 'static:semantic', 'left', 3);
  assert.deepEqual(layout.regions.left.tabs, ['static:directory', 'static:search', 'static:semantic']);
  assert.equal(layout.regions.left.activeTab, 'static:semantic');

  // 将 semantic(2) 拖回最前（insertIndex = 0） -> [semantic, directory, search]
  layout = moveDockTab(layout, 'static:semantic', 'left', 0);
  assert.deepEqual(layout.regions.left.tabs, ['static:semantic', 'static:directory', 'static:search']);

  // 跨区拖拽到指定位置：将 right 的 changes 插入 left 的索引 1
  layout = moveDockTab(layout, 'static:changes', 'left', 1);
  assert.deepEqual(layout.regions.left.tabs, [
    'static:semantic',
    'static:changes',
    'static:directory',
    'static:search',
  ]);
  assert.equal(layout.regions.left.activeTab, 'static:changes');
  assert.deepEqual(layout.regions.right.tabs, ['static:diagnostics']);

  // 关闭 right 最后一个标签 -> 自动折叠且 activeTab=null
  layout = closeDockTab(layout, 'static:diagnostics');
  assert.deepEqual(layout.regions.right, {tabs: [], activeTab: null, visible: false});

  // 关闭 left 中间当前激活标签 changes(1) -> 自动激活相邻前一个标签 semantic(0)
  layout = closeDockTab(layout, 'static:changes');
  assert.deepEqual(layout.regions.left.tabs, ['static:semantic', 'static:directory', 'static:search']);
  assert.equal(layout.regions.left.activeTab, 'static:semantic');

  // 折叠再展开某区时确保 activeTab 有效
  layout = toggleDockRegion(layout, 'left', false);
  assert.equal(layout.regions.left.visible, false);
  layout = toggleDockRegion(layout, 'left');
  assert.equal(layout.regions.left.visible, true);
  assert.equal(layout.regions.left.activeTab, 'static:semantic');
});

test('A2-3 静态布局持久化（绝不持久化 term:*、纯终端区重载不留空壳、坏 JSON/重复工具容错）与重置保留存活终端', () => {
  let layout = createDefaultDockLayout();
  layout = insertTerminalTab(layout, 'term:t1', 'bottom');
  layout = insertTerminalTab(layout, 'term:t2', 'right');
  layout = setActiveDockTab(layout, 'right', 'term:t2');
  assert.equal(layout.preferredTerminalRegion, 'right');

  const serialized = serializeDockLayout(layout);
  // 1. 不包含任何 term:*
  for (const r of ['left', 'right', 'bottom']) {
    assert.equal(serialized.regions[r].tabs.some(t => t.startsWith('term:')), false);
  }
  // 2. bottom 仅含动态终端 -> 持久化 visible 必须为 false，避免重载后出现空壳栏
  assert.deepEqual(serialized.regions.bottom, {tabs: [], activeTab: null, visible: false});
  // 3. right 激活项原为 term:t2 -> 持久化自动回退至该区首个静态工具 static:diagnostics
  assert.equal(serialized.regions.right.activeTab, 'static:diagnostics');
  assert.equal(serialized.regions.right.visible, true);
  assert.equal(serialized.preferredTerminalRegion, 'right');

  // 往返存储与读取
  const store = new Map();
  const storage = {
    getItem: key => store.get(key) ?? null,
    setItem: (key, val) => store.set(key, val),
  };
  saveDockLayout(storage, layout);
  const rawSaved = store.get(DOCK_LAYOUT_STORAGE_KEY);
  assert.equal(rawSaved.includes('term:'), false, 'localStorage 严禁写入任何 term:* 动态 ID');

  const reloaded = loadDockLayout(storage);
  assert.deepEqual(reloaded.regions.bottom, {tabs: [], activeTab: null, visible: false});
  assert.equal(reloaded.regions.right.activeTab, 'static:diagnostics');
  assert.equal(reloaded.preferredTerminalRegion, 'right');

  // 坏 JSON / 注入 term:* / 重复静态工具 / 禁用存储容错
  store.set(DOCK_LAYOUT_STORAGE_KEY, '{broken');
  assert.deepEqual(loadDockLayout(storage), createDefaultDockLayout());

  store.set(
    DOCK_LAYOUT_STORAGE_KEY,
    JSON.stringify({
      regions: {
        left: {tabs: ['static:semantic', 'term:zombie', 'static:invalid'], activeTab: 'term:zombie', visible: true},
        right: {tabs: ['static:semantic', 'static:diagnostics'], activeTab: 'static:semantic', visible: true},
        bottom: {tabs: ['term:ghost'], activeTab: 'term:ghost', visible: true},
      },
      preferredTerminalRegion: 'unknown',
    }),
  );
  const sanitized = loadDockLayout(storage);
  assert.deepEqual(sanitized.regions.left.tabs, ['static:semantic']);
  assert.equal(sanitized.regions.left.activeTab, 'static:semantic');
  assert.deepEqual(sanitized.regions.right.tabs, ['static:diagnostics'], '重复静态工具须去重');
  assert.equal(sanitized.regions.right.activeTab, 'static:diagnostics');
  assert.deepEqual(sanitized.regions.bottom, {tabs: [], activeTab: null, visible: false});
  assert.equal(sanitized.preferredTerminalRegion, 'bottom');

  assert.deepEqual(
    loadDockLayout({getItem() { throw new Error('blocked'); }}),
    createDefaultDockLayout(),
  );
  assert.doesNotThrow(() => saveDockLayout({setItem() { throw new Error('quota'); }}, layout));

  // 重置默认布局：恢复 5 静态工具位置，同时保留全部存活终端并统一归位至 bottom
  const scrambled = moveDockTab(layout, 'static:semantic', 'bottom');
  const reset = resetDockLayout(scrambled);
  assert.deepEqual(reset.regions.left, {
    tabs: ['static:semantic', 'static:directory', 'static:search'],
    activeTab: 'static:semantic',
    visible: true,
  });
  assert.deepEqual(reset.regions.right, {
    tabs: ['static:diagnostics', 'static:changes'],
    activeTab: 'static:diagnostics',
    visible: true,
  });
  assert.deepEqual(reset.regions.bottom, {
    tabs: ['term:t1', 'term:t2'],
    activeTab: 'term:t1',
    visible: true,
  });
  assert.equal(reset.preferredTerminalRegion, 'bottom');
});

test('A2-4 点击诊断徽章自动定位/恢复诊断标签，及多终端不冲突命名', () => {
  // 1. 诊断被移到底栏且底栏折叠 -> focusStaticTool 直接展开底栏并激活诊断
  let layout = createDefaultDockLayout();
  layout = addOrMoveStaticTool(layout, 'diagnostics', 'bottom');
  layout = toggleDockRegion(layout, 'bottom', false);
  const focusedBottom = focusStaticTool(layout, 'diagnostics', 'right');
  assert.equal(focusedBottom.regions.bottom.visible, true);
  assert.equal(focusedBottom.regions.bottom.activeTab, 'static:diagnostics');

  // 2. 诊断已被用户关闭 -> focusStaticTool 自动添回 fallbackRegion('right') 并激活
  const closed = closeDockTab(focusedBottom, 'static:diagnostics');
  assert.equal(findDockTabRegion(closed, 'static:diagnostics'), null);
  const restored = focusStaticTool(closed, 'diagnostics', 'right');
  assert.equal(restored.regions.right.visible, true);
  assert.equal(restored.regions.right.activeTab, 'static:diagnostics');

  // 3. 多终端标题分配
  const s1 = allocateTerminalTitle('Shell', []);
  assert.equal(s1, 'Shell');
  const s2 = allocateTerminalTitle('Shell', [{title: s1}]);
  assert.equal(s2, 'Shell 2');
  const s3 = allocateTerminalTitle('Shell', [{title: s1}, {title: s2}]);
  assert.equal(s3, 'Shell 3');
  const custom = allocateTerminalTitle('本地工具', [{title: s1}, {title: s2}]);
  assert.equal(custom, '本地工具');
});

test('A2-5 中区标签栏同名文件父目录消歧、右键批量关闭（跳过脏文件）与浮层视口边界夹紧', () => {
  const mkFile = (relPath, dirty = false) => ({
    id: `file:${relPath}`,
    kind: 'file',
    path: relPath,
    title: relPath.split('/').at(-1),
    content: dirty ? 'edited' : 'same',
    savedContent: 'same',
    sha256: 'sha',
    readonly: false,
  });

  const tabs = [
    {id: 'view:tree', kind: 'view', viewId: 'tree', title: '世界主树'},
    mkFile('世界书/设定/纪年.yaml', false),
    mkFile('世界书/事件/桃园结义/事件.txt', false),
    mkFile('世界书/事件/黄巾起义/事件.txt', true),
    mkFile('世界书/角色/刘备/档案/初期/基本信息.txt', false),
    mkFile('世界书/角色/关羽/档案/初期/基本信息.txt', false),
  ];

  // 同名文件自动向上回溯父目录直至唯一，无冲突仅显示文件名
  const labels = computeEditorTabDisplayLabels(tabs);
  assert.equal(labels.get('view:tree'), '世界主树');
  assert.equal(labels.get('file:世界书/设定/纪年.yaml'), '纪年.yaml');
  assert.equal(labels.get('file:世界书/事件/桃园结义/事件.txt'), '桃园结义/事件.txt');
  assert.equal(labels.get('file:世界书/事件/黄巾起义/事件.txt'), '黄巾起义/事件.txt');
  assert.equal(labels.get('file:世界书/角色/刘备/档案/初期/基本信息.txt'), '刘备/档案/初期/基本信息.txt');
  assert.equal(labels.get('file:世界书/角色/关羽/档案/初期/基本信息.txt'), '关羽/档案/初期/基本信息.txt');

  // 关闭右侧标签（跳过脏文件 黄巾起义/事件.txt）
  const closeRight = computeBatchCloseTabs(
    tabs,
    'file:世界书/角色/关羽/档案/初期/基本信息.txt',
    'right',
    'file:世界书/事件/桃园结义/事件.txt',
  );
  assert.equal(closeRight.closedCount, 2);
  assert.equal(closeRight.skippedDirtyCount, 1);
  assert.deepEqual(
    closeRight.nextTabs.map(t => t.id),
    [
      'view:tree',
      'file:世界书/设定/纪年.yaml',
      'file:世界书/事件/桃园结义/事件.txt',
      'file:世界书/事件/黄巾起义/事件.txt',
    ],
  );
  assert.equal(closeRight.nextActiveTabId, 'file:世界书/事件/桃园结义/事件.txt');

  // 关闭其他标签（跳过脏文件）
  const closeOthers = computeBatchCloseTabs(
    tabs,
    'file:世界书/设定/纪年.yaml',
    'others',
    'file:世界书/设定/纪年.yaml',
  );
  assert.equal(closeOthers.closedCount, 4);
  assert.equal(closeOthers.skippedDirtyCount, 1);
  assert.deepEqual(closeOthers.nextTabs.map(t => t.id), [
    'file:世界书/设定/纪年.yaml',
    'file:世界书/事件/黄巾起义/事件.txt',
  ]);

  // 关闭全部已保存标签（仅保留脏文件）
  const closeAllSaved = computeBatchCloseTabs(tabs, 'view:tree', 'all-saved');
  assert.equal(closeAllSaved.closedCount, 5);
  assert.equal(closeAllSaved.skippedDirtyCount, 1);
  assert.deepEqual(closeAllSaved.nextTabs.map(t => t.id), ['file:世界书/事件/黄巾起义/事件.txt']);
  assert.equal(closeAllSaved.nextActiveTabId, 'file:世界书/事件/黄巾起义/事件.txt');

  // 边缘右键菜单与 `+` Popover 视口夹紧不溢出
  const rightEdgeCtx = clampMenuPosition(
    {x: 1270, y: 710},
    {width: 210, height: 180},
    {width: 1280, height: 720},
  );
  assert.ok(rightEdgeCtx.left + 210 <= 1280 - 8);
  assert.ok(rightEdgeCtx.top + 180 <= 720 - 8);
  assert.ok(rightEdgeCtx.left >= 8 && rightEdgeCtx.top >= 8);

  const bottomAddPopover = computePopoverPosition(
    {left: 1240, top: 680, right: 1264, bottom: 704},
    {width: 220, height: 260},
    {width: 1280, height: 720},
  );
  assert.ok(bottomAddPopover.left + 220 <= 1280 - 8, '底栏右侧 `+` 菜单不得向右溢出');
  assert.ok(bottomAddPopover.top >= 8 && bottomAddPopover.top + 260 <= 680, '底栏 `+` 菜单须自动向上翻转');
});

test('A2-6 源码交互契约：中区中键关闭 / Ctrl+W 保护 / TopBar 底栏按钮双端常驻与拖拽投放 / 改动宽屏双列 Diff', async () => {
  const [appSrc, topBarSrc, dockSrc, rightSrc, cssSrc] = await Promise.all([
    fs.readFile(path.join(STUDIO_ROOT, 'src/App.tsx'), 'utf8'),
    fs.readFile(path.join(STUDIO_ROOT, 'src/components/TopBar.tsx'), 'utf8'),
    fs.readFile(path.join(STUDIO_ROOT, 'src/components/ToolDockRegion.tsx'), 'utf8'),
    fs.readFile(path.join(STUDIO_ROOT, 'src/components/RightSidebar.tsx'), 'utf8'),
    fs.readFile(path.join(STUDIO_ROOT, 'src/styles/studio.css'), 'utf8'),
  ]);

  // 1. 中区标签支持中键关闭、右键菜单与 Ctrl/Cmd+W（带 .xterm 保护）
  assert.match(appSrc, /onAuxClick=\{e => \{\s*if \(e\.button === 1\)/);
  assert.match(appSrc, /else if \(key === 'w'\)/);
  assert.match(appSrc, /关闭其他标签/);
  assert.match(appSrc, /关闭右侧标签/);
  assert.match(appSrc, /关闭全部已保存标签/);
  assert.match(appSrc, /复制相对路径/);

  // 2. TopBar 底部栏按钮不再被 canTerminal 条件隐藏，三栏按钮均支持拖拽投放
  assert.equal(topBarSrc.includes('showTerminalButton'), false, 'TopBar 底部栏按钮在 Web 与桌面端均应可见');
  assert.match(topBarSrc, /data-dock-toggle="left"[\s\S]*?onDrop=/);
  assert.match(topBarSrc, /data-dock-toggle="right"[\s\S]*?onDrop=/);
  assert.match(topBarSrc, /data-dock-toggle="bottom"[\s\S]*?onDrop=/);

  // 3. ToolDockRegion 统一实现单层标签条、+ 添加、右键移区/重启/关闭、中键关闭与 HTML5 拖拽
  assert.match(dockSrc, /draggable/);
  assert.match(dockSrc, /移至左侧栏/);
  assert.match(dockSrc, /移至右侧栏/);
  assert.match(dockSrc, /移至底部栏/);
  assert.match(dockSrc, /重置默认布局/);
  assert.match(dockSrc, /data-drop-target=\{isRegionDropTarget \? 'true' : undefined\}/);

  // 4. ChangesPanel 在底栏宽屏自动切换双列 Diff 布局
  assert.match(rightSrc, /data-layout=\{isSplit \? 'split' : 'stack'\}/);
  assert.match(cssSrc, /\.dock-changes-body\.is-split\s*\{[\s\S]*?display:\s*grid;/);

  // 5. 所有新增 Dock 交互按钮声明 appearance: none 与主题变量
  for (const selector of ['.dock-tab', '.dock-tab-close', '.dock-strip-action', '.dock-menu-item']) {
    const escaped = selector.replace('.', '\\.');
    const rule = cssSrc.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`));
    assert.ok(rule, `未找到样式规则 ${selector}`);
    assert.match(rule[1], /appearance\s*:\s*none\s*;/, `${selector} 须声明 appearance: none`);
    assert.match(rule[1], /color\s*:\s*var\(--/, `${selector} 须使用主题文字变量`);
  }
});

test('A3 终端无损跨区迁移与多实例隔离实测（bottom -> right -> left 严格 1 次 spawn、0 次 kill、复用稳定 DOM、触发 fit/resize）', async () => {
  const {TerminalPoolManager} = await loadTerminalPoolModule();

  let ptySeq = 0;
  const spawns = [];
  const resizes = [];
  const kills = [];
  const dataHandlers = new Map();
  const exitHandlers = new Map();

  const mockTermBridge = {
    async spawn(opts) {
      const id = `pty-${++ptySeq}`;
      spawns.push({id, ...opts});
      return {id};
    },
    async write() {},
    async resize(sessionId, cols, rows) {
      resizes.push({sessionId, cols, rows});
    },
    async kill(sessionId) {
      kills.push(sessionId);
    },
    onData(sessionId, handler) {
      dataHandlers.set(sessionId, handler);
      return () => dataHandlers.delete(sessionId);
    },
    onExit(sessionId, handler) {
      exitHandlers.set(sessionId, handler);
      return () => exitHandlers.delete(sessionId);
    },
  };

  const parking = createMockDomNode('parking', {width: 0, height: 0});
  const hosts = {
    left: createMockDomNode('left-host', {width: 276, height: 640}),
    right: createMockDomNode('right-host', {width: 340, height: 640}),
    bottom: createMockDomNode('bottom-host', {width: 960, height: 220}),
  };

  const termInstances = [];
  const fitCalls = [];
  const resizeObserverCallbacks = new Map();
  const rafQueue = [];
  const timers = new Map();
  let rafSeq = 0;
  let timerSeq = 0;

  const flushRafs = () => {
    while (rafQueue.length > 0) {
      const cb = rafQueue.shift();
      cb();
    }
  };

  const flushTimers = () => {
    const entries = [...timers.entries()];
    timers.clear();
    for (const [, cb] of entries) cb();
  };

  const statusEvents = [];
  const manager = new TerminalPoolManager({
    termBridge: mockTermBridge,
    parking,
    theme: 'dark',
    onStatusChange: (id, status, exitCode) => statusEvents.push({id, status, exitCode}),
    onNotify: () => {},
    deps: {
      createContainer: () => createMockDomNode('terminal-container', {width: 0, height: 0}),
      createTerm: options => {
        const inst = {
          cols: 80,
          rows: 24,
          options: {theme: options.theme},
          output: [],
          disposed: false,
          openedOn: null,
          loadAddon(addon) {
            addon._term = inst;
          },
          open(mount) {
            inst.openedOn = mount;
          },
          write(data) {
            inst.output.push(data);
          },
          writeln(data) {
            inst.output.push(`${data}\n`);
          },
          onData() {
            return {dispose() {}};
          },
          attachCustomKeyEventHandler() {},
          dispose() {
            inst.disposed = true;
          },
        };
        termInstances.push(inst);
        return inst;
      },
      createFitAddon: () => {
        const addon = {
          _term: null,
          fit() {
            const mount = addon._term.openedOn;
            const cols = Math.max(20, Math.floor(mount.clientWidth / 8));
            const rows = Math.max(6, Math.floor(mount.clientHeight / 18));
            addon._term.cols = cols;
            addon._term.rows = rows;
            fitCalls.push({termId: mount.dataset.terminalId, cols, rows});
          },
        };
        return addon;
      },
      createResizeObserver: cb => ({
        observe(target) {
          resizeObserverCallbacks.set(target, cb);
        },
        disconnect() {
          for (const [k, v] of resizeObserverCallbacks.entries()) {
            if (v === cb) resizeObserverCallbacks.delete(k);
          }
        },
      }),
      requestAnimationFrame: cb => {
        rafQueue.push(cb);
        return ++rafSeq;
      },
      cancelAnimationFrame: () => {},
      setTimeout: cb => {
        const id = ++timerSeq;
        timers.set(id, cb);
        return id;
      },
      clearTimeout: id => {
        if (id !== undefined) timers.delete(id);
      },
      platform: 'Linux',
    },
  });

  // 1. 并行创建 2 个终端实例：t1 位于 bottom，t2 位于 right
  const sessions = [
    {id: 't1', profileId: 'shell', title: 'Shell', status: 'starting', nonce: 0},
    {id: 't2', profileId: 'agent', title: 'Agent', status: 'starting', nonce: 0},
  ];
  manager.sync(sessions, {left: null, right: 't2', bottom: 't1'}, hosts);
  await Promise.resolve();

  assert.equal(spawns.length, 2, '创建 2 个并行终端应触发恰好 2 次 spawn');
  assert.equal(kills.length, 0);
  const t1Container = manager.getContainer('t1');
  const t2Container = manager.getContainer('t2');
  assert.ok(t1Container && t2Container);
  assert.equal(t1Container.parentElement, hosts.bottom);
  assert.equal(t2Container.parentElement, hosts.right);

  // 模拟 t1 已有屏幕输出历史与滚动位置
  dataHandlers.get('pty-1')('hello from bottom shell\r\n');
  t1Container.viewport.scrollTop = 180;
  assert.deepEqual(termInstances[0].output, ['hello from bottom shell\r\n']);

  // 2. 将 t1 从 bottom 无损迁移至 right（t2 切至隐藏池，保持存活不断连）
  manager.sync(sessions, {left: null, right: 't1', bottom: null}, hosts);
  flushRafs();

  assert.equal(spawns.length, 2, '跨区迁移至 right 严禁重新 spawn');
  assert.equal(kills.length, 0, '跨区迁移至 right 严禁 kill');
  assert.strictEqual(manager.getContainer('t1'), t1Container, '须复用同一个稳定 DOM 容器');
  assert.equal(t1Container.parentElement, hosts.right);
  assert.equal(t1Container.hidden, false);
  assert.equal(t2Container.parentElement, parking, '同区失活终端停泊隐藏池且不断连');
  assert.equal(t2Container.hidden, true);
  assert.equal(termInstances[0].disposed, false);
  assert.equal(termInstances[1].disposed, false);
  assert.deepEqual(termInstances[0].output, ['hello from bottom shell\r\n'], '屏幕历史必须完整保留');
  assert.ok(
    resizes.some(r => r.sessionId === 'pty-1' && r.cols === 42 && r.rows === 35),
    '迁入右侧栏后须触发 fit() 并以右侧栏尺寸调用 pty-1 resize()',
  );

  // 3. 继续将 t1 从 right 无损迁移至 left，同时让 t2 在 right 重新显现
  manager.sync(sessions, {left: 't1', right: 't2', bottom: null}, hosts);
  flushRafs();

  assert.equal(spawns.length, 2, '跨区迁移至 left 严禁重新 spawn');
  assert.equal(kills.length, 0, '跨区迁移至 left 严禁 kill');
  assert.strictEqual(manager.getContainer('t1'), t1Container, '再次跨区仍复用同一个稳定 DOM 容器');
  assert.equal(t1Container.parentElement, hosts.left);
  assert.equal(t2Container.parentElement, hosts.right);
  assert.equal(t2Container.hidden, false);
  assert.ok(
    resizes.some(r => r.sessionId === 'pty-1' && r.cols === 34 && r.rows === 35),
    '迁入左侧栏后须再次触发 fit() 与 pty-1 resize()',
  );

  // 4. 拖拽分隔条改变左侧栏宽度 -> ResizeObserver 触发 fit() 与 resize()
  t1Container.clientWidth = 400;
  resizeObserverCallbacks.get(t1Container)();
  flushTimers();
  flushRafs();
  assert.ok(
    resizes.some(r => r.sessionId === 'pty-1' && r.cols === 50 && r.rows === 35),
    '容器尺寸变化须经 ResizeObserver 触发 fit() 与 pty-1 resize()',
  );

  // 5. 暗/亮主题热切换不重启任何终端
  manager.setTheme('light');
  assert.equal(spawns.length, 2);
  assert.equal(kills.length, 0);
  assert.equal(termInstances[0].options.theme.background, '#ffffff');
  assert.equal(termInstances[1].options.theme.background, '#ffffff');

  // 6. 单独关闭 t1：仅 kill pty-1，t2 保持完全存活
  const onlyT2 = [sessions[1]];
  manager.sync(onlyT2, {left: null, right: 't2', bottom: null}, hosts);
  assert.deepEqual(kills, ['pty-1'], '关闭 t1 须仅 kill pty-1');
  assert.equal(termInstances[0].disposed, true);
  assert.equal(termInstances[1].disposed, false);
  assert.equal(manager.getRecordCount(), 1);
  assert.strictEqual(manager.getContainer('t2'), t2Container);

  // 7. 单独重启 t2（递增 nonce）：销毁旧 pty-2 并以新实例启动
  const restartedT2 = [{...sessions[1], nonce: 1}];
  manager.sync(restartedT2, {left: null, right: 't2', bottom: null}, hosts);
  await Promise.resolve();
  assert.deepEqual(kills, ['pty-1', 'pty-2'], '重启 t2 应销毁旧 pty-2');
  assert.equal(spawns.length, 3, '重启 t2 应重新 spawn 一次');
  assert.equal(spawns[2].profileId, 'agent');

  manager.disposeAll();
  assert.deepEqual(kills, ['pty-1', 'pty-2', 'pty-3']);
  assert.ok(fitCalls.length >= 4);
  assert.ok(statusEvents.some(e => e.id === 't1' && e.status === 'connected'));
});
