// 基于 esbuild-wasm 的零 Node 依赖一键角色卡打包器。
// 严格复刻 adapter/pack.mjs 的全部校验、开局方案干跑、外观主题校验、40 文件程序清单核对与落盘前自检。
import * as esbuild from 'esbuild-wasm/esm/browser.js';
import {isAuthorAuxPath} from './studioEngine';
import {Buffer} from '../shims/buffer';
import {createHash} from '../shims/crypto';
import * as posixPath from '../shims/path';
import {checkWorldbook} from '../../../checker/index.mjs';
import {parseYaml} from '../../../core/yaml.mjs';
import {compileWorldbook} from '../../../core/catalog.mjs';
import {createProtocol, seal} from '../../../core/protocol.mjs';
import {applyCommands} from '../../../core/commands.mjs';
import {codepointCompare, isMap} from '../../../core/utils.mjs';
// @ts-expect-error 根仓 core/sha256.mjs 无独立类型声明，直接复用只读内核
import {embedCardInPng as rawEmbedCardInPng} from '../../../core/sha256.mjs';

const embedCardInPng = rawEmbedCardInPng as (
  pngBytes: Uint8Array,
  cardObj: unknown,
) => Uint8Array;
import {adaptOpeningCommands} from '../../../adapter/opening.mjs';
import {
  createManifest,
  PROGRAM_TEMPLATES,
  RUNTIME_ROOT,
  sha256,
  virtualPath,
} from '../../../adapter/manifest.mjs';
import {createCardMemFs} from '../../../adapter/unpack.mjs';
import {StudioBridgeError, type PackManifest} from '../../../studio-ui/src/bridge/types';
import {loadProgramAssets, type ProgramAssetsBundle} from './programAssets';
import {collectThemesFromFilesMap} from './themes';

const PLAN_FIELDS = ['开场白', '开场命令', '可选在场', '必需角色组', '玩家'];

export interface EsbuildWasmInitConfig {
  wasmURL?: string | URL;
  wasmModule?: WebAssembly.Module;
  worker?: boolean;
}

let customInitConfig: EsbuildWasmInitConfig | null = null;
let initPromise: Promise<void> | null = null;

/**
 * 配置 esbuild-wasm 初始化参数（浏览器默认加载本地 ./esbuild.wasm；Node 单元测试可传入预编译 wasmModule + worker:false）。
 */
export function configureEsbuildWasm(config: EsbuildWasmInitConfig): void {
  customInitConfig = config;
}

async function ensureEsbuildInitialized(): Promise<void> {
  if (!initPromise) {
    if (typeof (globalThis as {self?: unknown}).self === 'undefined') {
      (globalThis as {self?: unknown}).self = globalThis;
    }
    const config: EsbuildWasmInitConfig = customInitConfig ?? {
      wasmURL: './esbuild.wasm',
      worker: typeof Worker !== 'undefined',
    };
    initPromise = esbuild.initialize(config).catch((err: unknown) => {
      initPromise = null;
      throw err;
    });
  }
  await initPromise;
}

function packFail(message: string, code = 'pack.failed'): never {
  throw new StudioBridgeError(message, 400, code);
}

function nonEmptyText(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    packFail(`卡面字段“${label}”须为非空文本`);
  }
  return value;
}

function textList(value: unknown, label: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some(item => typeof item !== 'string' || !item.trim())) {
    packFail(`卡面字段“${label}”须为无空项的文本列表`);
  }
  if (new Set(value).size !== value.length) {
    packFail(`卡面字段“${label}”不得重复`);
  }
  if (value.includes('玩家')) {
    packFail(`卡面字段“${label}”不能包含“玩家”`);
  }
  return [...value];
}

function commandList(value: unknown, label = '开场命令'): Array<Record<string, unknown>> {
  if (value === undefined) return [];
  if (
    !Array.isArray(value) ||
    value.some(command => !isMap(command) || Object.keys(command).length !== 1)
  ) {
    packFail(`${label}须为单键命令映射的列表`);
  }
  return value as Array<Record<string, unknown>>;
}

