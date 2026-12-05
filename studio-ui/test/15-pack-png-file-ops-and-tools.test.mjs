import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {checkWorldbook} from '../../checker/index.mjs';
import {isMap} from '../../core/utils.mjs';
import {loadProject, loadViewData} from '../../view/data.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = path.resolve(HERE, '..');
const REPO_ROOT = path.resolve(STUDIO_ROOT, '..');
const WUGANG_FIXTURE = path.join(REPO_ROOT, 'test', 'fixtures', '雾港');
const SANGUO_EXAMPLE = path.join(REPO_ROOT, 'examples', '三国演义');

async function copyDir(src, dst) {
  await fs.mkdir(dst, {recursive: true});
  for (const entry of await fs.readdir(src, {withFileTypes: true})) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) await copyDir(s, d);
    else if (entry.isFile()) await fs.copyFile(s, d);
  }
}

async function loadTsModule(relPath) {
  const res = await build({
    entryPoints: [path.join(STUDIO_ROOT, relPath)],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
  });
  const dataUrl = `data:text/javascript;base64,${Buffer.from(res.outputFiles[0].text, 'utf8').toString('base64')}`;
  return import(dataUrl);
}

async function loadEnrichedViewSnapshot(worldbookDir) {
  const [view, project] = await Promise.all([
    loadViewData(worldbookDir),
    loadProject(worldbookDir),
  ]);
  const decl = project.decl;
  return {
    ...view,
    声明: {
      ...view.声明,
      条目库: isMap(decl?.libraries) ? decl.libraries : {},
      角色分类: isMap(decl?.roleClasses) ? decl.roleClasses : {},
      等级: isMap(decl?.ladders) ? decl.ladders : {},
      能力: isMap(decl?.ability) ? decl.ability : {},
      文本规范: isMap(decl?.textRules) ? decl.textRules : {},
      词表: isMap(decl?.variables?.词表) ? decl.variables.词表 : {},
      事件结果定义: isMap(decl?.classification?.事件结果) ? decl.classification.事件结果 : {},
    },
  };
}

async function writeTemplateFiles(projectDir, files) {
  for (const file of files) {
    const full = path.join(projectDir, file.path);
    await fs.mkdir(path.dirname(full), {recursive: true});
    await fs.writeFile(full, file.content, 'utf8');
  }
}

