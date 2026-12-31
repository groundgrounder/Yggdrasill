import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {compileWorldbook} from '../core/catalog.mjs';
import {
  groupDisplayName, hasGroupBasicInfo, mergeBasicInfo,
  resolveEffectiveBasicInfo, resolveEffectiveInitialAbility, resolveEffectiveProfile,
} from '../core/profiles.mjs';
import {createProtocol} from '../core/protocol.mjs';
import {createRouter, loadRouter, route} from '../core/router.mjs';
import {formatWorldbook, recognizeWorldbookFile} from '../core/format.mjs';
import {buildReferenceIndex, traceCatalog} from '../core/references.mjs';
import {migrateWorldbookProfiles} from '../core/migrate.mjs';
import {parseYaml, stringifyYaml} from '../core/yaml.mjs';
import {checkWorldbook} from '../checker/index.mjs';
import {runCli} from '../cli/ygg.mjs';
import {createView} from '../adapter/view.mjs';
import {createWorldTreeView} from '../adapter/tree-view.mjs';
import {createBookkeeper} from '../adapter/bookkeeper.mjs';

const REPO = path.resolve(import.meta.dirname, '..');
const FOG_ROOT = path.join(REPO, 'test', 'fixtures', '雾港', '世界书');
const SANGUO_ROOT = path.join(REPO, 'examples', 'three-kingdoms', 'worldbook');

async function copyWorldbook(t, source) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-prof-01-'));
  t.after(async () => { await fs.rm(dir, {recursive: true, force: true}); });
  const target = path.join(dir, '世界书');
  await fs.cp(source, target, {recursive: true});
  for (const mapDirName of ['maps', '地图']) {
    const mapsSource = path.join(path.dirname(source), mapDirName);
    try {
      if ((await fs.lstat(mapsSource)).isDirectory()) {
        await fs.cp(mapsSource, path.join(dir, mapDirName), {recursive: true});
      }
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  }
  return target;
}

async function runCliCapture(args, cwd = REPO) {
  let out = '', err = '';
  const code = await runCli(args, {
    cwd,
    stdout: {write(chunk) { out += String(chunk); }},
    stderr: {write(chunk) { err += String(chunk); }},
  });
  return {code, out, err};
}

async function snapshotDir(root) {
  const entries = [];
  async function walk(rel) {
    const children = await fs.readdir(path.join(root, ...rel), {withFileTypes: true});
    children.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const child of children) {
      const next = [...rel, child.name];
      if (child.isDirectory()) await walk(next);
      else if (child.isFile()) {
        entries.push([next.join('/'), await fs.readFile(path.join(root, ...next), 'utf8')]);
      }
    }
  }
  await walk([]);
  return entries;
}

test('YG-PROF-01-A2-1：两层基本信息合并规则、空列表清空、技能补充按ID合并与辅助函数', () => {
  const decl = {
    textRules: {
      档案追加字段: {
        基本信息: {
          惯用手: {形态: '文本'},
          标签列表: {形态: '短语列表'},
          扩展体征: {子字段: {疤痕: {形态: '文本'}, 印记: {形态: '短语列表'}}},
        },
      },
    },
  };
  const base = {
    姓名: '林澜',
    称号: ['灯塔学徒', '北湾少年'],
    性别: '男',
    出生年: '潮历058年',
    种族: '人类',
    出身: '雾港工匠家庭。',
    稳定体貌: {
      发色发型: '灰黑短发。',
      瞳色: '深灰色。',
      体型: '偏瘦。',
      特征: ['左眉尾浅痕'],
    },
    穿着习惯: ['深色粗布外衣。'],
    能力特征: {
      特征: ['低照度辨灯号。'],
      技能补充: [
        {技能ID: '雾中视·辨影', 个体表现: ['基线表现'], 个体限制: ['强光后歇息']},
        {技能ID: '灯语·长短号', 个体表现: ['节拍稳']},
      ],
    },
    惯用手: '右手。',
    标签列表: ['雾港出身'],
    扩展体征: {疤痕: '左手虎口', 印记: ['铜环印']},
  };
  const delta = {
    称号: [], // 可选列表写 [] → 清空并删键
    穿着习惯: ['厚防水风衣。'], // 普通列表整表替换
    稳定体貌: {
      体型: '肩背宽厚。', // 嵌套标量覆写，其余子字段保留
      特征: [], // 嵌套可选列表写 [] → 清空并删键
    },
    能力特征: {
      特征: [], // 必填列表写 [] → 保留 []
      技能补充: [
        {技能ID: '雾中视·辨影', 个体表现: ['覆写表现']}, // 同 技能ID 整项替换
        {技能ID: '修船·补缝', 个体表现: ['新增技能补充']}, // 新 技能ID 追加在后
      ],
    },
    标签列表: [], // 可选追加列表写 [] → 清空并删键
    扩展体征: {印记: []}, // 嵌套追加可选列表清空
  };

  const merged = mergeBasicInfo(base, delta, decl);
  assert.equal(merged.姓名, '林澜');
  assert.equal('称号' in merged, false, '可选列表写 [] 应从合并结果删去该键');
  assert.deepEqual(merged.穿着习惯, ['厚防水风衣。']);
  assert.deepEqual(merged.稳定体貌, {发色发型: '灰黑短发。', 瞳色: '深灰色。', 体型: '肩背宽厚。'});
  assert.deepEqual(merged.能力特征.特征, [], '必填能力特征.特征写 [] 应保留 []');
  assert.deepEqual(merged.能力特征.技能补充, [
    {技能ID: '雾中视·辨影', 个体表现: ['覆写表现']},
    {技能ID: '灯语·长短号', 个体表现: ['节拍稳']},
    {技能ID: '修船·补缝', 个体表现: ['新增技能补充']},
  ]);
  assert.equal(merged.惯用手, '右手。');
  assert.equal('标签列表' in merged, false);
  assert.deepEqual(merged.扩展体征, {疤痕: '左手虎口'});

  // 技能补充写 [] 清空基线全部技能补充
  const clearedSkills = mergeBasicInfo(base, {能力特征: {技能补充: []}}, decl);
  assert.deepEqual(clearedSkills.能力特征.技能补充, []);
  assert.deepEqual(clearedSkills.能力特征.特征, ['低照度辨灯号。']);

  // 旧模式（无 base）与无增量（无 delta）
  assert.deepEqual(mergeBasicInfo(null, {姓名: '旧模式'}, decl), {姓名: '旧模式'});
  assert.deepEqual(mergeBasicInfo(base, null, decl), base);

  // hasGroupBasicInfo / resolveEffectiveProfile / groupDisplayName
  const group = {
    id: '灯塔学徒',
    基本信息文件: '角色/灯塔学徒/基本信息.txt',
    基本信息: base,
    内容: {
      显示名: '灯塔学徒',
      版本: [{版本ID: '林澜', 显示名: '林澜'}, {版本ID: '林汐', 显示名: '林汐'}],
    },
    档案: [
      {id: '林澜·少年期', 基本信息: null, 角色印象: {核心身份: ['少年']}},
      {id: '林澜·学徒期', 基本信息: delta, 角色印象: {核心身份: ['学徒']}},
    ],
  };
  assert.equal(hasGroupBasicInfo(group), true);
  assert.equal(hasGroupBasicInfo({id: '旧组', 基本信息文件: null}), false);
  const p1 = resolveEffectiveProfile(group, '林澜·少年期', decl);
  assert.equal(p1.组级模式, true);
  assert.equal(p1.分期覆写, false);
  assert.deepEqual(p1.基本信息, base);
  const p2 = resolveEffectiveProfile(group, '林澜·学徒期', decl);
  assert.equal(p2.分期覆写, true);
  assert.equal(p2.基本信息.稳定体貌.体型, '肩背宽厚。');
  assert.equal(resolveEffectiveBasicInfo(group, '不存在', decl), null);
  assert.equal(groupDisplayName(group, {开局: {角色组: {灯塔学徒: {版本ID: '林汐'}}}}), '林汐');
  assert.equal(groupDisplayName(group, {}), '灯塔学徒');
  assert.equal(groupDisplayName({id: '无名', 内容: {}}, {}), '无名');
});

