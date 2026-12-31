import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import zlib from 'node:zlib';
import {collectProgram, collectWorldbook, digestEntries} from '../adapter/manifest.mjs';
import {packCard} from '../adapter/pack.mjs';
import {runCli} from '../cli/ygg.mjs';
import * as coreIndex from '../core/index.mjs';
import * as corePure from '../core/pure.mjs';
import {createTempPackRepo} from './helpers.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const fogProject = path.join(repo, 'test/fixtures/雾港');
const sanguoProject = path.join(repo, 'examples/three-kingdoms');
const EXPECTED_PROGRAM_FINGERPRINT = 'a5403015ca338e1a83299a13561a9fc660cc5167ff4087685a23038b951b3960';

async function makeTempDir(t, prefix = 'ygg-novel-test-') {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), prefix)));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  return dir;
}

async function copyProject(t, sourceDir) {
  const tmp = await makeTempDir(t);
  const target = path.join(tmp, path.basename(sourceDir));
  await fs.cp(sourceDir, target, {recursive: true});
  return target;
}

async function cli(args, options = {}) {
  let stdout = '';
  let stderr = '';
  const code = await runCli(args, {
    ...options,
    stdout: {write: s => { stdout += String(s); }},
    stderr: {write: s => { stderr += String(s); }},
  });
  return {code, stdout, stderr};
}

async function readWorldFilesMap(projectDir) {
  const files = {};
  async function walk(dir, prefix) {
    for (const entry of await fs.readdir(dir, {withFileTypes: true})) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      const key = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) await walk(full, key);
      else if (entry.isFile()) files[key] = await fs.readFile(full, 'utf8');
    }
  }
  await walk(path.join(projectDir, '世界书'), '世界书');
  for (const name of ['卡面.yaml', 'yggdrasill.yaml']) {
    try { files[name] = await fs.readFile(path.join(projectDir, name), 'utf8'); }
    catch (err) { if (err.code !== 'ENOENT') throw err; }
  }
  return files;
}

function parseZipEntries(buf) {
  const entries = [];
  let offset = 0;
  while (offset + 30 <= buf.length && buf.readUInt32LE(offset) === 0x04034b50) {
    const flags = buf.readUInt16LE(offset + 6);
    const method = buf.readUInt16LE(offset + 8);
    const compSize = buf.readUInt32LE(offset + 18);
    const uncompSize = buf.readUInt32LE(offset + 22);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = buf.subarray(nameStart, nameStart + nameLen).toString('utf8');
    const rawData = buf.subarray(dataStart, dataStart + compSize);
    const data = method === 0 ? rawData : zlib.inflateRawSync(rawData);
    entries.push({name, flags, method, compSize, uncompSize, extraLen, data, text: data.toString('utf8')});
    offset = dataStart + compSize;
  }
  return entries;
}

test('NOVEL-1：pure/index 导出齐全，Frontmatter 无损往返、自然排序、书目覆写、多场景与笔记隔离', () => {
  const requiredExports = [
    'parseNovelMarkdown',
    'stringifyNovelMarkdown',
    'stripAuthorComments',
    'countNovelWords',
    'compareNaturalPath',
    'scanNovelTree',
    'buildNovelContext',
    'checkNovelConsistency',
    'buildNovelReviewPrompt',
    'buildNovelSyncPrompt',
    'applyNovelSyncProposal',
    'buildNovelPlaySeed',
    'buildPlayToNovelDraft',
    'buildNovelExportModel',
    'renderNovelMarkdown',
    'renderNovelText',
  ];
  for (const name of requiredExports) {
    assert.equal(typeof corePure[name], 'function', `core/pure.mjs 缺少 ${name}`);
    assert.equal(typeof coreIndex[name], 'function', `core/index.mjs 缺少 ${name}`);
  }

  // Frontmatter 无损解析与序列化（兼容 CRLF、自定义键与无 frontmatter 纯 .md）
  const rawMd = '---\r\n已记账: false\r\n标题: 榜前长叹\r\n状态: 草稿\r\n出场:\r\n  - 刘备\r\n  - 张飞\r\n自定义注: 保留\r\n---\r\n\r\n<!-- 节拍：相遇 -->\r\n刘备立于榜前。\r\n';
  const parsed = corePure.parseNovelMarkdown(rawMd);
  assert.equal(parsed.hasFrontmatter, true);
  assert.equal(parsed.frontmatter.标题, '榜前长叹');
  assert.deepEqual(parsed.frontmatter.出场, ['刘备', '张飞']);
  assert.equal(parsed.frontmatter.自定义注, '保留');
  assert.deepEqual(parsed.comments, ['节拍：相遇']);
  assert.equal(corePure.stripAuthorComments(parsed.body), '刘备立于榜前。');
  assert.equal(corePure.countNovelWords(parsed.body), 6);

  const serialized = corePure.stringifyNovelMarkdown(parsed.frontmatter, parsed.body);
  assert.ok(serialized.indexOf('标题:') < serialized.indexOf('已记账:'), '规范键序应将 标题 排在 已记账 之前');
  const reparsed = corePure.parseNovelMarkdown(serialized);
  assert.deepEqual(reparsed.frontmatter, parsed.frontmatter);
  assert.equal(corePure.stripAuthorComments(reparsed.body), '刘备立于榜前。');

  const plainParsed = corePure.parseNovelMarkdown('纯正文，没有 Frontmatter。');
  assert.equal(plainParsed.hasFrontmatter, false);
  assert.deepEqual(plainParsed.frontmatter, {});
  assert.equal(plainParsed.body, '纯正文，没有 Frontmatter。');

  // 自然数字排序
  const unsorted = ['正文/第10卷-终章/010-尾声.md', '正文/第02卷-起势/002-次章.md', '正文/第01卷-序/010-十.md', '正文/第01卷-序/002-二.md', '正文/第01卷-序/001-一.md'];
  const sorted = [...unsorted].sort(corePure.compareNaturalPath);
  assert.deepEqual(sorted, [
    '正文/第01卷-序/001-一.md',
    '正文/第01卷-序/002-二.md',
    '正文/第01卷-序/010-十.md',
    '正文/第02卷-起势/002-次章.md',
    '正文/第10卷-终章/010-尾声.md',
  ]);

  // 扫描卷、单文件章、大章多场景、无 frontmatter 容错、书目排序覆写、番外与笔记隔离
  const tree = corePure.scanNovelTree({
    '世界书/设定/纪年.yaml': '前缀: 潮历\n',
    '小说/书目.yaml': '书名: 雾港长夜\n作者: 执笔人\n排序:\n  - 正文/第02卷-雾起\n',
    '小说/正文/第01卷-灯塔/001-潮声.md': '---\n标题: 潮声\n状态: 定稿\n---\n\n潮声拍岸。',
    '小说/正文/第01卷-灯塔/002-夜航/章节.yaml': '标题: 夜航记\n状态: 润色\n时间: 潮历071年02月05日\n',
    '小说/正文/第01卷-灯塔/002-夜航/02-入雾.md': '浓雾吞没船舷。',
    '小说/正文/第01卷-灯塔/002-夜航/01-解缆.md': '<!-- 场景一 -->\n船只缓缓离开码头。',
    '小说/正文/第02卷-雾起/001-归港.md': '没有frontmatter也能读。',
    '小说/番外/whatif-no-apprentice/支线.yaml': '标题: 未曾拜师线\n基准时间: 潮历071年03月01日\n历史选择:\n  拜师: 未发生\n',
    '小说/番外/whatif-no-apprentice/001-独行.md': '---\n标题: 独行灯塔\n---\n\n学徒独自登塔。',
    '小说/笔记/大纲备忘.md': '这是作者私人大纲，不能出现在正文和导出里。',
  });

  assert.equal(tree.book.书名, '雾港长夜');
  // 书目.yaml 排序覆写使第02卷排在第01卷之前，未列项自然追加
  assert.equal(tree.volumes[0].name, '第02卷-雾起');
  assert.equal(tree.volumes[1].name, '第01卷-灯塔');
  assert.equal(tree.mainChapters.length, 3);
  assert.equal(tree.mainChapters[0].title, '归港');
  assert.equal(tree.mainChapters[2].title, '夜航记');
  assert.equal(tree.mainChapters[2].isMultiScene, true);
  assert.deepEqual(tree.mainChapters[2].scenes.map(s => s.title), ['解缆', '入雾']);
  assert.equal(tree.branches.length, 1);
  assert.equal(tree.branches[0].id, 'whatif-no-apprentice');
  assert.equal(tree.notes.length, 1);
  assert.equal(tree.stats.mainChapters, 3);
  assert.equal(tree.stats.branchChapters, 1);
  assert.equal(tree.stats.notes, 1);
});

