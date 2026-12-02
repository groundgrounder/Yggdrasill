import {
  test, assert, fs, path, project, fixture, templates, loadRouting, createRouter, route, renderContext, protocolText,
  applyCommands, S, W, time,
} from './router-helpers.mjs';
import {FORBIDDEN_TERMS, stringifyYaml} from '../core/index.mjs';
import {compileWorldbook} from '../core/catalog.mjs';
import {createProtocol, confirmEvent} from '../core/protocol.mjs';
import {extractStoryText, extractUserText, stripCommands} from '../adapter/commands-parser.mjs';
import {createBookkeeper, validateSchema} from '../adapter/bookkeeper.mjs';
import {createView} from '../adapter/view.mjs';
import {createWorldTreeView, filterTreeSnapshot} from '../adapter/tree-view.mjs';
import {renderWorldTree} from '../adapter/tree-ui.mjs';

const NARRATOR_RULES = '# 本局\n\n本局的状态由系统另行记录。正文里不宣布数值或状态的改变，也不写 <命令>。\n\n## 地点\n\n{{地点列表}}';

const FORBIDDEN_METHODS = new Set([
  'html', 'removeClass', 'toggleClass', 'prepend', 'find',
  'closest', 'parent', 'siblings', 'children', 'data', 'removeAttr',
]);

function makeStrictDomMock(t) {
  const savedDollar = Object.getOwnPropertyDescriptor(globalThis, '$');
  const savedToastr = Object.getOwnPropertyDescriptor(globalThis, 'toastr');
  t.after(() => {
    if (savedDollar) Object.defineProperty(globalThis, '$', savedDollar);
    else delete globalThis.$;
    if (savedToastr) Object.defineProperty(globalThis, 'toastr', savedToastr);
    else delete globalThis.toastr;
  });

  const makeNode = tag => {
    const raw = {
      tag, children: [], value: '', classes: [], handlers: {},
      field: undefined, properties: {}, attrs: {}, shown: true,
    };
    const methods = {
      css: () => proxy,
      attr: (k, v) => {
        if (typeof k === 'object' && k !== null) Object.assign(raw.attrs, k);
        else if (v !== undefined) raw.attrs[k] = v;
        else return raw.attrs[k];
        return proxy;
      },
      remove: () => proxy,
      prop: (k, v) => v === undefined ? raw.properties[k] : (raw.properties[k] = v, proxy),
      addClass: names => { raw.classes.push(...String(names).split(' ').filter(Boolean)); return proxy; },
      val: v => v === undefined ? raw.field : (raw.field = v, proxy),
      on: (type, fn) => { raw.handlers[type] = fn; return proxy; },
      toggle: shown => { raw.shown = Boolean(shown); return proxy; },
      hide: () => methods.toggle(false),
      show: () => methods.toggle(true),
      empty: () => { raw.children = []; return proxy; },
      append: (...children) => { raw.children.push(...children.flat(Infinity).filter(Boolean)); return proxy; },
      text: v => v === undefined
        ? [raw.value, ...raw.children.map(c => c.text())].filter(Boolean).join('\n')
        : (raw.value = v, proxy),
    };
    const proxy = new Proxy(raw, {
      get(target, prop) {
        if (prop in methods) return methods[prop];
        if (FORBIDDEN_METHODS.has(prop)) {
          if (prop === 'children') return target.children;
          throw new Error(`禁止调用非白名单 jQuery 方法: .${String(prop)}()`);
        }
        return target[prop];
      },
    });
    return proxy;
  };

  globalThis.$ = selector => makeNode(selector);
  globalThis.toastr = {success: () => {}, error: () => {}, warning: () => {}, info: () => {}};

  const findAll = (root, pred, out = []) => {
    if (!root) return out;
    if (pred(root)) out.push(root);
    for (const child of root.children ?? []) findAll(child, pred, out);
    return out;
  };
  return {find: (root, pred) => findAll(root, pred)[0], findAll};
}

function makeEvent({
  id,
  title = id,
  summary = `${title}的现场情形。`,
  earliest = '潮历071年04月01日',
  latest = '潮历071年04月10日',
  places = ['灯塔'],
  participants = [],
  strategy = '仅作候选',
  gate = null,
  branches = null,
  positions = [],
  publicInfo = [],
  narrativeCondition = '双方碰面并展开交谈。',
  impact = '局部',
} = {}) {
  const branchList = branches ?? [{
    分支ID: '发生',
    分支条件: '条件满足时触发。',
    分支结果: `${title}已收束。`,
    变化: [],
  }];
  return {
    id,
    文件: `历史/事件/${id}/事件.txt`,
    内容: {
      事件ID: id,
      事件标题: title,
      事件概要: summary,
      主类型: participants.length ? '个人' : '世界',
      标签: ['测试'],
      事件结果: ['剧情条件变化'],
      影响范围: impact,
      叙事条件: narrativeCondition,
      触发时间: {最早: earliest, 最晚: latest},
      ...(places.length ? {地点: places} : {}),
      确认策略: strategy,
      核心参与者: participants,
      ...(gate ? {门槛: gate} : {}),
      ...(publicInfo.length ? {公开信息: publicInfo} : {}),
      默认分支: branchList[0].分支ID,
      分支: branchList,
    },
    角色位置: positions,
  };
}