test('YG-PROF-01-A2-2：消费端全走合并态（router、adapter/view 年龄与 adapter/tree-view 图鉴）', async t => {
  const root = await copyWorldbook(t, FOG_ROOT);
  // 将白棠改造为两层模式：组级放公共基本信息（含出生年），少女期无增量，商会期仅覆写穿着习惯与称号
  const girlFile = path.join(root, '角色', '白棠', '档案', '白棠·少女期', '基本信息.txt');
  const guildFile = path.join(root, '角色', '白棠', '档案', '白棠·商会期', '基本信息.txt');
  const girlBasic = parseYaml(await fs.readFile(girlFile, 'utf8'));
  const guildBasic = parseYaml(await fs.readFile(guildFile, 'utf8'));
  const groupBasic = {...girlBasic, 出生年: '潮历056年'};
  await fs.writeFile(path.join(root, '角色', '白棠', '基本信息.txt'), stringifyYaml(groupBasic), 'utf8');
  await fs.unlink(girlFile);
  await fs.writeFile(guildFile, stringifyYaml({
    称号: guildBasic.称号,
    穿着习惯: guildBasic.穿着习惯,
    能力特征: {特征: guildBasic.能力特征.特征},
  }), 'utf8');

  const {protocol, router} = await loadRouter(root, {fs, path});
  const baseState = protocol.seal({开局时间: '潮历071年04月01日'});
  const s1 = protocol.confirmInitialization(baseState, '白棠').state;
  const s2 = protocol.writeScene(s1, {当前地点: {地标: '灯塔', 场景: '值守室'}, 在场: {白棠: true}}).state;

  // 1) router 输出完整合并态基本信息与准确年龄
  const routed = route(router, s2, []);
  const baiInContext = routed.context.在场角色.find(item => item.角色组ID === '白棠');
  assert.ok(baiInContext, '白棠应在场');
  assert.equal(baiInContext.档案.基本信息.姓名, girlBasic.姓名);
  assert.equal(baiInContext.档案.基本信息.出生年, '潮历056年');
  assert.equal(baiInContext.年龄, 15);

  // 2) adapter/view ageOf() 从组级合并态正确计算年龄
  const keeper = createBookkeeper({protocol, catalog: router.catalog, decl: router.decl});
  const view = createView({protocol, catalog: router.catalog, decl: router.decl, keeper});
  const panels = view.player(s2);
  const baiCard = panels.find(sec => sec.标题 === '白棠');
  assert.ok(baiCard, '本局面板应含白棠卡片');
  assert.ok(baiCard.标记.some(tag => /^\d+ 岁$/u.test(tag)), `白棠应显示准确年龄，实得：${JSON.stringify(baiCard.标记)}`);

  // 3) adapter/tree-view 图鉴全貌与迷雾模式均展示完整合并态而非增量残片
  const treeView = createWorldTreeView({protocol, catalog: router.catalog, decl: router.decl});
  const fogSnap = treeView.snapshot(s2, {revealAll: false});
  const fogBai = fogSnap.角色图鉴.角色组.find(item => item.角色组ID === '白棠');
  assert.ok(fogBai, '已登场白棠在迷雾模式可见');
  assert.equal(fogBai.档案.length, 1, '迷雾模式仅展示当前生效的 1 份档案');
  assert.equal(fogBai.档案[0].基本信息.姓名, girlBasic.姓名);
  assert.match(fogBai.档案[0].基本信息文本, /姓名:\s*白棠/);

  const fullSnap = treeView.snapshot(s2, {revealAll: true});
  const fullBai = fullSnap.角色图鉴.角色组.find(item => item.角色组ID === '白棠');
  const fullGuild = fullBai.档案.find(item => item.档案ID === '白棠·商会期');
  assert.equal(fullGuild.基本信息.姓名, girlBasic.姓名, '增量分期在图鉴中应合并出姓名等基线字段');
  assert.deepEqual(fullGuild.基本信息.穿着习惯, guildBasic.穿着习惯, '增量分期的覆写字段应生效');
  assert.match(fullGuild.基本信息文本, /姓名:\s*白棠/, '基本信息文本应为完整合并态而非残缺增量');
  assert.equal(fogSnap.角色图鉴.角色组.some(item => item.角色组ID === '周岚'), false, '迷雾模式仍零剧透隐藏未登场角色');
});

