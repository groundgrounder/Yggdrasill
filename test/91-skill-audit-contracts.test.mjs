import {test, assert, fs, path, project, example, assertFindings, FOG_HOIST_HINTS} from './helpers.mjs';
import {
  FORBIDDEN_TERMS,
  SYSTEM_TERMS,
  WRITING_TERMS,
  CONDITION_TYPES,
  EVENT_BRANCH_FIELDS,
} from '../core/contract.mjs';
import {parseYaml} from '../core/yaml.mjs';
import {checkEvents, isCompoundEventName} from '../checker/rules/events.mjs';
import {checkWorldbook} from '../checker/index.mjs';
import {validateThemeEntry, validateThemeCss} from '../adapter/themes.mjs';

function makeSyntheticDecl({worldType = '世界'} = {}) {
  const classification = {
    主类型: ['世界', '势力', '个人'],
    标签: ['节点'],
    事件结果: {纪事存照: [], 关系变化: [], 职位变化: [], 装备变动: []},
  };
  if (worldType) classification.世界事件 = worldType;
  return {
    calendar: {前缀: '纪元', 年位数: 3, 月数: 12, 每月天数: 30},
    classification,
    variables: {角色: {}, 本局: {}},
    marks: {},
  };
}

function makeEvent({
  id,
  title = undefined,
  mainType = '个人',
  core = [],
  policy = '条件确认',
  results = ['纪事存照'],
  threshold = undefined,
  branches = [{分支ID: '默认', 分支条件: '自然发生', 分支结果: '完成', 变化: []}],
}) {
  const content = {
    事件ID: id,
    事件概要: `${id}概要。`,
    主类型: mainType,
    标签: ['节点'],
    事件结果: results,
    触发时间: {最早: '纪元001年', 最晚: '纪元002年'},
    确认策略: policy,
    核心参与者: core,
    默认分支: branches[0].分支ID,
    分支: branches,
  };
  if (title !== undefined) content.事件标题 = title;
  if (threshold !== undefined) content.门槛 = threshold;
  return {
    id,
    文件: `历史/事件/${id}/事件.txt`,
    原文: 'stub',
    内容: content,
  };
}

function makeCatalog(events, groups = ['角色甲', '角色乙', '角色丙', '角色丁', '角色戊']) {
  return {
    groups: groups.map(id => ({id, 内容: {显示名: id, 档案: []}, 档案: []})),
    entries: {},
    chains: [],
    worldlines: [],
    openingPlans: [],
    openingOptions: null,
    events,
  };
}

test('YG-SKILL-AUDIT-01-1：core/contract 核心术语与协议常量完整导出', () => {
  assert.ok(FORBIDDEN_TERMS.length > 0);
  assert.ok(SYSTEM_TERMS.length > 0);
  assert.ok(WRITING_TERMS.length > 0);
  assert.ok(CONDITION_TYPES.length >= 12);
  for (const field of ['事件概要', '影响范围', '公开信息', '隐秘信息']) {
    assert.ok(EVENT_BRANCH_FIELDS.includes(field), `EVENT_BRANCH_FIELDS 缺少：${field}`);
  }
});

test('YG-SKILL-AUDIT-01-6：事件.疑似拼盘 规则正反例精准识别且不产生错误级问题', () => {
  const positives = [
    '晋升与成婚',
    '学艺及宴会',
    '授勋暨巡游',
    '遇敌并夺宝',
    '出征兼巡边',
    '拜师、比武',
    '赴宴以及结盟',
    '结盟/分赃',
  ];
  const negatives = [
    '并州起兵',
    '两家和解',
    '祸及乡里',
    '参与议事',
    '吞并邻邦',
    '兼任太守',
    '及时驰援',
    '温和传教',
    '董卓兼并旧部',
  ];

  for (const name of positives) {
    assert.equal(isCompoundEventName(name), true, `应命中拼盘命名：${name}`);
  }
  for (const name of negatives) {
    assert.equal(isCompoundEventName(name), false, `不应误报固定词：${name}`);
  }

  const decl = makeSyntheticDecl({worldType: '世界'});
  const events = [
    ...positives.map(id => makeEvent({id})),
    makeEvent({id: '标题拼盘测试', title: '拜师、比武'}),
    ...negatives.map(id => makeEvent({id})),
  ];
  const issues = checkEvents(makeCatalog(events), decl);
  assert.equal(issues.filter(i => i.级别 === '错误').length, 0);

  const compoundHints = issues.filter(i => i.规则 === '事件.疑似拼盘');
  assert.equal(compoundHints.every(i => i.级别 === '提示'), true);
  assert.deepEqual(
    compoundHints.map(i => i.文件).sort(),
    [...positives, '标题拼盘测试'].map(id => `历史/事件/${id}/事件.txt`).sort(),
  );
});

