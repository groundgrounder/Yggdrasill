import {test, assert, fs, path, fixture, edit} from './helpers.mjs';
import {compileWorldbook} from '../core/catalog.mjs';
import {createProtocol} from '../core/protocol.mjs';
import {applyCommands} from '../core/commands.mjs';
import {loadRouter, route} from '../core/index.mjs';
import {createOpeningDraft} from '../adapter/opening.mjs';
import {openingNode} from '../adapter/opening-ui.mjs';
import {createBookkeeper} from '../adapter/bookkeeper.mjs';
import {createView} from '../adapter/view.mjs';

function makeDomMock(t) {
  const saved = Object.getOwnPropertyDescriptor(globalThis, '$');
  t.after(() => {
    if (saved) Object.defineProperty(globalThis, '$', saved);
    else delete globalThis.$;
  });
  const makeNode = tag => {
    const self = {tag, children: [], value: '', classes: [], handlers: {}, field: undefined, properties: {}, attrs: {}, shown: true};
    return Object.assign(self, {
      css: () => self,
      attr: (k, v) => {
        if (typeof k === 'object') Object.assign(self.attrs, k);
        else if (v !== undefined) self.attrs[k] = v;
        return self;
      },
      prop: (k, v) => v === undefined ? self.properties[k] : (self.properties[k] = v, self),
      addClass: names => { self.classes.push(...String(names).split(' ').filter(Boolean)); return self; },
      val: v => v === undefined ? self.field : (self.field = v, self),
      on: (type, fn) => { self.handlers[type] = fn; return self; },
      toggle: shown => { self.shown = shown; return self; },
      hide: () => self.toggle(false),
      show: () => self.toggle(true),
      empty: () => { self.children = []; return self; },
      append: (...children) => { self.children.push(...children.flat(Infinity).filter(Boolean)); return self; },
      text: v => v === undefined ? [self.value, ...self.children.map(c => c.text())].filter(Boolean).join('\n') : (self.value = v, self),
    });
  };
  globalThis.$ = tag => makeNode(tag);
  const findAll = (root, pred, out = []) => {
    if (!root) return out;
    if (pred(root)) out.push(root);
    for (const child of root.children ?? []) findAll(child, pred, out);
    return out;
  };
  return {
    find: (root, pred) => findAll(root, pred)[0],
    findAll,
  };
}

async function makeMixedBirthFixture(t) {
  const wbDir = await fixture(t);
  // 秦守：纪元前出生，潮历060年时应为 70 岁
  await edit(wbDir, '角色/秦守/档案/秦守·守塔期/基本信息.txt', data => {
    data.出生年 = '潮历前010年';
  });
  // 周岚：潮历060年出生，当年 0 岁
  await edit(wbDir, '角色/周岚/档案/周岚·港务期/基本信息.txt', data => {
    data.出生年 = '潮历060年';
  });
  // 白棠：潮历084年出生，潮历060年时未出生（差 24 年）
  await edit(wbDir, '角色/白棠/档案/白棠·少女期/基本信息.txt', data => {
    data.出生年 = '潮历084年';
  });
  await edit(wbDir, '角色/白棠/档案/白棠·商会期/基本信息.txt', data => {
    data.出生年 = '潮历084年';
  });
  // 周岚默认启用，便于在 A3/A4 同步验证 0 岁角色
  await edit(wbDir, '角色/周岚/角色组.yaml', data => {
    data.默认启用 = true;
  });
  // 灯塔学徒：多版本不同出生年（林澜无出生年；林汐少年期为未出生潮历067年、学徒期为非默认档案且晚于潮历072年）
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
  return wbDir;
}

