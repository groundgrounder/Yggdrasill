// 角色卡打包核心流程：校验卡面与世界书、生成构建清单与 bundle.generated.json，并调用本地 esbuild 打成角色卡 JSON。
import fs from 'node:fs/promises';
import {constants as fsConstants} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {checkWorldbook} from '../checker/index.mjs';
import {parseYaml} from '../core/yaml.mjs';
import {loadRouter} from '../core/router.mjs';
import {seal} from '../core/protocol.mjs';
import {compileWorldbook} from '../core/catalog.mjs';
import {applyCommands} from '../core/commands.mjs';
import {detectProjectSlotConflicts, normalizeCard, normalizeThemeConfig} from '../core/schema-i18n.mjs';
import {codepointCompare, isMap} from '../core/utils.mjs';
import {adaptOpeningCommands} from './opening.mjs';
import {assertProgramMatches, collectProgram, collectWorldbook, createManifest, PROGRAM_TEMPLATES, RUNTIME_ROOT} from './manifest.mjs';
import {validateThemeEntry} from './themes.mjs';

export function safeCardFileStem(name) {
  const stem = String(name).trim().replace(/[<>:"/\\|?*\u0000-\u001f]/gu, '-').replace(/^[.\s]+|[.\s]+$/gu, '');
  if (!stem) return '角色卡';
  return /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\s*\.|$)/iu.test(stem) ? `_${stem}` : stem;
}

async function assertPackFile(target) {
  const info = await fs.lstat(target).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (info && !info.isFile()) throw new PackError('打包输出目标必须是普通文件');
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO = path.resolve(HERE, '..');
const ESBUILD = 'esbuild@0.28.2';

export class PackError extends Error {
  constructor(message, {alreadyPrinted = false} = {}) {
    super(message);
    this.name = 'PackError';
    this.alreadyPrinted = alreadyPrinted;
  }
}

const nonEmptyText = (value, label) => {
  if (typeof value !== 'string' || !value.trim()) throw new PackError(`卡面字段“${label}”须为非空文本`);
};
const textList = (value, label) => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string' || !item.trim()))
    throw new PackError(`卡面字段“${label}”须为无空项的文本列表`);
  if (new Set(value).size !== value.length) throw new PackError(`卡面字段“${label}”不得重复`);
  if (value.includes('玩家')) throw new PackError(`卡面字段“${label}”不能包含“玩家”`);
  return [...value];
};
const commandList = (value, label = '开场命令') => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some(command => !isMap(command) || Object.keys(command).length !== 1))
    throw new PackError(`${label}须为单键命令映射的列表`);
  return value;
};
const overlap = (left, right) => left.find(id => right.includes(id)) ?? null;
const PLAN_FIELDS = ['开场白', '开场命令', '可选在场', '必需角色组', '玩家'];
const utf8Decoder = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true});

