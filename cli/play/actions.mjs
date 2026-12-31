import {unpackCard} from '../../adapter/unpack.mjs';
import {checkWorldbookCore} from '../../checker/core.mjs';
import {compileWorldbook} from '../../core/catalog.mjs';
import {migrateProjectToEnglish} from '../../core/migrate.mjs';
import {resolvePlayNorms, scanNormsPool} from '../../core/norms.mjs';
import {
  buildPlayBookkeeperPrompt, buildPlayContext, commitPlayTurn, exportPlayToCanon,
  formatPlayCast, initCardSession, initSandboxSession, inspectPlayCast,
  normalizePlayPreferences, rollbackPlaySession, summarizePlayState,
} from '../../core/play.mjs';
import {handleConfigAction, readPrefsArg} from './config.mjs';
import {inspectSource} from './inspect.mjs';
import {resolveProjectSlotPath} from '../paths.mjs';
import {
  assertSeparate, createStorage, floorPath, formatLastErrorHint, json, jsonLines,
  loadDefaults, loadTemplates, packExport, summarizePending,
} from './storage.mjs';

function mergeKeptGrowthIntoFloor(targetRecord, keptGrowth, nextState) {
  targetRecord.state = nextState;
  const created = Array.isArray(targetRecord.createdFiles) ? [...targetRecord.createdFiles] : [];
  const moved = Array.isArray(targetRecord.movedFiles) ? [...targetRecord.movedFiles] : [];
  for (const file of keptGrowth.createdFiles ?? []) {
    if (!created.includes(file)) created.push(file);
  }
  for (const entry of keptGrowth.movedFiles ?? []) {
    const {from, to} = entry;
    const createdIdx = created.indexOf(from);
    if (createdIdx !== -1) {
      // 若起点路径本就在目标轮次创建，合并后净效应为直接创建终点路径。
      created.splice(createdIdx, 1);
      if (!created.includes(to)) created.push(to);
      continue;
    }
    const chainIdx = moved.findIndex(item => item.to === from);
    if (chainIdx !== -1) {
      if (moved[chainIdx].from === to) moved.splice(chainIdx, 1);
      else moved[chainIdx] = {from: moved[chainIdx].from, to};
      continue;
    }
    if (!moved.some(item => item.from === from && item.to === to)) {
      moved.push({from, to});
    }
  }
  targetRecord.createdFiles = created;
  targetRecord.movedFiles = moved;
  if (keptGrowth.addedRoles?.length) {
    const expansions = targetRecord.expansions && typeof targetRecord.expansions === 'object' && !Array.isArray(targetRecord.expansions)
      ? {...targetRecord.expansions}
      : {};
    const roles = Array.isArray(expansions.新增角色) ? [...expansions.新增角色] : [];
    for (const id of keptGrowth.addedRoles) {
      if (!roles.includes(id)) roles.push(id);
    }
    expansions.新增角色 = roles;
    targetRecord.expansions = expansions;
  }
}