test('NOVEL-2：向项目副本写入 小说/ 后，世界书哈希、ygg check 与 ygg pack 零污染', async t => {
  const beforeFogHash = digestEntries(await collectWorldbook(fogProject));
  const beforeSanguoHash = digestEntries(await collectWorldbook(sanguoProject));
  const program = await collectProgram(repo);
  assert.equal(program.length, 67);
  assert.equal(digestEntries(program), EXPECTED_PROGRAM_FINGERPRINT);

  const fogCopy = await copyProject(t, fogProject);
  const initRes = await cli(['novel', 'init', fogCopy, '--title', '雾港手记', '--json']);
  assert.equal(initRes.code, 0, initRes.stderr);
  const newRes = await cli(['novel', 'new', fogCopy, '--title', '初到码头', '--time', '潮历071年02月01日', '--location', '码头区', '--json']);
  assert.equal(newRes.code, 0, newRes.stderr);

  const afterFogHash = digestEntries(await collectWorldbook(fogCopy));
  assert.equal(afterFogHash, beforeFogHash, '写入 小说/ 不得改变世界书哈希');

  const checkRes = await cli(['check', path.join(fogCopy, '世界书'), '--json']);
  assert.equal(checkRes.code, 0, checkRes.stderr);
  assert.equal(JSON.parse(checkRes.stdout).errors.length, 0);

  const tmpRepo = await createTempPackRepo(t);
  const outDir = await makeTempDir(t, 'ygg-pack-novel-');
  const quiet = {write() {}};
  const packed = await packCard({
    projectDir: fogCopy,
    faceFile: path.join(fogCopy, '卡面.yaml'),
    repo: tmpRepo,
    adapterDir: path.join(tmpRepo, 'adapter'),
    outputDir: outDir,
    stdout: quiet,
    stderr: quiet,
  });
  assert.equal(packed.manifest.程序指纹, EXPECTED_PROGRAM_FINGERPRINT);
  assert.equal(packed.manifest.世界书哈希, beforeFogHash);
  assert.ok(!packed.manifest.世界书文件.some(f => f.路径.includes('小说/')));

  const sanguoCopy = await copyProject(t, sanguoProject);
  assert.equal((await cli(['novel', 'init', sanguoCopy, '--title', '演义新编', '--json'])).code, 0);
  assert.equal(digestEntries(await collectWorldbook(sanguoCopy)), beforeSanguoHash);
});

