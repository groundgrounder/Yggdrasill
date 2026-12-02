import {test, assert, fs, path, fixture, write, edit} from './helpers.mjs';
import {compileWorldbook} from '../core/catalog.mjs';
import {createProtocol} from '../core/protocol.mjs';
import {applyCommands} from '../core/commands.mjs';
import {migrateWorldbookProfiles} from '../core/migrate.mjs';
import {resolveEffectiveInitialAbility} from '../core/profiles.mjs';
import {parseYaml} from '../core/yaml.mjs';
import {createOpeningDraft} from '../adapter/opening.mjs';
import {openingNode} from '../adapter/opening-ui.mjs';
import {createBookkeeper} from '../adapter/bookkeeper.mjs';
import {createView} from '../adapter/view.mjs';
import {createWorldTreeView} from '../adapter/tree-view.mjs';

async function readYamlFile(root, relative) {
  try {
    return parseYaml(await fs.readFile(path.join(root, ...relative.split('/')), 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

async function setMixedBirthFixture(t) {
  const wbDir = await fixture(t);
  // 纪元前出生：潮历060年时应为 70 岁
  await edit(wbDir, '角色/秦守/档案/秦守·守塔期/基本信息.txt', data => {
    data.出生年 = '潮历前010年';
  });
  // 当年出生：潮历060年时为 0 岁
  await edit(wbDir, '角色/周岚/档案/周岚·港务期/基本信息.txt', data => {
    data.出生年 = '潮历060年';
  });
  // 全部登记分期同一年出生，便于验证迁移把出生年上提至组级并清除分期重复
  for (const profile of ['白棠·少女期', '白棠·商会期', '白棠·航海期']) {
    await edit(wbDir, `角色/白棠/档案/${profile}/基本信息.txt`, data => {
      data.出生年 = '潮历084年';
    });
  }
  // 同组多版本、多分期出生年不一致：迁移后出生年保留在分期增量，且可被显式覆写
  await edit(wbDir, '角色/灯塔学徒/档案/林澜·少年期/基本信息.txt', data => {
    delete data.出生年;
  });
  await edit(wbDir, '角色/灯塔学徒/档案/林汐·少年期/基本信息.txt', data => {
    data.出生年 = '潮历067年';
  });
  await edit(wbDir, '角色/灯塔学徒/档案/林汐·学徒期/基本信息.txt', data => {
    data.出生年 = '潮历080年';
  });
  await edit(wbDir, '角色/灯塔学徒/档案/林汐·守塔期/基本信息.txt', data => {
    data.出生年 = '潮历080年';
  });
  await edit(wbDir, '角色/周岚/角色组.yaml', data => {
    data.默认启用 = true;
  });
  return wbDir;
}

function birthRows(snapshot) {
  return Object.fromEntries(snapshot.角色组.map(row => [row.id, row]));
}

function makeQueryMock(t) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, '$');
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, '$', saved);
    else delete globalThis.$;
  });
  const makeNode = tag => {
    const self = {tag, children: [], value: '', classes: [], handlers: {}, field: undefined, properties: {}, attrs: {}, shown: true};
    return Object.assign(self, {
      css: () => self,
      attr: (key, value) => {
        if (typeof key === 'object') Object.assign(self.attrs, key);
        else if (value !== undefined) self.attrs[key] = value;
        return self;
      },
      prop: (key, value) => value === undefined ? self.properties[key] : (self.properties[key] = value, self),
      addClass: names => { self.classes.push(...String(names).split(' ').filter(Boolean)); return self; },
      val: value => value === undefined ? self.field : (self.field = value, self),
      on: (type, fn) => { self.handlers[type] = fn; return self; },
      toggle: shown => { self.shown = shown; return self; },
      hide: () => self.toggle(false),
      show: () => self.toggle(true),
      empty: () => { self.children = []; return self; },
      append: (...children) => { self.children.push(...children.flat(Infinity).filter(Boolean)); return self; },
      text: value => value === undefined
        ? [self.value, ...self.children.map(child => child.text())].filter(Boolean).join('\n')
        : (self.value = value, self),
    });
  };
  globalThis.$ = tag => makeNode(tag);
  const walk = (node, out = []) => {
    if (!node) return out;
    out.push(node);
    for (const child of node.children ?? []) walk(child, out);
    return out;
  };
  return {
    find: (root, predicate) => walk(root).find(predicate) ?? null,
    findAll: (root, predicate) => walk(root).filter(predicate),
  };
}

