import {
  applyNovelSyncProposal,
  buildNovelContext,
  buildNovelReviewPrompt,
  buildNovelSyncPrompt,
  checkNovelConsistency,
  compileNovelWorldbook,
  findNovelChapter,
  stringifyNovelMarkdown,
} from '../../core/novel.mjs';
import {stringifyYaml} from '../../core/yaml.mjs';
import {
  applyWorldbookPatch,
  assertSafeSegment,
  json,
  loadNovelTree,
  lstatOrNull,
  nextNumberedPrefix,
  normalizeChapterArg,
  readNormsFiles,
  readWorldbookFiles,
  resolveNovelLayout,
  resolveSafeSubpath,
  sanitizeFileSegment,
  writeTextFile,
} from './fs.mjs';
import {resolveProjectSlotPath} from '../paths.mjs';

export async function runInitAction({projectDir, flags, stdout, fs, path}) {
  const layout = await resolveNovelLayout(fs, path, projectDir);
  const novelDir = layout.novelDir;
  const bookFile = path.join(novelDir, layout.bookFile);
  if (await lstatOrNull(fs, bookFile) && !flags.force) {
    throw new Error(`${layout.bookFile} 已存在：${bookFile}（如需覆盖请使用 --force）`);
  }
  const subdirs = [layout.chaptersDir, layout.branchesDir, layout.notesDir];
  for (const sub of subdirs) {
    await fs.mkdir(path.join(novelDir, sub), {recursive: true});
  }
  const isEn = layout.locale === 'en';
  const bookMeta = isEn
    ? {
      title: flags.title ?? path.basename(projectDir),
      author: flags.author ?? '',
      description: '',
      ...(flags.style ? {default_style: flags.style} : {}),
      export: {formats: ['md', 'txt', 'epub'], language: 'en'},
    }
    : {
      书名: flags.title ?? path.basename(projectDir),
      ...(flags.author ? {作者: flags.author} : {作者: ''}),
      简介: '',
      ...(flags.style ? {默认文风: flags.style} : {}),
      导出: {格式: ['md', 'txt', 'epub'], 语言: 'zh-CN'},
    };
  await writeTextFile(fs, path, bookFile, stringifyYaml(bookMeta, {lineWidth: 0}));
  const payload = {
    ok: true,
    novelDir,
    bookFile,
    createdDirs: subdirs.map(d => `${layout.name}/${d}`),
    book: bookMeta,
  };
  if (flags.json) stdout.write(json(payload));
  else stdout.write(`已初始化小说目录：${novelDir}（书名：${bookMeta.书名 ?? bookMeta.title}）\n`);
  return 0;
}

export async function runListAction({projectDir, flags, stdout, fs, path}) {
  const {tree} = await loadNovelTree(fs, path, projectDir);
  if (flags.branch) {
    const branch = tree.branches.find(b => b.id === flags.branch);
    if (!branch) throw new Error(`找不到番外支线：${flags.branch}`);
    const payload = {
      ok: true,
      branch: {
        id: branch.id,
        title: branch.title,
        meta: branch.meta,
        stats: branch.stats,
        chapters: branch.chapters.map(ch => ({
          path: ch.path,
          title: ch.title,
          status: ch.status,
          words: ch.words,
          accounted: ch.accounted,
          isMultiScene: ch.isMultiScene,
          scenes: ch.scenes.map(s => ({path: s.path, title: s.title, words: s.words})),
        })),
      },
    };
    if (flags.json) stdout.write(json(payload));
    else {
      stdout.write(`支线：${branch.title}（${branch.id}，${branch.stats.chapters} 章，${branch.stats.words} 字）\n`);
      for (const ch of branch.chapters) {
        stdout.write(`  - ${ch.path} | ${ch.title} [${ch.status}] ${ch.words}字${ch.accounted ? ' 已同步' : ''}\n`);
      }
    }
    return 0;
  }

  const payload = {
    ok: true,
    book: tree.book,
    stats: tree.stats,
    mainItems: tree.mainItems.map(item => (
      item.kind === 'volume'
        ? {
            kind: 'volume',
            path: item.path,
            title: item.title,
            words: item.words,
            chapters: item.chapters.map(ch => ({
              path: ch.path,
              title: ch.title,
              status: ch.status,
              words: ch.words,
              accounted: ch.accounted,
              isMultiScene: ch.isMultiScene,
              scenes: ch.scenes.map(s => ({path: s.path, title: s.title, words: s.words})),
            })),
          }
        : {
            kind: 'chapter',
            path: item.path,
            title: item.title,
            status: item.status,
            words: item.words,
            accounted: item.accounted,
            isMultiScene: item.isMultiScene,
            scenes: item.scenes.map(s => ({path: s.path, title: s.title, words: s.words})),
          }
    )),
    branches: tree.branches.map(b => ({
      id: b.id,
      title: b.title,
      stats: b.stats,
      chapters: b.chapters.map(ch => ({path: ch.path, title: ch.title, status: ch.status, words: ch.words, accounted: ch.accounted})),
    })),
    notes: tree.notes.map(n => ({path: n.path, title: n.title, words: n.words})),
  };
  if (flags.json) stdout.write(json(payload));
  else {
    stdout.write(`书名：${tree.book?.书名 || path.basename(projectDir)}（正文 ${tree.stats.mainChapters} 章 / ${tree.stats.mainWords} 字，番外 ${tree.stats.branches} 支线 / ${tree.stats.branchChapters} 章，笔记 ${tree.stats.notes} 篇）\n`);
    for (const item of tree.mainItems) {
      if (item.kind === 'volume') {
        stdout.write(`[卷] ${item.title}（${item.path}，${item.words} 字）\n`);
        for (const ch of item.chapters) {
          stdout.write(`  - ${ch.path} | ${ch.title} [${ch.status}] ${ch.words}字${ch.accounted ? ' 已同步' : ''}\n`);
        }
      } else {
        stdout.write(`- ${item.path} | ${item.title} [${item.status}] ${item.words}字${item.accounted ? ' 已同步' : ''}\n`);
      }
    }
    for (const b of tree.branches) {
      stdout.write(`[番外] ${b.title}（${b.id}，${b.stats.chapters} 章，${b.stats.words} 字）\n`);
    }
  }
  return 0;
}

