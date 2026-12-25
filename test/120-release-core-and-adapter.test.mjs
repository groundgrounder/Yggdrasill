import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {registerAdapterEvents} from '../adapter/events.mjs';
import {packCard, safeCardFileStem} from '../adapter/pack.mjs';
import {
  bookkeepingMeta, createHistoryAudit, escapeHtml, ownershipOf, RECORD_FORMAT, RECORD_KEY, sanitizeText, storedManifest,
} from '../adapter/records.mjs';
import {parsePngCard as parseStPng} from '../adapter/st-unpack.mjs';
import {sanitizeCustomCss, validateThemeCss, validateThemeEntry} from '../adapter/themes.mjs';
import {inspectCard, parsePngCard, unpackCard} from '../adapter/unpack.mjs';
import {parsePackArgs} from '../cli/pack.mjs';
import {applyWorldbookPatch, assertSafeSegment, readWorldbookFiles} from '../cli/novel/fs.mjs';
import {applyCommands} from '../core/commands.mjs';
import {checkCondition} from '../core/conditions.mjs';
import {buildNovelContext, compileNovelWorldbook, sanitizeNovelEventContext} from '../core/novel-engine.mjs';
import {buildEpubDocumentEntries, buildNovelExportModel} from '../core/novel-export.mjs';
import {scanNovelTree, stringifyNovelMarkdown} from '../core/novel-format.mjs';
import {buildPlayToNovelDraft} from '../core/novel-sync.mjs';
import {createProtocol} from '../core/protocol.mjs';
import {crc32, embedCardInPng} from '../core/sha256.mjs';
import {parseYaml, stringifyYaml} from '../core/yaml.mjs';
import {createTempPackRepo, example} from './helpers.mjs';

const fixtureProject = path.dirname(example);
const readNodeFiles = async dir => (await readWorldbookFiles(fs, path, dir)).files;
const legacyFingerprint = 'e429981c0e152c4f07d66e99260f04bc05d73161baa85e028deea40271414b5a';
const novelPath = '正文/001-灯下.md';
const chapter = (frontmatter = {}, body = '夜色沉落。') => scanNovelTree({
  [`小说/${novelPath}`]: stringifyNovelMarkdown({标题: '灯下', ...frontmatter}, body),
});

async function temp(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-release-regression-'));
  t.after(() => fs.rm(root, {recursive: true, force: true}));
  return root;
}

function setYaml(files, name, edit) {
  const data = parseYaml(files[name]);
  edit(data);
  files[name] = stringifyYaml(data);
}

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const generatedPureJs = path.join(repoRoot, 'client/rust/assets/ygg_pure.generated.js');
let preparePromise;
const ensureGeneratedPureJs = async () => {
  try {
    await fs.access(generatedPureJs);
  } catch {
    preparePromise ??= execFileAsync(
      process.execPath,
      [path.join(repoRoot, 'client/scripts/prepare-engine.mjs')],
      {cwd: repoRoot},
    );
    await preparePromise;
  }
};
const loadBridge = async () => {
  await ensureGeneratedPureJs();
  await import('../client/rust/assets/ygg_pure.generated.js');
  return globalThis.__ygg;
};

test('100C POV 保留本人角色位置与公共经历，屏蔽其他角色私密信息及排除事件', () => {
  const state = {事件: {议事: {实际参与者: ['乙']}, 巡逻: {实际参与者: ['甲', '乙']}}};
  const context = {事件: {
    待初始化: [{角色组ID: '乙'}],
    已确认经历: [
      {事件ID: '议事', 角色位置: [{角色组ID: '乙'}], 隐秘信息: ['乙的想法'], 公开信息: ['议事已完毕']},
      {事件ID: '巡逻', 角色位置: [{角色组ID: '甲'}, {角色组ID: '乙'}], 隐秘信息: ['甲所见']},
      {事件ID: '排除'},
    ],
  }};
  sanitizeNovelEventContext(context, state, new Set(['排除']), '甲');
  assert.deepEqual(context.事件, {已确认经历: [
    {事件ID: '议事', 公开信息: ['议事已完毕']},
    {事件ID: '巡逻', 角色位置: [{角色组ID: '甲'}], 隐秘信息: ['甲所见']},
  ]});
});

