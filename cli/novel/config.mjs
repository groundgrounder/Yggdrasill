import {
  findNormPreset,
  normalizeStyleBindingValue,
  normalizeTextNormsValue,
  resolveNovelNorms,
  scanNormsPool,
} from '../../core/norms.mjs';
import {isMap} from '../../core/utils.mjs';
import {parseYaml, stringifyYaml} from '../../core/yaml.mjs';
import {
  assertSafeSegment,
  json,
  loadNovelTree,
  lstatOrNull,
  readNormsFiles,
  writeAtomicTextFile,
} from './fs.mjs';

export async function runNovelConfigAction({projectDir, flags, stdout, fs, path}) {
  const {novelDir, tree} = await loadNovelTree(fs, path, projectDir);
  const normsLoaded = await readNormsFiles(fs, path, projectDir);
  const normsPool = scanNormsPool(normsLoaded.files);

  if (flags['clear-style'] && Object.hasOwn(flags, 'style')) {
    throw new Error('--clear-style 不能与 --style 同时使用');
  }

  let branchId = null;
  let targetFile = path.join(novelDir, '书目.yaml');
  let currentMeta = isMap(tree.book) ? {...tree.book} : {};
  let scope = 'book';

  if (flags.branch) {
    branchId = assertSafeSegment(flags.branch, '支线 ID');
    const branchDir = path.join(novelDir, '番外', branchId);
    const branchStat = await lstatOrNull(fs, branchDir);
    if (!branchStat || !branchStat.isDirectory() || branchStat.isSymbolicLink()) {
      throw new Error(`找不到番外支线目录：${branchDir}`);
    }
    targetFile = path.join(branchDir, '支线.yaml');
    scope = 'branch';
    const metaStat = await lstatOrNull(fs, targetFile);
    if (metaStat) {
      if (metaStat.isSymbolicLink() || !metaStat.isFile()) {
        throw new Error(`支线.yaml 须为普通文件：${targetFile}`);
      }
      const parsed = parseYaml(await fs.readFile(targetFile, 'utf8'));
      if (parsed !== null && parsed !== undefined) {
        if (!isMap(parsed)) throw new Error(`支线.yaml 根节点须为 YAML 映射：${targetFile}`);
        currentMeta = {...parsed};
      } else {
        currentMeta = {};
      }
    } else {
      currentMeta = {};
    }
  } else {
    const bookStat = await lstatOrNull(fs, targetFile);
    if (!bookStat) {
      throw new Error(`找不到书目.yaml：${targetFile}（可先运行 ygg novel init 初始化）`);
    }
    if (bookStat.isSymbolicLink() || !bookStat.isFile()) {
      throw new Error(`书目.yaml 须为普通文件：${targetFile}`);
    }
  }

  const hasWrite = Object.hasOwn(flags, 'text-norms')
    || Object.hasOwn(flags, 'style-preset')
    || Object.hasOwn(flags, 'style')
    || Boolean(flags['clear-style']);

  if (hasWrite) {
    if (Object.hasOwn(flags, 'text-norms')) {
      const normalized = normalizeTextNormsValue(flags['text-norms'], {allowFollow: true});
      if (normalized !== '跟随作品默认' && normalized !== '关闭' && normalized !== '内置默认'
        && !findNormPreset(normsPool, '文本规范', normalized)) {
        throw new Error(`找不到文本规范预设：${normalized}`);
      }
      currentMeta.文本规范 = normalized;
    }
    if (Object.hasOwn(flags, 'style-preset')) {
      const normalized = normalizeStyleBindingValue(flags['style-preset'], {allowFollow: true});
      if (normalized !== '跟随作品默认' && normalized !== '不限定'
        && !findNormPreset(normsPool, '文风', normalized)) {
        throw new Error(`找不到文风预设：${normalized}`);
      }
      currentMeta.文风预设 = normalized;
    }
    if (flags['clear-style']) {
      delete currentMeta.默认文风;
    } else if (Object.hasOwn(flags, 'style')) {
      const trimmed = flags.style.trim();
      if (trimmed) currentMeta.默认文风 = trimmed;
      else delete currentMeta.默认文风;
    }
    await writeAtomicTextFile(fs, path, targetFile, stringifyYaml(currentMeta, {lineWidth: 0}));
  }

  const nextTree = branchId
    ? {
        ...tree,
        branches: tree.branches.some(item => item.id === branchId)
          ? tree.branches.map(item => (item.id === branchId ? {...item, meta: currentMeta} : item))
          : [...tree.branches, {id: branchId, meta: currentMeta, chapters: []}],
      }
    : {...tree, book: currentMeta};

  const resolved = resolveNovelNorms(nextTree, branchId, normsPool);
  const config = {
    文本规范: currentMeta.文本规范 ?? '跟随作品默认',
    文风预设: currentMeta.文风预设 ?? '跟随作品默认',
    默认文风: currentMeta.默认文风 ?? '',
  };
  const payload = {
    ok: true,
    updated: hasWrite,
    scope,
    branchId,
    targetFile,
    config,
    projectConfig: normsPool.config,
    resolved,
  };
  if (flags.json) {
    stdout.write(json(payload));
  } else {
    const scopeLabel = branchId ? `支线「${branchId}」` : '全书';
    const textLabel = resolved.textNorms.enabled ? `${resolved.textNorms.active}（${resolved.textNorms.origin}）` : '关闭';
    const styleLabel = resolved.style.enabled ? `${resolved.style.active}（${resolved.style.origin}）` : '不限定';
    stdout.write(
      `${hasWrite ? '已更新' : '当前'}${scopeLabel}创作规范配置：`
      + `文本规范=${config.文本规范}（生效：${textLabel}），`
      + `文风预设=${config.文风预设}（生效：${styleLabel}）`
      + `${config.默认文风 ? `，补充文风=${config.默认文风}` : ''}\n`,
    );
  }
  return 0;
}
