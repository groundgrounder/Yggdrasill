import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createMemFs, memPath} from '../adapter/memfs.mjs';
import {checkWorldbookCore} from '../checker/core.mjs';
import {
  convertStCardToWorldbook,
  formatYggIssues,
  planWorkspaceCardImport,
} from '../core/pure.mjs';
import {parseYaml} from '../core/yaml.mjs';

function applyPlan(existingFiles, plan) {
  const next = {...existingFiles};
  for (const rel of plan.deletes ?? []) delete next[rel];
  for (const [rel, content] of Object.entries(plan.writes ?? {})) next[rel] = content;
  return next;
}

async function assertWorldbookClean(files, label) {
  const store = Object.fromEntries(Object.entries(files).map(([k, v]) => [`/项目/${k}`, v]));
  const res = await checkWorldbookCore('/项目/世界书', {
    fs: createMemFs(store),
    path: memPath,
    sampling: true,
    checkBasemapFiles: false,
  });
  assert.deepEqual(res.errors, [], `${label} 世界书静态检查应为 0 错误：${formatYggIssues(res.errors)}`);
}

async function buildBaseAndIncoming() {
  const baseCard = {
    spec: 'chara_card_v3',
    spec_version: '3.0',
    data: {
      name: '旧港学园',
      description: '旧港学园群像模拟，多角色各自按设定运转。',
      first_mes: '<content>\n# 开局1\n清晨海风吹过星图图书馆前的石阶，旧港学园钟声初响。\n</content>',
      alternate_greetings: [
        '<content>\n# 港务值班\n海港司的灯笼在雾中微明，码头等待第一班船。\n</content>',
      ],
      character_book: {
        entries: [
          {
            uid: 1,
            comment: '[mvu_plot]苏晚晴',
            content: '苏晚晴:\n  性别: 女\n  核心身份: [学生会长]\n  性格: 原版苏晚晴常驻星图图书馆处理会务。',
            enabled: true,
          },
          {
            uid: 2,
            comment: '[mvu_plot]林旧舟',
            content: '林旧舟:\n  性别: 男\n  核心身份: [旧港摆渡人]\n  出身: 长期留守旧港码头。',
            enabled: true,
          },
          {
            uid: 3,
            comment: '主要地点',
            content: JSON.stringify({
              主要地点: [
                {地点: '星图图书馆', 位置: '北坡三号楼', 功能: '原版旧港典籍馆。'},
              ],
            }),
            enabled: true,
          },
          {
            uid: 4,
            comment: '势力_海港司',
            content: '旧版官方海港司，负责北港航运审核。',
            enabled: true,
          },
          {
            uid: 5,
            comment: '校园地理',
            content: '旧版校园地理概况，北坡有星图图书馆。',
            enabled: true,
          },
          {
            uid: 6,
            comment: '旧港历法补充',
            content: '旧版独有的潮汐历法笔记，不可被覆盖丢弃。',
            enabled: true,
          },
          {
            uid: 7,
            comment: '[mvu_plot]现代文风',
            content: '原版现代文风，以克制白描为主。',
            enabled: true,
          },
        ],
      },
    },
  };
  const baseUnpacked = await convertStCardToWorldbook(baseCard, {nowIso: '2026-12-30T00:00:00.000Z'});
  const existingFiles = {...baseUnpacked.files};
  // 确认基础作品自身处于 官方/海港司.txt 且 规范/配置.yaml 可区分
  assert.ok(existingFiles['世界书/势力/官方/海港司.txt'], '基线势力应位于 官方/海港司.txt');
  assert.ok(existingFiles['来源资料/原卡拆包/manifest.json']);
  await assertWorldbookClean(existingFiles, '基线');

  const incomingCard = {
    spec: 'chara_card_v3',
    spec_version: '3.0',
    data: {
      name: '海雾新篇',
      description: '海雾新篇群像模拟，多角色按各自背景推进。',
      first_mes: '<content>\n# 开局1\n新卡开局一：星图图书馆廊下飘着细雨。\n</content>',
      alternate_greetings: [
        '<content>\n# 东区钟楼\n新卡独有开局二：东区钟楼刚敲响七下。\n</content>',
      ],
      character_book: {
        entries: [
          {
            uid: 10,
            comment: '[mvu_plot]苏晚晴',
            content: '苏晚晴:\n  性别: 女\n  核心身份: [天文社长]\n  性格: 新版苏晚晴常驻星图图书馆观星。',
            enabled: true,
          },
          {
            uid: 11,
            comment: '[mvu_plot]周明远',
            content: '周明远:\n  性别: 男\n  核心身份: [摄影社长]\n  性格: 新版周明远常驻观潮长廊取景。',
            enabled: true,
          },
          {
            uid: 12,
            comment: '主要地点',
            content: JSON.stringify({
              主要地点: [
                {地点: '星图图书馆', 位置: '南区高地', 功能: '新版天文星图馆。'},
                {地点: '观潮长廊', 位置: '东岸礁石', 功能: '观海摄影长廊。'},
              ],
            }),
            enabled: true,
          },
          {
            uid: 13,
            comment: '势力_海港司',
            content: '新版商会组织海港司，协调远洋货队。',
            enabled: true,
          },
          {
            uid: 14,
            comment: '校园地理',
            content: '新版校园地理概况，南区高地建有新馆。',
            enabled: true,
          },
          {
            uid: 15,
            comment: '东岸风物',
            content: '新版新增的东岸礁石风物。',
            enabled: true,
          },
          {
            uid: 16,
            comment: '[mvu_plot]现代文风',
            content: '新版现代文风，强化景物纵深。',
            enabled: true,
          },
        ],
      },
    },
  };
  const incomingUnpacked = await convertStCardToWorldbook(incomingCard, {nowIso: '2026-12-30T01:00:00.000Z'});
  assert.ok(incomingUnpacked.files['世界书/势力/组织/海港司.txt'], '新卡势力应位于 组织/海港司.txt 以验证跨分类冲突');
  return {existingFiles, incomingUnpacked};
}

