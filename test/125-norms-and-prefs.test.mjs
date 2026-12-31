import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {collectProgram, digestEntries} from '../adapter/manifest.mjs';
import {inspectCard} from '../adapter/unpack.mjs';
import {runCli} from '../cli/ygg.mjs';
import {buildPlayToNovelDraft} from '../core/novel-sync.mjs';
import * as pure from '../core/pure.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const fogFixture = path.join(repo, 'test/fixtures/雾港');

async function makeTempDir(t, prefix = 'ygg-norms-test-') {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), prefix)));
  t.after(() => fs.rm(dir, {recursive: true, force: true}));
  return dir;
}

async function runYgg(args, cwd) {
  let stdout = '';
  let stderr = '';
  const code = await runCli(args, {
    cwd,
    stdout: {write: chunk => { stdout += String(chunk); }},
    stderr: {write: chunk => { stderr += String(chunk); }},
  });
  return {code, stdout, stderr};
}

async function runYggJson(args, cwd, expectedCode = 0) {
  const res = await runYgg(args, cwd);
  assert.equal(res.code, expectedCode, `args=${JSON.stringify(args)}\nstdout=${res.stdout}\nstderr=${res.stderr}`);
  const text = expectedCode === 0 ? res.stdout : (res.stderr || res.stdout);
  return JSON.parse(text);
}

async function readDirMap(rootDir, prefix = '') {
  const out = {};
  async function walk(dir, rel) {
    for (const entry of await fs.readdir(dir, {withFileTypes: true})) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(dir, entry.name);
      const key = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(full, key);
      else if (entry.isFile()) out[key] = await fs.readFile(full, 'utf8');
    }
  }
  await walk(rootDir, prefix);
  return out;
}

async function hashTree(dir) {
  const entries = [];
  async function walk(cur, rel) {
    for (const entry of await fs.readdir(cur, {withFileTypes: true})) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(cur, entry.name);
      const key = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(full, key);
      else if (entry.isFile()) {
        const buf = await fs.readFile(full);
        entries.push([key, crypto.createHash('sha256').update(buf).digest('hex')]);
      }
    }
  }
  await walk(dir, '');
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return entries;
}

test('NORMS-1：内置只读基线预设（1 文本规范 + 6 文风 + 2 旁白）、冻结保护与 Markdown 底稿导出', () => {
  assert.equal(Object.isFrozen(pure.BUILTIN_NORMS_PRESETS), true);
  assert.equal(pure.BUILTIN_TEXT_NORMS.length, 1);
  assert.equal(pure.BUILTIN_STYLE_PRESETS.length, 6);
  assert.equal(pure.BUILTIN_NARRATOR_PRESETS.length, 2);
  assert.equal(Object.isFrozen(pure.BUILTIN_TEXT_NORMS[0]), true);
  assert.equal(Object.isFrozen(pure.BUILTIN_TEXT_NORMS[0].meta), true);

  const defaultNorm = pure.BUILTIN_TEXT_NORMS[0];
  assert.equal(defaultNorm.id, 'builtin');
  assert.equal(defaultNorm.name, '内置默认');
  assert.equal(defaultNorm.readonly, true);
  assert.match(defaultNorm.body, /破折号/u);
  assert.match(defaultNorm.body, /不是 A，而是 B/u);
  assert.match(defaultNorm.body, /嘴角微微上扬/u);
  assert.match(defaultNorm.body, /瞳孔微缩/u);
  assert.match(defaultNorm.body, /上帝视角/u);
  assert.match(defaultNorm.body, /点题升华/u);

  const expectedStyles = ['冷峻简练', '轻对话感', '电影感慢节奏', '古风古典', '克制悬疑', '轻松群像'];
  assert.deepEqual(pure.BUILTIN_STYLE_PRESETS.map(item => item.name), expectedStyles);
  assert.deepEqual(pure.BUILTIN_NARRATOR_PRESETS.map(item => item.name), ['客观史官', '场外吐槽役']);

  assert.equal(pure.normalizeNormsCategory('text-norms'), '文本规范');
  assert.equal(pure.normalizeNormsCategory('style'), '文风');
  assert.equal(pure.normalizeNormsCategory('narrator'), '旁白');
  assert.throws(() => pure.normalizeNormsCategory('unknown'), err => err.stage === 'norms');

  const rawBuiltin = pure.exportBuiltinPresetMarkdown('文本规范', 'builtin');
  assert.match(rawBuiltin, /^---\n标题: 内置默认\n/u);
  assert.match(rawBuiltin, /标点与句式/u);
  const rawByAlias = pure.exportBuiltinPresetMarkdown('text-norms', '内置默认');
  assert.equal(rawByAlias, rawBuiltin);
  for (const name of expectedStyles) {
    const md = pure.exportBuiltinPresetMarkdown('style', name);
    assert.match(md, new RegExp(`标题: ${name}`, 'u'));
    assert.ok(md.includes('---'));
  }
  for (const name of ['客观史官', '场外吐槽役']) {
    const md = pure.exportBuiltinPresetMarkdown('narrator', name);
    assert.match(md, /称呼:/u);
    assert.match(md, /口吻:/u);
  }
});