test('NOVEL-3：《三国演义》与《雾港》POV 零剧透上下文路由与私密信息过滤', async t => {
  // 1. 三国演义：锚定 中平001年04月02日，验证排除未来事件数 > 0 且 POV 过滤非 POV 私密字段
  const sanguoCopy = await copyProject(t, sanguoProject);
  await cli(['novel', 'init', sanguoCopy, '--title', '三国新传', '--style', '简练白话']);
  await fs.writeFile(
    path.join(sanguoCopy, 'novel/chapters/001-榜前长叹.md'),
    corePure.stringifyNovelMarkdown(
      {
        标题: '榜前长叹',
        状态: '草稿',
        梗概: '刘备在涿县招军榜文前慨然长叹，与张飞初遇。',
        时间: '中平001年04月02日',
        地点: '涿县',
        场景: '招军榜文之前',
        视角: '刘备',
        出场: ['刘备', '张飞'],
        已记账: false,
      },
      '<!-- 节拍：张飞背后喝问，二人入店共饮 -->\n招军榜文贴在墙上，刘备看了半晌，长叹一声。\n',
    ),
    'utf8',
  );

  const ctxRes = await cli(['novel', 'context', sanguoCopy, 'chapters/001-榜前长叹.md', '--json']);
  assert.equal(ctxRes.code, 0, ctxRes.stderr);
  const ctx = JSON.parse(ctxRes.stdout);
  assert.equal(ctx.ok, true);
  assert.ok(ctx.excludedFutureEventCount > 50, `三国早期锚点应排除大量未来事件，实际 ${ctx.excludedFutureEventCount}`);
  assert.equal(ctx.anchor.pov, '刘备');
  assert.equal(ctx.visibleFacts.povMode, 'pov');
  assert.ok(ctx.audit.povFilteredRoles.includes('张飞'), '应对非 POV 在场角色张飞执行隐私过滤');

  const sysMsg = ctx.messages[0].content;
  const userMsg = ctx.messages[1].content;
  assert.ok(userMsg.includes('节拍：张飞背后喝问'), '写作上下文应保留作者节拍注释');
  assert.ok(!sysMsg.includes('何进议诛宦官'), '上下文不得泄露中平元年之后未发生的未来事件');

  // 检查非 POV 角色卡不含表现禁区/内外差等私密字段，POV 本人保留完整信息
  const zhangfeiCard = ctx.visibleFacts.characters.find(c => c.id === '张飞');
  const liubeiCard = ctx.visibleFacts.characters.find(c => c.id === '刘备');
  assert.ok(zhangfeiCard && liubeiCard);
  assert.equal(zhangfeiCard.impression.表现禁区, undefined, '非 POV 角色不得暴露表现禁区');
  assert.equal(zhangfeiCard.impression.内外差, undefined, '非 POV 角色不得暴露内外差');
  assert.ok(Array.isArray(liubeiCard.impression.表现禁区) && liubeiCard.impression.表现禁区.length > 0, 'POV 角色保留完整档案');

  // 2. 雾港：验证未来事件排除与 What-If 支线历史选择生效
  const fogCopy = await copyProject(t, fogProject);
  await cli(['novel', 'init', fogCopy, '--title', '雾港别传']);
  const brRes = await cli([
    'novel', 'branch', fogCopy, 'no-master',
    '--title', '不拜师线',
    '--time', '潮历071年02月15日',
    '--premise', '学徒决定独自守塔而不拜师',
    '--choice', '拜师:未发生',
    '--json',
  ]);
  assert.equal(brRes.code, 0, brRes.stderr);
  await fs.writeFile(
    path.join(fogCopy, '小说/番外/no-master/001-独自守塔.md'),
    corePure.stringifyNovelMarkdown(
      {标题: '独自守塔', 时间: '潮历071年02月15日', 地点: '灯塔', 视角: '秦守', 出场: ['秦守']},
      '灯塔上只剩秦守一人。\n',
    ),
    'utf8',
  );
  const fogCtxRes = await cli(['novel', 'context', fogCopy, '番外/no-master/001-独自守塔.md', '--json']);
  assert.equal(fogCtxRes.code, 0, fogCtxRes.stderr);
  const fogCtx = JSON.parse(fogCtxRes.stdout);
  assert.ok(fogCtx.excludedFutureEventCount > 0);
  assert.ok(fogCtx.excludedBranchEventIds.includes('拜师'), '被支线历史选择设为未发生的事件应进入排除集');
  assert.ok(fogCtx.messages[0].content.includes('不拜师') || fogCtx.messages[0].content.includes('独自守塔'));
});

