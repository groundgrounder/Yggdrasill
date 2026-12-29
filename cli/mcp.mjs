import defaultFs from 'node:fs/promises';
import os from 'node:os';
import defaultPath from 'node:path';
import {fileURLToPath} from 'node:url';
import {collectProgram, collectWorldbook, createManifest} from '../adapter/manifest.mjs';
import {checkWorldbook} from '../checker/index.mjs';
import {compileWorldbook} from '../core/catalog.mjs';
import {validateSafeSvg} from '../core/spatial.mjs';
import {isSafeBasemapRelFile, parseBasemapMeta} from '../core/spatial-basemap.mjs';
import {buildStPresetConvertPrompt, parseSillyTavernPreset, ST_PRESET_MAX_BYTES} from '../core/st-preset.mjs';
import {codepointCompare, isMap} from '../core/utils.mjs';
import {parseYaml, stringifyYaml} from '../core/yaml.mjs';
import {runCheck} from './check.mjs';
import {runContext} from './context.mjs';
import {runFormat} from './format.mjs';
import {runIf} from './if.mjs';
import {runInit} from './init.mjs';
import {runMap} from './map.mjs';
import {runMigrate} from './migrate.mjs';
import {runNorms} from './norms.mjs';
import {runNovel} from './novel.mjs';
import {runPack} from './pack.mjs';
import {isInsidePath} from './paths.mjs';
import {runPlay} from './play.mjs';
import {runStatus} from './status.mjs';
import {runTree} from './tree.mjs';

const DEFAULT_PROTOCOL_VERSION = '2024-11-05';
const SERVER_NAME = 'yggdrasill-mcp';
const MAX_FRAME_BYTES = 64 * 1024 * 1024;
const REPO_ROOT = defaultPath.resolve(defaultPath.dirname(fileURLToPath(import.meta.url)), '..');
const RESOURCE_GUIDE = 'yggdrasill://guide';
const RESOURCE_INSTRUCTIONS = 'yggdrasill://instructions';
const SKILLS_DIR_NAME = 'skills';
const RESOURCE_SKILLS_CATALOG = `yggdrasill://${SKILLS_DIR_NAME}/catalog`;
const SKILLS_SEARCH_NOTE = '未发现已安装的 Yggdrasill 技能目录（依次检查 --skills-dir、YGG_SKILLS_DIR、../yggdrasill-skills、~/.agents/skills）。';

export const MCP_USAGE = '用法：ygg mcp [--project <项目目录>] [--skills-dir <技能目录>] [--read-only] [--help]\n'
  + '      --project <目录>      默认作品目录或世界书目录（未传时延迟绑定，可在工具参数传 project_dir）\n'
  + '      --skills-dir <目录>   覆盖技能目录查找路径\n'
  + '      --read-only           仅暴露只读工具并拒绝一切写入调用\n'
  + '      --help, -h            显示本帮助并退出\n'
  + '      --version, -v         显示版本号并退出\n';

const PROJECT_DIR_PROP = {
  type: 'string',
  description: '可选。作品根目录或其中的 世界书/ 目录；未传时回退至 --project 或启动 cwd。',
};

const SAVES_DIR_PROP = {
  type: 'string',
  description: '可选。扮演存档根目录；未传时默认使用作品目录下的 saves/。',
};

const objSchema = (properties = {}, required = []) => ({
  type: 'object',
  properties,
  ...(required.length ? {required} : {}),
  additionalProperties: false,
});

const stringListSchema = description => ({type: 'array', items: {type: 'string'}, description});
const jsonOrObjectSchema = description => ({description, anyOf: [{type: 'object'}, {type: 'string'}]});

function createMemStream() {
  let buf = '';
  return {
    write(chunk) {
      buf += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
      return true;
    },
    text() {
      return buf;
    },
  };
}

function tryParseJson(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return null;
  try { return JSON.parse(trimmed); } catch { return null; }
}

async function readPackageVersion() {
  const pkg = JSON.parse(await defaultFs.readFile(new URL('../package.json', import.meta.url), 'utf8'));
  return String(pkg.version ?? '0.0.0');
}

export function parseMcpArgs(args) {
  if (!Array.isArray(args)) throw new Error('mcp 参数须为列表');
  const opts = {
    project: null,
    skillsDir: null,
    readOnly: false,
    help: false,
    version: false,
  };
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === '--help' || token === '-h') { opts.help = true; continue; }
    if (token === '--version' || token === '-v') { opts.version = true; continue; }
    if (token === '--read-only') { opts.readOnly = true; continue; }
    if (token === '--project' || token === '--skills-dir') {
      const key = token === '--project' ? 'project' : 'skillsDir';
      if (opts[key] !== null) throw new Error(`重复选项：${token}`);
      const next = args[++i];
      if (typeof next !== 'string' || !next.trim() || next.startsWith('-')) {
        throw new Error(`${token} 缺少有效目录值`);
      }
      opts[key] = next;
      continue;
    }
    throw new Error(`未知选项：${token}`);
  }
  return opts;
}

async function lstatOrNull(fsImpl, target) {
  try { return await fsImpl.lstat(target); }
  catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

async function writeAtomic(fsImpl, pathImpl, filePath, content) {
  const dir = pathImpl.dirname(filePath);
  await fsImpl.mkdir(dir, {recursive: true});
  const tmp = pathImpl.join(
    dir,
    `.${pathImpl.basename(filePath)}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`,
  );
  try {
    await fsImpl.writeFile(tmp, content, 'utf8');
    await fsImpl.rename(tmp, filePath);
  } catch (error) {
    await fsImpl.rm(tmp, {force: true}).catch(() => {});
    throw error;
  }
}

async function withTempDir(prefix, fn) {
  const dir = await defaultFs.mkdtemp(defaultPath.join(os.tmpdir(), prefix));
  try { return await fn(dir); }
  finally { await defaultFs.rm(dir, {recursive: true, force: true}).catch(() => {}); }
}

function resolveProjectPaths(argsProjectDir, {defaultProject, cwd, pathImpl}) {
  const raw = typeof argsProjectDir === 'string' && argsProjectDir.trim()
    ? argsProjectDir.trim()
    : defaultProject ?? cwd;
  const resolved = pathImpl.resolve(cwd, raw);
  if (pathImpl.basename(resolved) === '世界书') {
    return {projectDir: pathImpl.dirname(resolved), worldbookDir: resolved};
  }
  return {projectDir: resolved, worldbookDir: pathImpl.join(resolved, '世界书')};
}

function isSafeRelativeSegments(relPath) {
  if (typeof relPath !== 'string' || !relPath.trim()) return false;
  if (relPath.includes('\0') || relPath.includes('\\')) return false;
  if (relPath.startsWith('/') || /^[A-Za-z]:/u.test(relPath)) return false;
  const parts = relPath.split('/');
  return parts.every(part => part && part !== '.' && part !== '..');
}

function isSafeSkillId(skillId) {
  if (typeof skillId !== 'string' || !skillId.trim()) return false;
  if (skillId.includes('\0') || skillId.includes('/') || skillId.includes('\\')) return false;
  if (skillId === '.' || skillId === '..' || skillId.startsWith('.')) return false;
  return /^[\p{L}\p{N}_-]+$/u.test(skillId);
}

function parseSkillFrontmatter(markdown, fallbackName) {
  const text = String(markdown ?? '').replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n');
  let name = fallbackName;
  let description = '';
  let body = text;
  if (text.startsWith('---\n')) {
    const end = text.indexOf('\n---', 4);
    if (end !== -1) {
      const fmRaw = text.slice(4, end);
      body = text.slice(end + 4).replace(/^\n+/u, '');
      try {
        const fm = parseYaml(fmRaw);
        if (isMap(fm)) {
          if (typeof fm.name === 'string' && fm.name.trim()) name = fm.name.trim();
          if (typeof fm.description === 'string' && fm.description.trim()) description = fm.description.trim();
        }
      } catch {
        // Ignore malformed optional frontmatter fields and fall back to body heading.
      }
    }
  }
  if (!description) {
    const firstLine = body.split('\n').find(line => line.trim() && !line.trim().startsWith('#'));
    if (firstLine) description = firstLine.trim().slice(0, 160);
  }
  return {name, description};
}

async function listSkillReferences(fsImpl, pathImpl, skillDir) {
  const refsDir = pathImpl.join(skillDir, 'references');
  const st = await lstatOrNull(fsImpl, refsDir);
  if (!st || st.isSymbolicLink() || !st.isDirectory()) return [];
  const results = [];
  const walk = async (absDir, relPrefix) => {
    const entries = await fsImpl.readdir(absDir, {withFileTypes: true});
    entries.sort((a, b) => codepointCompare(a.name, b.name));
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = pathImpl.join(absDir, entry.name);
      const entryStat = await lstatOrNull(fsImpl, full);
      if (!entryStat || entryStat.isSymbolicLink()) continue;
      const rel = `${relPrefix}/${entry.name}`;
      if (entryStat.isDirectory()) await walk(full, rel);
      else if (entryStat.isFile()) results.push(rel);
    }
  };
  await walk(refsDir, 'references');
  return results;
}