test('NORMS-2：scanNormsPool 多层优先级、配置别名、序列化与非法名/YAML 拦截', () => {
  const globalFiles = {
    '规范/文本规范/通用约束.md': '---\n标题: 通用约束\n简介: 全局版本\n---\n全局正文。\n',
    '规范/文风/冷峻简练.md': '---\n标题: 冷峻简练\n简介: 全局覆写\n---\n全局冷峻。\n',
  };
  const projectFiles = {
    '规范/配置.yaml': '文本规范: builtin\n文风: 通用文风\n',
    '规范/文本规范/通用约束.md': '---\n标题: 通用约束\n简介: 项目版本\n---\n项目正文。\n',
    '规范/文风/通用文风.md': '---\n标题: 通用文风\n简介: 干脆\n人称: 第三人称限知\n篇幅: 约 1200 字\n---\n多用动作与景物。\n',
    '规范/旁白/打更人.md': '---\n称呼: 老陈\n身份: 夜间打更人\n性格立场: 爱操心但守嘴\n口吻: 压低嗓音\n---\n每到换更时轻声插一句。\n',
    '世界书/设定/纪年.yaml': '前缀: 纪元\n',
  };

  const pool = pure.scanNormsPool(projectFiles, {globalFiles});
  assert.deepEqual(pool.config, {文本规范: '内置默认', 文风: '通用文风'});
  assert.equal(pool.hasConfig, true);
  assert.equal(pool.hasNormsDir, true);

  const projNorm = pure.findNormPreset(pool, '文本规范', '通用约束');
  assert.equal(projNorm.source, 'project');
  assert.equal(projNorm.readonly, false);
  assert.equal(projNorm.body, '项目正文。');

  const globalOverride = pure.findNormPreset(pool, '文风', '冷峻简练');
  assert.equal(globalOverride.source, 'global');
  assert.equal(globalOverride.readonly, false);
  assert.equal(globalOverride.overridesBuiltin, true);
  assert.equal(globalOverride.body, '全局冷峻。');

  const builtinNarr = pure.findNormPreset(pool, '旁白', '客观史官');
  assert.equal(builtinNarr.source, 'builtin');
  assert.equal(builtinNarr.readonly, true);

  const customNarr = pure.findNormPreset(pool, '旁白', '打更人');
  assert.equal(customNarr.source, 'project');
  assert.equal(customNarr.meta.称呼, '老陈');

  // 确定性配置与预设序列化
  assert.equal(pure.stringifyNormsConfig({文本规范: 'off', 文风: 'none'}), '文本规范: 关闭\n文风: 不限定\n');
  assert.equal(pure.parseNormsConfig(pure.stringifyNormsConfig({文本规范: '内置默认', 文风: '冷峻简练'})).文本规范, '内置默认');
  const roundtripMd = pure.stringifyNormPreset('文风', customNarr.meta, '正文一行。');
  assert.equal(pure.parseNormPresetMarkdown(roundtripMd, '文风', '试').body, '正文一行。');

  // 非法配置键与非法值拦截
  for (const badYaml of [
    '未知键: true\n',
    '- 数组\n',
    '文本规范: 跟随作品默认\n',
    '文本规范: [1, 2]\n',
    '文本规范: ":\n  bad',
  ]) {
    assert.throws(
      () => pure.scanNormsPool({'规范/配置.yaml': badYaml}),
      err => err.stage === 'norms',
      badYaml,
    );
  }

  // 非法预设名与嵌套目录拦截
  for (const badName of ['../逃逸', 'a/b', 'a\\b', '.hidden', 'CON', '关闭', 'off', 'inherit', '跟随作品默认', '不限定', 'builtin', '内置默认', 'foo..bar']) {
    assert.throws(
      () => pure.validatePresetName(badName),
      err => err.stage === 'norms',
      badName,
    );
  }
  assert.throws(
    () => pure.scanNormsPool({'规范/文风/子目录/测试.md': '内容'}),
    err => err.stage === 'norms',
  );
});

test('NORMS-3：三级继承（扮演与写作）、显式 off 覆盖与缺失预设非致命降级', () => {
  const pool = pure.scanNormsPool({
    '规范/配置.yaml': '文本规范: 内置默认\n文风: 克制悬疑\n',
    '规范/文本规范/古风严规.md': '---\n标题: 古风严规\n---\n忌现代口语。\n',
    '规范/文风/白描.md': '---\n标题: 白描\n人称: 第一人称\n篇幅: 约 800 字\n---\n只写眼前事。\n',
    '规范/旁白/评书先生.md': '---\n称呼: 先生\n身份: 茶馆说书人\n性格立场: 醒木一拍\n口吻: 沉稳有韵\n---\n不抢主角戏。\n',
  });

  // 扮演默认跟随作品配置
  const inherited = pure.resolvePlayNorms(null, pool);
  assert.equal(inherited.textNorms.enabled, true);
  assert.equal(inherited.textNorms.active, '内置默认');
  assert.equal(inherited.textNorms.origin, 'project');
  assert.equal(inherited.style.enabled, true);
  assert.equal(inherited.style.preset, '克制悬疑');
  assert.equal(inherited.style.origin, 'project');
  assert.deepEqual(inherited.missingPresets, []);

  // 扮演显式关闭覆盖默认，以及旁白预设 + 内联覆写
  const overridden = pure.resolvePlayNorms({
    textNorms: 'off',
    style: {mode: 'off'},
    narratorPersona: {enabled: true, preset: '评书先生', name: '柳先生'},
  }, pool);
  assert.equal(overridden.textNorms.enabled, false);
  assert.equal(overridden.style.enabled, false);
  assert.equal(overridden.narratorPersona.name, '柳先生');
  assert.equal(overridden.narratorPersona.role, '茶馆说书人');
  assert.equal(overridden.narratorPersona.voice, '沉稳有韵');

  // 扮演缺失预设非致命降级
  const missingPlay = pure.resolvePlayNorms({
    textNorms: '已删规范',
    style: {mode: 'custom', preset: '已删文风'},
    narratorPersona: {enabled: true, preset: '已删旁白'},
  }, pool);
  assert.equal(missingPlay.textNorms.missing, true);
  assert.equal(missingPlay.style.missing, true);
  assert.equal(missingPlay.narratorPersona.missing, true);
  assert.equal(missingPlay.missingPresets.length, 3);

  // 写作三级继承：支线.yaml -> 书目.yaml -> 规范/配置.yaml
  const novelTree = {
    book: {文本规范: '古风严规', 文风预设: '跟随作品默认', 默认文风: '少写景多写动作'},
    branches: [
      {id: 'alt', meta: {文本规范: '关闭', 文风预设: '白描'}},
      {id: 'follow', meta: {}},
      {id: 'missing', meta: {文本规范: '不存在规范'}},
    ],
  };
  const bookLevel = pure.resolveNovelNorms(novelTree, null, pool);
  assert.equal(bookLevel.textNorms.active, '古风严规');
  assert.equal(bookLevel.textNorms.origin, 'book');
  assert.equal(bookLevel.style.active, '克制悬疑');
  assert.equal(bookLevel.style.origin, 'project');
  assert.equal(bookLevel.style.note, '少写景多写动作');

  const branchAlt = pure.resolveNovelNorms(novelTree, 'alt', pool);
  assert.equal(branchAlt.textNorms.enabled, false);
  assert.equal(branchAlt.textNorms.origin, 'branch');
  assert.equal(branchAlt.style.active, '白描');
  assert.equal(branchAlt.style.origin, 'branch');
  assert.equal(branchAlt.style.note, '少写景多写动作');

  const branchFollow = pure.resolveNovelNorms(novelTree, 'follow', pool);
  assert.equal(branchFollow.textNorms.active, '古风严规');
  assert.equal(branchFollow.style.active, '克制悬疑');

  const branchMissing = pure.resolveNovelNorms(novelTree, 'missing', pool);
  assert.equal(branchMissing.textNorms.missing, true);
  assert.equal(branchMissing.missingPresets.length, 1);
});