function installCanvasDom(t) {
  class FakeNode {
    constructor(nodeType, tagName = '') {
      this.nodeType = nodeType;
      this.tagName = tagName;
      this.children = [];
      this.parentNode = null;
      this.style = {};
      this.dataset = {};
      this.attributes = new Map();
      this.listeners = new Map();
      this.className = '';
      this.value = '';
      this.checked = false;
      this.selected = false;
      this._text = '';
    }
    get textContent() {
      return this._text + this.children.map(child => child.textContent).join('');
    }
    set textContent(value) {
      this._text = String(value ?? '');
      this.children = [];
    }
    append(...items) {
      for (const item of items) {
        if (item === null || item === undefined || item === false) continue;
        const node = item instanceof FakeNode ? item : new FakeText(String(item));
        node.parentNode = this;
        this.children.push(node);
      }
    }
    replaceChildren(...items) {
      this.children = [];
      this._text = '';
      this.append(...items);
    }
    setAttribute(key, value) {
      this.attributes.set(key, String(value));
      if (key === 'class') this.className = String(value);
    }
    getAttribute(key) {
      return this.attributes.get(key) ?? null;
    }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, []);
      this.listeners.get(type).push(fn);
    }
  }
  class FakeText extends FakeNode {
    constructor(value) {
      super(3, '#text');
      this._text = String(value ?? '');
    }
    get textContent() {
      return this._text;
    }
    set textContent(value) {
      this._text = String(value ?? '');
    }
  }
  const previousNode = globalThis.Node;
  const previousDocument = globalThis.document;
  globalThis.Node = FakeNode;
  globalThis.document = {
    createElement: tag => new FakeNode(1, String(tag).toLowerCase()),
    createElementNS: (_namespace, tag) => new FakeNode(1, String(tag).toLowerCase()),
    createTextNode: value => new FakeText(value),
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  t.after(() => {
    globalThis.Node = previousNode;
    globalThis.document = previousDocument;
  });
  const walk = (root, out = []) => {
    if (root?.nodeType === 1) out.push(root);
    for (const child of root?.children ?? []) walk(child, out);
    return out;
  };
  return {
    create: tag => new FakeNode(1, tag),
    walk,
  };
}