test('YG-PROF-01-A2-3：初始能力沿前置档案多跳继承、清空集合、环路防护与初始装备绝不隐式继承', async t => {
  const decl = {
    ability: {
      维度: {
        技艺: {类型: '等级映射', 等级: '熟练度', 键: ['灯语', '修船', '掌舵']},
        境阶: {类型: '单值等级', 等级: '境阶'},
        习惯: {类型: '集合', 成员: '文本'},
      },
    },
  };
  const syntheticGroup = {
    id: '测试者',
    内容: {
      档案: [
        {档案ID: '一阶', 默认: true, 初始能力: {技艺: {灯语: '入门', 修船: '入门'}, 境阶: '初阶', 习惯: ['早起', '记日志']}},
        {档案ID: '二阶', 前置档案: '一阶', 初始能力: {技艺: {灯语: '学徒', 掌舵: '入门'}, 境阶: '中阶'}},
        {档案ID: '三阶', 前置档案: '二阶', 初始能力: {技艺: {修船: '熟手'}, 习惯: []}},
        {档案ID: '无能力', 默认: false},
        {档案ID: '环A', 前置档案: '环B', 初始能力: {境阶: '初阶'}},
        {档案ID: '环B', 前置档案: '环A', 初始能力: {技艺: {灯语: '入门'}}},
      ],
    },
  };
  assert.deepEqual(resolveEffectiveInitialAbility(syntheticGroup, '一阶', decl), {
    技艺: {灯语: '入门', 修船: '入门'}, 境阶: '初阶', 习惯: ['早起', '记日志'],
  });
  assert.deepEqual(resolveEffectiveInitialAbility(syntheticGroup, '二阶', decl), {
    技艺: {灯语: '学徒', 修船: '入门', 掌舵: '入门'}, 境阶: '中阶', 习惯: ['早起', '记日志'],
  });
  assert.deepEqual(resolveEffectiveInitialAbility(syntheticGroup, '三阶', decl), {
    技艺: {灯语: '学徒', 修船: '熟手', 掌舵: '入门'}, 境阶: '中阶', 习惯: [],
  });
  assert.deepEqual(resolveEffectiveInitialAbility(syntheticGroup, '无能力', decl), {});
  // 环路防护：绝不死循环
  const cycleRes = resolveEffectiveInitialAbility(syntheticGroup, '环A', decl);
  assert.equal(cycleRes.境阶, '初阶');
  assert.equal(cycleRes.技艺.灯语, '入门');

  // 在真实协议（profileSeed / confirmInitialization / roleplayBaseline）中实测继承 + 初始装备绝不继承
  const root = await copyWorldbook(t, FOG_ROOT);
  const groupFile = path.join(root, '角色', '灯塔学徒', '角色组.yaml');
  const groupYaml = parseYaml(await fs.readFile(groupFile, 'utf8'));
  const young = groupYaml.档案.find(item => item.档案ID === '林澜·少年期');
  const apprentice = groupYaml.档案.find(item => item.档案ID === '林澜·学徒期');
  const keeper = groupYaml.档案.find(item => item.档案ID === '林澜·守塔期');
  young.初始能力 = {技艺: {航海: '学徒'}, 名望: '学徒', 习惯: ['清晨看潮表']};
  young.初始装备 = [{装备ID: '工具·铜扳手', 状态: '完好', 位置: '床头'}];
  apprentice.初始能力 = {技艺: {灯语: '学徒'}}; // 应继承 航海:学徒 与 名望:学徒，但不继承 初始装备
  keeper.初始能力 = {技艺: {灯语: '匠人'}, 名望: '熟手', 习惯: []}; // 应继承 航海:学徒，覆写 灯语:匠人 与 名望:熟手，清空 习惯 为 []
  delete keeper.初始装备; // 删除自身初始装备后不应从少年期继承
  await fs.writeFile(groupFile, stringifyYaml(groupYaml), 'utf8');

  // 同时给 白棠 设置 3 跳继承（少女期→商会期），验证未受前史改写的 习惯 集合继承与清空
  const baiFile = path.join(root, '角色', '白棠', '角色组.yaml');
  const baiYaml = parseYaml(await fs.readFile(baiFile, 'utf8'));
  const baiGirl = baiYaml.档案.find(item => item.档案ID === '白棠·少女期');
  const baiGuild = baiYaml.档案.find(item => item.档案ID === '白棠·商会期');
  baiGirl.初始能力 = {技艺: {航海: '学徒'}, 名望: '学徒', 习惯: ['清晨对账']};
  baiGirl.初始装备 = [{装备ID: '工具·铜扳手', 状态: '完好', 位置: '货箱'}];
  baiGuild.初始能力 = {技艺: {修船: '学徒'}}; // 应继承 航海:学徒、名望:学徒、习惯:[清晨对账]，不继承 初始装备
  await fs.writeFile(baiFile, stringifyYaml(baiYaml), 'utf8');

  const {catalog, decl: fogDecl} = await compileWorldbook(root, {fs, path});
  const protocol = createProtocol({catalog, decl: fogDecl});
  // 1) 灯塔学徒·学徒期（开局 071年04月01日，前史已将 灯语 升至 熟手；航海 与 名望 应从 少年期 继承）
  const stApprentice = protocol.seal({开局时间: '潮历071年04月01日'});
  const baselineApprentice = protocol.roleplayBaseline(stApprentice, '灯塔学徒');
  assert.equal(baselineApprentice.档案ID, '林澜·学徒期');
  assert.deepEqual(baselineApprentice.能力.技艺, {航海: '学徒', 灯语: '熟手'});
  assert.equal(baselineApprentice.能力.名望, '学徒');
  assert.deepEqual(baselineApprentice.装备, {}, '初始装备严格不隐式继承');
  const initApprentice = protocol.confirmInitialization(stApprentice, '灯塔学徒').state;
  assert.deepEqual(initApprentice.角色.灯塔学徒.技艺, {航海: '学徒', 灯语: '熟手'});
  assert.equal(initApprentice.角色.灯塔学徒.名望, '学徒');
  assert.equal(initApprentice.角色.灯塔学徒.装备, undefined);

  // 2) 白棠·商会期（074年，完整验证 集合 继承且 初始装备 绝不隐式继承）
  const stKeeper = protocol.seal({开局时间: '潮历074年'});
  const baselineBai = protocol.roleplayBaseline(stKeeper, '白棠');
  assert.equal(baselineBai.档案ID, '白棠·商会期');
  assert.deepEqual(baselineBai.能力.技艺, {航海: '学徒', 修船: '学徒'});
  assert.equal(baselineBai.能力.名望, '学徒');
  assert.deepEqual(baselineBai.能力.习惯, ['清晨对账']);
  assert.deepEqual(baselineBai.装备, {}, '初始装备严格不隐式继承');

  // 3) 灯塔学徒·守塔期（子分期单值覆写 名望:熟手，集合 [] 清空父级 习惯，不继承初始装备）
  const baselineKeeper = protocol.roleplayBaseline(stKeeper, '灯塔学徒');
  assert.equal(baselineKeeper.档案ID, '林澜·守塔期');
  assert.deepEqual(baselineKeeper.能力.技艺, {航海: '学徒', 灯语: '匠人'});
  assert.equal(baselineKeeper.能力.名望, '熟手');
  assert.equal('工具·铜扳手' in baselineKeeper.装备, false, '初始装备绝不跨分期继承');
  // 在未受前史 习惯 写入影响的直接封卷场景验证 习惯: [] 清空父级集合
  const baiGuildEmpty = baiYaml.档案.find(item => item.档案ID === '白棠·商会期');
  baiGuildEmpty.初始能力 = {技艺: {修船: '学徒'}, 习惯: []};
  await fs.writeFile(baiFile, stringifyYaml(baiYaml), 'utf8');
  const compiled2 = await compileWorldbook(root, {fs, path});
  const protocol2 = createProtocol({catalog: compiled2.catalog, decl: compiled2.decl});
  const st2 = protocol2.seal({开局时间: '潮历074年'});
  const baselineBaiCleared = protocol2.roleplayBaseline(st2, '白棠');
  assert.deepEqual(baselineBaiCleared.能力.习惯, [], '子分期写 [] 应清空父分期继承来的集合');
});