test('NORMS-4：extractPlayTurnOptions ≥6 组正例与 ≥6 组负例无损防误伤', () => {
  const positives = [
    [
      '雨丝敲在窗棂上，灯芯微微一晃。\n\n---\n1. 推窗向外张望\n2. 吹熄油灯听动静',
      '雨丝敲在窗棂上，灯芯微微一晃。',
      ['推窗向外张望', '吹熄油灯听动静'],
    ],
    [
      '他把铜钥匙按在桌上。\n***\n1、收起钥匙离开\n2、当面追问来历\n3、佯装没看见',
      '他把铜钥匙按在桌上。',
      ['收起钥匙离开', '当面追问来历', '佯装没看见'],
    ],
    [
      '巷口传来更鼓。\n___\n1) 快步穿过石桥\n2) 躲进茶摊屋檐\n3) 折返客栈\n4) 站着不动',
      '巷口传来更鼓。',
      ['快步穿过石桥', '躲进茶摊屋檐', '折返客栈', '站着不动'],
    ],
    [
      '船笛响了两声。\n\n---\n你可以：\n（1）登船先占舱位\n（2）在码头再等一刻',
      '船笛响了两声。',
      ['登船先占舱位', '在码头再等一刻'],
    ],
    [
      '信封封口完好。\n\n----\n行动参考：\n【1】立即拆信\n【2】先问送信人是谁',
      '信封封口完好。',
      ['立即拆信', '先问送信人是谁'],
    ],
    [
      '海风灌进廊道。\r\n\r\n---\r\n可选行动：\r\n1. 关紧木门\r\n   顺手插上铁栓\r\n2. 提灯下阶查看\r\n',
      '海风灌进廊道。',
      ['关紧木门\n顺手插上铁栓', '提灯下阶查看'],
    ],
  ];
  for (const [input, expectedClean, expectedOptions] of positives) {
    const res = pure.extractPlayTurnOptions(input);
    assert.equal(res.extracted, true, input);
    assert.equal(res.cleanNarration, expectedClean, input);
    assert.deepEqual(res.options, expectedOptions, input);
  }

  const negatives = [
    '正文没有任何分隔线，直接结尾。',
    '他掰着指头数：\n1. 买米\n2. 买盐\n然后转身出门。',
    '正文只有一条选项。\n\n---\n1. 只有一个选择',
    '正文有五条选项。\n\n---\n1. 一\n2. 二\n3. 三\n4. 四\n5. 五',
    '选项后面还有正文。\n\n---\n1. 向左\n2. 向右\n\n他终究没有停下脚步。',
    '---\n1. 空正文甲\n2. 空正文乙',
    '跳号清单。\n\n---\n1. 第一项\n3. 第三项',
  ];
  for (const input of negatives) {
    const res = pure.extractPlayTurnOptions(input);
    assert.equal(res.extracted, false, input);
    assert.equal(res.cleanNarration, input, input);
    assert.deepEqual(res.options, [], input);
  }
});