test('100C 小说与 IDE 按事件门槛、分支门槛及禁用角色组标记世界线', async () => {
  const files = await readNodeFiles(fixtureProject);
  files['世界书/历史/世界线/灯线.yaml'] = '概述: 灯塔仍亮。\n默认: true\n';
  files['世界书/历史/世界线/雾线.yaml'] = '概述: 雾遮海峡。\n角色组: {秦守: {启用: false}}\n';
  for (const file of Object.keys(files).filter(key => key.startsWith('世界书/历史/开局方案/')))
    setYaml(files, file, plan => { plan.世界线 = '灯线'; });
  setYaml(files, '世界书/历史/事件/拜师/事件.txt', event => {
    event.门槛 = {any: [{世界线: {世界线ID: '灯线'}}, {世界线: {世界线ID: '雾线'}}]};
    event.分支.forEach(branch => { branch.门槛 = {世界线: {世界线ID: '灯线'}}; });
  });
  const compiled = await compileNovelWorldbook(files);
  assert.deepEqual([...compiled.worldlineEventIndex.get('拜师')], ['灯线']);
  const result = await buildNovelContext(files, chapter({世界线: '雾线', 时间: '潮历071年03月01日'}), novelPath);
  assert.ok(result.excludedBranchEventIds.includes('拜师'));
  const bridge = await loadBridge();
  const visuals = JSON.parse(await bridge.ideBuildWorldVisuals(JSON.stringify(files)));
  const record = visuals.worldTree.nodes.find(node => node.id === '拜师');
  assert.deepEqual(record.worldlines, ['灯线']);
});

test('100C 提及窗口为 2 时同时路由前章摘要、大纲、批注和最后指令', async () => {
  const files = await readNodeFiles(fixtureProject);
  setYaml(files, '世界书/角色/周岚/角色组.yaml', group => { group.默认启用 = true; });
  const tree = scanNovelTree({
    '小说/正文/001-前章.md': stringifyNovelMarkdown({标题: '前章', 梗概: '潮汐号靠岸。'}, '前章正文。'),
    '小说/正文/002-后章.md': stringifyNovelMarkdown(
      {标题: '后章', 梗概: '白棠等候。', 时间: '潮历071年04月01日', 视角: '秦守'},
      '<!-- 周岚旁观。 -->\n后章正文。',
    ),
  });
  const context = await buildNovelContext(files, tree, '正文/002-后章.md', {instruction: '写清收束动作。'});
  const hitRoles = context.audit.routedAudit.提及.角色组.map(record => record.角色组ID);
  assert.ok(hitRoles.includes('白棠'));
  assert.ok(hitRoles.includes('周岚'));
  assert.ok(context.audit.routedAudit.条目.船只.选入.some(entry => entry.条目ID === '潮汐号'));
});

test('100C 缺省改编楼层与分章参数保留全段，并剥离思考块及注释', async () => {
  const floors = [
    {floor: 3, narration: '<think>内部笔记</think>开头。'},
    {floor: 4, narration: '<!-- 编辑标记 -->结尾。'},
  ];
  const options = {fromFloor: null, toFloor: '', targetSectionIndex: null, maxFloorsPerChapter: 1};
  const draft = buildPlayToNovelDraft({floors}, [], options);
  const bridge = await loadBridge();
  const prompt = JSON.parse(await bridge.buildPlayToNovelPrompt('{}', JSON.stringify({floors}), JSON.stringify(options)));
  assert.deepEqual(prompt.range, {fromFloor: 3, toFloor: 4});
  for (const result of [draft, prompt]) {
    const serialized = JSON.stringify(result);
    assert.match(serialized, /开头/u);
    assert.match(serialized, /结尾/u);
    assert.doesNotMatch(serialized, /内部笔记|编辑标记/u);
  }
});

test('100C EPUB 拒绝空目录并保留合法 XML 字符', () => {
  assert.throws(() => buildEpubDocumentEntries(buildNovelExportModel(scanNovelTree({}))), /没有可导出的章节/u);
  const entries = buildEpubDocumentEntries(buildNovelExportModel(chapter({}, '一\f二 & 三 🐚')));
  const xhtml = entries.find(entry => entry.name.endsWith('.xhtml') && entry.name !== 'OEBPS/nav.xhtml');
  assert.ok(xhtml);
  assert.match(xhtml.content, /一二 &amp; 三 🐚/u);
  assert.doesNotMatch(xhtml.content, /\f/u);
});