test('YG-PROF-01-A2-4：事件角色位置按分支覆写角色概要与角色定位（已确认/待登记生效，候选绝不泄漏）', async t => {
  const root = await copyWorldbook(t, FOG_ROOT);
  // 为“秦守讲旧事”创建秦守角色位置并配置 按分支 覆写 角色概要 与 角色定位
  const posFile = path.join(root, '历史', '事件', '秦守讲旧事', '角色', '秦守.txt');
  await fs.mkdir(path.dirname(posFile), {recursive: true});
  const pos = {
    事件ID: '秦守讲旧事',
    角色组ID: '秦守',
    角色概要: '在值守室向学徒说起往年雾夜旧事的守塔老人。',
    角色定位: ['守塔老人', '往事亲历者'],
    角色知情: ['熟悉雾夜灯号规程。'],
    主观记忆: ['提起多年前的雾夜救船。'],
    按分支: {
      讲述: {
        角色概要: '只口头点到为止的守塔老人。',
        角色定位: ['口述旧事者'],
        主观记忆: ['决定暂不示范灯号。'],
      },
      讲述并示范: {
        角色概要: '举灯亲自示范长短间隔的严师。',
        角色定位: ['示范灯号者', '传艺师父'],
        角色知情: ['学徒已记住间隔节拍。'],
      },
    },
  };
  await fs.writeFile(posFile, stringifyYaml(pos), 'utf8');

  // 为自动确认事件“大雾之夜”创建秦守位置并增加 按分支 覆写，验证待登记也生效
  const fogPosFile = path.join(root, '历史', '事件', '大雾之夜', '角色', '秦守.txt');
  await fs.mkdir(path.dirname(fogPosFile), {recursive: true});
  const fogPos = {
    事件ID: '大雾之夜',
    角色组ID: '秦守',
    角色概要: '大雾之夜值守北湾灯塔的老守塔人。',
    角色定位: ['灯塔总责'],
    按分支: {
      发生: {
        角色概要: '大雾夜亲自压阵引航的守塔人。',
        角色定位: ['雾夜引航者'],
      },
    },
  };
  await fs.writeFile(fogPosFile, stringifyYaml(fogPos), 'utf8');

  // 静态检查应 0 错误
  const checked = await checkWorldbook(root, {sampling: false});
  assert.deepEqual(checked.errors, []);

  const {protocol, router} = await loadRouter(root, {fs, path});
  let state = protocol.seal({开局时间: '潮历071年04月01日'});
  state = protocol.confirmInitialization(state, '灯塔学徒').state;
  state = protocol.writeScene(state, {当前地点: {地标: '灯塔', 场景: '值守室'}, 在场: {秦守: true, 灯塔学徒: true}}).state;

  // 1) 候选态：绝不泄漏 按分支 中的覆写 角色概要/角色定位
  const candidateRoute = route(router, state, []);
  const candEvent = candidateRoute.context.事件?.候选?.find(item => item.事件ID === '秦守讲旧事');
  assert.ok(candEvent, '秦守讲旧事应为候选事件');
  const candPos = candEvent.角色位置.find(item => item.角色组ID === '秦守');
  assert.equal('角色概要' in candPos, false, '候选事件不得输出角色概要');
  assert.deepEqual(candPos.角色定位, pos.角色定位, '候选事件角色定位必须保持顶层值，绝不泄漏按分支覆写');
  assert.ok(!JSON.stringify(candEvent).includes('举灯亲自示范'), '候选事件不得泄漏任何按分支覆写文本');

  // 2) 已确认经历：按所走分支覆写 角色概要 与 角色定位，并追加 角色知情/主观记忆
  const confirmedState = protocol.confirmEvent(state, {事件ID: '秦守讲旧事', 分支ID: '讲述并示范'}).state;
  const confirmedRoute = route(router, confirmedState, []);
  const histEvent = confirmedRoute.context.事件?.已确认经历?.find(item => item.事件ID === '秦守讲旧事');
  assert.ok(histEvent, '秦守讲旧事应进入已确认经历');
  const histPos = histEvent.角色位置.find(item => item.角色组ID === '秦守');
  assert.equal(histPos.角色概要, '举灯亲自示范长短间隔的严师。');
  assert.deepEqual(histPos.角色定位, ['示范灯号者', '传艺师父']);
  assert.ok(histPos.角色知情.includes('学徒已记住间隔节拍。'));

  // 3) 待登记事件：时间推进到超过大雾之夜最晚时间（071年04月20日）构造只读待登记态
  const pendingState = structuredClone(confirmedState);
  pendingState.世界.当前时间 = '潮历071年04月21日';
  const pendingRoute = route(router, pendingState, []);
  const pendEvent = pendingRoute.context.事件?.待登记?.find(item => item.事件ID === '大雾之夜');
  assert.ok(pendEvent, '大雾之夜应处于待登记');
  const pendPos = pendEvent.角色位置.find(item => item.角色组ID === '秦守');
  assert.equal(pendPos.角色概要, '大雾夜亲自压阵引航的守塔人。');
  assert.deepEqual(pendPos.角色定位, ['雾夜引航者']);
});