async function lstatOrNull(target) {
  try { return await fs.lstat(target); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

async function ensureContained(realRoot, target, label) {
  const real = await fs.realpath(target);
  const rel = path.relative(realRoot, real);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new PackError(`${label}越出允许目录：${target}`);
  }
  return real;
}

async function readUtf8Checked(file, label) {
  let buf;
  try { buf = await fs.readFile(file); }
  catch (error) { throw new PackError(`无法读取${label} ${file}：${error.message}`); }
  try { return utf8Decoder.decode(buf); }
  catch { throw new PackError(`${label}不是合法 UTF-8 文本：${file}`); }
}

async function loadThemeDir(dir, realThemeRoot, existingIds) {
  const entries = await fs.readdir(dir, {withFileTypes: true});
  entries.sort((a, b) => codepointCompare(a.name, b.name));
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const stat = await fs.lstat(full);
    if (stat.isSymbolicLink()) throw new PackError(`外观目录不跟随符号链接：${full}`);
  }
  const enYamlPath = path.join(dir, 'theme.yaml');
  const zhYamlPath = path.join(dir, '主题.yaml');
  const enYamlStat = await lstatOrNull(enYamlPath);
  const zhYamlStat = await lstatOrNull(zhYamlPath);
  if (enYamlStat && zhYamlStat) {
    throw new PackError(`目录.双语冲突：同一外观目录内同时存在 theme.yaml 与 主题.yaml：${dir}`);
  }
  const yamlPath = enYamlStat ? enYamlPath : zhYamlPath;
  const yamlStat = enYamlStat ?? zhYamlStat;
  if (!yamlStat) return null;
  if (yamlStat.isSymbolicLink() || !yamlStat.isFile()) {
    throw new PackError(`主题配置须为普通文件且不得是符号链接：${yamlPath}`);
  }
  await ensureContained(realThemeRoot, yamlPath, '主题配置');
  let raw;
  try { raw = parseYaml(await readUtf8Checked(yamlPath, '主题配置')); }
  catch (error) {
    if (error instanceof PackError) throw error;
    throw new PackError(`解析主题配置失败 ${yamlPath}：${error.message}`);
  }
  if (!isMap(raw)) throw new PackError(`主题配置须为 YAML 映射：${yamlPath}`);
  const normTheme = normalizeThemeConfig(raw, yamlPath);
  if (normTheme.issues.length) {
    throw new PackError(`外观主题配置冲突（${yamlPath}）：${normTheme.issues.map(item => item.说明).join('；')}`);
  }
  const normalizedRaw = normTheme.value;

  const cssFileName = typeof normalizedRaw.样式文件 === 'string' && normalizedRaw.样式文件.trim()
    ? normalizedRaw.样式文件.trim()
    : null;

  let fileCss = '';
  if (cssFileName) {
    if (cssFileName.includes('/') || cssFileName.includes('\\') || cssFileName === '.' || cssFileName === '..') {
      throw new PackError(`主题样式文件须位于同目录内：${cssFileName}`);
    }
    const cssPath = path.join(dir, cssFileName);
    const cssStat = await lstatOrNull(cssPath);
    if (!cssStat || cssStat.isSymbolicLink() || !cssStat.isFile()) {
      throw new PackError(`主题指定的样式文件缺失、非普通文件或是符号链接：${cssPath}`);
    }
    await ensureContained(realThemeRoot, cssPath, '主题样式文件');
    fileCss = await readUtf8Checked(cssPath, '主题样式文件');
  } else {
    for (const candidate of ['theme.css', '样式.css']) {
      const cssPath = path.join(dir, candidate);
      const cssStat = await lstatOrNull(cssPath);
      if (!cssStat) continue;
      if (cssStat.isSymbolicLink() || !cssStat.isFile()) {
        throw new PackError(`主题样式文件须为普通文件且不得是符号链接：${cssPath}`);
      }
      await ensureContained(realThemeRoot, cssPath, '主题样式文件');
      fileCss = await readUtf8Checked(cssPath, '主题样式文件');
      break;
    }
  }

  const inlineCss = typeof normalizedRaw.样式 === 'string' ? normalizedRaw.样式 : '';
  const mergedCss = [fileCss, inlineCss].filter(Boolean).join('\n');
  const payload = {...raw};
  if (mergedCss) {
    payload.css = mergedCss;
    delete payload.样式;
  }

  let validated;
  try { validated = validateThemeEntry(payload, {existingIds}); }
  catch (error) { throw new PackError(`外观主题校验失败（${yamlPath}）：${error.message}`); }
  existingIds.add(validated.id);
  return validated;
}

