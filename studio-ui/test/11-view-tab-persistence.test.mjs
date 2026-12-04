import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = path.resolve(HERE, '..');

async function loadAppHelpers() {
  const stubPlugin = {
    name: 'stub-app-view-slot-test',
    setup(b) {
      b.onResolve({filter: /^(react|react\/jsx-runtime|lucide-react|@codemirror\/.*|@lezer\/.*|@xterm\/.*)$/}, args => ({
        path: args.path,
        namespace: 'stub',
      }));
      b.onResolve({filter: /\/bridge\/context$/}, args => ({
        path: args.path,
        namespace: 'stub',
      }));
      b.onResolve({filter: /\.\/components\/.+$/}, args => ({
        path: args.path,
        namespace: 'stub-components',
      }));
      b.onLoad({filter: /.*/, namespace: 'stub'}, () => ({
        contents: `
          export const jsx = () => null;
          export const jsxs = () => null;
          export const Fragment = null;
          export const useState = () => [null, () => {}];
          export const useMemo = fn => fn();
          export const useEffect = () => {};
          export const useLayoutEffect = () => {};
          export const useCallback = fn => fn;
          export const useRef = v => ({current: v});
          export const useStudioBridge = () => ({});
          export const AlertTriangle = null;
          export const Clock = null;
          export const Copy = null;
          export const FileArchive = null;
          export const FileText = null;
          export const FolderOpen = null;
          export const FolderPlus = null;
          export const LayoutGrid = null;
          export const Pencil = null;
          export const Trash2 = null;
          export const Trees = null;
          export const X = null;
        `,
        loader: 'js',
      }));
      b.onLoad({filter: /.*/, namespace: 'stub-components'}, () => ({
        contents: `
          export const ErrorBoundary = () => null;
          export const ViewTabSlot = () => null;
          export const TopBar = () => null;
          export const LeftSidebar = () => null;
          export const SemanticPanel = () => null;
          export const DirectoryPanel = () => null;
          export const SearchPanel = () => null;
          export const RightSidebar = () => null;
          export const DiagnosticsPanel = () => null;
          export const ChangesPanel = () => null;
          export const YamlEditor = () => null;
          export const BottomTerminalPanel = () => null;
          export const TerminalSessionPool = () => null;
          export const TerminalQuickCommandsView = () => null;
          export const TerminalProfileModal = () => null;
          export const ToolDockRegion = () => null;
          export const OpenCardModal = () => null;
          export const PackModal = () => null;
          export const NewEntityModal = () => null;
          export const WorldbookToolsModal = () => null;
          export const NewProjectModal = () => null;
          export const AuthorKitModal = () => null;
          export const QuickOpenModal = () => null;
          export const WorldTreeView = () => null;
          export const LocalRelationsView = () => null;
          export const RolesView = () => null;
          export const WhatIfView = () => null;
          export const ContextPreviewView = () => null;
          export const ThemePreviewView = () => null;
        `,
        loader: 'js',
      }));
    },
  };
  const res = await build({
    entryPoints: [path.join(STUDIO_ROOT, 'src/App.tsx')],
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

async function loadViewTabSlotWithMockReact() {
  const hookState = {
    refs: [],
    refCursor: 0,
    effects: [],
    layoutEffects: [],
    effectCleanups: [],
    layoutCleanups: [],
    prevLayoutDeps: [],
    lastVNode: null,
  };

  globalThis.__VIEW_SLOT_REACT_MOCK__ = hookState;

  const stubPlugin = {
    name: 'stub-react-for-view-tab-slot',
    setup(b) {
      b.onResolve({filter: /^(react|react\/jsx-runtime)$/}, args => ({
        path: args.path,
        namespace: 'mock-react',
      }));
      b.onLoad({filter: /.*/, namespace: 'mock-react'}, () => ({
        contents: `
          const S = () => globalThis.__VIEW_SLOT_REACT_MOCK__;
          export function jsx(type, props) {
            return {type, props};
          }
          export const jsxs = jsx;
          export const Fragment = Symbol.for('react.fragment');
          export function useRef(initial) {
            const s = S();
            const idx = s.refCursor++;
            if (!(idx in s.refs)) s.refs[idx] = {current: initial};
            return s.refs[idx];
          }
          export function useEffect(fn, deps) {
            S().effects.push({fn, deps});
          }
          export function useLayoutEffect(fn, deps) {
            S().layoutEffects.push({fn, deps});
          }
        `,
        loader: 'js',
      }));
    },
  };

  const res = await build({
    entryPoints: [path.join(STUDIO_ROOT, 'src/components/ViewTabSlot.tsx')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    jsx: 'automatic',
    plugins: [stubPlugin],
  });
  const dataUrl = `data:text/javascript;base64,${Buffer.from(res.outputFiles[0].text, 'utf8').toString('base64')}`;
  const mod = await import(dataUrl);
  return {mod, hookState};
}

function createMockDomContainer() {
  const listeners = new Map();
  const children = new Set();
  return {
    hidden: false,
    scrollLeft: 0,
    scrollTop: 0,
    isConnected: true,
    listeners,
    addChild(el) {
      children.add(el);
    },
    removeChild(el) {
      el.isConnected = false;
      children.delete(el);
    },
    contains(el) {
      return el === this || children.has(el);
    },
    addEventListener(type, fn, opts) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
      listeners.set(`${type}:${capture}`, fn);
    },
    removeEventListener(type, fn, opts) {
      const capture = typeof opts === 'boolean' ? opts : Boolean(opts?.capture);
      const key = `${type}:${capture}`;
      if (listeners.get(key) === fn) listeners.delete(key);
    },
    dispatchCaptureScroll(target) {
      const fn = listeners.get('scroll:true');
      if (fn) fn({target});
    },
  };
}

test('A2-1 6 个内置视图均按「在 tabs 中才挂载 + ViewTabSlot 按 active 切 hidden」保活，切签不卸载', async () => {
  const [appSrc, cssSrc, slotSrc, appHelpers] = await Promise.all([
    fs.readFile(path.join(STUDIO_ROOT, 'src/App.tsx'), 'utf8'),
    fs.readFile(path.join(STUDIO_ROOT, 'src/styles/studio.css'), 'utf8'),
    fs.readFile(path.join(STUDIO_ROOT, 'src/components/ViewTabSlot.tsx'), 'utf8'),
    loadAppHelpers(),
  ]);

  // 1. 禁止再使用会触发卸载的 `{activeTab?.kind === 'view' && activeTab.viewId === '...' && (` 条件挂载
  assert.equal(
    /\{activeTab\?\.kind === 'view' && activeTab\.viewId === '[^']+' && \(/.test(appSrc),
    false,
    'App.tsx 不得按 activeTab 条件挂载 6 个内置视图（切签会卸载组件）',
  );

  // 2. 6 个视图均通过 openViewTabs + ViewTabSlot + ErrorBoundary + workspaceKey 挂载
  const expectedViews = [
    {id: 'tree', openVar: 'openTreeTab', component: 'WorldTreeView'},
    {id: 'relations', openVar: 'openRelationsTab', component: 'LocalRelationsView'},
    {id: 'roles', openVar: 'openRolesTab', component: 'RolesView'},
    {id: 'whatif', openVar: 'openWhatIfTab', component: 'WhatIfView'},
    {id: 'context', openVar: 'openContextTab', component: 'ContextPreviewView'},
    {id: 'themes', openVar: 'openThemesTab', component: 'ThemePreviewView'},
  ];

  for (const v of expectedViews) {
    assert.match(
      appSrc,
      new RegExp(`const ${v.openVar} = openViewTabs\\.get\\('${v.id}'\\);`),
      `App.tsx 须按 viewId='${v.id}' 从 openViewTabs 判定是否已打开`,
    );
    assert.match(
      appSrc,
      new RegExp(
        `\\{${v.openVar} && \\([\\s\\S]*?<ViewTabSlot[\\s\\S]*?key=\\{\`\\$\\{workspaceKey\\}:\\$\\{${v.openVar}\\.id\\}\`\\}[\\s\\S]*?active=\\{activeTab\\?\\.kind === 'view' && activeTab\\.viewId === '${v.id}'\\}[\\s\\S]*?<ErrorBoundary scope="view" title=\\{${v.openVar}\\.title\\} resetKey=\\{\`\\$\\{workspaceKey\\}:\\$\\{${v.openVar}\\.id\\}\`\\}>[\\s\\S]*?<${v.component}[\\s\\S]*?key=\\{workspaceKey\\}`,
      ),
      `${v.component} 须由 ${v.openVar} 控制挂载，包裹于具唯一 key 的 ViewTabSlot 与视图级 ErrorBoundary 内，并按 workspaceKey 重置`,
    );
  }

  // 3. ViewTabSlot 仅切换 hidden 属性，并包含捕获监听与 useLayoutEffect + rAF 恢复
  assert.match(slotSrc, /className="studio-view-slot"/);
  assert.match(slotSrc, /hidden=\{!active\}/);
  assert.match(slotSrc, /addEventListener\('scroll',\s*handleScroll,\s*\{capture:\s*true,\s*passive:\s*true\}\)/);
  assert.match(slotSrc, /useLayoutEffect\(/);
  assert.match(slotSrc, /requestAnimationFrame\(/);

  // 4. studio.css 仅增标准 .studio-view-slot 与 .studio-view-slot[hidden] 样式
  assert.match(
    cssSrc,
    /\.studio-view-slot\s*\{\s*flex:\s*1;\s*min-height:\s*0;\s*min-width:\s*0;\s*display:\s*flex;\s*flex-direction:\s*column;\s*overflow:\s*hidden;\s*\}/,
  );
  assert.match(cssSrc, /\.studio-view-slot\[hidden\]\s*\{\s*display:\s*none;\s*\}/);

  // 5. collectOpenViewTabs 行为：未打开视图不挂载，切到文件标签时已打开视图仍在集合中，关闭视图标签后从集合移除
  const initialTabs = [
    {id: 'view:tree', kind: 'view', viewId: 'tree', title: '世界主树'},
  ];
  const open1 = appHelpers.collectOpenViewTabs(initialTabs);
  assert.deepEqual([...open1.keys()], ['tree'], '初始仅挂载世界主树，其余 5 视图不挂载');

  const withFileAndRoles = [
    ...initialTabs,
    {
      id: 'file:世界书/a.yaml',
      kind: 'file',
      path: '世界书/a.yaml',
      title: 'a.yaml',
      content: '',
      savedContent: '',
      sha256: 's1',
      readonly: false,
    },
    {id: 'view:roles', kind: 'view', viewId: 'roles', title: '角色汇总'},
  ];
  const open2 = appHelpers.collectOpenViewTabs(withFileAndRoles);
  assert.deepEqual([...open2.keys()], ['tree', 'roles'], '打开文件与其他视图时，已开视图全部常驻');

  const afterCloseTree = withFileAndRoles.filter(t => t.id !== 'view:tree');
  const open3 = appHelpers.collectOpenViewTabs(afterCloseTree);
  assert.deepEqual([...open3.keys()], ['roles'], '点击关闭视图标签后，对应 ViewTabSlot 自然卸载');
});

test('A2-2 ViewTabSlot 滚动位置纯函数：记录多容器、切隐忽略归零、切回精确恢复并跳过断连节点', async () => {
  const {mod} = await loadViewTabSlotWithMockReact();
  const {recordScrollPosition, restoreScrollPositions, isScrollableElementLike} = mod;

  const store = new Map();
  const viewContainer = {scrollLeft: 0, scrollTop: 340, isConnected: true};
  const timelineViewport = {scrollLeft: 620, scrollTop: 125, isConnected: true};
  const relationsViewport = {scrollLeft: 180, scrollTop: 90, isConnected: true};

  assert.equal(isScrollableElementLike(viewContainer), true);
  assert.equal(isScrollableElementLike(null), false);
  assert.equal(isScrollableElementLike({scrollLeft: Number.NaN, scrollTop: 0, isConnected: true}), false);

  // 激活态正常记录多滚动容器坐标
  assert.equal(recordScrollPosition(store, viewContainer, {active: true}), true);
  assert.equal(recordScrollPosition(store, timelineViewport, {active: true}), true);
  assert.equal(recordScrollPosition(store, relationsViewport, {active: true}), true);
  assert.equal(store.size, 3);

  // 模拟 WebView display: none 将滚动位置重置为 0 并触发 scroll 事件 -> 切隐期间必须忽略
  viewContainer.scrollTop = 0;
  timelineViewport.scrollLeft = 0;
  timelineViewport.scrollTop = 0;
  relationsViewport.scrollLeft = 0;
  relationsViewport.scrollTop = 0;

  assert.equal(recordScrollPosition(store, viewContainer, {active: false}), false);
  assert.equal(recordScrollPosition(store, timelineViewport, {active: true, rootHidden: true}), false);
  assert.equal(recordScrollPosition(store, relationsViewport, {active: true, restoring: true}), false);

  // 模拟其中一个子容器已脱离 DOM（如视图切换模式导致旧节点卸载）
  relationsViewport.isConnected = false;

  // 切回激活态恢复：精确恢复连通节点，跳过并清理断连节点
  const res = restoreScrollPositions(store);
  assert.deepEqual(res, {restored: 2, pruned: 1});
  assert.equal(viewContainer.scrollLeft, 0);
  assert.equal(viewContainer.scrollTop, 340);
  assert.equal(timelineViewport.scrollLeft, 620);
  assert.equal(timelineViewport.scrollTop, 125);
  assert.equal(relationsViewport.scrollLeft, 0, '断连节点不应被写入');
  assert.equal(relationsViewport.scrollTop, 0, '断连节点不应被写入');
  assert.equal(store.size, 2, '断连节点应从缓存清理防止内存泄漏');

  // 激活态下用户主动滚回 0 必须正常覆盖记录
  timelineViewport.scrollLeft = 0;
  timelineViewport.scrollTop = 0;
  assert.equal(recordScrollPosition(store, timelineViewport, {active: true}), true);
  timelineViewport.scrollLeft = 999;
  restoreScrollPositions(store);
  assert.equal(timelineViewport.scrollLeft, 0);
  assert.equal(timelineViewport.scrollTop, 0);
});

test('A2-3 ViewTabSlot 组件生命周期实测：捕获监听、隐藏防归零、useLayoutEffect 同步恢复与 rAF 兜底', async () => {
  const {mod, hookState} = await loadViewTabSlotWithMockReact();
  const {ViewTabSlot} = mod;

  const root = createMockDomContainer();
  const viewContainer = {scrollLeft: 0, scrollTop: 0, isConnected: true};
  const timelineViewport = {scrollLeft: 0, scrollTop: 0, isConnected: true};
  const detachedChild = {scrollLeft: 0, scrollTop: 0, isConnected: true};
  root.addChild(viewContainer);
  root.addChild(timelineViewport);
  root.addChild(detachedChild);

  const rafQueue = [];
  const cancelledRafs = new Set();
  let nextRafId = 1;
  const prevWindow = globalThis.window;
  globalThis.window = {
    requestAnimationFrame(cb) {
      const id = nextRafId++;
      rafQueue.push({id, cb});
      return id;
    },
    cancelAnimationFrame(id) {
      cancelledRafs.add(id);
    },
  };

  let mountedEffects = false;
  let prevActiveDep;
  let layoutCleanup = null;
  let effectCleanup = null;

  function renderSlot(active) {
    hookState.refCursor = 0;
    hookState.effects = [];
    hookState.layoutEffects = [];
    const vnode = ViewTabSlot({active, viewId: 'tree', children: 'mock-tree'});
    assert.equal(vnode.type, 'div');
    assert.equal(vnode.props.className, 'studio-view-slot');
    assert.equal(vnode.props.hidden, !active);
    assert.equal(vnode.props['data-view-id'], 'tree');

    // 模拟 React 提交 DOM 属性与 ref
    vnode.props.ref.current = root;
    root.hidden = vnode.props.hidden;

    // 模拟 useLayoutEffect（依赖 [active]）
    const le = hookState.layoutEffects[0];
    if (!mountedEffects || prevActiveDep !== active) {
      if (typeof layoutCleanup === 'function') layoutCleanup();
      layoutCleanup = le.fn() ?? null;
      prevActiveDep = active;
    }

    // 模拟 useEffect（仅挂载时运行）
    if (!mountedEffects) {
      effectCleanup = hookState.effects[0].fn() ?? null;
      mountedEffects = true;
    }
  }

  try {
    // 1. 初始激活挂载
    renderSlot(true);
    assert.equal(root.listeners.has('scroll:true'), true, '须在捕获阶段注册 scroll 监听');

    // 2. 用户滚动 3 个内部容器
    viewContainer.scrollTop = 280;
    root.dispatchCaptureScroll(viewContainer);
    timelineViewport.scrollLeft = 510;
    timelineViewport.scrollTop = 75;
    root.dispatchCaptureScroll(timelineViewport);
    detachedChild.scrollLeft = 90;
    root.dispatchCaptureScroll(detachedChild);

    // 3. 切去其他标签（active -> false）：WebView 归零并派发 scroll 事件
    renderSlot(false);
    assert.equal(root.hidden, true);
    viewContainer.scrollTop = 0;
    timelineViewport.scrollLeft = 0;
    timelineViewport.scrollTop = 0;
    root.dispatchCaptureScroll(viewContainer);
    root.dispatchCaptureScroll(timelineViewport);

    // 期间旧节点被归零并从 DOM 脱离
    detachedChild.scrollLeft = 0;
    root.removeChild(detachedChild);

    // 4. 切回世界主树（active -> true）：useLayoutEffect 立即同步恢复
    renderSlot(true);
    assert.equal(root.hidden, false);
    assert.equal(viewContainer.scrollTop, 280, 'useLayoutEffect 应同步恢复 .view-container 纵向滚动');
    assert.equal(timelineViewport.scrollLeft, 510, 'useLayoutEffect 应同步恢复时间轴横向滚动');
    assert.equal(timelineViewport.scrollTop, 75, 'useLayoutEffect 应同步恢复时间轴纵向滚动');
    assert.equal(detachedChild.scrollLeft, 0, '已脱离 DOM 节点须被跳过');
    assert.equal(rafQueue.length, 1, '应注册一帧 rAF 兜底恢复');

    // 5. 模拟 WebKitGTK 在首帧前再次把滚动坐标刷成 0 并触发一次归零事件（处于 restoring 期间应被忽略）
    timelineViewport.scrollLeft = 0;
    timelineViewport.scrollTop = 0;
    root.dispatchCaptureScroll(timelineViewport);

    // 执行 rAF 兜底帧：精确恢复，且结束后恢复正常用户滚动监听
    const frame = rafQueue.shift();
    assert.equal(cancelledRafs.has(frame.id), false);
    frame.cb();
    assert.equal(timelineViewport.scrollLeft, 510, 'rAF 兜底帧应恢复被 WebView 二次清零的横向滚动');
    assert.equal(timelineViewport.scrollTop, 75, 'rAF 兜底帧应恢复被 WebView 二次清零的纵向滚动');

    // 6. 恢复结束后，用户再次滚动可被正常记录
    timelineViewport.scrollLeft = 840;
    root.dispatchCaptureScroll(timelineViewport);
    renderSlot(false);
    timelineViewport.scrollLeft = 0;
    renderSlot(true);
    assert.equal(timelineViewport.scrollLeft, 840, 'rAF 完成后应继续记录新的用户滚动位置');

    // 7. 标签关闭卸载：清理 rAF 与捕获监听
    if (typeof layoutCleanup === 'function') layoutCleanup();
    if (typeof effectCleanup === 'function') effectCleanup();
    assert.equal(root.listeners.size, 0, '卸载后应移除 capture scroll 监听器');
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    delete globalThis.__VIEW_SLOT_REACT_MOCK__;
  }
});
