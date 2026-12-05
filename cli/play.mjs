import defaultFs from 'node:fs/promises';
import defaultPath from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {collectProgram, PROGRAM_TEMPLATES} from '../adapter/manifest.mjs';
import {createMemFs, memPath} from '../adapter/memfs.mjs';
import {packCard} from '../adapter/pack.mjs';
import {buildFaceYaml, inspectCard, UnpackError, unpackCard} from '../adapter/unpack.mjs';
import {checkWorldbook} from '../checker/index.mjs';
import {compileWorldbook} from '../core/catalog.mjs';
import {FIXED_ROOTS} from '../core/contract.mjs';
import {buildPlayBookkeeperPrompt, buildPlayContext, commitPlayTurn, DEFAULT_SANDBOX_FILES,
  exportPlayToCanon, formatPlayCast, initCardSession, initSandboxSession, inspectPlayCast,
  normalizePlayPreferences, rollbackPlaySession, summarizePlayState, updatePlayPreferences} from '../core/play.mjs';
import {parseYaml} from '../core/yaml.mjs';

const repo = fileURLToPath(new URL('..', import.meta.url));
const actions = {
  inspect: {values: ['lorebook', 'out'], flags: ['force'],
    usage: '<来源目录或卡片文件> [--lorebook <世界书文件>] [--out <输出目录>] [--force]'},
  'sandbox-init': {required: ['spec'], values: ['prefs'], flags: ['force'],
    usage: '<saveId> --spec <spec.json> [--prefs <json或文件>] [--force]'},
  'card-init': {required: ['source'], values: ['plan', 'worldline', 'time', 'roleplay', 'player-spec', 'prefs'], flags: ['living', 'force'],
    usage: '<saveId> --source <目录或成品卡> [--plan <ID>] [--worldline <ID>] [--time <纪年>] [--roleplay <角色组ID>] [--player-spec <json>] [--prefs <json或文件>] [--living] [--force]'},
  context: {values: ['input', 'input-file'], flags: ['json'], usage: '<saveId> [--input <文本> | --input-file <文件>] [--json]'},
  stage: {values: ['narration-file', 'input', 'input-file'], flags: ['force', 'clear'],
    usage: '<saveId> (--narration-file <文件> [--input <文本> | --input-file <文件>] [--force] | --clear)'},
  'keep-prompt': {values: ['narration-file', 'input-file', 'hint-file', 'out'], flags: ['pending'],
    usage: '<saveId> (--narration-file <文件> [--input-file <文件>] | --pending) [--hint-file <文件>] [--out <文件>]'},
  commit: {required: ['keep-file'], values: ['narration-file', 'input-file'], flags: ['allow-partial', 'pending'],
    usage: '<saveId> (--narration-file <文件> [--input-file <文件>] | --pending) --keep-file <文件> [--allow-partial]'},
  status: {usage: '<saveId>'},
  cast: {values: ['role'], flags: ['present', 'json'], usage: '<saveId> [--role <角色ID或显示名>] [--present] [--json]'},
  config: {
    values: ['options', 'options-mode', 'style', 'style-preset', 'pov', 'length', 'narrator', 'narrator-name', 'narrator-role', 'narrator-traits', 'narrator-voice', 'prefs'],
    flags: ['clear-style', 'clear-narrator'],
    usage: '<saveId> [--options on|off] [--options-mode text|native] [--style <文本>] [--style-preset <预设>] [--pov <人称>] [--length <篇幅>] [--clear-style] [--narrator on|off] [--narrator-name <称呼>] [--narrator-role <身份>] [--narrator-traits <性格立场>] [--narrator-voice <口吻>] [--clear-narrator] [--prefs <json或文件>]',
  },
  undo: {values: ['to'], usage: '<saveId> [--to <楼层号>]'},
  check: {usage: '<saveId>'},
  list: {usage: ''},
  export: {required: ['out'], values: ['plan-id'], flags: ['adopt-player', 'promote-events', 'pack', 'force'],
    usage: '<saveId> --out <目录> [--plan-id <ID>] [--adopt-player] [--promote-events] [--pack] [--force]'},
};
const usage = (action, definition) => `ygg play ${action}${definition.usage ? ` ${definition.usage}` : ''} [--saves-dir <目录>]`;
const allUsage = Object.entries(actions).map(([action, definition]) => usage(action, definition)).join('\n');
const json = value => `${JSON.stringify(value, null, 2)}\n`;
const jsonLines = records => records.map(record => `${typeof record === 'string' ? record : JSON.stringify(record)}\n`).join('');
const floorPath = floor => `floors/${String(floor).padStart(4, '0')}.json`;
const saveIdPattern = /^(?!\.{1,2}$)(?!.*\.$)[\p{L}\p{N}._-]+$/u;

