import {parseYaml} from './yaml.mjs';
import {readDeclarations, validateDeclarations} from './declarations.mjs';
import {
  BUILTIN_LIBRARY_EN_TO_ZH, normalizeBasicInfo, normalizeChain, normalizeDeclaration,
  normalizeEntry, normalizeEvent, normalizeGroup, normalizeOpeningOptions, normalizeOpeningPlan,
  normalizePersona, normalizePosition, normalizeSourceRecord, normalizeWorldbookPath,
  normalizeWorldline,
} from './schema-i18n.mjs';
import {DECLARATION_FILES, TEXT_CONTAINERS} from './contract.mjs';
import {has, isMap, list, issue} from './utils.mjs';

function historicalKind(parts) {
  if (parts.length === 1 && parts[0] === '历史') return '历史';
  if (parts[0] === '历史') return '历史';
  return null;
}

function mergeLocale(current, next) {
  if (!next || next === 'unknown') return current;
  if (!current || current === 'unknown') return next;
  return current === next ? current : 'mixed';
}

// 平台无关的三步加载入口：调用方注入 fs/path，浏览器与内存文件系统可直接复用。
export async function compileWorldbook(root, {fs, path} = {}) {
  if (!fs || !path) throw new Error('compileWorldbook 需要注入 {fs, path}');
  const {raw, issues: readIssues} = await readDeclarations(root, {fs, path});
  const compiled = validateDeclarations(raw);
  const {catalog, issues: loadIssues} = await loadWorldbook(root, {fs, path, decl: compiled.decl});
  return {raw, compiled, decl: compiled.decl, catalog, readIssues, loadIssues,
    issues: [...readIssues, ...compiled.issues, ...loadIssues]};
}