test('YG-FIX-14-01：两层基本信息迁移后开局面板出生年、年龄与未出生提醒完全保持', async t => {
  const wbDir = await setMixedBirthFixture(t);

  const before = await compileWorldbook(wbDir, {fs, path});
  const beforeProtocol = createProtocol({catalog: before.catalog, decl: before.decl});
  const beforeDraft = createOpeningDraft({
    protocol: beforeProtocol,
    catalog: before.catalog,
    decl: before.decl,
    defaults: {开局时间: '潮历060年04月01日'},
    commands: [{写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}}}],
  });
  assert.equal(beforeDraft.setGroup('灯塔学徒', {版本ID: '林汐'}).ok, true);
  const beforeSnap = beforeDraft.snapshot();

  const migration = await migrateWorldbookProfiles(wbDir, {write: true});
  assert.equal(migration.项目.模式, '写入');
  assert.equal(migration.项目.迁移角色组, 4);

  // 单档案组：出生年上提至组级，分期基本信息整份删除
  const qinBasic = await readYamlFile(wbDir, '角色/秦守/基本信息.txt');
  assert.equal(qinBasic?.出生年, '潮历前010年');
  assert.equal(await readYamlFile(wbDir, '角色/秦守/档案/秦守·守塔期/基本信息.txt'), null);
  const zhouBasic = await readYamlFile(wbDir, '角色/周岚/基本信息.txt');
  assert.equal(zhouBasic?.出生年, '潮历060年');
  assert.equal(await readYamlFile(wbDir, '角色/周岚/档案/周岚·港务期/基本信息.txt'), null);

  // 多分期同值：出生年上提组级，分期增量不再重复出生年
  const baiBasic = await readYamlFile(wbDir, '角色/白棠/基本信息.txt');
  assert.equal(baiBasic?.出生年, '潮历084年');
  for (const profile of ['白棠·少女期', '白棠·商会期', '白棠·航海期']) {
    const delta = await readYamlFile(wbDir, `角色/白棠/档案/${profile}/基本信息.txt`);
    assert.equal(delta === null || !Object.hasOwn(delta, '出生年'), true,
      `${profile} 迁移后不得重复声明出生年`);
  }

  // 同组多值：组级不写出生年，出生年保留在对应分期增量
  const apprenticeBasic = await readYamlFile(wbDir, '角色/灯塔学徒/基本信息.txt');
  assert.ok(apprenticeBasic);
  assert.equal(Object.hasOwn(apprenticeBasic, '出生年'), false);
  assert.equal((await readYamlFile(wbDir, '角色/灯塔学徒/档案/林汐·少年期/基本信息.txt'))?.出生年, '潮历067年');
  const linlanYouth = await readYamlFile(wbDir, '角色/灯塔学徒/档案/林澜·少年期/基本信息.txt');
  assert.equal(linlanYouth === null || !Object.hasOwn(linlanYouth, '出生年'), true);

  const after = await compileWorldbook(wbDir, {fs, path});
  const afterProtocol = createProtocol({catalog: after.catalog, decl: after.decl});
  const afterDraft = createOpeningDraft({
    protocol: afterProtocol,
    catalog: after.catalog,
    decl: after.decl,
    defaults: {开局时间: '潮历060年04月01日'},
    commands: [{写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}}}],
  });
  assert.equal(afterDraft.setGroup('灯塔学徒', {版本ID: '林汐'}).ok, true);
  const afterSnap = afterDraft.snapshot();

  const beforeRows = birthRows(beforeSnap);
  const afterRows = birthRows(afterSnap);
  for (const id of ['秦守', '周岚', '白棠', '灯塔学徒'])
    assert.deepEqual(afterRows[id], beforeRows[id], `${id} 迁移前后开局面板出生相关元数据必须 100% 一致`);

  assert.equal(afterRows.秦守.出生年, '潮历前010年');
  assert.equal(afterRows.秦守.开局年龄, 70);
  assert.equal(afterRows.周岚.出生年, '潮历060年');
  assert.equal(afterRows.周岚.开局年龄, 0);
  assert.equal(afterRows.白棠.未出生, true);
  assert.equal(afterRows.白棠.出生年差, 24);
  assert.equal(afterRows.灯塔学徒.出生年, '潮历067年');
  assert.equal(afterRows.灯塔学徒.开局年龄, null);
  assert.equal(afterRows.灯塔学徒.出生年差, 7);

  // 扮演未出生角色：提示、下拉文案与后续调晚开局时间的正数年龄
  assert.equal(afterDraft.setPlayerMode('扮演').ok, true);
  assert.equal(afterDraft.setPlayerGroup('白棠').ok, true);
  let playSnap = afterDraft.snapshot();
  assert.equal(playSnap.扮演表单.出生年, '潮历084年');
  assert.equal(playSnap.扮演表单.未出生, true);
  assert.ok(playSnap.扮演表单.未出生提示.includes('白棠·少女期'));
  assert.ok(playSnap.扮演表单.未出生提示.includes('潮历084年'));
  assert.ok(playSnap.扮演表单.未出生提示.includes('24'));

  const {find, findAll} = makeQueryMock(t);
  const root = openingNode(afterDraft);
  const options = findAll(root, node => node.tag === '<option>' && node.val() === '白棠').map(node => node.text());
  assert.ok(options.includes('白棠（未出生 · 生于潮历084年）'), `下拉文案应含未出生提醒，实得：${options.join(' / ')}`);
  const warnings = findAll(root, node => node.classes.includes('ygg-opening-warn'));
  assert.equal(warnings.length, 1);
  assert.ok(warnings[0].text().includes('潮历084年'));
  assert.ok(warnings[0].text().includes('24'));

  assert.equal(afterDraft.setTime('潮历090年04月01日').ok, true);
  playSnap = afterDraft.snapshot();
  assert.equal(playSnap.扮演表单.未出生, false);
  assert.equal(playSnap.扮演表单.开局年龄, 6);
  const laterOption = find(openingNode(afterDraft), node => node.tag === '<option>' && node.val() === '白棠');
  assert.equal(laterOption.text(), '白棠（6 岁）');

  // 与进局后 adapter/view.mjs 的口径一致：未出生省略岁数，已出生正数年龄正常
  const sealed = afterProtocol.seal({
    开局时间: '潮历060年04月01日',
    角色组: {
      白棠: {启用: true},
      灯塔学徒: {启用: true},
      周岚: {启用: true},
      秦守: {启用: true},
    },
    玩家: {模式: '扮演', 扮演角色组: '白棠'},
  });
  const run = applyCommands(afterProtocol, sealed, [
    {确认初始化: {角色组ID: '白棠'}},
    {确认初始化: {角色组ID: '灯塔学徒'}},
    {确认初始化: {角色组ID: '周岚'}},
    {确认初始化: {角色组ID: '秦守'}},
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}, 在场: {灯塔学徒: true, 周岚: true, 秦守: true}}},
  ]);
  assert.deepEqual(run.失败, []);
  const keeper = createBookkeeper({protocol: afterProtocol, catalog: after.catalog, decl: after.decl});
  const view = createView({protocol: afterProtocol, catalog: after.catalog, decl: after.decl, keeper});
  const sections = view.player(run.state);
  const cardOf = title => sections.find(section => section.标题 === title);
  const selfCard = cardOf('白棠');
  assert.ok(selfCard);
  assert.equal(selfCard.标记.some(tag => /岁/.test(tag)), false, '进局后未出生扮演角色同样省略岁数');
  const oldCard = cardOf('秦守');
  assert.ok(oldCard);
  assert.ok(oldCard.标记.includes('70 岁'), '进局后纪元前出生角色应显示 70 岁');

  // 两层结构下分期增量显式覆写组级出生年：以分期值为准，未覆写分期回退组级
  const groupBasic = await readYamlFile(wbDir, '角色/灯塔学徒/基本信息.txt');
  await write(wbDir, '角色/灯塔学徒/基本信息.txt', {...groupBasic, 出生年: '潮历050年'});
  const overridden = await compileWorldbook(wbDir, {fs, path});
  const overrideProtocol = createProtocol({catalog: overridden.catalog, decl: overridden.decl});
  const overrideDraft = createOpeningDraft({
    protocol: overrideProtocol,
    catalog: overridden.catalog,
    decl: overridden.decl,
    defaults: {开局时间: '潮历060年04月01日'},
  });
  assert.equal(overrideDraft.setGroup('灯塔学徒', {版本ID: '林汐'}).ok, true);
  const overrideRows = birthRows(overrideDraft.snapshot());
  assert.equal(overrideRows.灯塔学徒.出生年, '潮历067年', '分期增量应覆写组级出生年');
  assert.equal(overrideRows.灯塔学徒.出生年差, 7);
  assert.equal(overrideDraft.setGroup('灯塔学徒', {版本ID: '林澜'}).ok, true);
  const fallbackRows = birthRows(overrideDraft.snapshot());
  assert.equal(fallbackRows.灯塔学徒.出生年, '潮历050年', '无分期增量时应继承组级出生年');
  assert.equal(fallbackRows.灯塔学徒.开局年龄, 10);
  assert.equal(fallbackRows.灯塔学徒.未出生, false);
});

