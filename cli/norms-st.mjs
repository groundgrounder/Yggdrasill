import {normalizeNormsCategory, parseNormPresetMarkdown, stringifyNormPreset, validatePresetName} from '../core/norms.mjs';
import {
  buildStPresetConvertPrompt,
  detectStPresetConflicts,
  mergeStPresetEntriesMarkdown,
  parseSillyTavernPreset,
  splitStPresetEntriesDrafts,
  ST_PRESET_MAX_BYTES,
} from '../core/st-preset.mjs';

function stripTopLevelExtensions(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    return {hasExtensions: false, regexScriptCount: 0, strippedBytes: 0};
  }
  if (!Object.hasOwn(doc, 'extensions')) {
    return {hasExtensions: false, regexScriptCount: 0, strippedBytes: 0};
  }
  const ext = doc.extensions;
  const regexScriptCount = Array.isArray(ext?.regex_scripts) ? ext.regex_scripts.length : 0;
  const serialized = JSON.stringify(ext);
  const strippedBytes = serialized === undefined ? 0 : Buffer.byteLength(serialized, 'utf8');
  const hasExtensions = Boolean(
    ext && typeof ext === 'object' ? Object.keys(ext).length > 0 : ext !== undefined && ext !== null,
  );
  delete doc.extensions;
  return {hasExtensions, regexScriptCount, strippedBytes};
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

