import {invalidCase, fixture, assertFindings, FOG_HOIST_HINTS, fs, path, edit, write, remove, rename, read, shortSkill, equipment, port, finding, hint, test, assert} from './helpers.mjs';
import {checkWorldbook} from '../checker/index.mjs';
import {checkId} from '../checker/rules/layout.mjs';

// 删除整个固定根后，全部声明文件缺失，条目、事件、档案与开局按规范逐条报错；完整集合逐项保留。
invalidCase('目录-1：删除设定固定根', [
  finding('事件.分类', '历史/事件/出师考核/事件.txt'),
  finding('事件.分类', '历史/事件/夜间值守/事件.txt'),
  finding('事件.分类', '历史/事件/大雾之夜/事件.txt'),
  finding('事件.分类', '历史/事件/学修船/事件.txt'),
  finding('事件.分类', '历史/事件/学徒守灯/事件.txt'),
  finding('事件.分类', '历史/事件/拜师/事件.txt'),
  finding('事件.分类', '历史/事件/接手商会账目/事件.txt'),
  finding('事件.分类', '历史/事件/正式守灯/事件.txt'),
  finding('事件.分类', '历史/事件/港务署问责/事件.txt'),
  finding('事件.分类', '历史/事件/潮汐号首航/事件.txt'),
  finding('事件.分类', '历史/事件/白棠在码头/事件.txt'),
  finding('事件.分类', '历史/事件/秦守讲旧事/事件.txt'),
  finding('事件.分类', '历史/事件/补考/事件.txt'),
  finding('事件.地点', '历史/事件/出师考核/事件.txt'),
  finding('事件.地点', '历史/事件/夜间值守/事件.txt'),
  finding('事件.地点', '历史/事件/大雾之夜/事件.txt'),
  finding('事件.地点', '历史/事件/学修船/事件.txt'),
  finding('事件.地点', '历史/事件/学徒守灯/事件.txt'),
  finding('事件.地点', '历史/事件/拜师/事件.txt'),
  finding('事件.地点', '历史/事件/接手商会账目/事件.txt'),
  finding('事件.地点', '历史/事件/正式守灯/事件.txt'),
  finding('事件.地点', '历史/事件/港务署问责/事件.txt'),
  finding('事件.地点', '历史/事件/潮汐号首航/事件.txt'),
  finding('事件.地点', '历史/事件/白棠在码头/事件.txt'),
  finding('事件.地点', '历史/事件/秦守讲旧事/事件.txt'),
  finding('事件.地点', '历史/事件/补考/事件.txt'),
  finding('事件.触发时间', '历史/事件/出师考核/事件.txt'),
  finding('事件.触发时间', '历史/事件/夜间值守/事件.txt'),
  finding('事件.触发时间', '历史/事件/大雾之夜/事件.txt'),
  finding('事件.触发时间', '历史/事件/学修船/事件.txt'),
  finding('事件.触发时间', '历史/事件/学徒守灯/事件.txt'),
  finding('事件.触发时间', '历史/事件/拜师/事件.txt'),
  finding('事件.触发时间', '历史/事件/接手商会账目/事件.txt'),
  finding('事件.触发时间', '历史/事件/正式守灯/事件.txt'),
  finding('事件.触发时间', '历史/事件/港务署问责/事件.txt'),
  finding('事件.触发时间', '历史/事件/潮汐号首航/事件.txt'),
  finding('事件.触发时间', '历史/事件/白棠在码头/事件.txt'),
  finding('事件.触发时间', '历史/事件/秦守讲旧事/事件.txt'),
  finding('事件.触发时间', '历史/事件/补考/事件.txt'),
  finding('变化.取值', '历史/事件/出师考核/事件.txt'),
  finding('变化.取值', '历史/事件/拜师/事件.txt'),
  finding('变化.取值', '历史/事件/潮汐号首航/事件.txt'),
  finding('变化.取值', '历史/事件/补考/事件.txt'),
  finding('变化.映射键', '历史/事件/出师考核/事件.txt'),
  finding('变化.映射键', '历史/事件/补考/事件.txt'),
  finding('变化.路径', '历史/事件/出师考核/事件.txt', {次数: 2}),
  finding('变化.路径', '历史/事件/夜间值守/事件.txt', {次数: 2}),
  finding('变化.路径', '历史/事件/大雾之夜/事件.txt', {次数: 3}),
  finding('变化.路径', '历史/事件/学修船/事件.txt'),
  finding('变化.路径', '历史/事件/学徒守灯/事件.txt', {次数: 9}),
  finding('变化.路径', '历史/事件/拜师/事件.txt', {次数: 5}),
  finding('变化.路径', '历史/事件/接手商会账目/事件.txt', {次数: 2}),
  finding('变化.路径', '历史/事件/正式守灯/事件.txt', {次数: 3}),
  finding('变化.路径', '历史/事件/港务署问责/事件.txt', {次数: 3}),
  finding('变化.路径', '历史/事件/潮汐号首航/事件.txt'),
  finding('变化.路径', '历史/事件/白棠在码头/事件.txt', {次数: 2}),
  finding('变化.路径', '历史/事件/秦守讲旧事/事件.txt', {次数: 3}),
  finding('变化.路径', '历史/事件/补考/事件.txt'),
  finding('开局.方案格式', '历史/开局方案/码头少年.yaml'),
  finding('开局.方案格式', '历史/开局方案/补考之年.yaml'),
  hint('抽样.未执行', '历史'),
  finding('条件.不可用', '历史/事件/学修船/事件.txt'),
  finding('条件.不可用', '历史/事件/学徒守灯/事件.txt', {次数: 2}),
  finding('条件.不可用', '历史/事件/白棠在码头/事件.txt'),
  finding('条件.不可用', '历史/事件/秦守讲旧事/事件.txt', {次数: 2}),
  finding('条件.参数', '历史/事件/学修船/事件.txt'),
  finding('条件.参数', '历史/事件/秦守讲旧事/事件.txt'),
  finding('条件.引用', '历史/事件/学修船/事件.txt'),
  finding('条件.引用', '历史/事件/学徒守灯/事件.txt'),
  finding('条件.引用', '历史/事件/港务署问责/事件.txt'),
  finding('条件.引用', '历史/事件/潮汐号首航/事件.txt'),
  finding('条件.引用', '历史/事件/白棠在码头/事件.txt'),
  finding('条件.引用', '历史/事件/秦守讲旧事/事件.txt'),
  finding('条件.角色状态字段', '历史/事件/出师考核/事件.txt'),
  finding('条件.角色状态字段', '历史/事件/补考/事件.txt'),
  finding('档案.出生年', '角色/周岚/档案/周岚·港务期/基本信息.txt'),
  finding('档案.出生年', '角色/灯塔学徒/档案/林汐·学徒期/基本信息.txt'),
  finding('档案.出生年', '角色/灯塔学徒/档案/林汐·守塔期/基本信息.txt'),
  finding('档案.出生年', '角色/灯塔学徒/档案/林汐·少年期/基本信息.txt'),
  finding('档案.出生年', '角色/灯塔学徒/档案/林澜·学徒期/基本信息.txt'),
  finding('档案.出生年', '角色/灯塔学徒/档案/林澜·守塔期/基本信息.txt'),
  finding('档案.出生年', '角色/灯塔学徒/档案/林澜·少年期/基本信息.txt'),
  finding('档案.出生年', '角色/秦守/档案/秦守·守塔期/基本信息.txt'),
  finding('档案.技能补充', '角色/灯塔学徒/档案/林澜·学徒期/基本信息.txt'),
  finding('档案.未知字段', '角色/灯塔学徒/档案/林澜·学徒期/基本信息.txt'),
  finding('档案.未知字段', '角色/灯塔学徒/档案/林澜·少年期/基本信息.txt'),
  finding('档案项.初始能力', '角色/灯塔学徒/角色组.yaml', {次数: 6}),
  finding('档案项.初始能力', '角色/秦守/角色组.yaml', {次数: 2}),
  finding('档案项.初始装备', '角色/灯塔学徒/角色组.yaml', {次数: 4}),
  finding('档案项.初始装备', '角色/白棠/角色组.yaml', {次数: 2}),
  finding('档案项.初始装备', '角色/秦守/角色组.yaml', {次数: 2}),
  finding('目录.未声明目录', '势力'),
  finding('目录.未声明目录', '势力/商会'),
  finding('目录.未声明目录', '势力/官署'),
  finding('目录.未声明目录', '地点'),
  finding('目录.未声明目录', '地点/北湾'),
  finding('目录.未声明目录', '地点/北湾/雾港'),
  finding('目录.未声明目录', '地点/北湾/雾港/上城'),
  finding('目录.未声明目录', '地点/北湾/雾港/上城/商会馆'),
  finding('目录.未声明目录', '地点/北湾/雾港/灯塔'),
  finding('目录.未声明目录', '地点/北湾/雾港/码头区'),
  finding('目录.未声明目录', '技能'),
  finding('目录.未声明目录', '技能/修船'),
  finding('目录.未声明目录', '技能/灯语'),
  finding('目录.未声明目录', '技能/航海'),
  finding('目录.未声明目录', '技能/雾中视'),
  finding('目录.未声明目录', '船只'),
  finding('目录.未声明目录', '船只/渔船'),
  finding('目录.未声明目录', '船只/货船'),
  finding('目录.未声明目录', '装备'),
  finding('目录.未声明目录', '装备/工具'),
  finding('目录.未声明目录', '装备/灯具'),
  finding('目录.未声明目录', '装备/航具'),
  finding('目录.未知文件', '势力/势力.txt'),
  finding('目录.未知文件', '势力/商会/白帆商会.txt'),
  finding('目录.未知文件', '势力/官署/港务署.txt'),
  finding('目录.未知文件', '地点/北湾/北湾.txt'),
  finding('目录.未知文件', '地点/北湾/雾港/上城/上城.txt'),
  finding('目录.未知文件', '地点/北湾/雾港/上城/商会馆/商会馆.txt'),
  finding('目录.未知文件', '地点/北湾/雾港/灯塔/灯塔.txt'),
  finding('目录.未知文件', '地点/北湾/雾港/码头区/码头区.txt'),
  finding('目录.未知文件', '地点/北湾/雾港/雾港.txt'),
  finding('目录.未知文件', '地点/地点.txt'),
  finding('目录.未知文件', '技能/修船/修船·补帆.txt'),
  finding('目录.未知文件', '技能/技能.txt'),
  finding('目录.未知文件', '技能/灯语/灯语.txt'),
  finding('目录.未知文件', '技能/灯语/灯语·短讯.txt'),
  finding('目录.未知文件', '技能/灯语/灯语·长夜信号.txt'),
  finding('目录.未知文件', '技能/航海/航海·夜航.txt'),
  finding('目录.未知文件', '技能/雾中视/雾中视·辨影.txt'),
  finding('目录.未知文件', '船只/渔船/海燕号.txt'),
  finding('目录.未知文件', '船只/船只.txt'),
  finding('目录.未知文件', '船只/货船/潮汐号.txt'),
  finding('目录.未知文件', '装备/工具/工具·铜扳手.txt'),
  finding('目录.未知文件', '装备/灯具/灯具·风暴灯.txt'),
  finding('目录.未知文件', '装备/航具/航具·旧罗盘.txt'),
  finding('目录.未知文件', '装备/装备.txt'),
  finding('目录.缺少固定根', '设定'),
  finding('角色组.初始所在', '角色/周岚/角色组.yaml'),
  finding('角色组.初始所在', '角色/灯塔学徒/角色组.yaml'),
  finding('角色组.初始所在', '角色/白棠/角色组.yaml'),
  finding('角色组.初始所在', '角色/秦守/角色组.yaml'),
  finding('角色组.角色分类', '角色/周岚/角色组.yaml', {次数: 2}),
  finding('角色组.角色分类', '角色/灯塔学徒/角色组.yaml', {次数: 2}),
  finding('角色组.角色分类', '角色/白棠/角色组.yaml', {次数: 2}),
  finding('角色组.角色分类', '角色/秦守/角色组.yaml', {次数: 2}),
  finding('设定.本局变量', '设定/本局变量.yaml'),
  finding('设定.缺少文件', '设定/事件分类.yaml'),
  finding('设定.缺少文件', '设定/本局变量.yaml'),
  finding('设定.缺少文件', '设定/纪年.yaml'),
  finding('设定.缺少文件', '设定/角色分类.yaml'),
], root => remove(root, '设定'));
invalidCase('目录-2：根下未声明杂项目录', [
  hint('抽样.未执行', '历史'),
  finding('目录.未声明目录', '杂项'),
  finding('目录.未知文件', '杂项/甲.txt'),
], root => write(root, '杂项/甲.txt', {说明: '海风吹过栈桥。'}));
invalidCase('目录-3：角色组下未知备注', [
  hint('抽样.未执行', '历史'),
  finding('目录.未知文件', '角色/秦守/备注.txt'),
], root => write(root, '角色/秦守/备注.txt', {说明: '海风吹过栈桥。'}));
invalidCase('目录-4：声明误用文本扩展名', [
  finding('事件.触发时间', '历史/事件/出师考核/事件.txt'),
  finding('事件.触发时间', '历史/事件/夜间值守/事件.txt'),
  finding('事件.触发时间', '历史/事件/大雾之夜/事件.txt'),
  finding('事件.触发时间', '历史/事件/学修船/事件.txt'),
  finding('事件.触发时间', '历史/事件/学徒守灯/事件.txt'),
  finding('事件.触发时间', '历史/事件/拜师/事件.txt'),
  finding('事件.触发时间', '历史/事件/接手商会账目/事件.txt'),
  finding('事件.触发时间', '历史/事件/正式守灯/事件.txt'),
  finding('事件.触发时间', '历史/事件/港务署问责/事件.txt'),
  finding('事件.触发时间', '历史/事件/潮汐号首航/事件.txt'),
  finding('事件.触发时间', '历史/事件/白棠在码头/事件.txt'),
  finding('事件.触发时间', '历史/事件/秦守讲旧事/事件.txt'),
  finding('事件.触发时间', '历史/事件/补考/事件.txt'),
  finding('开局.方案格式', '历史/开局方案/码头少年.yaml'),
  finding('开局.方案格式', '历史/开局方案/补考之年.yaml'),
  hint('抽样.未执行', '历史'),
  finding('条件.参数', '历史/事件/学修船/事件.txt'),
  finding('档案.出生年', '角色/周岚/档案/周岚·港务期/基本信息.txt'),
  finding('档案.出生年', '角色/灯塔学徒/档案/林汐·学徒期/基本信息.txt'),
  finding('档案.出生年', '角色/灯塔学徒/档案/林汐·守塔期/基本信息.txt'),
  finding('档案.出生年', '角色/灯塔学徒/档案/林汐·少年期/基本信息.txt'),
  finding('档案.出生年', '角色/灯塔学徒/档案/林澜·学徒期/基本信息.txt'),
  finding('档案.出生年', '角色/灯塔学徒/档案/林澜·守塔期/基本信息.txt'),
  finding('档案.出生年', '角色/灯塔学徒/档案/林澜·少年期/基本信息.txt'),
  finding('档案.出生年', '角色/秦守/档案/秦守·守塔期/基本信息.txt'),
  finding('目录.扩展名不符', '设定/纪年.txt'),
  finding('设定.缺少文件', '设定/纪年.yaml'),
], root => rename(root, '设定/纪年.yaml', '设定/纪年.txt'));
invalidCase('目录-5：源文件写包裹标签', [
  finding('技能.可用规则', '技能/灯语/灯语·短讯.txt'),
  hint('抽样.未执行', '历史'),
  finding('条目.形态', '技能/灯语/灯语·短讯.txt'),
  finding('目录.YAML错误', '技能/灯语/灯语·短讯.txt'),
  finding('目录.包裹标签', '技能/灯语/灯语·短讯.txt'),
], async root => {
  const file = path.join(root, shortSkill);
  await fs.writeFile(file, `<技能>\n${await fs.readFile(file, 'utf8')}</技能>\n`);
});
invalidCase('目录-6：装备重复键', [
  hint('抽样.未执行', '历史'),
  finding('条目.形态', '装备/工具/工具·铜扳手.txt'),
  finding('目录.YAML错误', '装备/工具/工具·铜扳手.txt'),
], root => fs.appendFile(path.join(root, equipment), '简介: 第二种说法。\n'));
invalidCase('目录-7：分类说明为空壳', [
  hint('目录.空壳说明', '技能/灯语/灯语.txt'),
], root => fs.writeFile(path.join(root, '技能/灯语/灯语.txt'), ''));
invalidCase('命名-1：装备ID带点号', [
  finding('命名.非法字符', '装备/工具/工具·铜.扳手.txt'),
  hint('抽样.未执行', '历史'),
], root => write(root, '装备/工具/工具·铜.扳手.txt', {装备ID: '工具·铜.扳手', 标签: '工具'}));
invalidCase('命名-2：玩家角色组保留字', [
  finding('命名.保留字', '角色/玩家'),
  hint('抽样.未执行', '历史'),
  finding('角色组.字段', '角色/玩家/角色组.yaml'),
  finding('角色组.缺文件', '角色/玩家/角色组.yaml'),
], root => fs.mkdir(path.join(root, '角色/玩家')));
invalidCase('命名-3：技能ID与文件名不一致', [
  finding('命名.文件名不符', '技能/灯语/灯语·短讯.txt'),
  hint('抽样.未执行', '历史'),
], root => edit(root, shortSkill, value => { value.技能ID = '灯语·快讯'; }));
invalidCase('命名-4：编码样式与本卡中文限制', [
  finding('命名.本卡规则', '势力/官署/hall_01.txt', {说明: ['拉丁字母']}),
  hint('命名.编码样式', '势力/官署/hall_01.txt', {说明: ['编码样式']}),
  hint('抽样.未执行', '历史'),
], root => write(root, '势力/官署/hall_01.txt', {势力ID: 'hall_01', 类型: '官署'}));
invalidCase('命名-5：地标ID超过十二字', [
  hint('命名.过长', '地点/北湾/雾港/雾港北湾东岬旧石阶外侧观潮台.txt'),
], root => {
  const id = '雾港北湾东岬旧石阶外侧观潮台';
  return write(root, `地点/北湾/雾港/${id}.txt`, {地点ID: id, 类型: '地标', 概况: '东岬外侧的石砌观潮台。'});
});
invalidCase('命名-6：技能ID前缀字段不符', [
  finding('命名.本卡规则', '技能/灯语/信号·短讯.txt'),
  hint('抽样.未执行', '历史'),
], async root => {
  const value = await read(root, shortSkill);
  value.技能ID = '信号·短讯';
  await write(root, '技能/灯语/信号·短讯.txt', value);
});
invalidCase('命名补充：势力ID超过十二字', [
  hint('命名.过长', '势力/商会/雾港北湾联合航运商业公会海商.txt'),
], root => {
  const id = '雾港北湾联合航运商业公会海商';
  return write(root, `势力/商会/${id}.txt`, {势力ID: id, 类型: '商会'});
});