test('空目标允许 direct 直落，非空或有存档拒绝 direct', async () => {
  const {existingFiles, incomingUnpacked} = await buildBaseAndIncoming();
  const emptyPreview = planWorkspaceCardImport({
    existingFiles: {},
    unpacked: incomingUnpacked,
    mode: 'preview',
    saveCount: 0,
  });
  assert.equal(emptyPreview.isEmptyTarget, true);
  assert.equal(emptyPreview.conflicts.total, 0);

  const directPlan = planWorkspaceCardImport({
    existingFiles: {},
    unpacked: incomingUnpacked,
    mode: 'direct',
    saveCount: 0,
  });
  assert.equal(directPlan.stats.writtenCount, Object.keys(incomingUnpacked.files).length);

  const saveOnlyPreview = planWorkspaceCardImport({
    existingFiles: {},
    unpacked: incomingUnpacked,
    mode: 'preview',
    saveCount: 1,
  });
  assert.equal(saveOnlyPreview.isEmptyTarget, false);
  assert.throws(() => planWorkspaceCardImport({
    existingFiles,
    unpacked: incomingUnpacked,
    mode: 'direct',
    saveCount: 0,
  }), /拒绝直接覆盖/u);
});

test('preview 准确检出 4 类同名冲突与跨子分类同 ID 势力冲突', async () => {
  const {existingFiles, incomingUnpacked} = await buildBaseAndIncoming();
  const preview = planWorkspaceCardImport({
    existingFiles,
    existingSourcePaths: ['来源资料/原卡拆包/manifest.json'],
    unpacked: incomingUnpacked,
    mode: 'preview',
    saveCount: 2,
  });

  assert.equal(preview.ok, true);
  assert.equal(preview.isEmptyTarget, false);
  assert.deepEqual(preview.writes, {});
  assert.deepEqual(preview.deletes, []);
  assert.deepEqual(preview.conflicts.roles, ['苏晚晴']);
  assert.ok(preview.conflicts.entries.includes('地点：星图图书馆'));
  assert.ok(preview.conflicts.entries.includes('势力：海港司'));
  assert.ok(preview.conflicts.settings.includes('世界背景：校园地理'));
  assert.ok(preview.conflicts.settings.includes('世界背景：核心设定'));
  assert.ok(preview.conflicts.settings.includes('开局方案：开局1'));
  assert.ok(preview.conflicts.presets.includes('文风：现代文风'));
  assert.equal(preview.conflicts.total, 7);
  assert.equal(preview.archivePrefix, '来源资料/原卡拆包-海雾新篇');
});

