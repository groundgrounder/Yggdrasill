import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {createStudioWorkspace} from '../server/workspace.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = path.resolve(HERE, '..');
const REPO_ROOT = path.resolve(STUDIO_ROOT, '..');
const SANGUO_WORLDBOOK = path.join(REPO_ROOT, 'examples', '三国演义', '世界书');
const WUGANG_WORLDBOOK = path.join(REPO_ROOT, 'test', 'fixtures', '雾港', '世界书');

async function loadRolesViewRenderer() {
  const stubPlugin = {
    name: 'stub-roles-view-react',
    setup(b) {
      b.onResolve({filter: /^(react|react\/jsx-runtime|lucide-react)$/}, args => ({
        path: args.path,
        namespace: 'stub',
      }));
      b.onLoad({filter: /.*/, namespace: 'stub'}, () => ({
        contents: `
          export const Fragment = 'Fragment';
          export function jsx(type, props) { return {type, props}; }
          export function jsxs(type, props) { return {type, props}; }
          export function useState(init) { return [typeof init === 'function' ? init() : init, () => {}]; }
          export function useMemo(fn) { return fn(); }
          export const FileCode2 = 'FileCode2';
        `,
        loader: 'js',
      }));
    },
  };
  const result = await build({
    entryPoints: [path.join(STUDIO_ROOT, 'src', 'components', 'views', 'RolesView.tsx')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    jsx: 'automatic',
    plugins: [stubPlugin],
  });
  const code = result.outputFiles[0].text;
  const dataUrl = `data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`;
  return import(dataUrl);
}

function collectText(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(collectText).join('');
  if (typeof node === 'object') return collectText(node.props?.children);
  return '';
}

function findElements(node, pred, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) findElements(item, pred, out);
    return out;
  }
  if (pred(node)) out.push(node);
  if (node.props?.children !== undefined) findElements(node.props.children, pred, out);
  return out;
}

test('A3-1 语义树角色组子节点按 角色组.yaml → 组级 基本信息.txt(组级) → 档案/...(增量) 排序与标徽章', async () => {
  const ws = await createStudioWorkspace({worldbook: SANGUO_WORLDBOOK, readonly: true});
  const tree = await ws.listFiles();
  const rolesGroup = tree.semantic.find(g => g.name === '角色');
  assert.ok(rolesGroup);
  assert.equal(rolesGroup.items.length, 37);

  // 刘备：既有组级基本信息，又有白身期分期增量，其余 3 期无增量
  const liubei = rolesGroup.items.find(item => item.id === 'role:刘备');
  assert.ok(liubei);
  assert.equal(liubei.children[0].label, '角色组.yaml');
  assert.equal(liubei.children[0].badge, undefined);
  assert.equal(liubei.children[1].label, '基本信息.txt');
  assert.equal(liubei.children[1].path, '世界书/角色/刘备/基本信息.txt');
  assert.equal(liubei.children[1].badge, '组级');

  const deltaNode = liubei.children.find(c => c.label === '档案/刘备·白身期/基本信息.txt');
  assert.ok(deltaNode);
  assert.equal(deltaNode.badge, '增量');

  const impressionNode = liubei.children.find(c => c.label === '档案/刘备·结义起兵期/角色印象.txt');
  assert.ok(impressionNode);
  assert.equal(impressionNode.badge, undefined);

  // 旧单层（雾港）：角色组.yaml 仍置顶，无 组级 / 增量 徽章
  const wgWs = await createStudioWorkspace({worldbook: WUGANG_WORLDBOOK, readonly: true});
  const wgTree = await wgWs.listFiles();
  const wgRoles = wgTree.semantic.find(g => g.name === '角色');
  const apprentice = wgRoles.items.find(item => item.id === 'role:灯塔学徒');
  assert.ok(apprentice);
  assert.equal(apprentice.children[0].label, '角色组.yaml');
  assert.equal(apprentice.children.some(c => c.badge === '组级' || c.badge === '增量'), false);
});

test('A3-2 RolesView 完整渲染两层档案、组级基本信息按钮、覆写增量/继承组级、合并态预览与继承初始能力', async () => {
  const ws = await createStudioWorkspace({worldbook: SANGUO_WORLDBOOK, readonly: true});
  const snapshot = await ws.getViewSnapshot();
  // 把刘备排首位方便无状态渲染直接选中刘备
  const liubei = snapshot.角色组.find(g => g.角色组ID === '刘备');
  assert.ok(liubei);
  const reorderedSnapshot = {
    ...snapshot,
    角色组: [liubei, ...snapshot.角色组.filter(g => g.角色组ID !== '刘备')],
  };

  const {RolesView} = await loadRolesViewRenderer();
  const opened = [];
  const tree = RolesView({
    snapshot: reorderedSnapshot,
    onOpenFile: file => opened.push(file),
  });
  const fullText = collectText(tree);

  assert.ok(fullText.includes('两层档案'), '角色组头部须显示 两层档案 徽章');
  assert.ok(fullText.includes('打开 组级基本信息'), '须显示 打开 组级基本信息 按钮');
  assert.ok(fullText.includes('覆写增量'), '有增量分期须显示 覆写增量 徽章');
  assert.ok(fullText.includes('继承组级'), '无增量分期须显示 继承组级 徽章');
  assert.ok(fullText.includes('基本信息（增量）'), '增量分期文档按钮须标示 基本信息（增量）');
  assert.ok(fullText.includes('合并态基本信息预览'), '须提供可折叠的 合并态基本信息预览');
  assert.ok(fullText.includes('有效初始能力（含前置继承）'), '继承分期须显示 有效初始能力（含前置继承）');

  // 点击 打开 组级基本信息 回调精确指向 世界书/角色/刘备/基本信息.txt
  const openGroupBasicBtn = findElements(
    tree,
    node => node.type === 'button' && collectText(node).includes('打开 组级基本信息'),
  )[0];
  assert.ok(openGroupBasicBtn);
  openGroupBasicBtn.props.onClick();
  assert.deepEqual(opened, ['世界书/角色/刘备/基本信息.txt']);

  // 每个分期档案均有默认折叠的 <details class="role-merged-preview"> 且包含合并态文本
  const detailsNodes = findElements(tree, node => node.type === 'details');
  assert.equal(detailsNodes.length, liubei.档案.length);
  for (const d of detailsNodes) {
    assert.equal(d.props.open, undefined, '合并态基本信息预览默认折叠');
    assert.ok(collectText(d).includes('刘备'));
  }
});