test('命名补充：未启用只用中文时放行自然英文专名与短语，精准提示编码样式与超长拉丁 ID', async t => {
  const root = await fixture(t);
  await edit(root, '设定/文本规范.yaml', value => { delete value.ID命名.全部; });

  const allowedIds = [
    'Arthur',
    'Camelot',
    'Saint-Denis',
    'Morgan le Fay',
    'Sword in the Stone',
    'Rebellion of the Eleven Kings',
  ];
  for (const id of allowedIds) {
    await write(root, `势力/商会/${id}.txt`, {势力ID: id, 类型: '商会'});
  }

  const codedIds = [
    'hall_01',
    'ev01',
    'sword-in-stone',
    'kingArthur',
    'SwordInTheStone',
    'NPC',
  ];
  for (const id of codedIds) {
    await write(root, `势力/官署/${id}.txt`, {势力ID: id, 类型: '官署'});
  }

  const longLatinId = 'Coronation of Arthur Pendragon at London'; // 40 chars > 36
  await write(root, `势力/商会/${longLatinId}.txt`, {势力ID: longLatinId, 类型: '商会'});

  const longChineseId = '雾港北湾联合航运商业公会海商'; // 14 chars > 12
  await write(root, `势力/商会/${longChineseId}.txt`, {势力ID: longChineseId, 类型: '商会'});

  const expected = [
    ...FOG_HOIST_HINTS,
    ...codedIds.map(id => hint('命名.编码样式', `势力/官署/${id}.txt`, {说明: ['编码样式']})),
    hint('命名.过长', `势力/商会/${longLatinId}.txt`, {说明: ['超过36字符']}),
    hint('命名.过长', `势力/商会/${longChineseId}.txt`, {说明: ['超过12字']}),
  ];
  assertFindings(await checkWorldbook(root), expected, '英文与中文 ID 规则');
});