function parseArgs(action, args) {
  const definition = actions[action];
  const values = new Set(['saves-dir', ...(definition.required ?? []), ...(definition.values ?? [])]);
  const booleans = new Set(definition.flags ?? []);
  const flags = Object.create(null);
  const positionals = [];
  for (let index = 0; index < args.length; index++) {
    const token = args[index];
    if (!token.startsWith('-')) {
      positionals.push(token);
      continue;
    }
    const key = token.slice(2);
    if (!token.startsWith('--') || (!values.has(key) && !booleans.has(key)) || Object.hasOwn(flags, key))
      throw new Error(`未知或重复的参数：${token}`);
    if (booleans.has(key)) flags[key] = true;
    else {
      const value = args[++index];
      if (!value || value.startsWith('--')) throw new Error(`参数缺少值：${token}`);
      flags[key] = value;
    }
  }
  const [saveId] = positionals;
  if (action === 'inspect') {
    if (positionals.length !== 1 || !saveId) throw new Error('请提供 1 个来源目录或卡片文件路径');
    if (flags.force && !flags.out) throw new Error('--force 须与 --out 同时使用');
  } else if (positionals.length !== (action === 'list' ? 0 : 1) || (saveId && (!saveIdPattern.test(saveId) || saveId.startsWith('.')
    || /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/iu.test(saveId)))) {
    throw new Error('存档 ID 须为单段名称，可用汉字、字母、数字、点、下划线与连字符');
  }
  for (const key of definition.required ?? []) if (!flags[key]) throw new Error(`缺少 --${key}`);
  if (flags.input && flags['input-file']) throw new Error('--input 与 --input-file 只能选择一项');
  if (flags.roleplay && flags['player-spec']) throw new Error('--roleplay 与 --player-spec 只能选择一项');
  if (action === 'stage') {
    if (flags.clear) {
      if (flags['narration-file'] || flags.input || flags['input-file'] || flags.force) {
        throw new Error('--clear 不能与 --narration-file、--input、--input-file 或 --force 同时使用');
      }
    } else if (!flags['narration-file']) {
      throw new Error('缺少 --narration-file 或 --clear');
    }
  }
  if (action === 'keep-prompt' || action === 'commit') {
    if (flags.pending) {
      if (flags['narration-file'] || flags['input-file']) {
        throw new Error('--pending 不能与 --narration-file 或 --input-file 同时使用');
      }
    } else if (!flags['narration-file']) {
      throw new Error('缺少 --narration-file 或 --pending');
    }
  }
  return {saveId, flags};
}