export async function runNewAction({projectDir, flags, stdout, fs, path}) {
  if (flags.volume && flags.branch) {
    throw new Error('--volume 与 --branch 不能同时使用');
  }
  const layout = await resolveNovelLayout(fs, path, projectDir);
  const novelDir = layout.novelDir;
  const isEn = layout.locale === 'en';
  let targetRelDir = layout.chaptersDir;
  if (flags.branch) {
    const branchId = assertSafeSegment(flags.branch, '支线 ID');
    const candidateDirs = isEn ? ['branches', 'storylines'] : ['番外', '剧情线'];
    let branchDirName = layout.branchesDir;
    let found = false;
    for (const candidate of candidateDirs) {
      if (await lstatOrNull(fs, path.join(novelDir, candidate, branchId))) {
        branchDirName = candidate;
        found = true;
        break;
      }
    }
    if (!found) {
      const branchDir = path.join(novelDir, branchDirName, branchId);
      throw new Error(`找不到番外支线目录：${branchDir}（请先运行 ygg novel branch 创建支线）`);
    }
    targetRelDir = `${branchDirName}/${branchId}`;
  } else if (flags.volume) {
    const vol = assertSafeSegment(flags.volume, '卷目录名');
    targetRelDir = `${layout.chaptersDir}/${vol}`;
  }
  if (flags['chapter-dir']) {
    const chDir = assertSafeSegment(flags['chapter-dir'], '章目录名');
    targetRelDir = `${targetRelDir}/${chDir}`;
  }

  const targetDir = path.join(novelDir, ...targetRelDir.split('/'));
  const width = flags['chapter-dir'] ? 2 : 3;
  const numPrefix = await nextNumberedPrefix(fs, path, targetDir, width);
  const fileName = `${numPrefix}-${sanitizeFileSegment(flags.title)}.md`;
  const relPath = `${targetRelDir}/${fileName}`;
  const fullPath = path.join(targetDir, fileName);
  if (await lstatOrNull(fs, fullPath)) {
    throw new Error(`章节文件已存在：${fullPath}`);
  }

  const present = flags.present
    ? flags.present.split(',').map(s => s.trim()).filter(Boolean)
    : [];
  const frontmatter = isEn
    ? {
      title: flags.title.trim(),
      status: 'draft',
      synopsis: '',
      ...(flags.time ? {time: flags.time.trim()} : {}),
      ...(flags.location ? {location: flags.location.trim()} : {}),
      ...(flags.pov ? {pov: flags.pov.trim()} : {}),
      ...(present.length ? {cast: present} : {}),
      synced: false,
    }
    : {
      标题: flags.title.trim(),
      状态: '草稿',
      梗概: '',
      ...(flags.time ? {时间: flags.time.trim()} : {}),
      ...(flags.location ? {地点: flags.location.trim()} : {}),
      ...(flags.pov ? {视角: flags.pov.trim()} : {}),
      ...(present.length ? {出场: present} : {}),
      已记账: false,
    };
  const bodyStub = isEn ? '<!-- Chapter beats: TBD -->\n' : '<!-- 本章节拍：待填写 -->\n';
  const content = stringifyNovelMarkdown(frontmatter, bodyStub, {locale: layout.locale});
  await writeTextFile(fs, path, fullPath, content);

  const payload = {ok: true, path: relPath, fullPath, frontmatter};
  if (flags.json) stdout.write(json(payload));
  else stdout.write(`已新建章节：${layout.name}/${relPath}\n`);
  return 0;
}