test('YG-SPOILER-01-T1：extractStoryText 与 extractUserText 剥离成对及孤立 <comment> 标签且不误伤正文', () => {
  // 1) 助手正文：成对（含多行、属性、大小写）与孤立尾标签
  const storyPaired = [
    '<comment>场外说明：此处节奏稍缓</comment>',
    '海风从礁石间穿行而过，油灯微微摇曳。',
    '<COMMENT lang="zh" mode="ooc">\n多行场外注记\n不该进入正文\n</COMMENT>',
    '门外响起两声轻叩。',
  ].join('\n\n');
  assert.equal(extractStoryText(storyPaired), '海风从礁石间穿行而过，油灯微微摇曳。\n\n门外响起两声轻叩。');

  const storyOrphanTail = '潮水退去后石阶湿滑。\n</comment>';
  assert.equal(extractStoryText(storyOrphanTail), '潮水退去后石阶湿滑。');

  const storyOrphanMid = '前半段剧情仍在继续。\n</COMMENT >\n后半段剧情紧随其后。';
  assert.equal(extractStoryText(storyOrphanMid), '前半段剧情仍在继续。\n\n后半段剧情紧随其后。');

  // 纯注释块：fallbackToBase=false 判空，默认回退原文
  const commentOnly = '<comment>仅有场外注记</comment>';
  assert.equal(extractStoryText(commentOnly, {fallbackToBase: false}), '');
  assert.equal(extractStoryText(commentOnly), stripCommands(commentOnly));

  // 2) 用户输入：成对（含多行与属性）与孤立尾标签，纯文本逐字节保持
  const userPaired = '<comment type="note">\n玩家场外补充\n</comment>\n\n我推开木门，提灯看向海面。';
  assert.equal(extractUserText(userPaired), '我推开木门，提灯看向海面。');

  const userOrphan = '我记下潮汐刻度，转身问秦守情况。\n</comment>';
  assert.equal(extractUserText(userOrphan), '我记下潮汐刻度，转身问秦守情况。');

  const plainUser = '我把旧铜灯放在桌角。\n\n\n未改空行。';
  assert.equal(extractUserText(plainUser), stripCommands(plainUser));
});

test('YG-SPOILER-01-T2：扮演准则与时间回溯（bookkeeping: true）补齐非玩家角色 / NPC 回溯主体防越界救场', async t => {
  // 1) templates/扮演准则.txt
  const guideline = await fs.readFile(path.join(project, 'templates', '扮演准则.txt'), 'utf8');
  const lines = guideline.split('\n');
  const judgeLine = lines.find(line => line.includes('不因角色由玩家扮演而强行救场、放水或无条件顺从'));
  assert.ok(judgeLine, '须保留 test/112 原有精确子串');
  assert.ok(judgeLine.includes('非玩家角色'), '须明确覆盖非玩家角色');
  assert.match(judgeLine, /跨越情报、行程或能力边界.*脱困/);
  assert.ok(guideline.includes('## 出场') && guideline.includes('## 叙述') && guideline.includes('## 本卡') && guideline.includes('{{本卡扮演准则}}'));
  for (const term of FORBIDDEN_TERMS) {
    assert.equal(judgeLine.includes(term), false, `扮演准则不得含内部行话：${term}`);
  }

  // 2) core/text.mjs 时间回溯指引（bookkeeping: true vs false）
  const root = await fixture(t);
  await fs.writeFile(path.join(root, '设定', '时间回溯.yaml'), stringifyYaml({
    启用: true,
    回溯主体: ['玩家', '白棠'],
    跨周目保留字段: ['角色.<主体>.知识'],
    存档点策略: '单向不可逆前移',
  }), 'utf8');
  const loaded = await loadRouting(root);
  const quietText = protocolText({
    catalog: loaded.catalog,
    decl: loaded.decl,
    templates: {...templates, 变量更新规则: NARRATOR_RULES},
    bookkeeping: true,
  });
  assert.ok(quietText.includes('无论为 NPC 还是玩家扮演'));
  assert.ok(quietText.includes('切勿因角色由玩家扮演而强行免死救场'));
  assert.ok(quietText.includes('NPC 回溯主体'));
  assert.match(quietText, /越界脱困|替死/);

  const legacyText = protocolText({
    catalog: loaded.catalog,
    decl: loaded.decl,
    templates,
    bookkeeping: false,
  });
  assert.ok(legacyText.includes('设立存档点：{名称, 说明}'));
  assert.ok(legacyText.includes('触发回溯：{摘要, 主体, 保留变化}'));
});