test('YG-PROF-01-A3：检查器双层双模式、预算不重复不逃避、格式化与引用索引适配', async t => {
  const root = await copyWorldbook(t, FOG_ROOT);

  // 1) 旧模式：>=2 档案角色组报 档案.可上提基本信息（仅提示），单档案不报
  const oldCheck = await checkWorldbook(root, {sampling: false});
  assert.deepEqual(oldCheck.errors, []);
  const hoistHints = oldCheck.hints.filter(item => item.规则 === '档案.可上提基本信息');
  assert.deepEqual(hoistHints.map(item => item.文件).sort(), [
    '角色/灯塔学徒/角色组.yaml',
    '角色/白棠/角色组.yaml',
  ]);

  // 2) 新模式：分期可省略 基本信息.txt、增量允许 [] 清空、重复基线报提示、合并态查必填与预算
  const baiGroupBasic = path.join(root, '角色', '白棠', '基本信息.txt');
  const baiGirlBasic = path.join(root, '角色', '白棠', '档案', '白棠·少女期', '基本信息.txt');
  const baiGuildBasic = path.join(root, '角色', '白棠', '档案', '白棠·商会期', '基本信息.txt');
  const baiSeaBasic = path.join(root, '角色', '白棠', '档案', '白棠·航海期', '基本信息.txt');
  const girlData = parseYaml(await fs.readFile(baiGirlBasic, 'utf8'));
  // 写入组级基本信息（故意把键序打乱以测试 ygg format 识别与规范化）
  const groupBasicPayload = {
    惯用手: '右手。',
    能力特征: {
      技能补充: [{技能ID: '雾中视·辨影', 个体表现: ['白棠组级辨影表现']}],
      特征: girlData.能力特征.特征,
    },
    稳定体貌: {瞳色: girlData.稳定体貌.瞳色, 发色发型: girlData.稳定体貌.发色发型, 特征: ['右耳戴银环']},
    出身: girlData.出身,
    种族: girlData.种族,
    出生年: girlData.出生年,
    性别: girlData.性别,
    称号: ['白棠旧号'],
    姓名: girlData.姓名,
  };
  await fs.writeFile(baiGroupBasic, stringifyYaml(groupBasicPayload), 'utf8');
  // 少女期省略 基本信息.txt
  await fs.unlink(baiGirlBasic);
  // 商会期使用 [] 清空可选列表 + 只写 能力特征.特征 之一 + 故意重复 姓名 与 稳定体貌.瞳色 与 技能补充 触发重复提示
  await fs.writeFile(baiGuildBasic, stringifyYaml({
    姓名: girlData.姓名,
    称号: [],
    稳定体貌: {瞳色: girlData.稳定体貌.瞳色, 特征: []},
    能力特征: {
      特征: ['熟悉商会账册。'],
      技能补充: [{技能ID: '雾中视·辨影', 个体表现: ['白棠组级辨影表现']}],
    },
  }), 'utf8');
  // 航海期拆分长文本（组级约 90 字 + 增量约 360 字，单文件均不超雾港 400 字预算，合并后超预算）
  await fs.writeFile(baiSeaBasic, stringifyYaml({
    穿着习惯: ['甲'.repeat(180) + '。', '乙'.repeat(180) + '。'],
  }), 'utf8');

  const newCheck = await checkWorldbook(root, {sampling: false});
  assert.deepEqual(newCheck.errors, [], `合法两层模式应 0 错误，实得：${JSON.stringify(newCheck.errors)}`);
  assert.equal(newCheck.hints.some(item => item.规则 === '档案.可上提基本信息' && item.文件 === '角色/白棠/角色组.yaml'), false);
  const dupHints = newCheck.hints.filter(item => item.规则 === '档案.重复基线字段');
  assert.ok(dupHints.some(item => item.说明.includes('姓名')));
  assert.ok(dupHints.some(item => item.说明.includes('稳定体貌.瞳色')));
  assert.ok(dupHints.some(item => item.说明.includes('雾中视·辨影')));
  // 文本长度预算：航海期合并超 400 字应报 1 次且定位在航海期，不在组级文件重复报
  const lengthHints = newCheck.hints.filter(item => item.规则 === '文本.长度' && item.文件.includes('白棠'));
  assert.equal(lengthHints.length, 1);
  assert.equal(lengthHints[0].文件, '角色/白棠/档案/白棠·航海期/基本信息.txt');

  // 3) 合并态缺必填拦截：删去组级 出身，少女期无增量应报 档案.缺必填
  const missingReq = structuredClone(groupBasicPayload);
  delete missingReq.出身;
  await fs.writeFile(baiGroupBasic, stringifyYaml(missingReq), 'utf8');
  const missingCheck = await checkWorldbook(root, {sampling: false});
  assert.ok(missingCheck.errors.some(item => item.规则 === '档案.缺必填' && item.文件 === '角色/白棠/档案/白棠·少女期'));
  // 恢复组级 出身
  await fs.writeFile(baiGroupBasic, stringifyYaml(groupBasicPayload), 'utf8');

  // 4) 角色位置按分支非法校验（使用已有角色位置文件 历史/事件/拜师/角色/秦守.txt）
  const posFile = path.join(root, '历史', '事件', '拜师', '角色', '秦守.txt');
  const posRaw = parseYaml(await fs.readFile(posFile, 'utf8'));
  posRaw.按分支 = {拜师: {未知键: ['x'], 角色定位: ['带句号。'], 角色概要: '第一行\n第二行'}};
  await fs.writeFile(posFile, stringifyYaml(posRaw), 'utf8');
  const badPosCheck = await checkWorldbook(root, {sampling: false});
  assert.ok(badPosCheck.errors.some(item => item.规则 === '角色位置.按分支' && item.文件.endsWith('秦守.txt')));
  assert.ok(badPosCheck.errors.some(item => item.规则 === '角色位置.形态' && item.说明.includes('角色概要')));
  assert.ok(badPosCheck.errors.some(item => item.规则 === '角色位置.形态' && item.说明.includes('角色定位')));

  // 5) 格式化识别与规范化 角色/{组}/基本信息.txt 与 角色位置 按分支.{角色概要, 角色定位}
  assert.deepEqual(recognizeWorldbookFile('角色/白棠/基本信息.txt'), {种类: '基本信息'});
  posRaw.按分支 = {拜师: {主观记忆: ['记忆一。'], 角色定位: ['传艺师父'], 角色概要: '按分支概要。'}};
  await fs.writeFile(posFile, stringifyYaml(posRaw), 'utf8');
  const fmtCheck1 = await formatWorldbook(root, {write: false});
  assert.ok(fmtCheck1.文件.some(item => item.文件 === '角色/白棠/基本信息.txt' && item.状态 === '有差异'));
  assert.ok(fmtCheck1.文件.some(item => item.文件 === '历史/事件/拜师/角色/秦守.txt' && item.状态 === '有差异'));
  const fmtWrite = await formatWorldbook(root, {write: true});
  assert.equal(fmtWrite.项目.异常, 0);
  const posText = await fs.readFile(posFile, 'utf8');
  const branchSection = posText.slice(posText.indexOf('按分支:'));
  assert.ok(branchSection.indexOf('角色概要: 按分支概要。') < branchSection.indexOf('角色定位:'), '按分支键序应按 角色概要→角色定位→角色知情→主观记忆 排列');
  const fmtCheck2 = await formatWorldbook(root, {write: false});
  assert.equal(fmtCheck2.项目.差异, 0, '写入后 format --check 应 0 差异');

  // 6) 引用索引 / ygg trace 索引组级 基本信息.txt 且无分期基本信息时不报错
  const {catalog, decl} = await compileWorldbook(root, {fs, path});
  const refIndex = buildReferenceIndex(catalog, decl);
  const groupSkillRef = refIndex.references.find(ref =>
    ref.来源对象 === '角色组:白棠'
    && ref.来源文件 === '角色/白棠/基本信息.txt'
    && ref.目标对象 === '条目:技能:雾中视·辨影'
    && ref.引用种类 === '技能补充');
  assert.ok(groupSkillRef, '组级 基本信息.txt 的技能补充应归属 角色组:白棠 索引');
  const traced = traceCatalog(catalog, decl, '条目:技能:雾中视·辨影');
  assert.ok(traced.引用它.some(ref => ref.来源对象 === '角色组:白棠' && ref.来源文件 === '角色/白棠/基本信息.txt'));
});