async function scanSkillsRoot(fsImpl, pathImpl, candidateDir) {
  const rootStat = await lstatOrNull(fsImpl, candidateDir);
  if (!rootStat || !rootStat.isDirectory()) return null;

  // Support both nested repo layout and flat installed layout under candidateDir.
  const nestedSkillsDir = pathImpl.join(candidateDir, SKILLS_DIR_NAME);
  const nestedStat = await lstatOrNull(fsImpl, nestedSkillsDir);
  const scanDirs = [];
  if (nestedStat?.isDirectory() && !nestedStat.isSymbolicLink()) scanDirs.push(nestedSkillsDir);
  scanDirs.push(candidateDir);

  // Check catalog.json first if present at candidate root or its nested directory.
  for (const base of [candidateDir, ...(nestedStat?.isDirectory() && !nestedStat.isSymbolicLink() ? [nestedSkillsDir] : [])]) {
    const catalogFile = pathImpl.join(base, 'catalog.json');
    const catalogStat = await lstatOrNull(fsImpl, catalogFile);
    if (!catalogStat || catalogStat.isSymbolicLink() || !catalogStat.isFile()) continue;
    try {
      const raw = JSON.parse(await fsImpl.readFile(catalogFile, 'utf8'));
      const rawItems = Array.isArray(raw) ? raw : (Array.isArray(raw?.skills) ? raw.skills : null);
      if (!rawItems) continue;
      const skills = [];
      for (const item of rawItems) {
        const id = String(item?.id ?? item?.name ?? '').trim();
        if (!isSafeSkillId(id)) continue;
        let skillDir = pathImpl.join(base, id);
        if (!await lstatOrNull(fsImpl, pathImpl.join(skillDir, 'SKILL.md')) && nestedStat?.isDirectory()) {
          const altDir = pathImpl.join(nestedSkillsDir, id);
          if (await lstatOrNull(fsImpl, pathImpl.join(altDir, 'SKILL.md'))) skillDir = altDir;
        }
        const references = Array.isArray(item?.references)
          ? item.references.filter(r => isSafeRelativeSegments(r))
          : await listSkillReferences(fsImpl, pathImpl, skillDir).catch(() => []);
        skills.push({
          id,
          name: String(item?.name ?? id),
          title: typeof item?.title === 'string' ? item.title : String(item?.name ?? id),
          description: typeof item?.description === 'string' ? item.description : '',
          category: typeof item?.category === 'string' ? item.category : undefined,
          references,
          skillDir,
        });
      }
      if (skills.length > 0) {
        return {skillsDir: candidateDir, catalogFile, skills};
      }
    } catch {
      // Fall back to directory scanning if catalog.json cannot be parsed.
    }
  }

  const foundMap = new Map();
  for (const dir of scanDirs) {
    let entries;
    try { entries = await fsImpl.readdir(dir, {withFileTypes: true}); } catch { continue; }
    entries.sort((a, b) => codepointCompare(a.name, b.name));
    for (const entry of entries) {
      if (!entry.name.startsWith('ygg-') || !isSafeSkillId(entry.name) || foundMap.has(entry.name)) continue;
      const skillDir = pathImpl.join(dir, entry.name);
      const dirStat = await lstatOrNull(fsImpl, skillDir);
      if (!dirStat || dirStat.isSymbolicLink() || !dirStat.isDirectory()) continue;
      const skillFile = pathImpl.join(skillDir, 'SKILL.md');
      const fileStat = await lstatOrNull(fsImpl, skillFile);
      if (!fileStat || fileStat.isSymbolicLink() || !fileStat.isFile()) continue;
      let md = '';
      try { md = await fsImpl.readFile(skillFile, 'utf8'); } catch { continue; }
      const meta = parseSkillFrontmatter(md, entry.name);
      const references = await listSkillReferences(fsImpl, pathImpl, skillDir).catch(() => []);
      foundMap.set(entry.name, {
        id: entry.name,
        name: meta.name,
        title: meta.name,
        description: meta.description,
        references,
        skillDir,
      });
    }
  }
  if (!foundMap.size) return null;
  return {
    skillsDir: candidateDir,
    catalogFile: null,
    skills: [...foundMap.values()].sort((a, b) => codepointCompare(a.id, b.id)),
  };
}

async function discoverSkills({skillsDir, env, fsImpl, pathImpl}) {
  const candidates = [];
  if (skillsDir) candidates.push({source: 'flag', dir: pathImpl.resolve(skillsDir)});
  if (env?.YGG_SKILLS_DIR?.trim()) candidates.push({source: 'env:YGG_SKILLS_DIR', dir: pathImpl.resolve(env.YGG_SKILLS_DIR.trim())});
  candidates.push({source: 'sibling', dir: pathImpl.resolve(REPO_ROOT, '..', 'yggdrasill-skills')});
  const home = env?.HOME ?? os.homedir();
  if (home) candidates.push({source: 'home', dir: pathImpl.join(home, '.agents', 'skills')});

  for (const candidate of candidates) {
    const found = await scanSkillsRoot(fsImpl, pathImpl, candidate.dir);
    if (found) {
      return {
        ok: true,
        source: candidate.source,
        skillsDir: found.skillsDir,
        catalogFile: found.catalogFile,
        count: found.skills.length,
        skills: found.skills,
      };
    }
  }
  return {
    ok: true,
    source: null,
    skillsDir: null,
    catalogFile: null,
    count: 0,
    skills: [],
    note: SKILLS_SEARCH_NOTE,
  };
}

function publicSkillEntry(entry) {
  return {
    id: entry.id,
    name: entry.name,
    title: entry.title,
    description: entry.description,
    ...(entry.category ? {category: entry.category} : {}),
    references: entry.references,
  };
}

function buildGuideMarkdown() {
  return [
    '# Yggdrasill MCP 使用指南',
    '',
    '## 作品目录结构',
    '- `世界书/`：五层结构化设定、多期角色档案、事件树、开局方案与空间声明（计入世界书哈希）。具名主角必须建在 `世界书/角色/{角色组ID}/`（保留字 `玩家` 仅用于无角色组的匿名自建模式）；`扮演准则/` 只放全局文风与通用叙事纪律，严禁塞入角色人设或第一幕开局画面。',
    '- `小说/`：与 `世界书/` 平级的写作目录，含 `书目.yaml`、`正文/`、`番外/` 与 `笔记/`。',
    '- `规范/`：作品级文本规范、文风与旁白预设池（`配置.yaml`、`文本规范/`、`文风/`、`旁白/`）。',
    '- `地图/`：静态安全 SVG 或位图底图，物理坐标与通道仍由世界书空间声明维护。',
    '- `saves/`：扮演存档目录，每局保存 `session.json`、`state.json`、`chat.jsonl` 与逐轮快照。',
    '- `外观/`、`卡面.yaml`、`yggdrasill.yaml`：可选导出主题、角色卡元数据与路由运行参数；`卡面.yaml` 承载默认 `扮演角色组`（`开局.玩家`）、第一幕 `开场白` 与可选 `开场命令`（客户端「扮演」模块与酒馆导出共用）。',
    '',
    '## 协同约定',
    `- 延迟绑定：未传 \`--project\` 时仍可调用 \`${RESOURCE_GUIDE}\`、\`${RESOURCE_SKILLS_CATALOG}\`、\`ygg_skills_list\` 与 \`load_skill\`。`,
    '- 作品路径：各具体工具均支持可选 `project_dir`（可传作品根目录或其中的 `世界书/` 子目录）。',
    '- 写作与扮演协同：改动世界书前先跑 `ygg_check` 与 `ygg_what_if`；同步写作设定用 `ygg_novel_sync_prompt` 后经 `ygg_novel_sync_apply` 校验写回。',
    '- 只读模式：`--read-only` 下仅暴露只读工具并拒绝一切写入调用。',
    '',
    '## 工具速查',
    '- 世界书与空间：`ygg_check`、`ygg_status`、`ygg_context`、`ygg_what_if`、`ygg_tree`、`ygg_map_tree`、`ygg_map_distance`、`ygg_map_slice`、`ygg_map_canvas`、`ygg_map_validate_svg`',
    '- 扮演与写作只读：`ygg_play_status`、`ygg_play_context`、`ygg_play_bookkeeper_prompt`、`ygg_novel_list`、`ygg_novel_context`、`ygg_novel_check`、`ygg_novel_review_prompt`、`ygg_novel_sync_prompt`',
    '- 规范与打包预览：`ygg_norms_list`、`ygg_norms_show`、`ygg_norms_parse_st_preset`、`ygg_pack_preview`',
    '- 技能发现与读取：`ygg_skills_list`、`load_skill`',
    '- 写入工具（仅非只读模式）：`ygg_init`、`ygg_format`、`ygg_migrate`、`ygg_map_save_svg_basemap`、`ygg_play_init_sandbox`、`ygg_play_init_card`、`ygg_play_commit`、`ygg_play_rollback`、`ygg_play_export`、`ygg_play_config`、`ygg_novel_sync_apply`、`ygg_novel_export`、`ygg_novel_config`、`ygg_norms_save`、`ygg_norms_delete`、`ygg_norms_use`、`ygg_pack`',
    '',
  ].join('\n');
}

function wrapCliResult(code, stdoutText, stderrText, extra = {}) {
  const parsedOut = tryParseJson(stdoutText);
  const parsedErr = tryParseJson(stderrText);
  const ok = code === 0;
  const payload = parsedOut !== null
    ? (isMap(parsedOut) ? {ok, exitCode: code, ...parsedOut, ...extra} : {ok, exitCode: code, data: parsedOut, ...extra})
    : {
      ok,
      exitCode: code,
      ...(stdoutText.trim() ? {output: stdoutText.trim()} : {}),
      ...(parsedErr !== null ? {error: parsedErr} : (stderrText.trim() ? {error: stderrText.trim()} : {})),
      ...extra,
    };
  if (!ok && stderrText.trim() && payload.error === undefined && payload.stderr === undefined) {
    payload.stderr = parsedErr ?? stderrText.trim();
  }
  return {
    content: [{type: 'text', text: JSON.stringify(payload, null, 2)}],
    ...(ok ? {} : {isError: true}),
  };
}

function toolJson(payload, isError = false) {
  return {
    content: [{type: 'text', text: JSON.stringify(payload, null, 2)}],
    ...(isError ? {isError: true} : {}),
  };
}