test('NOVEL-4：全 5 类确定性防吃书检查（正反例与倒叙豁免）与无剧透 --deep-prompt', async t => {
  const fogCopy = await copyProject(t, fogProject);
  await cli(['novel', 'init', fogCopy, '--title', '防吃书测试集']);

  // 1. 干净基线章 + 合法倒叙章（倒叙豁免时间倒流）
  await fs.writeFile(
    path.join(fogCopy, '小说/正文/001-正序首章.md'),
    corePure.stringifyNovelMarkdown(
      {标题: '正序首章', 时间: '潮历071年02月10日', 地点: '码头区', 视角: '秦守', 出场: ['秦守']},
      '潮历071年02月10日，雾色未散，码头静谧。\n',
    ),
    'utf8',
  );
  await fs.writeFile(
    path.join(fogCopy, '小说/正文/002-倒叙回溯.md'),
    corePure.stringifyNovelMarkdown(
      {标题: '倒叙回溯', 时间: '潮历071年01月05日', 地点: '码头区', 叙事顺序: '倒叙', 出场: ['秦守']},
      '回想一个月前的海风，港口尚在修堤。\n',
    ),
    'utf8',
  );
  await fs.writeFile(
    path.join(fogCopy, '小说/正文/003-插叙补白.md'),
    corePure.stringifyNovelMarkdown(
      {标题: '插叙补白', 时间: '潮历071年01月20日', 地点: '灯塔', 叙事顺序: '插叙', 出场: ['秦守']},
      '插入一段灯塔守夜旧事。\n',
    ),
    'utf8',
  );

  const cleanCheck = await cli(['novel', 'check', fogCopy, '--deep-prompt', '--json']);
  assert.equal(cleanCheck.code, 0, cleanCheck.stdout + cleanCheck.stderr);
  const cleanJson = JSON.parse(cleanCheck.stdout);
  assert.equal(cleanJson.ok, true);
  assert.equal(cleanJson.stats.errorCount, 0);
  assert.equal(cleanJson.deepPrompts.length, 3);
  assert.ok(cleanJson.deepPrompts[0].schema.properties.issues);
  assert.ok(!cleanJson.deepPrompts[0].messages[0].content.includes('锚点之后尚未发生事件'), '第 2 层深校提示词须无剧透');

  // 2. 注入 5 类违规测试正反例
  // (a) 顺叙时间倒流 + 非法引用 + 非法日期 + 未来日期 + 未来事件剧透
  await fs.writeFile(
    path.join(fogCopy, '小说/正文/004-多错章.md'),
    corePure.stringifyNovelMarkdown(
      {
        标题: '多错章',
        时间: '潮历071年02月01日', // 早于 001 的 02月10日，且为顺叙 -> 时间倒流
        世界线: '不存在世界线',
        地点: '不存在地点',
        视角: '不存在视角',
        出场: ['不存在角色'],
        锚点事件: '不存在事件',
        目标事件: '不存在目标事件',
        叙事顺序: '顺叙',
      },
      '正文中竟写了晚于锚点的潮历074年01月01日，还提前剧透了尚未发生的未来事件出师考核与潮历071年99月99日。\n',
    ),
    'utf8',
  );

  // (b) 角色生命周期冲突：未出生角色（时间设在秦守出生前）+ 已故角色（三国演义张角病逝后）+ 支线历史选择非法
  await fs.writeFile(
    path.join(fogCopy, '小说/正文/005-生命周期冲突.md'),
    corePure.stringifyNovelMarkdown(
      {标题: '生命周期冲突', 时间: '潮历001年01月01日', 叙事顺序: '倒叙', 出场: ['灯塔学徒']},
      '此时灯塔学徒尚未出生，却已出场。\n',
    ),
    'utf8',
  );
  // 另测已故角色冲突（在临时副本中新增使白棠退场的事件，验证后续锚点检出 deceased）
  const deceasedWorld = await readWorldFilesMap(fogProject);
  deceasedWorld['世界书/历史/事件/白棠远海遇难/事件.txt'] = [
    '事件ID: 白棠远海遇难',
    '事件标题: 白棠远海遇难',
    '事件概要: 白棠随商船出海遭遇风暴离世。',
    '主类型: 个人',
    '标签: [航海]',
    '事件结果: [身份变化]',
    '触发时间: {最早: 潮历071年02月01日, 最晚: 潮历071年02月01日}',
    '确认策略: 自动确认',
    '核心参与者: [白棠]',
    '默认分支: 遇难',
    '分支:',
    '  - 分支ID: 遇难',
    '    分支条件: 风暴掀翻商船。',
    '    分支结果: 白棠在风暴中离世。',
    '    变化:',
    '      - 路径: 角色.白棠.存亡',
    '        操作: 设定',
    '        值: 已故',
    '',
  ].join('\n');
  const deceasedTree = corePure.scanNovelTree({
    '小说/正文/001-已故冲突.md': corePure.stringifyNovelMarkdown(
      {标题: '已故冲突', 时间: '潮历071年02月20日', 地点: '码头区', 出场: ['白棠']},
      '白棠竟再次现身码头区。\n',
    ),
  });
  const deceasedCheck = await corePure.checkNovelConsistency(deceasedWorld, deceasedTree);
  assert.ok(
    deceasedCheck.issues.some(i => i.rule === 'character_lifecycle.deceased' && i.entityId === '白棠'),
    '应检出已故角色白棠生命周期冲突',
  );
  await fs.mkdir(path.join(fogCopy, '小说/番外/bad-branch'), {recursive: true});
  await fs.writeFile(
    path.join(fogCopy, '小说/番外/bad-branch/支线.yaml'),
    '标题: 非法选择线\n基准时间: 潮历072年01月01日\n历史选择:\n  不存在事件: 完成\n  拜师: 非法分支名\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(fogCopy, '小说/番外/bad-branch/001-坏分支.md'),
    corePure.stringifyNovelMarkdown({标题: '坏分支', 时间: '潮历坏格式'}, '普通正文。\n'),
    'utf8',
  );

  // (c) What-If 排除互斥剧透
  await fs.mkdir(path.join(fogCopy, '小说/番外/excluded-check'), {recursive: true});
  await fs.writeFile(
    path.join(fogCopy, '小说/番外/excluded-check/支线.yaml'),
    '标题: 排除测试\n基准时间: 潮历072年01月01日\n历史选择:\n  拜师: 未发生\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(fogCopy, '小说/番外/excluded-check/001-冲突剧透.md'),
    corePure.stringifyNovelMarkdown({标题: '冲突剧透', 时间: '潮历072年01月01日'}, '他提起拜师那日的誓言。\n'),
    'utf8',
  );

  const dirtyCheck = await cli(['novel', 'check', fogCopy, '--json']);
  assert.equal(dirtyCheck.code, 1);
  const dirtyJson = JSON.parse(dirtyCheck.stdout);
  const rules = new Set(dirtyJson.issues.map(i => i.rule));
  assert.ok(rules.has('reference.worldline'));
  assert.ok(rules.has('reference.location'));
  assert.ok(rules.has('reference.pov'));
  assert.ok(rules.has('reference.present'));
  assert.ok(rules.has('reference.anchor_event'));
  assert.ok(rules.has('reference.target_event'));
  assert.ok(rules.has('timeline.regression'));
  assert.ok(rules.has('timeline.calendar_format'));
  assert.ok(rules.has('timeline.calendar_range'));
  assert.ok(rules.has('timeline.future_date'));
  assert.ok(rules.has('character_lifecycle.unborn'), '应检出未出生角色冲突');
  // 另测未启用角色冲突（周岚默认不启用，将其放入正文/出场验证 character_lifecycle.disabled）
  const disabledWorld = await readWorldFilesMap(fogProject);
  const disabledTree = corePure.scanNovelTree({
    '小说/正文/001-未启用冲突.md': corePure.stringifyNovelMarkdown(
      {标题: '未启用冲突', 时间: '潮历071年02月20日', 地点: '码头区', 出场: ['周岚']},
      '周岚在码头区巡视。\n',
    ),
  });
  const disabledCheck = await corePure.checkNovelConsistency(disabledWorld, disabledTree);
  assert.ok(
    disabledCheck.issues.some(i => i.rule === 'character_lifecycle.disabled' && i.entityId === '周岚'),
    '应检出未启用角色周岚生命周期冲突',
  );
  assert.ok(rules.has('spoiler.future_event'));
  assert.ok(rules.has('spoiler.excluded_branch_event'));
  assert.ok(rules.has('branch_choices.invalid_event'));
  assert.ok(rules.has('branch_choices.invalid_branch'));
  // 确保全部 5 大类别均命中
  for (const cat of ['reference', 'timeline', 'character_lifecycle', 'spoiler', 'branch_choices']) {
    assert.ok(dirtyJson.stats.byCategory[cat] > 0, `应命中类别 ${cat}`);
  }
});

