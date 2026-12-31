import defaultFs from 'node:fs/promises';
import defaultPath from 'node:path';
import {
  findNormPreset,
  NORMS_CATEGORIES,
  normalizeNormsCategory,
  normalizeStyleBindingValue,
  normalizeTextNormsValue,
  parseNormPresetMarkdown,
  scanNormsPool,
  stringifyNormPreset,
  stringifyNormsConfig,
  validatePresetName,
} from '../core/norms.mjs';
import {codepointCompare} from '../core/utils.mjs';
import {runImportSt} from './norms-st.mjs';
import {resolveProjectSlotForWrite, resolveProjectSlotPath} from './paths.mjs';

const json = value => `${JSON.stringify(value, null, 2)}\n`;

const EN_CATEGORY_DIRS = Object.freeze({
  文本规范: 'rules',
  文风: 'styles',
  旁白: 'narrators',
});

export function normsCategoryDir(category, locale = 'en') {
  return locale === 'en' ? (EN_CATEGORY_DIRS[category] ?? category) : category;
}

export async function resolveNormsLayout(fs, path, projectDir) {
  const slot = await resolveProjectSlotForWrite(projectDir, 'guidelines', {fs, path});
  return {
    name: slot.name,
    locale: slot.locale,
    exists: slot.exists,
    normsDir: slot.fullPath,
    configFile: slot.locale === 'en' ? 'config.yaml' : '配置.yaml',
  };
}

const ACTIONS = {
  list: {
    values: ['category'],
    flags: ['json'],
    minPos: 0,
    maxPos: 1,
    usage: '[项目目录] [--category <文本规范|文风|旁白>] [--json]',
  },
  show: {
    flags: ['raw', 'json'],
    minPos: 2,
    maxPos: 3,
    usage: '[项目目录] <分类> <预设名> [--raw] [--json]',
  },
  save: {
    values: ['file', 'content', 'title', 'summary'],
    freeValues: ['content', 'title', 'summary'],
    flags: ['force', 'json'],
    minPos: 2,
    maxPos: 3,
    usage: '[项目目录] <分类> <预设名> (--file <文件> | --content <文本>) [--title <标题>] [--summary <简介>] [--force] [--json]',
  },
  delete: {
    flags: ['json'],
    minPos: 2,
    maxPos: 3,
    usage: '[项目目录] <分类> <预设名> [--json]',
  },
  use: {
    values: ['text-norms', 'style'],
    flags: ['json'],
    minPos: 0,
    maxPos: 1,
    usage: '[项目目录] [--text-norms <关闭|内置默认|预设名>] [--style <不限定|预设名>] [--json]',
  },
  'import-st': {
    values: ['file', 'category', 'name', 'title', 'summary'],
    freeValues: ['title', 'summary'],
    flags: ['all', 'split', 'include-shell', 'prompt-only', 'save', 'force', 'json'],
    minPos: 0,
    maxPos: 1,
    usage: '[项目目录] --file <酒馆预设.json> [--all] [--split] [--include-shell] [--category <文本规范|文风|旁白>] [--name <预设名>] [--title <标题>] [--summary <简介>] [--prompt-only] [--save] [--force] [--json]',
  },
};

const actionUsage = (name, def) => `ygg norms ${name} ${def.usage}`;
export const NORMS_USAGE = `用法：\n${Object.entries(ACTIONS).map(([name, def]) => actionUsage(name, def)).join('\n')}\n      ygg norms [--help | -h]\n`;

function normsCliError(message, code = 1) {
  return Object.assign(new Error(message), {
    exitCode: code,
    result: {ok: false, stage: 'norms', errors: [message]},
  });
}

async function lstatOrNull(fs, target) {
  try { return await fs.lstat(target); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

function assertInsideRoot(path, rootDir, targetPath, label) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(targetPath);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw normsCliError(`${label}越出允许目录：${targetPath}`);
  }
  return resolvedTarget;
}