function toJsonString(value, label) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') return JSON.stringify(value, null, 2);
  throw new Error(`${label} 须为对象或 JSON 字符串`);
}

function appendSavesDir(cliArgs, savesDir, baseDir, pathImpl) {
  if (typeof savesDir === 'string' && savesDir.trim()) {
    cliArgs.push('--saves-dir', pathImpl.resolve(baseDir, savesDir.trim()));
  }
}

function assertArgString(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`参数 ${label} 须为非空字符串`);
  return value;
}

function buildTools(runtime) {
  const {cwd, defaultProject, fsImpl, pathImpl, env, skillsDir} = runtime;

  const execCli = async (fn, cliArgs, execCwd) => {
    const out = createMemStream();
    const err = createMemStream();
    const code = await fn(cliArgs, {cwd: execCwd, stdout: out, stderr: err, fs: fsImpl, path: pathImpl, env});
    return wrapCliResult(code, out.text(), err.text());
  };

  const resolveDirs = args => resolveProjectPaths(args?.project_dir, {defaultProject, cwd, pathImpl});

  const defs = [
    // --- Read-only: Worldbook & Spatial (10) ---
    {
      name: 'ygg_check',
      readOnly: true,
      description: '校验世界书目录的静态规则与抽样一致性，返回结构化 JSON 检查报告。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        static_only: {type: 'boolean', description: '为 true 时仅执行静态检查，跳过抽样封卷。'},
      }),
      handler: async args => {
        const {projectDir, worldbookDir} = resolveDirs(args);
        const cliArgs = ['check', worldbookDir, '--json', ...(args.static_only ? ['--static-only'] : [])];
        return execCli(runCheck, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_status',
      readOnly: true,
      description: '只读盘点作品第 0 至 5 层构筑进度、缺口清单与推荐技能。',
      inputSchema: objSchema({project_dir: PROJECT_DIR_PROP}),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        return execCli(runStatus, [projectDir, '--json'], projectDir);
      },
    },
    {
      name: 'ygg_context',
      readOnly: true,
      description: '只读封卷并推演指定场景的路由上下文与字符预算审计明细。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        worldline: {type: 'string'},
        time: {type: 'string'},
        plan: {type: 'string'},
        state_file: {type: 'string'},
        location: {type: 'string'},
        scene: {type: 'string'},
        present: stringListSchema('在场角色组 ID 列表。'),
        messages: stringListSchema('最近消息文本列表。'),
        no_auto_init: {type: 'boolean'},
        raw: {type: 'boolean'},
      }),
      handler: async args => {
        const {projectDir, worldbookDir} = resolveDirs(args);
        const cliArgs = [worldbookDir];
        if (args.worldline) cliArgs.push('--worldline', args.worldline);
        if (args.time) cliArgs.push('--time', args.time);
        if (args.plan) cliArgs.push('--plan', args.plan);
        if (args.state_file) cliArgs.push('--state', args.state_file);
        if (args.location) cliArgs.push('--location', args.location);
        if (args.scene) cliArgs.push('--scene', args.scene);
        for (const id of args.present ?? []) cliArgs.push('--present', id);
        for (const msg of args.messages ?? []) cliArgs.push('--message', msg);
        if (args.no_auto_init) cliArgs.push('--no-auto-init');
        if (args.raw) cliArgs.push('--raw');
        else cliArgs.push('--json');
        return execCli(runContext, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_what_if',
      readOnly: true,
      description: '在时间轴末尾对比默认路径与指定分支、方案、排除事件或停用角色组的差异与影响面。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        worldline: {type: 'string'},
        plan: {type: 'string'},
        exclude: stringListSchema('要排除的事件 ID 列表。'),
        branch: {
          type: 'array',
          description: '指定分支列表，每项为 "事件ID:分支ID" 字符串或 {event_id, branch_id} 对象。',
          items: {anyOf: [{type: 'string'}, {type: 'object', properties: {event_id: {type: 'string'}, branch_id: {type: 'string'}}, required: ['event_id', 'branch_id'], additionalProperties: false}]},
        },
        disable_group: stringListSchema('要停用的角色组 ID 列表。'),
      }),
      handler: async args => {
        const {projectDir, worldbookDir} = resolveDirs(args);
        const cliArgs = [worldbookDir, '--json'];
        if (args.worldline) cliArgs.push('--worldline', args.worldline);
        if (args.plan) cliArgs.push('--plan', args.plan);
        for (const id of args.exclude ?? []) cliArgs.push('--exclude', id);
        for (const item of args.branch ?? []) {
          const spec = typeof item === 'string' ? item : `${item.event_id}:${item.branch_id}`;
          cliArgs.push('--branch', spec);
        }
        for (const id of args.disable_group ?? []) cliArgs.push('--disable-group', id);
        return execCli(runIf, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_tree',
      readOnly: true,
      description: '只读生成世界书事件树与候选台词统计（不写出磁盘文件）。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        stats_only: {type: 'boolean'},
      }),
      handler: async args => {
        const {projectDir, worldbookDir} = resolveDirs(args);
        const cliArgs = [worldbookDir, '--json', ...(args.stats_only ? ['--stats-only'] : [])];
        return execCli(runTree, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_map_tree',
      readOnly: true,
      description: '只读查看世界书地点树、坐标、底图引用与通道边。',
      inputSchema: objSchema({project_dir: PROJECT_DIR_PROP}),
      handler: async args => {
        const {projectDir, worldbookDir} = resolveDirs(args);
        return execCli(runMap, ['tree', worldbookDir, '--json'], projectDir);
      },
    },
    {
      name: 'ygg_map_distance',
      readOnly: true,
      description: '计算两个地点之间的直线距离、通道路径与行程耗时。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        from: {type: 'string', description: '起点地点 ID。'},
        to: {type: 'string', description: '终点地点 ID。'},
        rate: {type: 'string', description: '可选行程速率名称。'},
      }, ['from', 'to']),
      handler: async args => {
        const {projectDir, worldbookDir} = resolveDirs(args);
        const cliArgs = ['distance', worldbookDir, assertArgString(args.from, 'from'), assertArgString(args.to, 'to'), '--json'];
        if (args.rate) cliArgs.push('--rate', args.rate);
        return execCli(runMap, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_map_slice',
      readOnly: true,
      description: '提取指定焦点地点的空间切片（位置链、邻近出口、下级区域与角色分布）。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        location: {type: 'string', description: '焦点地点 ID。'},
        worldline: {type: 'string'},
        time: {type: 'string'},
        plan: {type: 'string'},
        state_file: {type: 'string'},
        present: stringListSchema('在场角色组 ID 列表。'),
        max_nearby: {type: 'integer', minimum: 1},
      }, ['location']),
      handler: async args => {
        const {projectDir, worldbookDir} = resolveDirs(args);
        const cliArgs = ['slice', worldbookDir, assertArgString(args.location, 'location'), '--json'];
        if (args.worldline) cliArgs.push('--worldline', args.worldline);
        if (args.time) cliArgs.push('--time', args.time);
        if (args.plan) cliArgs.push('--plan', args.plan);
        if (args.state_file) cliArgs.push('--state', args.state_file);
        for (const id of args.present ?? []) cliArgs.push('--present', id);
        if (args.max_nearby !== undefined) cliArgs.push('--max-nearby', String(args.max_nearby));
        return execCli(runMap, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_map_canvas',
      readOnly: true,
      description: '计算指定层级地点底图的 viewBox、物理范围与子地点像素坐标对照表。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        parent_id: {type: 'string'},
        width: {type: 'integer', minimum: 200, maximum: 8000},
        height: {type: 'integer', minimum: 200, maximum: 8000},
        padding: {type: 'number', minimum: 0, maximum: 1},
      }),
      handler: async args => {
        const {projectDir, worldbookDir} = resolveDirs(args);
        const cliArgs = ['canvas', worldbookDir];
        if (args.parent_id) cliArgs.push(args.parent_id);
        if (args.width !== undefined) cliArgs.push('--width', String(args.width));
        if (args.height !== undefined) cliArgs.push('--height', String(args.height));
        if (args.padding !== undefined) cliArgs.push('--padding', String(args.padding));
        cliArgs.push('--json');
        return execCli(runMap, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_map_validate_svg',
      readOnly: true,
      description: '校验 SVG 文本或本地 SVG 文件是否符合离线静态安全限制。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        svg: {type: 'string', description: '待校验的 SVG 文本内容。'},
        file_path: {type: 'string', description: '待校验的 SVG 文件路径（与 svg 二选一）。'},
      }),
      handler: async args => {
        const hasSvg = typeof args.svg === 'string';
        const hasFile = typeof args.file_path === 'string' && args.file_path.trim().length > 0;
        if (hasSvg === hasFile) {
          return toolJson({ok: false, error: '必须且只能提供 svg 或 file_path 之一'}, true);
        }
        if (hasSvg) {
          const result = validateSafeSvg(args.svg);
          return toolJson({ok: result.ok, valid: result.ok, errors: result.errors}, !result.ok);
        }
        const {projectDir} = resolveDirs(args);
        return execCli(runMap, ['validate-svg', args.file_path, '--json'], projectDir);
      },
    },

    // --- Read-only: Play & Novel (8) ---
    {
      name: 'ygg_play_status',
      readOnly: true,
      description: '只读查看指定扮演存档的当前轮次、时空状态与待结算提示。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        save_id: {type: 'string'},
        saves_dir: SAVES_DIR_PROP,
      }, ['save_id']),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const cliArgs = ['status', assertArgString(args.save_id, 'save_id')];
        appendSavesDir(cliArgs, args.saves_dir, projectDir, pathImpl);
        return execCli(runPlay, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_play_context',
      readOnly: true,
      description: '只读生成指定扮演存档下一轮的路由上下文与审计信息。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        save_id: {type: 'string'},
        input: {type: 'string'},
        saves_dir: SAVES_DIR_PROP,
      }, ['save_id']),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const cliArgs = ['context', assertArgString(args.save_id, 'save_id'), '--json'];
        if (typeof args.input === 'string' && args.input.length > 0) cliArgs.push('--input', args.input);
        appendSavesDir(cliArgs, args.saves_dir, projectDir, pathImpl);
        return execCli(runPlay, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_play_bookkeeper_prompt',
      readOnly: true,
      description: '生成扮演后台状态更新提示词与 JSON Schema。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        save_id: {type: 'string'},
        narration: {type: 'string', description: '本轮叙事正文（pending 为 true 时可省略）。'},
        input: {type: 'string', description: '可选玩家输入文本。'},
        hint: {type: 'string', description: '可选修补提示文本。'},
        pending: {type: 'boolean', description: '为 true 时读取存档暂存轮次。'},
        saves_dir: SAVES_DIR_PROP,
      }, ['save_id']),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const saveId = assertArgString(args.save_id, 'save_id');
        if (args.pending) {
          const cliArgs = ['keep-prompt', saveId, '--pending'];
          appendSavesDir(cliArgs, args.saves_dir, projectDir, pathImpl);
          if (typeof args.hint === 'string' && args.hint.length > 0) {
            return withTempDir('ygg-mcp-keep-', async dir => {
              const hintFile = defaultPath.join(dir, 'hint.txt');
              await defaultFs.writeFile(hintFile, args.hint, 'utf8');
              return execCli(runPlay, [...cliArgs, '--hint-file', hintFile], projectDir);
            });
          }
          return execCli(runPlay, cliArgs, projectDir);
        }
        if (typeof args.narration !== 'string' || !args.narration.trim()) {
          return toolJson({ok: false, error: '未开启 pending 时须提供非空 narration'}, true);
        }
        return withTempDir('ygg-mcp-keep-', async dir => {
          const narrationFile = defaultPath.join(dir, 'narration.txt');
          await defaultFs.writeFile(narrationFile, args.narration, 'utf8');
          const cliArgs = ['keep-prompt', saveId, '--narration-file', narrationFile];
          if (typeof args.input === 'string' && args.input.length > 0) {
            const inputFile = defaultPath.join(dir, 'input.txt');
            await defaultFs.writeFile(inputFile, args.input, 'utf8');
            cliArgs.push('--input-file', inputFile);
          }
          if (typeof args.hint === 'string' && args.hint.length > 0) {
            const hintFile = defaultPath.join(dir, 'hint.txt');
            await defaultFs.writeFile(hintFile, args.hint, 'utf8');
            cliArgs.push('--hint-file', hintFile);
          }
          appendSavesDir(cliArgs, args.saves_dir, projectDir, pathImpl);
          return execCli(runPlay, cliArgs, projectDir);
        });
      },
    },
    {
      name: 'ygg_novel_list',
      readOnly: true,
      description: '列出作品写作目录（小说/）中的书目、卷章与支线统计。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        branch: {type: 'string'},
      }),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const cliArgs = ['list', projectDir, '--json'];
        if (args.branch) cliArgs.push('--branch', args.branch);
        return execCli(runNovel, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_novel_context',
      readOnly: true,
      description: '按指定章节锚点与视角执行无剧透封卷路由，返回写作上下文。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        chapter: {type: 'string', description: '章节相对路径。'},
      }, ['chapter']),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        return execCli(runNovel, ['context', projectDir, assertArgString(args.chapter, 'chapter'), '--json'], projectDir);
      },
    },
    {
      name: 'ygg_novel_check',
      readOnly: true,
      description: '执行写作目录确定性防吃书检查。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        chapter: {type: 'string'},
        deep_prompt: {type: 'boolean'},
      }),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const cliArgs = ['check', projectDir];
        if (args.chapter) cliArgs.push(args.chapter);
        if (args.deep_prompt) cliArgs.push('--deep-prompt');
        cliArgs.push('--json');
        return execCli(runNovel, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_novel_review_prompt',
      readOnly: true,
      description: '生成指定章节或全书的无剧透深校提示词与 JSON Schema。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        chapter: {type: 'string'},
      }),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const cliArgs = ['check', projectDir];
        if (args.chapter) cliArgs.push(args.chapter);
        cliArgs.push('--deep-prompt', '--json');
        return execCli(runNovel, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_novel_sync_prompt',
      readOnly: true,
      description: '生成章末事实提炼提示词与世界书同步提案 Schema。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        chapter: {type: 'string', description: '章节相对路径。'},
      }, ['chapter']),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        return execCli(runNovel, ['sync-prompt', projectDir, assertArgString(args.chapter, 'chapter'), '--json'], projectDir);
      },
    },

    // --- Read-only: Norms & Pack Preview (4) ---
    {
      name: 'ygg_norms_list',
      readOnly: true,
      description: '列出作品级与内置创作规范预设池及默认绑定配置。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        category: {type: 'string', enum: ['文本规范', '文风', '旁白']},
      }),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const cliArgs = ['list', projectDir, '--json'];
        if (args.category) cliArgs.push('--category', args.category);
        return execCli(runNorms, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_norms_show',
      readOnly: true,
      description: '查看指定分类与名称的创作规范预设内容与元数据。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        category: {type: 'string', enum: ['文本规范', '文风', '旁白']},
        name: {type: 'string'},
        raw: {type: 'boolean'},
      }, ['category', 'name']),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const cliArgs = ['show', projectDir, assertArgString(args.category, 'category'), assertArgString(args.name, 'name')];
        if (args.raw) cliArgs.push('--raw');
        else cliArgs.push('--json');
        return execCli(runNorms, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_norms_parse_st_preset',
      readOnly: true,
      description: '只读解析并清洗 SillyTavern 预设 JSON，返回分类条目与可选整理提示词。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        preset_json: jsonOrObjectSchema('预设 JSON 字符串或对象。'),
        file_path: {type: 'string', description: '预设 JSON 文件路径（与 preset_json 二选一）。'},
        source_name: {type: 'string'},
        include_disabled: {type: 'boolean'},
        prompt_only: {type: 'boolean'},
      }),
      handler: async args => {
        const hasInline = args.preset_json !== undefined;
        const hasFile = typeof args.file_path === 'string' && args.file_path.trim().length > 0;
        if (hasInline === hasFile) {
          return toolJson({ok: false, error: '必须且只能提供 preset_json 或 file_path 之一'}, true);
        }
        let doc;
        let sourceName = typeof args.source_name === 'string' && args.source_name.trim() ? args.source_name.trim() : '酒馆预设';
        if (hasFile) {
          const {projectDir} = resolveDirs(args);
          const inputFile = pathImpl.resolve(projectDir, args.file_path.trim());
          const stat = await lstatOrNull(fsImpl, inputFile);
          if (!stat) return toolJson({ok: false, error: `找不到预设文件：${inputFile}`}, true);
          if (stat.isSymbolicLink() || !stat.isFile()) return toolJson({ok: false, error: `预设文件须为普通文件：${inputFile}`}, true);
          if (stat.size > ST_PRESET_MAX_BYTES) return toolJson({ok: false, error: '预设文件超过 16 MB 上限'}, true);
          const rawBuf = await fsImpl.readFile(inputFile);
          const rawText = Buffer.isBuffer(rawBuf) ? rawBuf.toString('utf8') : String(rawBuf);
          doc = JSON.parse(rawText.replace(/^\uFEFF/u, ''));
          if (!args.source_name) sourceName = pathImpl.basename(inputFile, pathImpl.extname(inputFile));
        } else {
          doc = typeof args.preset_json === 'string'
            ? JSON.parse(args.preset_json.replace(/^\uFEFF/u, ''))
            : args.preset_json;
        }
        if (!isMap(doc)) return toolJson({ok: false, error: '酒馆预设根节点须为 JSON 对象'}, true);
        const parsed = parseSillyTavernPreset(doc, {sourceName});
        if (args.prompt_only) {
          const promptResult = buildStPresetConvertPrompt(parsed, {includeDisabled: Boolean(args.include_disabled)});
          return toolJson({...promptResult, summary: parsed.summary});
        }
        return toolJson(parsed);
      },
    },
    {
      name: 'ygg_pack_preview',
      readOnly: true,
      description: '只读预览角色卡打包清单、世界书哈希、程序指纹与检查结果（不写入磁盘）。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        face: {type: 'string', description: '可选卡面 YAML 文件路径，默认 <项目目录>/卡面.yaml。'},
        compatible: stringListSchema('可选兼容旧程序指纹列表（64 位小写十六进制）。'),
      }),
      handler: async args => {
        const {projectDir, worldbookDir} = resolveDirs(args);
        const faceFile = args.face ? pathImpl.resolve(projectDir, args.face) : pathImpl.join(projectDir, '卡面.yaml');
        let face = null;
        let hasFace = false;
        let faceError = null;
        const faceStat = await lstatOrNull(fsImpl, faceFile);
        if (faceStat) {
          if (faceStat.isSymbolicLink() || !faceStat.isFile()) {
            faceError = `卡面文件须为普通文件：${faceFile}`;
          } else {
            try {
              const parsed = parseYaml(await fsImpl.readFile(faceFile, 'utf8'));
              if (!isMap(parsed)) faceError = '卡面须为 YAML 映射';
              else { face = parsed; hasFace = true; }
            } catch (error) {
              faceError = `卡面 YAML 解析失败：${error.message}`;
            }
          }
        }
        const check = await checkWorldbook(worldbookDir, {sampling: true, fs: fsImpl, path: pathImpl});
        let worldbookEntries = null;
        let manifest = null;
        let collectError = null;
        try {
          worldbookEntries = await collectWorldbook(projectDir);
          const program = await collectProgram(REPO_ROOT);
          const programVersion = await readPackageVersion();
          const compatible = args.compatible ?? [];
          manifest = createManifest({
            cardId: typeof face?.卡ID === 'string' && face.卡ID.trim() ? face.卡ID.trim() : 'preview',
            cardVersion: typeof face?.卡版本 === 'string' && face.卡版本.trim() ? face.卡版本.trim() : '0.0.0',
            programVersion,
            worldbook: worldbookEntries,
            program,
            compatible,
          });
        } catch (error) {
          collectError = error.message;
        }
        const ok = !faceError && !collectError && check.errors.length === 0;
        return toolJson({
          ok,
          projectDir,
          worldbookDir,
          hasFace,
          faceSummary: hasFace ? {
            卡ID: face.卡ID ?? null,
            卡版本: face.卡版本 ?? null,
            名称: face.名称 ?? null,
            描述: face.描述 ?? null,
            方案数: isMap(face.按方案) ? Object.keys(face.按方案).length : 0,
          } : null,
          fileCount: worldbookEntries ? worldbookEntries.length : 0,
          checkSummary: check.summary,
          errors: [
            ...(faceError ? [faceError] : []),
            ...(collectError ? [collectError] : []),
            ...check.errors.map(item => `${item.规则} ${item.文件}：${item.说明}`),
          ],
          hintsCount: check.hints.length,
          manifest,
        }, !ok);
      },
    },

    // --- Read-only: Skills discovery & loading (2) ---
    {
      name: 'ygg_skills_list',
      readOnly: true,
      description: '只读发现当前环境可用的 Yggdrasill 官方技能目录。',
      inputSchema: objSchema({}),
      handler: async () => {
        const result = await discoverSkills({skillsDir, env, fsImpl, pathImpl});
        return toolJson({
          ok: true,
          source: result.source,
          skillsDir: result.skillsDir,
          count: result.count,
          skills: result.skills.map(publicSkillEntry),
          ...(result.note ? {note: result.note} : {}),
        });
      },
    },
    {
      name: 'load_skill',
      readOnly: true,
      description: '按技能 ID 只读加载 SKILL.md 或该技能目录下的安全相对子路径参考文档。',
      inputSchema: objSchema({
        skill_id: {type: 'string', description: '技能 ID，例如 ygg-guide。'},
        reference_path: {type: 'string', description: '可选。技能目录内的相对路径，例如 references/guide.md。'},
      }, ['skill_id']),
      handler: async args => {
        const skillId = assertArgString(args.skill_id, 'skill_id').trim();
        if (!isSafeSkillId(skillId)) {
          return toolJson({ok: false, error: `非法的技能 ID：${skillId}`}, true);
        }
        const refPath = args.reference_path === undefined ? null : String(args.reference_path).trim();
        if (refPath !== null && !isSafeRelativeSegments(refPath)) {
          return toolJson({ok: false, error: `非法的参考文档相对路径（拒绝绝对路径或越界段）：${refPath}`}, true);
        }
        const catalog = await discoverSkills({skillsDir, env, fsImpl, pathImpl});
        if (!catalog.count) {
          return toolJson({ok: false, error: SKILLS_SEARCH_NOTE}, true);
        }
        const entry = catalog.skills.find(item => item.id === skillId);
        if (!entry) {
          return toolJson({ok: false, error: `未找到技能：${skillId}`, available: catalog.skills.map(s => s.id)}, true);
        }
        const realSkillDir = await fsImpl.realpath(entry.skillDir);
        const targetRel = refPath ?? 'SKILL.md';
        const candidate = pathImpl.resolve(realSkillDir, targetRel);
        if (!isInsidePath(realSkillDir, candidate, pathImpl)) {
          return toolJson({ok: false, error: `路径越界，拒绝读取：${targetRel}`}, true);
        }
        const st = await lstatOrNull(fsImpl, candidate);
        if (!st) return toolJson({ok: false, error: `找不到技能文件：${skillId}/${targetRel}`}, true);
        if (st.isSymbolicLink() || !st.isFile()) {
          return toolJson({ok: false, error: `技能目标须为普通文件且不得为符号链接：${skillId}/${targetRel}`}, true);
        }
        const realTarget = await fsImpl.realpath(candidate);
        if (!isInsidePath(realSkillDir, realTarget, pathImpl)) {
          return toolJson({ok: false, error: `真实路径越界，拒绝读取：${targetRel}`}, true);
        }
        const content = await fsImpl.readFile(realTarget, 'utf8');
        return toolJson({
          ok: true,
          skill_id: skillId,
          path: targetRel,
          name: entry.name,
          description: entry.description,
          references: entry.references,
          content,
        });
      },
    },

    // --- Write tools (17) ---
    {
      name: 'ygg_init',
      readOnly: false,
      description: '初始化新作品目录及四份基础声明。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        era_prefix: {type: 'string'},
        year_digits: {type: 'integer', minimum: 1, maximum: 11},
        months: {type: 'integer', minimum: 1, maximum: 99},
        days_per_month: {type: 'integer', minimum: 1, maximum: 99},
        force: {type: 'boolean'},
      }),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const cliArgs = [projectDir];
        if (args.era_prefix) cliArgs.push('--era-prefix', args.era_prefix);
        if (args.year_digits !== undefined) cliArgs.push('--year-digits', String(args.year_digits));
        if (args.months !== undefined) cliArgs.push('--months', String(args.months));
        if (args.days_per_month !== undefined) cliArgs.push('--days-per-month', String(args.days_per_month));
        if (args.force) cliArgs.push('--force');
        cliArgs.push('--json');
        return execCli(runInit, cliArgs, cwd);
      },
    },
    {
      name: 'ygg_format',
      readOnly: false,
      description: '统一世界书 YAML 排版与键顺序（默认写入；传 check_only=true 仅检查）。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        check_only: {type: 'boolean'},
      }),
      handler: async args => {
        const {projectDir, worldbookDir} = resolveDirs(args);
        return execCli(runFormat, [worldbookDir, args.check_only ? '--check' : '--write', '--json'], projectDir);
      },
    },
    {
      name: 'ygg_migrate',
      readOnly: false,
      description: '将单层角色档案等价上提为组级基线并去重可继承初始能力。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        dry_run: {type: 'boolean'},
        multi_only: {type: 'boolean'},
      }),
      handler: async args => {
        const {projectDir, worldbookDir} = resolveDirs(args);
        const cliArgs = [worldbookDir, '--json'];
        if (args.dry_run) cliArgs.push('--dry-run');
        if (args.multi_only) cliArgs.push('--multi-only');
        return execCli(runMigrate, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_map_save_svg_basemap',
      readOnly: false,
      description: '校验静态安全 SVG 后写入 <作品>/地图/，并可按需更新对应地点文件的 底图 字段。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        file_name: {type: 'string', description: '地图/ 下的安全相对 .svg 文件路径，例如 天下.svg。'},
        svg: {type: 'string', description: '静态安全 SVG 文本内容。'},
        location_id: {type: 'string', description: '可选。要绑定底图的地点 ID；省略且提供 bounds 时写入 地点/地点.txt。'},
        bounds: {
          type: 'array',
          description: '可选。长度 4 的物理范围数组 [西, 南, 东, 北]；提供时将更新对应地点文件的 底图 字段。',
          minItems: 4,
          maxItems: 4,
          items: {anyOf: [{type: 'string'}, {type: 'number'}]},
        },
      }, ['file_name', 'svg']),
      handler: async args => {
        const {projectDir, worldbookDir} = resolveDirs(args);
        const relFile = assertArgString(args.file_name, 'file_name').trim();
        if (!isSafeBasemapRelFile(relFile) || !/\.svg$/iu.test(relFile)) {
          return toolJson({ok: false, error: `非法的 SVG 底图相对路径：${relFile}`}, true);
        }
        const checkSvg = validateSafeSvg(args.svg);
        if (!checkSvg.ok) {
          return toolJson({ok: false, error: 'SVG 安全校验失败', details: checkSvg.errors}, true);
        }

        const mapsDir = pathImpl.join(projectDir, '地图');
        const mapsStat = await lstatOrNull(fsImpl, mapsDir);
        if (mapsStat && (mapsStat.isSymbolicLink() || !mapsStat.isDirectory())) {
          return toolJson({ok: false, error: `地图目录不是普通目录：${mapsDir}`}, true);
        }
        await fsImpl.mkdir(mapsDir, {recursive: true});
        const realMapsDir = await fsImpl.realpath(mapsDir);
        const targetSvg = pathImpl.resolve(realMapsDir, relFile);
        if (!isInsidePath(realMapsDir, targetSvg, pathImpl)) {
          return toolJson({ok: false, error: `底图路径越界：${relFile}`}, true);
        }
        // Check no symlink ancestors inside 地图/
        const relParts = relFile.split('/');
        let cur = realMapsDir;
        for (let i = 0; i < relParts.length - 1; i += 1) {
          cur = pathImpl.join(cur, relParts[i]);
          const partStat = await lstatOrNull(fsImpl, cur);
          if (partStat && (partStat.isSymbolicLink() || !partStat.isDirectory())) {
            return toolJson({ok: false, error: `地图子目录不得为符号链接：${relParts.slice(0, i + 1).join('/')}`}, true);
          }
        }
        const existingSvgStat = await lstatOrNull(fsImpl, targetSvg);
        if (existingSvgStat && (existingSvgStat.isSymbolicLink() || !existingSvgStat.isFile())) {
          return toolJson({ok: false, error: `目标底图路径不是普通文件：${targetSvg}`}, true);
        }

        let updatedLocationFile = null;
        if (args.bounds !== undefined) {
          if (!Array.isArray(args.bounds) || args.bounds.length !== 4) {
            return toolJson({ok: false, error: 'bounds 须为长度 4 的数组 [西, 南, 东, 北]'}, true);
          }
          const locationDir = pathImpl.join(worldbookDir, '地点');
          const locDirStat = await lstatOrNull(fsImpl, locationDir);
          if (!locDirStat || locDirStat.isSymbolicLink() || !locDirStat.isDirectory()) {
            return toolJson({ok: false, error: `缺少普通地点目录：${locationDir}`}, true);
          }
          const realLocDir = await fsImpl.realpath(locationDir);
          let targetLocFile = pathImpl.join(realLocDir, '地点.txt');
          let spatial = null;
          if (typeof args.location_id === 'string' && args.location_id.trim()) {
            const locId = args.location_id.trim();
            const compiled = await compileWorldbook(worldbookDir, {fs: fsImpl, path: pathImpl});
            spatial = compiled.decl?.spatial ?? null;
            const entry = (compiled.catalog?.entries?.地点 ?? []).find(item => item.id === locId);
            if (!entry) return toolJson({ok: false, error: `地点不存在：${locId}`}, true);
            targetLocFile = pathImpl.resolve(worldbookDir, entry.文件);
          } else {
            try {
              const compiled = await compileWorldbook(worldbookDir, {fs: fsImpl, path: pathImpl});
              spatial = compiled.decl?.spatial ?? null;
            } catch {
              spatial = null;
            }
          }
          if (!isInsidePath(realLocDir, targetLocFile, pathImpl)) {
            return toolJson({ok: false, error: `地点文件路径越界：${targetLocFile}`}, true);
          }
          const rawBasemap = {文件: relFile, 范围: args.bounds};
          const parsedMeta = parseBasemapMeta(rawBasemap, spatial);
          if (!parsedMeta?.valid) {
            return toolJson({ok: false, error: parsedMeta?.error ?? '底图范围校验失败'}, true);
          }
          const locFileStat = await lstatOrNull(fsImpl, targetLocFile);
          if (locFileStat && (locFileStat.isSymbolicLink() || !locFileStat.isFile())) {
            return toolJson({ok: false, error: `地点文件须为普通文件：${targetLocFile}`}, true);
          }
          if (!locFileStat && args.location_id) {
            return toolJson({ok: false, error: `找不到地点文件：${targetLocFile}`}, true);
          }
          let doc = {};
          if (locFileStat) {
            const parsed = parseYaml(await fsImpl.readFile(targetLocFile, 'utf8'));
            if (parsed !== null && parsed !== undefined) {
              if (!isMap(parsed)) return toolJson({ok: false, error: `地点文件根节点须为 YAML 映射：${targetLocFile}`}, true);
              doc = {...parsed};
            }
          }
          doc.底图 = rawBasemap;
          await writeAtomic(fsImpl, pathImpl, targetSvg, args.svg);
          await writeAtomic(fsImpl, pathImpl, targetLocFile, stringifyYaml(doc));
          updatedLocationFile = targetLocFile;
        } else {
          await writeAtomic(fsImpl, pathImpl, targetSvg, args.svg);
        }

        return toolJson({
          ok: true,
          file: targetSvg,
          relativeFile: `地图/${relFile}`,
          ...(updatedLocationFile ? {updatedLocationFile, bounds: args.bounds} : {}),
        });
      },
    },
    {
      name: 'ygg_play_init_sandbox',
      readOnly: false,
      description: '从零设定 spec 初始化新的扮演存档。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        save_id: {type: 'string'},
        spec: jsonOrObjectSchema('零设定开局 spec 对象或 JSON 字符串。'),
        prefs: jsonOrObjectSchema('可选扮演偏好对象或 JSON 字符串。'),
        force: {type: 'boolean'},
        saves_dir: SAVES_DIR_PROP,
      }, ['save_id', 'spec']),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const saveId = assertArgString(args.save_id, 'save_id');
        return withTempDir('ygg-mcp-play-init-', async dir => {
          const specFile = defaultPath.join(dir, 'spec.json');
          await defaultFs.writeFile(specFile, toJsonString(args.spec, 'spec'), 'utf8');
          const cliArgs = ['sandbox-init', saveId, '--spec', specFile];
          if (args.prefs !== undefined) cliArgs.push('--prefs', toJsonString(args.prefs, 'prefs'));
          if (args.force) cliArgs.push('--force');
          appendSavesDir(cliArgs, args.saves_dir, projectDir, pathImpl);
          return execCli(runPlay, cliArgs, projectDir);
        });
      },
    },
    {
      name: 'ygg_play_init_card',
      readOnly: false,
      description: '从作品目录或成品角色卡初始化新的扮演存档。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        save_id: {type: 'string'},
        source: {type: 'string', description: '可选。作品目录或角色卡路径；默认使用当前作品目录。'},
        plan: {type: 'string'},
        worldline: {type: 'string'},
        time: {type: 'string'},
        roleplay: {type: 'string'},
        player_spec: jsonOrObjectSchema('可选玩家定制对象或 JSON 字符串。'),
        prefs: jsonOrObjectSchema('可选扮演偏好对象或 JSON 字符串。'),
        living: {type: 'boolean'},
        force: {type: 'boolean'},
        saves_dir: SAVES_DIR_PROP,
      }, ['save_id']),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const saveId = assertArgString(args.save_id, 'save_id');
        const source = args.source ? pathImpl.resolve(projectDir, args.source) : projectDir;
        const cliArgs = ['card-init', saveId, '--source', source];
        if (args.plan) cliArgs.push('--plan', args.plan);
        if (args.worldline) cliArgs.push('--worldline', args.worldline);
        if (args.time) cliArgs.push('--time', args.time);
        if (args.roleplay) cliArgs.push('--roleplay', args.roleplay);
        if (args.player_spec !== undefined) cliArgs.push('--player-spec', toJsonString(args.player_spec, 'player_spec'));
        if (args.prefs !== undefined) cliArgs.push('--prefs', toJsonString(args.prefs, 'prefs'));
        if (args.living) cliArgs.push('--living');
        if (args.force) cliArgs.push('--force');
        appendSavesDir(cliArgs, args.saves_dir, projectDir, pathImpl);
        return execCli(runPlay, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_play_commit',
      readOnly: false,
      description: '提交一轮扮演正文与后台状态更新 JSON，写入新楼层快照。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        save_id: {type: 'string'},
        keep_json: jsonOrObjectSchema('后台状态更新 JSON 对象或字符串。'),
        narration: {type: 'string'},
        input: {type: 'string'},
        pending: {type: 'boolean'},
        allow_partial: {type: 'boolean'},
        saves_dir: SAVES_DIR_PROP,
      }, ['save_id', 'keep_json']),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const saveId = assertArgString(args.save_id, 'save_id');
        return withTempDir('ygg-mcp-play-commit-', async dir => {
          const keepFile = defaultPath.join(dir, 'keep.json');
          await defaultFs.writeFile(keepFile, toJsonString(args.keep_json, 'keep_json'), 'utf8');
          const cliArgs = ['commit', saveId, '--keep-file', keepFile];
          if (args.pending) {
            cliArgs.push('--pending');
          } else {
            if (typeof args.narration !== 'string' || !args.narration.trim()) {
              return toolJson({ok: false, error: '未开启 pending 时须提供非空 narration'}, true);
            }
            const narrationFile = defaultPath.join(dir, 'narration.txt');
            await defaultFs.writeFile(narrationFile, args.narration, 'utf8');
            cliArgs.push('--narration-file', narrationFile);
            if (typeof args.input === 'string' && args.input.length > 0) {
              const inputFile = defaultPath.join(dir, 'input.txt');
              await defaultFs.writeFile(inputFile, args.input, 'utf8');
              cliArgs.push('--input-file', inputFile);
            }
          }
          if (args.allow_partial) cliArgs.push('--allow-partial');
          appendSavesDir(cliArgs, args.saves_dir, projectDir, pathImpl);
          return execCli(runPlay, cliArgs, projectDir);
        });
      },
    },
    {
      name: 'ygg_play_rollback',
      readOnly: false,
      description: '将扮演存档回退至上一轮或指定轮次。可选布尔属性 rollbackGrowth（默认 true，传 false 时保留已写入的世界书扩展设定文件）。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        save_id: {type: 'string'},
        to: {type: 'integer', minimum: 0},
        rollbackGrowth: {type: 'boolean', description: '可选，默认 true；传 false 时保留已写入的世界书扩展设定文件。'},
        saves_dir: SAVES_DIR_PROP,
      }, ['save_id']),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const cliArgs = ['undo', assertArgString(args.save_id, 'save_id')];
        if (args.to !== undefined) cliArgs.push('--to', String(args.to));
        if (args.rollbackGrowth === false) cliArgs.push('--keep-growth');
        appendSavesDir(cliArgs, args.saves_dir, projectDir, pathImpl);
        return execCli(runPlay, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_play_export',
      readOnly: false,
      description: '将扮演存档导出为可继续编辑或打包的作品目录。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        save_id: {type: 'string'},
        out_dir: {type: 'string'},
        plan_id: {type: 'string'},
        adopt_player: {type: 'boolean'},
        promote_events: {type: 'boolean'},
        pack: {type: 'boolean'},
        force: {type: 'boolean'},
        saves_dir: SAVES_DIR_PROP,
      }, ['save_id', 'out_dir']),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const cliArgs = ['export', assertArgString(args.save_id, 'save_id'), '--out', assertArgString(args.out_dir, 'out_dir')];
        if (args.plan_id) cliArgs.push('--plan-id', args.plan_id);
        if (args.adopt_player) cliArgs.push('--adopt-player');
        if (args.promote_events) cliArgs.push('--promote-events');
        if (args.pack) cliArgs.push('--pack');
        if (args.force) cliArgs.push('--force');
        appendSavesDir(cliArgs, args.saves_dir, projectDir, pathImpl);
        return execCli(runPlay, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_play_config',
      readOnly: false,
      description: '查看或更新扮演存档的偏好与动态扩写开关。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        save_id: {type: 'string'},
        living: {type: 'boolean'},
        prefs: jsonOrObjectSchema('扮演偏好补丁对象或 JSON 字符串。'),
        text_norms: {type: 'string'},
        text_norms_custom: {type: 'string'},
        clear_text_norms: {type: 'boolean'},
        options: {type: 'boolean'},
        options_mode: {type: 'string', enum: ['text', 'native']},
        style_mode: {type: 'string', enum: ['inherit', 'off', 'custom']},
        style: {type: 'string'},
        style_preset: {type: 'string'},
        pov: {type: 'string'},
        length: {type: 'string'},
        clear_style: {type: 'boolean'},
        narrator: {type: 'boolean'},
        narrator_preset: {type: 'string'},
        narrator_name: {type: 'string'},
        narrator_role: {type: 'string'},
        narrator_traits: {type: 'string'},
        narrator_voice: {type: 'string'},
        clear_narrator: {type: 'boolean'},
        saves_dir: SAVES_DIR_PROP,
      }, ['save_id']),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const cliArgs = ['config', assertArgString(args.save_id, 'save_id')];
        if (args.living !== undefined) cliArgs.push('--living', args.living ? 'on' : 'off');
        if (args.prefs !== undefined) cliArgs.push('--prefs', toJsonString(args.prefs, 'prefs'));
        if (args.text_norms !== undefined) cliArgs.push('--text-norms', args.text_norms);
        if (args.text_norms_custom !== undefined) cliArgs.push('--text-norms-custom', args.text_norms_custom);
        if (args.clear_text_norms) cliArgs.push('--clear-text-norms');
        if (args.options !== undefined) cliArgs.push('--options', args.options ? 'on' : 'off');
        if (args.options_mode !== undefined) cliArgs.push('--options-mode', args.options_mode);
        if (args.style_mode !== undefined) cliArgs.push('--style-mode', args.style_mode);
        if (args.style !== undefined) cliArgs.push('--style', args.style);
        if (args.style_preset !== undefined) cliArgs.push('--style-preset', args.style_preset);
        if (args.pov !== undefined) cliArgs.push('--pov', args.pov);
        if (args.length !== undefined) cliArgs.push('--length', args.length);
        if (args.clear_style) cliArgs.push('--clear-style');
        if (args.narrator !== undefined) cliArgs.push('--narrator', args.narrator ? 'on' : 'off');
        if (args.narrator_preset !== undefined) cliArgs.push('--narrator-preset', args.narrator_preset);
        if (args.narrator_name !== undefined) cliArgs.push('--narrator-name', args.narrator_name);
        if (args.narrator_role !== undefined) cliArgs.push('--narrator-role', args.narrator_role);
        if (args.narrator_traits !== undefined) cliArgs.push('--narrator-traits', args.narrator_traits);
        if (args.narrator_voice !== undefined) cliArgs.push('--narrator-voice', args.narrator_voice);
        if (args.clear_narrator) cliArgs.push('--clear-narrator');
        appendSavesDir(cliArgs, args.saves_dir, projectDir, pathImpl);
        return execCli(runPlay, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_novel_sync_apply',
      readOnly: false,
      description: '校验章末同步提案并在复检无新增错误后写入世界书。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        chapter: {type: 'string'},
        proposal: jsonOrObjectSchema('同步提案 JSON 对象或字符串。'),
        dry_run: {type: 'boolean'},
      }, ['chapter', 'proposal']),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const chapter = assertArgString(args.chapter, 'chapter');
        return withTempDir('ygg-mcp-novel-sync-', async dir => {
          const proposalFile = defaultPath.join(dir, 'proposal.json');
          await defaultFs.writeFile(proposalFile, toJsonString(args.proposal, 'proposal'), 'utf8');
          const cliArgs = ['sync-apply', projectDir, chapter, '--proposal', proposalFile];
          if (args.dry_run) cliArgs.push('--dry-run');
          cliArgs.push('--json');
          return execCli(runNovel, cliArgs, projectDir);
        });
      },
    },
    {
      name: 'ygg_novel_export',
      readOnly: false,
      description: '导出写作目录为 Markdown、TXT 或 EPUB 3 文件。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        format: {type: 'string', enum: ['md', 'txt', 'epub']},
        out_file: {type: 'string'},
        scope: {type: 'string'},
      }, ['format', 'out_file']),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const cliArgs = ['export', projectDir, '--format', assertArgString(args.format, 'format'), '--out', assertArgString(args.out_file, 'out_file')];
        if (args.scope) cliArgs.push('--scope', args.scope);
        cliArgs.push('--json');
        return execCli(runNovel, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_novel_config',
      readOnly: false,
      description: '更新小说书目或指定支线的创作规范绑定与文风补充说明。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        branch: {type: 'string'},
        text_norms: {type: 'string'},
        style_preset: {type: 'string'},
        style: {type: 'string'},
        clear_style: {type: 'boolean'},
      }),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const cliArgs = ['config', projectDir];
        if (args.branch) cliArgs.push('--branch', args.branch);
        if (args.text_norms !== undefined) cliArgs.push('--text-norms', args.text_norms);
        if (args.style_preset !== undefined) cliArgs.push('--style-preset', args.style_preset);
        if (args.style !== undefined) cliArgs.push('--style', args.style);
        if (args.clear_style) cliArgs.push('--clear-style');
        cliArgs.push('--json');
        return execCli(runNovel, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_norms_save',
      readOnly: false,
      description: '保存自定义文本规范、文风或旁白预设到 <作品>/规范/。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        category: {type: 'string', enum: ['文本规范', '文风', '旁白']},
        name: {type: 'string'},
        content: {type: 'string'},
        title: {type: 'string'},
        summary: {type: 'string'},
        force: {type: 'boolean'},
      }, ['category', 'name', 'content']),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const cliArgs = ['save', projectDir, assertArgString(args.category, 'category'), assertArgString(args.name, 'name'),
          '--content', assertArgString(args.content, 'content')];
        if (args.title !== undefined) cliArgs.push('--title', args.title);
        if (args.summary !== undefined) cliArgs.push('--summary', args.summary);
        if (args.force) cliArgs.push('--force');
        cliArgs.push('--json');
        return execCli(runNorms, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_norms_delete',
      readOnly: false,
      description: '删除作品自定义创作规范预设（内置只读预设不可删除）。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        category: {type: 'string', enum: ['文本规范', '文风', '旁白']},
        name: {type: 'string'},
      }, ['category', 'name']),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        return execCli(runNorms, ['delete', projectDir, assertArgString(args.category, 'category'), assertArgString(args.name, 'name'), '--json'], projectDir);
      },
    },
    {
      name: 'ygg_norms_use',
      readOnly: false,
      description: '更新作品级默认文本规范与文风绑定（写入 规范/配置.yaml）。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        text_norms: {type: 'string'},
        style: {type: 'string'},
      }),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const cliArgs = ['use', projectDir];
        if (args.text_norms !== undefined) cliArgs.push('--text-norms', args.text_norms);
        if (args.style !== undefined) cliArgs.push('--style', args.style);
        cliArgs.push('--json');
        return execCli(runNorms, cliArgs, projectDir);
      },
    },
    {
      name: 'ygg_pack',
      readOnly: false,
      description: '校验并打包作品为 SillyTavern 增强角色卡 JSON（可选仅生成 bundle）。',
      inputSchema: objSchema({
        project_dir: PROJECT_DIR_PROP,
        face: {type: 'string'},
        prepare_only: {type: 'boolean'},
        compatible: stringListSchema('兼容旧程序指纹列表（64 位小写十六进制）。'),
      }),
      handler: async args => {
        const {projectDir} = resolveDirs(args);
        const cliArgs = [projectDir];
        if (args.face) cliArgs.push('--face', args.face);
        if (args.prepare_only) cliArgs.push('--prepare-only');
        for (const fp of args.compatible ?? []) cliArgs.push('--compatible', fp);
        return execCli(runPack, cliArgs, projectDir);
      },
    },
  ];

  return defs;
}

