import {execFileSync} from 'node:child_process';
import {assert, test, fs, path, project, fixture} from './helpers.mjs';
import {checkWorldbook} from '../checker/index.mjs';
import {compileWorldbook} from '../core/catalog.mjs';
import {formatYamlText} from '../core/format.mjs';
import {deepEqual, resolveEffectiveBasicInfo, resolveEffectiveInitialAbility} from '../core/profiles.mjs';
import {parseYaml, stringifyYaml} from '../core/yaml.mjs';
import {loadViewData} from '../view/data.mjs';

const SANGUO_WORLDBOOK = path.join(project, 'examples', '三国演义', '世界书');
const WUGANG_WORLDBOOK = path.join(project, 'test', 'fixtures', '雾港', '世界书');

function createMiniDom() {
  class FakeNode {
    constructor(nodeType, tagName = '') {
      this.nodeType = nodeType;
      this.tagName = tagName;
      this.childNodes = [];
      this.attributes = {};
      this.dataset = {};
      this.style = {};
      this.className = '';
      this.value = '';
      this.checked = false;
      this.selected = false;
      this.listeners = new Map();
    }
    set textContent(v) {
      this.childNodes = [new FakeText(String(v))];
    }
    get textContent() {
      return this.childNodes.map(c => c.textContent).join('');
    }
    setAttribute(k, v) {
      this.attributes[k] = String(v);
    }
    getAttribute(k) {
      return this.attributes[k] ?? null;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'string') this.childNodes.push(new FakeText(n));
        else if (n) this.childNodes.push(n);
      }
    }
    replaceChildren(...nodes) {
      this.childNodes = [];
      this.append(...nodes);
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
    querySelectorAll(selector) {
      const out = [];
      const tag = selector.toLowerCase();
      const walk = node => {
        for (const child of node.childNodes ?? []) {
          if (child.tagName === tag) out.push(child);
          walk(child);
        }
      };
      walk(this);
      return out;
    }
    findAll(pred) {
      const out = [];
      const walk = node => {
        if (pred(node)) out.push(node);
        for (const child of node.childNodes ?? []) walk(child);
      };
      walk(this);
      return out;
    }
  }
  class FakeText extends FakeNode {
    constructor(text) {
      super(3, '#text');
      this._text = String(text);
    }
    get textContent() {
      return this._text;
    }
    set textContent(v) {
      this._text = String(v);
    }
  }
  return {
    Node: FakeNode,
    document: {
      createElement: tag => new FakeNode(1, String(tag).toLowerCase()),
      createElementNS: (_ns, tag) => new FakeNode(1, String(tag).toLowerCase()),
      createTextNode: text => new FakeText(text),
      querySelector: () => null,
      querySelectorAll: () => [],
    },
  };
}

test('YG-PROF-02-1：旧单层模式（雾港）向后兼容，组级模式为 false 且既有字段 100% 保持', async () => {
  const data = await loadViewData(WUGANG_WORLDBOOK);
  const {catalog, decl} = await compileWorldbook(WUGANG_WORLDBOOK, {fs, path});
  assert.equal(data.元数据.计数.文件, 87);
  for (const group of data.角色组) {
    assert.equal(group.组级模式, false);
    assert.equal(group.组级基本信息, null);
    const docCount = group.档案.reduce((sum, p) => sum + Object.keys(p.文档).length, 0);
    assert.equal(group.档案文件, docCount);
    const rawGroup = catalog.groups.find(item => item.id === group.角色组ID);
    for (const profile of group.档案) {
      assert.equal(profile.基本信息增量, false);
      assert.deepEqual(profile.有效基本信息, resolveEffectiveBasicInfo(rawGroup, profile.档案ID, decl));
      assert.equal(profile.有效基本信息文本, profile.文档.基本信息?.原文 ?? null);
      const expectedAbility = resolveEffectiveInitialAbility(rawGroup, profile.档案ID, decl);
      assert.deepEqual(
        profile.有效初始能力,
        Object.keys(expectedAbility).length > 0 ? expectedAbility : null,
      );
    }
  }
});