test('YG-FIX-11-A2：本局面板负年龄守卫、在场与不在场未出生角色、0 岁与纪元前跨纪元，以及路由对齐', async t => {
  const wbDir = await makeMixedBirthFixture(t);
  const {protocol, router} = await loadRouter(wbDir, {fs, path});
  const {catalog, decl} = router;
  const keeper = createBookkeeper({protocol, catalog, decl});
  const view = createView({protocol, catalog, decl, keeper});

  // 1) 扮演未出生角色 白棠（出生年 潮历084年，当前时间 潮历060年），同时包含：
  //    - 在场未出生 NPC：灯塔学徒（版本 林汐，出生年 潮历067年）
  //    - 在场 0 岁 NPC：周岚（出生年 潮历060年）
  //    - 在场纪元前出生 NPC：秦守（出生年 潮历前010年，70 岁）
  const sealed = protocol.seal({
    开局时间: '潮历060年04月01日',
    角色组: {
      白棠: {启用: true, 版本ID: '白棠'},
      灯塔学徒: {启用: true, 版本ID: '林汐'},
      周岚: {启用: true, 版本ID: '周岚'},
      秦守: {启用: true, 版本ID: '秦守'},
    },
    玩家: {模式: '扮演', 扮演角色组: '白棠'},
  });
  const presentRun = applyCommands(protocol, sealed, [
    {确认初始化: {角色组ID: '白棠'}},
    {确认初始化: {角色组ID: '灯塔学徒'}},
    {确认初始化: {角色组ID: '周岚'}},
    {确认初始化: {角色组ID: '秦守'}},
    {写场景: {
      当前地点: {地标: '灯塔', 场景: '值守室'},
      在场: {灯塔学徒: true, 周岚: true, 秦守: true},
    }},
  ]);
  assert.deepEqual(presentRun.失败, []);

  const sections = view.player(presentRun.state);
  const findCard = title => sections.find(sec => sec.标题 === title);

  const selfCard = findCard('白棠');
  assert.ok(selfCard, '应展示扮演角色卡片');
  assert.equal(selfCard.标记.some(tag => /-\d+\s*岁/.test(tag)), false, '未出生扮演角色不得渲染负岁数');
  assert.equal(selfCard.标记.some(tag => /岁/.test(tag)), false, '未出生扮演角色应省略岁数标签');
  assert.ok(selfCard.标记.includes('白棠·少女期'), '应保留当前档案ID标签');
  assert.ok(selfCard.标记.includes('玩家扮演'), '应保留玩家扮演标签');

  const unbornPresentNpc = findCard('林汐');
  assert.ok(unbornPresentNpc, '应展示在场未出生 NPC 卡片');
  assert.equal(unbornPresentNpc.标记.some(tag => /岁/.test(tag)), false, '在场未出生 NPC 应省略岁数标签');
  assert.ok(unbornPresentNpc.标记.includes('林汐·少年期'));

  const zeroAgeNpc = findCard('周岚');
  assert.ok(zeroAgeNpc, '应展示当年出生 0 岁 NPC 卡片');
  assert.ok(zeroAgeNpc.标记.includes('0 岁'), '出生年等于当前时间应显示 0 岁');

  const preEpochNpc = findCard('秦守');
  assert.ok(preEpochNpc, '应展示纪元前出生 NPC 卡片');
  assert.ok(preEpochNpc.标记.includes('70 岁'), '纪元前跨纪元场景应正确显示正整数 70 岁');

  // 2) 不在场（已初始化）的未出生 NPC 同样省略负岁数
  const awayRun = applyCommands(protocol, presentRun.state, [
    {写场景: {在场: {灯塔学徒: false}}},
  ]);
  assert.deepEqual(awayRun.失败, []);
  const awaySections = view.player(awayRun.state);
  const absentSec = awaySections.find(sec => sec.标题 === '不在场');
  assert.ok(absentSec, '应存在不在场段落');
  const unbornAwayNpc = absentSec.子段.find(sec => sec.标题 === '林汐');
  assert.ok(unbornAwayNpc, '已初始化离场的未出生 NPC 应位于不在场列表');
  assert.equal(unbornAwayNpc.标记.some(tag => /岁/.test(tag)), false, '不在场未出生 NPC 不得渲染负岁数');
  assert.ok(unbornAwayNpc.标记.includes('林汐·少年期'));

  // 3) 路由 route() 对未出生在场角色省略 年龄 字段但保留 基本信息.出生年，0 岁与纪元前正常输出
  const routed = route(router, presentRun.state, []);
  const byRoleId = id => routed.context.在场角色.find(item => item.角色组ID === id);

  const rpRouted = byRoleId('白棠');
  assert.ok(rpRouted);
  assert.equal(Object.hasOwn(rpRouted, '年龄'), false, '路由不得输出负年龄');
  assert.equal(rpRouted.档案.基本信息.出生年, '潮历084年', '路由应保留基本信息.出生年');

  const unbornNpcRouted = byRoleId('灯塔学徒');
  assert.ok(unbornNpcRouted);
  assert.equal(Object.hasOwn(unbornNpcRouted, '年龄'), false);
  assert.equal(unbornNpcRouted.档案.基本信息.出生年, '潮历067年');

  assert.equal(byRoleId('周岚').年龄, 0);
  assert.equal(byRoleId('秦守').年龄, 70);
});