function storage(fs, path) {
  async function stat(file) {
    try { return await fs.lstat(file); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  }
  async function write(root, file, data) {
    const target = path.join(root, file);
    await fs.mkdir(path.dirname(target), {recursive: true});
    await fs.writeFile(target, data, 'utf8');
  }
  async function writeAtomic(file, data) {
    const dir = path.dirname(file);
    await fs.mkdir(dir, {recursive: true});
    const temp = path.join(dir, `.${path.basename(file)}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`);
    try {
      await fs.writeFile(temp, data, 'utf8');
      await fs.rename(temp, file);
    } catch (error) {
      await fs.rm(temp, {force: true}).catch(() => {});
      throw error;
    }
  }
  async function listFiles(dir, prefix) {
    const files = [];
    for (const item of await fs.readdir(dir, {withFileTypes: true})) {
      const target = path.join(dir, item.name), key = `${prefix}/${item.name}`;
      if (item.isDirectory()) files.push(...await listFiles(target, key));
      else if (item.isFile()) files.push([key, await fs.readFile(target, 'utf8')]);
      else throw new Error(`世界书仅接受普通文件与目录：${key}`);
    }
    return files;
  }
  async function readProject(project, worldbookDir) {
    const root = await stat(worldbookDir);
    if (!root?.isDirectory() || root.isSymbolicLink()) throw new Error('找不到普通世界书目录');
    const files = await listFiles(worldbookDir, '世界书');
    for (const name of ['卡面.yaml', 'yggdrasill.yaml']) {
      const file = path.join(project, name), info = await stat(file);
      if (!info) continue;
      if (!info.isFile()) throw new Error(`${name} 须为普通文件`);
      files.push([name, await fs.readFile(file, 'utf8')]);
    }
    return Object.fromEntries(files);
  }
  async function copyThemes(source, destination) {
    if (await stat(path.join(source, '外观'))) await fs.cp(path.join(source, '外观'), path.join(destination, '外观'),
      {recursive: true, verbatimSymlinks: true});
  }
  async function ensureWorldbookRoots(root) {
    for (const dir of FIXED_ROOTS) await fs.mkdir(path.join(root, '世界书', dir), {recursive: true});
  }
  async function copyProject(project, worldbookDir, destination) {
    await fs.cp(worldbookDir, path.join(destination, '世界书'), {recursive: true, verbatimSymlinks: true});
    for (const name of ['卡面.yaml', 'yggdrasill.yaml']) {
      const from = path.join(project, name);
      const info = await stat(from);
      if (!info) continue;
      if (!info.isFile()) throw new Error(`${name} 须为普通文件`);
      await fs.copyFile(from, path.join(destination, name));
    }
    await copyThemes(project, destination);
  }
  async function writeProject(root, files) {
    for (const [file, text] of Object.entries(files)) await write(root, file, text);
    await ensureWorldbookRoots(root);
  }
  async function lock(destination, work) {
    const parent = path.dirname(destination);
    const lockDir = path.join(parent, `.${path.basename(destination)}.play-lock`);
    try { await fs.mkdir(lockDir); }
    catch (error) {
      if (error.code === 'EEXIST') throw new Error(`该目录正在执行游玩操作：${destination}`);
      throw error;
    }
    try { return await work(); }
    finally { await fs.rmdir(lockDir); }
  }

  // 写入失败发生在隔离副本中。发布只重命名同一文件系统中的目录，第二步失败时原位放回备份。
  async function stageDirectory(destination, {force, copy = false}, work) {
    const original = await stat(destination);
    if (original && (!force || !original.isDirectory())) throw new Error(`输出目录已存在：${destination}`);
    if (copy && !original) throw new Error(`存档不存在：${destination}`);
    const working = await fs.mkdtemp(path.join(path.dirname(destination), '.play-transaction-'));
    const staged = path.join(working, 'next'), backup = path.join(working, 'previous');
    let preserveBackup = false;
    try {
      await fs.mkdir(staged);
      if (copy) await fs.cp(destination, staged, {recursive: true, verbatimSymlinks: true});
      const result = await work(staged);
      if (original) await fs.rename(destination, backup);
      try { await fs.rename(staged, destination); }
      catch (error) {
        if (original) {
          try { await fs.rename(backup, destination); }
          catch (restoreError) {
            preserveBackup = true;
            throw new Error(`发布失败：${error.message}。原存档位于 ${backup}，还原失败：${restoreError.message}`);
          }
        }
        throw error;
      }
      return result;
    } finally {
      if (!preserveBackup) await fs.rm(working, {recursive: true, force: true});
    }
  }
  async function prune(root, file) {
    const worldbook = path.join(root, '世界书');
    const fixed = new Set(FIXED_ROOTS.map(name => path.join(worldbook, name)));
    let dir = path.dirname(path.join(root, file));
    while (dir !== worldbook && !fixed.has(dir)) {
      try { await fs.rmdir(dir); }
      catch (error) {
        if (error.code === 'ENOTEMPTY' || error.code === 'EEXIST') return;
        if (error.code !== 'ENOENT') throw error;
      }
      dir = path.dirname(dir);
    }
  }
  async function applyFiles(root, {written, deleted}) {
    for (const file of deleted) await fs.unlink(path.join(root, file));
    for (const [file, text] of Object.entries(written)) await write(root, file, text);
    for (const file of deleted) await prune(root, file);
  }
  return {stat, write, writeAtomic, readProject, writeProject, copyProject, copyThemes, ensureWorldbookRoots, lock, stageDirectory, applyFiles};
}

function summarizePending(pending, currentFloor) {
  return {
    baseFloor: pending.baseFloor,
    pendingFloor: pending.pendingFloor,
    createdAt: pending.createdAt,
    updatedAt: pending.updatedAt,
    attempts: pending.attempts ?? 0,
    lastError: pending.lastError ?? null,
    stale: pending.baseFloor !== currentFloor,
    workDir: pending.workDir,
    inputFile: pending.inputFile,
    narrationFile: pending.narrationFile,
    promptFile: pending.promptFile,
    keepFile: pending.keepFile,
  };
}

function formatLastErrorHint(lastError) {
  if (!lastError) return '';
  const items = Array.isArray(lastError.errors)
    ? lastError.errors.map(item => typeof item === 'string'
      ? item
      : item?.说明
        ? `${item.规则 ? `${item.规则}：` : ''}${item.说明}${item.文件 ? `（${item.文件}）` : ''}`
        : JSON.stringify(item))
    : [];
  return [`上次提交失败阶段：${lastError.stage}`, ...items.map(line => `- ${line}`)].join('\n');
}

function inside(parent, child, path) {
  const relative = path.relative(parent, child);
  return !relative || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

async function realTarget(file, {fs, path}) {
  try { return await fs.realpath(file); }
  catch (error) {
    const parent = path.dirname(file);
    if (error.code !== 'ENOENT' || parent === file) throw error;
    return path.join(await realTarget(parent, {fs, path}), path.basename(file));
  }
}

async function assertSeparate(a, b, io) {
  const [left, right] = await Promise.all([realTarget(a, io), realTarget(b, io)]);
  if (inside(left, right, io.path) || inside(right, left, io.path))
    throw new Error(`输入和输出目录不能重叠：${a}、${b}`);
}

async function loadTemplates(fs) {
  return Object.fromEntries(await Promise.all(PROGRAM_TEMPLATES.map(async name =>
    [name, await fs.readFile(new URL(`../templates/${name}.txt`, import.meta.url), 'utf8')])));
}

async function loadDefaults(fs) {
  const defaults = {...DEFAULT_SANDBOX_FILES};
  for (const name of ['事件分类.yaml', '本局变量.yaml']) {
    defaults[`设定/${name}`] = await fs.readFile(new URL(`../defaults/设定/${name}`, import.meta.url), 'utf8');
  }
  return defaults;
}

async function packExport(projectDir, faceYaml, {fs, path, write}) {
  const title = parseYaml(faceYaml).名称;
  if (typeof title !== 'string' || /[<>:"/\\|?*\u0000-\u001f]/u.test(title) || !title.trim() || /[. ]$/u.test(title)) {
    throw new Error('卡面名称不能用作成品文件名');
  }
  const isolated = await fs.mkdtemp(path.join(tmpdir(), 'ygg-play-pack-'));
  const log = [];
  const quiet = {write: line => log.push(line.trimEnd())};
  try {
    for (const item of await collectProgram(repo)) await write(isolated, item.路径, item.text);
    await fs.copyFile(path.join(repo, 'package.json'), path.join(isolated, 'package.json'));
    await fs.symlink(path.join(repo, 'node_modules'), path.join(isolated, 'node_modules'), 'junction');
    const packed = await packCard({projectDir, faceFile: path.join(projectDir, '卡面.yaml'),
      repo: isolated, adapterDir: path.join(isolated, 'adapter'), stdout: quiet, stderr: quiet});
    const name = path.basename(packed.cardFile);
    await fs.copyFile(packed.cardFile, path.join(projectDir, name));
    return name;
  } catch (error) {
    throw new Error([error.message, ...log].filter(Boolean).join('\n'));
  } finally { await fs.rm(isolated, {recursive: true, force: true}); }
}

const compareCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const INSPECT_MAX_CARD_CORE_CHARS = 16000;
const INSPECT_MAX_GREETINGS_CHARS = 16000;
const INSPECT_MAX_LORE_ITEMS = 12;
const INSPECT_MAX_LORE_ITEM_CHARS = 1200;
const INSPECT_MAX_LORE_TOTAL_CHARS = 12000;

function clipText(text, limit) {
  if (text.length <= limit) return {text, truncated: false};
  return {text: text.slice(0, limit), truncated: true};
}

function extractLoreEntryContent(markdown) {
  const marker = '\n## content\n\n';
  const index = markdown.indexOf(marker);
  if (index === -1) return markdown.trimEnd();
  return markdown.slice(index + marker.length).replace(/\r?\n$/u, '');
}

async function summarizeYggdrasillFiles({memFiles, face}) {
  const memFs = createMemFs(memFiles);
  const compiled = await compileWorldbook('/项目/世界书', {fs: memFs, path: memPath});
  const errors = compiled.issues.filter(item => item.级别 === '错误');
  if (errors.length) {
    throw Object.assign(new Error('世界书静态解析失败'), {result: {ok: false, stage: 'inspect', errors}});
  }
  const {catalog} = compiled;
  const worldlines = catalog.worldlines.map(item => item.id).sort(compareCodePoint);
  const faceByPlan = face?.按方案 && typeof face.按方案 === 'object' ? face.按方案 : null;
  const plans = [...catalog.openingPlans]
    .sort((a, b) => compareCodePoint(a.id, b.id))
    .map(plan => {
      const content = plan.内容 && typeof plan.内容 === 'object' ? plan.内容 : {};
      const override = faceByPlan && typeof faceByPlan[plan.id] === 'object' ? faceByPlan[plan.id] : null;
      return {
        id: plan.id,
        name: typeof content.名称 === 'string' && content.名称.trim() ? content.名称.trim() : plan.id,
        openingTime: typeof content.开局时间 === 'string' ? content.开局时间 : null,
        worldline: typeof content.世界线 === 'string' ? content.世界线 : null,
        ...(typeof content.概述 === 'string' && content.概述.trim() ? {summary: content.概述.trim()} : {}),
        ...(override ? {hasFaceOverride: true} : {}),
      };
    });
  const roles = [...catalog.groups]
    .sort((a, b) => compareCodePoint(a.id, b.id))
    .map(group => {
      const content = group.内容 && typeof group.内容 === 'object' ? group.内容 : {};
      return {
        id: group.id,
        displayName: typeof content.显示名 === 'string' && content.显示名.trim() ? content.显示名 : group.id,
        package: typeof content.角色包 === 'string' ? content.角色包 : null,
        category: typeof content.分类 === 'string' ? content.分类 : null,
      };
    });
  const defaultOpening = face?.开局 && typeof face.开局 === 'object' && !Array.isArray(face.开局) ? face.开局 : null;
  return {worldlines, plans, roles, defaultOpening};
}

async function inspectSource(rawSource, flags, io, store) {
  const {cwd, fs, path} = io;
  const fail = errors => ({ok: false, stage: 'inspect', errors: Array.isArray(errors) ? errors : [errors]});
  const source = path.resolve(cwd, rawSource);
  const lorebook = flags.lorebook ? path.resolve(cwd, flags.lorebook) : null;
  const outDir = flags.out ? path.resolve(cwd, flags.out) : null;

  const sourceStat = await store.stat(source);
  if (!sourceStat) return {code: 2, body: fail(`找不到来源路径：${source}`)};
  if (sourceStat.isSymbolicLink()) return {code: 2, body: fail(`拒绝读取符号链接输入：${source}`)};

  if (sourceStat.isDirectory()) {
    if (lorebook) return {code: 2, body: fail('--lorebook 仅适用于普通 SillyTavern 角色卡或独立世界书，不能用于世界树目录')};
    if (outDir) return {code: 2, body: fail('--out 仅用于普通酒馆卡或独立世界书拆包，不能用于世界树目录')};
    const direct = !await store.stat(path.join(source, '世界书'));
    const project = direct && path.basename(source) === '世界书' ? path.dirname(source) : source;
    const worldbookDir = direct ? source : path.join(source, '世界书');
    try {
      const files = await store.readProject(project, worldbookDir);
      const memFiles = Object.fromEntries(
        Object.entries(files)
          .filter(([key]) => key.startsWith('世界书/') || key === 'yggdrasill.yaml')
          .map(([key, text]) => [`/项目/${key}`, text]),
      );
      if (!Object.keys(memFiles).some(key => key.startsWith('/项目/世界书/'))) {
        return {code: 2, body: fail(`目录不是有效的世界树项目或世界书目录：${source}`)};
      }
      const face = Object.hasOwn(files, '卡面.yaml') ? parseYaml(files['卡面.yaml']) : null;
      if (face !== null && (typeof face !== 'object' || Array.isArray(face))) {
        return {code: 2, body: fail('卡面.yaml 须为 YAML 映射')};
      }
      const summary = await summarizeYggdrasillFiles({memFiles, face});
      const title = typeof face?.名称 === 'string' && face.名称.trim() ? face.名称.trim() : path.basename(project);
      return {
        code: 0,
        body: {
          ok: true,
          kind: 'yggdrasill-project',
          source,
          title,
          hasFace: Boolean(face),
          ...summary,
        },
      };
    } catch (error) {
      return {code: 2, body: error.result ?? fail(error.message)};
    }
  }

  if (!sourceStat.isFile()) return {code: 2, body: fail(`来源路径须为普通文件或目录：${source}`)};

  try {
    const inspected = await inspectCard(source, {fs, path});
    if (lorebook) return {code: 2, body: fail('--lorebook 仅适用于普通 SillyTavern 角色卡或独立世界书，不能用于世界树成品卡')};
    if (outDir) return {code: 2, body: fail('--out 仅用于普通酒馆卡或独立世界书拆包；如需解包世界树成品卡请使用 ygg unpack')};
    const face = parseYaml(buildFaceYaml(inspected.card, inspected.bundle));
    const summary = await summarizeYggdrasillFiles({memFiles: inspected.bundle.files, face});
    const title = inspected.cardInfo?.名称 || face?.名称 || inspected.manifest?.卡ID || path.basename(source);
    return {
      code: 0,
      body: {
        ok: true,
        kind: 'yggdrasill-card',
        source,
        format: inspected.format,
        title,
        cardInfo: inspected.cardInfo,
        ...summary,
      },
    };
  } catch (error) {
    const fallbackToSillyTavern = error instanceof UnpackError && (
      error.code === 'unpack.非世界树卡'
      || (error.code === 'unpack.失败' && error.message === '角色卡文件顶层须为 JSON 对象')
    );
    if (!fallbackToSillyTavern) {
      return {code: 2, body: error.result ?? fail(error.message)};
    }
  }

  if (lorebook) {
    const loreStat = await store.stat(lorebook);
    if (!loreStat) return {code: 2, body: fail(`找不到世界书文件：${lorebook}`)};
    if (loreStat.isSymbolicLink() || !loreStat.isFile()) return {code: 2, body: fail(`世界书路径须为普通文件：${lorebook}`)};
  }

  const {unpackCards} = await import('../skills/ygg-migrate/scripts/unpack-card.mjs');
  const inputs = [source, ...(lorebook ? [lorebook] : [])];
  if (outDir) {
    if (outDir === path.parse(outDir).root) return {code: 2, body: fail('输出目录不能是文件系统根目录')};
    const outStat = await store.stat(outDir);
    if (outStat?.isSymbolicLink()) return {code: 2, body: fail(`拒绝写入符号链接输出目录：${outDir}`)};
    try {
      await assertSeparate(source, outDir, io);
      if (lorebook) await assertSeparate(lorebook, outDir, io);
      const manifest = await unpackCards(inputs, outDir, {force: Boolean(flags.force)});
      return {
        code: 0,
        body: {
          ok: true,
          kind: 'sillytavern',
          source,
          inputs,
          out: outDir,
          card: manifest.card,
          features: manifest.features,
          counts: manifest.counts,
          files: {
            manifest: path.join(outDir, 'manifest.json'),
            cardCore: path.join(outDir, 'card-core.md'),
            greetings: path.join(outDir, 'greetings.md'),
            lorebookIndex: path.join(outDir, 'lorebook', 'index.json'),
            lorebookDir: path.join(outDir, 'lorebook'),
          },
          hint: '已完整拆包至输出目录；可按需读取 card-core.md、greetings.md 与 lorebook/ 提炼 spec.json 后执行 ygg play sandbox-init 开热生长沙盒；如需完整多期事件树重构，请使用 世界树·迁移。',
        },
      };
    } catch (error) {
      return {code: 2, body: fail(error.message)};
    }
  }

  const tempOut = await fs.mkdtemp(path.join(tmpdir(), 'ygg-play-inspect-'));
  try {
    const manifest = await unpackCards(inputs, tempOut, {force: true});
    const [rawCardCore, rawGreetings, rawLoreIndex] = await Promise.all([
      fs.readFile(path.join(tempOut, 'card-core.md'), 'utf8'),
      fs.readFile(path.join(tempOut, 'greetings.md'), 'utf8'),
      fs.readFile(path.join(tempOut, 'lorebook', 'index.json'), 'utf8'),
    ]);
    const lorebookIndex = JSON.parse(rawLoreIndex);
    const clippedCore = clipText(rawCardCore, INSPECT_MAX_CARD_CORE_CHARS);
    const clippedGreetings = clipText(rawGreetings, INSPECT_MAX_GREETINGS_CHARS);
    let truncated = clippedCore.truncated || clippedGreetings.truncated;

    const enabledEntries = lorebookIndex.filter(entry => entry.enabled);
    const lorebookPreview = [];
    let totalLoreChars = 0;
    for (const entry of enabledEntries) {
      if (lorebookPreview.length >= INSPECT_MAX_LORE_ITEMS || totalLoreChars >= INSPECT_MAX_LORE_TOTAL_CHARS) {
        truncated = true;
        break;
      }
      const entryMarkdown = await fs.readFile(path.join(tempOut, ...entry.file.split('/')), 'utf8');
      const body = extractLoreEntryContent(entryMarkdown);
      const budget = Math.min(INSPECT_MAX_LORE_ITEM_CHARS, INSPECT_MAX_LORE_TOTAL_CHARS - totalLoreChars);
      const clipped = clipText(body, budget);
      if (clipped.truncated) truncated = true;
      totalLoreChars += clipped.text.length;
      lorebookPreview.push({
        index: entry.index,
        comment: entry.comment,
        constant: entry.constant,
        keys: entry.keys,
        chars: entry.chars,
        content: clipped.text,
        truncated: clipped.truncated,
      });
    }

    const hint = truncated
      ? '内容已按安全上限截断，可传 --out <目录> 完整拆包落盘后按需读取；可依据拆包结果提炼 spec.json 后执行 ygg play sandbox-init 开热生长沙盒；如需完整多期事件树重构，请使用 世界树·迁移。'
      : '可依据上述字段提炼 spec.json 后执行 ygg play sandbox-init 开热生长沙盒；如需完整多期事件树重构，请使用 世界树·迁移。';

    return {
      code: 0,
      body: {
        ok: true,
        kind: 'sillytavern',
        source,
        inputs,
        card: manifest.card,
        features: manifest.features,
        counts: manifest.counts,
        cardCore: clippedCore.text,
        greetings: clippedGreetings.text,
        lorebookIndex,
        lorebookPreview,
        truncated,
        hint,
      },
    };
  } catch (error) {
    return {code: 2, body: fail(error.message)};
  } finally {
    await fs.rm(tempOut, {recursive: true, force: true});
  }
}

function parseToggle(flagName, raw) {
  const value = String(raw ?? '').trim().toLowerCase();
  if (value === 'on' || value === 'true') return true;
  if (value === 'off' || value === 'false') return false;
  throw Object.assign(new Error(`参数 --${flagName} 仅接受 on / off / true / false`), {
    result: {ok: false, stage: 'preferences', errors: [`参数 --${flagName} 仅接受 on / off / true / false`]},
  });
}

function parseOptionsMode(raw) {
  const value = String(raw ?? '').trim().toLowerCase();
  if (value === 'text' || value === 'native') return value;
  throw Object.assign(new Error('参数 --options-mode 仅接受 text / native'), {
    result: {ok: false, stage: 'preferences', errors: ['参数 --options-mode 仅接受 text / native']},
  });
}

async function readPrefsArg(raw, readJson) {
  const value = raw.trim();
  try {
    return value.startsWith('{') ? JSON.parse(value) : await readJson(value);
  } catch (error) {
    throw Object.assign(new Error(`无法解析 --prefs：${error.message}`), {
      result: {ok: false, stage: 'preferences', errors: [`无法解析 --prefs：${error.message}`]},
    });
  }
}

const CONFIG_MOD_FLAGS = [
  'options', 'options-mode', 'style', 'style-preset', 'pov', 'length', 'clear-style',
  'narrator', 'narrator-name', 'narrator-role', 'narrator-traits', 'narrator-voice', 'clear-narrator', 'prefs',
];

async function runAction(action, saveId, flags, io) {
  const {cwd, env, stdout, stderr, fs, path} = io;
  const store = storage(fs, path);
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
    const direct = directory && !await store.stat(path.join(source, '世界书'));
    const project = directory ? direct && path.basename(source) === '世界书' ? path.dirname(source) : source : null;
    const mounted = directory ? direct ? source : path.join(source, '世界书') : null;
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
        if (directory && ownWorldbook) await store.copyProject(project, mounted, root);
        else if (!sandbox && !directory) await unpackCard(source, root, {force: true, fs, path});
        const files = sandbox ? null : await store.readProject(ownWorldbook ? root : project,
          ownWorldbook ? path.join(root, '世界书') : mounted);
        const result = sandbox ? await initSandboxSession({...spec, saveId}, {defaults, preferences})
          : await initCardSession({files, title: directory && !files['卡面.yaml'] ? path.basename(project) : undefined,
            saveId, living: Boolean(flags.living), sealOptions, preferences});
        if (!result.ok) throw Object.assign(new Error('开局失败'), {result});
        result.session.worldbookDir = ownWorldbook ? path.join(saveDir, '世界书') : await fs.realpath(mounted);
        result.session.projectDir = ownWorldbook ? saveDir : await fs.realpath(project);
        if (sandbox) await store.writeProject(root, result.files);
        else if (ownWorldbook) await store.ensureWorldbookRoots(root);
        await writeSnapshot(root, result);
        await store.write(root, 'chat.jsonl', jsonLines(result.chatLines));
        return {...result.summary, ok: true, worldbookDir: result.session.worldbookDir};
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
      const pendingNotice = pending ? `\n（提示：当前存在未结算暂存楼层第 ${pending.pendingFloor} 楼，以上为已落档状态）` : '';
      stdout.write(`${formatPlayCast(result)}${pendingNotice}\n`);
      return 0;
    }
    if (action === 'config') {
      const hasModification = CONFIG_MOD_FLAGS.some(key => Object.hasOwn(flags, key));
      if (!hasModification) {
        return emit({ok: true, saveId, updated: false, preferences: normalizePlayPreferences(session.preferences)});
      }
      const hasStyleFlag = ['style', 'style-preset', 'pov', 'length'].some(key => Object.hasOwn(flags, key));
      const hasNarratorFieldFlag = ['narrator-name', 'narrator-role', 'narrator-traits', 'narrator-voice'].some(key => Object.hasOwn(flags, key));
      const hasNarratorFlag = Object.hasOwn(flags, 'narrator') || hasNarratorFieldFlag;
      if (flags['clear-style'] && hasStyleFlag) {
        return reject({ok: false, stage: 'preferences', errors: ['--clear-style 不能与 --style、--style-preset、--pov 或 --length 同时使用']});
      }
      if (flags['clear-narrator'] && hasNarratorFlag) {
        return reject({ok: false, stage: 'preferences', errors: ['--clear-narrator 不能与 --narrator 或 --narrator-* 参数同时使用']});
      }
      let basePatch = {};
      if (flags.prefs) {
        const parsedPrefs = await readPrefsArg(flags.prefs, readJson);
        if (!parsedPrefs || typeof parsedPrefs !== 'object' || Array.isArray(parsedPrefs)) {
          return reject({ok: false, stage: 'preferences', errors: ['--prefs 须为 JSON 对象']});
        }
        basePatch = {...parsedPrefs};
      }
      if (flags['clear-style'] && Object.hasOwn(basePatch, 'style') && basePatch.style !== undefined && basePatch.style !== null) {
        return reject({ok: false, stage: 'preferences', errors: ['--clear-style 不能与 --prefs 中的 style 同时使用']});
      }
      if (flags['clear-narrator'] && Object.hasOwn(basePatch, 'narratorPersona') && basePatch.narratorPersona !== undefined && basePatch.narratorPersona !== null) {
        return reject({ok: false, stage: 'preferences', errors: ['--clear-narrator 不能与 --prefs 中的 narratorPersona 同时使用']});
      }
      if (Object.hasOwn(flags, 'options')) basePatch.turnOptions = parseToggle('options', flags.options);
      if (Object.hasOwn(flags, 'options-mode')) basePatch.turnOptionsMode = parseOptionsMode(flags['options-mode']);
      if (flags['clear-style']) {
        basePatch.clearStyle = true;
        delete basePatch.style;
      } else if (hasStyleFlag) {
        let stylePatch = {};
        if (Object.hasOwn(basePatch, 'style') && basePatch.style !== undefined) {
          if (basePatch.style === null) {
            return reject({ok: false, stage: 'preferences', errors: ['--prefs 中的 style: null 不能与 --style 相关参数同时使用']});
          }
          if (typeof basePatch.style === 'string') stylePatch = {custom: basePatch.style};
          else if (typeof basePatch.style === 'object' && !Array.isArray(basePatch.style)) stylePatch = {...basePatch.style};
          else return reject({ok: false, stage: 'preferences', errors: ['游玩偏好 style 须为对象或字符串']});
        }
        if (Object.hasOwn(flags, 'style-preset')) stylePatch.preset = flags['style-preset'];
        if (Object.hasOwn(flags, 'style')) stylePatch.custom = flags.style;
        if (Object.hasOwn(flags, 'pov')) stylePatch.pov = flags.pov;
        if (Object.hasOwn(flags, 'length')) stylePatch.length = flags.length;
        basePatch.style = stylePatch;
      }
      if (flags['clear-narrator']) {
        basePatch.clearNarrator = true;
        delete basePatch.narratorPersona;
      } else if (hasNarratorFlag) {
        let narratorPatch = {};
        if (Object.hasOwn(basePatch, 'narratorPersona') && basePatch.narratorPersona !== undefined) {
          if (basePatch.narratorPersona === null) {
            return reject({ok: false, stage: 'preferences', errors: ['--prefs 中的 narratorPersona: null 不能与 --narrator 相关参数同时使用']});
          }
          if (typeof basePatch.narratorPersona !== 'object' || Array.isArray(basePatch.narratorPersona)) {
            return reject({ok: false, stage: 'preferences', errors: ['游玩偏好 narratorPersona 须为对象']});
          }
          narratorPatch = {...basePatch.narratorPersona};
        }
        if (Object.hasOwn(flags, 'narrator-name')) narratorPatch.name = flags['narrator-name'];
        if (Object.hasOwn(flags, 'narrator-role')) narratorPatch.role = flags['narrator-role'];
        if (Object.hasOwn(flags, 'narrator-traits')) narratorPatch.traits = flags['narrator-traits'];
        if (Object.hasOwn(flags, 'narrator-voice')) narratorPatch.voice = flags['narrator-voice'];
        if (Object.hasOwn(flags, 'narrator')) narratorPatch.enabled = parseToggle('narrator', flags.narrator);
        else if (hasNarratorFieldFlag) narratorPatch.enabled = true;
        basePatch.narratorPersona = narratorPatch;
      }
      const updated = updatePlayPreferences(session, basePatch);
      if (!updated.ok) return reject(updated);
      await store.writeAtomic(path.join(saveDir, 'session.json'), json(updated.session));
      return emit({ok: true, saveId, updated: true, preferences: updated.preferences});
    }
    if (action === 'check') {
      const check = await checkWorldbook(session.worldbookDir, {sampling: true, fs, path});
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
        return pendingError('当前存档已存在未结算的暂存楼层，请先提交或使用 --force 覆盖 / --clear 清除', existing, session.currentFloor);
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
      return emit({ok: true, saveId, baseFloor, pendingFloor, workDir, inputFile, narrationFile, promptFile, keepFile, createdAt: now});
    }
    const pending = await readPending(saveId);
    if ((action === 'context' || action === 'export') && pending) {
      return pendingError('当前存档存在未结算的暂存楼层，请先完成记账提交或执行 stage --clear', pending, session.currentFloor);
    }
    if ((action === 'keep-prompt' || action === 'commit') && flags.pending) {
      if (!pending) return pendingError('当前存档没有待结算的暂存楼层', null, session.currentFloor);
      if (pending.baseFloor !== session.currentFloor) {
        return pendingError(`暂存楼层基于第 ${pending.baseFloor} 楼，与当前第 ${session.currentFloor} 楼不一致`, pending, session.currentFloor);
      }
    }
    if (action === 'commit' && !flags.pending && pending) {
      return pendingError('当前存档存在未结算的暂存楼层，请改用 --pending 提交或先执行 stage --clear', pending, session.currentFloor);
    }
    const files = await store.readProject(session.projectDir ?? path.dirname(session.worldbookDir), session.worldbookDir);
    if (action === 'undo') {
      const targetFloor = flags.to === undefined ? session.currentFloor - 1 : /^\d+$/u.test(flags.to) ? Number(flags.to) : null;
      if (!Number.isInteger(targetFloor) || targetFloor < 0 || targetFloor >= session.currentFloor)
        return reject({ok: false, stage: 'undo', errors: [`目标楼层须为 0 至 ${session.currentFloor - 1} 的整数`]});
      const floors = await Promise.all(Array.from({length: session.currentFloor - targetFloor + 1},
        (_, index) => saveRead(floorPath(targetFloor + index))));
      const result = rollbackPlaySession({files, session, floors, targetFloor, chatLines: await readChat()});
      if (!result.ok) return reject(result);
      await store.stageDirectory(saveDir, {force: true, copy: true}, async root => {
        await store.applyFiles(root, result.fileOps);
        await writeSnapshot(root, result);
        await store.write(root, 'chat.jsonl', jsonLines(result.chatLines));
        for (const floor of result.removedFloors) await fs.unlink(path.join(root, floorPath(floor)));
      });
      const hadPending = Boolean(pending);
      await clearPendingDir(saveId);
      return emit({ok: true, ...summarizePlayState(result.session, result.state), removedFloors: result.removedFloors,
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
        const check = await checkWorldbook(path.join(root, '世界书'), {sampling: true, fs, path});
        if (check.errors.length) throw Object.assign(new Error('导出检查失败'), {result: {ok: false, stage: 'worldbook', errors: check.errors}});
        return flags.pack ? packExport(root, result.faceYaml, {...io, write: store.write}) : null;
      }));
      return emit({ok: true, ...result.summary, output, planID: result.planID, warnings: result.warnings,
        ...(cardName ? {cardFile: path.join(output, cardName)} : {})});
    }
    const input = flags.pending ? await fs.readFile(pending.inputFile, 'utf8') : flags.input ?? await readOptional(flags['input-file']);
    if (action === 'context') {
      const preferences = normalizePlayPreferences(session.preferences);
      const {rendered, audit} = await buildPlayContext({files, state, input, templates: await loadTemplates(fs),
        recentMessages: (await readChat()).slice(-12), preferences});
      if (flags.json) return emit({saveId, floor: session.currentFloor, preferences, rendered, audit});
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
        narration, hint, living: session.living, preferences: session.preferences})};
      if (!flags.out) return emit(prompt);
      const out = path.resolve(cwd, flags.out);
      const reserved = ['世界书', 'floors', 'session.json', 'state.json', 'chat.jsonl', '卡面.yaml', 'yggdrasill.yaml', '外观'];
      for (const file of reserved) await assertSeparate(out, path.join(saveDir, file), io);
      if (session.projectDir && session.projectDir !== saveDir) await assertSeparate(out, session.projectDir, io);
      await store.write(path.dirname(out), path.basename(out), json(prompt));
      return emit({ok: true, out, floor: session.currentFloor});
    }
    if (session.living && path.resolve(session.worldbookDir) !== path.join(saveDir, '世界书'))
      return reject({ok: false, stage: 'storage', errors: ['热生长需要存档内独立的世界书副本']});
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

export async function runPlay(args, {cwd = process.cwd(), stdout = process.stdout, stderr = process.stderr,
  fs = defaultFs, path = defaultPath, env = process.env} = {}) {
  const [action, ...rest] = args;
  if (!action || action === '--help' || action === '-h') {
    stdout.write(`用法：\n${allUsage}\n`);
    return 0;
  }
  if (!Object.hasOwn(actions, action)) {
    stderr.write(json({ok: false, stage: 'usage', errors: [`未知游玩命令：${action}`]}));
    return 2;
  }
  if (rest.includes('--help') || rest.includes('-h')) {
    stdout.write(`用法：${usage(action, actions[action])}\n`);
    return 0;
  }
  let parsed;
  try { parsed = parseArgs(action, rest); }
  catch (error) {
    stderr.write(json({ok: false, stage: 'usage', errors: [error.message], usage: usage(action, actions[action])}));
    return 2;
  }
  try { return await runAction(action, parsed.saveId, parsed.flags, {cwd, stdout, stderr, fs, path, env}); }
  catch (error) {
    stderr.write(json(error.result ?? {ok: false, stage: 'storage', errors: [error.message]}));
    return 2;
  }
}