test('YG-FIX-14-02：酒馆全貌世界树按前置链展示有效初始能力且迷雾零泄露', async t => {
  const wbDir = await fixture(t);
  await migrateWorldbookProfiles(wbDir, {write: true});
  await edit(wbDir, '角色/灯塔学徒/角色组.yaml', data => {
    const byID = new Map(data.档案.map(item => [item.档案ID, item]));
    byID.get('林澜·少年期').初始能力 = {技艺: {灯语: '入门'}, 习惯: ['少年习惯']};
    delete byID.get('林澜·学徒期').初始能力;
    byID.get('林澜·守塔期').初始能力 = {技艺: {灯语: '匠人', 修船: '熟手'}, 习惯: []};
  });

  const {catalog, decl} = await compileWorldbook(wbDir, {fs, path});
  const protocol = createProtocol({catalog, decl});
  const tree = createWorldTreeView({protocol, catalog, decl});
  const rawGroup = catalog.groups.find(group => group.id === '灯塔学徒');
  const full = tree.snapshot(null, {revealAll: true});
  const groupInfo = full.角色图鉴.角色组.find(group => group.角色组ID === '灯塔学徒');
  assert.ok(groupInfo);

  const profiles = new Map(groupInfo.档案.map(profile => [profile.档案ID, profile]));
  const expectedOf = id => {
    const expected = resolveEffectiveInitialAbility(rawGroup, id, decl);
    return Object.keys(expected).length ? expected : null;
  };
  for (const profile of groupInfo.档案)
    assert.deepEqual(profile.初始能力, expectedOf(profile.档案ID), `${profile.档案ID} 全貌初始能力应为合并态`);

  assert.deepEqual(profiles.get('林澜·少年期').初始能力, {技艺: {灯语: '入门'}, 习惯: ['少年习惯']});
  assert.deepEqual(profiles.get('林澜·学徒期').初始能力, {技艺: {灯语: '入门'}, 习惯: ['少年习惯']},
    '全量继承分期不得显示为空');
  assert.deepEqual(profiles.get('林澜·守塔期').初始能力, {技艺: {灯语: '匠人', 修船: '熟手'}, 习惯: []},
    '部分覆写与显式清空集合应按内核合并');
  assert.ok(profiles.get('林澜·守塔期').前置档案);

  const baiGroup = full.角色图鉴.角色组.find(group => group.角色组ID === '白棠');
  assert.ok(baiGroup);
  for (const profile of baiGroup.档案) assert.equal(profile.初始能力, null, '无任何初始能力应保持 null');

  // 迷雾模式：未登场角色不得出现，任何可见档案不得携带初始能力声明
  const sealed = protocol.seal({
    开局时间: '潮历060年04月01日',
    角色组: {秦守: {启用: true}, 灯塔学徒: {启用: false}, 白棠: {启用: false}, 周岚: {启用: false}},
    玩家: {模式: '自建', 档案: {姓名: '旅人', 出生年: '潮历前001年'}},
  });
  const run = applyCommands(protocol, sealed, [{确认初始化: {角色组ID: '秦守'}}]);
  assert.deepEqual(run.失败, []);
  const fog = tree.snapshot(run.state, {revealAll: false});
  assert.equal(fog.全貌, false);
  assert.equal(fog.角色图鉴.角色组.some(group => group.角色组ID === '灯塔学徒'), false, '未登场角色不得进入迷雾图鉴');
  for (const role of fog.角色图鉴.角色组) {
    assert.equal(Object.hasOwn(role, '初始能力'), false);
    for (const profile of role.档案) assert.equal(Object.hasOwn(profile, '初始能力'), false);
  }
  const fogJSON = JSON.stringify(fog);
  for (const secret of ['林澜·守塔期', '少年习惯', '入门'])
    assert.equal(fogJSON.includes(secret), false, `迷雾输出不得泄露 ${secret}`);
  assert.ok(JSON.stringify(full).includes('林澜·守塔期'), '全貌模式应含全部分期');
});