export async function runBranchAction({projectDir, branchId, flags, stdout, fs, path}) {
  const layout = await resolveNovelLayout(fs, path, projectDir);
  const isEn = layout.locale === 'en';
  const safeId = assertSafeSegment(branchId, '支线 ID');
  const historyChoices = {};
  for (const raw of flags.choice ?? []) {
    const sep = raw.indexOf(':');
    if (sep <= 0 || sep === raw.length - 1) {
      throw new Error(`--choice 格式须为 <事件ID>:<分支ID或未发生>：${raw}`);
    }
    const evId = raw.slice(0, sep).trim();
    const val = raw.slice(sep + 1).trim();
    if (!evId || !val) throw new Error(`--choice 格式非法：${raw}`);
    historyChoices[evId] = val;
  }

  // 若项目存在世界书，预先校验世界线/时间/历史选择合法性
  const wbSlot = await resolveProjectSlotPath(projectDir, 'worldbook', {fs, path});
  if (wbSlot.exists && await lstatOrNull(fs, wbSlot.fullPath)) {
    const {files: worldFiles} = await readWorldbookFiles(fs, path, projectDir);
    const compiled = await compileNovelWorldbook(worldFiles);
    if (flags.worldline && !compiled.worldlineIds.has(flags.worldline)) {
      throw new Error(`世界线不存在：${flags.worldline}`);
    }
    if (flags.time && compiled.calendar && !compiled.calendar.time(flags.time)) {
      throw new Error(`基准时间不符合纪年声明（${compiled.calendar.pattern}）：${flags.time}`);
    }
    for (const [evId, choice] of Object.entries(historyChoices)) {
      const ev = compiled.eventMap.get(evId);
      if (!ev) throw new Error(`历史选择事件不存在：${evId}`);
      if (choice !== '未发生' && choice !== 'not_occurred' && !(ev.内容?.分支 ?? []).some(b => b?.分支ID === choice)) {
        throw new Error(`事件「${evId}」不存在分支「${choice}」`);
      }
    }
  }

  const branchDir = path.join(layout.novelDir, layout.branchesDir, safeId);
  const metaFile = path.join(branchDir, layout.branchMetaFile);
  const meta = isEn
    ? {
      title: flags.title.trim(),
      description: flags.premise ? flags.premise.trim() : '',
      ...(flags.worldline ? {base_worldline: flags.worldline.trim()} : {}),
      ...(flags.time ? {base_time: flags.time.trim()} : {}),
      ...(Object.keys(historyChoices).length ? {history_choices: historyChoices} : {}),
    }
    : {
      标题: flags.title.trim(),
      简介: flags.premise ? flags.premise.trim() : '',
      ...(flags.worldline ? {基准世界线: flags.worldline.trim()} : {}),
      ...(flags.time ? {基准时间: flags.time.trim()} : {}),
      ...(Object.keys(historyChoices).length ? {历史选择: historyChoices} : {}),
    };
  await writeTextFile(fs, path, metaFile, stringifyYaml(meta, {lineWidth: 0}));
  const relBranchPath = `${layout.branchesDir}/${safeId}`;
  const payload = {ok: true, branchId: safeId, path: relBranchPath, metaFile, meta};
  if (flags.json) stdout.write(json(payload));
  else stdout.write(`已创建番外支线：${layout.name}/${relBranchPath}/${layout.branchMetaFile}（${meta.标题 ?? meta.title}）\n`);
  return 0;
}

export async function runContextAction({projectDir, chapterPath, flags, stdout, fs, path}) {
  const relChapter = normalizeChapterArg(chapterPath);
  const {tree} = await loadNovelTree(fs, path, projectDir);
  const {files: worldFiles} = await readWorldbookFiles(fs, path, projectDir);
  const norms = await readNormsFiles(fs, path, projectDir);
  const result = await buildNovelContext(worldFiles, tree, relChapter, {normsFiles: norms.files});
  if (flags.json) {
    stdout.write(json(result));
  } else {
    stdout.write(`${result.messages[0].content}\n\n---\n\n${result.messages[1].content}\n`);
  }
  return 0;
}

