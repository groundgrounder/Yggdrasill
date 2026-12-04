import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {
  computeAutoPxPerYear,
  computeTimelineLayout,
  safeDisplayText,
  safeStringList,
  TIMELINE_MAX_CANVAS_WIDTH,
  TIMELINE_MAX_TICKS,
} from '../src/utils/worldTreeLayout.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = path.resolve(HERE, '..');

async function loadHelpersFromTsx(relPath) {
  const stubPlugin = {
    name: 'stub-ui-deps-audit',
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
          export const memo = fn => fn;
          export class Component {}
          export const useState = () => [null, () => {}];
          export const useMemo = fn => fn();
          export const useEffect = () => {};
          export const useLayoutEffect = () => {};
          export const useCallback = fn => fn;
          export const useRef = () => ({current: null});
          export const useId = () => 'id';
          export const useStudioBridge = () => ({});
          export const AlertTriangle = null;
          export const BookOpen = null;
          export const ChevronDown = null;
          export const ChevronRight = null;
          export const Clock = null;
          export const Copy = null;
          export const FileArchive = null;
          export const FilePlus = null;
          export const FileText = null;
          export const Folder = null;
          export const FolderOpen = null;
          export const FolderPlus = null;
          export const FolderTree = null;
          export const Image = null;
          export const Layers = null;
          export const LayoutGrid = null;
          export const Package = null;
          export const PackageOpen = null;
          export const Pencil = null;
          export const Plus = null;
          export const Save = null;
          export const Search = null;
          export const Trash2 = null;
          export const Trees = null;
          export const Upload = null;
          export const Wrench = null;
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
          export const cleanDisplayPath = raw => {
            const trimmed = raw.trim();
            if (trimmed.startsWith('\\\\\\\\?\\\\UNC\\\\')) return '\\\\\\\\' + trimmed.slice(8);
            if (trimmed.startsWith('\\\\\\\\?\\\\')) return trimmed.slice(4);
            return trimmed;
          };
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

function makeEvent(id, start, end, extra = {}) {
  return {
    事件ID: id,
    文件: `事件/${id}/事件.txt`,
    原文: '',
    revision: 'rev-1',
    事件标题: extra.title ?? id,
    事件概要: extra.summary ?? '',
    主类型: extra.mainType ?? '世界事件',
    标签: extra.tags ?? [],
    事件结果: [],
    影响范围: '局部',
    触发时间: {
      最早: extra.earliest ?? null,
      最晚: extra.latest ?? null,
      start,
      end,
      startYear: start !== null ? Math.floor(start / 365) : null,
      endYear: end !== null ? Math.floor(end / 365) : null,
    },
    地点: [],
    确认策略: '自动确认',
    核心参与者: [],
    门槛: null,
    叙事条件: null,
    默认分支: null,
    分支: [],
    角色位置: [],
    关联事件: [],
    事件串: extra.chains ?? [],
    相关角色组: [],
    结构: {
      状态: '可达',
      可达: true,
      分支: [],
      异常: [],
    },
    分类完整: true,
  };
}

test('A2-M01 Ctrl/Cmd+S 防双发 409：全局 keydown 检查 defaultPrevented/Alt/Shift 且 handleSaveFile 具按路径并发互斥锁', async () => {
  const appSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/App.tsx'), 'utf8');

  assert.match(
    appSrc,
    /const onKeyDown = \(event: KeyboardEvent\) => \{\s*if \(event\.defaultPrevented\) return;\s*if \(event\.altKey \|\| event\.shiftKey\) return;/,
    '全局 onKeyDown 顶部须优先检查 event.defaultPrevented 与 altKey/shiftKey',
  );
  assert.match(
    appSrc,
    /const savingPathsRef = useRef<Set<string>>\(new Set\(\)\);/,
    'App.tsx 须声明 savingPathsRef 按路径并发锁',
  );
  assert.match(
    appSrc,
    /if \(savingPathsRef\.current\.has\(tab\.path\)\) return false;\s*savingPathsRef\.current\.add\(tab\.path\);/,
    'handleSaveFile 须按路径加并发互斥锁忽略重复请求',
  );
  assert.match(
    appSrc,
    /finally\s*\{\s*savingPathsRef\.current\.delete\(tab\.path\);/,
    'handleSaveFile 须在 finally 中释放路径互斥锁',
  );
});

test('A2-M02 未保存保护闸门、beforeunload、纯 closeTab 与按路径安全回滚', async () => {
  const appSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/App.tsx'), 'utf8');
  const rightSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/components/RightSidebar.tsx'), 'utf8');
  const appHelpers = await loadHelpersFromTsx('src/App.tsx');

  // 1. beforeunload 与统一未保存确认弹窗
  assert.match(appSrc, /window\.addEventListener\('beforeunload',\s*onBeforeUnload\)/);
  assert.match(appSrc, /const guardUnsavedAction = useCallback/);
  assert.match(appSrc, /const handlePickWorkspace = useCallback[\s\S]*?guardUnsavedAction/);
  assert.match(appSrc, /const handleTriggerOpenCard = useCallback[\s\S]*?guardUnsavedAction/);
  assert.match(appSrc, /const handleOpenNewProject = useCallback[\s\S]*?guardUnsavedAction/);
  assert.match(appSrc, /const handleOpenRecent = useCallback[\s\S]*?guardUnsavedAction/);
  assert.match(appSrc, /const closeTab = useCallback[\s\S]*?guardUnsavedAction/);

  // 2. performCloseTab 严禁在 setTabs updater 内调用 setExternalChanged / setActiveTabId
  const closeBlock = appSrc.match(/const performCloseTab = useCallback\([\s\S]*?\}, \[\]\);/);
  assert.ok(closeBlock, '应存在重构后的 performCloseTab');
  assert.equal(
    /setTabs\(prev => \{[\s\S]*?(?:setExternalChanged|setActiveTabId)/.test(closeBlock[0]),
    false,
    'performCloseTab 严禁在 setTabs updater 内嵌套调用其他 setState',
  );

  // 3. RightSidebar 回滚传回受影响路径列表
  assert.match(rightSrc, /await onAfterRollback\(\[relPath\]\);/);
  assert.match(rightSrc, /await onAfterRollback\(\[\.\.\.res\.restored,\s*\.\.\.res\.deleted\]\);/);

  // 4. computeRollbackTabUpdate 行为实证：仅重载受影响路径，绝不覆写无关脏标签，删除当前标签时自动回退至相邻标签
  const tabs = [
    {id: 'view:tree', kind: 'view', viewId: 'tree', title: '世界主树'},
    {
      id: 'file:世界书/a.yaml',
      kind: 'file',
      path: '世界书/a.yaml',
      title: 'a.yaml',
      content: '本地未保存的珍贵草稿',
      savedContent: '磁盘旧内容',
      sha256: 'sha-a',
      readonly: false,
    },
    {
      id: 'file:世界书/b.yaml',
      kind: 'file',
      path: '世界书/b.yaml',
      title: 'b.yaml',
      content: '被回滚修改前',
      savedContent: '被回滚修改前',
      sha256: 'sha-b-old',
      readonly: false,
    },
    {
      id: 'file:世界书/c.yaml',
      kind: 'file',
      path: '世界书/c.yaml',
      title: 'c.yaml',
      content: '新增后回滚删除',
      savedContent: '新增后回滚删除',
      sha256: 'sha-c',
      readonly: false,
    },
  ];
  const refreshed = new Map([
    ['世界书/b.yaml', {content: '快照恢复内容', sha256: 'sha-b-restored', readonly: false}],
    ['世界书/c.yaml', null],
  ]);

  const updated = appHelpers.computeRollbackTabUpdate(tabs, 'file:世界书/c.yaml', refreshed);
  assert.equal(updated.nextTabs.length, 3, '已删除文件标签应移除');
  assert.equal(updated.nextTabs[1].content, '本地未保存的珍贵草稿', '无关脏标签内容必须 100% 保留');
  assert.equal(updated.nextTabs[1].savedContent, '磁盘旧内容', '无关脏标签 savedContent 不得被改写');
  assert.equal(updated.nextTabs[2].content, '快照恢复内容', '受影响标签应刷新为快照内容');
  assert.equal(updated.nextTabs[2].sha256, 'sha-b-restored');
  assert.equal(updated.nextActiveTabId, 'file:世界书/b.yaml', '当前标签被删除时须自动回退至相邻标签');
});

test('A2-M03 外部变更纯函数同步、外部删除「保留本地」重置 sha256 与 409 自动刷冲突横幅', async () => {
  const appSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/App.tsx'), 'utf8');
  const appHelpers = await loadHelpersFromTsx('src/App.tsx');

  const tabs = [
    {
      id: 'file:世界书/clean.yaml',
      kind: 'file',
      path: '世界书/clean.yaml',
      title: 'clean.yaml',
      content: 'old',
      savedContent: 'old',
      sha256: 'sha-1',
      readonly: false,
    },
    {
      id: 'file:世界书/dirty-mod.yaml',
      kind: 'file',
      path: '世界书/dirty-mod.yaml',
      title: 'dirty-mod.yaml',
      content: 'local-edit',
      savedContent: 'orig',
      sha256: 'sha-2',
      readonly: false,
    },
    {
      id: 'file:世界书/dirty-del.yaml',
      kind: 'file',
      path: '世界书/dirty-del.yaml',
      title: 'dirty-del.yaml',
      content: 'local-edit-del',
      savedContent: 'orig-del',
      sha256: 'sha-3',
      readonly: false,
    },
  ];

  const sync = appHelpers.computeExternalChangeSync(tabs, [
    {path: '世界书/clean.yaml', ok: true, data: {path: '世界书/clean.yaml', content: 'new', sha256: 'sha-1-new', readonly: false}},
    {path: '世界书/dirty-mod.yaml', ok: true, data: {path: '世界书/dirty-mod.yaml', content: 'disk-new', sha256: 'sha-2-new', readonly: false}},
    {path: '世界书/dirty-del.yaml', ok: false},
  ]);

  assert.equal(sync.cleanReloads.get('世界书/clean.yaml')?.content, 'new', '干净标签应自动重载');
  assert.equal(sync.dirtyUpdates['世界书/dirty-mod.yaml']?.sha256, 'sha-2-new', '脏标签外部修改须生成冲突态');
  assert.equal(sync.dirtyUpdates['世界书/dirty-del.yaml']?.deleted, true, '脏标签外部删除须标记 deleted: true');
  assert.deepEqual(sync.clearedPaths, ['世界书/clean.yaml']);

  // 外部删除文件点「保留本地」必须将 sha256 重置为 ''，解锁重新落盘保存
  const afterKeepDeleted = appHelpers.applyKeepLocalToTabs(
    tabs,
    '世界书/dirty-del.yaml',
    sync.dirtyUpdates['世界书/dirty-del.yaml'],
  );
  const delTab = afterKeepDeleted.find(t => t.path === '世界书/dirty-del.yaml');
  assert.equal(delTab.sha256, '', '外部删除文件保留本地后 sha256 须重置为空串');

  // 外部修改文件点「保留本地」须更新为最新磁盘 sha256
  const afterKeepMod = appHelpers.applyKeepLocalToTabs(
    tabs,
    '世界书/dirty-mod.yaml',
    sync.dirtyUpdates['世界书/dirty-mod.yaml'],
  );
  const modTab = afterKeepMod.find(t => t.path === '世界书/dirty-mod.yaml');
  assert.equal(modTab.sha256, 'sha-2-new');

  // 409 冲突自动刷新对应路径外部变更横幅
  assert.match(
    appSrc,
    /if \(isConflictError\(error\)\)[\s\S]*?void syncExternalChanges\(\[tab\.path\]\);/,
    'handleSaveFile 遇到 409 冲突须自动触发 syncExternalChanges([tab.path])',
  );
});

test('A3-M04 ErrorBoundary 全覆盖与原始非字符串 YAML 值安全归一化', async () => {
  const ebSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/components/ErrorBoundary.tsx'), 'utf8');
  const appSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/App.tsx'), 'utf8');

  assert.match(ebSrc, /static getDerivedStateFromError/);
  assert.match(ebSrc, /重试渲染/);
  assert.match(appSrc, /<ErrorBoundary scope="app">/);
  const viewBoundaries = appSrc.match(/<ErrorBoundary scope="view"/g) ?? [];
  assert.equal(viewBoundaries.length, 6, '6 个内置视图均须包裹在视图级 ErrorBoundary 内');

  // 异常 YAML 类型归一化：对象、数组、数字、布尔、null、循环引用均安全返回 string
  assert.equal(safeDisplayText('阿明', 'fallback'), '阿明');
  assert.equal(safeDisplayText('', 'fallback'), 'fallback');
  assert.equal(safeDisplayText(null, 'fallback'), 'fallback');
  assert.equal(safeDisplayText(42), '42');
  assert.equal(safeDisplayText({阿明: null}, 'id1'), '{"阿明":null}');
  const cyclic = {};
  cyclic.self = cyclic;
  assert.equal(safeDisplayText(cyclic, 'safe-id'), 'safe-id');

  assert.deepEqual(
    safeStringList(['有效', {嵌套: 1}, null, undefined, '', 123]),
    ['有效', '{"嵌套":1}', '123'],
  );
  assert.deepEqual(safeStringList({非数组: true}), []);

  // 含非字符串字段的链与事件输入 computeTimelineLayout 不崩溃
  const malformedLayout = computeTimelineLayout(
    [{事件串ID: 'c1', 文件: 'c1.txt', 概述: {异常对象: true}, 事件: ['e1'], 结局: [], 结构: {起点: [], 结局可达: [], 孤立成员: []}}],
    [makeEvent('e1', 0, 365, {title: {阿明: null}, tags: [{bad: 1}, '主线'], chains: ['c1']})],
    {年天数: 365, 前缀: '纪元', 年位数: 4},
    {pxPerYear: 140},
  );
  assert.equal(malformedLayout.lanes.length, 1);
  assert.equal(typeof malformedLayout.lanes[0].label, 'string');
});

test('A3-M05 LocalRelationsView 聚焦解锁、自动刷新与拖拽失焦保护', async () => {
  const src = await fs.readFile(path.join(STUDIO_ROOT, 'src/components/views/LocalRelationsView.tsx'), 'utf8');

  // initialEventId 响应 effect 严禁依赖 eventId
  const jumpEffectMatch = src.match(/useEffect\(\(\) => \{\s*if \(initialEventId\) \{\s*setEventId\(initialEventId\);\s*\}\s*\}, \[([^\]]+)\]\);/);
  assert.ok(jumpEffectMatch, '应存在独立的外部跳转 useEffect');
  assert.equal(jumpEffectMatch[1].includes('eventId'), false, '外部跳转 effect 严禁将 eventId 放入依赖数组');
  assert.ok(jumpEffectMatch[1].includes('jumpSeq'), '外部跳转 effect 须依赖 jumpSeq');

  // getLocalRelations 纳入 refreshSeq
  assert.match(
    src,
    /bridge\.getLocalRelations\(eventId, depth\)[\s\S]*?\}, \[bridge, eventId, depth, refreshSeq\]\);/,
    'getLocalRelations 须随 refreshSeq 自动刷新并取消过期请求',
  );

  // 拖拽失焦保护：onLostPointerCapture 与 (e.buttons & 1) === 0
  assert.match(src, /onLostPointerCapture=\{handleNodePointerFinish\}/);
  assert.match(src, /if \(\(e\.buttons & 1\) === 0\)\s*\{\s*handleNodePointerFinish\(e\);\s*return;\s*\}/);
});

test('A4-M06-1 长纪年 100 万年时间轴画布与刻度上限保护且无大数组展开 RangeError', async () => {
  const layoutSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/utils/worldTreeLayout.ts'), 'utf8');
  assert.equal(/Math\.(?:min|max)\(\s*\.\.\./.test(layoutSrc), false, 'worldTreeLayout.ts 不得对动态数组使用 Math.min/max(...arr)');

  const millionYearEvents = [
    makeEvent('ancient', -500_000 * 365, -499_990 * 365, {earliest: '前500000年', latest: '前499990年'}),
    makeEvent('future', 500_000 * 365, 500_010 * 365, {earliest: '500000年', latest: '500010年'}),
  ];
  const calendar = {年天数: 365, 前缀: '纪元', 年位数: 6};

  const autoZoom = computeAutoPxPerYear(millionYearEvents, calendar, 1280);
  assert.ok(Number.isFinite(autoZoom) && autoZoom > 0 && autoZoom < 1, `100 万年跨度自适应 px/年应远小于 1，实际 ${autoZoom}`);

  for (const requestedZoom of [autoZoom, 40, 140, 480]) {
    const layout = computeTimelineLayout([], millionYearEvents, calendar, {pxPerYear: requestedZoom});
    assert.ok(
      layout.totalWidth <= TIMELINE_MAX_CANVAS_WIDTH,
      `100 万年跨度请求缩放 ${requestedZoom} 画布宽超限：${layout.totalWidth} > ${TIMELINE_MAX_CANVAS_WIDTH}`,
    );
    assert.ok(
      layout.ticks.length <= TIMELINE_MAX_TICKS,
      `100 万年跨度请求缩放 ${requestedZoom} 刻度数超限：${layout.ticks.length} > ${TIMELINE_MAX_TICKS}`,
    );
    assert.ok(layout.ticks.length >= 2, '仍应保留可读时间刻度');
  }
});

test('A4-M06-2 Windows 盘符根与 POSIX 根路径拼接 + 空父目录禁用创建', async () => {
  const newProjHelpers = await loadHelpersFromTsx('src/components/NewProjectModal.tsx');
  const newProjSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/components/NewProjectModal.tsx'), 'utf8');

  assert.equal(newProjHelpers.joinProjectDir('D:\\', ''), 'D:\\');
  assert.equal(newProjHelpers.joinProjectDir('D:\\', '三国'), 'D:\\三国');
  assert.equal(newProjHelpers.joinProjectDir('D:/', '三国'), 'D:/三国');
  assert.equal(newProjHelpers.joinProjectDir('\\\\?\\D:\\', '三国'), 'D:\\三国');
  assert.equal(newProjHelpers.joinProjectDir('/', 'tmp'), '/tmp');
  assert.equal(newProjHelpers.joinProjectDir('/', ''), '/');

  assert.match(newProjSrc, /disabled=\{running \|\| !baseDir\.trim\(\) \|\| !targetDir\.trim\(\)\}/);
});

test('A4-M06-3 TopBar 960–1240px 响应式规则、memo 缓存、搜索防抖、PackModal 脏标签提示与 5 弹窗 ESC 守卫', async () => {
  const css = await fs.readFile(path.join(STUDIO_ROOT, 'src/styles/studio.css'), 'utf8');
  const topBarSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/components/TopBar.tsx'), 'utf8');
  const leftSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/components/LeftSidebar.tsx'), 'utf8');
  const rightSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/components/RightSidebar.tsx'), 'utf8');
  const editorSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/components/YamlEditor.tsx'), 'utf8');
  const appSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/App.tsx'), 'utf8');
  const packSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/components/PackUnpackModals.tsx'), 'utf8');
  const newProjSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/components/NewProjectModal.tsx'), 'utf8');
  const kitSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/components/AuthorKitModal.tsx'), 'utf8');
  const quickSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/components/QuickOpenModal.tsx'), 'utf8');
  const treeSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/components/views/WorldTreeView.tsx'), 'utf8');
  const themeSrc = await fs.readFile(path.join(STUDIO_ROOT, 'src/components/views/ThemePreviewView.tsx'), 'utf8');

  // 1. 顶栏 960–1240px 响应式规则
  assert.match(css, /\.topbar-brand > span\s*\{[\s\S]*?max-width\s*:[\s\S]*?text-overflow\s*:\s*ellipsis\s*;/);
  assert.match(css, /@media \(max-width:\s*1240px\)[\s\S]*?\.topbar-stat-badge\s*\{[\s\S]*?display\s*:\s*none\s*;/);
  assert.match(css, /@media \(max-width:\s*1240px\)[\s\S]*?\.topbar-action-btn > span\s*\{[\s\S]*?display\s*:\s*none\s*;/);

  // 2. React.memo + LeftSidebar 诊断统计缓存与搜索防抖 + RightSidebar diffReqSeqRef + YamlEditor 回流跳过
  assert.match(topBarSrc, /export const TopBar = memo\(/);
  assert.match(leftSrc, /export const LeftSidebar = memo\(/);
  assert.match(rightSrc, /export const RightSidebar = memo\(/);
  assert.match(leftSrc, /const SEARCH_DEBOUNCE_MS = 180;/);
  assert.match(leftSrc, /searchSeqRef/);
  assert.match(rightSrc, /diffReqSeqRef/);
  assert.match(editorSrc, /lastEmittedContentRef/);
  assert.match(editorSrc, /view\.dispatch\(setDiagnostics\(view\.state, diagnostics\)\);\s*\}, \[issues, path\]\);/);

  // 实测 LeftSidebar buildSemanticIssueStats 一次预计算 Map
  const leftHelpers = await loadHelpersFromTsx('src/components/LeftSidebar.tsx');
  const semantic = [
    {
      name: '角色',
      count: 2,
      items: [
        {
          id: 'folder-role-a',
          label: '角色A',
          kind: 'folder',
          children: [
            {id: 'file-a1', label: 'a1.yaml', path: '世界书/角色/a1.yaml', kind: 'file'},
            {id: 'file-a2', label: 'a2.yaml', path: '世界书/角色/a2.yaml', kind: 'file'},
          ],
        },
      ],
    },
  ];
  const issueByPath = new Map([
    ['世界书/角色/a1.yaml', {errors: 2, hints: 1}],
    ['世界书/角色/a2.yaml', {errors: 0, hints: 3}],
  ]);
  const stats = leftHelpers.buildSemanticIssueStats(semantic, issueByPath);
  assert.deepEqual(stats.itemStats.get('file-a1'), {errors: 2, hints: 1});
  assert.deepEqual(stats.itemStats.get('folder-role-a'), {errors: 2, hints: 4});
  assert.deepEqual(stats.groupStats.get('角色'), {errors: 2, hints: 4});

  // 3. 异步代际与跨项目重置
  assert.match(appSrc, /workspaceEpochRef/);
  assert.match(appSrc, /<WorldTreeView\s+key=\{workspaceKey\}/);
  assert.match(appSrc, /<ThemePreviewView[\s\S]*?refreshSeq=\{refreshSeq\}/);
  assert.match(themeSrc, /refreshSeq\?: number/);
  assert.match(treeSrc, /document\.body\.appendChild\(a\)[\s\S]*?window\.setTimeout\(\(\) => URL\.revokeObjectURL\(url\), 1000\)/);

  // 4. PackModal 脏标签提示、先保存全部按钮、running 期间禁关 + 全部 5 处业务弹窗 ESC 守卫
  assert.match(packSrc, /dirtyFileCount\?: number/);
  assert.match(packSrc, /onSaveAllDirty\?: \(\) => Promise<boolean>/);
  assert.match(packSrc, /先保存全部/);
  assert.match(packSrc, /className="modal-backdrop" onClick=\{busy \? undefined : onClose\}/);

  for (const [name, src] of [
    ['PackModal/OpenCardModal', packSrc],
    ['NewProjectModal', newProjSrc],
    ['AuthorKitModal', kitSrc],
    ['QuickOpenModal', quickSrc],
  ]) {
    assert.match(src, /event\.key === 'Escape'/, `${name} 须支持 Escape 键关闭弹窗`);
  }
  const escHandlersInPackUnpack = packSrc.match(/event\.key === 'Escape'/g) ?? [];
  assert.equal(escHandlersInPackUnpack.length, 2, 'PackModal 与 OpenCardModal 均须监听 Escape');
});