test('NOVEL-5：章末记账 sync-prompt / sync-apply（dry-run、真实回写+0错误+已记账标记、非法提案拒写）', async t => {
  const fogCopy = await copyProject(t, fogProject);
  const tmpDir = await makeTempDir(t, 'ygg-sync-');
  await cli(['novel', 'init', fogCopy, '--title', '雾港同步测试']);
  const chRel = '正文/001-新遇修船匠.md';
  await fs.writeFile(
    path.join(fogCopy, '小说', chRel),
    corePure.stringifyNovelMarkdown(
      {标题: '新遇修船匠', 时间: '潮历071年02月02日', 地点: '码头区', 出场: ['秦守'], 已记账: false},
      '秦守在码头区新建的旧修船棚里，结识了老修船匠周木，二人约定修补旧驳船。\n',
    ),
    'utf8',
  );

  // 1. sync-prompt
  const promptOut = path.join(tmpDir, 'sync-prompt.json');
  const promptRes = await cli(['novel', 'sync-prompt', fogCopy, chRel, '--out', promptOut, '--json']);
  assert.equal(promptRes.code, 0, promptRes.stderr);
  const promptData = JSON.parse(await fs.readFile(promptOut, 'utf8'));
  assert.equal(promptData.ok, true);
  assert.deepEqual(promptData.schema.required, ['newRoles', 'newEntries', 'dynamicEvents', 'confirmEvents']);
  assert.ok(promptData.knownIds.roles.includes('秦守'));
  assert.match(promptData.system, /小说章节设定同步提取助手/u);
  assert.doesNotMatch(promptData.system, /已落档|楼层|第 \d+ 楼|游玩|试戏|热生长|章末记账/u);
  assert.doesNotMatch(promptData.user, /已落档|楼层|第 \d+ 楼|游玩|试戏|热生长|章末记账/u);

  const promptTextRes = await cli(['novel', 'sync-prompt', fogCopy, chRel]);
  assert.equal(promptTextRes.code, 0, promptTextRes.stderr);
  assert.match(promptTextRes.stdout, /小说章节设定同步提取助手/u);
  assert.doesNotMatch(promptTextRes.stdout, /已落档|楼层|第 \d+ 楼|游玩|试戏|热生长|章末记账/u);

  // 2. 重复角色跳过，核心结构错误和红线仍拒写。
  const roleFile = path.join(fogCopy, '世界书/角色/秦守/角色组.yaml');
  const originalRole = await fs.readFile(roleFile);
  const proposalFile = path.join(tmpDir, 'existing-role.json');
  await fs.writeFile(proposalFile, JSON.stringify({newRoles: [{id: '秦守', 显示名: '重名测试'}]}));
  const skipped = await cli(['novel', 'sync-apply', fogCopy, chRel, '--proposal', proposalFile, '--dry-run', '--json']);
  assert.equal(skipped.code, 0, skipped.stderr);
  const skippedJson = JSON.parse(skipped.stdout);
  assert.equal(skippedJson.ok, true);
  assert.match(skippedJson.warnings.join('\n'), /秦守/);
  assert.deepEqual(skippedJson.writtenFiles, []);
  assert.deepEqual(await fs.readFile(roleFile), originalRole);

  const chapterFile = path.join(fogCopy, '小说', chRel);
  const originalChapter = await fs.readFile(chapterFile);
  const originalWorld = await readWorldFilesMap(fogCopy);
  await fs.writeFile(proposalFile, JSON.stringify({newEntries: [{库名: '未声明库', id: '新对象'}]}));
  const badRes = await cli(['novel', 'sync-apply', fogCopy, chRel, '--proposal', proposalFile, '--json']);
  assert.equal(badRes.code, 1);
  assert.equal(JSON.parse(badRes.stderr).stage, 'proposal');
  assert.deepEqual(await fs.readFile(chapterFile), originalChapter);
  assert.deepEqual(await readWorldFilesMap(fogCopy), originalWorld);

  const redlineProposalFile = path.join(tmpDir, 'redline-proposal.json');
  await fs.writeFile(redlineProposalFile, JSON.stringify({
    newRoles: [],
    newEntries: [],
    dynamicEvents: [{id: '违规事件', 事件概要: '这里违规写了 stat_data 与 schema 术语。'}],
    confirmEvents: [],
  }), 'utf8');
  const redlineRes = await cli(['novel', 'sync-apply', fogCopy, chRel, '--proposal', redlineProposalFile, '--json']);
  assert.equal(redlineRes.code, 1);
  assert.equal(JSON.parse(redlineRes.stderr).stage, 'redline');
  assert.deepEqual(await fs.readFile(chapterFile), originalChapter);
  assert.deepEqual(await readWorldFilesMap(fogCopy), originalWorld);

  // 3. 合法提案先 --dry-run（不写盘、不改 已记账）
  const goodProposalFile = path.join(tmpDir, 'good-proposal.json');
  await fs.writeFile(goodProposalFile, JSON.stringify({
    newRoles: [{
      id: '周木',
      显示名: '周木',
      性别: '男',
      出生年: '潮历030年',
      种族: '人族',
      出身: '雾港旧船坞的老修船匠。',
      体型或外貌: '肩背微驼，双手布满老茧。',
      初始所在: '码头区',
      核心身份: ['老修船匠'],
      行为准则: ['先看船骨再论工钱。', '答应的工期绝不拖延。'],
      价值优先: ['手艺信誉', '码头平安'],
    }],
    newEntries: [
      {
        库名: '地点',
        id: '旧修船棚',
        上级: '码头区',
        类型: '地标',
        概况: '码头区西侧临水而建的木架船棚，常年弥漫松脂与桐油气味。',
      },
      {
        库名: '船只',
        id: '青松号',
        类型: '渔船',
        船级: '小舟',
        简介: '周木亲手修缮的浅海双桨渔船。',
      },
    ],
    dynamicEvents: [{
      id: '码头约定修船',
      事件标题: '码头约定修船',
      事件概要: '秦守在旧修船棚请老修船匠周木检修旧驳船。',
      触发时间: {最早: '潮历071年02月02日', 最晚: '潮历071年02月02日'},
      地点: ['旧修船棚'],
      核心参与者: ['秦守', '周木'],
    }],
    confirmEvents: [{
      事件ID: '拜师',
      分支ID: '拜师',
    }],
  }, null, 2), 'utf8');

  const dryRes = await cli(['novel', 'sync-apply', fogCopy, chRel, '--proposal', goodProposalFile, '--dry-run', '--json']);
  assert.equal(dryRes.code, 0, dryRes.stderr);
  const dryJson = JSON.parse(dryRes.stdout);
  assert.equal(dryJson.ok, true);
  assert.equal(dryJson.dryRun, true);
  assert.equal(dryJson.accounted, false);
  assert.ok(dryJson.writtenFiles.length >= 5);
  const dryText = await cli(['novel', 'sync-apply', fogCopy, chRel, '--proposal', goodProposalFile, '--dry-run']);
  assert.equal(dryText.code, 0, dryText.stderr);
  assert.match(dryText.stdout, /^\[试运行\] 设定同步完成：/u);
  assert.doesNotMatch(dryText.stdout, /已落档|楼层|第 \d+ 楼|游玩|试戏|热生长|章末记账/u);
  await assert.rejects(() => fs.access(path.join(fogCopy, '世界书/角色/周木/角色组.yaml')));
  assert.equal(corePure.parseNovelMarkdown(await fs.readFile(path.join(fogCopy, '小说', chRel), 'utf8')).frontmatter.已记账, false);

  // 4. 真实落盘 + ygg check 0 错误 + 章节已记账: true
  const applyRes = await cli(['novel', 'sync-apply', fogCopy, chRel, '--proposal', goodProposalFile, '--json']);
  assert.equal(applyRes.code, 0, applyRes.stderr);
  const applyJson = JSON.parse(applyRes.stdout);
  assert.equal(applyJson.ok, true);
  assert.equal(applyJson.accounted, true);
  assert.deepEqual(applyJson.applied.newRoles, ['周木']);
  assert.equal(applyJson.applied.newEntries.length, 2);
  assert.equal(applyJson.applied.dynamicEvents.length, 1);
  assert.equal(applyJson.applied.confirmEvents.length, 1);

  const afterChapter = corePure.parseNovelMarkdown(await fs.readFile(path.join(fogCopy, '小说', chRel), 'utf8'));
  assert.equal(afterChapter.frontmatter.已记账, true);

  const checkWorld = await cli(['check', path.join(fogCopy, '世界书'), '--json']);
  assert.equal(checkWorld.code, 0, checkWorld.stdout + checkWorld.stderr);
  assert.equal(JSON.parse(checkWorld.stdout).errors.length, 0);

  const listText = await cli(['novel', 'list', fogCopy]);
  assert.equal(listText.code, 0, listText.stderr);
  assert.match(listText.stdout, /已同步/u);
  assert.doesNotMatch(listText.stdout, /已落档|楼层|第 \d+ 楼|游玩|试戏|热生长|章末记账/u);
});

