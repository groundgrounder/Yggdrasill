import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {parse} from 'yaml';
import {checkWorldbookCore} from '../checker/core.mjs';
import {readWorldbookFiles} from '../cli/novel/fs.mjs';
import {runCli} from '../cli/ygg.mjs';
import {applyNovelSyncProposal, buildNovelPlaySeed, buildNovelSyncPrompt} from '../core/novel-sync.mjs';
import {parseNovelMarkdown, scanNovelTree, stringifyNovelMarkdown} from '../core/novel-format.mjs';
import {compilePlayFiles, mountFiles, WORLDBOOK_ROOT} from '../core/play/helpers.mjs';
import {writableFields} from '../core/text.mjs';

const project = fileURLToPath(new URL('../examples/three-kingdoms/', import.meta.url));
const {files} = await readWorldbookFiles(fs, path, project);
const chapterPath = '正文/001-桃园.md';
const time = '中平001年04月03日';
const chapterText = stringifyNovelMarkdown(
  {标题: '桃园结义', 时间: time, 地点: '桃园', 视角: '刘备', 出场: ['关羽'], 已记账: false},
  '刘备与张飞走进桃园，谈及结义。<!-- 木牛流马 -->',
);
const chapterOptions = {chapterText, chapterPath};

test('真实三国世界书：标题、章首及正文命中的各库 ID 全量优先，使用实际字段约束与预设分支', async () => {
  const {decl} = await compilePlayFiles(files);
  const prompt = await buildNovelSyncPrompt(files, chapterText);
  assert.ok(prompt.knownIds.libraries.地点.indexOf('桃园') >= 40);
  const matched = prompt.system.split('【本章命中的已有对象 ID】')[1].split('【其他已有对象 ID】')[0];
  for (const id of ['刘备', '关羽', '张飞', '桃园', '桃园结义']) assert.ok(matched.includes(id), id);
  assert.ok(!matched.includes('木牛流马'));
  assert.ok(prompt.system.includes(writableFields(decl)));
  assert.match(prompt.system, /变化必须输出空数组 \[\]/u);
  assert.match(prompt.system, /【本章候选预设事件与合法分支ID】[\s\S]*桃园结义：结义/u);
  assert.ok(prompt.schema.properties.dynamicEvents.items.properties.变化.items.properties.操作.enum.includes('提升'));

  const allIds = [...prompt.knownIds.roles, ...Object.values(prompt.knownIds.libraries).flat(), ...prompt.knownIds.events];
  const allPrompt = await buildNovelSyncPrompt(files, {body: allIds.join('、')});
  const lines = allPrompt.system.split('【本章命中的已有对象 ID】')[1].split('【其他已有对象 ID】')[0];
  for (const id of allIds) assert.ok(lines.split(/[：、\n]/u).includes(id), id);
});

