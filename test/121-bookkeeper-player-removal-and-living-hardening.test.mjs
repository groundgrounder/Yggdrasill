import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

import {createBookkeeper, validateSchema} from '../adapter/bookkeeper.mjs';
import {applyCommands} from '../core/commands.mjs';
import {previewContextCore, TEMPLATE_NAMES} from '../core/context-preview-core.mjs';
import {buildPlayBookkeeperPrompt, commitPlayTurn, initSandboxSession} from '../core/play.mjs';
import {compilePlayFiles} from '../core/play/helpers.mjs';
import {createProtocol} from '../core/protocol.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const place = {id: '雾港', 类型: '区域', 概况: '雾里商船往来。'};
const day = '纪元0001年01月01日';
const change = 路径 => ({路径, 操作: '新增', 值: '渔船夜归'});
const event = (实际参与者 = [], 变化 = []) => ({
  事件ID: '岸边立约', 摘要: '众人约好夜间接应回港的渔船。', 实际参与者, 结束事件串: '', 关键词: [], 变化,
});
const clue = 相关角色 => ({
  操作: '新增', 伏笔ID: '夜航守约', 内容: '众人还要接应渔船。', 相关角色, 相关地点: [], 预计时间: '', 结果: '',
});
const keep = (fields = {}) => ({
  时间: {方式: '不变', 日期: '', 事件ID: ''}, 地点: {地标: '', 场景: ''},
  在场: [], 发生的事件: [], 新情况: [], 动态伏笔: [], ...fields,
});
const extension = (fields = {}) => ({新增地点: [], 新增势力: [], 新增装备: [], 新增角色: [], ...fields});

async function opening(roleplay, {timeLoop = false} = {}) {
  const 玩家 = roleplay
    ? {模式: '扮演', 扮演角色组: '林砚'}
    : {模式: '自建', 档案: {姓名: '林墨'}};
  const result = await initSandboxSession({
    开局时间: day, 玩家, 初始地点: [place], 初始角色: [{id: '林砚', 显示名: '阿砚'}, {id: '老渔夫'}],
  }, timeLoop ? {defaults: {'设定/时间回溯.yaml': [
    '启用: true', '存档点策略: 自由锚定', '回溯主体: 林砚', '跨周目保留字段: [角色.<主体>.知识]',
  ].join('\n')}} : {});
  assert.equal(result.ok, true, JSON.stringify(result));
  return result;
}
const commit = (base, keepJson, options = {}) => commitPlayTurn({
  ...base, narration: '潮涨前，众人聚在雾港石阶边。', keepJson, ...options,
});