export async function runAction(action, saveId, flags, io) {
  const {cwd, env, stdout, stderr, fs, path} = io;
  const store = createStorage(fs, path);
  const saves = path.resolve(cwd, flags['saves-dir'] ?? env.YGG_PLAY_SAVES_DIR ?? 'saves');
  const saveDir = action === 'inspect' || !saveId ? null : path.join(saves, saveId);
  const read = file => fs.readFile(path.resolve(cwd, file), 'utf8');
  const readOptional = file => file ? read(file) : '';
  const readJson = async file => JSON.parse(await read(file));
  const emit = (value, code = 0) => { stdout.write(json(value)); return code; };
  const reject = result => { stderr.write(json(result)); return 2; };

  if (action === 'inspect') {
    const outcome = await inspectSource(saveId, flags, io, store);
    return outcome.code === 0 ? emit(outcome.body, 0) : reject(outcome.body);
  }
  const saveRead = file => readJson(path.join(saveDir, file));
  const readChat = async () => (await read(path.join(saveDir, 'chat.jsonl'))).split(/\r?\n/u).filter(Boolean).map(line => JSON.parse(line));
  const writeSnapshot = async (root, result) => {
    if (result.floorRecord) await store.write(root, floorPath(result.floorRecord.floor), json(result.floorRecord));
    await store.write(root, 'state.json', json(result.state));
    await store.write(root, 'session.json', json(result.session));
  };
  const pendingDirFor = id => path.join(saves, '.tmp', id);
  const pendingMetaFor = id => path.join(pendingDirFor(id), 'pending.json');
  const readPending = async id => {
    const file = pendingMetaFor(id);
    if (!await store.stat(file)) return null;
    return JSON.parse(await fs.readFile(file, 'utf8'));
  };
  const writePending = (id, record) => store.writeAtomic(pendingMetaFor(id), json(record));
  const clearPendingDir = async id => {
    const dir = pendingDirFor(id);
    const existed = Boolean(await store.stat(dir));
    if (existed) await fs.rm(dir, {recursive: true, force: true});
    return existed;
  };
  const pendingError = (message, pending, currentFloor) => reject({
    ok: false,
    stage: 'pending',
    errors: [message],
    ...(pending ? {pending: summarizePending(pending, currentFloor)} : {}),
  });

  if (action === 'list') {
    if (!await store.stat(saves)) return emit([]);
    const list = [];
    for (const entry of (await fs.readdir(saves, {withFileTypes: true})).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const dir = path.join(saves, entry.name);
      if (!await store.stat(path.join(dir, 'session.json'))) continue;
      await store.lock(dir, async () => {
        const session = await readJson(path.join(dir, 'session.json'));
        const state = await readJson(path.join(dir, 'state.json'));
        const summary = summarizePlayState(session, state);
        const pending = await readPending(entry.name);
        list.push(pending ? {...summary, pending: summarizePending(pending, session.currentFloor)} : summary);
      });
    }
    return emit(list);
  }

  if (action === 'sandbox-init' || action === 'card-init') {
    const sandbox = action === 'sandbox-init';
    const source = sandbox ? path.resolve(cwd, flags.spec) : path.resolve(cwd, flags.source);
    const sourceStat = await fs.stat(source);
    await assertSeparate(source, saveDir, io);
    const directory = !sandbox && sourceStat.isDirectory();
    const wbSlot = directory ? await resolveProjectSlotPath(source, 'worldbook', {fs, path}) : null;
    const direct = directory && !wbSlot.exists;
    const sourceBase = directory ? path.basename(source) : '';
    const project = directory ? direct && (sourceBase === '世界书' || sourceBase === 'worldbook') ? path.dirname(source) : source : null;
    const mounted = directory ? direct ? source : wbSlot.fullPath : null;
    if (project) await assertSeparate(project, saveDir, io);
    const defaults = sandbox ? await loadDefaults(fs) : undefined;
    const spec = sandbox ? await readJson(source) : null;
    const sealOptions = Object.fromEntries([['plan', '方案'], ['worldline', '世界线'], ['time', '开局时间']]
      .filter(([key]) => flags[key]).map(([key, field]) => [field, flags[key]]));
    if (flags.roleplay) sealOptions.玩家 = {模式: '扮演', 扮演角色组: flags.roleplay};
    if (flags['player-spec']) {
      const value = flags['player-spec'].trim();
      sealOptions.玩家 = value.startsWith('{') ? JSON.parse(value) : await readJson(value);
    }
    const preferences = flags.prefs ? await readPrefsArg(flags.prefs, readJson) : undefined;
    await fs.mkdir(saves, {recursive: true});
    return store.lock(saveDir, async () => {
      const result = await store.stageDirectory(saveDir, {force: flags.force}, async root => {
        const ownWorldbook = sandbox || !directory || flags.living;
        let wbDirName = sandbox ? 'worldbook' : '世界书';
        if (directory && ownWorldbook) {
          wbDirName = path.basename(mounted) === 'worldbook' ? 'worldbook' : '世界书';
          await store.copyProject(project, mounted, root);
        } else if (!sandbox && !directory) {
          await unpackCard(source, root, {force: true, fs, path});
          const unpackedWbSlot = await resolveProjectSlotPath(root, 'worldbook', {fs, path});
          wbDirName = unpackedWbSlot.found ?? 'worldbook';
        } else if (directory && !ownWorldbook) {
          wbDirName = path.basename(mounted) === 'worldbook' ? 'worldbook' : '世界书';
        }
        const files = sandbox ? null : await store.readProject(ownWorldbook ? root : project,
          ownWorldbook ? path.join(root, wbDirName) : mounted);
        const initResult = sandbox ? await initSandboxSession({...spec, saveId}, {defaults, preferences})
          : await initCardSession({files, title: directory && !files['卡面.yaml'] && !files['card.yaml'] ? path.basename(project) : undefined,
            saveId, living: Boolean(flags.living), sealOptions, preferences});
        if (!initResult.ok) throw Object.assign(new Error('开局失败'), {result: initResult});
        initResult.session.worldbookDir = ownWorldbook ? path.join(saveDir, wbDirName) : await fs.realpath(mounted);
        initResult.session.projectDir = ownWorldbook ? saveDir : await fs.realpath(project);
        if (sandbox) {
          for (const [file, text] of Object.entries(initResult.files)) await store.write(root, file, text);
          await migrateProjectToEnglish(root, {write: true, fs, path});
          await store.ensureWorldbookRoots(root, 'worldbook');
        } else if (ownWorldbook) {
          await store.ensureWorldbookRoots(root, wbDirName);
        }
        await writeSnapshot(root, initResult);
        await store.write(root, 'chat.jsonl', jsonLines(initResult.chatLines));
        return {...initResult.summary, ok: true, worldbookDir: initResult.session.worldbookDir};
      });
      await clearPendingDir(saveId);
      return emit(result);
    });
  }

  return store.lock(saveDir, async () => {
    const session = await saveRead('session.json');
    const state = await saveRead('state.json');
    if (action === 'status') {
      let catalog = null;
      if (session.worldbookDir) {
        try { ({catalog} = await compileWorldbook(session.worldbookDir, {fs, path})); }
        catch {}
      }
      const summary = summarizePlayState(session, state, catalog);
      const pending = await readPending(saveId);
      return emit(pending ? {...summary, pending: summarizePending(pending, session.currentFloor)} : summary);
    }
    if (action === 'cast') {
      const files = await store.readProject(session.projectDir ?? path.dirname(session.worldbookDir), session.worldbookDir);
      const result = await inspectPlayCast({files, session, state, role: flags.role ?? '', presentOnly: Boolean(flags.present)});
      if (!result.ok) return reject(result);
      const pending = await readPending(saveId);
      if (flags.json) return emit(pending ? {...result, pending: summarizePending(pending, session.currentFloor)} : result);
      const pendingNotice = pending ? `\n（提示：当前存在未结算暂存轮次第 ${pending.pendingFloor} 轮，以上为已保存状态）` : '';
      stdout.write(`${formatPlayCast(result)}${pendingNotice}\n`);
      return 0;
    }
    if (action === 'config') {
      return handleConfigAction({saveId, saveDir, flags, session, store, fs, path, readJson, emit, reject});
    }
    if (action === 'check') {
      const projectRoot = path.dirname(session.worldbookDir);
      const mapSlot = await resolveProjectSlotPath(projectRoot, 'maps', {fs, path});
      const checkBasemapFiles = Boolean(mapSlot.exists);
      const check = await checkWorldbookCore(session.worldbookDir, {sampling: true, fs, path, checkBasemapFiles});
      return emit(check, check.errors.length ? 1 : 0);
    }
    if (action === 'stage') {
      if (flags.clear) {
        const cleared = await clearPendingDir(saveId);
        return emit({ok: true, saveId, cleared, floor: session.currentFloor});
      }
      const input = flags.input ?? await readOptional(flags['input-file']);
      const narration = await read(flags['narration-file']);
      if (!narration.trim()) return reject({ok: false, stage: 'stage', errors: ['正文内容不能为空']});
      const existing = await readPending(saveId);
      if (existing && !flags.force) {
        return pendingError('当前存档已存在未结算的暂存轮次，请先提交或使用 --force 覆盖 / --clear 清除', existing, session.currentFloor);
      }
      if (flags.force) await clearPendingDir(saveId);
      const now = new Date().toISOString();
      const baseFloor = session.currentFloor;
      const pendingFloor = baseFloor + 1;
      const workDir = path.join(pendingDirFor(saveId), `floor-${String(pendingFloor).padStart(4, '0')}`);
      const inputFile = path.join(workDir, 'input.txt');
      const narrationFile = path.join(workDir, 'narration.txt');
      const promptFile = path.join(workDir, 'keep-prompt.json');
      const keepFile = path.join(workDir, 'keep.json');
      await fs.mkdir(workDir, {recursive: true});
      await fs.writeFile(inputFile, input, 'utf8');
      await fs.writeFile(narrationFile, narration, 'utf8');
      const record = {
        saveId,
        baseFloor,
        pendingFloor,
        createdAt: now,
        updatedAt: now,
        workDir,
        inputFile,
        narrationFile,
        promptFile,
        keepFile,
        attempts: 0,
        lastError: null,
      };
      await writePending(saveId, record);
      const warnings = input.trim()
        ? []
        : ['未传入 --input 或 --input-file：本轮玩家输入不会写入 chat.jsonl 且可能影响伏笔唤醒；若本轮有玩家发言请用 --force 补传'];
      return emit({ok: true, saveId, baseFloor, pendingFloor, workDir, inputFile, narrationFile, promptFile, keepFile, createdAt: now,
        ...(warnings.length ? {warnings} : {})});
    }
    const pending = await readPending(saveId);
    if ((action === 'context' || action === 'export') && pending) {
      return pendingError('当前存档存在未结算的暂存轮次，请先完成状态同步提交或执行 stage --clear', pending, session.currentFloor);
    }
    if ((action === 'keep-prompt' || action === 'commit') && flags.pending) {
      if (!pending) return pendingError('当前存档没有待结算的暂存轮次', null, session.currentFloor);
      if (pending.baseFloor !== session.currentFloor) {
        return pendingError(`暂存轮次基于第 ${pending.baseFloor} 轮，与当前第 ${session.currentFloor} 轮不一致`, pending, session.currentFloor);
      }
    }
    if (action === 'commit' && !flags.pending && pending) {
      return pendingError('当前存档存在未结算的暂存轮次，请改用 --pending 提交或先执行 stage --clear', pending, session.currentFloor);
    }
    const files = await store.readProject(session.projectDir ?? path.dirname(session.worldbookDir), session.worldbookDir);
    if (action === 'undo') {
      const targetFloor = flags.to === undefined ? session.currentFloor - 1 : /^\d+$/u.test(flags.to) ? Number(flags.to) : null;
      if (!Number.isInteger(targetFloor) || targetFloor < 0 || targetFloor >= session.currentFloor)
        return reject({ok: false, stage: 'undo', errors: [`目标轮次须为 0 至 ${session.currentFloor - 1} 的整数`]});
      const floors = await Promise.all(Array.from({length: session.currentFloor - targetFloor + 1},
        (_, index) => saveRead(floorPath(targetFloor + index))));
      const keepGrowth = Boolean(flags['keep-growth']);
      const result = rollbackPlaySession({files, session, floors, targetFloor, chatLines: await readChat(), rollbackGrowth: !keepGrowth});
      if (!result.ok) return reject(result);
      const hasKeptGrowth = Boolean(result.keptGrowth && (
        result.keptGrowth.createdFiles.length ||
        result.keptGrowth.movedFiles.length ||
        result.keptGrowth.addedRoles.length
      ));
      await store.stageDirectory(saveDir, {force: true, copy: true}, async root => {
        await store.applyFiles(root, result.fileOps);
        await writeSnapshot(root, result);
        if (keepGrowth && hasKeptGrowth) {
          const targetFile = path.join(root, floorPath(targetFloor));
          const targetRecord = JSON.parse(await fs.readFile(targetFile, 'utf8'));
          mergeKeptGrowthIntoFloor(targetRecord, result.keptGrowth, result.state);
          await store.write(root, floorPath(targetFloor), json(targetRecord));
        }
        await store.write(root, 'chat.jsonl', jsonLines(result.chatLines));
        for (const floor of result.removedFloors) await fs.unlink(path.join(root, floorPath(floor)));
      });
      const hadPending = Boolean(pending);
      await clearPendingDir(saveId);
      return emit({ok: true, ...summarizePlayState(result.session, result.state), removedFloors: result.removedFloors,
        ...(keepGrowth ? {keptGrowth: result.keptGrowth} : {}),
        ...(hadPending ? {clearedPending: true} : {})});
    }
    if (action === 'export') {
      const output = path.resolve(cwd, flags.out);
      await assertSeparate(output, saveDir, io);
      await assertSeparate(output, session.projectDir ?? session.worldbookDir, io);
      const result = await exportPlayToCanon({files, session, state, chatLines: await readChat(), options: {
        planID: flags['plan-id'], adoptPlayer: flags['adopt-player'], promoteEvents: flags['promote-events'],
      }});
      if (!result.ok) return reject(result);
      await fs.mkdir(path.dirname(output), {recursive: true});
      const cardName = await store.lock(output, () => store.stageDirectory(output, {force: flags.force}, async root => {
        await store.writeProject(root, result.files);
        await store.copyThemes(session.projectDir ?? path.dirname(session.worldbookDir), root);
        await store.copyMaps(session.projectDir ?? path.dirname(session.worldbookDir), root);
        await store.copyNorms(session.projectDir ?? path.dirname(session.worldbookDir), root);
        const exportedWbSlot = await resolveProjectSlotPath(root, 'worldbook', {fs, path});
        const exportedWbDir = exportedWbSlot.fullPath ?? path.join(root, 'worldbook');
        const exportedMapSlot = await resolveProjectSlotPath(root, 'maps', {fs, path});
        const checkBasemapFiles = Boolean(exportedMapSlot.exists);
        const check = await checkWorldbookCore(exportedWbDir, {sampling: true, fs, path, checkBasemapFiles});
        if (check.errors.length) throw Object.assign(new Error('导出检查失败'), {result: {ok: false, stage: 'worldbook', errors: check.errors}});
        return flags.pack ? packExport(root, result.faceYaml, {...io, write: store.write}) : null;
      }));
      return emit({ok: true, ...result.summary, output, planID: result.planID, warnings: result.warnings,
        ...(cardName ? {cardFile: path.join(output, cardName)} : {})});
    }
    const input = flags.pending ? await fs.readFile(pending.inputFile, 'utf8') : flags.input ?? await readOptional(flags['input-file']);
    const normsFiles = await store.readNormsFiles(session.projectDir ?? path.dirname(session.worldbookDir));
    const normsPool = scanNormsPool(normsFiles);
    if (action === 'context') {
      const preferences = normalizePlayPreferences(session.preferences);
      const resolvedNorms = resolvePlayNorms(preferences, normsPool);
      const {rendered, audit} = await buildPlayContext({files, state, session, input, templates: await loadTemplates(fs),
        recentMessages: (await readChat()).slice(-12), preferences, normsPool});
      if (flags.json) return emit({saveId, floor: session.currentFloor, preferences, resolvedNorms, rendered, audit});
      stdout.write(`${rendered}\n`);
      return 0;
    }
    const narration = flags.pending ? await fs.readFile(pending.narrationFile, 'utf8') : await read(flags['narration-file']);
    if (action === 'keep-prompt') {
      const hint = flags['hint-file']
        ? await read(flags['hint-file'])
        : flags.pending && pending.lastError
          ? formatLastErrorHint(pending.lastError)
          : '';
      const prompt = {saveId, floor: session.currentFloor, ...await buildPlayBookkeeperPrompt({files, state, input,
        narration, hint, living: session.living, preferences: session.preferences, normsPool})};
      if (!flags.out) return emit(prompt);
      const out = path.resolve(cwd, flags.out);
      const reserved = ['worldbook', '世界书', 'floors', 'session.json', 'state.json', 'chat.jsonl', 'card.yaml', '卡面.yaml', 'yggdrasill.yaml', 'appearance', '外观'];
      for (const file of reserved) await assertSeparate(out, path.join(saveDir, file), io);
      if (session.projectDir && session.projectDir !== saveDir) await assertSeparate(out, session.projectDir, io);
      await store.write(path.dirname(out), path.basename(out), json(prompt));
      return emit({ok: true, out, floor: session.currentFloor});
    }
    if (session.living) {
      const [worldbook, root] = await Promise.all([fs.realpath(session.worldbookDir), fs.realpath(saveDir)]);
      const rel = path.relative(root, worldbook);
      if (rel !== '世界书' && rel !== 'worldbook')
        return reject({ok: false, stage: 'storage', errors: ['动态扩写设定需要存档内独立的世界书副本']});
    }
    const result = await commitPlayTurn({files, session, state, input, narration, keepJson: await read(flags['keep-file']),
      allowPartial: flags['allow-partial']});
    if (!result.ok) {
      if (flags.pending) {
        await writePending(saveId, {
          ...pending,
          attempts: (pending.attempts ?? 0) + 1,
          updatedAt: new Date().toISOString(),
          lastError: {stage: result.stage, errors: result.errors},
        });
      }
      return reject(result);
    }
    await store.stageDirectory(saveDir, {force: true, copy: true}, async root => {
      await store.applyFiles(root, result.fileOps);
      await writeSnapshot(root, result);
      await fs.appendFile(path.join(root, 'chat.jsonl'), jsonLines(result.chatLines), 'utf8');
    });
    if (flags.pending) await clearPendingDir(saveId);
    return emit({ok: true, ...result.summary, 世界扩展: result.expansions, 已写入: result.applied, warnings: result.warnings,
      ...(flags.pending ? {pendingCleared: true} : {})});
  });
}