function overlap(left: string[], right: string[]): string | null {
  return left.find(id => right.includes(id)) ?? null;
}

function resolveVirtualModule(importer: string, specifier: string): string {
  const cleanImporter = importer.replace(/^[a-z-]+:/, '');
  const baseDir = posixPath.dirname(cleanImporter);
  const combined = baseDir === '.' ? specifier : `${baseDir}/${specifier}`;
  return posixPath.normalize(combined).replace(/^\.\//, '');
}

export function sanitizeCardFileName(name: string): string {
  const cleaned = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^[ .]+|[ .]+$/g, '');
  const reserved = /^(?:CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|(?:COM|LPT)[1-9¹²³]) *(?:\.|$)/i;
  // Allow for .json on filesystems with a 255-byte component limit.
  const encoder = new TextEncoder();
  let safe = '';
  let bytes = 0;
  for (const char of cleaned) {
    bytes += encoder.encode(char).byteLength;
    if (bytes > 250) break;
    safe += char;
  }
  safe = safe.replace(/[ .]+$/, '');
  return safe && !reserved.test(safe) ? safe : 'worldbook-card';
}

export interface WasmPackInput {
  filesMap: ReadonlyMap<string, string>;
  authorAuxMap?: ReadonlyMap<string, string>;
  compatible?: string[];
  coverPngBytes?: Uint8Array;
  assets?: ProgramAssetsBundle;
}

export interface WasmPackOutput {
  cardJsonText: string;
  defaultFileName: string;
  pngBytes?: Uint8Array;
  manifest: PackManifest;
  scriptChars: number;
  worldbookFiles: number;
  programFiles: number;
}

const PNG_MAGIC = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function assertValidPngBytes(bytes: Uint8Array): void {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < PNG_MAGIC.length) {
    packFail('封面图片不是合法 PNG 文件（缺少 PNG 魔数）', 'pack.invalid_cover');
  }
  for (let i = 0; i < PNG_MAGIC.length; i += 1) {
    if (bytes[i] !== PNG_MAGIC[i]) {
      packFail('封面图片不是合法 PNG 文件（文件头不是 PNG 魔数）', 'pack.invalid_cover');
    }
  }
}

/**
 * 纯内存零 Node 执行角色卡完整校验与打包，返回可直接原子落盘的 SillyTavern chara_card_v2 JSON 字符串与清单。
 */