async function collectThemes(projectDir) {
  const realProject = await fs.realpath(projectDir);
  const enThemesRoot = path.join(realProject, 'appearance');
  const zhThemesRoot = path.join(realProject, '外观');
  const enStat = await lstatOrNull(enThemesRoot);
  const zhStat = await lstatOrNull(zhThemesRoot);
  if (enStat && zhStat) {
    throw new PackError('目录.双语冲突：同一项目根内同时存在 appearance/ 与 外观/');
  }
  const themesRoot = enStat ? enThemesRoot : zhThemesRoot;
  const rootStat = enStat ?? zhStat;
  if (!rootStat) return [];
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) {
    throw new PackError(`外观目录须为普通目录且不得是符号链接：${themesRoot}`);
  }
  const realThemesRoot = await ensureContained(realProject, themesRoot, '外观目录');
  const existingIds = new Set();
  const themes = [];

  const rootTheme = await loadThemeDir(realThemesRoot, realThemesRoot, existingIds);
  if (rootTheme) themes.push(rootTheme);

  const children = await fs.readdir(realThemesRoot, {withFileTypes: true});
  children.sort((a, b) => codepointCompare(a.name, b.name));
  for (const child of children) {
    const full = path.join(realThemesRoot, child.name);
    const stat = await fs.lstat(full);
    if (stat.isSymbolicLink()) throw new PackError(`外观目录不跟随符号链接：${full}`);
    if (!stat.isDirectory()) continue;
    await ensureContained(realThemesRoot, full, '外观主题子目录');
    const subTheme = await loadThemeDir(full, realThemesRoot, existingIds);
    if (subTheme) themes.push(subTheme);
  }
  return themes;
}

async function resolvePackOutputDir(adapterDir, explicitOutputDir) {
  if (explicitOutputDir) return path.resolve(explicitOutputDir);
  try {
    await fs.access(adapterDir, fsConstants.W_OK);
    return adapterDir;
  } catch {
    return path.resolve('adapter');
  }
}