export async function loadWorldbook(root, {fs, path, decl}) {
  const catalog = {
    entries: {}, descriptions: [], groups: [], texts: [], events: [], chains: [], worldlines: [],
    openingOptions: null, openingPlans: [], sources: null, eventIds: [], files: [], directories: [],
    diskPathMap: {}, schemaLocale: decl?.schemaLocale ?? 'unknown',
  };
  const issues = [];
  const libraries = decl?.libraries ?? {};
  const libraryDiskToInternal = Object.create(null);
  for (const [en, zh] of Object.entries(BUILTIN_LIBRARY_EN_TO_ZH)) libraryDiskToInternal[en] = zh;
  if (isMap(decl?.libraryDiskNames)) {
    for (const [internal, disk] of Object.entries(decl.libraryDiskNames)) {
      libraryDiskToInternal[disk] = internal;
    }
  }
  const seenInternalDirs = new Map();
  const seenInternalFiles = new Map();
  for (const name of Object.keys(libraries)) Object.defineProperty(catalog.entries, name, {value: [], enumerable: true});
  function classify(parts, stem, diskTop) {
    const top = parts[0];
    if (historicalKind(parts)) return '历史';
    if (top === '设定' && parts.length === 2 && DECLARATION_FILES.includes(stem)) return '设定';
    if (top === '角色' && parts.length === 3 && stem === '角色组') return '角色组文件';
    if (top === '角色' && parts.length === 3 && stem === '基本信息') return '档案文件';
    if (top === '角色' && parts.length === 5 && parts[2] === '档案' && ['基本信息', '角色印象'].includes(stem)) return '档案文件';
    if (TEXT_CONTAINERS.includes(top)) return '文本容器文件';
    if (has(libraries, top) && parts.length >= 2) {
      const directory = parts.length === 2 ? top : parts.at(-2);
      if ((libraries[top]?.分法 === '按种类' && (stem === directory || (parts.length === 2 && stem === diskTop)))
        || (parts.length === 2 && (stem === top || stem === diskTop))) return '条目库说明';
      return '条目库实例';
    }
    return '未知';
  }
  function normalizeRecordContent(kind, internalParts, diskTop, diskFile, parsed) {
    const empty = {value: parsed, locale: 'unknown', issues: []};
    if (parsed === null || parsed === undefined) return empty;
    if (kind === '设定') return normalizeDeclaration(internalParts[1].slice(0, -5), parsed, diskFile);
    if (kind === '角色组文件') return normalizeGroup(parsed, diskFile);
    if (kind === '档案文件') {
      const stem = internalParts.at(-1).slice(0, -4);
      return stem === '基本信息' ? normalizeBasicInfo(parsed, diskFile) : normalizePersona(parsed, diskFile);
    }
    if (kind === '历史') {
      if (internalParts.length === 2 && internalParts[1] === '开局选项.yaml') return normalizeOpeningOptions(parsed, diskFile);
      if (internalParts.length === 3 && internalParts[1] === '事件串') return normalizeChain(parsed, diskFile);
      if (internalParts.length === 3 && internalParts[1] === '世界线') return normalizeWorldline(parsed, diskFile);
      if (internalParts.length === 3 && internalParts[1] === '开局方案') return normalizeOpeningPlan(parsed, diskFile);
      if (internalParts.length === 4 && internalParts[1] === '事件' && internalParts[3] === '事件.txt') return normalizeEvent(parsed, diskFile);
      if (internalParts.length === 5 && internalParts[1] === '事件' && internalParts[3] === '角色') return normalizePosition(parsed, diskFile);
      return empty;
    }
    if (kind === '条目库实例') return normalizeEntry(parsed, internalParts[0], diskTop, diskFile);
    if (kind === '条目库说明' && internalParts[0] === '地点') return normalizeEntry(parsed, '地点', diskTop, diskFile);
    return empty;
  }
  async function walk(parts) {
    const relative = parts.join('/');
    let children;
    try { children = await fs.readdir(path.join(root, ...parts), {withFileTypes: true}); }
    catch { issues.push(issue('目录.读取失败', '错误', relative || '.', '无法读取目录')); return; }
    children.sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0);
    for (const child of children) {
      if (child.name.startsWith('.')) continue;
      const next = [...parts, child.name], diskFile = next.join('/');
      const {internalPath, locale: pathLocale} = normalizeWorldbookPath(diskFile, libraryDiskToInternal);
      const internalParts = internalPath.split('/');
      if (child.isDirectory()) {
        if (seenInternalDirs.has(internalPath) && seenInternalDirs.get(internalPath) !== diskFile) {
          issues.push(issue('目录.双语冲突', '错误', diskFile,
            `同一目录槽位同时存在 ${seenInternalDirs.get(internalPath)} 与 ${diskFile}`));
          continue;
        }
        seenInternalDirs.set(internalPath, diskFile);
        Object.defineProperty(catalog.diskPathMap, internalPath, {value: diskFile, enumerable: true, writable: true, configurable: true});
        catalog.schemaLocale = mergeLocale(catalog.schemaLocale, pathLocale);
        catalog.directories.push(internalPath);
        await walk(next);
        continue;
      }
      if (!child.isFile()) { issues.push(issue('目录.读取失败', '错误', diskFile, '不读取符号链接或特殊文件')); continue; }
      if (seenInternalFiles.has(internalPath) && seenInternalFiles.get(internalPath) !== diskFile) {
        issues.push(issue('目录.双语冲突', '错误', diskFile,
          `同一文件槽位同时存在 ${seenInternalFiles.get(internalPath)} 与 ${diskFile}`));
        continue;
      }
      seenInternalFiles.set(internalPath, diskFile);
      Object.defineProperty(catalog.diskPathMap, internalPath, {value: diskFile, enumerable: true, writable: true, configurable: true});
      catalog.schemaLocale = mergeLocale(catalog.schemaLocale, pathLocale);
      const extension = path.extname(internalParts.at(-1));
      const stem = internalParts.at(-1).slice(0, internalParts.at(-1).length - extension.length);
      const kind = classify(internalParts, stem, next[0]);
      const record = {
        文件: internalPath, 磁盘文件: diskFile, schemaLocale: pathLocale,
        种类: kind, 扩展名: extension, 原文: null, 内容: null,
      };
      if (['.txt', '.yaml'].includes(extension)) {
        try { record.原文 = await fs.readFile(path.join(root, ...next), 'utf8'); }
        catch { issues.push(issue('目录.读取失败', '错误', diskFile, '无法读取文件')); }
        if (record.原文 !== null) {
          try {
            const parsed = parseYaml(record.原文);
            const norm = normalizeRecordContent(kind, internalParts, next[0], diskFile, parsed);
            record.内容 = norm.value;
            record.schemaLocale = mergeLocale(record.schemaLocale, norm.locale);
            catalog.schemaLocale = mergeLocale(catalog.schemaLocale, norm.locale);
            if (norm.issues.length) issues.push(...norm.issues);
          } catch { issues.push(issue('目录.YAML错误', '错误', diskFile, 'YAML 解析失败或含重复键、循环别名')); }
        }
      }
      catalog.files.push(record);
      if (kind === '条目库说明') catalog.descriptions.push(record);
      if (kind === '文本容器文件') catalog.texts.push(record);
      if (kind === '条目库实例') {
        const internalLib = internalParts[0];
        const hierarchy = internalParts.slice(1, -1);
        const parent = libraries[internalLib]?.分法 === '按上下级'
          ? (stem === hierarchy.at(-1) ? hierarchy.at(-2) : hierarchy.at(-1)) ?? null : null;
        catalog.entries[internalLib].push({
          id: stem, 文件: internalPath, 磁盘文件: diskFile, 层级目录: hierarchy, 上级: parent,
          内容: record.内容, 原文: record.原文,
          同名说明: libraries[internalLib]?.分法 === '按上下级' && stem === hierarchy.at(-1),
        });
      }
    }
  }
  await walk([]);

  catalog.eventIds = catalog.directories.filter(directory => {
    const parts = directory.split('/');
    return parts.length === 3 && parts[0] === '历史' && parts[1] === '事件';
  }).map(directory => directory.split('/').at(-1));
  catalog.events = catalog.eventIds.map(id => {
    const directory = `历史/事件/${id}`;
    const eventRecord = catalog.files.find(record => record.文件 === `${directory}/事件.txt`);
    const positions = catalog.files.filter(record => record.文件.startsWith(`${directory}/角色/`)
      && record.文件.split('/').length === 5 && record.扩展名 === '.txt')
      .map(record => ({角色组ID: record.文件.split('/').at(-1).slice(0, -4), 文件: record.文件, 内容: record.内容, 原文: record.原文}));
    return {id, 目录: directory, 文件: eventRecord?.文件 ?? `${directory}/事件.txt`, 内容: eventRecord?.内容 ?? null,
      原文: eventRecord?.原文 ?? null, 角色位置: positions};
  });
  catalog.chains = catalog.files.filter(record => /^历史\/事件串\/[^/]+\.yaml$/u.test(record.文件))
    .map(record => ({id: record.文件.split('/').at(-1).slice(0, -5), 文件: record.文件, 内容: record.内容}));
  catalog.worldlines = catalog.files.filter(record => /^历史\/世界线\/[^/]+\.yaml$/u.test(record.文件))
    .map(record => ({id: record.文件.split('/').at(-1).slice(0, -5), 文件: record.文件, 内容: record.内容}));
  const optionRecord = catalog.files.find(record => record.文件 === '历史/开局选项.yaml');
  if (optionRecord) catalog.openingOptions = {文件: optionRecord.文件, 内容: optionRecord.内容};
  catalog.openingPlans = catalog.files.filter(record => /^历史\/开局方案\/[^/]+\.yaml$/u.test(record.文件))
    .map(record => ({id: record.文件.split('/').at(-1).slice(0, -5), 文件: record.文件, 内容: record.内容}));

  for (const directory of catalog.directories.filter(value => value.startsWith('角色/') && value.split('/').length === 2)) {
    const id = directory.split('/')[1], file = `${directory}/角色组.yaml`;
    const record = catalog.files.find(value => value.文件 === file);
    const groupBasic = catalog.files.find(value => value.文件 === `${directory}/基本信息.txt`);
    const content = record?.内容;
    const versions = isMap(content) && has(content, '版本')
      ? list(content.版本).map(version => version?.版本ID).filter(value => typeof value === 'string') : [id];
    const profiles = catalog.directories.filter(value => value.startsWith(`${directory}/档案/`) && value.split('/').length === 4).map(folder => {
      const basic = catalog.files.find(value => value.文件 === `${folder}/基本信息.txt`);
      const impression = catalog.files.find(value => value.文件 === `${folder}/角色印象.txt`);
      return {id: folder.split('/').at(-1), 目录: folder, 基本信息: basic?.内容 ?? null, 角色印象: impression?.内容 ?? null,
        原文: {基本信息: basic?.原文 ?? null, 角色印象: impression?.原文 ?? null}};
    });
    catalog.groups.push({id, 文件: file, 内容: content ?? null,
      基本信息: groupBasic?.内容 ?? null, 基本信息原文: groupBasic?.原文 ?? null, 基本信息文件: groupBasic ? groupBasic.文件 : null,
      版本清单: versions, 档案: profiles});
  }

  catalog.sources = await loadSources(root, {fs, path}, issues, catalog.diskPathMap);
  return {catalog, issues};
}