test('自建与扮演均只向记账层提供真实角色组，转换分别拒绝保留角色 ID', async () => {
  for (const roleplay of [false, true]) {
    const {files, state} = await opening(roleplay);
    const {catalog, decl} = await compilePlayFiles(files);
    const keeper = createBookkeeper({protocol: createProtocol({catalog, decl}), catalog, decl});
    const {prompts, schema} = keeper.request(state, {input: '到石阶边', narration: '渔船迟归。'});
    const facts = prompts[0].content.split('## 本局\n')[1].split('## 地点列表')[0];
    assert.doesNotMatch(facts, /玩家/u);
    if (roleplay) assert.match(facts, /扮演角色组: 林砚/u);
    else assert.doesNotMatch(facts, /扮演角色组/u);
    assert.match(prompts[0].content, /在场：[^\n]*切勿填写“玩家”/u);
    assert.match(prompts[1].content, /^## 本轮输入/u);
    assert.doesNotMatch(JSON.stringify(schema), /玩家/u);
    const output = keep({
      在场: ['玩家'], 新情况: [event(['玩家'])], 动态伏笔: [clue(['玩家'])],
    });
    assert.equal(validateSchema(output, schema.value).length, 3);
    const converted = keeper.toCommands(state, output);
    assert.equal(converted.commands.length, 0);
    assert.equal(converted.errors.length, 2);
    assert.match(converted.errors[0], /实际参与者不能填“玩家”/u);
    assert.match(converted.errors[1], /相关角色不能填“玩家”/u);

    const pathResult = keeper.toCommands(state, keep({新情况: [event(['老渔夫'], [
      change('角色.玩家.未声明字段'), change('角色.老渔夫.关系.玩家'), change('角色.老渔夫.知识'),
    ])]}));
    assert.equal(pathResult.errors.length, 2);
    assert.deepEqual(pathResult.commands.at(-1).动态事件.变化, [change('角色.老渔夫.知识')]);
  }
});

test('同轮规范化裁剪表外键、去重实体及角色引用', async () => {
  for (const roleplay of [false, true]) {
    const base = await opening(roleplay);
    const prompt = await buildPlayBookkeeperPrompt({...base, living: true, narration: '渔船迟归。'});
    assert.match(prompt.system, /中文作品一律使用简洁自然的中文短语/u);
    assert.match(prompt.system, /严禁添加额外备注或说明键/u);
    assert.match(prompt.system, /当前已登记角色组（严禁重复写入新增角色）：[^\n]*林砚/u);
    const protagonist = roleplay ? '阿砚' : '林墨';
    const result = await commit(base, keep({
      非声明根键: true,
      地点: {地标: '雾港码头', 场景: '石阶', 其他名称: '港口'},
      在场: [' 玩家 ', protagonist, ...(roleplay ? ['林砚'] : []), ' 老渔夫 ', '', '老渔夫'],
      新情况: [{...event([' 玩家 ', '老渔夫', '老渔夫'], [change('角色.老渔夫.知识')]), 附注: '冗余字段'}],
      动态伏笔: [clue(['玩家', '老渔夫', ' ', '玩家'])],
      世界扩展: extension({
        新增角色备注: '表外备注',
        新增角色: [
          {id: '玩家'}, {id: '新来客', 显示名: '玩家'}, {id: protagonist}, {id: '重复主角', 显示名: protagonist},
          {id: '老渔夫'}, {id: '林砚'}, {id: '船工'}, {id: '船工'},
        ],
        新增地点: [place, ...Array(2).fill({id: '雾港码头', 上级: '雾港', 类型: '场所', 概况: '渔船停泊处。'})],
      }),
    }));
    assert.equal(result.ok, true, JSON.stringify(result.errors));
    assert.deepEqual(result.warnings, []);
    assert.deepEqual(result.expansions.新增角色, ['船工']);
    assert.deepEqual(result.expansions.新增地点, ['雾港码头']);
    assert.deepEqual(result.floorRecord.keepJson.在场, ['老渔夫']);
    assert.ok(!Object.hasOwn(result.floorRecord.keepJson.世界扩展, '新增角色备注'));
    assert.ok(!Object.hasOwn(result.floorRecord.keepJson.新情况[0], '附注'));
    const roles = roleplay ? ['林砚', '老渔夫'] : ['老渔夫'];
    assert.deepEqual(result.state.事件.岸边立约.实际参与者, roles);
    assert.deepEqual(result.state.动态伏笔[0].相关角色, roles);
  }
});

test('保留四个阶段的真实错误并隔离非法变化', async () => {
  const base = await opening(true, {timeLoop: true});
  const loop = {操作: '无', 名称: '', 说明: '', 摘要: '', 主体: '', 保留变化: []};
  const payload = keep({时间回溯: loop});
  const cases = [
    ['extension-schema', {...payload, 世界扩展: extension({新增地点: [{id: '雾港'}]})}, /必填字段/u],
    ['extension-schema', {...payload, 世界扩展: extension({新增角色: [{id: '林砚', 显示名: 0}]})}, /须为文本/u],
    ['schema', {...payload, 在场: [false]}, /须为文本/u],
    ['schema', {...payload, 在场: ['陌生客']}, /不在允许值/u],
    ['schema', {...payload, 地点: {地标: '无此地标', 场景: ''}}, /不在允许值/u],
    ['schema', {...payload, 新情况: [{事件ID: '缺字段'}]}, /缺少必填字段/u],
    ['protocol', {...payload, 新情况: [event([], [change('世界.未声明字段')])]}, /已声明的二层世界字段/u],
    ['protocol', {...payload, 新情况: [event([], [change('角色.玩家.未声明字段')])]}, /记账变化不能使用/u],
    ['worldbook', {...payload, 世界扩展: extension({
      新增地点: [{id: '断桥', 类型: '场所', 上级: '没有上级', 概况: '木桥。'}],
    })}, /上级/u],
  ];
  for (const [stage, input, message] of cases) {
    const result = await commit(base, input);
    assert.equal(result.ok, false, JSON.stringify(result));
    assert.equal(result.stage, stage, JSON.stringify(result.errors));
    assert.match(JSON.stringify(result.errors), message);
  }

  const {catalog, decl} = await compilePlayFiles(base.files);
  const protocol = createProtocol({catalog, decl});
  const keeper = createBookkeeper({protocol, catalog, decl});
  const converted = keeper.toCommands(base.state, {...payload, 时间回溯: {
    ...loop, 操作: '触发回溯', 摘要: '渔船失踪。', 主体: '林砚',
    保留变化: [change('角色.玩家.知识'), change('角色.林砚.知识')],
  }});
  const badSubject = keeper.toCommands(base.state, {...payload, 时间回溯: {
    ...loop, 操作: '触发回溯', 摘要: '渔船失踪。', 主体: '玩家',
  }});
  assert.deepEqual(badSubject.commands, []);
  assert.match(badSubject.errors[0], /主体不能填“玩家”/u);
  assert.match(converted.errors[0], /角色\.玩家\.知识/u);
  assert.deepEqual(converted.commands, [{触发回溯: {
    摘要: '渔船失踪。', 主体: '林砚', 保留变化: [change('角色.林砚.知识')],
  }}]);
});

test('历史自建存档的保留 ID 仍可通过底层协议逐楼重放', async () => {
  const base = await opening(false);
  const {catalog, decl} = await compilePlayFiles(base.files);
  const protocol = createProtocol({catalog, decl});
  const floors = [
    [{动态事件: {
      事件ID: '岸边立约', 摘要: '众人约好接应渔船。', 实际参与者: ['玩家', '老渔夫'],
      变化: [change('角色.玩家.知识')],
    }}],
    [{动态伏笔: {操作: '新增', 伏笔ID: '潮声', 内容: '海上钟声依旧。', 相关角色: ['玩家']}}],
  ];
  const replay = () => floors.reduce((state, commands) => {
    const result = applyCommands(protocol, state, commands);
    assert.deepEqual(result.失败, []);
    return result.state;
  }, base.state);
  const state = replay();
  assert.deepEqual(replay(), state);
  assert.deepEqual(state.角色.玩家.知识, ['渔船夜归']);
  assert.deepEqual(state.事件.岸边立约.实际参与者, ['玩家', '老渔夫']);
  assert.deepEqual(state.动态伏笔[0].相关角色, ['玩家']);
});

test('三国演义的榜前长叹预览命中涿县、刘备与张飞', async t => {
  const templates = Object.fromEntries(await Promise.all(TEMPLATE_NAMES.map(async name =>
    [name, await fs.readFile(path.join(repo, 'templates', name + '.txt'), 'utf8')])));
  const result = await previewContextCore(path.join(repo, 'examples/三国演义/世界书'), {
    fs, path, templates, 方案: '榜前长叹', 地点: '涿县', 在场: ['刘备', '张飞'], raw: true,
  });
  assert.equal(result.输入.方案, '榜前长叹');
  assert.ok(result.审计.条目.地点.选入.some(item => item.条目ID === '涿县'));
  for (const id of ['刘备', '张飞']) {
    assert.ok(result.审计.在场角色.选入.some(role => role.角色组ID === id && role.形式 === '完整'));
  }
  assert.equal(result.汇总.总字符, 9344);
  t.diagnostic('榜前长叹 / 涿县 / 刘备、张飞：9,344 字符');
});