test('100C 热生长编辑和丢弃后的状态须能重新创建协议视图', async () => {
  const bridge = await loadBridge();
  const files = await readNodeFiles(fixtureProject);
  const roleTemplate = JSON.parse(await bridge.ideCreateEntityTemplate('角色组',
    JSON.stringify({id: '暂住客', defaultEnabled: true, files})));
  Object.assign(files, roleTemplate.files);
  setYaml(files, '世界书/设定/本局变量.yaml', data => {
    data.角色.临时同伴 = {引用: '角色组', 列表: true};
    data.角色.同行队伍 = {引用: '角色组', 列表: true};
  });
  const before = await compileNovelWorldbook(files);
  const protocol = createProtocol(before);
  const opening = protocol.seal({开局时间: '潮历071年04月01日'});
  const changed = applyCommands(protocol, opening, [
    {动态事件: {事件ID: '临时记事', 摘要: '旧记事。', 实际参与者: ['暂住客'], 变化: [{路径: '角色.秦守.关系.暂住客', 操作: '设定', 值: '相识'}]}},
    {动态伏笔: {操作: '新增', 伏笔ID: '新线索', 内容: '下一程的约定。', 相关角色: ['暂住客']}},
  ]);
  assert.deepEqual(changed.失败, []);
  changed.state.角色.秦守.临时同伴 = ['暂住客'];
  changed.state.角色.秦守.同行队伍 = ['秦守', '暂住客'];
  const edited = JSON.parse(await bridge.applyGrowthEdit(JSON.stringify({
    files, state: changed.state, item: {kind: 'event', entityId: '临时记事'},
    edits: {title: '显示标题', summary: '新记事。'},
  })));
  assert.equal(edited.ok, true, JSON.stringify(edited.errors));
  assert.equal(edited.state.事件.临时记事.摘要, '新记事。');
  assert.equal(Object.hasOwn(edited.state.事件.临时记事, '显示标题'), false);
  const invalid = JSON.parse(await bridge.applyGrowthEdit(JSON.stringify({
    files, state: changed.state, item: {kind: 'state_change', statePath: '世界.当前时间'}, edits: {value: '无效日期'},
  })));
  assert.equal(invalid.ok, false);
  const discarded = JSON.parse(await bridge.discardGrowthItem(JSON.stringify({
    files, state: edited.state, item: {kind: 'role', entityId: '暂住客', filePaths: Object.keys(roleTemplate.files)},
  })));
  assert.equal(discarded.ok, true, JSON.stringify(discarded.errors));
  assert.equal(Object.hasOwn(discarded.state.动态伏笔[0], '相关角色'), false);
  assert.equal(Object.hasOwn(discarded.state.角色.秦守.关系, '暂住客'), false);
  assert.equal(Object.hasOwn(discarded.state.角色.秦守, '临时同伴'), false);
  assert.deepEqual(discarded.state.角色.秦守.同行队伍, ['秦守']);
  assert.deepEqual(discarded.state.事件.临时记事.实际参与者, []);
  createProtocol(await compileNovelWorldbook(discarded.files)).createReadView(discarded.state);
});

test('100C 热生长轻改拒收保留事件 ID 和字段键', async () => {
  const bridge = await loadBridge();
  const files = await readNodeFiles(fixtureProject);
  const state = createProtocol(await compileNovelWorldbook(files)).seal({开局时间: '潮历071年04月01日'});
  const filePaths = ['世界书/势力/商会/白帆商会.txt'];
  assert.ok(files[filePaths[0]]);
  const originalPrototype = Object.getOwnPropertyDescriptors(Object.prototype);
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    const eventState = {...state, 事件: {...state.事件, [key]: {摘要: '原摘要'}}};
    const event = JSON.parse(await bridge.applyGrowthEdit(JSON.stringify({
      files, state: eventState, item: {kind: 'event', entityId: key}, edits: {summary: '示例摘要'},
    })));
    assert.equal(event.ok, false);
    assert.match(event.errors.join(' '), /保留字段/u);
    assert.deepEqual(Object.getOwnPropertyDescriptors(Object.prototype), originalPrototype);
    assert.equal(Object.hasOwn(Object.prototype, '摘要'), false);
    const faction = JSON.parse(await bridge.applyGrowthEdit(JSON.stringify({
      files, state, item: {kind: 'faction', entityId: '白帆商会', filePaths},
      edits: {fields: {[key]: '示例文本'}},
    })));
    assert.equal(faction.ok, false);
    assert.match(faction.errors.join(' '), /保留字段/u);
  }
  assert.deepEqual(Object.getOwnPropertyDescriptors(Object.prototype), originalPrototype);
});

test('100C 检查器沿嵌套映射检查事件引用和取值表', () => {
  const condition = {角色状态: {角色组ID: '守灯人', 字段: '记录.事件.拜师.阶段', 属于: ['完成']}};
  const context = {
    catalog: {groups: [{id: '守灯人'}], eventIds: ['拜师']},
    decl: {variables: {角色: {记录: {子字段: {事件: {映射: {
      键: {引用: '事件'}, 值: {子字段: {阶段: {取值: ['未开始', '完成']}}},
    }}}}}}},
  };
  assert.deepEqual(checkCondition(condition, context), []);
  assert.ok(checkCondition(condition, {...context, catalog: {...context.catalog, eventIds: []}})
    .some(item => item.规则 === '条件.引用'));
});

