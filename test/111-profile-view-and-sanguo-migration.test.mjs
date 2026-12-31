import {execFileSync} from 'node:child_process';
import {assert, test, fs, path, project, fixture} from './helpers.mjs';
import {checkWorldbook} from '../checker/index.mjs';
import {compileWorldbook} from '../core/catalog.mjs';
import {formatYamlText} from '../core/format.mjs';
import {resolveEffectiveBasicInfo, resolveEffectiveInitialAbility} from '../core/profiles.mjs';
import {parseYaml, stringifyYaml} from '../core/yaml.mjs';

const SANGUO_WORLDBOOK = path.join(project, 'examples', 'three-kingdoms', 'worldbook');
const WUGANG_WORLDBOOK = path.join(project, 'test', 'fixtures', '雾港', '世界书');

test('YG-PROF-02-1：旧单层模式（雾港）向后兼容，无组级基本信息且既有分期档案解析 100% 保持', async () => {
  const {catalog, decl} = await compileWorldbook(WUGANG_WORLDBOOK, {fs, path});
  assert.equal(catalog.groups.length, 4);
  for (const group of catalog.groups) {
    assert.equal(Boolean(group.基本信息), false);
    for (const profile of group.档案) {
      const effectiveBasic = resolveEffectiveBasicInfo(group, profile.id, decl);
      assert.deepEqual(effectiveBasic, profile.基本信息 ?? null);
      const effectiveAbility = resolveEffectiveInitialAbility(group, profile.id, decl);
      assert.equal(typeof effectiveAbility, 'object');
    }
  }
});

test('YG-PROF-02-2：两层模式（迁移后三国演义）组级基本信息、分期增量、合并态文本与前置能力继承精确无损', async () => {
  const {catalog, decl} = await compileWorldbook(SANGUO_WORLDBOOK, {fs, path});

  assert.equal(catalog.groups.length, 37);
  const totalProfiles = catalog.groups.reduce((sum, g) => sum + g.档案.length, 0);
  assert.equal(totalProfiles, 45);

  for (const group of catalog.groups) {
    assert.ok(group.基本信息, `${group.id} 应含组级基本信息`);
    assert.equal(group.基本信息文件, `角色/${group.id}/基本信息.txt`);
    assert.ok(group.基本信息原文.length > 0);

    for (const profile of group.档案) {
      const expectedBasic = resolveEffectiveBasicInfo(group, profile.id, decl);
      const formatted = formatYamlText(stringifyYaml(expectedBasic), {kind: {种类: '基本信息'}}).text.trim();
      assert.deepEqual(parseYaml(formatted), expectedBasic);

      const expectedAbility = resolveEffectiveInitialAbility(group, profile.id, decl);
      assert.equal(typeof expectedAbility, 'object');
    }
  }

  // 刘备：4 分期，白身期为增量覆写，其余 3 期继承组级；后 3 期沿前置档案继承初始能力
  const liubei = catalog.groups.find(item => item.id === '刘备');
  assert.ok(liubei);
  const lbBaishen = liubei.档案.find(p => p.id === '刘备·白身期');
  const lbJieyi = liubei.档案.find(p => p.id === '刘备·结义起兵期');
  assert.ok(lbBaishen.基本信息, '白身期应有基本信息增量');
  assert.equal(lbJieyi.基本信息, null, '结义起兵期应全量沿用组级基本信息');
  assert.equal(resolveEffectiveBasicInfo(liubei, '刘备·结义起兵期', decl).姓名, '刘备');
  const lbJieyiAbility = resolveEffectiveInitialAbility(liubei, '刘备·结义起兵期', decl);
  assert.ok(Object.keys(lbJieyiAbility).length > 0);

  // 曹操：骑都尉期为默认档案（沿用组级、声明初始能力），典军校尉期有基本信息增量且全量沿用前置初始能力
  const caocao = catalog.groups.find(item => item.id === '曹操');
  const ccDianjun = caocao.档案.find(p => p.id === '曹操·典军校尉期');
  const ccQiduwei = caocao.档案.find(p => p.id === '曹操·骑都尉期');
  const ccQiduweiReg = caocao.内容.档案.find(p => p.档案ID === '曹操·骑都尉期');
  const ccDianjunReg = caocao.内容.档案.find(p => p.档案ID === '曹操·典军校尉期');
  assert.equal(ccQiduwei.基本信息, null);
  assert.ok(ccDianjun.基本信息);
  assert.equal(ccDianjunReg.初始能力, undefined);
  assert.deepEqual(
    resolveEffectiveInitialAbility(caocao, '曹操·典军校尉期', decl),
    ccQiduweiReg.初始能力,
  );
});

test('YG-PROF-02-3：临时副本合成两层全量继承与部分覆写初始能力判定精确', async t => {
  const root = await fixture(t);
  // 迁移雾港临时副本以产生两层结构，再验证沿前置档案全量继承与覆写
  execFileSync(process.execPath, [path.join(project, 'cli', 'ygg.mjs'), 'migrate', root], {encoding: 'utf8'});
  const groupFile = path.join(root, '角色', '灯塔学徒', '角色组.yaml');
  const groupYaml = parseYaml(await fs.readFile(groupFile, 'utf8'));
  const second = groupYaml.档案.find(item => item.档案ID === '林澜·守塔期');
  assert.ok(second?.前置档案);
  delete second.初始能力;
  await fs.writeFile(groupFile, stringifyYaml(groupYaml));

  const {catalog, decl} = await compileWorldbook(root, {fs, path});
  const group = catalog.groups.find(item => item.id === '灯塔学徒');
  assert.ok(group.基本信息);
  const guardReg = group.内容.档案.find(item => item.档案ID === '林澜·守塔期');
  assert.equal(guardReg.初始能力, undefined);
  assert.deepEqual(resolveEffectiveInitialAbility(group, '林澜·守塔期', decl), {技艺: {灯语: '学徒'}});
});

test('YG-PROF-02-5：examples/three-kingdoms/worldbook 无损迁移验收（0 错误 54 提示、0 重复基线提示、幂等与 context 完整）', async () => {
  const check = await checkWorldbook(SANGUO_WORLDBOOK, {sampling: false});
  assert.equal(check.errors.length, 0);
  assert.equal(check.hints.length, 54);
  assert.equal(check.hints.some(h => h.规则 === '档案.可上提基本信息'), false);
  assert.equal(check.hints.some(h => h.规则 === '档案.重复基线字段'), false);

  const dryRun = execFileSync(
    process.execPath,
    [path.join(project, 'cli', 'ygg.mjs'), 'migrate', SANGUO_WORLDBOOK, '--dry-run', '--json'],
    {encoding: 'utf8'},
  );
  const report = JSON.parse(dryRun);
  assert.equal(report.项目.迁移角色组, 0);
  assert.equal(report.项目.跳过角色组, 37);
  assert.equal(report.项目.已写入, 0);
  assert.equal(report.项目.已删除, 0);

  const ctxRaw = execFileSync(
    process.execPath,
    [
      path.join(project, 'cli', 'ygg.mjs'),
      'context',
      SANGUO_WORLDBOOK,
      '--plan',
      '榜前长叹',
      '--location',
      '涿县',
      '--present',
      '刘备',
      '--present',
      '张飞',
      '--raw',
    ],
    {encoding: 'utf8'},
  );
  assert.ok(ctxRaw.includes('刘备'));
  assert.ok(ctxRaw.includes('张飞'));
  assert.ok(ctxRaw.includes('织席贩履') || ctxRaw.includes('玄德'));
});