test('merge_skip 保留原作品核心与同名项，写入增量并隔离新底稿且 0 错误', async () => {
  const {existingFiles, incomingUnpacked} = await buildBaseAndIncoming();
  const plan = planWorkspaceCardImport({
    existingFiles,
    existingSourcePaths: Object.keys(existingFiles).filter(k => k.startsWith('来源资料/')),
    unpacked: incomingUnpacked,
    mode: 'merge_skip',
    saveCount: 1,
  });
  const merged = applyPlan(existingFiles, plan);

  assert.equal(merged['世界书/角色/苏晚晴/角色组.yaml'], existingFiles['世界书/角色/苏晚晴/角色组.yaml']);
  assert.match(merged['世界书/角色/苏晚晴/档案/苏晚晴·初遇期/角色印象.txt'], /原版苏晚晴/u);
  assert.ok(merged['世界书/角色/周明远/角色组.yaml']);
  assert.equal(merged['世界书/地点/星图图书馆.txt'], existingFiles['世界书/地点/星图图书馆.txt']);
  assert.ok(merged['世界书/地点/观潮长廊.txt']);
  assert.equal(merged['世界书/势力/官方/海港司.txt'], existingFiles['世界书/势力/官方/海港司.txt']);
  assert.equal(merged['世界书/势力/组织/海港司.txt'], undefined);
  assert.equal(merged['规范/配置.yaml'], existingFiles['规范/配置.yaml']);
  assert.equal(merged['规范/文风/现代文风.md'], existingFiles['规范/文风/现代文风.md']);
  assert.equal(merged['来源资料/原卡拆包/manifest.json'], existingFiles['来源资料/原卡拆包/manifest.json']);
  assert.ok(merged['来源资料/原卡拆包-海雾新篇/manifest.json']);

  const bg = parseYaml(merged['世界书/世界概况/世界背景.txt']);
  assert.match(bg.校园地理, /旧版校园地理/u);
  assert.match(bg.旧港历法补充, /旧版独有/u);
  assert.match(bg.东岸风物, /新版新增/u);

  const face = parseYaml(merged['卡面.yaml']);
  assert.equal(face.名称, '旧港学园');
  assert.ok(face.按方案?.东区钟楼, '应向 按方案 补充新开局方案开场白');
  assert.match(face.按方案.开局1.开场白, /旧港学园/u);
  assert.ok(plan.stats.skippedCount >= 6);

  await assertWorldbookClean(merged, 'merge_skip');
});

test('merge_rename 后缀共存并同步改写角色档案与 ID 引用且 0 错误', async () => {
  const {existingFiles, incomingUnpacked} = await buildBaseAndIncoming();
  const plan = planWorkspaceCardImport({
    existingFiles,
    unpacked: incomingUnpacked,
    mode: 'merge_rename',
    saveCount: 1,
  });
  const merged = applyPlan(existingFiles, plan);

  assert.match(merged['世界书/角色/苏晚晴/档案/苏晚晴·初遇期/角色印象.txt'], /原版苏晚晴/u);
  assert.ok(merged['世界书/角色/苏晚晴2/角色组.yaml']);
  const renamedGroup = parseYaml(merged['世界书/角色/苏晚晴2/角色组.yaml']);
  assert.equal(renamedGroup.初始所在, '星图图书馆2');
  const renamedProfileId = renamedGroup.档案[0].档案ID;
  assert.ok(renamedProfileId.startsWith('苏晚晴2·'));
  assert.match(merged[`世界书/角色/苏晚晴2/档案/${renamedProfileId}/角色印象.txt`], /新版苏晚晴/u);

  assert.ok(merged['世界书/地点/星图图书馆.txt']);
  assert.ok(merged['世界书/地点/星图图书馆2.txt']);
  assert.equal(parseYaml(merged['世界书/地点/星图图书馆2.txt']).地点ID, '星图图书馆2');
  assert.ok(merged['世界书/势力/官方/海港司.txt']);
  assert.ok(merged['世界书/势力/组织/海港司2.txt']);
  assert.equal(parseYaml(merged['世界书/势力/组织/海港司2.txt']).势力ID, '海港司2');

  const bg = parseYaml(merged['世界书/世界概况/世界背景.txt']);
  assert.match(bg.校园地理, /旧版校园地理/u);
  const altGeoKey = Object.keys(bg).find(k => k.startsWith('校园地理') && k !== '校园地理');
  assert.ok(altGeoKey && /新版校园地理/u.test(bg[altGeoKey]));

  assert.ok(merged['规范/文风/现代文风.md']);
  assert.ok(merged['规范/文风/现代文风-2.md']);
  assert.match(merged['规范/文风/现代文风-2.md'], /强化景物纵深/u);
  assert.ok(merged['来源资料/原卡拆包/manifest.json']);
  assert.ok(merged['来源资料/原卡拆包-海雾新篇/manifest.json']);
  assert.ok(plan.stats.renamedCount >= 6);

  await assertWorldbookClean(merged, 'merge_rename');
});