test('YG-PROF-02-2：两层模式（迁移后三国演义）组级基本信息、分期增量、合并态文本与前置能力继承投影精确无损', async () => {
  const data = await loadViewData(SANGUO_WORLDBOOK);
  const {catalog, decl} = await compileWorldbook(SANGUO_WORLDBOOK, {fs, path});

  assert.equal(data.元数据.计数.角色组, 37);
  assert.equal(data.元数据.计数.档案, 45);
  assert.equal(data.元数据.计数.文件, 744);

  for (const group of data.角色组) {
    assert.equal(group.组级模式, true, `${group.角色组ID} 应为两层组级模式`);
    assert.ok(group.组级基本信息, `${group.角色组ID} 应含组级基本信息`);
    assert.equal(group.组级基本信息.文件, `角色/${group.角色组ID}/基本信息.txt`);
    assert.ok(group.组级基本信息.原文.length > 0);
    const profileDocs = group.档案.reduce((sum, p) => sum + Object.keys(p.文档).length, 0);
    assert.equal(group.档案文件, profileDocs + 1);

    const rawGroup = catalog.groups.find(item => item.id === group.角色组ID);
    for (const profile of group.档案) {
      const expectedBasic = resolveEffectiveBasicInfo(rawGroup, profile.档案ID, decl);
      assert.deepEqual(profile.有效基本信息, expectedBasic);
      assert.equal(
        profile.有效基本信息文本,
        formatYamlText(stringifyYaml(expectedBasic), {kind: {种类: '基本信息'}}).text.trim(),
      );
      assert.deepEqual(parseYaml(profile.有效基本信息文本), expectedBasic);

      const expectedAbility = resolveEffectiveInitialAbility(rawGroup, profile.档案ID, decl);
      assert.deepEqual(
        profile.有效初始能力,
        Object.keys(expectedAbility).length > 0 ? expectedAbility : null,
      );
    }
  }

  // 刘备：4 分期，白身期为增量覆写，其余 3 期继承组级；后 3 期沿前置档案继承初始能力
  const liubei = data.角色组.find(item => item.角色组ID === '刘备');
  assert.ok(liubei);
  const lbBaishen = liubei.档案.find(p => p.档案ID === '刘备·白身期');
  const lbJieyi = liubei.档案.find(p => p.档案ID === '刘备·结义起兵期');
  assert.equal(lbBaishen.基本信息增量, true);
  assert.equal(lbBaishen.继承初始能力, false);
  assert.equal(lbJieyi.基本信息增量, false);
  assert.equal(lbJieyi.文档.基本信息, undefined);
  assert.ok(lbJieyi.有效基本信息文本.includes('刘备'));
  assert.equal(lbJieyi.继承初始能力, true);
  assert.ok(lbJieyi.有效初始能力 && Object.keys(lbJieyi.有效初始能力).length > 0);

  // 曹操：骑都尉期为默认档案（沿用组级、声明初始能力），典军校尉期有基本信息增量且全量沿用前置初始能力
  const caocao = data.角色组.find(item => item.角色组ID === '曹操');
  const ccDianjun = caocao.档案.find(p => p.档案ID === '曹操·典军校尉期');
  const ccQiduwei = caocao.档案.find(p => p.档案ID === '曹操·骑都尉期');
  assert.equal(ccQiduwei.基本信息增量, false);
  assert.equal(ccQiduwei.继承初始能力, false);
  assert.equal(ccDianjun.基本信息增量, true);
  assert.equal(ccDianjun.初始能力, null);
  assert.equal(ccDianjun.继承初始能力, true);
  assert.deepEqual(ccDianjun.有效初始能力, ccQiduwei.初始能力);
});

