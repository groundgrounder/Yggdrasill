import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createMemFs, memPath} from '../adapter/memfs.mjs';
import {checkWorldbookCore} from '../checker/core.mjs';
import {FORBIDDEN_TERMS, OPENING_PLAN_FIELDS, RESERVED_IDS} from '../core/contract.mjs';
import {
  cleanAndClassifyGreeting,
  convertStCardToWorldbook,
  formatYggIssues,
  makeSafeYggEntityId,
  sanitizeForWorldbookText,
} from '../core/pure.mjs';
import {parseYaml} from '../core/yaml.mjs';

async function assertWorldbookClean(files) {
  const store = Object.fromEntries(Object.entries(files).map(([k, v]) => [`/项目/${k}`, v]));
  const res = await checkWorldbookCore('/项目/世界书', {fs: createMemFs(store), path: memPath, sampling: true, checkBasemapFiles: false});
  assert.deepEqual(res.errors, [], `世界书静态检查应为 0 错误：${formatYggIssues(res.errors)}`);
  for (const [rel, content] of Object.entries(files)) {
    if (!rel.startsWith('世界书/')) continue;
    for (const line of content.split(/\r?\n/u)) {
      assert.doesNotMatch(line.trim(), /^<\/?[^>\r\n]+>$/u, `${rel} 不得包含单行包裹标签：${line}`);
    }
    assert.doesNotMatch(content, /[\u2014\u2015]/u, `${rel} 不得包含破折号`);
  }
}

function assertDefaultOpeningPlan(result) {
  const file = result.files['世界书/历史/开局方案/默认开局.yaml'];
  assert.ok(file, '零/单有效开场白应生成 默认开局.yaml');
  const plan = parseYaml(file);
  for (const key of Object.keys(plan)) {
    assert.ok(OPENING_PLAN_FIELDS.includes(key), `默认开局方案含非法键：${key}`);
  }
  assert.ok([...plan.概述].length >= 40 && [...plan.概述].length <= 100, `概述须为 40-100 字：${plan.概述}`);
  assert.equal(plan.开局时间, '纪元0001年01月01日');
  assert.equal(result.files['卡面.yaml'].includes('方案: 默认开局'), true);
  assert.equal(result.sandboxInit.state.开局.方案, '默认开局');
  assert.equal(result.sandboxInit.summary.方案, '默认开局');
  assert.equal(Object.keys(parseYaml(result.files['卡面.yaml']).按方案 ?? {}).length, 0);
}