export async function runCheckAction({projectDir, chapterPath, flags, stdout, fs, path}) {
  const relChapter = chapterPath ? normalizeChapterArg(chapterPath) : null;
  const {tree} = await loadNovelTree(fs, path, projectDir);
  const {files: worldFiles} = await readWorldbookFiles(fs, path, projectDir);
  const checkResult = await checkNovelConsistency(worldFiles, tree, relChapter);

  let deepPrompts = null;
  if (flags['deep-prompt']) {
    const targets = relChapter ? [relChapter] : checkResult.checkedChapters;
    deepPrompts = [];
    for (const target of targets) {
      deepPrompts.push(await buildNovelReviewPrompt(worldFiles, tree, target, checkResult));
    }
  }

  const payload = deepPrompts
    ? {...checkResult, deepPrompts, ...(deepPrompts.length === 1 ? {deepPrompt: deepPrompts[0]} : {})}
    : checkResult;

  if (flags.json) {
    stdout.write(json(payload));
  } else {
    for (const item of checkResult.issues) {
      stdout.write(`${item.severity.toUpperCase()} [${item.rule}] ${item.chapterPath}：${item.title}（${item.evidence}）\n`);
    }
    stdout.write(`摘要：检查 ${checkResult.stats.chapters} 章，${checkResult.stats.errorCount} 错误，${checkResult.stats.warningCount} 警告\n`);
    if (deepPrompts?.length) {
      stdout.write(`已生成 ${deepPrompts.length} 份第 2 层无剧透深度审校提示词（使用 --json 获取完整 messages 与 schema）\n`);
    }
  }
  return checkResult.stats.errorCount > 0 ? 1 : 0;
}

export async function runSyncPromptAction({projectDir, chapterPath, flags, cwd, stdout, fs, path}) {
  const relChapter = normalizeChapterArg(chapterPath);
  const {tree} = await loadNovelTree(fs, path, projectDir);
  const chapter = findNovelChapter(tree, relChapter);
  if (!chapter) throw new Error(`找不到指定章节：${relChapter}`);
  const {files: worldFiles} = await readWorldbookFiles(fs, path, projectDir);
  const result = await buildNovelSyncPrompt(worldFiles, chapter, {chapterPath: relChapter});

  if (flags.out) {
    const outPath = path.resolve(cwd, flags.out);
    await writeTextFile(fs, path, outPath, json(result));
    const summary = {ok: true, chapterPath: relChapter, out: outPath};
    if (flags.json) stdout.write(json(summary));
    else stdout.write(`已写入设定同步提示词：${outPath}\n`);
    return 0;
  }
  if (flags.json) stdout.write(json(result));
  else stdout.write(`${result.system}\n\n---\n\n${result.user}\n`);
  return 0;
}

export async function runSyncApplyAction({projectDir, chapterPath, flags, cwd, stdout, stderr, fs, path}) {
  const relChapter = normalizeChapterArg(chapterPath);
  const layout = await resolveNovelLayout(fs, path, projectDir);
  const targetChapter = resolveSafeSubpath(path, layout.novelDir, relChapter, '章节路径');
  if (!await lstatOrNull(fs, targetChapter.full)) {
    throw new Error(`找不到章节文件：${targetChapter.full}`);
  }
  const chapterText = await fs.readFile(targetChapter.full, 'utf8');
  const proposalText = await fs.readFile(path.resolve(cwd, flags.proposal), 'utf8');
  const {files: worldFiles} = await readWorldbookFiles(fs, path, projectDir);

  const dryRun = Boolean(flags['dry-run']);
  const result = await applyNovelSyncProposal(worldFiles, proposalText, {
    dryRun,
    chapterPath: relChapter,
    chapterText,
  });

  if (!result.ok) {
    if (flags.json) stderr.write(json(result));
    else {
      stderr.write(`设定同步回写被拒绝（${result.stage}）：\n${result.errors.map(e => `- ${e}`).join('\n')}\n`);
      for (const warning of result.warnings ?? []) stderr.write(`提示：${warning}\n`);
    }
    return 1;
  }

  if (!dryRun) {
    await applyWorldbookPatch(fs, path, projectDir, result);
    if (typeof result.updatedChapterMarkdown === 'string') {
      await writeTextFile(fs, path, targetChapter.full, result.updatedChapterMarkdown);
    }
  }

  const payload = {
    ok: true,
    dryRun,
    chapterPath: relChapter,
    accounted: !dryRun,
    applied: result.applied,
    writtenFiles: Object.keys(result.writtenFiles),
    deletedFiles: result.deletedFiles,
    movedFiles: result.movedFiles,
    checkSummary: result.checkSummary,
    warnings: result.warnings ?? [],
  };
  if (flags.json) stdout.write(json(payload));
  else {
    stdout.write(
      `${dryRun ? '[试运行] ' : ''}设定同步完成：新增角色 ${result.applied.newRoles.length}、新条目 ${result.applied.newEntries.length}、动态事件 ${result.applied.dynamicEvents.length}、确认事件 ${result.applied.confirmEvents.length}，写入世界书文件 ${payload.writtenFiles.length} 个${dryRun ? '（未落盘）' : `，已标记 ${relChapter} 为已同步`}\n`,
    );
    for (const warning of payload.warnings) stdout.write(`提示：${warning}\n`);
  }
  return 0;
}