test('YG-SPOILER-01-T3：Layer 1 协议确认事件可选显示标题、待登记落盘与 validation 严格校验', async t => {
  const wbDir = await fixture(t);
  const {catalog, decl} = await compileWorldbook(wbDir, {fs, path});
  const protocol = createProtocol({catalog, decl});

  const base = applyCommands(protocol, protocol.seal({
    开局时间: '潮历071年04月01日',
    玩家: {模式: '自建', 档案: {姓名: '林客', 出生年: '潮历052年'}},
  }), [
    {确认初始化: {角色组ID: '秦守'}},
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}, 在场: {秦守: true}}},
  ]).state;

  // 1) confirmEvent 传 显示标题（含首尾空白自动 trim）
  const withTitle = confirmEvent(protocol, base, {
    事件ID: '秦守讲旧事',
    分支ID: '讲述',
    显示标题: '  灯塔夜话旧事  ',
  }).state;
  assert.equal(withTitle.事件.秦守讲旧事.显示标题, '灯塔夜话旧事');

  // 幂等重复确认不篡改已存在显示标题
  const idempotent = confirmEvent(protocol, withTitle, {
    事件ID: '秦守讲旧事',
    分支ID: '讲述',
    显示标题: '试图覆盖标题',
  }).state;
  assert.equal(idempotent.事件.秦守讲旧事.显示标题, '灯塔夜话旧事');

  // 2) 不传 显示标题 时完全不写入该键（逐字节兼容历史存档）
  const withoutTitle = confirmEvent(protocol, base, {
    事件ID: '秦守讲旧事',
    分支ID: '讲述',
  }).state;
  assert.equal(Object.hasOwn(withoutTitle.事件.秦守讲旧事, '显示标题'), false);

  // 3) 非法 显示标题 拒绝
  for (const bad of ['', '   ', 123, null, ['标题']]) {
    assert.throws(
      () => confirmEvent(protocol, base, {事件ID: '秦守讲旧事', 分支ID: '讲述', 显示标题: bad}),
      err => err?.code === '协议.参数',
      `应拒绝非法显示标题：${JSON.stringify(bad)}`,
    );
  }

  // 4) 确认「待登记」事件时传 显示标题 正确落盘
  const pastStorm = structuredClone(base);
  pastStorm.世界.当前时间 = '潮历072年01月01日';
  const pendingList = protocol.pendingEvents(pastStorm);
  assert.ok(pendingList.some(item => item.事件ID === '大雾之夜'), '大雾之夜应处于待登记状态');
  const pendingBranch = pendingList.find(item => item.事件ID === '大雾之夜').分支ID;
  const confirmedPending = confirmEvent(protocol, pastStorm, {
    事件ID: '大雾之夜',
    分支ID: pendingBranch,
    显示标题: '浓雾锁塔之夜',
  }).state;
  assert.equal(confirmedPending.事件.大雾之夜.状态, 1);
  assert.equal(confirmedPending.事件.大雾之夜.显示标题, '浓雾锁塔之夜');

  // 5) validation.mjs 严格拒绝动态事件、初次登场·* 与状态=2 已排除事件携带 显示标题
  const withDyn = applyCommands(protocol, base, [
    {动态事件: {事件ID: '海滩拾贝', 摘要: '捡到旧贝壳。', 实际参与者: ['玩家'], 变化: []}},
  ]).state;
  const badDyn = structuredClone(withDyn);
  badDyn.事件.海滩拾贝.显示标题 = '越权动态标题';
  assert.throws(() => protocol.createReadView(badDyn), err => err?.code === '协议.参数');

  const badDebut = structuredClone(base);
  assert.ok(badDebut.事件['初次登场·秦守']);
  badDebut.事件['初次登场·秦守'].显示标题 = '越权登场标题';
  assert.throws(() => protocol.createReadView(badDebut), err => err?.code === '协议.参数');

  const badExcluded = structuredClone(base);
  badExcluded.事件.大雾之夜 = {状态: 2, 显示标题: '越权排除标题'};
  assert.throws(() => protocol.createReadView(badExcluded), err => err?.code === '协议.参数');

  const badEmptyPreset = structuredClone(withTitle);
  badEmptyPreset.事件.秦守讲旧事.显示标题 = '   ';
  assert.throws(() => protocol.createReadView(badEmptyPreset), err => err?.code === '协议.参数');
});

test('YG-SPOILER-01-T4：Layer 2 Bookkeeper Schema、向后兼容校验、拟题规则与 toCommands 透传', async t => {
  const wbDir = await fixture(t);
  const {catalog, decl} = await compileWorldbook(wbDir, {fs, path});
  const protocol = createProtocol({catalog, decl});
  const keeper = createBookkeeper({protocol, catalog, decl});

  const base = applyCommands(protocol, protocol.seal({
    开局时间: '潮历071年04月01日',
    玩家: {模式: '自建', 档案: {姓名: '林客', 出生年: '潮历052年'}},
  }), [
    {确认初始化: {角色组ID: '秦守'}},
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}, 在场: {秦守: true}}},
  ]).state;

  const req = keeper.request(base, {input: '请讲讲旧事', narration: '秦守在灯下讲起早年守塔往事。'});
  const sysPrompt = req.prompts[0].content;
  const schemaVal = req.schema.value;

  // 1) Schema 包含 发生的事件[].显示标题，RULES 包含无剧透动态拟题指引
  assert.deepEqual(schemaVal.properties.发生的事件.items.properties.显示标题, {type: 'string'});
  assert.ok(schemaVal.properties.发生的事件.items.required.includes('显示标题'));
  assert.ok(sysPrompt.includes('显示标题'));
  assert.match(sysPrompt, /4–14 字/);
  assert.match(sysPrompt, /仅据本轮正文与玩家当下可见事实/);

  // 2) validateSchema 兼容带 显示标题、空串 与 省略 显示标题（旧 mock），拒绝非字符串
  const basePayload = {
    时间: {方式: '不变', 日期: '', 事件ID: ''},
    地点: {地标: '', 场景: ''},
    在场: ['秦守'],
    发生的事件: [{事件ID: '秦守讲旧事', 分支ID: '讲述', 显示标题: '炉火旁的守塔旧话'}],
    新情况: [],
    动态伏笔: [],
  };
  assert.deepEqual(validateSchema(basePayload, schemaVal), []);

  const legacyOmitPayload = {
    ...basePayload,
    发生的事件: [{事件ID: '秦守讲旧事', 分支ID: '讲述'}],
  };
  assert.deepEqual(validateSchema(legacyOmitPayload, schemaVal), [], '省略 显示标题 须保持旧 mock 兼容');

  const badTypePayload = {
    ...basePayload,
    发生的事件: [{事件ID: '秦守讲旧事', 分支ID: '讲述', 显示标题: 42}],
  };
  assert.ok(validateSchema(badTypePayload, schemaVal).length > 0, '非字符串 显示标题 须被 Schema 校验拒绝');

  // 3) toCommands 透传与空值省略
  const withTitleCmds = keeper.toCommands(base, basePayload);
  assert.deepEqual(withTitleCmds.errors, []);
  assert.deepEqual(withTitleCmds.commands, [
    {确认事件: {事件ID: '秦守讲旧事', 分支ID: '讲述', 显示标题: '炉火旁的守塔旧话'}},
  ]);

  const trimmedCmds = keeper.toCommands(base, {
    ...basePayload,
    发生的事件: [{事件ID: '秦守讲旧事', 分支ID: '讲述', 显示标题: '  海风夜话  '}],
  });
  assert.deepEqual(trimmedCmds.commands, [
    {确认事件: {事件ID: '秦守讲旧事', 分支ID: '讲述', 显示标题: '海风夜话'}},
  ]);

  for (const emptyItem of [
    {事件ID: '秦守讲旧事', 分支ID: '讲述', 显示标题: ''},
    {事件ID: '秦守讲旧事', 分支ID: '讲述', 显示标题: '   '},
    {事件ID: '秦守讲旧事', 分支ID: '讲述'},
  ]) {
    const res = keeper.toCommands(base, {...basePayload, 发生的事件: [emptyItem]});
    assert.deepEqual(res.commands, [{确认事件: {事件ID: '秦守讲旧事', 分支ID: '讲述'}}]);
    assert.equal(Object.hasOwn(res.commands[0].确认事件, '显示标题'), false);
  }

  // 4) 端到端 keeper.run() 落盘
  const ran = keeper.run(base, basePayload);
  assert.deepEqual(ran.失败, []);
  assert.equal(ran.state.事件.秦守讲旧事.显示标题, '炉火旁的守塔旧话');
});