test('100C 世界书补丁写盘失败保留旧稿，空格包裹的父目录不是合法段', async t => {
  assert.throws(() => assertSafeSegment(' .. '), /非法/u);
  assert.throws(() => assertSafeSegment(' CON.txt '), /非法/u);
  const dir = await temp(t);
  const old = path.join(dir, '世界书/地点/旧稿.txt');
  await fs.mkdir(path.dirname(old), {recursive: true});
  await fs.writeFile(old, '旧稿');
  const failureFs = {...fs, writeFile: async () => { throw Object.assign(new Error('磁盘写满'), {code: 'ENOSPC'}); }};
  const patch = {deletedFiles: ['世界书/地点/旧稿.txt'], writtenFiles: {'世界书/地点/新稿.txt': '新稿'}};
  await assert.rejects(applyWorldbookPatch(failureFs, path, dir, patch), {code: 'ENOSPC'});
  assert.equal(await fs.readFile(old, 'utf8'), '旧稿');
  await applyWorldbookPatch(fs, path, dir, patch);
  assert.equal(await fs.readFile(path.join(dir, '世界书/地点/新稿.txt'), 'utf8'), '新稿');
  await assert.rejects(fs.access(old), {code: 'ENOENT'});
});

test('100C 通知转义、CSS 作用域与资源规则、卡名及凭据脱敏', () => {
  assert.equal(escapeHtml('<插图> & "题记"'), '&lt;插图&gt; &amp; &quot;题记&quot;');
  assert.equal(validateThemeCss('.ygg-floor { color: red; /* 注释 */ }').ok, true);
  assert.equal(validateThemeCss(String.raw`.ygg-fl\6f or { color: red; }`).ok, true);
  assert.equal(validateThemeCss('.unscoped { color: red; }').ok, false);
  assert.equal(validateThemeCss('.ygg-floor { background: url(cover.png); }').ok, false);
  assert.equal(validateThemeCss('.ygg-floor { background: url(data:image/png;base64,AA==); }').ok, true);
  assert.throws(() => validateThemeEntry({id: 'ocean', name: '海风', tokens: {'--ygg-accent': 'red;'}}), /分号/u);
  assert.equal(safeCardFileStem(' 雾港: 灯塔? '), '雾港- 灯塔-');
  assert.equal(safeCardFileStem(' CON '), '_CON');
  assert.equal(sanitizeText('token=fixture'), 'token=[已隐藏]');
  assert.deepEqual(JSON.parse(sanitizeText('{"api_key":"测试值","secret":"合成 值"}')),
    {api_key: '[已隐藏]', secret: '[已隐藏]'});
});

test('100C CSS 校验拒收异常换行、样式闭合标记与协议相对资源', () => {
  for (const newline of ['\n', '\r', '\r\n', '\f']) {
    const continuation = validateThemeCss('.ygg-floor { color: red\\' + newline + '; }');
    assert.equal(continuation.ok, false);
    assert.match(continuation.errors.join(' '), /结构分隔符/u);
    const splitComment = '/' + '\\' + newline + '* 注释文本 *' + '\\' + newline + '/';
    const split = validateThemeCss(`.ygg-floor { color: red; } ${splitComment}`);
    assert.equal(split.ok, false);
    assert.match(split.errors.join(' '), /结构分隔符/u);
    const badString = validateThemeCss('.ygg-floor { content: "上' + newline + '下"; }');
    assert.equal(badString.ok, false);
    assert.match(badString.errors.join(' '), /未转义换行/u);
  }
  assert.equal(validateThemeCss('.ygg-floor { content: "/* 说明 */"; }').ok, true);
  assert.equal(validateThemeCss('.ygg-floor { content: "上\\a 下"; }').ok, true);
  assert.equal(validateThemeCss('.ygg-floor { color: red; } /* </style> */').ok, false);
  assert.throws(() => validateThemeEntry({
    id: 'ocean', name: '海风', tokens: {'--ygg-accent': 'red\fblue'},
  }), /换行/u);

  const remote = '.ygg-floor { background: url(//example.invalid/cover.png); color: red; }';
  const remoteCheck = validateThemeCss(remote, {strict: true});
  assert.equal(remoteCheck.ok, false);
  assert.match(remoteCheck.errors.join(' '), /样式 URL/u);
  const clean = '.ygg-floor { background: none; color: red; }';
  assert.equal(sanitizeCustomCss(remote + '</STYLE></style>'), clean);
  assert.equal(sanitizeCustomCss(clean), clean);
});