test('真实三国世界书：跳过重复、清除杂项、保留有效变化及其角色，复检零错误', async () => {
  const proposal = {
    randomKey: true,
    newEntries: [
      {库名: '地点', id: '桃园', 名称: '其他名字'},
      {库名: '地点', id: '涿县酒肆', 上级: '涿县', 字段: {类型: '庄园', 概况: '街边供人歇脚的小店。', 杂项: true}},
      {库名: '地点', id: '涿县酒肆'},
    ],
    newRoles: [
      {id: '刘备'},
      {id: '玩家'},
      {id: '陈掌柜', 初始所在: '陌生地点', 出生年: '很久以前', 杂项: '略'},
      {id: '陈掌柜'},
    ],
    dynamicEvents: [
      {id: '桃园结义', 事件概要: '不应覆盖原文。'},
      {
        id: '酒肆相议',
        事件概要: '刘备在涿县酒肆与张飞商议结义。',
        触发时间: {最早: '中平001年04月04日', 最晚: time},
        地点: ['涿县酒肆', '不存在的地点'],
        核心参与者: ['玩家', '路人甲'],
        主类型: '未知类型',
        标签: ['未知标签'],
        事件结果: ['未知结果'],
        变化: [
          {路径: '角色.刘备.关系.张飞', 操作: '设定', 值: '知交'},
          {路径: '角色.刘备.关系.张飞', 操作: '设定', 值: '结义', 杂项: '略'},
          {路径: '角色.刘备.体貌变化', 操作: '移除', 值: '脸颊尘灰'},
          {路径: '角色.刘备.不存在字段', 操作: '设定', 值: '略'},
          null,
        ],
      },
      {id: '酒肆相议', 事件概要: '同一提案重复。'},
    ],
    confirmEvents: [
      {事件ID: '不存在的事件', 分支ID: '发生'},
      {事件ID: '桃园结义', 分支ID: '不存在的分支'},
      {事件ID: '桃园结义', 分支ID: '结义', 实际时间: '无效时间'},
    ],
  };
  const original = {...files};
  const fenced = '<think>{无关}</think>提案如下\n```json\n' + JSON.stringify(proposal) + '\n```\n供参考。';
  const result = await applyNovelSyncProposal(files, fenced, chapterOptions);
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(files, original);
  const warnings = result.warnings.join('\n');
  for (const item of ['randomKey', '桃园', '杂项', '陈掌柜', '初始所在', '出生年', '桃园结义', '酒肆相议',
    '角色.刘备.关系.张飞', '触发时间', '不存在的地点', '玩家', '路人甲', '未知类型', '未知标签',
    '未知结果', '不存在的事件', '不存在的分支', '实际时间']) assert.ok(warnings.includes(item), item);

  assert.equal(result.applied.newEntries.length, 1);
  assert.deepEqual(result.applied.newRoles, ['陈掌柜']);
  assert.deepEqual(result.applied.confirmEvents, [{事件ID: '桃园结义', 分支ID: '结义'}]);
  const merged = {...files, ...result.writtenFiles};
  for (const moved of result.movedFiles) delete merged[moved.from];
  for (const file of result.deletedFiles) delete merged[file];
  const peachFile = Object.keys(files).find(file => file.endsWith('/桃园.txt'));
  assert.equal(merged[peachFile], files[peachFile]);
  assert.ok(Object.keys(merged).some(file => file.endsWith('/涿县酒肆.txt')));
  const event = parse(merged['worldbook/history/events/酒肆相议/event.txt']);
  assert.deepEqual(event.核心参与者, ['刘备', '张飞']);
  assert.deepEqual(event.触发时间, {最早: time, 最晚: time});
  assert.deepEqual(event.地点, ['涿县酒肆']);
  assert.deepEqual(event.事件结果, ['关系变化']);
  assert.deepEqual(event.分支[0].变化, [
    {路径: '角色.刘备.关系.张飞', 操作: '设定', 值: '结义'},
    {路径: '角色.刘备.体貌变化', 操作: '移除', 值: '脸颊尘灰'},
  ]);
  const check = await checkWorldbookCore('/项目/worldbook', {...mountFiles(merged), sampling: false, checkBasemapFiles: false});
  assert.deepEqual(check.errors, []);
});

test('条目可回退库根并继续解析同轮父子，装备变化规范化后保留', async () => {
  const result = await applyNovelSyncProposal(files, {
    newEntries: [
      {库名: '地点', id: '渡口茶棚', 上级: '青石渡口', 类型: '庄园', 概况: '渡人暂歇的草棚。'},
      {库名: '地点', id: '青石渡口', 上级: '陌生郡县', 类型: '村落', 概况: '青石小径通往江边渡船。'},
    ],
    dynamicEvents: [{
      id: '收整兵器',
      事件概要: '吕布将手中兵器收置鞍侧。',
      变化: [
        {路径: '角色.吕布.装备.方天画戟', 操作: '设定', 值: '完好/鞍侧'},
        {路径: '角色.吕布.装备.方天画戟', 操作: '移除', 值: null},
      ],
    }],
  }, chapterOptions);
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.match(result.warnings.join('\n'), /已忽略不存在的上级「陌生郡县」/u);
  assert.ok(result.writtenFiles['worldbook/locations/青石渡口/青石渡口.txt']);
  assert.ok(result.writtenFiles['worldbook/locations/青石渡口/渡口茶棚.txt']);
  const event = parse(result.writtenFiles['worldbook/history/events/收整兵器/event.txt']);
  assert.deepEqual(event.核心参与者, ['吕布']);
  assert.deepEqual(event.分支[0].变化, [
    {路径: '角色.吕布.装备.方天画戟', 操作: '设定', 值: {状态: '完好', 位置: '鞍侧'}},
    {路径: '角色.吕布.装备.方天画戟', 操作: '移除'},
  ]);
});