test('规范实体模板生成器（事件/两层角色组/条目/事件串/空白文件）在三国演义与雾港中 100% 通过真实 checkWorldbook 0 错误', async () => {
  const tplMod = await loadTsModule('src/utils/entityTemplates.ts');
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ygg-studio-tpl-'));

  try {
    // ID 校验负面用例
    assert.equal(tplMod.validateEntityId('', [], '事件').ok, false);
    assert.equal(tplMod.validateEntityId('含 空格', [], '事件').ok, false);
    assert.equal(tplMod.validateEntityId('含.点号', [], '事件').ok, false);
    assert.equal(tplMod.validateEntityId('含/斜杠', [], '事件').ok, false);
    assert.equal(tplMod.validateEntityId('玩家', [], '角色组').ok, false);
    assert.equal(tplMod.validateEntityId('已存在', ['已存在'], '事件').ok, false);

    // 1. 三国演义副本测试：事件 + 两层角色组 + 地点/装备/势力条目 + 事件串 + 空白文件
    const sanguoCopy = path.join(tmpDir, '三国副本');
    await copyDir(SANGUO_EXAMPLE, sanguoCopy);
    const sgWorldbook = path.join(sanguoCopy, '世界书');
    const sgSnap = await loadEnrichedViewSnapshot(sgWorldbook);

    const sgEvent = tplMod.buildEntityTemplateFiles({kind: 'event', id: '新演义试炼事件'}, sgSnap);
    await writeTemplateFiles(sanguoCopy, sgEvent.files);

    const sgGroup = tplMod.buildEntityTemplateFiles({kind: 'group', id: '新登场谋士'}, sgSnap);
    assert.equal(sgGroup.files.length, 3);
    assert.equal(sgGroup.files[0].path, '世界书/角色/新登场谋士/角色组.yaml');
    assert.equal(sgGroup.files[1].path, '世界书/角色/新登场谋士/基本信息.txt');
    assert.equal(sgGroup.files[2].path, '世界书/角色/新登场谋士/档案/新登场谋士·初期/角色印象.txt');
    await writeTemplateFiles(sanguoCopy, sgGroup.files);

    for (const lib of ['地点', '装备', '势力']) {
      const entry = tplMod.buildEntityTemplateFiles(
        {kind: 'entry', id: `新建${lib}示例`, library: lib},
        sgSnap,
      );
      await writeTemplateFiles(sanguoCopy, entry.files);
    }

    const sgSnapAfter = await loadEnrichedViewSnapshot(sgWorldbook);
    const sgChain = tplMod.buildEntityTemplateFiles(
      {kind: 'chain', id: '新建演义事件串', eventIds: ['新演义试炼事件']},
      sgSnapAfter,
    );
    await writeTemplateFiles(sanguoCopy, sgChain.files);

    const sgBlank = tplMod.buildEntityTemplateFiles(
      {kind: 'blank', relPath: '世界概况/演义模板札记.txt', content: '概况: 演义模板札记。\n'},
      sgSnapAfter,
    );
    assert.equal(sgBlank.primaryFile, '世界书/世界概况/演义模板札记.txt');
    await writeTemplateFiles(sanguoCopy, sgBlank.files);

    const sgCheck = await checkWorldbook(sgWorldbook, {sampling: false});
    assert.equal(
      sgCheck.errors.length,
      0,
      `三国副本按模板新建全实体后须 0 错误，实际：${JSON.stringify(sgCheck.errors)}`,
    );

    // 2. 雾港副本测试：含 上级类型 的地点 + 技能可用规则 的技能 + 船只 + 两层角色组 + 事件 + 空白文件
    const wugangCopy = path.join(tmpDir, '雾港副本');
    await copyDir(WUGANG_FIXTURE, wugangCopy);
    const wgWorldbook = path.join(wugangCopy, '世界书');
    const wgSnap = await loadEnrichedViewSnapshot(wgWorldbook);

    await writeTemplateFiles(
      wugangCopy,
      tplMod.buildEntityTemplateFiles({kind: 'event', id: '雾港新风波'}, wgSnap).files,
    );
    await writeTemplateFiles(
      wugangCopy,
      tplMod.buildEntityTemplateFiles({kind: 'group', id: '新航船大副'}, wgSnap).files,
    );
    for (const lib of ['地点', '技能', '装备', '势力', '船只']) {
      const entry = tplMod.buildEntityTemplateFiles(
        {kind: 'entry', id: `雾港新建${lib}`, library: lib},
        wgSnap,
      );
      await writeTemplateFiles(wugangCopy, entry.files);
    }
    const wgBlank = tplMod.buildEntityTemplateFiles(
      {kind: 'blank', relPath: '世界书/世界概况/雾港模板札记.txt', content: '概况: 雾港模板札记。\n'},
      wgSnap,
    );
    assert.equal(wgBlank.primaryFile, '世界书/世界概况/雾港模板札记.txt');
    await writeTemplateFiles(wugangCopy, wgBlank.files);

    const wgCheck = await checkWorldbook(wgWorldbook, {sampling: false});
    assert.equal(
      wgCheck.errors.length,
      0,
      `雾港副本按模板新建全实体后须 0 错误，实际：${JSON.stringify(wgCheck.errors)}`,
    );

    // 3. 中区标签重命名/删除同步纯函数验证
    const mockTabs = [
      {id: 'view:tree', kind: 'view', viewId: 'tree', title: '世界主树'},
      {
        id: 'file:世界书/角色/甲/角色组.yaml',
        kind: 'file',
        path: '世界书/角色/甲/角色组.yaml',
        title: '角色组.yaml',
        content: 'a',
        savedContent: 'a',
        sha256: '1',
        readonly: false,
      },
      {
        id: 'file:世界书/角色/甲/基本信息.txt',
        kind: 'file',
        path: '世界书/角色/甲/基本信息.txt',
        title: '基本信息.txt',
        content: 'b',
        savedContent: 'b',
        sha256: '2',
        readonly: false,
      },
    ];
    const renamedTabs = tplMod.computeTabsAfterPathRename(
      mockTabs,
      'file:世界书/角色/甲/角色组.yaml',
      '世界书/角色/甲',
      '世界书/角色/乙',
    );
    assert.equal(renamedTabs.nextActiveTabId, 'file:世界书/角色/乙/角色组.yaml');
    assert.equal(renamedTabs.nextTabs[1].path, '世界书/角色/乙/角色组.yaml');
    assert.equal(renamedTabs.nextTabs[2].path, '世界书/角色/乙/基本信息.txt');
    assert.deepEqual(renamedTabs.removedCachePaths, [
      '世界书/角色/甲/角色组.yaml',
      '世界书/角色/甲/基本信息.txt',
    ]);

    const deletedTabs = tplMod.computeTabsAfterPathDelete(
      renamedTabs.nextTabs,
      renamedTabs.nextActiveTabId,
      ['世界书/角色/乙/角色组.yaml', '世界书/角色/乙/基本信息.txt'],
    );
    assert.equal(deletedTabs.nextTabs.length, 1);
    assert.equal(deletedTabs.nextActiveTabId, 'view:tree');
  } finally {
    await fs.rm(tmpDir, {recursive: true, force: true});
  }
});

test('新增控件暗色主题与 appearance: none 守卫', async () => {
  const css = await fs.readFile(path.join(STUDIO_ROOT, 'src', 'styles', 'studio.css'), 'utf8');
  for (const selector of ['.tree-action-btn', '.modal-tab-btn']) {
    const escaped = selector.replace('.', '\\.');
    const rule = css.match(new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`));
    assert.ok(rule, `studio.css 须包含 ${selector}`);
    assert.match(rule[1], /appearance\s*:\s*none\s*;/);
    assert.match(rule[1], /color\s*:\s*var\(--/);
  }
});