test('100C 自定义 CSS 反复清除嵌套的样式闭合碎片', () => {
  const clean = '.ygg-floor { color: red; }';
  for (const fragment of ['</st' + '</style' + 'yle>', '</st' + '</STYLE>' + 'yle>']) {
    const result = sanitizeCustomCss(clean + fragment);
    assert.ok(result.startsWith(clean));
    assert.doesNotMatch(result, /<\/style/iu);
    assert.equal(sanitizeCustomCss(result), result);
  }
});

test('100C URL 参数内的注释标记、方括号和引号均按 URL 校验', () => {
  const theme = {id: 'ocean', name: '海风'};
  for (const url of ['url', String.raw`u\72l`]) {
    const open = `${url}(data:image/png,/*)`;
    const close = `${url}(data:image/png,*/)`;
    const css = `.ygg-floor { background: ${open}; } body { background: url(https://example.invalid/x); } .ygg-floor { background: ${close}; }`;
    const check = validateThemeCss(css, {strict: true});
    assert.equal(check.ok, false);
    const errors = check.errors.join(' ');
    assert.match(errors, /样式 URL/u);
    assert.match(errors, /外链 URL/u);
    assert.match(errors, /裸全局选择器/u);
    assert.throws(() => validateThemeEntry({...theme, css}), err => {
      assert.match(err.message, /样式 URL/u);
      assert.match(err.message, /外链 URL/u);
      assert.match(err.message, /裸全局选择器/u);
      return true;
    });
    assert.throws(
      () => validateThemeEntry({...theme, tokens: {'--ygg-accent': `${open} url(https://example.invalid/x) ${close}`}}),
      err => {
        assert.match(err.message, /样式 URL/u);
        assert.match(err.message, /外链 URL/u);
        return true;
      },
    );
    assert.equal(sanitizeCustomCss(css), '');
  }

  for (const sample of ['data:image/png,[', 'data:image/png,"', "data:image/png,'", 'data:image/png;base64,AA\\AA', 'data:image/png;base64,AA AA']) {
    const css = `.ygg-floor { background: url(${sample}); } body { color: red; }`;
    const check = validateThemeCss(css, {strict: true});
    assert.equal(check.ok, false);
    const errors = check.errors.join(' ');
    assert.match(errors, /样式 URL/u);
    assert.match(errors, /裸全局选择器/u);
  }
});

test('100C CDO、CDC 和非 ASCII 前缀后的 URL 仍拦截注释包裹与括号引号失同步', () => {
  const theme = {id: 'ocean', name: '海风'};
  for (const prefix of ['<!--', '-->', '\u00a0', '\u200b', '\u3000']) {
    for (const url of ['url', String.raw`u\72l`]) {
      const open = `${prefix}${url}(data:image/png,/*)`;
      const close = `${prefix}${url}(data:image/png,*/)`;
      const wrappedCss = `.ygg-floor { --a: ${open}; } body { background: url(https://example.invalid/x); } .ygg-floor { --b: ${close}; }`;
      const wrappedCheck = validateThemeCss(wrappedCss, {strict: true});
      assert.equal(wrappedCheck.ok, false);
      const wrappedErrors = wrappedCheck.errors.join(' ');
      assert.match(wrappedErrors, /样式 URL/u);
      assert.match(wrappedErrors, /外链 URL/u);
      assert.match(wrappedErrors, /裸全局选择器/u);
      assert.throws(() => validateThemeEntry({...theme, css: wrappedCss}), err => {
        assert.match(err.message, /样式 URL/u);
        assert.match(err.message, /外链 URL/u);
        assert.match(err.message, /裸全局选择器/u);
        return true;
      });
      assert.throws(
        () => validateThemeEntry({...theme, tokens: {'--ygg-accent': `${open} url(https://example.invalid/x) ${close}`}}),
        err => {
          assert.match(err.message, /样式 URL/u);
          assert.match(err.message, /外链 URL/u);
          return true;
        },
      );
      assert.equal(sanitizeCustomCss(wrappedCss), '');
      const imageSetCss = `.ygg-floor { --a: ${open}; } body { background: image-set("//example.invalid/x" 1x); } .ygg-floor { --b: ${close}; }`;
      assert.equal(sanitizeCustomCss(imageSetCss), '');

      const bracketValue = `${prefix}${url}(data:image/png,[)`;
      const bracketCss = `.ygg-floor { --a: ${bracketValue}; } body { color: red; }`;
      const bracketCheck = validateThemeCss(bracketCss, {strict: true});
      assert.equal(bracketCheck.ok, false);
      assert.match(bracketCheck.errors.join(' '), /样式 URL/u);
      assert.match(bracketCheck.errors.join(' '), /裸全局选择器/u);
      assert.throws(() => validateThemeEntry({...theme, css: bracketCss}), /样式 URL/u);
      assert.throws(() => validateThemeEntry({...theme, tokens: {'--ygg-accent': bracketValue}}), /样式 URL/u);
      assert.equal(sanitizeCustomCss(bracketCss), '');

      for (const quote of ['"', "'"]) {
        const quoteValue = `${prefix}${url}(data:image/png,${quote})`;
        const quoteCss = `.ygg-floor { --a: ${quoteValue}; } body { background: url(//example.invalid/x); } .ygg-floor { --b: ${quoteValue}; }`;
        const quoteCheck = validateThemeCss(quoteCss, {strict: true});
        assert.equal(quoteCheck.ok, false);
        assert.match(quoteCheck.errors.join(' '), /样式 URL/u);
        assert.match(quoteCheck.errors.join(' '), /裸全局选择器/u);
        assert.throws(() => validateThemeEntry({...theme, css: quoteCss}), /样式 URL/u);
        assert.throws(() => validateThemeEntry({...theme, tokens: {'--ygg-accent': `${quoteValue} ${quoteValue}`}}), /样式 URL/u);
        assert.equal(sanitizeCustomCss(quoteCss), '');
      }
    }
  }
});