test('YG-SPOILER-01-T5：Layer 3 Router 双模式隔离、候选匿名化、三大防踩坑与显示标题点名召回', async t => {
  const wbDir = await fixture(t);
  const {catalog: baseCatalog, decl} = await compileWorldbook(wbDir, {fs, path});
  const catalog = structuredClone(baseCatalog);

  // 构造通用测试事件链（100% 作品无关）：
  // 1) 线索开端（在码头区由白棠参与，开局后局内确认并带动态显示标题，当前玩家在灯塔且白棠不在场，用于测防踩坑 1：仅靠候选前置召回）
  // 2) 隐秘交易（候选，位于灯塔，门槛依赖 线索开端，带剧透性标题/ID/分支ID/分支结果与分支条件）
  // 3) 链终局（用于完结事件串）
  // 4) 同期事甲 / 同期事乙（同一天确认，用于测防踩坑 2：省略预设 事件ID 后仍确定性排序无报错）
  // 5) 暗流起 / 暗流涌（用于测防踩坑 3：事件串仅因本轮活跃候选命中条件 4 进入 进行中事件串）
  catalog.events.push(
    makeEvent({
      id: '线索开端',
      title: '剧透预设标题·内鬼现身',
      summary: '码头旧仓库中发现半页残缺账单。',
      earliest: '潮历071年04月01日',
      latest: '潮历071年04月10日',
      places: ['码头区'],
      participants: ['白棠'],
      branches: [{
        分支ID: '拾获',
        分支条件: '翻查木箱夹层。',
        分支结果: '拿到半页浸湿的残账。',
        变化: [],
      }],
    }),
    makeEvent({
      id: '隐秘交易',
      title: '剧透候选标题·幕后主使落网',
      summary: '有人趁夜色在灯塔石阶下交换密封铁盒。',
      earliest: '潮历071年04月01日',
      latest: '潮历071年04月20日',
      places: ['灯塔'],
      participants: ['秦守'],
      gate: {事件确认: {事件ID: '线索开端', 分支ID: '拾获'}},
      publicInfo: ['夜里石阶下有陌生提灯人影。'],
      branches: [{
        分支ID: '剧透分支代号·揭穿主谋',
        分支条件: '上前拦住提灯人并核对火漆印记。',
        分支结果: '剧透分支结果·主谋身份当场暴露。',
        门槛: {事件确认: {事件ID: '线索开端'}},
        变化: [],
      }],
      positions: [{
        角色组ID: '秦守',
        内容: {
          角色组ID: '秦守',
          角色定位: '值守目击者',
          介入条件: '察觉石阶下异常灯光时下楼查看。',
          事件触发语料: [{触发情境: '看到陌生提灯人', 候选台词: '站住，谁在下面？', 表达目的: '喝止来人'}],
        },
      }],
    }),
    makeEvent({
      id: '同期事甲',
      title: '同期预设甲',
      earliest: '潮历071年04月02日',
      latest: '潮历071年04月10日',
      places: ['灯塔'],
      participants: ['秦守'],
    }),
    makeEvent({
      id: '同期事乙',
      title: '同期预设乙',
      earliest: '潮历071年04月02日',
      latest: '潮历071年04月10日',
      places: ['灯塔'],
      participants: ['秦守'],
    }),
    makeEvent({
      id: '暗流前史',
      title: '剧透前史标题·暗流源头',
      earliest: '潮历071年01月12日',
      latest: '潮历071年01月12日',
      places: ['码头区'],
      participants: ['白棠'],
      strategy: '自动确认',
      branches: [{分支ID: '埋下', 分支条件: '自然发生。', 分支结果: '旧案就此埋下伏笔。', 变化: []}],
    }),
    makeEvent({
      id: '暗流候选中段',
      title: '剧透中段标题·暗流合围',
      summary: '灯塔外围骤起信号钟声。',
      earliest: '潮历071年04月01日',
      latest: '潮历071年04月15日',
      places: ['灯塔'],
      participants: ['白棠'],
      strategy: '仅作候选',
      gate: {事件确认: {事件ID: '暗流前史'}},
      branches: [{分支ID: '剧透暗流分支', 分支条件: '闻声赶往外堤查看。', 分支结果: '剧透暗流结果。', 变化: []}],
    }),
    makeEvent({
      id: '暗流终章',
      title: '暗流终章',
      earliest: '潮历072年01月01日',
      latest: '潮历072年01月10日',
      places: ['码头区'],
      participants: ['白棠'],
      strategy: '仅作候选',
      gate: {事件确认: {事件ID: '暗流候选中段'}},
    }),
  );
  catalog.chains.push(
    {
      id: '剧透串名·黑幕追踪',
      文件: '历史/事件串/剧透串名·黑幕追踪.yaml',
      内容: {
        事件串ID: '剧透串名·黑幕追踪',
        概述: '围绕残缺账单与夜间交接展开的调查脉络。',
        事件: ['线索开端', '隐秘交易'],
        结局: [{事件ID: '隐秘交易', 分支ID: '剧透分支代号·揭穿主谋'}],
      },
    },
    {
      id: '剧透串名·候选激活暗流',
      文件: '历史/事件串/剧透串名·候选激活暗流.yaml',
      内容: {
        事件串ID: '剧透串名·候选激活暗流',
        概述: '仅因本轮灯塔候选事件而被激活的暗流脉络。',
        事件: ['暗流前史', '暗流候选中段', '暗流终章'],
        结局: [{事件ID: '暗流终章', 分支ID: '发生'}],
      },
    },
  );

  const protocol = createProtocol({catalog, decl});
  const settings = {经历: {条数: 12, 字符: 12000}, 候选: {条数: 10, 字符: 12000}};
  const legacyRouter = createRouter({catalog, decl, protocol, settings, templates});
  const quietRouter = createRouter({
    catalog, decl, protocol, settings,
    templates: {...templates, 变量更新规则: NARRATOR_RULES},
    bookkeeping: true,
  });

  assert.equal(legacyRouter.bookkeeping, false);
  assert.equal(quietRouter.bookkeeping, true);

  let state = applyCommands(protocol, protocol.seal({
    开局时间: '潮历071年04月01日',
    玩家: {模式: '自建', 档案: {姓名: '林客', 出生年: '潮历052年'}},
  }), [
    {确认初始化: {角色组ID: '秦守'}},
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}, 在场: {秦守: true}}},
    {确认事件: {事件ID: '线索开端', 分支ID: '拾获', 显示标题: '码头拾得半页残账'}},
    {写场景: {当前时间: '潮历071年04月02日'}},
    {确认事件: {事件ID: '同期事乙', 分支ID: '发生', 显示标题: '灯塔同日所见之二'}},
    {确认事件: {事件ID: '同期事甲', 分支ID: '发生', 显示标题: '灯塔同日所见之一'}},
    {动态事件: {事件ID: '修补铜灯', 摘要: '在值守室替旧铜灯换了新灯芯。', 实际参与者: ['玩家', '秦守'], 变化: []}},
  ]).state;

  // 1) 旧模式（bookkeeping: false）：完整保留旧字段，但已确认经历与进行中事件串优先用 显示标题
  const legacyRes = route(legacyRouter, state, []);
  const legacyCand = legacyRes.context.事件.候选.find(c => c.事件ID === '隐秘交易');
  assert.ok(legacyCand, '旧模式候选应保留 事件ID');
  assert.equal(legacyCand.事件标题, '剧透候选标题·幕后主使落网');
  assert.equal(legacyCand.分支[0].分支ID, '剧透分支代号·揭穿主谋');
  assert.equal(legacyCand.分支[0].分支结果, '剧透分支结果·主谋身份当场暴露。');

  const legacyHist = legacyRes.context.事件.已确认经历.find(h => h.事件ID === '线索开端');
  assert.ok(legacyHist);
  assert.equal(legacyHist.事件标题, '码头拾得半页残账', '旧模式已确认经历亦优先展示 显示标题');
  const legacyChain = legacyRes.context.世界状态.进行中事件串.find(c => c.事件串ID === '剧透串名·黑幕追踪');
  assert.ok(legacyChain, '旧模式保留 事件串ID');
  assert.equal(legacyChain.已确认[0], '码头拾得半页残账：拿到半页浸湿的残账。');

  // 2) 独立记账模式（bookkeeping: true）：候选匿名化、防踩坑 1/2/3 与动态事件保留 事件ID
  const quietRes = route(quietRouter, state, []);
  const quietRendered = renderContext(quietRes.context);

  // 2a) 候选匿名化：剥离 事件ID / 事件标题 / 分支ID / 分支结果，保留 事件概要 / 触发时间最晚 / 分支条件 / 角色位置
  const quietCands = quietRes.context.事件.候选;
  assert.ok(quietCands.length >= 2);
  for (const cand of quietCands) {
    assert.equal(Object.hasOwn(cand, '事件ID'), false, '独立记账候选不得包含 事件ID');
    assert.equal(Object.hasOwn(cand, '事件标题'), false, '独立记账候选不得包含 事件标题');
    for (const br of cand.分支 ?? []) {
      assert.equal(Object.hasOwn(br, '分支ID'), false, '独立记账候选分支不得包含 分支ID');
      assert.equal(Object.hasOwn(br, '分支结果'), false, '独立记账候选分支不得包含 分支结果');
      assert.ok(br.分支条件, '保留 分支条件');
    }
  }
  const tradeCand = quietCands.find(c => c.事件概要 === '有人趁夜色在灯塔石阶下交换密封铁盒。');
  assert.ok(tradeCand, '独立记账候选须保留 事件概要');
  assert.equal(tradeCand.触发时间最晚, '潮历071年04月20日');
  assert.equal(tradeCand.分支[0].分支条件, '上前拦住提灯人并核对火漆印记。');
  assert.equal(tradeCand.角色位置[0].角色组ID, '秦守');

  // 防踩坑 1：候选前置 经历召回完全等价（线索开端在码头区、白棠不在场，仅能通过 隐秘交易 的门槛 候选前置 召回）
  assert.equal(quietRes.audit.经历.选入.find(e => e.事件ID === '线索开端')?.理由, '候选前置');
  const quietClueHist = quietRes.context.事件.已确认经历.find(h => h.事件标题 === '码头拾得半页残账');
  assert.ok(quietClueHist, '候选前置 召回的已确认经历须出现且使用 显示标题');
  assert.equal(Object.hasOwn(quietClueHist, '事件ID'), false, '独立记账预设已确认经历应省略 事件ID');

  // 动态事件仍保留 事件ID
  const quietDynHist = quietRes.context.事件.已确认经历.find(h => h.事件ID === '修补铜灯');
  assert.ok(quietDynHist, '独立记账下动态事件仍须保留 事件ID');

  // 防踩坑 2：同日两条预设事件在省略 事件ID 后仍按原事件 ID 码点稳定排序（码点序：同期事乙 < 同期事甲），与旧模式同序
  const sameDayTitlesQuiet = quietRes.context.事件.已确认经历
    .filter(h => h.实际时间 === '潮历071年04月02日' && !h.事件ID)
    .map(h => h.事件标题);
  const sameDayTitlesLegacy = legacyRes.context.事件.已确认经历
    .filter(h => h.实际时间 === '潮历071年04月02日' && ['同期事甲', '同期事乙'].includes(h.事件ID))
    .map(h => h.事件标题);
  assert.deepEqual(sameDayTitlesQuiet, ['灯塔同日所见之二', '灯塔同日所见之一']);
  assert.deepEqual(sameDayTitlesQuiet, sameDayTitlesLegacy);

  // 防踩坑 3：<世界状态> → 进行中事件串 隐藏 事件串ID，且由候选激活的 剧透串名·候选激活暗流 仍被准确纳入
  const quietOngoing = quietRes.context.世界状态.进行中事件串;
  assert.ok(Array.isArray(quietOngoing) && quietOngoing.length >= 2);
  for (const ch of quietOngoing) {
    assert.equal(Object.hasOwn(ch, '事件串ID'), false, '独立记账进行中事件串不得含 事件串ID');
  }
  const clueChainQuiet = quietOngoing.find(ch => ch.概述 === '围绕残缺账单与夜间交接展开的调查脉络。');
  assert.ok(clueChainQuiet);
  assert.equal(clueChainQuiet.已确认[0], '码头拾得半页残账：拿到半页浸湿的残账。');
  const candActivatedChain = quietOngoing.find(ch => ch.概述 === '仅因本轮灯塔候选事件而被激活的暗流脉络。');
  assert.ok(candActivatedChain, '防踩坑 3：由活跃候选事件激活的进行中事件串在 bookkeeping: true 下必须照常纳入');

  // 渲染全文零剧透串名/候选标题/分支结果泄露
  for (const secret of [
    '剧透串名·黑幕追踪',
    '剧透串名·候选激活暗流',
    '剧透预设标题·内鬼现身',
    '剧透候选标题·幕后主使落网',
    '剧透分支代号·揭穿主谋',
    '剧透分支结果·主谋身份当场暴露',
    '剧透中段标题·暗流合围',
  ]) {
    assert.equal(quietRendered.includes(secret), false, `独立记账渲染上下文绝不得泄露：${secret}`);
  }

  // 3) 待登记事件在 bookkeeping: true 下亦省略预设 事件ID
  const withPendingState = structuredClone(state);
  withPendingState.世界.当前时间 = '潮历072年01月01日';
  const quietPendingRes = route(quietRouter, withPendingState, []);
  const pendingStorm = quietPendingRes.context.事件.待登记?.find(item => item.事件标题 === '北湾大雾');
  assert.ok(pendingStorm, '待登记预设事件应正常输出');
  assert.equal(Object.hasOwn(pendingStorm, '事件ID'), false, '独立记账待登记预设事件应省略 事件ID');
  assert.equal(pendingStorm.已经发生, true);

  // 4) findMentions 支持通过已确认预设事件的 显示标题 命中「点名」
  const soloAway = applyCommands(protocol, state, [
    {写场景: {当前地点: {地标: '上城', 场景: '钟楼'}, 在场: {秦守: false}}},
  ]).state;
  const mentionRes = route(quietRouter, soloAway, ['刚才在码头拾得半页残账那事，我还记得。']);
  assert.ok(mentionRes.audit.提及.事件.some(item => item.事件ID === '线索开端'), 'findMentions 须通过 显示标题 命中事件');
  assert.equal(mentionRes.audit.经历.选入.find(item => item.事件ID === '线索开端')?.理由, '点名');
  assert.ok(mentionRes.context.事件.已确认经历.some(h => h.事件标题 === '码头拾得半页残账'));
});

