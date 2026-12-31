import {applyCommands} from '../../core/commands.mjs';
import {buildNovelPlaySeed, buildPlayToNovelDraft, compileNovelWorldbook} from '../../core/novel.mjs';
import {normalizePlayPreferences, summarizePlayState} from '../../core/play.mjs';
import {createProtocol} from '../../core/protocol.mjs';
import {
  assertSeparate,
  createStorage,
  floorPath,
  json as playJson,
  jsonLines,
} from '../play/storage.mjs';
import {scanNovelTree} from '../../core/novel.mjs';
import {
  json,
  loadNovelTree,
  lstatOrNull,
  normalizeChapterArg,
  readNormsFiles,
  readNovelFiles,
  readWorldbookFiles,
  resolveNovelLayout,
  resolveSafeSubpath,
  writeTextFile,
} from './fs.mjs';

const SAVE_ID_RE = /^(?!\.{1,2}$)(?!.*\.$)[\p{L}\p{N}._-]+$/u;

function validateSaveId(saveId) {
  if (
    !saveId ||
    !SAVE_ID_RE.test(saveId) ||
    saveId.startsWith('.') ||
    /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/iu.test(saveId)
  ) {
    throw new Error('存档 ID 须为单段名称，可用汉字、字母、数字、点、下划线与连字符');
  }
  return saveId;
}

export async function runNovelPlayAction({projectDir, chapterPath, flags, cwd, env, stdout, stderr, fs, path}) {
  const saveId = validateSaveId(flags.save);
  const relChapter = normalizeChapterArg(chapterPath);
  const {tree} = await loadNovelTree(fs, path, projectDir);
  const {worldDir, wbDirName, files: worldFiles} = await readWorldbookFiles(fs, path, projectDir);

  const seedResult = await buildNovelPlaySeed(worldFiles, tree, relChapter);
  if (!seedResult.ok) {
    const payload = {ok: false, stage: 'seed', errors: seedResult.errors};
    if (flags.json) stderr.write(json(payload));
    else stderr.write(`从本章扮演开局校验失败：\n${seedResult.errors.map(e => `- ${e}`).join('\n')}\n`);
    return 1;
  }

  const {seed} = seedResult;
  const store = createStorage(fs, path);
  const savesDir = path.resolve(cwd, flags['saves-dir'] ?? env.YGG_PLAY_SAVES_DIR ?? 'saves');
  const saveDir = path.join(savesDir, saveId);
  await assertSeparate(projectDir, saveDir, {fs, path});

  const living = Boolean(flags.living);
  await fs.mkdir(savesDir, {recursive: true});

  const created = await store.lock(saveDir, async () => {
    const result = await store.stageDirectory(saveDir, {force: Boolean(flags.force)}, async root => {
      if (living) {
        await store.copyProject(projectDir, worldDir, root);
        await store.ensureWorldbookRoots(root, wbDirName);
      }
      const mountedFiles = living
        ? await store.readProject(root, path.join(root, wbDirName))
        : worldFiles;
      const compiled = await compileNovelWorldbook(mountedFiles);
      const protocol = createProtocol({catalog: compiled.catalog, decl: compiled.decl});
      let state = protocol.seal(seed.sealOptions);
      const appliedCommands = [];
      if (seed.openingCommands.length > 0) {
        const applied = applyCommands(protocol, state, seed.openingCommands);
        if (applied.失败.length > 0) {
          const errs = applied.失败.map(item => `${item.命令} ${item.错误码}：${item.说明}`);
          throw Object.assign(new Error(errs.join('；')), {result: {ok: false, stage: 'protocol', errors: errs}});
        }
        state = applied.state;
        appliedCommands.push(...seed.openingCommands);
      }

      const now = new Date().toISOString();
      const session = {
        saveId,
        title: `${tree.book?.书名 ? `${tree.book.书名} · ` : ''}${seed.title}`,
        mode: 'card',
        living,
        preferences: normalizePlayPreferences(),
        currentFloor: 0,
        createdAt: now,
        updatedAt: now,
        sourceChapter: relChapter,
        worldbookDir: living ? path.join(saveDir, wbDirName) : await fs.realpath(worldDir),
        projectDir: living ? saveDir : await fs.realpath(projectDir),
      };
      const floorRecord = {
        floor: 0,
        timestamp: now,
        input: '',
        narration: seed.openingSummary,
        keepJson: null,
        expansions: null,
        createdFiles: [],
        movedFiles: [],
        commands: appliedCommands,
        applied: [],
        warnings: seedResult.warnings ?? [],
        state,
      };
      const chatLines = [
        {is_user: false, name: session.title, mes: seed.openingSummary, send_date: now, floor: 0},
      ];

      await store.write(root, floorPath(0), playJson(floorRecord));
      await store.write(root, 'state.json', playJson(state));
      await store.write(root, 'session.json', playJson(session));
      await store.write(root, 'chat.jsonl', jsonLines(chatLines));

      return {
        ok: true,
        saveId,
        saveDir,
        chapterPath: relChapter,
        living,
        worldbookDir: session.worldbookDir,
        seed: {
          worldline: seed.worldline,
          time: seed.time,
          location: seed.location,
          scene: seed.scene,
          present: seed.present,
          roleplay: seed.roleplay,
          historyChoices: seed.historyChoices,
        },
        summary: summarizePlayState(session, state, compiled.catalog),
        warnings: seedResult.warnings ?? [],
      };
    });
    if (flags.force) await fs.rm(path.join(savesDir, '.tmp', saveId), {recursive: true, force: true});
    return result;
  });

  if (flags.json) {
    stdout.write(json(created));
  } else {
    stdout.write(
      `已从章节「${relChapter}」初始化扮演存档：${saveId}（目录：${saveDir}，时间：${seed.time}${seed.location ? `，地点：${seed.location}` : ''}）\n`,
    );
  }
  return 0;
}