test('NOVEL-6：端到端「写 ⇄ 玩」双向闭环（ygg novel play -> ygg play status/context -> ygg novel adapt）', async t => {
  const sanguoCopy = await copyProject(t, sanguoProject);
  const savesDir = await makeTempDir(t, 'ygg-novel-saves-');
  await cli(['novel', 'init', sanguoCopy, '--title', '涿县初见传']);

  const chRel = 'chapters/001-涿县酒肆.md';
  await fs.writeFile(
    path.join(sanguoCopy, 'novel', chRel),
    corePure.stringifyNovelMarkdown(
      {
        标题: '涿县酒肆',
        梗概: '刘备与张飞于涿县招军榜前相识，入肆共饮。',
        时间: '中平001年04月02日',
        地点: '涿县',
        场景: '城中酒肆',
        视角: '刘备',
        出场: ['刘备', '张飞'],
        已记账: false,
      },
      '酒肆中热气腾腾，张飞大碗斟酒，豪言愿同举大事。\n',
    ),
    'utf8',
  );

  // 1. 从小说章节真实初始化 ygg play 存档
  const playInit = await cli([
    'novel', 'play', sanguoCopy, chRel,
    '--save', 'sanguo-try',
    '--saves-dir', savesDir,
    '--living',
    '--json',
  ]);
  assert.equal(playInit.code, 0, playInit.stderr);
  const playInitJson = JSON.parse(playInit.stdout);
  assert.equal(playInitJson.ok, true);
  assert.equal(playInitJson.saveId, 'sanguo-try');
  assert.equal(playInitJson.seed.time, '中平001年04月02日');
  assert.equal(playInitJson.seed.location, '涿县');
  assert.equal(playInitJson.seed.roleplay, '刘备');

  // 2. 用真实 ygg play status / context 续接验证
  const statusRes = await cli(['play', 'status', 'sanguo-try', '--saves-dir', savesDir]);
  assert.equal(statusRes.code, 0, statusRes.stderr);
  const statusJson = JSON.parse(statusRes.stdout);
  assert.equal(statusJson.saveId, 'sanguo-try');
  assert.equal(statusJson.当前时间, '中平001年04月02日');
  assert.equal(statusJson.当前地点.地标, '涿县');

  const playCtxRes = await cli(['play', 'context', 'sanguo-try', '--saves-dir', savesDir, '--input', '刘备举杯询问张飞姓字。', '--json']);
  assert.equal(playCtxRes.code, 0, playCtxRes.stderr);
  const playCtxJson = JSON.parse(playCtxRes.stdout);
  assert.match(playCtxJson.rendered, /<世界状态>/u);
  assert.match(playCtxJson.rendered, /涿县/u);

  // 3. 写入第 1 楼游玩记录（模拟一轮交互游玩）并用 ygg novel adapt 改编回标准章节 .md
  const saveDir = path.join(savesDir, 'sanguo-try');
  const floor0 = JSON.parse(await fs.readFile(path.join(saveDir, 'floors/0000.json'), 'utf8'));
  const floor1 = {
    ...floor0,
    floor: 1,
    input: '刘备拱手笑道：「敢问壮士高姓大名？」',
    narration: '张飞拍案而起，声如洪钟：「某姓张名飞，字翼德！世居涿郡，颇有庄田，卖酒屠猪，专好结交天下豪杰！」<命令>- 写场景: {}</命令>',
  };
  await fs.writeFile(path.join(saveDir, 'floors/0001.json'), JSON.stringify(floor1, null, 2), 'utf8');

  const adaptOutRel = 'chapters/002-酒肆结交.md';
  const adaptRes = await cli([
    'novel', 'adapt', sanguoCopy,
    '--save', 'sanguo-try',
    '--saves-dir', savesDir,
    '--from', '0',
    '--to', '1',
    '--out-chapter', adaptOutRel,
    '--json',
  ]);
  assert.equal(adaptRes.code, 0, adaptRes.stderr);
  const adaptJson = JSON.parse(adaptRes.stdout);
  assert.equal(adaptJson.ok, true);
  assert.equal(adaptJson.writtenChapterPath, `novel/${adaptOutRel}`);
  assert.deepEqual(adaptJson.range, {fromFloor: 0, toFloor: 1});
  assert.ok(adaptJson.messages.length === 2);

  const writtenMd = await fs.readFile(path.join(sanguoCopy, 'novel', adaptOutRel), 'utf8');
  const parsedAdapted = corePure.parseNovelMarkdown(writtenMd);
  assert.deepEqual(parsedAdapted.frontmatter.来源存档, {存档ID: 'sanguo-try', 楼层: [0, 1]});
  assert.equal(parsedAdapted.frontmatter.时间, '中平001年04月02日');
  assert.equal(parsedAdapted.frontmatter.地点, '涿县');
  assert.equal(parsedAdapted.frontmatter.视角, '刘备');
  assert.ok(!parsedAdapted.body.includes('<命令>'), '改编输出应剥离系统命令标签');
  assert.ok(parsedAdapted.body.includes('张飞拍案而起'));
  assert.ok(parsedAdapted.body.includes(
    '<!-- 来源存档：sanguo-try，轮次 0–1；以下为扮演实录净文本骨架，请润色改编为正式章节 -->',
  ));
  assert.doesNotMatch(parsedAdapted.body, /已落档|楼层|第 \d+ 楼|游玩|试戏|热生长|章末记账/u);
  for (const message of adaptJson.messages) {
    assert.doesNotMatch(message.content, /已落档|楼层|第 \d+ 楼|游玩|试戏|热生长|章末记账/u, message.role);
  }
  const adaptTextRes = await cli(['novel', 'adapt', sanguoCopy, '--save', 'sanguo-try', '--saves-dir', savesDir,
    '--from', '0', '--to', '1', '--prompt-only']);
  assert.equal(adaptTextRes.code, 0, adaptTextRes.stderr);
  assert.doesNotMatch(adaptTextRes.stdout, /已落档|楼层|第 \d+ 楼|游玩|试戏|热生长|章末记账/u);
});