async function loadSources(root, {fs, path}, issues, diskPathMap) {
  const projectRoot = path.dirname(root);
  const enDir = path.join(projectRoot, 'author', 'sources');
  const zhDir = path.join(projectRoot, '作者资料', '出处');
  const readDir = async dir => {
    try { return {found: true, entries: await fs.readdir(dir, {withFileTypes: true}), error: null}; }
    catch (error) {
      if (error?.code === 'ENOENT') return {found: false, entries: null, error: null};
      return {found: true, entries: null, error};
    }
  };
  const enRes = await readDir(enDir);
  const zhRes = await readDir(zhDir);
  if (enRes.found && zhRes.found) {
    issues.push(issue('目录.双语冲突', '错误', 'author/sources', '同一项目下同时存在 author/sources/ 与 作者资料/出处/'));
    return {目录: '作者资料/出处', 记录: []};
  }
  const chosen = enRes.found ? {dir: enDir, label: 'author/sources', res: enRes}
    : zhRes.found ? {dir: zhDir, label: '作者资料/出处', res: zhRes}
    : null;
  if (!chosen) return null;
  Object.defineProperty(diskPathMap, '作者资料/出处', {value: chosen.label, enumerable: true, writable: true, configurable: true});
  if (chosen.res.error) {
    issues.push(issue('目录.读取失败', '错误', chosen.label, '无法读取目录'));
    return {目录: '作者资料/出处', 记录: []};
  }
  const records = [];
  const children = chosen.res.entries;
  children.sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0);
  for (const child of children) {
    if (child.name.startsWith('.') || !child.isFile() || path.extname(child.name) !== '.yaml') continue;
    const diskFile = `${chosen.label}/${child.name}`;
    const internalFile = `作者资料/出处/${child.name}`;
    Object.defineProperty(diskPathMap, internalFile, {value: diskFile, enumerable: true, writable: true, configurable: true});
    let content = null;
    try { content = parseYaml(await fs.readFile(path.join(chosen.dir, child.name), 'utf8')); }
    catch { issues.push(issue('目录.YAML错误', '错误', diskFile, 'YAML 解析失败或含重复键、循环别名')); }
    const pushOne = (item, seq) => {
      const norm = normalizeSourceRecord(item, diskFile);
      if (norm.issues.length) issues.push(...norm.issues);
      records.push({文件: internalFile, 磁盘文件: diskFile, 序号: seq, 内容: norm.value});
    };
    if (Array.isArray(content)) content.forEach((item, index) => pushOne(item, index + 1));
    else pushOne(content, 1);
  }
  return {目录: '作者资料/出处', 记录: records};
}