test('NORMS-5：旧存档平滑兼容与核心上下文/后台记账透传 规范/', async () => {
  const legacy = pure.normalizePlayPreferences({
    turnOptions: true,
    style: {preset: '冷峻简练'},
    narratorPersona: {preset: '客观史官'},
  });
  assert.equal(legacy.textNorms, 'inherit');
  assert.equal(legacy.textNormsCustom, '');
  assert.equal(legacy.style.mode, 'custom');
  assert.equal(legacy.narratorPersona.enabled, true);
  assert.equal(legacy.narratorPersona.preset, '客观史官');

  const emptyStyle = pure.normalizePlayPreferences({style: {}});
  assert.equal(emptyStyle.style.mode, 'inherit');

  const sandbox = await pure.initSandboxSession({
    标题: '规范联调',
    开局时间: '纪元0001年01月01日',
    初始地点: [{id: '栈桥', 类型: '建筑', 概况: '临海木栈桥。'}],
    初始场景: {地标: '栈桥', 场景: '桥头'},
  }, {nowIso: '2026-12-23T00:00:00.000Z'});
  assert.equal(sandbox.ok, true);

  const filesWithNorms = {
    ...sandbox.files,
    '规范/配置.yaml': '文本规范: 内置默认\n文风: 冷峻简练\n',
  };
  const ctx = await pure.buildPlayContext({
    files: filesWithNorms,
    state: sandbox.state,
    session: sandbox.session,
    preferences: {narratorPersona: {preset: '客观史官'}},
  });
  assert.match(ctx.rendered, /文本规范：已启用（内置默认，跟随作品默认）/u);
  assert.match(ctx.rendered, /不用破折号/u);
  assert.match(ctx.rendered, /预设：冷峻简练（跟随作品默认）/u);
  assert.match(ctx.rendered, /称呼：史官；身份：秉笔直书的旁观史官/u);

  const kp = await pure.buildPlayBookkeeperPrompt({
    files: filesWithNorms,
    state: sandbox.state,
    narration: '海浪拍打木桩。',
    preferences: {narratorPersona: {preset: '客观史官'}},
  });
  assert.match(kp.system, /## 旁白角色隔离/u);
  assert.match(kp.system, /史官（身份：秉笔直书的旁观史官）/u);
});

test('NORMS-6：ygg norms、ygg play config、ygg novel config 端到端与零污染守恒', async t => {
  const cwd = await makeTempDir(t);
  const project = path.join(cwd, '雾港测试');
  await fs.cp(fogFixture, project, {recursive: true});
  const worldBefore = await hashTree(path.join(project, '世界书'));

  // 1. ygg norms list / show(--raw) / save(--content/--file/--force) / use / delete(联动重置)
  const listed = await runYggJson(['norms', 'list', project, '--json'], cwd);
  assert.equal(listed.ok, true);
  assert.equal(listed.presets.文本规范.length, 1);
  assert.equal(listed.presets.文风.length, 6);
  assert.equal(listed.presets.旁白.length, 2);

  const rawShow = await runYgg(['norms', 'show', project, '文本规范', 'builtin', '--raw'], cwd);
  assert.equal(rawShow.code, 0, rawShow.stderr);
  assert.match(rawShow.stdout, /^---\n标题: 内置默认\n/u);

  const saved1 = await runYggJson([
    'norms', 'save', project, '文本规范', '简洁体',
    '--content', '禁用感叹号连续出现。',
    '--title', '简洁体',
    '--summary', '适合冷调叙事',
    '--json',
  ], cwd);
  assert.equal(saved1.saved, true);
  assert.equal(saved1.path, '规范/文本规范/简洁体.md');

  // 不加 --force 拒覆盖
  const dup = await runYggJson(['norms', 'save', project, '文本规范', '简洁体', '--content', '覆写', '--json'], cwd, 1);
  assert.equal(dup.stage, 'norms');

  // 加 --force 覆写成功
  const overwritten = await runYggJson([
    'norms', 'save', project, '文本规范', '简洁体', '--content', '---\n标题: 简洁体\n---\n禁用感叹号连续出现，减少修饰词。\n', '--force', '--json',
  ], cwd);
  assert.equal(overwritten.overwrote, true);

  // 拒绝保留词、路径穿越、符号链接与删除内置预设
  assert.equal((await runYggJson(['norms', 'save', project, '文本规范', 'builtin', '--content', 'bad', '--json'], cwd, 1)).stage, 'norms');
  assert.equal((await runYggJson(['norms', 'save', project, '文本规范', '../escape', '--content', 'bad', '--json'], cwd, 1)).stage, 'norms');
  assert.equal((await runYggJson(['norms', 'delete', project, '文本规范', '内置默认', '--json'], cwd, 1)).stage, 'norms');
  assert.equal((await runYggJson(['norms', 'delete', project, '文风', '冷峻简练', '--json'], cwd, 1)).stage, 'norms');
  const outsideFile = path.join(cwd, 'outside.md');
  const symlinkFile = path.join(cwd, 'link.md');
  await fs.writeFile(outsideFile, '外部内容');
  await fs.symlink(outsideFile, symlinkFile);
  assert.equal((await runYggJson(['norms', 'save', project, '文本规范', '外链测试', '--file', symlinkFile, '--json'], cwd, 1)).stage, 'norms');

  // 绑定自定义预设并校验未知预设报错
  const styleFile = path.join(cwd, 'my-style.md');
  await fs.writeFile(styleFile, '---\n标题: 海雾白描\n简介: 潮湿短句\n人称: 第三人称\n---\n写清海风与铁锈气味。\n');
  await runYggJson(['norms', 'save', project, '文风', '海雾白描', '--file', styleFile, '--json'], cwd);
  assert.equal((await runYggJson(['norms', 'use', project, '--style', '不存在', '--json'], cwd, 1)).stage, 'norms');
  const used = await runYggJson(['norms', 'use', project, '--text-norms', '简洁体', '--style', '海雾白描', '--json'], cwd);
  assert.deepEqual(used.config, {文本规范: '简洁体', 文风: '海雾白描'});

  // 添加 规范/ 后：世界书/ 哈希绝对守恒，ygg check 0 错，ygg pack 不纳入 规范/
  assert.deepEqual(await hashTree(path.join(project, '世界书')), worldBefore);
  const checked = await runYggJson(['check', path.join(project, '世界书'), '--json'], cwd);
  assert.equal(checked.errors.length, 0);

  // 2. ygg play：外挂只读世界书拒止 --living on，独立副本支持 --living on/off、config 与 export 拷贝 规范/
  const savesDir = path.join(cwd, 'saves');
  await runYggJson(['play', 'card-init', 'ext', '--source', project, '--plan', '码头少年', '--saves-dir', savesDir], cwd);
  const denyLiving = await runYggJson(['play', 'config', 'ext', '--living', 'on', '--saves-dir', savesDir], cwd, 2);
  assert.equal(denyLiving.stage, 'preferences');
  const allowOff = await runYggJson(['play', 'config', 'ext', '--living', 'off', '--saves-dir', savesDir], cwd);
  assert.equal(allowOff.living, false);
  assert.equal(allowOff.resolvedNorms.textNorms.active, '简洁体');
  assert.equal(allowOff.resolvedNorms.style.preset, '海雾白描');

  const extCtx = await runYggJson(['play', 'context', 'ext', '--saves-dir', savesDir, '--json'], cwd);
  assert.match(extCtx.rendered, /禁用感叹号连续出现，减少修饰词/u);
  assert.match(extCtx.rendered, /写清海风与铁锈气味/u);

  const cfgPlay = await runYggJson([
    'play', 'config', 'ext',
    '--text-norms', 'builtin',
    '--text-norms-custom', '不写现代网络梗',
    '--style-mode', 'off',
    '--narrator-preset', '场外吐槽役',
    '--saves-dir', savesDir,
  ], cwd);
  assert.equal(cfgPlay.preferences.textNorms, 'builtin');
  assert.equal(cfgPlay.preferences.textNormsCustom, '不写现代网络梗');
  assert.equal(cfgPlay.preferences.style.mode, 'off');
  assert.equal(cfgPlay.preferences.narratorPersona.enabled, true);
  assert.equal(cfgPlay.preferences.narratorPersona.preset, '场外吐槽役');
  assert.equal(cfgPlay.resolvedNorms.narratorPersona.name, '场外解说');

  const kpExt = await runYggJson(['play', 'keep-prompt', 'ext', '--narration-file', styleFile, '--saves-dir', savesDir], cwd);
  assert.match(kpExt.system, /## 旁白角色隔离/u);
  assert.match(kpExt.system, /场外解说（身份：坐在幕布外的局外观众）/u);

  const clearedPlay = await runYggJson(['play', 'config', 'ext', '--clear-text-norms', '--saves-dir', savesDir], cwd);
  assert.equal(clearedPlay.preferences.textNorms, 'inherit');
  assert.equal(clearedPlay.preferences.textNormsCustom, '');

  // --living 独立副本拷贝 规范/，支持 --living off 再 --living on，且 export 拷贝 规范/ 而不打入成品卡
  await runYggJson(['play', 'card-init', 'liv', '--source', project, '--plan', '码头少年', '--living', '--saves-dir', savesDir], cwd);
  await fs.access(path.join(savesDir, 'liv', '规范', '配置.yaml'));
  const offLiv = await runYggJson(['play', 'config', 'liv', '--living', 'off', '--saves-dir', savesDir], cwd);
  assert.equal(offLiv.living, false);
  const onLiv = await runYggJson(['play', 'config', 'liv', '--living', 'on', '--saves-dir', savesDir], cwd);
  assert.equal(onLiv.living, true);

  const exportedDir = path.join(cwd, 'exported-proj');
  const exportRes = await runYggJson(['play', 'export', 'liv', '--out', exportedDir, '--pack', '--saves-dir', savesDir], cwd);
  assert.equal(exportRes.ok, true);
  await fs.access(path.join(exportedDir, '规范', '配置.yaml'));
  const inspectedCard = await inspectCard(exportRes.cardFile);
  assert.equal(inspectedCard.manifest.世界书文件.some(item => item.路径.includes('规范/')), false);

  // 3. ygg novel config / context / adapt 三级继承 + 无 规范/ 项目零回归
  await runYggJson(['novel', 'init', project, '--title', '雾港手记', '--json'], cwd);
  await runYggJson(['novel', 'new', project, '--title', '初潮', '--time', '潮历071年02月01日', '--location', '码头区', '--pov', '秦守', '--json'], cwd);
  await runYggJson(['novel', 'branch', project, 'alt', '--title', '逆潮', '--time', '潮历071年02月01日', '--json'], cwd);
  await runYggJson(['novel', 'new', project, '--title', '支线首章', '--branch', 'alt', '--time', '潮历071年02月01日', '--location', '码头区', '--pov', '秦守', '--json'], cwd);

  // 书目默认跟随作品配置
  const bookRead = await runYggJson(['novel', 'config', project, '--json'], cwd);
  assert.equal(bookRead.resolved.textNorms.active, '简洁体');
  assert.equal(bookRead.resolved.style.active, '海雾白描');

  // 书目覆写 + 支线独立覆写
  await runYggJson(['novel', 'config', project, '--text-norms', '内置默认', '--style', '句子紧凑有力', '--json'], cwd);
  const brWrite = await runYggJson(['novel', 'config', project, '--branch', 'alt', '--text-norms', '关闭', '--style-preset', '冷峻简练', '--json'], cwd);
  assert.equal(brWrite.resolved.textNorms.enabled, false);
  assert.equal(brWrite.resolved.style.active, '冷峻简练');

  const mainCtx = await runYggJson(['novel', 'context', project, '正文/001-初潮.md', '--json'], cwd);
  assert.match(mainCtx.messages[0].content, /【文本规范】/u);
  assert.match(mainCtx.messages[0].content, /推荐文风预设：海雾白描/u);
  assert.match(mainCtx.messages[0].content, /推荐文风：句子紧凑有力/u);

  const brCtx = await runYggJson(['novel', 'context', project, '番外/alt/001-支线首章.md', '--json'], cwd);
  assert.doesNotMatch(brCtx.messages[0].content, /【文本规范】/u);
  assert.match(brCtx.messages[0].content, /推荐文风预设：冷峻简练/u);

  // adapt 读取 规范/ 与 书目.yaml
  const adaptPrompt = await runYggJson(['novel', 'adapt', project, '--save', 'ext', '--saves-dir', savesDir, '--prompt-only', '--json'], cwd);
  assert.match(adaptPrompt.messages[0].content, /【文本规范】/u);
  assert.match(adaptPrompt.messages[0].content, /【文风指引：海雾白描】/u);

  // 无 规范/ 的项目零回归（无 【文本规范】、无 推荐文风预设）
  const bareProject = path.join(cwd, '雾港无规范');
  await fs.cp(fogFixture, bareProject, {recursive: true});
  await runYggJson(['novel', 'init', bareProject, '--title', '素本', '--json'], cwd);
  await runYggJson(['novel', 'new', bareProject, '--title', '素章', '--time', '潮历071年02月01日', '--location', '码头区', '--pov', '秦守', '--json'], cwd);
  const bareCtx = await runYggJson(['novel', 'context', bareProject, '正文/001-素章.md', '--json'], cwd);
  assert.doesNotMatch(bareCtx.messages[0].content, /【文本规范】|推荐文风预设/u);
  assert.equal(bareCtx.norms.textNorms.enabled, false);
  assert.equal(bareCtx.norms.style.enabled, false);

  // 4. delete 自定义预设联动重置 规范/配置.yaml
  const deletedText = await runYggJson(['norms', 'delete', project, '文本规范', '简洁体', '--json'], cwd);
  assert.deepEqual(deletedText.resetBindings, [{field: '文本规范', from: '简洁体', to: '关闭'}]);
  assert.equal(deletedText.config.文本规范, '关闭');
  const deletedStyle = await runYggJson(['norms', 'delete', project, '文风', '海雾白描', '--json'], cwd);
  assert.deepEqual(deletedStyle.resetBindings, [{field: '文风', from: '海雾白描', to: '不限定'}]);
  assert.equal(deletedStyle.config.文风, '不限定');

  // 最终确认 源项目 世界书/ 哈希 100% 未改动
  assert.deepEqual(await hashTree(path.join(project, '世界书')), worldBefore);
});

test('NORMS-7：buildPlayContext 隔离引擎模板与规范/偏好字面文本（含宏占位符、$& 与时间回溯顺序）', async () => {
  const sandbox = await pure.initSandboxSession({
    标题: '占位符隔离',
    开局时间: '纪元0001年01月01日',
    初始地点: [{id: '栈桥', 类型: '建筑', 概况: '临海木栈桥。'}],
    初始角色: [{id: '林岚', 核心身份: ['守塔人']}],
    初始场景: {地标: '栈桥', 场景: '桥头', 在场: ['林岚']},
  }, {nowIso: '2026-12-26T00:00:00.000Z'});
  assert.equal(sandbox.ok, true);

  const literalNorm = '尊重 {{user}} 与 {{char}} 的边界，保留 {{getvar::x}}、{{未知占位符}} 与 $& 原文。';
  const literalStyle = '以 {{user}} 近距视角推进，切勿误解 $& 符号。';
  const literalNarrator = '旁白提到 {{char}} 与 {{未知旁白}}。';
  const filesWithMacros = {
    ...sandbox.files,
    '规范/配置.yaml': '文本规范: 含宏规范\n文风: 含宏文风\n',
    '规范/文本规范/含宏规范.md': `---\n标题: 含宏规范\n---\n${literalNorm}\n`,
    '规范/文风/含宏文风.md': `---\n标题: 含宏文风\n---\n${literalStyle}\n`,
    '规范/旁白/含宏旁白.md': `---\n称呼: 记事者\n身份: 观察者\n---\n${literalNarrator}\n`,
  };
  const prefs = {
    textNormsCustom: '追加 {{未知偏好}} 与 $&。',
    style: {mode: 'custom', preset: '含宏文风', custom: '风格补充 {{user}}。'},
    narratorPersona: {enabled: true, preset: '含宏旁白'},
  };

  // 1) 普通世界书：零报错且字面量完整保留
  const normalCtx = await pure.buildPlayContext({
    files: filesWithMacros,
    state: sandbox.state,
    session: sandbox.session,
    preferences: prefs,
  });
  for (const snippet of [literalNorm, literalStyle, literalNarrator, '追加 {{未知偏好}} 与 $&。', '风格补充 {{user}}。']) {
    assert.ok(normalCtx.rendered.includes(snippet), `缺少字面量：${snippet}`);
  }
  const roleplayIdx = normalCtx.context.协议.indexOf('# 扮演准则');
  const prefsIdx = normalCtx.context.协议.indexOf('## 扮演叙事与本局偏好');
  assert.ok(roleplayIdx >= 0 && prefsIdx > roleplayIdx);
  assert.equal(normalCtx.context.协议.includes('## 时间回溯'), false);

  // 2) 启用时间回溯世界书：零报错、字面量保留，且段落顺序为 # 扮演准则 → ## 扮演叙事与本局偏好 → ## 时间回溯
  const loopFiles = {
    ...filesWithMacros,
    '世界书/设定/时间回溯.yaml': '启用: true\n回溯主体:\n  - 林岚\n',
  };
  const loopCtx = await pure.buildPlayContext({
    files: loopFiles,
    state: sandbox.state,
    session: sandbox.session,
    preferences: prefs,
  });
  for (const snippet of [literalNorm, literalStyle, literalNarrator, '追加 {{未知偏好}} 与 $&。', '风格补充 {{user}}。']) {
    assert.ok(loopCtx.rendered.includes(snippet), `时间回溯卡缺少字面量：${snippet}`);
  }
  const lRoleplayIdx = loopCtx.context.协议.indexOf('# 扮演准则');
  const lPrefsIdx = loopCtx.context.协议.indexOf('## 扮演叙事与本局偏好');
  const lLoopIdx = loopCtx.context.协议.indexOf('## 时间回溯');
  assert.ok(lRoleplayIdx >= 0 && lPrefsIdx > lRoleplayIdx && lLoopIdx > lPrefsIdx,
    `段落顺序异常：roleplay=${lRoleplayIdx}, prefs=${lPrefsIdx}, loop=${lLoopIdx}`);

  // 3) 引擎 templates 自身传入非法占位符时仍抛 模板.占位符
  await assert.rejects(
    () => pure.buildPlayContext({
      files: filesWithMacros,
      state: sandbox.state,
      session: sandbox.session,
      preferences: prefs,
      templates: {扮演准则: '# 扮演准则\n\n非法模板 {{未知}}'},
    }),
    err => err.code === '模板.占位符' && err.message.includes('未知'),
  );
});

test('NORMS-8：resolveNovelNorms / buildNovelContext / buildPlayToNovelDraft 透传人称与篇幅、支持 globalNormsFiles 并保持 67 文件指纹不变', async t => {
  const globalNormsFiles = {
    '规范/文风/长风散笔.md': '---\n标题: 长风散笔\n人称: 第一人称\n篇幅: 约 1200 字\n---\n多用动作与景物。\n',
  };
  const projectFiles = {
    '规范/配置.yaml': '文本规范: 关闭\n文风: 长风散笔\n',
  };
  const pool = pure.scanNormsPool(projectFiles, {globalFiles: globalNormsFiles});

  // 1) resolveNovelNorms 返回人称与篇幅，关闭/缺失时为空串
  const enabledRes = pure.resolveNovelNorms(null, null, pool);
  assert.equal(enabledRes.style.enabled, true);
  assert.equal(enabledRes.style.pov, '第一人称');
  assert.equal(enabledRes.style.length, '约 1200 字');

  const offRes = pure.resolveNovelNorms(null, null, pool, {stylePreset: '不限定'});
  assert.equal(offRes.style.enabled, false);
  assert.equal(offRes.style.pov, '');
  assert.equal(offRes.style.length, '');

  const missingRes = pure.resolveNovelNorms(null, null, pool, {stylePreset: '已删除文风'});
  assert.equal(missingRes.style.missing, true);
  assert.equal(missingRes.style.pov, '');
  assert.equal(missingRes.style.length, '');

  // 2) buildNovelContext：未锁定角色 POV 时注入建议叙事人称与建议篇幅；锁定角色 POV 时保持角色 POV 优先
  const cwd = await makeTempDir(t);
  const project = path.join(cwd, '雾港元数据');
  await fs.cp(fogFixture, project, {recursive: true});
  await fs.mkdir(path.join(project, '规范'), {recursive: true});
  await fs.writeFile(path.join(project, '规范', '配置.yaml'), '文本规范: 关闭\n文风: 长风散笔\n');
  const worldFiles = await readDirMap(project);

  const noPovChapter = {
    path: '正文/001-无视点.md',
    title: '无视点',
    status: '草稿',
    branchId: null,
    volume: '',
    outline: '码头雨夜。',
    body: '雨水顺着缆绳滴落。',
    comments: [],
    frontmatter: {标题: '无视点', 时间: '潮历071年02月01日', 地点: '码头区'},
    effectiveFrontmatter: {标题: '无视点', 时间: '潮历071年02月01日', 地点: '码头区'},
  };
  const noPovTree = {
    book: {},
    branches: [],
    mainChapters: [noPovChapter],
    allChapters: [noPovChapter],
    chaptersByPath: {'正文/001-无视点.md': noPovChapter},
  };
  const noPovCtx = await pure.buildNovelContext(worldFiles, noPovTree, '正文/001-无视点.md', {normsPool: pool});
  assert.match(noPovCtx.messages[0].content, /建议叙事人称：第一人称/u);
  assert.match(noPovCtx.messages[0].content, /建议篇幅：约 1200 字/u);

  const lockedPovChapter = {
    ...noPovChapter,
    frontmatter: {标题: '无视点', 时间: '潮历071年02月01日', 地点: '码头区', 视角: '秦守'},
    effectiveFrontmatter: {标题: '无视点', 时间: '潮历071年02月01日', 地点: '码头区', 视角: '秦守'},
  };
  const lockedPovTree = {
    ...noPovTree,
    mainChapters: [lockedPovChapter],
    allChapters: [lockedPovChapter],
    chaptersByPath: {'正文/001-无视点.md': lockedPovChapter},
  };
  const lockedPovCtx = await pure.buildNovelContext(worldFiles, lockedPovTree, '正文/001-无视点.md', {normsPool: pool});
  assert.doesNotMatch(lockedPovCtx.messages[0].content, /建议叙事人称：/u);
  assert.match(lockedPovCtx.messages[0].content, /建议篇幅：约 1200 字/u);

  // 3) buildPlayToNovelDraft 支持仅传 globalNormsFiles 并注入建议篇幅/人称
  const adaptNoPov = buildPlayToNovelDraft(
    {floors: [{floor: 0, input: '走进雨幕', narration: '石堤潮湿。', time: '潮历071年02月01日'}]},
    [],
    {globalNormsFiles, stylePreset: '长风散笔'},
  );
  assert.match(adaptNoPov.messages[0].content, /【文风指引：长风散笔】/u);
  assert.match(adaptNoPov.messages[0].content, /建议叙事人称：第一人称/u);
  assert.match(adaptNoPov.messages[0].content, /建议篇幅：约 1200 字/u);

  const adaptWithPov = buildPlayToNovelDraft(
    {floors: [{floor: 0, input: '走进雨幕', narration: '石堤潮湿。', time: '潮历071年02月01日'}]},
    [],
    {globalNormsFiles, stylePreset: '长风散笔', pov: '秦守'},
  );
  assert.doesNotMatch(adaptWithPov.messages[0].content, /建议叙事人称：/u);
  assert.match(adaptWithPov.messages[0].content, /建议篇幅：约 1200 字/u);

  // 4) 67 文件酒馆运行时程序指纹严格守恒
  const programEntries = await collectProgram(repo);
  assert.equal(programEntries.length, 67);
  assert.equal(
    digestEntries(programEntries),
    '75384bd2726a4945c06047d72a5502a5137104c55cc096848f51b58da4e62595',
  );
});

test('NORMS-GLOBAL-CONFIG：作品未建 规范/配置.yaml 时自动继承全局默认配置，作品配置优先', () => {
  const emptyPool = pure.scanNormsPool({});
  assert.deepEqual(emptyPool.config, {文本规范: '关闭', 文风: '不限定'});
  assert.deepEqual(emptyPool.globalConfig, {文本规范: '关闭', 文风: '不限定'});
  assert.equal(emptyPool.hasGlobalConfig, false);
  assert.equal(emptyPool.hasConfig, false);

  const globalFiles = {
    '规范/配置.yaml': '文本规范: 内置默认\n文风: 冷峻简练\n',
  };
  const inheritedPool = pure.scanNormsPool({}, {globalFiles});
  assert.equal(inheritedPool.hasGlobalConfig, true);
  assert.equal(inheritedPool.hasConfig, false);
  assert.deepEqual(inheritedPool.globalConfig, {文本规范: '内置默认', 文风: '冷峻简练'});
  assert.deepEqual(inheritedPool.config, {文本规范: '内置默认', 文风: '冷峻简练'});

  const overridePool = pure.scanNormsPool(
    {'规范/配置.yaml': '文本规范: 关闭\n文风: 古风古典\n'},
    {globalFiles},
  );
  assert.equal(overridePool.hasGlobalConfig, true);
  assert.equal(overridePool.hasConfig, true);
  assert.deepEqual(overridePool.globalConfig, {文本规范: '内置默认', 文风: '冷峻简练'});
  assert.deepEqual(overridePool.config, {文本规范: '关闭', 文风: '古风古典'});
});

test('NORMS-I18N：内置 9 套预设具英文 i18n 元数据与别名查找，且支持剥离英文行动选项', async () => {
  const expected = [
    ['文本规范', '内置默认', 'Built-in Default'],
    ['文风', '冷峻简练', 'Crisp & Minimal'],
    ['文风', '轻对话感', 'Dialogue-Driven'],
    ['文风', '电影感慢节奏', 'Cinematic Slow Burn'],
    ['文风', '古风古典', 'Classical Literary'],
    ['文风', '克制悬疑', 'Restrained Suspense'],
    ['文风', '轻松群像', 'Lively Ensemble'],
    ['旁白', '客观史官', 'Impartial Chronicler'],
    ['旁白', '场外吐槽役', 'Wry Commentator'],
  ];
  const pool = pure.scanNormsPool({});
  for (const [category, zhName, enTitle] of expected) {
    const foundByZh = pure.findNormPreset(pool, category, zhName);
    const foundByEn = pure.findNormPreset(pool, category, enTitle);
    assert.ok(foundByZh, `missing built-in ${category}/${zhName}`);
    assert.equal(foundByEn?.name, zhName, `alias lookup failed for ${enTitle}`);
    assert.equal(foundByZh.i18n?.en?.title, enTitle);
    assert.ok(foundByZh.i18n?.en?.summary?.trim());
    assert.ok(foundByZh.i18n?.en?.body?.trim());
    if (category === '旁白') {
      assert.ok(foundByZh.i18n?.en?.name?.trim());
      assert.ok(foundByZh.i18n?.en?.role?.trim());
      assert.ok(foundByZh.i18n?.en?.traits?.trim());
      assert.ok(foundByZh.i18n?.en?.voice?.trim());
    }
  }

  // Positive: English Suggested actions & What do you do?
  const enTurn1 = [
    'Rain hammers the harbor lanterns.',
    '',
    '---',
    'Suggested actions:',
    '1. Step onto the wet pier',
    '2. Signal the watchtower',
    '3. Wait under the eaves',
  ].join('\n');
  const parsed1 = pure.extractPlayTurnOptions(enTurn1);
  assert.equal(parsed1.extracted, true);
  assert.equal(parsed1.cleanNarration, 'Rain hammers the harbor lanterns.');
  assert.deepEqual(parsed1.options, [
    'Step onto the wet pier',
    'Signal the watchtower',
    'Wait under the eaves',
  ]);

  const enTurn2 = [
    'A lantern swings above the alley.',
    '---',
    'What do you do?',
    '1. Follow the footsteps',
    '2. Knock on the shuttered door',
  ].join('\n');
  const parsed2 = pure.extractPlayTurnOptions(enTurn2);
  assert.equal(parsed2.extracted, true);
  assert.equal(parsed2.cleanNarration, 'A lantern swings above the alley.');
  assert.deepEqual(parsed2.options, [
    'Follow the footsteps',
    'Knock on the shuttered door',
  ]);

  // Negative: ordinary English prose without divider or trailing prose after numbers must not strip
  const proseNoDivider = [
    'You can choose your own path through the fog.',
    '1. Walk north.',
    '2. Walk south.',
  ].join('\n');
  assert.equal(pure.extractPlayTurnOptions(proseNoDivider).extracted, false);

  const proseAfterList = [
    'The door creaks open.',
    '---',
    'Choices:',
    '1. Enter quietly',
    '2. Call out',
    '',
    'Somewhere upstairs, footsteps answer.',
  ].join('\n');
  assert.equal(pure.extractPlayTurnOptions(proseAfterList).extracted, false);

  // Confirm 67-file SillyTavern program fingerprint invariant
  const programEntries = await collectProgram(repo);
  assert.equal(programEntries.length, 67);
  assert.equal(
    digestEntries(programEntries),
    '75384bd2726a4945c06047d72a5502a5137104c55cc096848f51b58da4e62595',
  );
});