test('NOVEL-7：多格式导出（MD / TXT / 合规 EPUB 3）与范围/注释/笔记剥离校验', async t => {
  const tmpProject = await makeTempDir(t, 'ygg-export-proj-');
  const outDir = await makeTempDir(t, 'ygg-export-out-');
  await cli(['novel', 'init', tmpProject, '--title', '星海 & 雾港 <试印版>', '--author', '测试作者']);
  await fs.mkdir(path.join(tmpProject, 'novel/chapters/第01卷-起航/002-双场景'), {recursive: true});
  await fs.writeFile(
    path.join(tmpProject, 'novel/chapters/第01卷-起航/001-开篇.md'),
    corePure.stringifyNovelMarkdown(
      {title: '开篇 · 潮起 & 雾散', status: 'final'},
      '<!-- 私密节拍：不可出现在导出成书中 -->\n海风吹过栈桥，牌匾上写着“东 & 西 <港>”。\n\n夜色渐深。\n',
      {locale: 'en'},
    ),
    'utf8',
  );
  await fs.writeFile(
    path.join(tmpProject, 'novel/chapters/第01卷-起航/002-双场景/chapter.yaml'),
    'title: 港口夜谈\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(tmpProject, 'novel/chapters/第01卷-起航/002-双场景/01-灯火.md'),
    '<!-- 场景注 -->\n灯塔亮起第一束光。\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(tmpProject, 'novel/chapters/第01卷-起航/002-双场景/02-离岸.md'),
    '汽笛长鸣，小船驶入浓雾。\n',
    'utf8',
  );
  await fs.mkdir(path.join(tmpProject, 'novel/branches/alt-01'), {recursive: true});
  await fs.writeFile(path.join(tmpProject, 'novel/branches/alt-01/branch.yaml'), 'title: 平行番外\ndescription: 如果没有起雾\n', 'utf8');
  await fs.writeFile(path.join(tmpProject, 'novel/branches/alt-01/001-晴日.md'), '---\ntitle: 晴日出航\n---\n\n晴空万里无云。\n', 'utf8');
  await fs.writeFile(path.join(tmpProject, 'novel/notes/灵感.md'), '绝对不能被导出到成书的秘密笔记。\n', 'utf8');

  // 1. Markdown（main 范围：不含番外、不含笔记、不含注释、不含 frontmatter）
  const mdOut = path.join(outDir, 'main.md');
  const mdRes = await cli(['novel', 'export', tmpProject, '--format', 'md', '--out', mdOut, '--scope', 'main', '--json']);
  assert.equal(mdRes.code, 0, mdRes.stderr);
  const mdText = await fs.readFile(mdOut, 'utf8');
  assert.ok(mdText.includes('# 星海 & 雾港 <试印版>'));
  assert.ok(mdText.includes('海风吹过栈桥'));
  assert.ok(mdText.includes('港口夜谈'));
  assert.ok(!mdText.includes('私密节拍'));
  assert.ok(!mdText.includes('场景注'));
  assert.ok(!mdText.includes('晴空万里'));
  assert.ok(!mdText.includes('秘密笔记'));
  assert.ok(!mdText.includes('状态: 定稿'));

  // 2. TXT（all 范围：含正文与番外，不含笔记与注释）
  const txtOut = path.join(outDir, 'all.txt');
  const txtRes = await cli(['novel', 'export', tmpProject, '--format', 'txt', '--out', txtOut, '--scope', 'all', '--json']);
  assert.equal(txtRes.code, 0, txtRes.stderr);
  const txtText = await fs.readFile(txtOut, 'utf8');
  assert.ok(txtText.includes('海风吹过栈桥'));
  assert.ok(txtText.includes('晴空万里无云'));
  assert.ok(!txtText.includes('私密节拍'));
  assert.ok(!txtText.includes('秘密笔记'));

  // 3. branch:<ID> 与 chapter:<路径> 范围
  const brOut = path.join(outDir, 'branch.md');
  assert.equal((await cli(['novel', 'export', tmpProject, '--format', 'md', '--out', brOut, '--scope', 'branch:alt-01', '--json'])).code, 0);
  const brText = await fs.readFile(brOut, 'utf8');
  assert.ok(brText.includes('晴空万里无云'));
  assert.ok(!brText.includes('海风吹过栈桥'));

  const chOut = path.join(outDir, 'chapter.txt');
  assert.equal((await cli(['novel', 'export', tmpProject, '--format', 'txt', '--out', chOut, '--scope', 'chapter:chapters/第01卷-起航/001-开篇.md', '--json'])).code, 0);
  const chText = await fs.readFile(chOut, 'utf8');
  assert.ok(chText.includes('海风吹过栈桥'));
  assert.ok(!chText.includes('灯塔亮起第一束光'));

  // 4. EPUB 3 合规结构二进制解包校验
  const epubOut = path.join(outDir, 'book.epub');
  const epubRes = await cli(['novel', 'export', tmpProject, '--format', 'epub', '--out', epubOut, '--scope', 'all', '--json']);
  assert.equal(epubRes.code, 0, epubRes.stderr);
  const epubBuf = await fs.readFile(epubOut);
  const zipEntries = parseZipEntries(epubBuf);
  assert.ok(zipEntries.length >= 8);

  // 首条目必须为无压缩 Stored 的 mimetype
  const first = zipEntries[0];
  assert.equal(first.name, 'mimetype');
  assert.equal(first.method, 0, 'mimetype 必须为无压缩 Stored (method=0)');
  assert.equal(first.extraLen, 0, 'mimetype 本地头不得含 extra field');
  assert.equal(first.text, 'application/epub+zip');

  const byName = new Map(zipEntries.map(e => [e.name, e.text]));
  assert.ok(byName.has('META-INF/container.xml'));
  assert.match(byName.get('META-INF/container.xml'), /full-path="OEBPS\/content\.opf"/u);
  assert.ok(byName.has('OEBPS/content.opf'));
  assert.match(byName.get('OEBPS/content.opf'), /version="3\.0"/u);
  assert.match(byName.get('OEBPS/content.opf'), /<dc:title>星海 &amp; 雾港 &lt;试印版&gt;<\/dc:title>/u);
  assert.ok(byName.has('OEBPS/nav.xhtml'));
  assert.match(byName.get('OEBPS/nav.xhtml'), /epub:type="toc"/u);
  assert.ok(byName.has('OEBPS/toc.ncx'));
  assert.ok(byName.has('OEBPS/style.css'));

  const ch1 = byName.get('OEBPS/ch-0001.xhtml');
  assert.ok(ch1);
  assert.match(ch1, /东 &amp; 西 &lt;港&gt;/u, '章节 XHTML 应严格 XML 转义');
  assert.ok(!ch1.includes('私密节拍'), 'EPUB 章节不得包含作者注释');
  assert.ok(!ch1.includes('秘密笔记'), 'EPUB 不得包含 笔记/ 内容');

  // 确认 ygg novel list --branch 正常工作
  const listAll = await cli(['novel', 'list', tmpProject, '--json']);
  assert.equal(listAll.code, 0, listAll.stderr);
  assert.equal(JSON.parse(listAll.stdout).stats.notes, 1);
  const listBr = await cli(['novel', 'list', tmpProject, '--branch', 'alt-01', '--json']);
  assert.equal(listBr.code, 0, listBr.stderr);
  assert.equal(JSON.parse(listBr.stdout).branch.chapters.length, 1);
});