export async function runImportSt({
  projectDir,
  layout,
  categoryDirFor,
  flags,
  cwd,
  stdout,
  fs,
  path,
  json,
  normsCliError,
  lstatOrNull,
  assertInsideRoot,
  assertNoSymlinkAncestors,
  writeAtomic,
}) {
  const normsRootName = layout?.name ?? 'guidelines';
  const normsLocale = layout?.locale ?? 'en';
  const normsDir = layout?.normsDir ?? path.join(projectDir, normsRootName);
  const resolveCatDir = categoryDirFor ?? (cat => cat);
  const localizeMarkdown = (markdown, category, name) => {
    if (normsLocale !== 'en') return markdown;
    const parsedPreset = parseNormPresetMarkdown(markdown, category, name, `${category}/${name}`);
    return stringifyNormPreset(category, parsedPreset.meta, parsedPreset.body, {locale: 'en'});
  };
  if (!Object.hasOwn(flags, 'file')) {
    throw normsCliError('import-st 必须指定 --file <酒馆预设.json>');
  }
  if (flags['prompt-only'] && flags.save) {
    throw normsCliError('--prompt-only 与 --save 不能同时使用');
  }
  const inputFile = path.resolve(cwd, flags.file);
  const inputStat = await lstatOrNull(fs, inputFile);
  if (!inputStat) throw normsCliError(`找不到酒馆预设文件：${inputFile}`);
  if (inputStat.isSymbolicLink() || !inputStat.isFile()) {
    throw normsCliError(`输入文件须为普通文件且不得为符号链接：${inputFile}`);
  }
  if (inputStat.size > ST_PRESET_MAX_BYTES) {
    throw normsCliError(`预设文件过大（${formatBytes(inputStat.size)}），超过 16 MB 上限`);
  }
  const rawBuf = await fs.readFile(inputFile);
  const byteLength = Buffer.isBuffer(rawBuf) ? rawBuf.byteLength : Buffer.byteLength(rawBuf, 'utf8');
  if (byteLength > ST_PRESET_MAX_BYTES) {
    throw normsCliError(`预设文件过大（${formatBytes(byteLength)}），超过 16 MB 上限`);
  }
  const rawText = Buffer.isBuffer(rawBuf) ? rawBuf.toString('utf8') : String(rawBuf);
  let doc;
  try {
    doc = JSON.parse(rawText.replace(/^\uFEFF/u, ''));
  } catch (error) {
    throw normsCliError(`酒馆预设 JSON 解析失败：${error.message}`);
  }
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
    throw normsCliError('酒馆预设根节点须为 JSON 对象');
  }
  const strippedExtensions = stripTopLevelExtensions(doc);
  const sourceName = path.basename(inputFile, path.extname(inputFile));
  const parsed = parseSillyTavernPreset(doc, {sourceName, strippedExtensions});
  const includeDisabled = Boolean(flags.all);
  const includeShell = Boolean(flags['include-shell']);

  if (flags['prompt-only']) {
    const promptResult = buildStPresetConvertPrompt(parsed, {includeDisabled, includeShell});
    if (flags.json) {
      stdout.write(json({...promptResult, summary: parsed.summary}));
    } else {
      stdout.write(`=== SYSTEM ===\n${promptResult.messages[0].content}\n\n=== USER ===\n${promptResult.messages[1].content}\n`);
    }
    return 0;
  }

  if (flags.save && flags.split) {
    const splitResult = splitStPresetEntriesDrafts(parsed, {
      includeDisabled,
      includeShell,
      ...(Object.hasOwn(flags, 'name') ? {name: flags.name} : {}),
    });
    const targets = [];
    for (const draft of splitResult.drafts) {
      const catDir = resolveCatDir(draft.category);
      const relPath = `${normsRootName}/${catDir}/${draft.name}.md`;
      await assertNoSymlinkAncestors(fs, path, normsDir, [catDir, `${draft.name}.md`]);
      const targetFile = assertInsideRoot(path, normsDir, path.join(normsDir, catDir, `${draft.name}.md`), '预设文件路径');
      const existingStat = await lstatOrNull(fs, targetFile);
      if (existingStat) {
        if (existingStat.isSymbolicLink() || !existingStat.isFile()) {
          throw normsCliError(`目标预设路径不是普通文件：${targetFile}`);
        }
        if (!flags.force) throw normsCliError(`预设已存在：${relPath}（如需覆盖请加 --force）`);
      }
      targets.push({draft, relPath, targetFile, overwrote: Boolean(existingStat)});
    }
    const savedFiles = [];
    for (const item of targets) {
      const outMarkdown = localizeMarkdown(item.draft.markdown, item.draft.category, item.draft.name);
      await writeAtomic(fs, path, item.targetFile, outMarkdown);
      savedFiles.push({
        category: item.draft.category,
        name: item.draft.name,
        path: item.relPath,
        file: item.targetFile,
        overwrote: item.overwrote,
        charCount: item.draft.charCount,
        meta: item.draft.meta,
      });
    }
    const payload = {
      ok: true,
      saved: true,
      mode: 'split',
      sourceFile: inputFile,
      savedFiles,
      conflicts: splitResult.conflicts,
      selectedCount: splitResult.selectedCount,
      summary: parsed.summary,
      warnings: [...parsed.summary.warnings, ...splitResult.warnings],
    };
    if (flags.json) {
      stdout.write(json(payload));
    } else {
      stdout.write(`已离线拆分保存 ${savedFiles.length} 份预设（共选中 ${splitResult.selectedCount} 条）：\n`);
      for (const f of savedFiles) stdout.write(`  - ${f.path}（${f.charCount} 字）\n`);
      for (const c of splitResult.conflicts) stdout.write(`[互斥提示] ${c.message}\n`);
    }
    return 0;
  }

  if (flags.save) {
    if (!Object.hasOwn(flags, 'category') || !Object.hasOwn(flags, 'name')) {
      throw normsCliError('--save 必须同时指定 --category 与 --name（或使用 --split 按分类拆分）');
    }
    const category = normalizeNormsCategory(flags.category);
    const name = validatePresetName(flags.name, {allowReserved: false, label: `${category}预设名`});
    const merged = mergeStPresetEntriesMarkdown(parsed, {
      category,
      name,
      includeDisabled,
      includeShell,
      ...(Object.hasOwn(flags, 'title') ? {title: flags.title} : {}),
      ...(Object.hasOwn(flags, 'summary') ? {summary: flags.summary} : {}),
    });
    const selectedIdSet = new Set(merged.selectedIds);
    const entryPool = [...parsed.enabledEntries, ...parsed.disabledEntries, ...parsed.filteredEntries];
    const conflicts = detectStPresetConflicts(entryPool.filter(e => selectedIdSet.has(e.id)), {singleFileMode: true});
    const catDir = resolveCatDir(category);
    const relPath = `${normsRootName}/${catDir}/${name}.md`;
    await assertNoSymlinkAncestors(fs, path, normsDir, [catDir, `${name}.md`]);
    const targetFile = assertInsideRoot(path, normsDir, path.join(normsDir, catDir, `${name}.md`), '预设文件路径');
    const existingStat = await lstatOrNull(fs, targetFile);
    if (existingStat) {
      if (existingStat.isSymbolicLink() || !existingStat.isFile()) {
        throw normsCliError(`目标预设路径不是普通文件：${targetFile}`);
      }
      if (!flags.force) throw normsCliError(`预设已存在：${relPath}（如需覆盖请加 --force）`);
    }
    const outMarkdown = localizeMarkdown(merged.markdown, category, name);
    await writeAtomic(fs, path, targetFile, outMarkdown);
    const payload = {
      ok: true,
      saved: true,
      sourceFile: inputFile,
      category,
      name,
      path: relPath,
      file: targetFile,
      overwrote: Boolean(existingStat),
      selectedCount: merged.selectedCount,
      charCount: merged.charCount,
      conflicts,
      summary: parsed.summary,
      warnings: [...parsed.summary.warnings, ...merged.warnings],
    };
    if (flags.json) stdout.write(json(payload));
    else stdout.write(`已离线合并保存${category}预设：${relPath}（${merged.selectedCount} 条，${merged.charCount} 字）\n`);
    return 0;
  }

  const payload = {ok: true, sourceFile: inputFile, ...parsed};
  if (flags.json) {
    stdout.write(json(payload));
    return 0;
  }
  const s = parsed.summary;
  stdout.write(`预设来源：${s.sourceName}（共 ${s.totalPrompts} 条：启用 ${s.enabledCount}，未启用 ${s.disabledCount}，已过滤 ${s.filteredCount}）\n`);
  if (s.unwrappedVarCount > 0) stdout.write(`已解包宏变量：${s.unwrappedVarCount} 项\n`);
  if (s.hasExtensions) {
    stdout.write(`已剥离 extensions：${formatBytes(s.strippedExtensionsBytes)}${s.regexScriptCount > 0 ? `（含 ${s.regexScriptCount} 条正则脚本）` : ''}\n`);
  }
  stdout.write('[启用条目]\n');
  for (const item of parsed.enabledEntries) {
    const skipNote = item.defaultSelected === false ? ' · 默认跳过' : '';
    stdout.write(`  - ${item.name} [${item.categoryHint} · ${item.charCount} 字${skipNote}]\n`);
  }
  if (parsed.conflicts.length > 0) {
    for (const c of parsed.conflicts) stdout.write(`[互斥提示] ${c.message}\n`);
  }
  if (includeDisabled && parsed.disabledEntries.length > 0) {
    stdout.write('[未启用可选条目]\n');
    for (const item of parsed.disabledEntries) {
      stdout.write(`  - ${item.name} [${item.categoryHint} · ${item.charCount} 字]\n`);
    }
  }
  if (s.filteredCount > 0) {
    const breakdown = Object.entries(parsed.filteredBreakdown).map(([k, v]) => `${k}=${v}`).join('，');
    stdout.write(`[已过滤噪声] ${s.filteredCount} 条（${breakdown}）\n`);
  }
  return 0;
}