const RESOURCES = Object.freeze([
  {
    uri: RESOURCE_GUIDE,
    name: 'Yggdrasill MCP Guide',
    description: '作品目录分层结构、写作与扮演协同约定及 MCP 工具速查。',
    mimeType: 'text/markdown',
  },
  {
    uri: RESOURCE_INSTRUCTIONS,
    name: 'Project Instructions',
    description: '只读合并当前作品根目录 AGENTS.md 的创作指令。',
    mimeType: 'text/markdown',
  },
  {
    uri: RESOURCE_SKILLS_CATALOG,
    name: 'Skills Catalog',
    description: '当前发现的 Yggdrasill 技能目录 JSON。',
    mimeType: 'application/json',
  },
]);

function jsonRpcError(id, code, message, data) {
  return {
    jsonrpc: '2.0',
    id: id ?? null,
    error: {code, message, ...(data !== undefined ? {data} : {})},
  };
}

function jsonRpcResult(id, result) {
  return {jsonrpc: '2.0', id, result};
}

export async function runMcp(args, {
  cwd = process.cwd(),
  stdin = process.stdin,
  stdout = process.stdout,
  stderr = process.stderr,
  fs: fsImpl = defaultFs,
  path: pathImpl = defaultPath,
  env = process.env,
} = {}) {
  let opts;
  try {
    opts = parseMcpArgs(args);
  } catch (error) {
    stderr.write(`${MCP_USAGE}错误 mcp.参数：${error.message}\n`);
    return 1;
  }
  if (opts.help) {
    stdout.write(MCP_USAGE);
    return 0;
  }
  if (opts.version) {
    const version = await readPackageVersion();
    stdout.write(`yggdrasill ${version}\n`);
    return 0;
  }

  const version = await readPackageVersion();
  const defaultProject = opts.project ? pathImpl.resolve(cwd, opts.project) : null;
  const tools = buildTools({
    cwd,
    defaultProject,
    fsImpl,
    pathImpl,
    env,
    skillsDir: opts.skillsDir,
  });
  const toolMap = new Map(tools.map(tool => [tool.name, tool]));
  const visibleTools = opts.readOnly ? tools.filter(tool => tool.readOnly) : tools;

  let frameMode = null; // 'jsonl' | 'content-length'

  const sendMessage = msg => {
    const body = JSON.stringify(msg);
    if (frameMode === 'content-length') {
      const len = Buffer.byteLength(body, 'utf8');
      stdout.write(`Content-Length: ${len}\r\n\r\n${body}`);
    } else {
      stdout.write(`${body}\n`);
    }
  };

  const handleRequest = async message => {
    if (!isMap(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      if (isMap(message) && Object.hasOwn(message, 'id')) {
        sendMessage(jsonRpcError(message.id, -32600, 'Invalid Request'));
      } else {
        sendMessage(jsonRpcError(null, -32600, 'Invalid Request'));
      }
      return;
    }

    const isNotification = !Object.hasOwn(message, 'id');
    const {id, method, params} = message;

    if (isNotification) {
      // Standard notifications (e.g., notifications/initialized) produce no response.
      return;
    }

    try {
      if (method === 'initialize') {
        const requestedVersion = typeof params?.protocolVersion === 'string' && params.protocolVersion.trim()
          ? params.protocolVersion.trim()
          : DEFAULT_PROTOCOL_VERSION;
        sendMessage(jsonRpcResult(id, {
          protocolVersion: requestedVersion,
          capabilities: {tools: {}, resources: {}},
          serverInfo: {name: SERVER_NAME, version},
        }));
        return;
      }

      if (method === 'ping') {
        sendMessage(jsonRpcResult(id, {}));
        return;
      }

      if (method === 'tools/list') {
        sendMessage(jsonRpcResult(id, {
          tools: visibleTools.map(({name, description, inputSchema}) => ({name, description, inputSchema})),
        }));
        return;
      }

      if (method === 'tools/call') {
        if (!isMap(params) || typeof params.name !== 'string' || !params.name.trim()) {
          sendMessage(jsonRpcError(id, -32602, 'Invalid params: missing tool name'));
          return;
        }
        const toolName = params.name.trim();
        const toolArgs = params.arguments === undefined ? {} : params.arguments;
        if (!isMap(toolArgs)) {
          sendMessage(jsonRpcError(id, -32602, 'Invalid params: arguments must be an object'));
          return;
        }
        const tool = toolMap.get(toolName);
        if (!tool) {
          sendMessage(jsonRpcResult(id, toolJson({ok: false, error: `未知工具：${toolName}`}, true)));
          return;
        }
        if (opts.readOnly && !tool.readOnly) {
          sendMessage(jsonRpcResult(id, toolJson({
            ok: false,
            error: `当前为 --read-only 只读模式，已拒绝写入工具调用：${toolName}`,
          }, true)));
          return;
        }
        try {
          const result = await tool.handler(toolArgs);
          sendMessage(jsonRpcResult(id, result));
        } catch (error) {
          sendMessage(jsonRpcResult(id, toolJson({
            ok: false,
            error: error?.message ?? String(error),
          }, true)));
        }
        return;
      }

      if (method === 'resources/list') {
        sendMessage(jsonRpcResult(id, {resources: RESOURCES}));
        return;
      }

      if (method === 'resources/read') {
        if (!isMap(params) || typeof params.uri !== 'string' || !params.uri.trim()) {
          sendMessage(jsonRpcError(id, -32602, 'Invalid params: missing resource uri'));
          return;
        }
        const uri = params.uri.trim();
        if (uri === RESOURCE_GUIDE) {
          sendMessage(jsonRpcResult(id, {
            contents: [{uri, mimeType: 'text/markdown', text: buildGuideMarkdown()}],
          }));
          return;
        }
        if (uri === RESOURCE_INSTRUCTIONS) {
          const {projectDir} = resolveProjectPaths(null, {defaultProject, cwd, pathImpl});
          const agentsPath = pathImpl.join(projectDir, 'AGENTS.md');
          const st = await lstatOrNull(fsImpl, agentsPath);
          let text = '当前作品目录未提供 AGENTS.md。';
          if (st && !st.isSymbolicLink() && st.isFile()) {
            const content = await fsImpl.readFile(agentsPath, 'utf8');
            text = content.trim() ? content : '当前作品目录 AGENTS.md 为空。';
          }
          sendMessage(jsonRpcResult(id, {
            contents: [{uri, mimeType: 'text/markdown', text}],
          }));
          return;
        }
        if (uri === RESOURCE_SKILLS_CATALOG) {
          const catalog = await discoverSkills({skillsDir: opts.skillsDir, env, fsImpl, pathImpl});
          const payload = {
            ok: true,
            source: catalog.source,
            skillsDir: catalog.skillsDir,
            count: catalog.count,
            skills: catalog.skills.map(publicSkillEntry),
            ...(catalog.note ? {note: catalog.note} : {}),
          };
          sendMessage(jsonRpcResult(id, {
            contents: [{uri, mimeType: 'application/json', text: JSON.stringify(payload, null, 2)}],
          }));
          return;
        }
        sendMessage(jsonRpcError(id, -32002, `Resource not found: ${uri}`));
        return;
      }

      sendMessage(jsonRpcError(id, -32601, `Method not found: ${method}`));
    } catch (error) {
      stderr.write(`mcp 请求处理异常：${error?.message ?? String(error)}\n`);
      sendMessage(jsonRpcError(id, -32603, error?.message ?? 'Internal error'));
    }
  };

  let buffer = Buffer.alloc(0);
  let queue = Promise.resolve();
  let streamError = null;

  const enqueueRawJson = rawText => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    queue = queue.then(async () => {
      let message;
      try {
        message = JSON.parse(trimmed);
      } catch (error) {
        sendMessage(jsonRpcError(null, -32700, `Parse error: ${error.message}`));
        return;
      }
      await handleRequest(message);
    });
  };

  const drainBuffer = () => {
    while (buffer.length > 0) {
      if (frameMode === null) {
        const preview = buffer.toString('utf8', 0, Math.min(buffer.length, 32)).replace(/^\s+/u, '');
        if (!preview) {
          buffer = Buffer.alloc(0);
          return;
        }
        if (/^content-length:/iu.test(preview)) {
          frameMode = 'content-length';
        } else if (preview.length < 'content-length:'.length && 'content-length:'.startsWith(preview.toLowerCase())) {
          // Wait for more bytes before choosing frame mode.
          return;
        } else {
          frameMode = 'jsonl';
        }
      }

      if (frameMode === 'content-length') {
        let headerEnd = buffer.indexOf('\r\n\r\n');
        let sepLen = 4;
        if (headerEnd === -1) {
          headerEnd = buffer.indexOf('\n\n');
          sepLen = 2;
        }
        if (headerEnd === -1) return;
        const headerText = buffer.toString('utf8', 0, headerEnd);
        const match = /^content-length:\s*(\d+)\s*$/imu.exec(headerText);
        if (!match) {
          buffer = buffer.subarray(headerEnd + sepLen);
          sendMessage(jsonRpcError(null, -32700, 'Parse error: invalid Content-Length header'));
          continue;
        }
        const contentLen = Number(match[1]);
        if (!Number.isSafeInteger(contentLen) || contentLen < 0 || contentLen > MAX_FRAME_BYTES) {
          buffer = buffer.subarray(headerEnd + sepLen);
          sendMessage(jsonRpcError(null, -32700, 'Parse error: Content-Length out of range'));
          continue;
        }
        const totalLen = headerEnd + sepLen + contentLen;
        if (buffer.length < totalLen) return;
        const body = buffer.toString('utf8', headerEnd + sepLen, totalLen);
        buffer = buffer.subarray(totalLen);
        enqueueRawJson(body);
        continue;
      }

      // jsonl framing
      const nl = buffer.indexOf('\n');
      if (nl === -1) return;
      const line = buffer.toString('utf8', 0, nl);
      buffer = buffer.subarray(nl + 1);
      enqueueRawJson(line);
    }
  };

  await new Promise(resolve => {
    const onData = chunk => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8');
      buffer = buffer.length ? Buffer.concat([buffer, buf]) : buf;
      drainBuffer();
    };
    const onEnd = () => {
      if (buffer.length > 0 && frameMode !== 'content-length') {
        const trailing = buffer.toString('utf8');
        buffer = Buffer.alloc(0);
        if (trailing.trim()) {
          if (frameMode === null) frameMode = 'jsonl';
          enqueueRawJson(trailing);
        }
      }
      resolve();
    };
    const onError = error => {
      streamError = error;
      resolve();
    };
    stdin.on('data', onData);
    stdin.once('end', onEnd);
    stdin.once('close', onEnd);
    stdin.once('error', onError);
    if (typeof stdin.resume === 'function') stdin.resume();
  });

  await queue;
  if (streamError) {
    stderr.write(`mcp 输入流异常：${streamError?.message ?? String(streamError)}\n`);
    return 1;
  }
  return 0;
}
