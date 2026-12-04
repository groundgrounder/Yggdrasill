import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {setImmediate, setTimeout} from 'node:timers/promises';
import {build} from '../../node_modules/esbuild/lib/main.js';
import {APP_ROOT, REPO_ROOT, loadBrowserEngineBundle, readDirectoryAsBundle} from './helpers/load-browser-engine.mjs';

const fixture = path.join(REPO_ROOT, 'test/fixtures/雾港');

function textEntry(path, content) {
  return {
    path,
    content,
    sha256: createHash('sha256').update(content).digest('hex'),
    size: Buffer.byteLength(content),
  };
}

function batchFor({hasFace, hasAppearance, hasSettings}, changes) {
  return {hasFace, hasAppearance, hasSettings, updated: [], removed: [], requiresFullReload: false, ...changes};
}

test('单文件批量更新反映在真实检查，三个缓存共享当前版本 Promise，保存回声复用缓存', async () => {
  const {createStudioEngine} = await loadBrowserEngineBundle();
  const engine = createStudioEngine();
  const bundle = await readDirectoryAsBundle(fixture);
  engine.loadDirectoryBundle(bundle);
  const target = bundle.files.find(file => file.path.startsWith('世界书/') && file.path.endsWith('.yaml'));
  assert.ok(target);
  const checkBefore = engine.runCheck();
  const viewBefore = engine.getViewSnapshot();
  const projectBefore = engine.getLoadedProject();
  assert.strictEqual(engine.runCheck(), checkBefore);
  assert.strictEqual(engine.getViewSnapshot(), viewBefore);
  assert.strictEqual(engine.getLoadedProject(), projectBefore);

  const corrupt = textEntry(target.path, 'bad: [\n');
  const edited = batchFor(bundle, {updated: [corrupt]});
  assert.deepEqual(engine.applyChangedFiles(edited), {changed: true, changedPaths: [target.path]});
  assert.deepEqual(engine.readFile(target.path).content, corrupt.content);
  const checkAfter = engine.runCheck();
  assert.notStrictEqual(checkAfter, checkBefore);
  assert.notStrictEqual(engine.getViewSnapshot(), viewBefore);
  assert.notStrictEqual(engine.getLoadedProject(), projectBefore);
  assert.equal((await checkBefore).passed, true);
  await Promise.allSettled([viewBefore, projectBefore, engine.getViewSnapshot(), engine.getLoadedProject()]);
  const updatedCheck = await checkAfter;
  assert.equal(updatedCheck.passed, false);
  assert.ok(updatedCheck.issues.some(issue => issue.项目路径 === target.path));
  assert.strictEqual(engine.runCheck(), checkAfter, '旧版本完成后也不能覆盖当前检查缓存');

  engine.applyFileUpdate(target.path, target.content, target.sha256);
  const savedCheck = engine.runCheck();
  const savedView = engine.getViewSnapshot();
  const savedProject = engine.getLoadedProject();
  const savedVfs = engine.active.dataFs;
  assert.deepEqual(
    engine.applyChangedFiles(batchFor(bundle, {updated: [target], removed: ['世界书/从未存在.yaml']})),
    {changed: false, changedPaths: []},
  );
  assert.strictEqual(engine.active.dataFs, savedVfs);
  assert.strictEqual(engine.runCheck(), savedCheck);
  assert.strictEqual(engine.getViewSnapshot(), savedView);
  assert.strictEqual(engine.getLoadedProject(), savedProject);
  assert.equal((await savedCheck).passed, true);
  await Promise.all([savedView, savedProject]);
});