export async function packWorkspaceWithWasm(input: WasmPackInput): Promise<WasmPackOutput> {
  const {filesMap} = input;

  // 1. 校验历史兼容程序指纹列表
  const compatible: string[] = [];
  if (input.compatible !== undefined) {
    if (!Array.isArray(input.compatible)) {
      packFail('compatible 须为 64 位十六进制指纹数组', 'pack.invalid_compatible');
    }
    for (const item of input.compatible) {
      if (typeof item !== 'string' || !/^[0-9a-f]{64}$/.test(item.trim())) {
        packFail(`兼容程序指纹须为 64 位小写十六进制：${String(item)}`, 'pack.invalid_compatible');
      }
      const clean = item.trim();
      if (!compatible.includes(clean)) compatible.push(clean);
    }
  }

  // 1.5 若提供封面 PNG，先校验 PNG 魔数避免白跑打包
  if (input.coverPngBytes !== undefined) {
    assertValidPngBytes(input.coverPngBytes);
  }

  // 2. 校验 卡面.yaml
  const faceRaw = filesMap.get('卡面.yaml');
  if (typeof faceRaw !== 'string') {
    packFail('项目根目录缺少 卡面.yaml，无法打包角色卡', 'pack.missing_face');
  }
  let face: unknown;
  try {
    face = parseYaml(faceRaw);
  } catch (error) {
    packFail(`解析 卡面.yaml 失败：${error instanceof Error ? error.message : String(error)}`);
  }
  if (!isMap(face)) packFail('卡面须为 YAML 映射');

  const required = ['卡ID', '卡版本', '名称', '描述', '开场白'];
  const optional = ['开局', '开场命令', '可选在场', '必需角色组', '按方案'];
  for (const key of required) nonEmptyText(face[key], key);
  for (const key of Object.keys(face)) {
    if (!required.includes(key) && !optional.includes(key)) {
      packFail(`卡面含未授权字段：${key}`);
    }
  }
  if (face.开场白.includes('<命令>') || face.开场白.includes('</命令>')) {
    packFail('开场白不得包含 <命令> 块');
  }
  if (!isMap(face.开局)) {
    packFail('当前正常可玩的卡面须提供默认开局映射');
  }

  const topCommands = commandList(face.开场命令);
  const topOptionalPresent = textList(face.可选在场, '可选在场');
  const topRequiredGroups = textList(face.必需角色组, '必需角色组');
  const topConflict = overlap(topOptionalPresent, topRequiredGroups);
  if (topConflict) {
    packFail(`角色组不能同时出现在“可选在场”与“必需角色组”：${topConflict}`);
  }

  const planSpecs = face.按方案 ?? null;
  if (planSpecs !== null && !isMap(planSpecs)) {
    packFail('卡面字段“按方案”须为映射');
  }
  for (const [id, entry] of Object.entries(planSpecs ?? {})) {
    if (!isMap(entry)) packFail(`按方案“${id}”须为映射`);
    for (const key of Object.keys(entry)) {
      if (!PLAN_FIELDS.includes(key)) packFail(`按方案“${id}”含未授权字段：${key}`);
    }
    if (Object.hasOwn(entry, '开场白')) {
      nonEmptyText(entry.开场白, `按方案.${id}.开场白`);
      if (entry.开场白.includes('<命令>') || entry.开场白.includes('</命令>')) {
        packFail(`按方案“${id}”的开场白不得包含 <命令> 块`);
      }
    }
    if (Object.hasOwn(entry, '玩家') && !isMap(entry.玩家)) {
      packFail(`卡面字段“按方案.${id}.玩家”须为映射`);
    }
    commandList(entry.开场命令, `按方案“${id}”开场命令`);
    const optionalPresent = textList(entry.可选在场, `按方案.${id}.可选在场`);
    const requiredGroups = textList(entry.必需角色组, `按方案.${id}.必需角色组`);
    const conflict = overlap(optionalPresent, requiredGroups);
    if (conflict) {
      packFail(`方案“${id}”的角色组不能同时出现在“可选在场”与“必需角色组”：${conflict}`);
    }
  }

  // 3. 收集世界书清单（严格对齐 adapter/manifest.mjs collectWorldbook，仅含 世界书/** 与可选 yggdrasill.yaml）
  const worldbook: Array<{路径: string; 长度: number; SHA256: string; text: string}> = [];
  const memFiles: Record<string, string> = {};
  for (const [relPath, text] of filesMap.entries()) {
    if (relPath.startsWith('作者资料/') || relPath.includes('/作者资料/')) {
      continue;
    }
    if (relPath.startsWith('世界书/') || relPath === 'yggdrasill.yaml') {
      const vPath = virtualPath(relPath);
      const bytes = Buffer.from(text, 'utf8');
      worldbook.push({
        路径: vPath,
        长度: bytes.byteLength,
        SHA256: sha256(bytes),
        text,
      });
      memFiles[vPath] = text;
    }
  }
  worldbook.sort((a, b) => codepointCompare(a.路径, b.路径));
  if (worldbook.length === 0) {
    packFail('世界书目录为空，无法打包角色卡');
  }
  for (let i = 1; i < worldbook.length; i += 1) {
    if (worldbook[i - 1].路径 === worldbook[i].路径) {
      packFail(`规范化路径重复：${worldbook[i].路径}`);
    }
  }

  for (const [relPath, text] of input.authorAuxMap ?? []) {
    if (isAuthorAuxPath(relPath)) memFiles[`${RUNTIME_ROOT}/${relPath}`] = text;
  }
  const mem = createCardMemFs(memFiles);
  const worldbookRoot = `${RUNTIME_ROOT}/世界书`;

  // 4. checkWorldbook（有错即阻断）
  const check = await checkWorldbook(worldbookRoot, {
    sampling: true,
    fs: mem.fs,
    path: mem.path,
  });
  if (check.errors.length > 0) {
    const detail = check.errors
      .slice(0, 8)
      .map(item => `${item.规则} ${item.文件}：${item.说明}`)
      .join('\n');
    packFail(`世界书检查存在 ${check.errors.length} 处错误：\n${detail}`);
  }

  // 5. 加载构建期采集的 40 个程序文件与预打包 yaml，计算与 CLI 100% 等价的 manifest
  const assets = input.assets ?? (await loadProgramAssets());
  const program = assets.program;
  const manifest = createManifest({
    cardId: face.卡ID,
    cardVersion: face.卡版本,
    programVersion: assets.programVersion,
    worldbook,
    program,
    compatible,
  }) as PackManifest;

  const files = Object.fromEntries(worldbook.map(item => [item.路径, item.text]));
  const templates = Object.fromEntries(
    PROGRAM_TEMPLATES.map(name => {
      const item = program.find(entry => entry.路径 === `templates/${name}.txt`);
      if (!item) packFail(`程序依赖缺少模板：templates/${name}.txt`);
      return [name, item.text];
    }),
  );

  // 脚本与正则的稳定 UUIDv4 形态 ID（与 adapter/pack.mjs 逐字等价）
  const idOf = (salt: string): string => {
    const hex = createHash('sha256').update(`${face.卡ID}/${salt}`).digest('hex');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  };
  const permissionIds = {脚本ID: idOf('script'), 正则ID: idOf('regex')};

  // 6. 编译世界书，校验角色组与按方案，干跑全部开局方案
  const compiled = await compileWorldbook(worldbookRoot, {fs: mem.fs, path: mem.path});
  const protocol = createProtocol({catalog: compiled.catalog, decl: compiled.decl});
  const catalog = compiled.catalog;

  const groupIds = new Set<string>(catalog.groups.map((g: {id: string}) => g.id));
  const planIds = new Set<string>(catalog.openingPlans.map((p: {id: string}) => p.id));
  const checkGroups = (ids: string[], label: string) => {
    for (const id of ids) {
      if (!groupIds.has(id)) packFail(`卡面字段“${label}”含未定义角色组：${id}`);
    }
  };
  checkGroups(topOptionalPresent, '可选在场');
  checkGroups(topRequiredGroups, '必需角色组');

  const planOpenings: Record<
    string,
    {
      开场白: string;
      开场命令: Array<Record<string, unknown>>;
      可选在场: string[];
      必需角色组: string[];
      玩家?: Record<string, unknown>;
    }
  > = Object.create(null);

  for (const [id, rawEntry] of Object.entries(planSpecs ?? {})) {
    if (!planIds.has(id)) packFail(`开局方案不存在：${id}`);
    const entry = rawEntry as Record<string, any>;
    const resolved = {
      开场白: Object.hasOwn(entry, '开场白') ? String(entry.开场白) : String(face.开场白),
      开场命令: Object.hasOwn(entry, '开场命令') ? [...entry.开场命令] : [...topCommands],
      可选在场: Object.hasOwn(entry, '可选在场') ? [...entry.可选在场] : [...topOptionalPresent],
      必需角色组: Object.hasOwn(entry, '必需角色组')
        ? [...entry.必需角色组]
        : [...topRequiredGroups],
      ...(Object.hasOwn(entry, '玩家') ? {玩家: structuredClone(entry.玩家)} : {}),
    };
    checkGroups(resolved.可选在场, `按方案.${id}.可选在场`);
    checkGroups(resolved.必需角色组, `按方案.${id}.必需角色组`);
    const conflict = overlap(resolved.可选在场, resolved.必需角色组);
    if (conflict) {
      packFail(`方案“${id}”的角色组不能同时出现在“可选在场”与“必需角色组”：${conflict}`);
    }
    planOpenings[id] = resolved;
  }

  // 7. 校验 外观/ 主题（不污染世界书哈希）
  const themeCollection = collectThemesFromFilesMap(filesMap);
  if (!themeCollection.ok) {
    packFail(themeCollection.errors.join('\n'));
  }
  const themes = themeCollection.themes.map(t => ({
    id: t.id,
    name: t.name,
    description: t.description,
    ...(t.default ? {default: true} : {}),
    base: t.base,
    tokens: t.tokens,
    layout: t.layout,
    css: t.css,
  }));

  const bundle = {
    root: `${RUNTIME_ROOT}/世界书`,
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

  // 开局方案干跑
  const dryRun = (
    prefix: string,
    config: Record<string, unknown>,
    commands: Array<Record<string, unknown>>,
    optionalPresent: string[],
  ) => {
    let state: any;
    try {
      state = seal(protocol, config);
    } catch (error: any) {
      packFail(
        `${prefix}封卷失败：${[error?.code, error?.message].filter(Boolean).join(' ')}`.trim(),
      );
    }
    const enabledGroups = Object.fromEntries(
      Object.entries(state.开局?.角色组 ?? {}).map(([id, run]: [string, any]) => [
        id,
        run?.启用 === true,
      ]),
    );
    const opening = applyCommands(
      protocol,
      state,
      adaptOpeningCommands(commands, state.开局?.玩家, {enabledGroups, optionalPresent}),
    );
    if (opening.失败.length > 0) {
      const details = opening.失败
        .map((item: any) => `${prefix}开场命令 ${item.序号} ${item.命令}：${item.错误码} ${item.说明}`)
        .join('\n');
      packFail(`${prefix}开场命令执行存在 ${opening.失败.length} 处失败：\n${details}`);
    }
  };

  dryRun('', face.开局, topCommands, topOptionalPresent);
  const planConfig = (
    plan: {id: string; 内容?: Record<string, unknown>},
    entry?: {玩家?: Record<string, unknown>},
  ) => {
    const config: Record<string, unknown> = {...face.开局};
    const source = isMap(plan.内容) ? plan.内容 : {};
    for (const key of ['世界线', '开局时间', '角色组', '玩家', '历史选择']) {
      if (Object.hasOwn(source, key)) config[key] = source[key];
    }
    if (isMap(entry?.玩家)) config.玩家 = entry.玩家;
    config.方案 = plan.id;
    return config;
  };
  for (const plan of catalog.openingPlans) {
    const entry = planOpenings[plan.id];
    if (!entry) continue;
    dryRun(`方案“${plan.id}”`, planConfig(plan, entry), entry.开场命令, entry.可选在场);
  }

  const alternateGreetings: string[] = [];
  for (const plan of catalog.openingPlans) {
    const entry = planOpenings[plan.id];
    if (entry && entry.开场白 !== face.开场白 && !alternateGreetings.includes(entry.开场白)) {
      alternateGreetings.push(entry.开场白);
    }
  }

  // 8. 通过 esbuild-wasm 虚拟 FS 插件离线打包运行时脚本
  await ensureEsbuildInitialized();

  const programMap = new Map(program.map(item => [item.路径, item.text]));
  const bundleJson = `${JSON.stringify(bundle, null, 2)}\n`;

  const virtualFsPlugin: esbuild.Plugin = {
    name: 'ygg-virtual-fs',
    setup(build) {
      build.onResolve({filter: /^adapter\/runtime\.mjs$/}, () => ({
        path: 'adapter/runtime.mjs',
        namespace: 'ygg-src',
      }));
      build.onResolve({filter: /^yaml$/}, () => ({
        path: 'yaml',
        namespace: 'ygg-yaml',
      }));
      build.onResolve({filter: /^node:url$/}, () => ({
        path: 'adapter/node-url-shim.mjs',
        namespace: 'ygg-src',
      }));
      build.onResolve({filter: /^\./}, args => {
        const resolved = resolveVirtualModule(args.importer, args.path);
        if (resolved === 'adapter/bundle.generated.json') {
          return {path: resolved, namespace: 'ygg-bundle'};
        }
        if (programMap.has(resolved)) {
          return {path: resolved, namespace: 'ygg-src'};
        }
        return {
          errors: [{text: `虚拟打包器未在程序清单中找到模块：${resolved}（来自 ${args.importer}）`}],
        };
      });

      build.onLoad({filter: /.*/, namespace: 'ygg-yaml'}, () => ({
        contents: assets.yamlBundle,
        loader: 'js',
      }));
      build.onLoad({filter: /.*/, namespace: 'ygg-bundle'}, () => ({
        contents: bundleJson,
        loader: 'json',
      }));
      build.onLoad({filter: /.*/, namespace: 'ygg-src'}, args => {
        const source = programMap.get(args.path);
        if (typeof source !== 'string') {
          return {errors: [{text: `程序清单缺少源码：${args.path}`}]};
        }
        return {contents: source, loader: 'js'};
      });
    },
  };

  let buildResult: esbuild.BuildResult;
  try {
    buildResult = await esbuild.build({
      entryPoints: ['adapter/runtime.mjs'],
      bundle: true,
      format: 'esm',
      platform: 'browser',
      charset: 'utf8',
      legalComments: 'none',
      metafile: true,
      write: false,
      plugins: [virtualFsPlugin],
    });
  } catch (error) {
    packFail(
      `内置 esbuild-wasm 打包失败：${error instanceof Error ? error.message : String(error)}`,
    );
  }

  // 核对 metafile 覆盖程序清单（40 文件 = 36 JS/MJS 模块 + adapter/node-url-shim.mjs + 3 份模板）
  const collectedModules = program
    .map(item => item.路径)
    .filter(p => /\.(?:mjs|js)$/.test(p) && p !== 'adapter/node-url-shim.mjs')
    .sort(codepointCompare);
  const metaInputs = Object.keys(buildResult.metafile?.inputs ?? {});
  const bundledModules = metaInputs
    .filter(k => k.startsWith('ygg-src:'))
    .map(k => k.slice('ygg-src:'.length))
    .filter(p => p !== 'adapter/node-url-shim.mjs')
    .sort(codepointCompare);

  const extra = collectedModules.filter(item => !bundledModules.includes(item));
  const missing = bundledModules.filter(item => !collectedModules.includes(item));
  if (extra.length > 0 || missing.length > 0) {
    packFail(
      '构建失败：esbuild-wasm 实际打包的本地模块与程序清单不一致' +
        (extra.length ? `；清单多出未打包文件：${extra.join('、')}` : '') +
        (missing.length ? `；清单漏掉实际打包文件：${missing.join('、')}` : ''),
      '清单.程序覆盖',
    );
  }

  const rawScript = buildResult.outputFiles?.[0]?.text;
  if (!rawScript) {
    packFail('内置 esbuild-wasm 未输出运行时脚本');
  }
  const script = rawScript.replace(/<\/script/gi, '<\\/script');

  // 9. 组装 SillyTavern chara_card_v2 JSON
  const scriptEntry = {
    type: 'script',
    enabled: true,
    name: '世界树',
    id: permissionIds.脚本ID,
    content: script,
    info: '世界树酒馆适配：每轮路由注入上下文；每次回复后另调一次模型记账（可在“记账设置”中改用别的模型或关闭）。',
    button: {
      enabled: true,
      buttons: ['开局', '本局', '重新记账', '设置', '本轮上下文'].map(name => ({
        name,
        visible: true,
      })),
    },
    data: {},
    export_with: {data: true, button: true},
  };
  const hideCommands = {
    id: permissionIds.正则ID,
    scriptName: '世界树：隐藏命令',
    findRegex: '/<命令>[\\s\\S]*?<\\/命令>/g',
    replaceString: '',
    trimStrings: [],
    placement: [2],
    disabled: false,
    markdownOnly: true,
    promptOnly: false,
    runOnEdit: true,
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
  };
  const data = {
    name: face.名称,
    description: face.描述,
    personality: '',
    scenario: '',
    first_mes: face.开场白,
    mes_example: '',
    creator_notes:
      '世界树角色卡。需要酒馆助手并允许本卡脚本；关闭记账时还需允许并启用本卡局部正则。',
    system_prompt: '',
    post_history_instructions: '',
    alternate_greetings: alternateGreetings,
    tags: ['世界树'],
    creator: '',
    character_version: face.卡版本,
    extensions: {
      talkativeness: '0.5',
      fav: false,
      world: '',
      depth_prompt: {prompt: '', depth: 4, role: 'system'},
      regex_scripts: [hideCommands],
      tavern_helper: {scripts: [scriptEntry], variables: {}},
    },
  };
  const card = {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    name: data.name,
    description: data.description,
    personality: data.personality,
    scenario: data.scenario,
    first_mes: data.first_mes,
    mes_example: data.mes_example,
    data,
  };
  const cardJsonText = `${JSON.stringify(card, null, 2)}\n`;

  // 10. 落盘前自检（与 adapter/pack.mjs 100% 同口径）
  const written = JSON.parse(cardJsonText);
  const embeddedScript = written.data?.extensions?.tavern_helper?.scripts?.find(
    (item: any) => item.id === permissionIds.脚本ID,
  );
  const embedded = embeddedScript?.content;
  if (!embedded) packFail('构建失败：卡内缺少世界树脚本');
  if (embeddedScript.enabled !== true) packFail('构建失败：卡内世界树脚本未启用');
  if (
    written.data.character_version !== face.卡版本 ||
    !embedded.includes(manifest.世界书哈希) ||
    !embedded.includes(manifest.程序指纹) ||
    !embedded.includes(face.卡ID)
  ) {
    packFail('构建失败：卡内脚本、卡版本、卡ID与构建清单不一致');
  }
  if (compatible.some(fp => !embedded.includes(fp))) {
    packFail('构建失败：卡内脚本缺少兼容程序指纹');
  }
  const embeddedRegex = written.data?.extensions?.regex_scripts?.find(
    (item: any) => item.id === permissionIds.正则ID,
  );
  if (!embeddedRegex) packFail('构建失败：卡内缺少世界树局部正则');
  if (
    embeddedRegex.disabled === true ||
    !Array.isArray(embeddedRegex.placement) ||
    !embeddedRegex.placement.includes(2) ||
    embeddedRegex.findRegex !== hideCommands.findRegex
  ) {
    packFail('构建失败：卡内局部正则的 ID、启用状态或 placement 与构建清单不一致');
  }
  if (
    cardJsonText.includes('/作者资料/') ||
    Object.keys(files).some(file => file.startsWith('/项目/作者资料/'))
  ) {
    packFail('构建失败：作者资料进入正式卡');
  }

  const safeBaseName = sanitizeCardFileName(face.名称);
  let pngBytes: Uint8Array | undefined;
  if (input.coverPngBytes !== undefined) {
    try {
      pngBytes = embedCardInPng(input.coverPngBytes, written);
    } catch (error) {
      packFail(
        `封面 PNG 封装失败：${error instanceof Error ? error.message : String(error)}`,
        'pack.invalid_cover',
      );
    }
  }

  return {
    cardJsonText,
    defaultFileName: pngBytes ? `${safeBaseName}.png` : `${safeBaseName}.json`,
    ...(pngBytes ? {pngBytes} : {}),
    manifest,
    scriptChars: script.length,
    worldbookFiles: worldbook.length,
    programFiles: program.length,
  };
}