export async function packCard({
  projectDir,
  faceFile,
  prepareOnly = false,
  compatible = [],
  repo = DEFAULT_REPO,
  adapterDir = HERE,
  outputDir = null,
  stdout = process.stdout,
  stderr = process.stderr,
} = {}) {
  if (!projectDir) throw new PackError('缺少项目目录');
  if (!faceFile) throw new PackError('缺少卡面文件');

  const projectChildren = (await fs.readdir(projectDir)).filter(name => !name.startsWith('.'));
  const topConflicts = detectProjectSlotConflicts(projectChildren);
  if (topConflicts.length > 0) {
    throw new PackError(`目录.双语冲突：同一项目根内同时存在中英同义路径：${topConflicts.map(c => `${c.en} / ${c.zh}`).join('、')}`);
  }
  const hasEnWb = projectChildren.includes('worldbook');
  const wbDirName = hasEnWb ? 'worldbook' : '世界书';
  const wbPath = path.join(projectDir, wbDirName);

  let faceRaw;
  try { faceRaw = await fs.readFile(faceFile, 'utf8'); }
  catch (error) { throw new PackError(`无法读取卡面文件 ${faceFile}：${error.message}`); }

  const rawFace = parseYaml(faceRaw);
  if (!isMap(rawFace)) throw new PackError('卡面须为 YAML 映射');
  const normFace = normalizeCard(rawFace, faceFile);
  if (normFace.issues.length) {
    throw new PackError(`卡面配置冲突：${normFace.issues.map(item => item.说明).join('；')}`);
  }
  const face = normFace.value;
  const required = ['卡ID', '卡版本', '名称', '描述', '开场白'];
  const optional = ['开局', '开场命令', '可选在场', '必需角色组', '玩家', '按方案'];
  for (const key of required) nonEmptyText(face[key], key);
  for (const key of Object.keys(face)) {
    if (![...required, ...optional].includes(key)) throw new PackError(`卡面含未授权字段：${key}`);
  }
  if (face.开场白.includes('<命令>') || face.开场白.includes('</命令>')) throw new PackError('开场白不得包含 <命令> 块');
  if (!isMap(face.开局)) throw new PackError('当前正常可玩的卡面须提供默认开局映射');
  const topCommands = commandList(face.开场命令);
  const topOptionalPresent = textList(face.可选在场, '可选在场');
  const topRequiredGroups = textList(face.必需角色组, '必需角色组');
  const topConflict = overlap(topOptionalPresent, topRequiredGroups);
  if (topConflict) throw new PackError(`角色组不能同时出现在“可选在场”与“必需角色组”：${topConflict}`);

  const planSpecs = face.按方案 ?? null;
  if (planSpecs !== null && !isMap(planSpecs)) throw new PackError('卡面字段“按方案”须为映射');
  for (const [id, entry] of Object.entries(planSpecs ?? {})) {
    if (!isMap(entry)) throw new PackError(`按方案“${id}”须为映射`);
    for (const key of Object.keys(entry)) {
      if (!PLAN_FIELDS.includes(key)) throw new PackError(`按方案“${id}”含未授权字段：${key}`);
    }
    if (Object.hasOwn(entry, '开场白')) {
      nonEmptyText(entry.开场白, `按方案.${id}.开场白`);
      if (entry.开场白.includes('<命令>') || entry.开场白.includes('</命令>'))
        throw new PackError(`按方案“${id}”的开场白不得包含 <命令> 块`);
    }
    if (Object.hasOwn(entry, '玩家') && !isMap(entry.玩家)) {
      throw new PackError(`卡面字段“按方案.${id}.玩家”须为映射`);
    }
    commandList(entry.开场命令, `按方案“${id}”开场命令`);
    const optionalPresent = textList(entry.可选在场, `按方案.${id}.可选在场`);
    const requiredGroups = textList(entry.必需角色组, `按方案.${id}.必需角色组`);
    const conflict = overlap(optionalPresent, requiredGroups);
    if (conflict) throw new PackError(`方案“${id}”的角色组不能同时出现在“可选在场”与“必需角色组”：${conflict}`);
  }

  // 先由清单收集器拒绝符号链接、非法 UTF-8、宿主绝对路径与重叠路径，再进入内容检查。
  const worldbook = await collectWorldbook(projectDir);
  const check = await checkWorldbook(wbPath);
  if (check.errors.length) {
    for (const item of check.errors) stderr.write(`${item.规则} ${item.文件}：${item.说明}\n`);
    throw new PackError(`世界书检查存在 ${check.errors.length} 处错误`, {alreadyPrinted: true});
  }

  const program = await collectProgram(repo);
  const programVersion = JSON.parse(await fs.readFile(path.join(repo, 'package.json'), 'utf8')).version;
  const manifest = createManifest({cardId: face.卡ID, cardVersion: face.卡版本, programVersion, worldbook, program, compatible});

  const files = Object.fromEntries(worldbook.map(item => [item.路径, item.text]));
  const templates = Object.fromEntries(PROGRAM_TEMPLATES.map(name => {
    const item = program.find(entry => entry.路径 === `templates/${name}.txt`);
    if (!item) throw new PackError(`程序依赖缺少模板：templates/${name}.txt`);
    return [name, item.text];
  }));

  // 脚本与正则的 id 取自稳定卡ID，显示名改变时仍保持同一身份；同时写进 bundle 供运行时核对当前卡。
  const idOf = salt => {
    const hex = createHash('sha256').update(`${face.卡ID}/${salt}`).digest('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  };
  const permissionIds = {脚本ID: idOf('script'), 正则ID: idOf('regex')};

  const {protocol} = await loadRouter(wbPath, {fs, path});
  const {catalog} = await compileWorldbook(wbPath, {fs, path});
  const groupIds = new Set(catalog.groups.map(group => group.id));
  const planIds = new Set(catalog.openingPlans.map(plan => plan.id));
  const checkGroups = (value, label) => {
    for (const id of value) if (!groupIds.has(id)) throw new PackError(`卡面字段“${label}”含未定义角色组：${id}`);
  };
  checkGroups(topOptionalPresent, '可选在场');
  checkGroups(topRequiredGroups, '必需角色组');

  // 按方案字段未写时继承顶层；冲突在解析后按方案再查一次，避免顶层与方案覆盖拼出同一角色组。
  const planOpenings = Object.create(null);
  for (const [id, entry] of Object.entries(planSpecs ?? {})) {
    if (!planIds.has(id)) throw new PackError(`开局方案不存在：${id}`);
    const resolved = {
      开场白: Object.hasOwn(entry, '开场白') ? entry.开场白 : face.开场白,
      开场命令: Object.hasOwn(entry, '开场命令') ? [...entry.开场命令] : [...topCommands],
      可选在场: Object.hasOwn(entry, '可选在场') ? [...entry.可选在场] : [...topOptionalPresent],
      必需角色组: Object.hasOwn(entry, '必需角色组') ? [...entry.必需角色组] : [...topRequiredGroups],
      ...(Object.hasOwn(entry, '玩家') ? {玩家: structuredClone(entry.玩家)} : {}),
    };
    checkGroups(resolved.可选在场, `按方案.${id}.可选在场`);
    checkGroups(resolved.必需角色组, `按方案.${id}.必需角色组`);
    const conflict = overlap(resolved.可选在场, resolved.必需角色组);
    if (conflict) throw new PackError(`方案“${id}”的角色组不能同时出现在“可选在场”与“必需角色组”：${conflict}`);
    planOpenings[id] = resolved;
  }

  const themes = await collectThemes(projectDir);

  const bundle = {
    root: `${RUNTIME_ROOT}/${wbDirName}`,
    files,
    templates,
    themes,
    opening: face.开局,
    openingCommands: topCommands,
    openingGreeting: face.开场白,
    openingOptionalPresent: topOptionalPresent,
    openingRequiredGroups: topRequiredGroups,
    planOpenings,
    manifest,
    权限: permissionIds,
  };

  // 构建时对顶层与每个声明方案各执行一次独立开场，提前拦下会失败或改变协议语义的命令。
  // 干跑用封卷后的启用状态适配可选在场，关停的非必选角色不阻断打包。
  const dryRun = (prefix, config, commands, optionalPresent) => {
    let state;
    try { state = seal(protocol, config); }
    catch (error) {
      throw new PackError(`${prefix}封卷失败：${[error?.code, error?.message].filter(Boolean).join(' ')}`.trim());
    }
    const enabledGroups = Object.fromEntries(Object.entries(state.开局?.角色组 ?? {})
      .map(([id, run]) => [id, run?.启用 === true]));
    const opening = applyCommands(protocol, state,
      adaptOpeningCommands(commands, state.开局?.玩家, {enabledGroups, optionalPresent}));
    if (opening.失败.length) {
      for (const item of opening.失败) stderr.write(`${prefix}开场命令 ${item.序号} ${item.命令}：${item.错误码} ${item.说明}\n`);
      throw new PackError(`${prefix}开场命令执行存在 ${opening.失败.length} 处失败`, {alreadyPrinted: true});
    }
  };
  dryRun('', face.开局, topCommands, topOptionalPresent);
  // 方案干跑采用与开局草稿相同的优先级：方案字段覆盖卡面初值，按方案.玩家覆盖方案默认玩家。
  const planConfig = (plan, entry) => {
    const config = {...face.开局}, source = isMap(plan.内容) ? plan.内容 : {};
    for (const key of ['世界线', '开局时间', '角色组', '玩家', '历史选择'])
      if (Object.hasOwn(source, key)) config[key] = source[key];
    if (isMap(entry?.玩家)) config.玩家 = entry.玩家;
    config.方案 = plan.id;
    return config;
  };
  for (const plan of catalog.openingPlans) {
    const entry = planOpenings[plan.id];
    if (!entry) continue;
    dryRun(`方案“${plan.id}”`, planConfig(plan, entry), entry.开场命令, entry.可选在场);
  }

  // 方案开场白按世界书中的方案顺序导出并去重；与主开场白相同的方案不进入 alternate_greetings。
  const alternateGreetings = [];
  for (const plan of catalog.openingPlans) {
    const entry = planOpenings[plan.id];
    if (entry && entry.开场白 !== face.开场白 && !alternateGreetings.includes(entry.开场白)) alternateGreetings.push(entry.开场白);
  }

  const resolvedOutputDir = await resolvePackOutputDir(adapterDir, outputDir);
  await fs.mkdir(resolvedOutputDir, {recursive: true});
  const bundleFile = path.join(resolvedOutputDir, 'bundle.generated.json');
  await assertPackFile(bundleFile);
  await fs.writeFile(bundleFile, `${JSON.stringify(bundle, null, 2)}\n`);
  if (prepareOnly) {
    stdout.write(`bundle.generated.json：${worldbook.length} 个世界书文件，${program.length} 个程序文件；世界书 ${manifest.世界书哈希.slice(0, 12)}…，程序 ${manifest.程序指纹.slice(0, 12)}…；未打包脚本\n`);
    return {prepareOnly: true, bundleFile, cardFile: null, worldbook, program, manifest};
  }

  // 只用本地安装的 esbuild JS API，不在打包时下载，兼容 Linux/macOS/Windows。
  const esbuildEntry = path.join(repo, 'node_modules', 'esbuild', 'lib', 'main.js');
  let esbuild;
  try {
    await fs.access(esbuildEntry);
    const mod = await import(pathToFileURL(esbuildEntry).href);
    esbuild = mod.default ?? mod;
  } catch {
    stderr.write(`缺少 esbuild：在 yggdrasill/ 下执行 npm install --save-dev --save-exact ${ESBUILD}\n`);
    throw new PackError(`缺少 esbuild：${ESBUILD}`, {alreadyPrinted: true});
  }

  const dist = path.join(resolvedOutputDir, 'dist');
  await fs.mkdir(dist, {recursive: true});
  if (!(await fs.lstat(dist)).isDirectory()) throw new PackError('dist 须为普通目录');
  const realDist = await fs.realpath(dist);
  const out = path.join(realDist, 'runtime.js');
  const cardFile = path.resolve(realDist, `${safeCardFileStem(face.名称)}.json`);
  const relativeCard = path.relative(realDist, cardFile);
  if (!relativeCard || relativeCard === '..' || relativeCard.startsWith(`..${path.sep}`) || path.isAbsolute(relativeCard))
    throw new PackError('角色卡输出路径必须位于 dist 内');
  await Promise.all([assertPackFile(out), assertPackFile(cardFile)]);
  const defaultBundleFile = path.resolve(adapterDir, 'bundle.generated.json');
  const plugins = path.resolve(bundleFile) === defaultBundleFile
    ? []
    : [{
        name: 'external-pack-bundle',
        setup(build) {
          build.onResolve({filter: /^\.\/bundle\.generated\.json$/}, () => ({path: bundleFile}));
        },
      }];
  // 读回 esbuild 的 metafile，核对实际打包的本地模块与清单程序集合严格一致。
  const buildResult = await esbuild.build({
    entryPoints: [path.join(adapterDir, 'runtime.mjs')],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    alias: {'node:url': path.join(adapterDir, 'node-url-shim.mjs')},
    plugins,
    charset: 'utf8',
    legalComments: 'none',
    // Avoid emitting backtick template literals when strings contain both single and double quotes,
    // which would be rejected by the static bundle parser in adapter/bundle-locator.mjs during unpack.
    supported: {'template-literal': false},
    outfile: out,
    metafile: true,
    absWorkingDir: repo,
  });
  assertProgramMatches(program, buildResult.metafile.inputs, {repo, cwd: repo, bundleFile});

  // 脚本内容放在 iframe 的 <script type="module"> 中，不能出现 </script。
  const script = (await fs.readFile(out, 'utf8')).replace(/<\/script/gi, '<\\/script');

  const scriptEntry = {
    type: 'script', enabled: true, name: '世界树', id: permissionIds.脚本ID,
    content: script, info: '世界树酒馆适配：每轮路由注入上下文；每次回复后另调一次模型记账（可在“记账设置”中改用别的模型或关闭）。',
    button: {enabled: true, buttons: ['开局', '本局', '重新记账', '设置', '本轮上下文']
      .map(name => ({name, visible: true}))},
    data: {}, export_with: {data: true, button: true},
  };
  const hideCommands = {
    id: permissionIds.正则ID, scriptName: '世界树：隐藏命令', findRegex: '/<命令>[\\s\\S]*?<\\/命令>/g',
    replaceString: '', trimStrings: [], placement: [2], disabled: false, markdownOnly: true, promptOnly: false,
    runOnEdit: true, substituteRegex: 0, minDepth: null, maxDepth: null,
  };
  const data = {
    name: face.名称, description: face.描述, personality: '', scenario: '', first_mes: face.开场白, mes_example: '',
    creator_notes: '世界树角色卡。需要酒馆助手并允许本卡脚本；关闭记账时还需允许并启用本卡局部正则。', system_prompt: '', post_history_instructions: '',
    alternate_greetings: alternateGreetings, tags: ['世界树'], creator: '', character_version: face.卡版本,
    extensions: {talkativeness: '0.5', fav: false, world: '', depth_prompt: {prompt: '', depth: 4, role: 'system'},
      regex_scripts: [hideCommands], tavern_helper: {scripts: [scriptEntry], variables: {}}},
  };
  const card = {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    ...Object.fromEntries(['name', 'description', 'personality', 'scenario', 'first_mes', 'mes_example'].map(key => [key, data[key]])),
    data,
  };
  const cardText = `${JSON.stringify(card, null, 2)}\n`;
  await fs.writeFile(cardFile, cardText);

  // 读回产物，确认卡内脚本携带的清单与本次计算一致，且不含作者资料。
  const written = JSON.parse(await fs.readFile(cardFile, 'utf8'));
  const embeddedScript = written.data?.extensions?.tavern_helper?.scripts?.find(item => item.id === permissionIds.脚本ID);
  const embedded = embeddedScript?.content;
  if (!embedded) throw new PackError('构建失败：卡内缺少世界树脚本');
  if (embeddedScript.enabled !== true) throw new PackError('构建失败：卡内世界树脚本未启用');
  if (written.data.character_version !== face.卡版本 || !embedded.includes(manifest.世界书哈希) || !embedded.includes(manifest.程序指纹) || !embedded.includes(face.卡ID))
    throw new PackError('构建失败：卡内脚本、卡版本、卡ID与构建清单不一致');
  if (compatible.some(fingerprint => !embedded.includes(fingerprint)))
    throw new PackError('构建失败：卡内脚本缺少兼容程序指纹');
  const embeddedRegex = written.data?.extensions?.regex_scripts?.find(item => item.id === permissionIds.正则ID);
  if (!embeddedRegex) throw new PackError('构建失败：卡内缺少世界树局部正则');
  if (embeddedRegex.disabled === true || !Array.isArray(embeddedRegex.placement) || !embeddedRegex.placement.includes(2)
    || embeddedRegex.findRegex !== hideCommands.findRegex)
    throw new PackError('构建失败：卡内局部正则的 ID、启用状态或 placement 与构建清单不一致');
  const zhAuthorMarker = ['/', '作者', '资料', '/'].join('');
  const enAuthorMarker = ['/', 'author', '/'].join('');
  const bundledFilesJson = JSON.stringify(files);
  if (cardText.includes(zhAuthorMarker) || bundledFilesJson.includes(enAuthorMarker)
    || Object.keys(files).some(file => file.startsWith(`/项目${zhAuthorMarker}`) || file.startsWith(`/项目${enAuthorMarker}`)))
    throw new PackError('构建失败：作者资料进入正式卡');

  stdout.write(`${worldbook.length} 个世界书文件，${program.length} 个程序文件，脚本 ${(script.length / 1024).toFixed(0)}K 字符\n`);
  stdout.write(`清单：${manifest.卡ID} ${manifest.卡版本} · 世界书 ${manifest.世界书哈希} · 程序 ${manifest.程序指纹}${manifest.兼容程序.length ? ` · 兼容 ${manifest.兼容程序.length} 个旧程序` : ''}\n`);
  stdout.write(`卡 ${cardFile}\n`);
  return {prepareOnly: false, bundleFile, cardFile, worldbook, program, manifest};
}