test('命名补充：checkId 覆盖连字符、数字、驼峰与长度边界', () => {
  const noRulesDecl = {textRules: {}};
  const check = id => checkId(id, 'f', '事件ID', true, noRulesDecl).map(item => [item.规则, item.说明]);

  for (const id of ['Arthur', 'Camelot', 'Excalibur', 'forest', 'Saint-Denis', 'Jean-Luc', 'Morgan le Fay', 'Sword in the Stone', 'King Lot', 'a'.repeat(36), '灯塔'.repeat(6)]) {
    assert.deepEqual(check(id), [], `期望零提示：${id}`);
  }
  for (const id of ['hall_01', 'npc_guard', '001', 'ch01', 'ev-02', 'A1', 'sword-in-stone', 'ev-a', 'EV-A', '-foo', 'foo--bar', 'kingArthur', 'SwordInTheStone', 'NPC', 'EVT', 'ID']) {
    assert.deepEqual(check(id), [['命名.编码样式', '事件ID呈编码样式']], `期望编码样式提示：${id}`);
  }
  assert.deepEqual(check('a'.repeat(37)), [['命名.过长', '事件ID超过36字符']]);
  assert.deepEqual(check('雾'.repeat(13)), [['命名.过长', '事件ID超过12字']]);
  assert.deepEqual(check('Arthur'), []);
});