test('YG-FIX-14-03：ygg view 角色汇总主画布展示继承能力与两层档案合并态预览', async t => {
  const dom = installCanvasDom(t);
  const {renderCharacterSummary} = await import(`../view/public/canvas-views.js?test=${Date.now()}`);

  const group = {
    角色组ID: '测试组',
    显示名: '测试组',
    初始化方式: '出场自动',
    初始所在: '某地',
    版本: [{版本ID: '默认版本', 显示名: '默认版本'}],
    文件: '角色/测试组/',
    组级模式: true,
    暂存: [],
    事件变化: [],
  };
  const base = {
    适用版本: [],
    默认: false,
    前置档案: '测试·前置期',
    生效条件: null,
    初始装备: null,
    基本信息增量: false,
    有效基本信息文本: '姓名: 测试角色',
    文档: {角色印象: {原文: '沉稳。', 文件: '角色/测试组/档案/测试/角色印象.txt'}},
  };
  const fullInherit = {
    ...base,
    档案ID: '测试·全量继承期',
    初始能力: null,
    有效初始能力: {技艺: {灯语: '匠人'}},
    继承初始能力: true,
  };
  const deltaOverride = {
    ...base,
    档案ID: '测试·增量覆写期',
    初始能力: {技艺: {灯语: '学徒'}},
    有效初始能力: {技艺: {灯语: '匠人', 修船: '熟手'}, 习惯: []},
    继承初始能力: true,
    基本信息增量: true,
    文档: {...base.文档, 基本信息: {原文: '出生年: 潮历060年', 文件: '角色/测试组/档案/测试·增量覆写期/基本信息.txt'}},
  };
  const standalone = {
    ...base,
    档案ID: '测试·独立期',
    前置档案: null,
    初始能力: {名望: '匠人'},
    有效初始能力: {名望: '匠人'},
    继承初始能力: false,
  };
  const profiles = [fullInherit, deltaOverride, standalone];
  const app = {
    state: {
      groupView: {groupID: '测试组', versionID: '', profileID: '', compareA: '', compareB: ''},
      data: {},
    },
    ensureGroupView() {},
    groups: () => [group],
    groupByID: id => id === '测试组' ? group : null,
    profilesOf: () => profiles,
    profileOf: (_group, id) => profiles.find(profile => profile.档案ID === id) ?? null,
    renderCanvas() {},
    selectEvent() {},
  };

  const detailsLabels = root => dom.walk(root)
    .filter(node => node.tagName === 'details')
    .map(node => node.children[0]?.textContent ?? '');

  app.state.groupView.profileID = fullInherit.档案ID;
  const fullCanvas = dom.create('div');
  renderCharacterSummary(app, fullCanvas);
  assert.ok(detailsLabels(fullCanvas).includes('有效初始能力（含前置继承）'));
  assert.ok(detailsLabels(fullCanvas).includes('本分期声明初始能力') === false,
    '全量继承且本分期未声明时不应渲染声明详情，而应给出提示');
  assert.ok(fullCanvas.textContent.includes('本分期未额外声明初始能力，全量继承自前置档案。'));
  const fullDetails = dom.walk(fullCanvas).find(node => node.tagName === 'details' && node.children[0]?.textContent === '有效初始能力（含前置继承）');
  assert.ok(fullDetails.textContent.includes('灯语'));
  assert.ok(fullCanvas.textContent.includes('合并态基本信息（预览）'),
    '时期档案原文应收到 group 并展示合并态预览');
  assert.ok(fullCanvas.textContent.includes('当前分期无基本信息增量文件，完整沿用组级基本信息。'));

  app.state.groupView.profileID = deltaOverride.档案ID;
  const deltaCanvas = dom.create('div');
  renderCharacterSummary(app, deltaCanvas);
  assert.ok(detailsLabels(deltaCanvas).includes('有效初始能力（含前置继承）'));
  assert.ok(detailsLabels(deltaCanvas).includes('本分期声明初始能力'));
  const effectiveDetails = dom.walk(deltaCanvas).find(node => node.tagName === 'details' && node.children[0]?.textContent === '有效初始能力（含前置继承）');
  assert.ok(effectiveDetails.textContent.includes('修船'));
  const declaredDetails = dom.walk(deltaCanvas).find(node => node.tagName === 'details' && node.children[0]?.textContent === '本分期声明初始能力');
  assert.ok(declaredDetails.textContent.includes('学徒'));
  assert.equal(deltaCanvas.textContent.includes('全量继承自前置档案'), false);
  assert.ok(deltaCanvas.textContent.includes('基本信息（分期增量）'));

  app.state.groupView.profileID = standalone.档案ID;
  const standaloneCanvas = dom.create('div');
  renderCharacterSummary(app, standaloneCanvas);
  assert.ok(detailsLabels(standaloneCanvas).includes('初始能力'));
  assert.equal(detailsLabels(standaloneCanvas).includes('有效初始能力（含前置继承）'), false);
  assert.ok(standaloneCanvas.textContent.includes('名望'));
});
