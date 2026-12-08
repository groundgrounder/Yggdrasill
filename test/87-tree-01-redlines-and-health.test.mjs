import {test, assert, fs, path, project, example, assertFindings, FOG_HOIST_HINTS} from './helpers.mjs';
import {checkEvents} from '../checker/rules/events.mjs';
import {checkWorldbook} from '../checker/index.mjs';

function makeSyntheticDecl() {
  return {
    calendar: {前缀: '纪元', 年位数: 3, 月数: 12, 每月天数: 30},
    classification: {
      主类型: ['世界', '势力', '个人'],
      世界事件: '世界',
      标签: ['节点'],
      事件结果: {纪事存照: []},
    },
    variables: {角色: {}, 本局: {}},
    marks: {},
  };
}

function makeSyntheticEvent(index, policy = '自动确认') {
  const id = `测试事件${String(index).padStart(2, '0')}`;
  return {
    id,
    文件: `历史/事件/${id}/事件.txt`,
    原文: 'stub',
    内容: {
      事件ID: id,
      事件概要: `第 ${index} 件测试事件。`,
      主类型: '个人',
      标签: ['节点'],
      事件结果: ['纪事存照'],
      触发时间: {最早: '纪元001年', 最晚: '纪元002年'},
      确认策略: policy,
      核心参与者: [],
      默认分支: '默认',
      分支: [{分支ID: '默认', 分支条件: '按时发生', 分支结果: '事件完成', 变化: []}],
    },
  };
}

function makeSyntheticCatalog(policies) {
  return {
    groups: [],
    entries: {},
    chains: [],
    worldlines: [],
    openingPlans: [],
    openingOptions: null,
    events: policies.map((policy, idx) => makeSyntheticEvent(idx + 1, policy)),
  };
}

test('YG-TREE-01-A2：规范正本与检查规则表完整覆盖五条红线及自动确认偏高规则', async () => {
  const text = await fs.readFile(path.join(project, 'docs/写作规范.md'), 'utf8');
  assert.match(text, /拼盘/u, 'docs/写作规范.md 应包含拼盘禁令');
  assert.match(text, /前史/u, 'docs/写作规范.md 应包含前史归档案原则');
  assert.match(text, /三问/u, 'docs/写作规范.md 应包含三问准入门槛');
  assert.match(text, /触发时间/u, 'docs/写作规范.md 应包含真因果与触发时间区分');
  assert.match(text, /自动确认/u, 'docs/写作规范.md 应包含自动确认口径');
  assert.match(text, /条件确认/u, 'docs/写作规范.md 应包含条件确认口径');
  assert.match(text, /仅作候选/u, 'docs/写作规范.md 应包含仅作候选口径');
  assert.match(text, /主类型/u, 'docs/写作规范.md 应包含主类型归类口径');
  assert.match(text, /01月01日/u, 'docs/写作规范.md 应包含禁编造 01月01日 口径');

  const rulesDoc = await fs.readFile(path.join(project, 'docs/参考/检查规则.md'), 'utf8');
  assert.match(
    rulesDoc,
    /\| `事件\.世界依赖个人` \| 提示 \|[^\n]+\n\| `事件\.自动确认偏高` \| 提示 \|/u,
    'docs/参考/检查规则.md 应在 事件.世界依赖个人 后登记 事件.自动确认偏高（级别：提示）',
  );
});

test('YG-TREE-01-A4：事件.自动确认偏高 轻提示规则与边界条件全覆盖', async () => {
  const decl = makeSyntheticDecl();

  // 1. 50 事件全自动确认 -> 精准报 1 条提示，0 错误
  const allAuto50 = checkEvents(makeSyntheticCatalog(Array(50).fill('自动确认')), decl);
  assert.equal(allAuto50.filter(i => i.级别 === '错误').length, 0);
  const allAutoHints = allAuto50.filter(i => i.规则 === '事件.自动确认偏高');
  assert.equal(allAutoHints.length, 1);
  assert.equal(allAutoHints[0].级别, '提示');
  assert.equal(allAutoHints[0].文件, '历史/事件');
  assert.match(allAutoHints[0].说明, /50/u);
  assert.match(allAutoHints[0].说明, /100\.0%/u);
  assert.match(allAutoHints[0].说明, /条件确认/u);

  // 2. 50 事件：45 自动 + 5 仅作候选 + 0 条件（占比 90.0%） -> 精准报 1 条提示，0 错误
  const border90 = checkEvents(
    makeSyntheticCatalog([...Array(45).fill('自动确认'), ...Array(5).fill('仅作候选')]),
    decl,
  );
  assert.equal(border90.filter(i => i.级别 === '错误').length, 0);
  const border90Hints = border90.filter(i => i.规则 === '事件.自动确认偏高');
  assert.equal(border90Hints.length, 1);
  assert.equal(border90Hints[0].级别, '提示');
  assert.match(border90Hints[0].说明, /90\.0%/u);

  // 3. 49 事件全自动确认 -> 不触发
  const under50 = checkEvents(makeSyntheticCatalog(Array(49).fill('自动确认')), decl);
  assert.equal(under50.length, 0);

  // 4. 50 事件：49 自动 + 1 条件确认 -> 不触发
  const withConditional = checkEvents(
    makeSyntheticCatalog([...Array(49).fill('自动确认'), '条件确认']),
    decl,
  );
  assert.equal(withConditional.length, 0);

  // 5. 50 事件：44 自动 + 6 仅作候选 + 0 条件（占比 88.0%） -> 不触发
  const under90 = checkEvents(
    makeSyntheticCatalog([...Array(44).fill('自动确认'), ...Array(6).fill('仅作候选')]),
    decl,
  );
  assert.equal(under90.length, 0);

  // 6. test/fixtures/雾港 保持 0 错误（仅含既有多分期角色组可上提提示，不含事件.自动确认偏高）
  const wugangCheck = await checkWorldbook(example);
  assertFindings(wugangCheck, [...FOG_HOIST_HINTS], '雾港无自动确认偏高提示');
});