test('YG-FIX-11-A3：开局草稿出生年/年龄计算、未出生非阻断放行、实时联动、非法时间降级与自建硬拦截', async t => {
  const wbDir = await makeMixedBirthFixture(t);
  const {catalog, decl} = await compileWorldbook(wbDir, {fs, path});
  catalog.openingOptions.内容.自由组合 = true;
  const protocol = createProtocol({catalog, decl});

  const draft = createOpeningDraft({
    protocol, catalog, decl,
    defaults: {开局时间: '潮历060年04月01日'},
    commands: [{写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}}}],
  });

  // 1) 多名角色（纪元前已出生、当年 0 岁、未出生、无出生年）精确计算
  assert.equal(draft.setPlayerMode('扮演').ok, true);
  assert.equal(draft.setPlayerGroup('白棠').ok, true);
  let snap = draft.snapshot();
  const groupRow = id => snap.角色组.find(item => item.id === id);

  assert.equal(groupRow('秦守').出生年, '潮历前010年');
  assert.equal(groupRow('秦守').开局年龄, 70);
  assert.equal(groupRow('秦守').未出生, false);
  assert.equal(groupRow('秦守').出生年差, null);

  assert.equal(groupRow('周岚').出生年, '潮历060年');
  assert.equal(groupRow('周岚').开局年龄, 0);
  assert.equal(groupRow('周岚').未出生, false);
  assert.equal(groupRow('周岚').出生年差, null);

  assert.equal(groupRow('白棠').出生年, '潮历084年');
  assert.equal(groupRow('白棠').开局年龄, null);
  assert.equal(groupRow('白棠').未出生, true);
  assert.equal(groupRow('白棠').出生年差, 24);

  assert.equal(groupRow('灯塔学徒').出生年, null);
  assert.equal(groupRow('灯塔学徒').开局年龄, null);
  assert.equal(groupRow('灯塔学徒').未出生, false);
  assert.equal(groupRow('灯塔学徒').出生年差, null);

  // 停用角色安全回退 null / false
  assert.equal(draft.setGroup('周岚', {启用: false}).ok, true);
  snap = draft.snapshot();
  assert.equal(groupRow('周岚').出生年, null);
  assert.equal(groupRow('周岚').开局年龄, null);
  assert.equal(groupRow('周岚').未出生, false);
  assert.equal(groupRow('周岚').出生年差, null);
  assert.equal(draft.setGroup('周岚', {启用: true}).ok, true);

  // 2) 选中未出生角色 白棠：扮演表单附带未出生提示，且 previewNow / prepare / seal 全部非阻断放行
  snap = draft.snapshot();
  assert.equal(snap.扮演表单.出生年, '潮历084年');
  assert.equal(snap.扮演表单.开局年龄, null);
  assert.equal(snap.扮演表单.未出生, true);
  assert.equal(typeof snap.扮演表单.未出生提示, 'string');
  assert.ok(snap.扮演表单.未出生提示.includes('白棠·少女期'), '提示应包含生效档案ID');
  assert.ok(snap.扮演表单.未出生提示.includes('潮历084年'), '提示应包含档案出生年');
  assert.ok(snap.扮演表单.未出生提示.includes('24'), '提示应包含晚于当前开局时间的年数差');
  assert.ok(snap.扮演表单.未出生提示.includes('默认档案'), '默认档案生效时应明确指出默认档案');
  assert.ok(snap.扮演表单.未出生提示.includes('逆时穿越'), '提示应明确可继续以逆时穿越开局');

  assert.equal(draft.previewNow().ok, true);
  const prepared = draft.prepare();
  assert.equal(prepared.ok, true, '扮演未出生角色 prepare() 必须放行');
  assert.doesNotThrow(() => protocol.seal({
    开局时间: '潮历060年04月01日',
    玩家: {模式: '扮演', 扮演角色组: '白棠'},
  }), '扮演未出生角色 protocol.seal() 必须放行');

  // 3) 多版本切换：灯塔学徒切至 林汐 后转为未出生，切回 林澜 后恢复无出生年
  assert.equal(draft.setPlayerGroup('灯塔学徒').ok, true);
  assert.equal(draft.snapshot().扮演表单.未出生, false);
  assert.equal(draft.snapshot().扮演表单.未出生提示, null);

  assert.equal(draft.setGroup('灯塔学徒', {版本ID: '林汐'}).ok, true);
  snap = draft.snapshot();
  assert.equal(groupRow('灯塔学徒').出生年, '潮历067年');
  assert.equal(groupRow('灯塔学徒').未出生, true);
  assert.equal(groupRow('灯塔学徒').出生年差, 7);
  assert.equal(snap.扮演表单.未出生, true);
  assert.ok(snap.扮演表单.未出生提示.includes('林汐·少年期'));
  assert.ok(snap.扮演表单.未出生提示.includes('潮历067年'));
  assert.ok(snap.扮演表单.未出生提示.includes('7'));

  // 非默认档案生效且未出生时，文案使用“当前生效档案”而非“默认档案”
  assert.equal(draft.setTime('潮历072年01月01日').ok, true);
  snap = draft.snapshot();
  assert.equal(snap.扮演表单.基线.档案ID, '林汐·学徒期');
  assert.equal(snap.扮演表单.未出生, true);
  assert.ok(snap.扮演表单.未出生提示.includes('林汐·学徒期'));
  assert.ok(snap.扮演表单.未出生提示.includes('潮历080年'));
  assert.ok(snap.扮演表单.未出生提示.includes('8'));
  assert.ok(snap.扮演表单.未出生提示.includes('当前生效档案'));
  assert.equal(snap.扮演表单.未出生提示.includes('默认档案'), false);

  // 调晚开局时间至 >= 出生年：未出生归 false，提示归 null，年龄实时更新
  assert.equal(draft.setTime('潮历080年01月01日').ok, true);
  snap = draft.snapshot();
  assert.equal(snap.扮演表单.未出生, false);
  assert.equal(snap.扮演表单.未出生提示, null);
  assert.equal(snap.扮演表单.开局年龄, 0);

  // 切回已出生角色 秦守（潮历前010年 -> 080年为 90 岁）
  assert.equal(draft.setPlayerGroup('秦守').ok, true);
  snap = draft.snapshot();
  assert.equal(snap.扮演表单.未出生, false);
  assert.equal(snap.扮演表单.未出生提示, null);
  assert.equal(snap.扮演表单.开局年龄, 90);

  // 4) 填入非法开局时间时安全降级不抛异常
  assert.equal(draft.setTime('非法时间格式').ok, false);
  assert.doesNotThrow(() => { snap = draft.snapshot(); });
  for (const row of snap.角色组) {
    assert.equal(row.出生年, null);
    assert.equal(row.开局年龄, null);
    assert.equal(row.未出生, false);
    assert.equal(row.出生年差, null);
  }
  assert.equal(snap.扮演表单.出生年, null);
  assert.equal(snap.扮演表单.开局年龄, null);
  assert.equal(snap.扮演表单.未出生, false);
  assert.equal(snap.扮演表单.未出生提示, null);

  // 5) 自建模式输入晚于开局时间的出生年仍被 seal() 硬拦截
  assert.throws(
    () => protocol.seal({
      开局时间: '潮历060年04月01日',
      玩家: {模式: '自建', 档案: {姓名: '旅人', 出生年: '潮历065年'}},
    }),
    error => error?.code === '封卷.参数' && /不能晚于开局时间/.test(error.message),
  );
  assert.equal(draft.setTime('潮历060年04月01日').ok, true);
  assert.equal(draft.setPlayerMode('自建').ok, true);
  assert.equal(draft.setProfileField('出生年', '潮历065年').ok, false);
  assert.equal(draft.prepare().ok, false);
});