test('100C 注释保留词素边界，CSS 资源函数按完整函数名拦截', () => {
  const css = '.ygg-floor { font-family: 思源宋体; content: "/* 示例 */"; --sample: im/**/age(none); }';
  assert.equal(validateThemeCss(css, {strict: true}).ok, true);
  assert.equal(sanitizeCustomCss(css), css);

  for (const name of ['<!--image-set', '-->image-set', '<!---webkit-image-set', '-webkit-image-set', '\u00a0image-set', 'src', 'image']) {
    const check = validateThemeCss(`.ygg-floor { --sample: ${name}(none); }`, {strict: true});
    assert.equal(check.ok, false);
    assert.match(check.errors.join(' '), /样式 URL/u);
  }
});

test('100C URL 白名单仅接受闭合的 base64 光栅图像', () => {
  for (const url of [
    'url(data:image/png;base64,AA==)', 'url("data:image/webp;base64,AA==")',
    String.raw`u\72l( 'data:image/avif;base64,AA==' )`,
  ]) {
    const css = `.ygg-floor { background: ${url}; }`;
    assert.equal(validateThemeCss(css, {strict: true}).ok, true);
    assert.equal(sanitizeCustomCss(css), css);
    const scoped = validateThemeCss(css + ' .unscoped { color: red; }', {strict: true});
    assert.equal(scoped.ok, false);
    assert.match(scoped.errors.join(' '), /裸全局选择器/u);
  }

  for (const value of [
    'data:image/png;base64,AA==', 'data:image/jpeg,fixture', 'data:image/svg+xml;base64,AA==)',
    'data:image/png;base64,)', 'data:image/png;base64,AAſ=)', '"data:image/png;base64,AA==\')',
  ]) {
    const check = validateThemeCss(`url(${value}`, {strict: false});
    assert.equal(check.ok, false);
    assert.match(check.errors.join(' '), /样式 URL/u);
  }
});

test('100C 拒收未闭合注释和末尾孤立反斜杠', () => {
  const theme = {id: 'ocean', name: '海风'};
  for (const {value, error} of [
    {value: 'red /*', error: /未闭合的注释/u},
    {value: 'red /*/', error: /未闭合的注释/u},
    {value: 'red' + '\\', error: /结构分隔符/u},
  ]) {
    const check = validateThemeCss(value, {strict: false});
    assert.equal(check.ok, false);
    assert.match(check.errors.join(' '), error);
    assert.throws(() => validateThemeEntry({...theme, tokens: {'--ygg-accent': value}}), error);
    assert.equal(sanitizeCustomCss(value), '');
  }
  assert.throws(() => validateThemeEntry({...theme, tokens: {'--ygg-accent': 'red\\ '}}), /结构分隔符/u);
  assert.throws(() => validateThemeEntry({...theme, css: '.ygg-floor { color: red; } /*/'}), /未闭合的注释/u);
  assert.equal(validateThemeCss('.ygg-floor { color: red; } /**/').ok, true);
});