async function assertLosslessMigration(t, sourceRoot, label, {preFormat = false, expectCleanWholeFormat = true} = {}) {
  const root = await copyWorldbook(t, sourceRoot);
  if (preFormat) await formatWorldbook(root, {write: true});
  const beforeSnap = await snapshotDir(root);
  const beforeCompiled = await compileWorldbook(root, {fs, path});

  // 记录迁移前全部分期有效基本信息与有效初始能力
  const beforeMap = new Map();
  for (const group of beforeCompiled.catalog.groups) {
    for (const profile of group.档案) {
      beforeMap.set(`${group.id}::${profile.id}`, {
        basic: resolveEffectiveBasicInfo(group, profile.id, beforeCompiled.decl),
        ability: resolveEffectiveInitialAbility(group, profile.id, beforeCompiled.decl),
      });
    }
  }

  // 1) --dry-run 零磁盘写入
  const dryRes = await runCliCapture(['migrate', root, '--dry-run', '--json']);
  assert.equal(dryRes.code, 0, `${label} --dry-run 应返回 0：${dryRes.err}`);
  const dryJson = JSON.parse(dryRes.out);
  assert.equal(dryJson.项目.模式, '预演');
  assert.equal(dryJson.项目.已写入, 0);
  assert.equal(dryJson.项目.已删除, 0);
  assert.ok(dryJson.项目.迁移角色组 > 0);
  assert.deepEqual(await snapshotDir(root), beforeSnap, `${label} --dry-run 不得修改磁盘文件`);

  // 2) 就地执行 ygg migrate
  const runRes = await runCliCapture(['migrate', root, '--json']);
  assert.equal(runRes.code, 0, `${label} ygg migrate 应返回 0：${runRes.err}`);
  const runJson = JSON.parse(runRes.out);
  assert.equal(runJson.项目.模式, '写入');
  assert.equal(runJson.项目.已写入, runJson.项目.新增组级文件 + runJson.项目.改写增量文件 + runJson.项目.去重角色组配置);
  assert.equal(runJson.项目.已删除, runJson.项目.删除冗余文件);

  // 3) 迁移后逐分期深度等价性校验
  const afterCompiled = await compileWorldbook(root, {fs, path});
  for (const group of afterCompiled.catalog.groups) {
    assert.equal(hasGroupBasicInfo(group), true, `${label} 迁移后角色组 ${group.id} 应进入两层模式`);
    for (const profile of group.档案) {
      const expected = beforeMap.get(`${group.id}::${profile.id}`);
      const afterBasic = resolveEffectiveBasicInfo(group, profile.id, afterCompiled.decl);
      const afterAbility = resolveEffectiveInitialAbility(group, profile.id, afterCompiled.decl);
      assert.deepEqual(afterBasic, expected.basic, `${label} ${group.id}/${profile.id} 合并态基本信息必须 100% 等价`);
      assert.deepEqual(afterAbility, expected.ability, `${label} ${group.id}/${profile.id} 继承态初始能力必须 100% 等价`);
    }
  }

  // 4) 迁移后 ygg check 0 错误，且 档案.可上提基本信息 与 档案.重复基线字段 均清零
  const afterCheck = await checkWorldbook(root, {sampling: false});
  assert.deepEqual(afterCheck.errors, [], `${label} 迁移后应 0 错误，实得：${JSON.stringify(afterCheck.errors)}`);
  assert.equal(afterCheck.hints.filter(item => item.规则 === '档案.可上提基本信息').length, 0);
  assert.equal(afterCheck.hints.filter(item => item.规则 === '档案.重复基线字段').length, 0);

  // 5) 迁移后 ygg format --check：全部迁移写入文件 0 差异；若原库已规范化（如三国演义或先格式化后的雾港）则整库 0 差异
  const fmtAfter = await formatWorldbook(root, {write: false});
  assert.equal(fmtAfter.项目.异常, 0);
  const statusByFile = new Map(fmtAfter.文件.map(item => [item.文件, item.状态]));
  for (const change of runJson.变更) {
    if (change.操作 === '删除') continue;
    assert.equal(statusByFile.get(change.文件), '无差异', `${label} 迁移产物 ${change.文件} 必须通过 format --check`);
  }
  if (expectCleanWholeFormat) {
    assert.equal(fmtAfter.项目.差异, 0, `${label} 迁移后整库应 0 格式化差异，实得：${JSON.stringify(fmtAfter.文件.filter(f => f.状态 !== '无差异'))}`);
  }

  // 6) 再次运行 ygg migrate 严格幂等（0 变更、0 写入、磁盘字节完全一致）
  const afterSnap = await snapshotDir(root);
  const rerunRes = await runCliCapture(['migrate', root, '--json']);
  assert.equal(rerunRes.code, 0);
  const rerunJson = JSON.parse(rerunRes.out);
  assert.equal(rerunJson.项目.迁移角色组, 0);
  assert.equal(rerunJson.项目.已写入, 0);
  assert.equal(rerunJson.项目.已删除, 0);
  assert.equal(rerunJson.变更.length, 0);
  assert.deepEqual(await snapshotDir(root), afterSnap, `${label} 二次迁移必须严格幂等`);

  return runJson;
}