test('overwrite 覆盖同名项、清理跨分类旧势力与旧分期档案并保留非冲突项且 0 错误', async () => {
  const {existingFiles, incomingUnpacked} = await buildBaseAndIncoming();
  // 在现有苏晚晴下添加一个旧版专属分期档案文件，确认 overwrite 会列入 deletes 清理
  existingFiles['世界书/角色/苏晚晴/档案/苏晚晴·旧期/角色印象.txt'] = '核心身份: [旧期]\n';
  existingFiles['世界书/角色/苏晚晴/角色组.yaml'] = existingFiles['世界书/角色/苏晚晴/角色组.yaml']
    .replace('档案:', '档案:\n  - 档案ID: 苏晚晴·旧期\n    默认: false');

  const plan = planWorkspaceCardImport({
    existingFiles,
    unpacked: incomingUnpacked,
    mode: 'overwrite',
    saveCount: 1,
  });
  assert.ok(plan.deletes.includes('世界书/势力/官方/海港司.txt'));
  assert.ok(plan.deletes.includes('世界书/角色/苏晚晴/档案/苏晚晴·旧期/角色印象.txt'));

  const merged = applyPlan(existingFiles, plan);
  assert.equal(merged['世界书/势力/官方/海港司.txt'], undefined);
  assert.ok(merged['世界书/势力/组织/海港司.txt']);
  assert.equal(merged['世界书/角色/苏晚晴/档案/苏晚晴·旧期/角色印象.txt'], undefined);
  assert.match(merged['世界书/角色/苏晚晴/档案/苏晚晴·初遇期/角色印象.txt'], /新版苏晚晴/u);
  assert.ok(merged['世界书/角色/林旧舟/角色组.yaml'], '非冲突角色应保留');

  const bg = parseYaml(merged['世界书/世界概况/世界背景.txt']);
  assert.match(bg.校园地理, /新版校园地理/u);
  assert.match(bg.旧港历法补充, /旧版独有/u, '未冲突世界背景键应保留');
  assert.match(bg.东岸风物, /新版新增/u);
  assert.ok(merged['来源资料/原卡拆包/manifest.json']);
  assert.ok(merged['来源资料/原卡拆包-海雾新篇/manifest.json']);

  await assertWorldbookClean(merged, 'overwrite');
});

test('并入非空作品时忽略单条合成 默认开局.yaml 且不产生虚假冲突', async () => {
  const {existingFiles} = await buildBaseAndIncoming();
  const singleCard = {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
      name: '单人旅者',
      description: '一位路过北港的抄写员。',
      first_mes: '雨点敲在船篷上，他合上笔记抬头看向你。',
    },
  };
  const singleUnpacked = await convertStCardToWorldbook(singleCard, {nowIso: '2026-12-30T02:00:00.000Z'});
  assert.ok(singleUnpacked.files['世界书/历史/开局方案/默认开局.yaml']);

  const preview = planWorkspaceCardImport({
    existingFiles,
    unpacked: singleUnpacked,
    mode: 'preview',
    saveCount: 0,
  });
  assert.equal(preview.conflicts.settings.includes('开局方案：默认开局'), false);
  assert.equal(preview.incoming.settings.includes('开局方案：默认开局'), false);

  const skipPlan = planWorkspaceCardImport({
    existingFiles,
    unpacked: singleUnpacked,
    mode: 'merge_skip',
    saveCount: 0,
  });
  assert.equal(skipPlan.writes['世界书/历史/开局方案/默认开局.yaml'], undefined);
  const renamePlan = planWorkspaceCardImport({
    existingFiles,
    unpacked: singleUnpacked,
    mode: 'merge_rename',
    saveCount: 0,
  });
  assert.equal(renamePlan.writes['世界书/历史/开局方案/默认开局.yaml'], undefined);
  await assertWorldbookClean(applyPlan(existingFiles, skipPlan), 'single_skip');
  await assertWorldbookClean(applyPlan(existingFiles, renamePlan), 'single_rename');
});