export async function runNovelAdaptAction({projectDir, flags, cwd, env, stdout, fs, path}) {
  const saveId = validateSaveId(flags.save);
  const savesDir = path.resolve(cwd, flags['saves-dir'] ?? env.YGG_PLAY_SAVES_DIR ?? 'saves');
  const saveDir = path.join(savesDir, saveId);
  const sessionPath = path.join(saveDir, 'session.json');
  if (!await lstatOrNull(fs, sessionPath)) {
    throw new Error(`找不到扮演存档：${saveDir}`);
  }

  const session = JSON.parse(await fs.readFile(sessionPath, 'utf8'));
  const statePath = path.join(saveDir, 'state.json');
  const state = (await lstatOrNull(fs, statePath)) ? JSON.parse(await fs.readFile(statePath, 'utf8')) : null;
  const chatPath = path.join(saveDir, 'chat.jsonl');
  const chatEntries = (await lstatOrNull(fs, chatPath))
    ? (await fs.readFile(chatPath, 'utf8')).split(/\r?\n/u).filter(Boolean).map(line => JSON.parse(line))
    : [];

  const floorsDir = path.join(saveDir, 'floors');
  const floors = [];
  if (await lstatOrNull(fs, floorsDir)) {
    const entries = (await fs.readdir(floorsDir, {withFileTypes: true}))
      .filter(e => e.isFile() && e.name.endsWith('.json'))
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      floors.push(JSON.parse(await fs.readFile(path.join(floorsDir, entry.name), 'utf8')));
    }
  }

  const parseOptionalInt = (raw, label) => {
    if (raw === undefined) return undefined;
    if (!/^\d+$/u.test(raw)) throw new Error(`--${label} 须为非负整数：${raw}`);
    return Number(raw);
  };
  const fromFloor = parseOptionalInt(flags.from, 'from');
  const toFloor = parseOptionalInt(flags.to, 'to');

  const norms = await readNormsFiles(fs, path, projectDir);
  const novelLoaded = await readNovelFiles(fs, path, projectDir);
  const novelTree = novelLoaded.exists ? scanNovelTree(novelLoaded.files) : null;
  const draftOptions = {saveId, fromFloor, toFloor};
  if (norms.exists || novelTree?.book?.文本规范 || novelTree?.book?.文风预设) {
    draftOptions.normsFiles = norms.files;
    if (novelTree) draftOptions.novelTree = novelTree;
  }

  const draft = buildPlayToNovelDraft(
    {saveId, session, state, floors},
    chatEntries,
    draftOptions,
  );

  let writtenChapterPath = null;
  if (flags['out-chapter'] && !flags['prompt-only']) {
    const rel = normalizeChapterArg(flags['out-chapter']);
    const layout = await resolveNovelLayout(fs, path, projectDir);
    const target = resolveSafeSubpath(path, layout.novelDir, rel, '输出章节路径');
    await writeTextFile(fs, path, target.full, draft.chapterMarkdown);
    writtenChapterPath = `${layout.name}/${target.rel}`;
  }

  const payload = {
    ...draft,
    promptOnly: Boolean(flags['prompt-only']),
    writtenChapterPath,
  };
  if (flags.json) {
    stdout.write(json(payload));
  } else if (flags['prompt-only']) {
    stdout.write(`${draft.messages[0].content}\n\n---\n\n${draft.messages[1].content}\n`);
  } else {
    stdout.write(
      `已解析存档「${saveId}」第 ${draft.range.fromFloor}–${draft.range.toFloor} 轮（规划 ${draft.plan.length} 章）`
      + `${writtenChapterPath ? `，已写入 ${writtenChapterPath}` : ''}\n`,
    );
  }
  return 0;
}