test('YG-SKILL-AUDIT-01-7：事件.世界事件含核心参与者 正反例与 test/fixtures/雾港 0 错误 0 提示', async () => {
  const decl = makeSyntheticDecl({worldType: '世界'});
  const events = [
    makeEvent({id: '世界大事带人', mainType: '世界', core: ['角色甲']}),
    makeEvent({id: '世界大事留空', mainType: '世界', core: []}),
    makeEvent({id: '个人事件带人', mainType: '个人', core: ['角色甲']}),
  ];
  const issues = checkEvents(makeCatalog(events), decl);
  assert.equal(issues.filter(i => i.级别 === '错误').length, 0);

  const worldCoreHints = issues.filter(i => i.规则 === '事件.世界事件含核心参与者');
  assert.equal(worldCoreHints.length, 1);
  assert.equal(worldCoreHints[0].级别, '提示');
  assert.equal(worldCoreHints[0].文件, '历史/事件/世界大事带人/事件.txt');

  // 未声明 世界事件 时不触发
  const noWorldDecl = makeSyntheticDecl({worldType: null});
  const noWorldIssues = checkEvents(makeCatalog([makeEvent({id: '世界大事带人', mainType: '世界', core: ['角色甲']})]), noWorldDecl);
  assert.equal(noWorldIssues.filter(i => i.规则 === '事件.世界事件含核心参与者').length, 0);

  // test/fixtures/雾港 保持 0 错误（仅含既有多分期角色组可上提提示，不含世界事件含核心参与者）
  const wugangCheck = await checkWorldbook(example);
  assertFindings(wugangCheck, [...FOG_HOIST_HINTS], '雾港无世界事件含核心参与者提示');
});

test('YG-SKILL-AUDIT-01-10：core/yaml 重复键严格拦截与 examples/three-kingdoms 示范主题契约校验', async () => {
  const dupCases = [
    ['顶层重复键', 'id: dup-top\nname: 甲\nname: 乙\n'],
    ['嵌套 tokens 重复键', 'id: dup-tok\nname: 令牌重复\ntokens:\n  --ygg-accent: "#111"\n  --ygg-accent: "#222"\n'],
    ['嵌套 layout 重复键', 'id: dup-lay\nname: 布局重复\nlayout:\n  每楼形态: bar\n  每楼形态: card\n'],
    ['行内映射重复键', 'id: dup-flow\nname: 行内重复\nlayout: { 每楼形态: bar, 每楼形态: card }\n'],
  ];
  for (const [label, yamlText] of dupCases) {
    assert.throws(() => parseYaml(yamlText), /.+/, `core/yaml 应拒绝 ${label}`);
  }

  const allLegalAliases = [
    {id: 'alias-en', name: 'EN', description: 'd', default: true, base: 'modern', tokens: {'--ygg-accent': '#123'}, layout: {每楼形态: 'bar'}, css: ''},
    {ID: 'alias-zh', 名称: '中文', 说明: '说', 默认: false, 基座: 'classic', 令牌: {'--ygg-accent': '#123'}, 布局: {正文美化: true}, 样式: ''},
    {id: 'alias-alt', 名称: '别名', 简介: '简', 继承: 'cyber'},
  ];
  for (const raw of allLegalAliases) {
    const validated = validateThemeEntry(raw);
    assert.equal(validated.id, raw.id ?? raw.ID);
  }

  const sanguoThemeDir = path.join(project, 'examples/three-kingdoms/appearance');
  const sanguoRaw = parseYaml(await fs.readFile(path.join(sanguoThemeDir, 'theme.yaml'), 'utf8'));
  const sanguoCss = await fs.readFile(path.join(sanguoThemeDir, 'theme.css'), 'utf8');
  const sanguoValidated = validateThemeEntry({...sanguoRaw, css: sanguoCss});
  assert.equal(sanguoValidated.id, 'sanguo-scroll');
  assert.equal(validateThemeCss(sanguoCss).ok, true);
});