test('YG-SPOILER-01-T6：Layer 4 View + TreeView + TreeUI 动态标题、进行中事件串隐名与全貌/调试追溯', async t => {
  const {findAll} = makeStrictDomMock(t);
  const wbDir = await fixture(t);
  const {catalog: baseCatalog, decl} = await compileWorldbook(wbDir, {fs, path});
  const catalog = structuredClone(baseCatalog);

  // 两条进行中事件串，并配上游/下游局部关系（验证局部关系迷雾标题 + 进行中隐名 + 结束后揭晓 + 同名去重）
  catalog.events.push(
    makeEvent({
      id: '暗线一',
      title: '剧透事件甲·密室密信',
      summary: '书房抽屉底端露出折角信笺。',
      earliest: '潮历071年04月01日',
      latest: '潮历071年04月10日',
      places: ['灯塔'],
      participants: ['秦守'],
      branches: [{分支ID: '拆阅', 分支条件: '打开抽屉。', 分支结果: '读到匿名提示。', 变化: []}],
    }),
    makeEvent({
      id: '暗线二',
      title: '剧透事件乙·真相揭晓',
      summary: '在灯塔顶层核对信笺印记。',
      earliest: '潮历071年04月02日',
      latest: '潮历071年04月15日',
      places: ['灯塔'],
      participants: ['秦守'],
      gate: {事件确认: {事件ID: '暗线一', 分支ID: '拆阅'}},
      branches: [{分支ID: '对质', 分支条件: '出示信笺。', 分支结果: '真相水落石出。', 变化: []}],
    }),
    makeEvent({
      id: '暗线三',
      title: '暗线收官',
      earliest: '潮历071年04月05日',
      latest: '潮历071年04月20日',
      places: ['灯塔'],
      participants: ['秦守'],
      gate: {事件确认: {事件ID: '暗线二', 分支ID: '对质'}},
      branches: [{分支ID: '落幕', 分支条件: '尘埃落定。', 分支结果: '风波平息。', 变化: []}],
    }),
    makeEvent({
      id: '同标并行甲',
      title: '剧透并行起',
      earliest: '潮历071年04月01日',
      latest: '潮历071年04月10日',
      places: ['灯塔'],
      participants: ['秦守'],
    }),
    makeEvent({
      id: '同标并行终',
      title: '剧透并行终',
      earliest: '潮历072年01月01日',
      latest: '潮历072年01月10日',
      places: ['灯塔'],
      participants: ['秦守'],
      gate: {事件确认: {事件ID: '同标并行甲'}},
    }),
  );
  catalog.chains.push(
    {
      id: '剧透秘密串·灯塔谋划',
      文件: '历史/事件串/剧透秘密串·灯塔谋划.yaml',
      内容: {
        事件串ID: '剧透秘密串·灯塔谋划',
        概述: '灯塔中围绕一封无名信展开的调查。',
        事件: ['暗线一', '暗线二', '暗线三'],
        结局: [{事件ID: '暗线三', 分支ID: '落幕'}],
      },
    },
    {
      id: '剧透并行串·同名测试',
      文件: '历史/事件串/剧透并行串·同名测试.yaml',
      内容: {
        事件串ID: '剧透并行串·同名测试',
        概述: '测试多条进行中脉络同名去重。',
        事件: ['同标并行甲', '同标并行终'],
        结局: [{事件ID: '同标并行终', 分支ID: '发生'}],
      },
    },
  );

  const protocol = createProtocol({catalog, decl});
  const keeper = createBookkeeper({protocol, catalog, decl});
  const view = createView({protocol, catalog, decl, keeper});
  const treeView = createWorldTreeView({protocol, catalog, decl});

  const s0 = applyCommands(protocol, protocol.seal({
    开局时间: '潮历071年04月01日',
    玩家: {模式: '自建', 档案: {姓名: '林客', 出生年: '潮历052年'}},
  }), [
    {确认初始化: {角色组ID: '秦守'}},
    {写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}, 在场: {秦守: true}}},
  ]).state;

  const s1 = applyCommands(protocol, s0, [
    {确认事件: {事件ID: '暗线一', 分支ID: '拆阅', 显示标题: '抽屉里的折角旧信'}},
  ]).state;

  const s2 = applyCommands(protocol, s1, [
    {写场景: {当前时间: '潮历071年04月02日'}},
    {确认事件: {事件ID: '暗线二', 分支ID: '对质', 显示标题: '顶层灯室的对质'}},
    {确认事件: {事件ID: '同标并行甲', 分支ID: '发生', 显示标题: '抽屉里的折角旧信'}},
  ]).state;

  // 1) view.floor()：修复 L345，优先输出 显示标题
  const floor1 = view.floor(s0, s1, {命令: [], 失败: [], 已写入: ['暗线一']});
  assert.match(floor1.摘要, /发生 抽屉里的折角旧信/);
  assert.equal(floor1.摘要.includes('剧透事件甲·密室密信'), false);

  // 2) view.player()：经历与进行中事件串均用 显示标题；进行中隐藏原始 chain.id，同名去重；已结束揭晓 chain.id
  const playerSecs = view.player(s2);
  const nowSec = playerSecs.find(s => s.标题 === '此刻');
  const expSec = playerSecs.find(s => s.标题 === '经历');
  assert.ok(expSec.项.some(([, desc]) => desc.includes('抽屉里的折角旧信')));
  assert.ok(expSec.项.some(([, desc]) => desc.includes('顶层灯室的对质')));
  assert.equal(JSON.stringify(expSec).includes('剧透事件甲·密室密信'), false);
  assert.equal(JSON.stringify(expSec).includes('剧透事件乙·真相揭晓'), false);

  const ongoingTitles = nowSec.子段.map(c => c.标题);
  assert.ok(ongoingTitles.includes('进行中脉络 · 抽屉里的折角旧信'));
  assert.ok(ongoingTitles.includes('进行中脉络 · 抽屉里的折角旧信 #2'), '多条同派生标题进行中脉络应自动追加 #2 去重');
  assert.equal(JSON.stringify(nowSec).includes('剧透秘密串·灯塔谋划'), false);
  assert.equal(JSON.stringify(nowSec).includes('剧透并行串·同名测试'), false);
  const secretChainCard = nowSec.子段.find(c => c.行?.includes('灯塔中围绕一封无名信展开的调查。'));
  assert.deepEqual(secretChainCard.项, [['已发生', ['抽屉里的折角旧信', '顶层灯室的对质']]]);

  // 3) view.debug()：保留完整预设标题、原始 事件ID、原始 chain.id 以及 显示标题 对照
  const debugSecs = view.debug(s2, []);
  const debugEventsSec = debugSecs.find(s => s.标题 === '事件');
  const debugChainSec = debugEventsSec.子段.find(c => c.标题 === '剧透秘密串·灯塔谋划');
  assert.ok(debugChainSec, '调试面板保留原始事件串ID');
  const row1 = debugChainSec.表.行.find(row => row[1].includes('暗线一'));
  assert.equal(row1[1], '剧透事件甲·密室密信〔暗线一｜显示：抽屉里的折角旧信〕');

  // 4) TreeView + TreeUI 迷雾模式（revealAll: false）
  const fogSnap = treeView.snapshot(s2, {revealAll: false});
  const fogJson = JSON.stringify(fogSnap);
  assert.equal(fogJson.includes('剧透秘密串·灯塔谋划'), false, '迷雾 snapshot 任意字段均不得泄露进行中事件串ID');
  assert.equal(fogJson.includes('剧透并行串·同名测试'), false, '迷雾 snapshot 不得泄露并行进行中事件串ID');
  assert.equal(fogJson.includes('剧透事件甲·密室密信'), false, '迷雾 snapshot 不得泄露已被显示标题替换的预设标题');
  assert.equal(fogJson.includes('剧透事件乙·真相揭晓'), false);

  const fogSecretChain = fogSnap.主树.事件串.find(c => c.概述 === '灯塔中围绕一封无名信展开的调查。');
  assert.ok(fogSecretChain);
  assert.equal(fogSecretChain.匿名事件串, true);
  assert.equal(fogSecretChain.事件串ID, fogSecretChain.显示标题);
  assert.match(fogSecretChain.事件串ID, /^进行中脉络 · 抽屉里的折角旧信(?: #2)?$/);
  assert.deepEqual(fogSecretChain.事件.map(e => e.事件标题), ['抽屉里的折角旧信', '顶层灯室的对质']);
  assert.deepEqual(fogSecretChain.事件[0].事件串, [fogSecretChain.事件串ID]);
  assert.ok(fogSnap.筛选项.事件串.includes('进行中脉络 · 抽屉里的折角旧信'));
  assert.ok(fogSnap.筛选项.事件串.includes('进行中脉络 · 抽屉里的折角旧信 #2'));

  // 搜索过滤按原始进行中事件串ID零命中，按显示标题可命中
  assert.equal(filterTreeSnapshot(fogSnap, {query: '剧透秘密串·灯塔谋划'}).匹配事件总数, 0);
  assert.equal(filterTreeSnapshot(fogSnap, {query: '抽屉里的折角旧信'}).匹配事件总数, 2);

  // 迷雾详情与局部关系均使用 显示标题，零预设剧透标题泄露
  const fogDetail2 = treeView.eventDetail(s2, '暗线二', {revealAll: false});
  assert.equal(fogDetail2.事件标题, '顶层灯室的对质');
  assert.equal(fogDetail2.局部关系.上游前置.length, 1);
  assert.equal(fogDetail2.局部关系.上游前置[0].事件标题, '抽屉里的折角旧信');
  assert.equal(JSON.stringify(fogDetail2).includes('剧透事件甲·密室密信'), false);
  assert.equal(JSON.stringify(fogDetail2).includes('剧透事件乙·真相揭晓'), false);

  // 迷雾 DOM 渲染：零泄露原始进行中事件串ID与剧透预设标题，下拉框无「事件串：进行中脉络」冗余前缀
  const fogDom = renderWorldTree({treeView, state: s2, revealAll: false});
  const fogDomText = fogDom.text();
  assert.equal(fogDomText.includes('剧透秘密串·灯塔谋划'), false);
  assert.equal(fogDomText.includes('剧透并行串·同名测试'), false);
  assert.equal(fogDomText.includes('剧透事件甲·密室密信'), false);
  assert.equal(fogDomText.includes('剧透事件乙·真相揭晓'), false);
  assert.ok(fogDomText.includes('进行中脉络 · 抽屉里的折角旧信'));
  const chainSelectOptions = findAll(fogDom, n => n.tag === '<option>').map(o => o.text());
  assert.ok(chainSelectOptions.includes('进行中脉络 · 抽屉里的折角旧信'));
  assert.equal(chainSelectOptions.some(t => t.includes('事件串：进行中脉络')), false, '下拉框不得出现「事件串：进行中脉络」冗余前缀');

  // 5) 全貌模式（revealAll: true）：保留原始 事件ID / 预设标题 / 事件串ID，并附带 显示标题 对照
  const fullSnap = treeView.snapshot(s2, {revealAll: true});
  const fullChain = fullSnap.主树.事件串.find(c => c.事件串ID === '剧透秘密串·灯塔谋划');
  assert.ok(fullChain);
  assert.equal(fullChain.显示标题, '剧透秘密串·灯塔谋划');
  const fullEv1 = fullChain.事件.find(e => e.事件ID === '暗线一');
  assert.equal(fullEv1.事件标题, '剧透事件甲·密室密信');
  assert.equal(fullEv1.显示标题, '抽屉里的折角旧信');
  const fullEv3 = fullChain.事件.find(e => e.事件ID === '暗线三');
  assert.equal(fullEv3.显示标题, null);

  const fullDetail1 = treeView.eventDetail(s2, '暗线一', {revealAll: true});
  assert.equal(fullDetail1.事件标题, '剧透事件甲·密室密信');
  assert.equal(fullDetail1.显示标题, '抽屉里的折角旧信');

  const fullDom = renderWorldTree({treeView, state: s2, revealAll: true});
  const fullDomText = fullDom.text();
  assert.ok(fullDomText.includes('剧透秘密串·灯塔谋划'));
  // 点击选中 暗线一 查看全貌详情中的「局内显示标题」行
  const ev1Btn = findAll(fullDom, n => n.tag === '<button>' && n.attrs['data-event-id'] === '暗线一')[0];
  assert.ok(ev1Btn);
  ev1Btn.handlers.click({preventDefault() {}});
  const fullDomAfterClick = fullDom.text();
  assert.ok(fullDomAfterClick.includes('局内显示标题'));
  assert.ok(fullDomAfterClick.includes('抽屉里的折角旧信'));

  // 6) 事件串结束后：玩家面板「已经结束」与迷雾世界树均揭晓原始 事件串ID
  const sEnded = applyCommands(protocol, s2, [
    {写场景: {当前时间: '潮历071年04月05日'}},
    {确认事件: {事件ID: '暗线三', 分支ID: '落幕', 显示标题: '风波平息后的黎明'}},
  ]).state;
  const endedNowSec = view.player(sEnded).find(s => s.标题 === '此刻');
  const endedRow = endedNowSec.项.find(([k]) => k === '已经结束');
  assert.ok(endedRow && endedRow[1].includes('剧透秘密串·灯塔谋划'), '已结束事件串应在玩家面板「已经结束」揭晓完整名称');

  const fogSnapEnded = treeView.snapshot(sEnded, {revealAll: false});
  const endedFogChain = fogSnapEnded.主树.事件串.find(c => c.事件串ID === '剧透秘密串·灯塔谋划');
  assert.ok(endedFogChain, '已结束事件串应在迷雾世界树显示原始 事件串ID');
  assert.equal(endedFogChain.匿名事件串, false);
  assert.equal(endedFogChain.显示标题, '剧透秘密串·灯塔谋划');
});