test('100C 酒馆按钮的忙碌通知按文本传给 toastr', async t => {
  const handlers = new Map();
  const toasts = [];
  const host = {
    eventOn: (key, handler) => handlers.set(key, handler),
    tavern_events: new Proxy({}, {get: (_, key) => key}),
    getButtonEvent: key => key,
    toastr: {warning: (...args) => toasts.push(args)},
  };
  for (const [key, value] of Object.entries(host)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
    globalThis[key] = value;
  }
  registerAdapterEvents({
    session: {}, enqueue: task => task(), messages: () => [],
    isGeneratingOrEmptyTail: () => '请等待 <灯塔> & "雾港"',
    rekeepFloor: () => assert.fail('忙碌时不得记账'),
  });
  await handlers.get('重新记账')();
  assert.deepEqual(toasts, [['请等待 &lt;灯塔&gt; &amp; &quot;雾港&quot;', '世界树']]);
});

test('100C 旧世界书全段审计返回 C 级时，删楼处理保持只读', async t => {
  const handlers = new Map();
  const previous = Object.fromEntries(['eventOn', 'tavern_events', 'getButtonEvent'].map(key => [key, globalThis[key]]));
  t.after(() => Object.assign(globalThis, previous));
  globalThis.eventOn = (key, handler) => handlers.set(key, handler);
  globalThis.tavern_events = new Proxy({}, {get: (_, key) => key});
  globalThis.getButtonEvent = key => key;
  const root = {role: 'assistant', message_id: 0, record: {运行清单: {世界书哈希: 'current'}}};
  const original = {role: 'assistant', message_id: 1, record: {运行清单: {世界书哈希: 'historical'}}};
  const sequence = [root, original];
  let blocked, audited;
  registerAdapterEvents({
    manifest: {世界书哈希: 'current'}, session: {}, invalidateTasks() {},
    history: {
      clearCache() {}, checkRecords: () => ({ok: true}),
      audit: list => { audited = list; return {ok: false, 级别: 'C', code: 'fixture'}; },
    },
    enqueue: task => task(), messages: () => sequence, recordOf: item => item.record,
    status: {blocked: problem => { blocked = problem; }}, emptyTailAssistant: () => null,
    replayFrom: () => assert.fail('C 级返回后不得重放'),
  });
  await handlers.get('MESSAGE_DELETED')();
  assert.deepEqual(audited, sequence);
  assert.equal(blocked.级别, 'C');
  assert.equal(original.record.运行清单.世界书哈希, 'historical');
});