async function buildLegacySingleLayerCopy(t, sourceRoot) {
  const root = await copyWorldbook(t, sourceRoot);
  const compiled = await compileWorldbook(root, {fs, path});
  const isEn = await fs.access(path.join(root, 'characters')).then(() => true, () => false);
  const basicName = isEn ? 'basic-info.txt' : '基本信息.txt';
  for (const group of compiled.catalog.groups) {
    if (!hasGroupBasicInfo(group)) continue;
    for (const profile of group.档案) {
      const merged = resolveEffectiveBasicInfo(group, profile.id, compiled.decl);
      if (merged) {
        const diskDir = isEn
          ? path.join('characters', group.id, 'profiles', profile.id)
          : profile.目录;
        await fs.writeFile(path.join(root, diskDir, basicName), stringifyYaml(merged));
      }
    }
    const groupBasicDisk = isEn
      ? path.join('characters', group.id, 'basic-info.txt')
      : group.基本信息文件;
    await fs.rm(path.join(root, groupBasicDisk), {force: true});
    const groupFileDisk = isEn
      ? path.join('characters', group.id, 'group.yaml')
      : group.文件;
    const groupYaml = structuredClone(group.内容);
    for (const reg of groupYaml.档案 ?? []) {
      const effectiveAbility = resolveEffectiveInitialAbility(group, reg.档案ID, compiled.decl);
      if (Object.keys(effectiveAbility).length > 0) reg.初始能力 = effectiveAbility;
    }
    await fs.writeFile(path.join(root, groupFileDisk), stringifyYaml(groupYaml));
  }
  await formatWorldbook(root, {write: true});
  return root;
}