test('YG-PROF-02-3：临时副本合成两层全量继承与部分覆写初始能力判定精确', async t => {
  const root = await fixture(t);
  // 迁移雾港临时副本以产生两层结构，再验证沿前置档案全量继承与覆写
  execFileSync(process.execPath, [path.join(project, 'cli', 'ygg.mjs'), 'migrate', root], {encoding: 'utf8'});
  const groupFile = path.join(root, '角色', '灯塔学徒', '角色组.yaml');
  const groupYaml = parseYaml(await fs.readFile(groupFile, 'utf8'));
  const second = groupYaml.档案.find(item => item.档案ID === '林澜·守塔期');
  assert.ok(second?.前置档案);
  delete second.初始能力;
  await fs.writeFile(groupFile, stringifyYaml(groupYaml));

  const data = await loadViewData(root);
  const group = data.角色组.find(item => item.角色组ID === '灯塔学徒');
  assert.equal(group.组级模式, true);
  const guardProfile = group.档案.find(item => item.档案ID === '林澜·守塔期');
  assert.equal(guardProfile.初始能力, null);
  assert.equal(guardProfile.继承初始能力, true);
  assert.deepEqual(guardProfile.有效初始能力, {技艺: {灯语: '学徒'}});
});

test('YG-PROF-02-4：view/public inspector 与 position-editor 语法合法且支持两层档案、继承能力与按分支角色概要/定位读写', async () => {
  for (const rel of ['view/public/inspector.js', 'view/public/position-editor.js']) {
    execFileSync(process.execPath, ['--check', path.join(project, rel)], {encoding: 'utf8'});
  }

  const mini = createMiniDom();
  const prevNode = globalThis.Node;
  const prevDocument = globalThis.document;
  globalThis.Node = mini.Node;
  globalThis.document = mini.document;

  try {
    const inspector = await import(`../view/public/inspector.js?test=${Date.now()}`);
    const positionEditor = await import(`../view/public/position-editor.js?test=${Date.now()}`);

    // 1. profileMeta + renderProfileDocs 两层与继承能力展示
    const twoLayerGroup = {
      角色组ID: '刘备',
      显示名: '刘备',
      组级模式: true,
      组级基本信息: {原文: '姓名: 刘备\n', 文件: '角色/刘备/基本信息.txt'},
    };
    const inheritedProfile = {
      档案ID: '刘备·结义起兵期',
      适用版本: ['刘备'],
      默认: false,
      前置档案: '刘备·白身期',
      生效条件: null,
      初始能力: null,
      有效初始能力: {武艺: {近战: '中游'}},
      继承初始能力: true,
      初始装备: null,
      基本信息增量: false,
      有效基本信息文本: '姓名: 刘备\n身份: 义军首领',
      文档: {角色印象: {原文: '宽厚仁和', 文件: '角色/刘备/档案/刘备·结义起兵期/角色印象.txt'}},
    };
    const deltaProfile = {
      ...inheritedProfile,
      档案ID: '刘备·白身期',
      前置档案: null,
      初始能力: {武艺: {近战: '中游'}},
      继承初始能力: false,
      基本信息增量: true,
      文档: {
        基本信息: {原文: '身份: 织席贩履', 文件: '角色/刘备/档案/刘备·白身期/基本信息.txt'},
      },
    };

    const inheritedNode = inspector.renderProfileDocs(inheritedProfile, true, twoLayerGroup);
    assert.ok(inheritedNode.textContent.includes('有效初始能力（含前置继承）'));
    assert.ok(inheritedNode.textContent.includes('本分期声明初始能力'));
    assert.ok(inheritedNode.textContent.includes('全量继承自前置档案'));
    assert.ok(inheritedNode.textContent.includes('合并态基本信息（预览）'));

    const deltaNode = inspector.renderProfileDocs(deltaProfile, true, twoLayerGroup);
    assert.ok(deltaNode.textContent.includes('基本信息（分期增量）'));
    assert.ok(deltaNode.textContent.includes('合并态基本信息（预览）'));

    // 2. position-editor 按分支.{角色概要, 角色定位} 无损表单读写
    const panel = mini.document.createElement('div');
    const event = {
      事件ID: '测试事件',
      分支: [{分支ID: '正史'}, {分支ID: '留空分支'}],
      角色位置: [],
    };
    const draftValue = {
      事件ID: '测试事件',
      角色组ID: '刘备',
      角色概要: '顶层概要',
      角色定位: ['主公'],
      按分支: {
        正史: {
          角色概要: '正史覆写概要',
          角色定位: ['义军首领', '桃园兄长'],
          角色知情: ['黄巾起事'],
          主观记忆: ['与关张誓约'],
        },
      },
    };
    const draftKey = '测试事件\u0000刘备';
    const positionDrafts = new Map([
      [draftKey, {mode: 'form', raw: null, revision: '', isNew: true, dirty: false, value: draftValue}],
    ]);
    const app = {
      state: {
        positionTarget: {eventID: '测试事件', groupID: '刘备'},
        positionDrafts,
        preview: null,
      },
      groups: () => [{角色组ID: '刘备', 显示名: '刘备'}],
      guarded: fn => fn,
      renderHeader: () => {},
      request: async () => ({}),
    };
    positionEditor.renderPositionEditor(app, panel, event);
    const draft = positionDrafts.get(draftKey);
    assert.equal(typeof draft.readForm, 'function');
    const readBack = draft.readForm();
    assert.deepEqual(readBack.按分支, {
      正史: {
        角色概要: '正史覆写概要',
        角色定位: ['义军首领', '桃园兄长'],
        角色知情: ['黄巾起事'],
        主观记忆: ['与关张誓约'],
      },
    });
    assert.equal(Object.hasOwn(readBack.按分支, '留空分支'), false, '全空分支不得写入 按分支');

    // 验证修改按分支的 角色概要 与 角色定位 后能读出最新值
    const summaryBox = panel.findAll(n => n.attributes?.['aria-label'] === '留空分支 角色概要')[0];
    const posBox = panel.findAll(n => n.attributes?.['aria-label'] === '留空分支 角色定位')[0];
    assert.ok(summaryBox && posBox);
    summaryBox.value = '新分支概要';
    posBox.value = '定位甲\n定位乙';
    const readAfter = draft.readForm();
    assert.deepEqual(readAfter.按分支.留空分支, {
      角色概要: '新分支概要',
      角色定位: ['定位甲', '定位乙'],
    });
  } finally {
    globalThis.Node = prevNode;
    globalThis.document = prevDocument;
  }
});