test('YG-FIX-11-A4：开局界面扮演下拉列表年龄/未出生标注与警示条实时渲染联动', async t => {
  const {find, findAll} = makeDomMock(t);
  const wbDir = await makeMixedBirthFixture(t);
  const {catalog, decl} = await compileWorldbook(wbDir, {fs, path});
  const protocol = createProtocol({catalog, decl});

  const draft = createOpeningDraft({
    protocol, catalog, decl,
    defaults: {开局时间: '潮历060年04月01日'},
    commands: [{写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}}}],
  });
  assert.equal(draft.setPlayerMode('扮演').ok, true);
  assert.equal(draft.setPlayerGroup('白棠').ok, true);

  const root = openingNode(draft);
  const findFieldControl = labelText => {
    const field = find(root, n => n.classes.includes('ygg-field')
      && n.children[0]?.tag === '<label>'
      && n.children[0].text().startsWith(labelText));
    return field?.children?.[1];
  };
  const roleSelectOptions = () => {
    const sel = findFieldControl('扮演角色组');
    assert.ok(sel, '应渲染扮演角色组下拉框');
    return sel.children.filter(c => c.tag === '<option>').map(opt => [opt.val(), opt.text()]);
  };
  const unbornWarns = () => findAll(root, n => n.classes.includes('ygg-opening-warn') && n.text().includes('出生年'));

  // 1) 下拉列表同时覆盖：已出生 N 岁、当年 0 岁、未出生标注、无出生年纯显示名，且 option.value 保持角色组 ID
  let options = roleSelectOptions();
  const optMap = Object.fromEntries(options);
  assert.equal(optMap.秦守, '秦守（70 岁）');
  assert.equal(optMap.周岚, '周岚（0 岁）');
  assert.equal(optMap.白棠, '白棠（未出生 · 生于潮历084年）');
  assert.equal(optMap.灯塔学徒, '灯塔学徒');

  // 2) 选中未出生角色 白棠 时渲染 .ygg-opening-warn 且包含提示文本
  let warns = unbornWarns();
  assert.equal(warns.length, 1, '选中未出生角色时应渲染 .ygg-opening-warn 警示块');
  assert.ok(warns[0].text().includes('白棠·少女期'));
  assert.ok(warns[0].text().includes('潮历084年'));
  assert.ok(warns[0].text().includes('24'));

  // 3) 切回已出生角色 周岚：警示块消失
  findFieldControl('扮演角色组').handlers.change({target: {value: '周岚'}});
  assert.equal(unbornWarns().length, 0, '切回已出生角色后警示块应消失');

  // 4) 切换角色版本：扮演 灯塔学徒（林澜无出生年 -> 切至 林汐未出生），下拉文案与警示块实时联动
  findFieldControl('扮演角色组').handlers.change({target: {value: '灯塔学徒'}});
  assert.equal(unbornWarns().length, 0);
  const apprenticeRow = find(root, n => n.classes.includes('ygg-group-row') && n.text().includes('灯塔学徒'));
  assert.ok(apprenticeRow);
  const versionSelect = find(apprenticeRow, n => n.tag === '<select>');
  assert.ok(versionSelect);
  versionSelect.handlers.change({target: {value: '林汐'}});
  assert.equal(Object.fromEntries(roleSelectOptions()).灯塔学徒, '灯塔学徒（未出生 · 生于潮历067年）');
  assert.equal(unbornWarns().length, 1);
  assert.ok(unbornWarns()[0].text().includes('林汐·少年期'));

  // 5) 切回未出生角色 白棠，再调晚开局时间至 >= 出生年（潮历090年）：警示块消失且下拉文案同步刷新
  findFieldControl('扮演角色组').handlers.change({target: {value: '白棠'}});
  assert.equal(unbornWarns().length, 1);

  findFieldControl('开局时间').handlers.change({target: {value: '潮历090年04月01日'}});
  assert.equal(unbornWarns().length, 0, '调晚开局时间至 >= 出生年后警示块应消失');
  options = roleSelectOptions();
  const updatedOptMap = Object.fromEntries(options);
  assert.equal(updatedOptMap.白棠, '白棠（6 岁）');
  assert.equal(updatedOptMap.周岚, '周岚（30 岁）');
  assert.equal(updatedOptMap.秦守, '秦守（100 岁）');
  assert.equal(updatedOptMap.灯塔学徒, '灯塔学徒（10 岁）');
});