test('YG-PROF-01-A4-1：雾港与三国演义临时副本一键无损迁移、等价性、检查/格式与幂等实测', async t => {
  // 雾港直接迁移（所有迁移产物 0 格式差异）+ 规范化副本迁移（整库 0 格式差异）
  const fogStats = await assertLosslessMigration(t, FOG_ROOT, '雾港', {expectCleanWholeFormat: false});
  assert.equal(fogStats.项目.总角色组, 4);
  assert.equal(fogStats.项目.迁移角色组, 4);
  await assertLosslessMigration(t, FOG_ROOT, '雾港（规范化副本）', {preFormat: true, expectCleanWholeFormat: true});

  // 三国演义仓库已于 YG-PROF-02 正式迁移：先验证现库二次迁移严格幂等，再基于单层化临时副本验证全量 37 组无损迁移
  const liveDryRes = await runCliCapture(['migrate', SANGUO_ROOT, '--dry-run', '--json']);
  assert.equal(liveDryRes.code, 0, `三国现库 --dry-run 应返回 0：${liveDryRes.err}`);
  const liveDryJson = JSON.parse(liveDryRes.out);
  assert.equal(liveDryJson.项目.总角色组, 37);
  assert.equal(liveDryJson.项目.迁移角色组, 0);
  assert.equal(liveDryJson.项目.跳过角色组, 37);

  const legacySanguoRoot = await buildLegacySingleLayerCopy(t, SANGUO_ROOT);
  const sanguoStats = await assertLosslessMigration(t, legacySanguoRoot, '三国演义（单层基线副本）', {expectCleanWholeFormat: true});
  assert.equal(sanguoStats.项目.总角色组, 37);
  assert.equal(sanguoStats.项目.迁移角色组, 37);
  assert.ok(sanguoStats.项目.去重角色组配置 >= 6, '三国 6 个多分期角色组应完成初始能力去重');
});

test('YG-PROF-01-A4-2：--multi-only、--help 与非法参数行为', async t => {
  const root = await copyWorldbook(t, FOG_ROOT);
  const multi = await migrateWorldbookProfiles(root, {write: true, multiOnly: true});
  assert.equal(multi.项目.迁移角色组, 2, '雾港仅 灯塔学徒 与 白棠 属于多分期角色组');
  assert.equal(multi.项目.跳过角色组, 2, '单档案角色组 周岚 与 秦守 应被跳过');
  const {catalog} = await compileWorldbook(root, {fs, path});
  assert.equal(hasGroupBasicInfo(catalog.groups.find(g => g.id === '灯塔学徒')), true);
  assert.equal(hasGroupBasicInfo(catalog.groups.find(g => g.id === '白棠')), true);
  assert.equal(hasGroupBasicInfo(catalog.groups.find(g => g.id === '周岚')), false);
  assert.equal(hasGroupBasicInfo(catalog.groups.find(g => g.id === '秦守')), false);

  const helpRes = await runCliCapture(['migrate', '--help']);
  assert.equal(helpRes.code, 0);
  assert.match(helpRes.out, /用法：ygg migrate/);

  const badFlag = await runCliCapture(['migrate', root, '--unknown-flag']);
  assert.equal(badFlag.code, 1);
  assert.match(badFlag.err, /用法：ygg migrate/);

  const missingArg = await runCliCapture(['migrate']);
  assert.equal(missingArg.code, 1);
  assert.match(missingArg.err, /用法：ygg migrate/);
});