test('NOVEL-8：全部 12 个 ygg novel 子动作 --help 输出准确且核心内存调用兼容', async () => {
  const actions = ['init', 'list', 'new', 'branch', 'context', 'check', 'sync-prompt', 'sync-apply', 'play', 'adapt', 'export', 'config'];
  const helpRes = await cli(['novel', '--help']);
  assert.equal(helpRes.code, 0);
  for (const action of actions) {
    assert.ok(helpRes.stdout.includes(`ygg novel ${action}`), `novel --help 缺少 ${action}`);
    const sub = await cli(['novel', action, '--help']);
    assert.equal(sub.code, 0, `${action} --help 应返回 0`);
    assert.match(sub.stdout, new RegExp(`用法：ygg novel ${action}`, 'u'));
  }

  // 直接验证纯内存 readWorldFilesMap + buildNovelContext
  const fogFiles = await readWorldFilesMap(fogProject);
  const memTree = corePure.scanNovelTree({
    '小说/正文/001-雾中人.md': corePure.stringifyNovelMarkdown(
      {标题: '雾中人', 时间: '潮历071年02月01日', 地点: '码头区', 视角: '秦守', 出场: ['秦守']},
      '雾中灯光摇曳。\n',
    ),
  });
  const memCtx = await corePure.buildNovelContext(fogFiles, memTree, '正文/001-雾中人.md');
  assert.equal(memCtx.ok, true);
  assert.ok(memCtx.excludedFutureEventCount > 0);
});