test('100C 标准与 URL 安全 Base64 PNG 路径解码同一张卡', () => {
  const onePixelPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/b1kAAAAASUVORK5CYII=', 'base64',
  );
  const card = {name: '海🐚', description: '雾港'};
  const png = Buffer.from(embedCardInPng(onePixelPng, card));
  const keywordAt = png.indexOf(Buffer.from('chara\0', 'latin1'));
  assert.ok(keywordAt > 0);
  const chunkSize = png.readUInt32BE(keywordAt - 8);
  const data = png.subarray(keywordAt + 6, keywordAt + chunkSize);
  const urlData = Buffer.from(data.toString('ascii').replace(/\+/gu, '-').replace(/\//gu, '_'));
  assert.notDeepEqual(urlData, data);
  urlData.copy(png, keywordAt + 6);
  png.writeUInt32BE(crc32(png.subarray(keywordAt - 4, keywordAt + chunkSize)), keywordAt + chunkSize);
  assert.deepEqual(parsePngCard(png).card, card);
  assert.deepEqual(parseStPng(png).raw, card);
});

test('100C 打包卡显式兼容 v0.8.1，历史逐楼重放通过，解包预检保留旧目录', async t => {
  const repo = await createTempPackRepo(t);
  const faceFile = path.join(repo, '卡面.yaml');
  const face = parseYaml(await fs.readFile(path.join(fixtureProject, '卡面.yaml'), 'utf8'));
  await fs.writeFile(faceFile, stringifyYaml({...face, 名称: '雾港: 灯塔?'}));
  const packed = await packCard({
    repo, adapterDir: path.join(repo, 'adapter'), projectDir: fixtureProject, faceFile,
    compatible: [legacyFingerprint], stdout: {write() {}},
  });
  assert.equal(path.relative(path.join(repo, 'adapter/dist'), packed.cardFile), '雾港- 灯塔-.json');
  const inspected = await inspectCard(packed.cardFile);
  assert.equal(inspected.manifest.程序文件.length, 66);
  const {version} = JSON.parse(await fs.readFile(path.join(repo, 'package.json'), 'utf8'));
  assert.equal(inspected.manifest.程序版本, version);
  assert.deepEqual(inspected.manifest.兼容程序, [legacyFingerprint]);
  const protocol = createProtocol(await compileNovelWorldbook(await readNodeFiles(fixtureProject)));
  const seed = protocol.seal(inspected.bundle.opening);
  const commandsByFloor = [inspected.bundle.openingCommands,
    [{写场景: {当前地点: {地标: '灯塔', 场景: '灯塔门口'}}}]];
  let state = seed;
  const messages = commandsByFloor.map((commands, floor) => {
    const result = applyCommands(protocol, state, commands);
    assert.deepEqual(result.失败, []);
    state = result.state;
    const message = {role: 'assistant', message_id: floor, message: `历史第 ${floor} 楼`};
    message.data = {[RECORD_KEY]: {
      记录格式: RECORD_FORMAT,
      运行清单: storedManifest({...inspected.manifest, 程序指纹: legacyFingerprint, 程序版本: '0.8.1', 兼容程序: []}),
      归属: ownershipOf(message), 本局: state, 命令: commands, 已写入: result.已写入, 失败: [],
      记账: bookkeepingMeta('旧格式', '提示词', '成功', 1),
    }};
    return message;
  });
  assert.deepEqual(createHistoryAudit({protocol, manifest: inspected.manifest}).audit(messages), {ok: true, state});
  const dir = await temp(t);
  const old = path.join(dir, '世界书/旧稿.txt');
  await fs.mkdir(path.dirname(old));
  await fs.writeFile(old, '旧世界书');
  await fs.mkdir(path.join(dir, '卡面.yaml'));
  await assert.rejects(unpackCard(packed.cardFile, dir, {force: true}), /不是普通文件/u);
  assert.equal(await fs.readFile(old, 'utf8'), '旧世界书');
});


for (const [versions, previous] of [
  [['1.0.0', '1.0.1'], '17af913a480d75ecccb7d0079c64878a8dcc770f51ba629ed4c525a3879a15a5'],
  [['1.0.2', '1.0.3'], '0d5e8b0141fccb1934a3d0e837038949a417ac96129775236efb40a2179e905b'],
]) test(`v${versions.join(' 与 v')} 自建存档通过兼容程序指纹逐楼重放`, async t => {
  const repo = await createTempPackRepo(t);
  const {compatible} = parsePackArgs(['--compatible', previous]);
  const packed = await packCard({
    repo, adapterDir: path.join(repo, 'adapter'), projectDir: fixtureProject,
    faceFile: path.join(fixtureProject, '卡面.yaml'), compatible, stdout: {write() {}},
  });
  const {manifest, bundle} = await inspectCard(packed.cardFile);
  assert.equal(manifest.程序文件.length, 66);
  assert.notEqual(manifest.程序指纹, previous);
  assert.deepEqual(manifest.兼容程序, [previous]);
  const protocol = createProtocol(await compileNovelWorldbook(await readNodeFiles(fixtureProject)));
  const opening = {...bundle.opening, 玩家: {模式: '自建', 档案: {姓名: '旅人'}}};
  const floors = [
    [],
    [{动态事件: {
      事件ID: '旧局听潮', 摘要: '旅人在灯塔听出潮声。', 实际参与者: ['玩家'],
      变化: [{路径: '角色.玩家.知识', 操作: '新增', 值: '潮声渐急'}],
    }}],
    [{写场景: {当前地点: {地标: '灯塔', 场景: '值守室'}}}],
  ];
  for (const version of versions) {
    let state = protocol.seal(opening);
    const oldManifest = storedManifest({
      ...manifest, 程序指纹: previous, 程序版本: version, 兼容程序: [],
    });
    const history = floors.map((commands, floor) => {
      const applied = applyCommands(protocol, state, commands);
      assert.deepEqual(applied.失败, []);
      state = applied.state;
      const message = {role: 'assistant', message_id: floor, message: `旧存档第 ${floor} 楼`};
      message.data = {[RECORD_KEY]: {
        记录格式: RECORD_FORMAT, 运行清单: oldManifest, 归属: ownershipOf(message),
        本局: state, 命令: commands, 已写入: applied.已写入, 失败: [],
        记账: bookkeepingMeta('历史模型', '提示词', '成功', 1),
      }};
      return message;
    });
    assert.deepEqual(state.角色.玩家.知识, ['潮声渐急']);
    assert.deepEqual(state.事件.旧局听潮.实际参与者, ['玩家']);
    assert.deepEqual(createHistoryAudit({protocol, manifest}).audit(history), {ok: true, state});
    t.diagnostic(`v${version}：兼容程序指纹已声明，${floors.length} 楼快照一致`);
  }
});