test('sanitizeForWorldbookText 净化全部 25 禁用词、单行标签、破折号与角色宏', () => {
  const raw = [
    '[mvu_plot] <!-- 注释 --> <StatusPlaceHolderImpl /> <命令>移除</命令>',
    '<故事约束>',
    '<现代都市设定>',
    '<角色名>',
    '</故事约束>',
    'Role_{{user}} 与 {{char}}、role_user、role_char、<USER>、<BOT> 在此相遇——彼此试探―保持克制。',
    '禁用词全集：' + FORBIDDEN_TERMS.join('、'),
  ].join('\n');

  const cleaned = sanitizeForWorldbookText(raw, {charLabel: '沈砚'});
  assert.doesNotMatch(cleaned, /\[mvu_plot\]|<!--|StatusPlaceHolderImpl|<\/?命令>/iu);
  assert.doesNotMatch(cleaned, /Role_\{\{|role_user|role_char|\{\{user\}\}|\{\{char\}\}|<USER>|<BOT>/iu);
  assert.doesNotMatch(cleaned, /[\u2014\u2015]/u);
  assert.match(cleaned, /玩家与沈砚/u);
  for (const line of cleaned.split('\n')) {
    assert.doesNotMatch(line.trim(), /^<\/?[^>\r\n]+>$/u, `不应残留单行包裹标签：${line}`);
  }
  for (const term of FORBIDDEN_TERMS) {
    assert.equal(cleaned.includes(term), false, `不应残留禁用词：${term} -> ${cleaned}`);
  }
});

test('makeSafeYggEntityId 避开保留字、库名、禁用词并截断去重', () => {
  const used = new Set();
  for (const reserved of [...RESERVED_IDS, '地点', '势力', '装备', '组织', '家族', '官方', '民间', '武器', '防具', '器物', '消耗品']) {
    const id = makeSafeYggEntityId(reserved, used, {fallbackPrefix: '地点'});
    assert.notEqual(id, reserved, `ID 不得占用保留词 ${reserved}`);
    assert.ok([...id].length <= 12);
  }
  const idFromDirty = makeSafeYggEntityId('主城设施_（北）星图/图书馆:变量ID维护测试超长名称', used, {fallbackPrefix: '地点'});
  assert.ok([...idFromDirty].length <= 12);
  assert.doesNotMatch(idFromDirty, /[./\\:*?"<>|\s]/u);
  for (const term of FORBIDDEN_TERMS) {
    assert.equal(idFromDirty.includes(term), false);
  }
  const dup1 = makeSafeYggEntityId('青岚阁', used, {fallbackPrefix: '地点'});
  const dup2 = makeSafeYggEntityId('青岚阁', used, {fallbackPrefix: '地点'});
  assert.equal(dup1, '青岚阁');
  assert.equal(dup2, '青岚阁2');
});

test('cleanAndClassifyGreeting 剥除 content 外壳并拦截前端触发桩', () => {
  for (const stub of ['<cast_opening />', '<捏人233>', '【主页】', '[选角开场页]', '<StatusPlaceHolderImpl />', '<script>alert(1)</script>']) {
    const res = cleanAndClassifyGreeting(stub);
    assert.equal(res.valid, false, `触发桩应被识别为无效：${stub}`);
  }
  const wrapped = cleanAndClassifyGreeting('<content>\n<content>\n  晨雾落在石阶上，钟楼敲响七下。\n  <StatusPlaceHolderImpl />\n</content>\n</content>');
  assert.equal(wrapped.valid, true);
  assert.equal(wrapped.text, '晨雾落在石阶上，钟楼敲响七下。');

  const formatted = formatYggIssues([{规则: '文本.禁用词', 级别: '错误', 文件: '世界概况/世界背景.txt', 说明: '正文含禁用词“维护”'}]);
  assert.equal(formatted, '文本.禁用词（世界概况/世界背景.txt）：正文含禁用词“维护”');
  assert.equal(formatted.includes('[object Object]'), false);
});

test('传统单人卡保持主角建档与开场白，并生成来源资料底稿', async () => {
  const card = {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: '林清禾',
      creator: 'synthetic-author',
      character_version: '1.2.0',
      description: '守在北桥渡口的年轻船匠，熟悉潮汐与木料。',
      personality: '沉稳、话少，重诺言。',
      scenario: '初秋薄雾中的北桥渡口。',
      first_mes: '河风带着木屑味吹过来，林清禾抬头看了你一眼。',
      character_book: {
        entries: [
          {uid: 1, comment: '北桥渡口', keys: ['渡口'], content: '北桥渡口每天清晨有三班渡船。', enabled: true},
          {uid: 2, comment: '旧船坞传闻', keys: ['船坞'], content: '停用的旧船坞据说留着一张旧水图。', enabled: false},
        ],
      },
    },
  };

  const result = await convertStCardToWorldbook(card);
  assert.equal(result.ok, true);
  assert.equal(result.cardForm, 'single_character');
  assert.equal(result.title, '林清禾');
  assert.equal(result.openingGreeting, card.data.first_mes);
  assert.ok(result.files['世界书/角色/林清禾/角色组.yaml']);
  assert.deepEqual(result.sandboxInit.summary.在场, ['林清禾']);
  assert.ok(result.files['来源资料/原卡拆包/manifest.json']);
  const manifest = JSON.parse(result.files['来源资料/原卡拆包/manifest.json']);
  assert.equal(manifest.counts.lorebook_total, 2);
  assert.equal(manifest.counts.lorebook_enabled, 1);
  assert.equal(manifest.counts.lorebook_disabled, 1);
  assert.ok(Object.keys(result.files).some(k => k.startsWith('来源资料/原卡拆包/lorebook/entries/') && k.includes('旧船坞传闻')));
  assertDefaultOpeningPlan(result);
  await assertWorldbookClean(result.files);
});

test('群像校园模拟卡智能分流：隔离外壳、合并角色、拆解地点、提取规范并合成开场白', async () => {
  const hugeScript = `console.log("synthetic"); // ${'A'.repeat(60000)}`;
  const entries = {
    '0': {uid: 0, comment: '[mvu_plot]苏晚晴nsfw', content: '补充亲密细节，仅保留于来源资料。', enabled: true},
    '1': {
      uid: 1,
      comment: '[mvu_plot]苏晚晴',
      content: '苏晚晴:\n  别名: [晴姐]\n  性别: 女\n  外貌: 黑色长发，常戴银边眼镜。\n  核心身份: [学生会长]\n  穿着: 整洁的深蓝校服外套\n  性格: 理性克制，常驻星图图书馆处理事务。\n  说话方式: 语气平和直接。',
      enabled: true,
    },
    '2': {
      uid: 2,
      comment: '[mvu_plot]周明远',
      content: '周明远:\n  性别: 男\n  外貌: 短发，左腕戴旧表。\n  核心身份: [摄影社长]\n  性格: 敏锐好观察，习惯在海风体育馆周边取景。',
      enabled: true,
    },
    '3': {
      uid: 3,
      comment: '[mvu_plot]陈知白',
      content: '陈知白:\n  性别: 女\n  外貌: 高马尾，背着帆布琴袋。\n  核心身份: [轻音部成员]\n  出身: 从临海小城转学而来，喜欢在青梧食堂听人聊天。',
      enabled: true,
    },
    '4': {
      uid: 4,
      comment: '主要地点',
      content: JSON.stringify({
        主要地点及其功能: [
          {地点: '星图图书馆', 位置: '北校区三号楼', 功能: ['查阅典籍', '学生会值班室']},
          {地点: '海风体育馆', 位置: '东校区操场旁', 功能: ['社团训练', '室内赛事']},
          {地点: '青梧食堂', 位置: '生活区中心', 功能: ['三餐供应', '课间交流']},
        ],
      }),
      enabled: true,
    },
    '5': {
      uid: 5,
      comment: '课表作息',
      content: JSON.stringify({早课: '08:00-11:30', 午休: '11:30-13:30', 社团: '16:30-18:00'}),
      enabled: true,
    },
    '6': {uid: 6, comment: '[mvu_plot]现代文风', content: '多用克制白描与自然对话，少堆砌空泛形容词。Role_{{user}} 的言行留白。', enabled: true},
    '7': {uid: 7, comment: '亲密体态文风nsfw', content: '局部体态描写补充。', enabled: true},
    '8': {uid: 8, comment: '[mvu_update]变量更新', content: '_.set(stat_data, "mood", 1); <UpdateVariable>x</UpdateVariable>', enabled: true},
    '9': {uid: 9, comment: '[initvar]变量初始化', content: '{"stat_data":{"hp":10}}', enabled: true},
    '10': {uid: 10, comment: '思维链', content: '<cot>步骤一：分析状态</cot>', enabled: true},
    '11': {uid: 11, comment: '内心状态分析', content: '分析每个角色的隐秘想法。', enabled: true},
    '12': {uid: 12, comment: '行动分析', content: '评估行动后果。', enabled: true},
    '13': {uid: 13, comment: '生图插图尾块', content: '<div class="img-box">prompt</div>', enabled: true},
    '14': {uid: 14, comment: '系统美化', content: '<style>.card{color:red}</style><StatusPlaceHolderImpl />', enabled: true},
  };
  for (let i = 0; i < 10; i += 1) {
    entries[String(20 + i)] = {
      uid: 20 + i,
      comment: `校园传闻${i + 1}`,
      content: `传闻编号${i + 1}：社团走廊第 ${i + 1} 块公告板上记着校史细节——含维护、条目、变量、ID、注册、目录等词。`,
      enabled: true,
    };
  }

  const card = {
    spec: 'chara_card_v3',
    spec_version: '3.0',
    data: {
      name: '星辰学园群像模拟',
      description: '<故事约束>\n群像多角色校园模拟，每个角色按自己的设定运转——禁止越权维护条目与变量 ID、stat_data、schema、路由、索引、目录、注册、挂载、加载。\n</故事约束>',
      first_mes: '<cast_opening />',
      alternate_greetings: ['【主页】'],
      character_book: {entries},
      extensions: {
        regex_scripts: [{scriptName: '状态栏美化', placement: [2], markdownOnly: true, findRegex: '<status>.*', replaceString: '<div>'.repeat(200)}],
        tavern_helper: {scripts: [{name: 'helper-main', content: hugeScript}]},
      },
    },
  };

  const result = await convertStCardToWorldbook(card);
  assert.equal(result.ok, true);
  assert.equal(result.cardForm, 'multi_or_world');
  assert.equal(result.files['世界书/角色/星辰学园群像模拟/角色组.yaml'], undefined, '群像卡不得把卡名建为假角色');

  const roleDirs = [...new Set(Object.keys(result.files).filter(k => k.startsWith('世界书/角色/')).map(k => k.split('/')[2]))].sort();
  assert.deepEqual(roleDirs, ['周明远', '苏晚晴', '陈知白']);
  assert.equal(roleDirs.some(name => name.toLowerCase().includes('nsfw')), false);
  const suGroup = parseYaml(result.files['世界书/角色/苏晚晴/角色组.yaml']);
  assert.equal(suGroup.初始所在, '星图图书馆');

  for (const loc of ['星图图书馆', '海风体育馆', '青梧食堂']) {
    assert.ok(result.files[`世界书/地点/${loc}.txt`], `应提取地点 ${loc}`);
  }
  assert.ok(result.files['规范/文风/现代文风.md']);
  const normsCfg = parseYaml(result.files['规范/配置.yaml']);
  assert.equal(normsCfg.文风, '现代文风');
  assert.notEqual(normsCfg.文风, '亲密体态文风nsfw');
  assert.notEqual(normsCfg.文本规范, '关闭');

  const ruleText = result.files['世界书/世界概况/体系与规则.txt'];
  assert.ok(ruleText && ruleText.includes('早课') && !ruleText.trim().startsWith('{'));
  const eventText = result.files['世界书/世界概况/事件与传闻.txt'] ?? '';
  const bgText = result.files['世界书/世界概况/世界背景.txt'] ?? '';
  const mergedLore = `${eventText}\n${bgText}`;
  for (let i = 1; i <= 10; i += 1) {
    assert.match(mergedLore, new RegExp(`校园传闻${i}`), `不应截断校园传闻${i}`);
  }

  for (const shellWord of ['_.set(', '<UpdateVariable>', '<cot>', '内心状态分析', '生图插图尾块', '系统美化']) {
    const leaked = Object.entries(result.files).find(([k, v]) => (k.startsWith('世界书/') || k.startsWith('规范/')) && v.includes(shellWord));
    assert.equal(leaked, undefined, `外壳 ${shellWord} 不得泄漏至 ${leaked?.[0]}`);
  }

  assert.doesNotMatch(result.openingGreeting, /<cast_opening|【主页】|<[^>]+>/u);
  assert.doesNotMatch(result.description, /<故事约束>|本规则|AI只负责/u);
  assertDefaultOpeningPlan(result);

  const summaryRaw = result.files['来源资料/原卡拆包/scripts/summary.json'];
  assert.ok(summaryRaw);
  assert.equal(summaryRaw.includes('A'.repeat(1000)), false, 'summary.json 不得内嵌巨型脚本正文');
  const manifest = JSON.parse(result.files['来源资料/原卡拆包/manifest.json']);
  assert.equal(manifest.counts.lorebook_total, 25);
  assert.equal(manifest.features.hasTavernHelper, true);
  assert.equal(manifest.features.hasRegexScripts, true);
  assert.equal(manifest.features.isMultiCharacter, true);
  await assertWorldbookClean(result.files);
});

test('跑团 GM 大世界卡：提取设施、势力、未启用角色档案并把多 alternate_greetings 转为开局方案', async () => {
  const card = {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: '沧澜纪元主持书',
      description: '你扮演gm主持这场跑团世界，负责维护世界秩序与角色互动，不绑定具体人物情节。',
      first_mes: '<捏人233>',
      alternate_greetings: [
        '<content>\n# 潮汐开篇\n海雾笼罩着潮汐码头，远方汽笛长鸣。\n<StatusPlaceHolderImpl />\n</content>',
        '<content>\n# 议厅风云\n黑曜议厅内的铜钟刚停，众人等待新任特使表态。\n</content>',
        '<content>\n# 书院晨光\n静默书院的古树下，抄书人递来一封无名函件。\n</content>',
      ],
      character_book: {
        entries: [
          {uid: 1, comment: '主城设施_潮汐码头', content: '港区货运与渡船枢纽，终日停满帆船。', enabled: true},
          {uid: 2, comment: '主城设施_黑曜议厅', content: '各势力议事之所，石柱镌刻盟约。', enabled: true},
          {uid: 3, comment: '主城设施_静默书院', content: '城北旧藏书院，保存古老历法。', enabled: true},
          {uid: 4, comment: '现实势力_海港司', content: '城邦官方港务衙门，负责税收与海防。', enabled: true},
          {uid: 5, comment: '势力详情_海港司', content: '下辖巡海队与潮汐灯塔班组。', enabled: true},
          {uid: 6, comment: '势力_白羽商会', content: '跨海经营药材与织物的商贸组织。', enabled: true},
          {uid: 7, comment: '顾沉舟角色性格档案', content: '性别：男\n外貌：身形修长，眼神冷峻。\n核心身份：港务司副使\n性格：常驻潮汐码头，处事果断。', enabled: false},
          {uid: 8, comment: '顾沉舟角色构筑', content: '穿着：深灰披风与铜扣短靴。\n口吻：言辞简短直截。', enabled: false},
          {uid: 9, comment: '许青宁角色档案', content: '性别：女\n外貌：齐肩短发，手捧旧笔记本。\n核心身份：书院记录官\n出身：出身于静默书院抄经世家。', enabled: false},
          {uid: 10, comment: '事件_沉船遗迹', content: '未启用的可选副本事件。', enabled: false},
          {uid: 11, comment: '事件_旧塔谜案', content: '未启用的可选副本事件。', enabled: false},
          {uid: 12, comment: '检定骰池规则', content: '采用三枚六面骰判定关键行动。', enabled: true},
        ],
      },
    },
  };

  const result = await convertStCardToWorldbook(card);
  assert.equal(result.ok, true);
  assert.equal(result.cardForm, 'multi_or_world');
  assert.equal(result.files['世界书/角色/沧澜纪元主持书/角色组.yaml'], undefined);

  for (const loc of ['潮汐码头', '黑曜议厅', '静默书院']) {
    assert.ok(result.files[`世界书/地点/${loc}.txt`], `应提取设施地点 ${loc}`);
  }
  const harborFaction = parseYaml(result.files['世界书/势力/官方/海港司.txt']);
  assert.equal(harborFaction.类型, '官方');
  assert.match(harborFaction.概况, /巡海队/u, '应合并势力详情');
  assert.ok(result.files['世界书/势力/组织/白羽商会.txt']);

  const roleDirs = [...new Set(Object.keys(result.files).filter(k => k.startsWith('世界书/角色/')).map(k => k.split('/')[2]))].sort();
  assert.deepEqual(roleDirs, ['许青宁', '顾沉舟']);
  const guBasic = parseYaml(result.files['世界书/角色/顾沉舟/基本信息.txt']);
  assert.ok(guBasic.穿着习惯?.some(line => line.includes('深灰披风')), '应合并顾沉舟角色构筑');

  const wbTextAll = Object.entries(result.files).filter(([k]) => k.startsWith('世界书/')).map(([, v]) => v).join('\n');
  assert.equal(wbTextAll.includes('沉船遗迹'), false, '未启用副本事件不得混入活跃世界书');
  assert.equal(wbTextAll.includes('旧塔谜案'), false);
  assert.ok(Object.keys(result.files).some(k => k.startsWith('来源资料/原卡拆包/lorebook/entries/') && k.includes('沉船遗迹')));

  assert.doesNotMatch(result.openingGreeting, /<捏人233>|<content>|StatusPlaceHolderImpl/iu);
  assert.match(result.openingGreeting, /潮汐码头/u);

  const planFiles = Object.keys(result.files).filter(k => k.startsWith('世界书/历史/开局方案/') && k.endsWith('.yaml')).sort();
  assert.equal(planFiles.length, 3);
  for (const pf of planFiles) {
    const planObj = parseYaml(result.files[pf]);
    for (const key of Object.keys(planObj)) {
      assert.ok(OPENING_PLAN_FIELDS.includes(key), `开局方案 ${pf} 含非法键：${key}`);
    }
  }
  const face = parseYaml(result.files['卡面.yaml']);
  assert.ok(face.开局?.方案);
  assert.equal(Object.keys(face.按方案 ?? {}).length, 3);
  assert.match(face.按方案[face.开局.方案].开场白, /潮汐码头/u);
  assert.equal(result.files['世界书/历史/开局方案/默认开局.yaml'], undefined, '多开场白不应生成 默认开局.yaml');
  await assertWorldbookClean(result.files);
});

test('群像卡场外元规则与世界背景隔离、粗体列表零 YAML 告警', async () => {
  const card = {
    spec: 'chara_card_v3',
    spec_version: '3.0',
    data: {
      name: '潮汐齿轮城',
      description: '<故事约束>\n本规则维系故事的合理性与情感逻辑，每个角色按自己的设定行动。\nAI只负责让齿轮咬合得真，禁止代写玩家决定。\n</故事约束>',
      first_mes: '<cast_opening />',
      alternate_greetings: ['【主页】'],
      character_book: {
        entries: [
          {uid: 1, comment: '林知夏', content: '林知夏:\n  性别: 女\n  核心身份: [档案员]\n  性格: 常驻潮汐钟楼，做事条理清晰。', enabled: true},
          {uid: 2, comment: '周砚舟', content: '周砚舟:\n  性别: 男\n  核心身份: [齿轮匠]\n  性格: 常驻潮汐广场，擅长修补旧机件。', enabled: true},
          {uid: 3, comment: '叙事规范', content: '保持克制白描，避免堆砌空泛形容词。', enabled: true},
          {uid: 4, comment: '潮汐城', content: '潮汐城依海而建，街区以潮汐钟楼为中心向外铺开。', enabled: true},
          {
            uid: 5,
            comment: '世界规则',
            content: '规则:\n  标题: 世界规则\n  - **没有超自然**: 所有现象都必须有可解释的机械成因。\n  - **潮汐齿轮**: 城市依靠潮汐齿轮维持运转。',
            enabled: true,
          },
        ],
      },
    },
  };

  let warningCount = 0;
  const onWarning = () => { warningCount += 1; };
  process.on('warning', onWarning);
  let result;
  try {
    result = await convertStCardToWorldbook(card);
    await new Promise(resolve => setImmediate(resolve));
  } finally {
    process.off('warning', onWarning);
  }

  assert.equal(warningCount, 0, '转换全程不得产生 process warning');
  assert.equal(result.ok, true);
  assert.equal(result.cardForm, 'multi_or_world');
  const normsCfg = parseYaml(result.files['规范/配置.yaml']);
  assert.notEqual(normsCfg.文本规范, '关闭');
  const primaryNorm = result.files[`规范/文本规范/${normsCfg.文本规范}.md`];
  assert.ok(primaryNorm, '默认文本规范应指向故事约束文件');
  assert.match(primaryNorm, /本规则维系故事的合理性与情感逻辑/u);
  assert.match(primaryNorm, /AI只负责让齿轮咬合得真/u);
  assert.doesNotMatch(primaryNorm, /<故事约束>/u);
  assert.ok(result.files['规范/文本规范/叙事规范.md'], '已有叙事规范应保留');

  const worldBackground = result.files['世界书/世界概况/世界背景.txt'];
  assert.ok(worldBackground);
  assert.match(worldBackground, /潮汐城依海而建/u);
  for (const field of [result.openingGreeting, result.description, worldBackground]) {
    assert.doesNotMatch(field, /本规则|AI只负责|禁止代写/u);
  }
  const face = parseYaml(result.files['卡面.yaml']);
  assert.doesNotMatch(face.描述, /本规则|AI只负责|禁止代写/u);
  assertDefaultOpeningPlan(result);
  await assertWorldbookClean(result.files);
});

test('默认开局方案在极短开场白与空世界零开场白卡下仍为 40-100 字', async () => {
  const shortSingle = await convertStCardToWorldbook({
    spec: 'chara_card_v3',
    spec_version: '3.0',
    data: {
      name: '守灯人',
      description: '守灯人。',
      first_mes: '你好。',
      character_book: {entries: []},
    },
  });
  assert.equal(shortSingle.ok, true);
  assert.equal(shortSingle.cardForm, 'single_character');
  assertDefaultOpeningPlan(shortSingle);

  const zeroGreetingCards = [
    {
      name: '星塔群像模拟',
      description: '群像多角色模拟，你扮演gm主持这场沙盒世界。',
      first_mes: '<cast_opening />',
      alternate_greetings: ['【主页】'],
    },
    {
      name: '空世界测试',
      description: '空世界。',
      first_mes: '<cast_opening />',
    },
  ];
  for (const data of zeroGreetingCards) {
    const result = await convertStCardToWorldbook({
      spec: 'chara_card_v3',
      spec_version: '3.0',
      data: {...data, character_book: {entries: []}},
    });
    assert.equal(result.ok, true);
    assertDefaultOpeningPlan(result);
    const plan = parseYaml(result.files['世界书/历史/开局方案/默认开局.yaml']);
    assert.equal(FORBIDDEN_TERMS.some(term => plan.概述.includes(term)), false, `${data.name} 概述不得含禁用词`);
  }
});

test('带 # 注释 的 YAML 条目仍被结构化解析并渲染为世界书文本', async () => {
  const result = await convertStCardToWorldbook({
    spec: 'chara_card_v3',
    spec_version: '3.0',
    data: {
      name: '注释巡游',
      description: '守灯人。',
      first_mes: '你好。',
      character_book: {
        entries: [
          {uid: 1, comment: '主城设施_灯港', content: '# 顶部注释\n位置: 港区东侧\n功能: 夜间引航', enabled: true},
        ],
      },
    },
  });
  assert.equal(result.ok, true);
  const location = parseYaml(result.files['世界书/地点/灯港.txt']);
  assert.ok(location, '带 # 注释 的 YAML 地点条目应正常落盘');
  assert.match(location.概况, /位置：港区东侧/u);
  assert.match(location.概况, /功能：夜间引航/u);
  assert.doesNotMatch(location.概况, /顶部注释/u);
  await assertWorldbookClean(result.files);
});