test('增量删除清理已移除目录的子树、空目录和工作区标记', async () => {
  const {createStudioEngine} = await loadBrowserEngineBundle();
  const engine = createStudioEngine();
  const bundle = await readDirectoryAsBundle(fixture);
  bundle.directories = ['世界书', '世界书/临时', '世界书/临时/空目录'];
  const child = textEntry('世界书/临时/内容.md', 'fixture');
  bundle.files.push(child);
  engine.loadDirectoryBundle(bundle);
  const result = engine.applyChangedFiles(batchFor(bundle, {
    removed: ['世界书/临时', '卡面.yaml'],
    hasFace: false,
  }));
  assert.ok(result.changed);
  assert.ok(result.changedPaths.includes(child.path));
  assert.ok(result.changedPaths.includes('世界书/临时/空目录'));
  assert.throws(() => engine.readFile(child.path), {code: 'file.not_found'});
  assert.equal((await engine.getWorkspace()).hasFace, false);
});

test('桌面桥增量、重试与打包共用队列，Windows 相对路径保留原分隔符', async t => {
  const {createStudioEngine} = await loadBrowserEngineBundle();
  const engine = createStudioEngine();
  const bundle = await readDirectoryAsBundle(fixture);
  const entry = bundle.files.find(file => file.path.startsWith('世界书/') && file.path.endsWith('.yaml'));
  assert.ok(entry);
  const calls = [];
  const delivered = [];
  let batch = batchFor(bundle, {});
  let emit;
  let acknowledgeWrite;
  let incrementalError = false;
  let fullError = false;
  const outputPaths = [];
  const ipc = {
    engine,
    listen: async (event, callback) => {
      assert.equal(event, 'studio://files-changed');
      emit = paths => callback({payload: paths});
      return () => {};
    },
    invoke: async (command, args) => {
      calls.push(command);
      switch (command) {
        case 'studio_open_workspace': return {mode: 'directory'};
        case 'studio_read_workspace_bundle':
          if (fullError) throw {message: 'test sharing violation', code: 'file.read_failed', status: 400};
          return bundle;
        case 'studio_write_pack_output':
          outputPaths.push(args.outputPath);
          return {outputPath: args.outputPath};
        case 'studio_read_changed_files':
          assert.ok(args.paths.length > 0 && args.paths.length <= 64);
          if (incrementalError) throw {message: 'test sharing violation', code: 'file.read_failed', status: 400};
          return batch;
        case 'studio_write_file':
          return new Promise(resolve => {
            acknowledgeWrite = () => resolve(textEntry(args.relPath, args.content));
          });
        default: throw new Error(`意外调用 ${command}`);
      }
    },
  };

  const built = await build({
    entryPoints: [path.join(APP_ROOT, 'src/bridge/tauriBridge.ts')],
    bundle: true,
    format: 'esm',
    write: false,
    plugins: [{
      name: 'test-studio-ipc',
      setup(plugin) {
        plugin.onResolve({filter: /^(@tauri-apps\/|\.\.\/engine\/studioEngine$)/}, args => (
          {path: args.path, namespace: 'mock'}
        ));
        plugin.onLoad({filter: /.*/, namespace: 'mock'}, () => ({
          contents: `
            const ipc = globalThis.__yggStudioIpc;
            export const invoke = ipc.invoke, listen = ipc.listen;
            export const createStudioEngine = () => ipc.engine;
            export const open = () => {}, save = () => {}, prepareUnpackFromCardBytes = () => {}, inspectCardFingerprintsFromBytes = () => {};
          `,
        }));
      },
    }],
  });
  globalThis.__yggStudioIpc = ipc;
  try {
    const {createTauriStudioBridge} = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].contents).toString('base64')}`);
    const bridge = createTauriStudioBridge();
    bridge.onFilesChanged(paths => delivered.push(paths));
    await bridge.openWorkspacePath(fixture);
    assert.deepEqual(calls.splice(0), ['studio_open_workspace', 'studio_read_workspace_bundle']);

    const invalid = textEntry(entry.path, 'invalid: [\n');
    batch = batchFor(bundle, {updated: [invalid]});
    emit([entry.path]);
    await setImmediate();
    assert.deepEqual(calls.splice(0), ['studio_read_changed_files']);
    assert.deepEqual(delivered.splice(0), [[entry.path]]);
    assert.equal((await bridge.runCheck()).passed, false);

    const save = bridge.writeFile(entry.path, entry.content, invalid.sha256);
    await setImmediate();
    batch = batchFor(bundle, {updated: [entry]});
    emit([entry.path]);
    assert.deepEqual(calls, ['studio_write_file']);
    acknowledgeWrite();
    const saved = await save;
    const savedCheck = bridge.runCheck();
    await setImmediate();
    assert.deepEqual(calls.splice(0), ['studio_write_file', 'studio_read_changed_files']);
    assert.deepEqual(delivered, []);
    assert.strictEqual(bridge.runCheck(), savedCheck);
    assert.strictEqual(await savedCheck, saved.check);
    assert.equal(saved.check.passed, true);

    batch = batchFor(bundle, {requiresFullReload: true});
    emit(['世界书/新目录']);
    emit([]);
    emit(Array.from({length: 65}, (_, i) => `世界书/${i}.txt`));
    await setImmediate();
    assert.deepEqual(calls, [
      'studio_read_changed_files', 'studio_read_workspace_bundle',
      'studio_read_workspace_bundle', 'studio_read_workspace_bundle',
    ]);
    assert.deepEqual(delivered.splice(0), [[], [], []]);
    calls.length = 0;

    incrementalError = true;
    const recovered = new Promise(resolve => {
      const stop = bridge.onFilesChanged(() => {
        stop();
        resolve();
      });
    });
    emit([entry.path]);
    await recovered;
    assert.deepEqual(calls.splice(0), ['studio_read_changed_files', 'studio_read_workspace_bundle']);
    assert.deepEqual(delivered.splice(0), [[]]);

    fullError = true;
    let warn;
    const warned = new Promise(resolve => { warn = resolve; });
    t.mock.method(console, 'warn', (...args) => warn(args));
    const oldCheck = bridge.runCheck();
    emit([entry.path]);
    assert.deepEqual(await warned, ['工作区监听刷新失败', 'file.read_failed']);
    assert.deepEqual(calls.splice(0), ['studio_read_changed_files', 'studio_read_workspace_bundle']);
    assert.deepEqual(delivered, []);
    assert.notStrictEqual(bridge.runCheck(), oldCheck);

    fullError = false;
    bundle.projectRoot = 'D:\\';
    bundle.worldbookPath = 'D:\\世界书';
    emit([entry.path]);
    await setImmediate();
    assert.deepEqual(calls.splice(0), ['studio_read_workspace_bundle']);
    assert.deepEqual(delivered.splice(0), [[]]);
    incrementalError = false;
    batch = batchFor(bundle, {});

    let finishPack;
    const packing = new Promise(resolve => { finishPack = resolve; });
    t.mock.method(engine, 'packCardInMemory', () => packing);
    const exportTask = bridge.packCard({outputPath: 'sub/card.json'});
    emit([entry.path]);
    await setTimeout(10);
    assert.deepEqual(calls, []);
    const card = {cardJsonText: '{}', defaultFileName: 'card.json', manifest: {}};
    finishPack(card);
    assert.equal((await exportTask).outputPath, 'D:\\sub\\card.json');
    await setImmediate();
    assert.deepEqual(calls.splice(0), ['studio_write_pack_output', 'studio_read_changed_files']);
    await bridge.packCard();
    await bridge.packCard({outputPath: 'E:\\absolute.json'});
    assert.deepEqual(outputPaths, ['D:\\sub\\card.json', 'D:\\dist\\card.json', 'E:\\absolute.json']);

    bundle.projectRoot = '/work/project';
    bundle.worldbookPath = '/work/project/世界书';
    await bridge.openWorkspacePath('/work/project');
    assert.equal((await bridge.packCard({outputPath: 'card.json'})).outputPath, '/work/project/card.json');
  } finally {
    delete globalThis.__yggStudioIpc;
  }
});