test('所有重复项跳过也可标记章节，核心结构与红线失败一律无文件差异', async () => {
  const onlyDuplicates = await applyNovelSyncProposal(files, {newEntries: [{库名: '地点', id: '桃园'}]}, chapterOptions);
  assert.equal(onlyDuplicates.ok, true);
  assert.deepEqual(Object.values(onlyDuplicates.applied).flat(), []);
  assert.deepEqual(onlyDuplicates.writtenFiles, {});
  assert.equal(parseNovelMarkdown(onlyDuplicates.updatedChapterMarkdown).frontmatter.已记账, true);
  assert.match(onlyDuplicates.warnings.join(''), /桃园/u);

  const newEvent = {id: '新增事件', 事件概要: '刘备遇见同乡。'};
  for (const [input, stage] of [
    ['{"dynamicEvents":[{"id":"残缺"}', 'json'],
    ['[{"dynamicEvents":[]}]', 'json'],
    [{newRoles: null}, 'schema'],
    [{newRoles: [{id: '不/合法'}]}, 'proposal'],
    [{newEntries: [{库名: '虚构库', id: '地点'}]}, 'proposal'],
    [{newEntries: [{库名: '地点', id: '\0'}]}, 'proposal'],
    [{dynamicEvents: [{...newEvent, id: '.'}]}, 'proposal'],
    [{newEntries: [{库名: '地点', id: '桃园'}], dynamicEvents: [{id: '桃园结义'}]}, 'proposal'],
    [{dynamicEvents: [newEvent]}, 'proposal'],
    [{表外内容: 'stat_data', newEntries: [{库名: '地点', id: '桃园'}]}, 'redline'],
  ]) {
    const result = await applyNovelSyncProposal(files, input);
    assert.equal(result.ok, false);
    assert.equal(result.stage, stage, JSON.stringify(result));
    assert.ok(Array.isArray(result.warnings));
    assert.deepEqual(result.writtenFiles, {});
    assert.deepEqual(result.deletedFiles, []);
    assert.deepEqual(result.movedFiles, []);
    assert.equal(result.updatedChapterMarkdown, null);
  }
});

test('CLI 同时输出结构化与文本提示，纯跳过可以确认，扮演种子使用新术语', async t => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-sync-hardening-'));
  t.after(() => fs.rm(temp, {recursive: true, force: true}));
  await fs.cp(project, temp, {recursive: true});
  await fs.mkdir(path.join(temp, '小说/正文'), {recursive: true});
  const chapterFile = path.join(temp, '小说', chapterPath);
  await fs.writeFile(chapterFile, chapterText);
  const proposalFile = path.join(temp, 'proposal.json');
  await fs.writeFile(proposalFile, JSON.stringify({newEntries: [{库名: '地点', id: '桃园'}]}));

  const args = ['novel', 'sync-apply', temp, chapterPath, '--proposal', proposalFile];
  let stdout = '', stderr = '';
  const streams = {stdout: {write: value => { stdout += value; }}, stderr: {write: value => { stderr += value; }}};
  assert.equal(await runCli([...args, '--dry-run', '--json'], streams), 0, stderr);
  assert.match(JSON.parse(stdout).warnings.join(''), /桃园/u);
  stdout = '';
  assert.equal(await runCli(args, streams), 0, stderr);
  assert.match(stdout, /提示：.*桃园/u);
  assert.match(stdout, /设定同步完成：/u);
  assert.doesNotMatch(stdout, /已落档|楼层|第 \d+ 楼|游玩|试戏|热生长|章末记账/u);
  assert.equal(parseNovelMarkdown(await fs.readFile(chapterFile, 'utf8')).frontmatter.已记账, true);

  const tree = scanNovelTree({[`小说/${chapterPath}`]: chapterText});
  const seed = await buildNovelPlaySeed(files, tree, chapterPath);
  assert.equal(seed.ok, true, JSON.stringify(seed.errors));
  assert.match(seed.seed.openingSummary, /来源章节：/u);
  assert.doesNotMatch(seed.seed.openingSummary, /试戏|游玩/u);
});