async function writeAtomic(fs, path, filePath, content) {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, {recursive: true});
  const tmp = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`);
  try {
    await fs.writeFile(tmp, content, 'utf8');
    await fs.rename(tmp, filePath);
  } catch (error) {
    await fs.rm(tmp, {force: true}).catch(() => {});
    throw error;
  }
}

async function walkNormsDir(fs, path, dir, prefix, out) {
  const entries = await fs.readdir(dir, {withFileTypes: true});
  entries.sort((a, b) => codepointCompare(a.name, b.name));
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    const stat = await fs.lstat(full);
    if (stat.isSymbolicLink()) throw normsCliError(`不跟随符号链接：${full}`);
    const key = `${prefix}/${entry.name}`;
    if (stat.isDirectory()) {
      await walkNormsDir(fs, path, full, key, out);
    } else if (stat.isFile()) {
      out[key] = await fs.readFile(full, 'utf8');
    } else {
      throw normsCliError(`规范目录仅接受普通文件与目录：${key}`);
    }
  }
}

async function readNormsFilesSafe(fs, path, projectDir) {
  const slot = await resolveProjectSlotPath(projectDir, 'guidelines', {fs, path});
  if (!slot.exists) return {exists: false, normsDir: null, name: null, locale: null, files: {}};
  const normsDir = slot.fullPath;
  const info = await lstatOrNull(fs, normsDir);
  if (!info) return {exists: false, normsDir, name: slot.found, locale: slot.locale, files: {}};
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw normsCliError(`规范目录不是普通目录：${normsDir}`);
  }
  const files = {};
  await walkNormsDir(fs, path, normsDir, slot.found, files);
  return {exists: true, normsDir, name: slot.found, locale: slot.locale, files};
}

function parseArgs(action, args) {
  const def = ACTIONS[action];
  const valueKeys = new Set(def.values ?? []);
  const freeKeys = new Set(def.freeValues ?? []);
  const boolKeys = new Set(def.flags ?? []);
  const flags = Object.create(null);
  const positionals = [];

  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (!token.startsWith('-')) {
      positionals.push(token);
      continue;
    }
    if (!token.startsWith('--')) throw normsCliError(`未知参数：${token}`);
    const key = token.slice(2);
    if (boolKeys.has(key)) {
      if (Object.hasOwn(flags, key)) throw normsCliError(`重复的参数：${token}`);
      flags[key] = true;
    } else if (valueKeys.has(key)) {
      if (Object.hasOwn(flags, key)) throw normsCliError(`重复的参数：${token}`);
      const value = args[++i];
      if (value === undefined || (!freeKeys.has(key) && value.startsWith('--'))) {
        throw normsCliError(`参数缺少值：${token}`);
      }
      flags[key] = value;
    } else {
      throw normsCliError(`未知参数：${token}`);
    }
  }
  if (positionals.length < def.minPos || positionals.length > def.maxPos) {
    throw normsCliError(`位置参数数量不合法（需要 ${def.minPos}–${def.maxPos} 个，实际 ${positionals.length} 个）`);
  }
  return {positionals, flags};
}

function resolveTarget(action, positionals, cwd, path) {
  if (action === 'list' || action === 'use' || action === 'import-st') {
    return {projectDir: positionals[0] ? path.resolve(cwd, positionals[0]) : cwd, categoryRaw: null, presetRaw: null};
  }
  if (positionals.length === 2) {
    return {projectDir: cwd, categoryRaw: positionals[0], presetRaw: positionals[1]};
  }
  return {projectDir: path.resolve(cwd, positionals[0]), categoryRaw: positionals[1], presetRaw: positionals[2]};
}

async function assertNoSymlinkAncestors(fs, path, normsDir, relParts) {
  const normsStat = await lstatOrNull(fs, normsDir);
  if (normsStat && (normsStat.isSymbolicLink() || !normsStat.isDirectory())) {
    throw normsCliError(`规范目录不是普通目录：${normsDir}`);
  }
  let current = normsDir;
  for (let i = 0; i < relParts.length - 1; i += 1) {
    current = path.join(current, relParts[i]);
    const st = await lstatOrNull(fs, current);
    if (st && (st.isSymbolicLink() || !st.isDirectory())) {
      throw normsCliError(`规范子目录不是普通目录：${current}`);
    }
  }
}

export async function runNorms(args, {
  cwd = process.cwd(),
  stdout = process.stdout,
  stderr = process.stderr,
  fs = defaultFs,
  path = defaultPath,
} = {}) {
  const [action, ...rest] = args;
  if (!action || action === '--help' || action === '-h') {
    stdout.write(NORMS_USAGE);
    return 0;
  }
  if (!Object.hasOwn(ACTIONS, action)) {
    stderr.write(`未知规范子命令：${action}\n${NORMS_USAGE}`);
    return 1;
  }
  if (rest.includes('--help') || rest.includes('-h')) {
    stdout.write(`用法：${actionUsage(action, ACTIONS[action])}\n`);
    return 0;
  }

  let parsed;
  try {
    parsed = parseArgs(action, rest);
  } catch (err) {
    if (rest.includes('--json')) {
      stderr.write(json({ok: false, stage: 'usage', errors: [err.message], usage: actionUsage(action, ACTIONS[action])}));
    } else {
      stderr.write(`${err.message}\n用法：${actionUsage(action, ACTIONS[action])}\n`);
    }
    return 1;
  }

  const {flags, positionals} = parsed;
  const {projectDir, categoryRaw, presetRaw} = resolveTarget(action, positionals, cwd, path);
  try {
    const layout = await resolveNormsLayout(fs, path, projectDir);
    if (action === 'import-st') {
      return await runImportSt({
        projectDir,
        layout,
        categoryDirFor: cat => normsCategoryDir(cat, layout.locale),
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
      });
    }
    const normsDir = layout.normsDir;
    const loaded = await readNormsFilesSafe(fs, path, projectDir);
    const pool = scanNormsPool(loaded.files);

    if (action === 'list') {
      const onlyCat = flags.category ? normalizeNormsCategory(flags.category) : null;
      const categories = onlyCat ? [onlyCat] : [...NORMS_CATEGORIES];
      const presets = Object.fromEntries(categories.map(cat => [cat, pool.presets[cat]]));
      const payload = {ok: true, projectDir, hasNormsDir: loaded.exists, config: pool.config, presets, warnings: pool.warnings};
      if (flags.json) stdout.write(json(payload));
      else {
        stdout.write(`作品默认：文本规范=${pool.config.文本规范}，文风=${pool.config.文风}\n`);
        for (const cat of categories) {
          stdout.write(`[${cat}]\n`);
          for (const item of presets[cat]) {
            const desc = item.meta?.简介 || item.meta?.身份 || '';
            const tag = item.readonly ? '内置' : (item.overridesBuiltin ? '项目覆写内置' : '项目');
            stdout.write(`  - ${item.name}（${tag}）${desc ? `：${desc}` : ''}\n`);
          }
        }
      }
      return 0;
    }

    if (action === 'show') {
      const category = normalizeNormsCategory(categoryRaw);
      const preset = findNormPreset(pool, category, presetRaw);
      if (!preset) throw normsCliError(`找不到${category}预设：${presetRaw}`);
      const raw = stringifyNormPreset(category, preset.meta, preset.body, {locale: loaded.locale ?? layout.locale});
      if (flags.json) {
        stdout.write(json({
          ok: true,
          category,
          name: preset.name,
          id: preset.id,
          source: preset.source,
          readonly: preset.readonly,
          ...(preset.path ? {path: preset.path} : {}),
          meta: preset.meta,
          body: preset.body,
          raw,
        }));
      } else if (flags.raw) {
        stdout.write(raw);
      } else {
        stdout.write(`${category} / ${preset.name}（${preset.readonly ? '内置只读' : preset.source}）\n${raw}`);
      }
      return 0;
    }

    if (action === 'save') {
      const category = normalizeNormsCategory(categoryRaw);
      const catDir = normsCategoryDir(category, layout.locale);
      const name = validatePresetName(presetRaw, {allowReserved: false, label: `${category}预设名`});
      const hasFile = Object.hasOwn(flags, 'file');
      const hasContent = Object.hasOwn(flags, 'content');
      if (hasFile === hasContent) throw normsCliError('save 必须且只能指定 --file 或 --content 之一');

      let rawText;
      if (hasFile) {
        const inputFile = path.resolve(cwd, flags.file);
        const inputStat = await lstatOrNull(fs, inputFile);
        if (!inputStat) throw normsCliError(`找不到输入文件：${inputFile}`);
        if (inputStat.isSymbolicLink() || !inputStat.isFile()) {
          throw normsCliError(`输入文件须为普通文件且不得为符号链接：${inputFile}`);
        }
        rawText = await fs.readFile(inputFile, 'utf8');
      } else {
        rawText = flags.content;
      }

      const parsedPreset = parseNormPresetMarkdown(rawText, category, name, `${category}/${name}`);
      const meta = {...parsedPreset.meta};
      if (Object.hasOwn(flags, 'title')) {
        if (category === '旁白') meta.称呼 = flags.title.trim();
        else meta.标题 = flags.title.trim();
      }
      if (Object.hasOwn(flags, 'summary')) {
        if (category === '旁白') meta.身份 = flags.summary.trim();
        else meta.简介 = flags.summary.trim();
      }
      if (!parsedPreset.body && Object.keys(meta).length === 0) {
        throw normsCliError('预设内容不能为空');
      }
      const relPath = `${layout.name}/${catDir}/${name}.md`;
      await assertNoSymlinkAncestors(fs, path, normsDir, [catDir, `${name}.md`]);
      const targetFile = assertInsideRoot(path, normsDir, path.join(normsDir, catDir, `${name}.md`), '预设文件路径');
      const existingStat = await lstatOrNull(fs, targetFile);
      if (existingStat) {
        if (existingStat.isSymbolicLink() || !existingStat.isFile()) {
          throw normsCliError(`目标预设路径不是普通文件：${targetFile}`);
        }
        if (!flags.force) throw normsCliError(`预设已存在：${relPath}（如需覆盖请加 --force）`);
      }
      const output = stringifyNormPreset(category, meta, parsedPreset.body, {locale: layout.locale});
      await writeAtomic(fs, path, targetFile, output);
      const payload = {
        ok: true,
        saved: true,
        category,
        name,
        path: relPath,
        file: targetFile,
        overwrote: Boolean(existingStat),
        meta,
        body: parsedPreset.body,
      };
      if (flags.json) stdout.write(json(payload));
      else stdout.write(`已保存${category}预设：${relPath}\n`);
      return 0;
    }

    if (action === 'delete') {
      const category = normalizeNormsCategory(categoryRaw);
      const catDir = normsCategoryDir(category, layout.locale);
      const safeName = validatePresetName(presetRaw, {allowReserved: true, label: `${category}预设名`});
      if (safeName.toLowerCase() === 'builtin' || safeName === '内置默认') {
        throw normsCliError(`内置${category}预设为只读，不能删除：${safeName}`);
      }
      validatePresetName(safeName, {allowReserved: false, label: `${category}预设名`});
      const relPath = `${layout.name}/${catDir}/${safeName}.md`;
      await assertNoSymlinkAncestors(fs, path, normsDir, [catDir, `${safeName}.md`]);
      const targetFile = assertInsideRoot(path, normsDir, path.join(normsDir, catDir, `${safeName}.md`), '预设文件路径');
      const existingStat = await lstatOrNull(fs, targetFile);
      if (!existingStat) {
        const maybeBuiltin = findNormPreset(pool, category, safeName);
        if (maybeBuiltin?.readonly) throw normsCliError(`内置${category}预设为只读，不能删除：${maybeBuiltin.name}`);
        throw normsCliError(`找不到可删除的项目${category}预设：${safeName}`);
      }
      if (existingStat.isSymbolicLink() || !existingStat.isFile()) {
        throw normsCliError(`目标预设路径不是普通文件：${targetFile}`);
      }
      await fs.unlink(targetFile);

      const resetBindings = [];
      let nextConfig = {...pool.config};
      const configKey = `${layout.name}/${layout.configFile}`;
      const configFile = assertInsideRoot(path, normsDir, path.join(normsDir, layout.configFile), '规范配置文件');
      if (loaded.files[configKey] !== undefined) {
        if (category === '文本规范' && nextConfig.文本规范 === safeName) {
          resetBindings.push({field: '文本规范', from: safeName, to: '关闭'});
          nextConfig.文本规范 = '关闭';
        }
        if (category === '文风' && nextConfig.文风 === safeName) {
          resetBindings.push({field: '文风', from: safeName, to: '不限定'});
          nextConfig.文风 = '不限定';
        }
        if (resetBindings.length > 0) {
          await assertNoSymlinkAncestors(fs, path, normsDir, [layout.configFile]);
          await writeAtomic(fs, path, configFile, stringifyNormsConfig(nextConfig, {locale: layout.locale}));
        }
      }
      const payload = {
        ok: true,
        deleted: true,
        category,
        name: safeName,
        path: relPath,
        file: targetFile,
        resetBindings,
        config: nextConfig,
      };
      if (flags.json) stdout.write(json(payload));
      else {
        const resetNote = resetBindings.length
          ? `，已重置默认绑定：${resetBindings.map(r => `${r.field} ${r.from} → ${r.to}`).join('；')}`
          : '';
        stdout.write(`已删除${category}预设：${relPath}${resetNote}\n`);
      }
      return 0;
    }

    // use
    const hasText = Object.hasOwn(flags, 'text-norms');
    const hasStyle = Object.hasOwn(flags, 'style');
    if (!hasText && !hasStyle) {
      const payload = {ok: true, updated: false, projectDir, hasConfig: pool.hasConfig, config: pool.config};
      if (flags.json) stdout.write(json(payload));
      else stdout.write(`作品默认：文本规范=${pool.config.文本规范}，文风=${pool.config.文风}\n`);
      return 0;
    }
    const nextConfig = {...pool.config};
    if (hasText) {
      const normalized = normalizeTextNormsValue(flags['text-norms'], {allowFollow: false});
      if (normalized !== '关闭' && normalized !== '内置默认' && !findNormPreset(pool, '文本规范', normalized)) {
        throw normsCliError(`找不到文本规范预设：${normalized}`);
      }
      nextConfig.文本规范 = normalized;
    }
    if (hasStyle) {
      const normalized = normalizeStyleBindingValue(flags.style, {allowFollow: false});
      if (normalized !== '不限定' && !findNormPreset(pool, '文风', normalized)) {
        throw normsCliError(`找不到文风预设：${normalized}`);
      }
      nextConfig.文风 = normalized;
    }
    await assertNoSymlinkAncestors(fs, path, normsDir, [layout.configFile]);
    const configFile = assertInsideRoot(path, normsDir, path.join(normsDir, layout.configFile), '规范配置文件');
    const cfgStat = await lstatOrNull(fs, configFile);
    if (cfgStat && (cfgStat.isSymbolicLink() || !cfgStat.isFile())) {
      throw normsCliError(`规范配置文件不是普通文件：${configFile}`);
    }
    await writeAtomic(fs, path, configFile, stringifyNormsConfig(nextConfig, {locale: layout.locale}));
    const payload = {ok: true, updated: true, projectDir, file: configFile, config: nextConfig};
    if (flags.json) stdout.write(json(payload));
    else stdout.write(`已更新规范配置：文本规范=${nextConfig.文本规范}，文风=${nextConfig.文风}\n`);
    return 0;
  } catch (err) {
    const result = err.result ?? {ok: false, stage: err.stage ?? 'norms', errors: err.errors ?? [err.message]};
    if (flags.json) stderr.write(json(result));
    else stderr.write(`错误：${result.errors.join('；')}\n`);
    return err.exitCode ?? 1;
  }
}
