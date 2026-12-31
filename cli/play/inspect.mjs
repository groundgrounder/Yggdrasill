import {tmpdir} from 'node:os';
import {createMemFs, memPath} from '../../adapter/memfs.mjs';
import {unpackCards} from '../../adapter/st-unpack.mjs';
import {buildFaceYaml, inspectCard, UnpackError} from '../../adapter/unpack.mjs';
import {compileWorldbook} from '../../core/catalog.mjs';
import {normalizeCard} from '../../core/schema-i18n.mjs';
import {parseYaml} from '../../core/yaml.mjs';
import {resolveProjectSlotPath} from '../paths.mjs';
import {assertSeparate} from './storage.mjs';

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

async function summarizeYggdrasillFiles({memFiles, face, wbVirtualRoot = '/项目/世界书'}) {
  const memFs = createMemFs(memFiles);
  const compiled = await compileWorldbook(wbVirtualRoot, {fs: memFs, path: memPath});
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

export async function inspectSource(rawSource, flags, io, store) {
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
    const wbSlot = await resolveProjectSlotPath(source, 'worldbook', {fs, path});
    const baseName = path.basename(source);
    const direct = !wbSlot.exists;
    const project = direct && (baseName === '世界书' || baseName === 'worldbook') ? path.dirname(source) : source;
    const worldbookDir = direct ? source : wbSlot.fullPath;
    const wbDirName = path.basename(worldbookDir) === 'worldbook' ? 'worldbook' : '世界书';
    try {
      const files = await store.readProject(project, worldbookDir);
      const memFiles = Object.fromEntries(
        Object.entries(files)
          .filter(([key]) => key.startsWith(`${wbDirName}/`) || key === 'yggdrasill.yaml')
          .map(([key, text]) => [`/项目/${key}`, text]),
      );
      if (!Object.keys(memFiles).some(key => key.startsWith(`/项目/${wbDirName}/`))) {
        return {code: 2, body: fail(`目录不是有效的世界树项目或世界书目录：${source}`)};
      }
      const cardSlot = await resolveProjectSlotPath(project, 'card.yaml', {fs, path});
      const rawFace = cardSlot.found && Object.hasOwn(files, cardSlot.found) ? parseYaml(files[cardSlot.found]) : null;
      if (rawFace !== null && (typeof rawFace !== 'object' || Array.isArray(rawFace))) {
        return {code: 2, body: fail(`${cardSlot.found} 须为 YAML 映射`)};
      }
      const face = rawFace ? normalizeCard(rawFace, cardSlot.found).value : null;
      const summary = await summarizeYggdrasillFiles({memFiles, face, wbVirtualRoot: `/项目/${wbDirName}`});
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
    const rawFace = parseYaml(buildFaceYaml(inspected.card, inspected.bundle));
    const face = rawFace ? normalizeCard(rawFace, inspected.bundle.root.endsWith('/worldbook') ? 'card.yaml' : '卡面.yaml').value : null;
    const summary = await summarizeYggdrasillFiles({memFiles: inspected.bundle.files, face, wbVirtualRoot: inspected.bundle.root});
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

  const inputs = [source, ...(lorebook ? [lorebook] : [])];
  if (outDir) {
    if (outDir === path.parse(outDir).root) return {code: 2, body: fail('输出目录不能是文件系统根目录')};
    const outStat = await store.stat(outDir);
    if (outStat?.isSymbolicLink()) return {code: 2, body: fail(`拒绝写入符号链接输出目录：${outDir}`)};
    try {
      await assertSeparate(source, outDir, io);
      if (lorebook) await assertSeparate(lorebook, outDir, io);
      const manifest = await unpackCards(inputs, outDir, {force: Boolean(flags.force), fs, path});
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
          hint: '已完整拆包至输出目录；可按需读取 card-core.md、greetings.md 与 lorebook/ 提炼 spec.json 后执行 ygg play sandbox-init 开启动态扩写沙盒；如需完整多期事件树重构，请使用 ygg-migrate。',
        },
      };
    } catch (error) {
      return {code: 2, body: fail(error.message)};
    }
  }

  const tempOut = await fs.mkdtemp(path.join(tmpdir(), 'ygg-play-inspect-'));
  try {
    const manifest = await unpackCards(inputs, tempOut, {force: true, fs, path});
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
      ? '内容已按安全上限截断，可传 --out <目录> 完整拆包落盘后按需读取；可依据拆包结果提炼 spec.json 后执行 ygg play sandbox-init 开启动态扩写沙盒；如需完整多期事件树重构，请使用 ygg-migrate。'
      : '可依据上述字段提炼 spec.json 后执行 ygg play sandbox-init 开启动态扩写沙盒；如需完整多期事件树重构，请使用 ygg-migrate。';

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