test('YG-PROF-02-5：examples/三国演义/世界书 无损迁移验收（0 错误 54 提示、0 重复基线提示、幂等与 context 完整）', async () => {
  const check = await checkWorldbook(SANGUO_WORLDBOOK, {sampling: false});
  assert.equal(check.errors.length, 0);
  assert.equal(check.hints.length, 54);
  assert.equal(check.hints.some(h => h.规则 === '档案.可上提基本信息'), false);
  assert.equal(check.hints.some(h => h.规则 === '档案.重复基线字段'), false);

  const dryRun = execFileSync(
    process.execPath,
    [path.join(project, 'cli', 'ygg.mjs'), 'migrate', SANGUO_WORLDBOOK, '--dry-run', '--json'],
    {encoding: 'utf8'},
  );
  const report = JSON.parse(dryRun);
  assert.equal(report.项目.迁移角色组, 0);
  assert.equal(report.项目.跳过角色组, 37);
  assert.equal(report.项目.已写入, 0);
  assert.equal(report.项目.已删除, 0);

  const ctxRaw = execFileSync(
    process.execPath,
    [
      path.join(project, 'cli', 'ygg.mjs'),
      'context',
      SANGUO_WORLDBOOK,
      '--plan',
      '榜前长叹',
      '--location',
      '涿县',
      '--present',
      '刘备',
      '--present',
      '张飞',
      '--raw',
    ],
    {encoding: 'utf8'},
  );
  assert.ok(ctxRaw.includes('刘备'));
  assert.ok(ctxRaw.includes('张飞'));
  assert.ok(ctxRaw.includes('织席贩履') || ctxRaw.includes('玄德'));
});
