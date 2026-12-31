// 章末同步世界书、从章节开始扮演与扮演转章改编内核。
import {checkWorldbookCore} from '../checker/core.mjs';
import {createCalendar} from './calendar.mjs';
import {changedFields, changeRoleReferences, checkChange} from './changes.mjs';
import {
  CONFIRMATION_POLICIES,
  DEBUT_PREFIX,
  EVENT_BRANCH_FIELDS,
  EVENT_FIELDS,
  FORBIDDEN_TERMS,
  WRITING_TERMS,
} from './contract.mjs';
import {isRoleAlive} from './protocol/history.mjs';
import {resolveDomain} from './fields.mjs';
import {detectKind, formatAsYaml} from './format-text.mjs';
import {isValidId} from './ids.mjs';
import {
  clean,
  expansionWriter,
  extractLivingCapabilities,
  phrase,
  sentence,
} from './play/living.mjs';
import {
  compilePlayFiles,
  differences,
  ensureClone,
  jsonClone,
  mountFiles,
  pick,
  worldbookRootOf,
} from './play/helpers.mjs';
import {BUILTIN_LIBRARY_ZH_TO_EN} from './schema-i18n.mjs';
import {writableFields} from './text.mjs';
import {has, isMap, isText, list} from './utils.mjs';
import {resolveNovelNorms, scanNormsPool} from './norms.mjs';
import {compileNovelWorldbook, extractChapterAnchor, resolveChapterSnapshot, stripNovelFromWorldFiles} from './novel-engine.mjs';
import {
  findNovelChapter,
  normalizeNovelPath,
  normalizeStringList,
  parseNovelMarkdown,
  stringifyNovelMarkdown,
  stripAuthorComments,
} from './novel-format.mjs';

const SYNC_TOP_KEYS = new Set(['newRoles', 'newEntries', 'dynamicEvents', 'confirmEvents']);

function parseJsonOrObject(input) {
  if (isMap(input)) return jsonClone(input);
  if (typeof input !== 'string') throw new Error('同步提案须为对象或 JSON 字符串');
  const raw = input.replace(/<think>[\s\S]*?<\/think>/giu, '').trim()
    .replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/iu, '$1');
  // 完整的 JSON 数组或标量属于无效输入，不能把其内部对象当成提案。
  let decoded;
  try { decoded = JSON.parse(raw); } catch {}
  if (decoded !== undefined) {
    if (isMap(decoded)) return decoded;
    throw new Error('同步提案须为 JSON 对象');
  }
  let depth = 0, start = 0, quoted = false, escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') quoted = false;
    } else if (ch === '"' && depth > 0) {
      quoted = true;
    } else if (ch === '{') {
      if (depth++ === 0) start = i;
    } else if (ch === '}' && depth > 0 && --depth === 0) {
      try { return JSON.parse(raw.slice(start, i + 1)); } catch {}
    }
  }
  throw new Error('同步提案须为完整的 JSON 对象');
}

const SYNC_ROLE_FIELDS = [
  'id', '显示名', '别名', '性别', '出生年', '种族', '出身', '体型或外貌', '体貌特征', '穿着习惯',
  '初始所在', '核心身份', '行为准则', '价值优先', '自称与称呼', '通用反应', '表现禁区',
];

function entryFieldSchema(field, decl) {
  const values = resolveDomain(field?.取值, decl);
  const base = values.length ? {type: 'string', enum: [...values]} : {type: 'string'};
  if (field?.子字段) {
    return {
      type: 'object',
      properties: Object.fromEntries(Object.entries(field.子字段).map(([k, v]) => [k, entryFieldSchema(v, decl)])),
      required: Object.keys(field.子字段).filter(k => field.子字段[k]?.必填),
      additionalProperties: false,
    };
  }
  if (field?.映射) {
    return {type: 'object', additionalProperties: entryFieldSchema(field.映射.值, decl)};
  }
  if (field?.形态 === '情境列表') {
    return {type: 'array', items: {type: 'object', minProperties: 1, maxProperties: 1, additionalProperties: {type: 'string'}}};
  }
  return field?.列表 || field?.形态?.endsWith('列表') ? {type: 'array', items: base} : base;
}

export async function buildNovelSyncPrompt(worldFiles, chapterDoc, options = {}) {
  const compiled = await compileNovelWorldbook(worldFiles);
  const {catalog, decl, calendar} = compiled;
  const parsed = typeof chapterDoc === 'string'
    ? {...parseNovelMarkdown(chapterDoc), path: options.chapterPath ?? '', title: ''}
    : {
        frontmatter: chapterDoc?.effectiveFrontmatter ?? chapterDoc?.frontmatter ?? {},
        body: chapterDoc?.body ?? '',
        path: chapterDoc?.path ?? options.chapterPath ?? '',
        title: chapterDoc?.title ?? '',
      };

  const caps = extractLivingCapabilities(decl);
  const libraryNames = Object.keys(decl.libraries ?? {});
  const knownIds = {
    roles: (catalog.groups ?? []).map(g => g.id),
    events: (catalog.events ?? []).map(ev => ev.id),
    libraries: Object.fromEntries(libraryNames.map(name => [name, (catalog.entries?.[name] ?? []).map(e => e.id)])),
  };

  const libraryRules = libraryNames.map(name => {
    const lib = decl.libraries[name];
    const fields = lib?.字段 ?? {};
    const typeValues = resolveDomain(fields.类型?.取值, decl);
    const reqFields = [...new Set([...list(lib.分级), ...Object.keys(fields).filter(k => fields[k]?.必填)])];
    const extra = [
      typeValues.length ? `类型取值：${typeValues.join('、')}` : '',
      reqFields.length ? `必填字段：${reqFields.join('、')}` : '',
      lib.分法 === '按种类' ? `按种类分级：${list(lib.分级).join('/')}` : '按上下级存放，可用 上级 指定父条目 ID',
      lib.上级类型 ? `上级类型约束：${JSON.stringify(lib.上级类型)}` : '',
    ].filter(Boolean);
    return `- ${name}：${extra.join('；')}`;
  });

  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['newRoles', 'newEntries', 'dynamicEvents', 'confirmEvents'],
    properties: {
      newRoles: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id'],
          properties: {
            id: {type: 'string'},
            显示名: {type: 'string'},
            别名: {type: 'array', items: {type: 'string'}},
            性别: {type: 'string'},
            出生年: {type: 'string'},
            种族: {type: 'string'},
            出身: {type: 'string'},
            体型或外貌: {type: 'string'},
            体貌特征: {type: 'array', items: {type: 'string'}},
            穿着习惯: {type: 'array', items: {type: 'string'}},
            初始所在: {type: 'string'},
            核心身份: {type: 'array', items: {type: 'string'}},
            行为准则: {type: 'array', items: {type: 'string'}},
            价值优先: {type: 'array', items: {type: 'string'}},
            自称与称呼: {type: 'string'},
            通用反应: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['情境', '表现'],
                properties: {情境: {type: 'string'}, 表现: {type: 'string'}},
              },
            },
            表现禁区: {type: 'array', items: {type: 'string'}},
          },
        },
      },
      newEntries: {
        type: 'array',
        items: {
          type: 'object',
          required: ['库名', 'id'],
          properties: {
            库名: {type: 'string', ...(libraryNames.length ? {enum: libraryNames} : {})},
            id: {type: 'string'},
            名称: {type: 'string'},
            上级: {type: 'string'},
            唯一: {type: 'boolean'},
            字段: {type: 'object'},
          },
          additionalProperties: true,
        },
      },
      dynamicEvents: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', '事件概要'],
          properties: {
            id: {type: 'string'},
            事件标题: {type: 'string'},
            事件概要: {type: 'string'},
            主类型: {type: 'string', ...(list(decl.classification?.主类型).length ? {enum: list(decl.classification?.主类型)} : {})},
            标签: {type: 'array', items: {type: 'string', ...(list(decl.classification?.标签).length ? {enum: list(decl.classification?.标签)} : {})}},
            事件结果: {type: 'array', items: {type: 'string', ...(decl.classification?.事件结果 ? {enum: Object.keys(decl.classification.事件结果)} : {})}},
            影响范围: {type: 'string'},
            触发时间: {
              type: 'object',
              additionalProperties: false,
              required: ['最早', '最晚'],
              properties: {最早: {type: 'string'}, 最晚: {type: 'string'}},
            },
            地点: {type: 'array', items: {type: 'string'}},
            核心参与者: {type: 'array', items: {type: 'string'}},
            公开信息: {type: 'array', items: {type: 'string'}},
            隐秘信息: {type: 'array', items: {type: 'string'}},
            变化: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['路径', '操作'],
                properties: {
                  路径: {type: 'string'},
                  操作: {type: 'string', enum: ['设定', '提升', '增加', '减少', '新增', '移除']},
                  值: {},
                },
              },
            },
          },
        },
      },
      confirmEvents: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['事件ID', '分支ID'],
          properties: {
            事件ID: {type: 'string'},
            分支ID: {type: 'string'},
            实际时间: {type: 'string'},
            实际参与者: {type: 'array', items: {type: 'string'}},
            备注: {type: 'string'},
          },
        },
      },
    },
  };

  const libraryFieldSchemas = Object.fromEntries(
    libraryNames.map(name => [
      name,
      Object.fromEntries(Object.entries(decl.libraries[name]?.字段 ?? {}).map(([k, v]) => [k, entryFieldSchema(v, decl)])),
    ]),
  );

  const fm = parsed.frontmatter ?? {};
  const body = stripAuthorComments(parsed.body);
  const chapterText = [parsed.title, fm.标题, fm.时间, fm.地点, fm.视角, ...normalizeStringList(fm.出场), fm.梗概, body]
    .filter(isText).join('\n');
  const matchesChapter = id => isText(id) && chapterText.includes(id);
  const idLists = [['角色', knownIds.roles], ...Object.entries(knownIds.libraries), ['事件', knownIds.events]];
  const matchedLines = idLists.map(([name, ids]) => `- ${name}：${ids.filter(matchesChapter).join('、') || '无'}`);
  const otherLines = idLists.map(([name, ids]) => {
    const limit = ['角色', '地点'].includes(name) ? 120 : 40;
    return `- ${name}（共 ${ids.length} 个）：${ids.filter(id => !matchesChapter(id)).slice(0, limit).join('、') || '无'}`;
  });
  const time = calendar?.time(fm.时间);
  const candidates = catalog.events.filter(event => {
    const content = event.内容 ?? {};
    const start = calendar?.time(content.触发时间?.最早);
    const end = calendar?.time(content.触发时间?.最晚);
    return matchesChapter(event.id) || matchesChapter(content.事件标题)
      || normalizeStringList(content.核心参与者).some(matchesChapter)
      || normalizeStringList(content.地点).some(matchesChapter)
      || (time && start && end && time[0] < end[1] && time[1] > start[0]);
  }).map(event => `- ${event.id}：${list(event.内容?.分支).map(branch => branch.分支ID).join('、')}`);

  const system = [
    '你是 Yggdrasill 小说章节设定同步提取助手（隔离子代理模式）。',
    '请从本章已确立的正文事实中，提炼需要沉淀回写世界书的 4 类增量提案：newRoles（新登场且有持续价值的具名角色）、newEntries（新地点/势力/装备/技能/自定义库条目）、dynamicEvents（本章确立的新事件与状态变化）、confirmEvents（本章已确认发生的预设事件及分支）。',
    '若某类无新增，输出空数组 []；严禁重复登记世界书中已存在的角色/条目/事件 ID。',
    '',
    '【第四层写作红线与声明值域】',
    `- 严禁在世界书文本中出现系统/元数据禁词：${FORBIDDEN_TERMS.slice(0, 14).join('、')}等。`,
    `- 严禁使用空泛套话：${WRITING_TERMS.join('、')}。`,
    '- 全部描述采用客观、克制、世界内部视角的短语或陈述句，严禁出现破折号连用（——）。',
    `- 合法纪年格式：${calendar?.pattern ?? '按世界书纪年'}`,
    `- 角色包/分类默认：${caps.rolePackage ?? '默认'} / ${caps.roleCategory ?? '默认'}`,
    `- 事件主类型：${list(decl.classification?.主类型).join('、') || '按声明'}；标签：${list(decl.classification?.标签).join('、') || '按声明'}；事件结果：${Object.keys(decl.classification?.事件结果 ?? {}).join('、') || '按声明'}`,
    '',
    '【已声明条目库与必填字段】',
    ...(libraryRules.length ? libraryRules : ['- （无条目库声明）']),
    '',
    '【本章命中的已有对象 ID】',
    '下列已存在 ID 严禁重复输出到 newRoles / newEntries / dynamicEvents。',
    ...matchedLines,
    '',
    '【其他已有对象 ID】',
    ...otherLines,
    '- newRoles[].id、newEntries[].id、dynamicEvents[].id 须为简短自然的中文词组。严禁使用「玩家」、斜杠、空段或英文拼音拼造。',
    '',
    '【动态事件 变化[].路径 允许写入字段】',
    writableFields(decl),
    '- 仅当正文发生确切对应上述已声明字段的状态、数值、装备或标记变化时才填写变化。普通剧情推进、口头约定或心理印象无对应字段时，变化必须输出空数组 []。严禁自行编造未声明字段路径，例如未声明关系时不得写角色.<ID>.关系.*。',
    '',
    '【本章候选预设事件与合法分支ID】',
    ...(candidates.length ? candidates : ['- 无']),
    ...(isText(options.hint) ? ['', `【补充提示】\n${options.hint.trim()}`] : []),
  ].join('\n');

  const user = [
    `章节路径：${parsed.path || '（未指定）'}`,
    `章节标题：${parsed.title || fm.标题 || '（未指定）'}`,
    `章节时间：${fm.时间 ?? '（未指定）'}`,
    `章节地点：${fm.地点 ?? '（未指定）'}`,
    `出场角色：${normalizeStringList(fm.出场).join('、') || '（未指定）'}`,
    `视角角色：${fm.视角 ?? '（未指定）'}`,
    `章节梗概：${fm.梗概 ?? '（未指定）'}`,
    '',
    '【待提炼小说正文】',
    body || '（正文为空）',
  ].join('\n');

  return {
    ok: true,
    chapterPath: parsed.path,
    system,
    user,
    messages: [
      {role: 'system', content: system},
      {role: 'user', content: user},
    ],
    schema,
    libraryFieldSchemas,
    knownIds,
  };
}

function findForbiddenTerms(value, pathLabel = '') {
  const hits = [];
  if (typeof value === 'string') {
    for (const term of FORBIDDEN_TERMS) {
      if (value.includes(term)) hits.push(`${pathLabel} 含禁止系统词「${term}」`);
    }
    return hits;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => hits.push(...findForbiddenTerms(item, `${pathLabel}[${idx}]`)));
  } else if (isMap(value)) {
    for (const [k, v] of Object.entries(value)) {
      hits.push(...findForbiddenTerms(v, pathLabel ? `${pathLabel}.${k}` : k));
    }
  }
  return hits;
}

function keepSyncFields(item, keys, label, warnings) {
  const excess = Object.keys(item).filter(key => !keys.includes(key));
  if (excess.length) warnings.push(`${label}已忽略未声明字段：${excess.join('、')}`);
  return pick(item, keys);
}

function filterSyncReferences(value, accepts, label, warnings) {
  const valid = [];
  for (const id of normalizeStringList(value)) {
    if (accepts(id)) valid.push(id);
    else warnings.push(`${label}已忽略「${id}」`);
  }
  return valid;
}

function prepareEntries(items, decl, catalog, warnings, wbPrefix = '世界书') {
  const pathsByLibrary = new Map();
  const seenByLibrary = new Map();
  const diskPathOf = entry => {
    const map = catalog.diskPathMap;
    if (map instanceof Map && map.has(entry.文件)) return map.get(entry.文件);
    if (isMap(map) && has(map, entry.文件)) return map[entry.文件];
    return entry.磁盘文件 ?? entry.文件;
  };
  return {
    pathsByLibrary,
    pending: items.flatMap(item => {
      const libName = item?.库名 ?? item?.library;
      if (!has(decl.libraries, libName)) throw new Error(`未声明的条目库：${String(libName)}`);
      const id = item.id;
      if (!isValidId(id) || id.includes('\0')) throw new Error(`非法条目 ID：${JSON.stringify(id)}`);
      if (!pathsByLibrary.has(libName)) {
        const paths = new Map((catalog.entries[libName] ?? []).map(entry => [entry.id, `${wbPrefix}/${diskPathOf(entry)}`]));
        pathsByLibrary.set(libName, paths);
        seenByLibrary.set(libName, new Set(paths.keys()));
      }
      const seen = seenByLibrary.get(libName);
      if (seen.has(id)) {
        warnings.push(`已跳过已存在的${libName}「${id}」`);
        return [];
      }
      seen.add(id);
      const library = decl.libraries[libName];
      const fields = {...item, ...(isMap(item.字段) ? item.字段 : {})};
      const allowed = ['库名', 'library', 'id', '名称', '上级', '唯一', '字段', ...Object.keys(library.字段 ?? {})];
      const cleaned = keepSyncFields(fields, allowed, `${libName}「${id}」`, warnings);
      const parent = isText(cleaned.上级) ? cleaned.上级.trim() : '';
      const allowedParents = library.上级类型;
      const mayUseRoot = !isMap(allowedParents) || (has(allowedParents, cleaned.类型) && !list(allowedParents[cleaned.类型]).length);
      return [{libName, id, library, cleaned, parent, mayUseRoot}];
    }),
  };
}

function writeCustomLibraryEntry(files, decl, item, created, moved, paths, wbPrefix = '世界书') {
  const {libName, id, library, cleaned: rawFields, parent} = item;
  const declaredFieldNames = Object.keys(library.字段 ?? {});
  const fields = pick(rawFields, declaredFieldNames);
  const value = {
    [`${libName}ID`]: id,
    ...pick(rawFields, ['名称', ...(libName === '装备' ? ['唯一'] : [])]),
    ...fields,
  };

  const isEnWorldbook = wbPrefix === 'worldbook';
  const diskLibName = isEnWorldbook && has(BUILTIN_LIBRARY_ZH_TO_EN, libName)
    ? BUILTIN_LIBRARY_ZH_TO_EN[libName]
    : libName;
  let directory = `${wbPrefix}/${diskLibName}`;
  if (library.分法 === '按种类') {
    for (const level of list(library.分级)) {
      const levelVal = fields[level];
      const domain = resolveDomain(library.字段?.[level]?.取值, decl);
      if (!isText(levelVal) || (domain.length && !domain.includes(levelVal)) || /[\\/\0]/u.test(levelVal) || ['.', '..'].includes(levelVal)) {
        throw new Error(`${libName}「${id}」缺少合法分级字段「${level}」`);
      }
      directory = `${directory}/${levelVal}`;
    }
  } else if (parent) {
    if (!isValidId(parent)) throw new Error(`非法上级 ID：${parent}`);
    const from = paths.get(parent);
    if (!from) throw new Error(`${libName}「${id}」的上级不存在：${parent}`);
    directory = from.slice(0, from.lastIndexOf('/'));
    if (directory.split('/').at(-1) !== parent || directory === `${wbPrefix}/${diskLibName}`) {
      directory = `${directory}/${parent}`;
      const to = `${directory}/${parent}.txt`;
      if (has(files, to)) throw new Error(`上级条目目标路径已存在：${to}`);
      files[to] = files[from];
      delete files[from];
      if (created.delete(from)) created.add(to);
      else moved.push({from, to});
      paths.set(parent, to);
    }
  }

  if (id === libName || (library.分法 === '按种类' && id === directory.split('/').at(-1))) {
    throw new Error(`${libName} ID 与库说明或分类目录同名：${id}`);
  }
  const file = `${directory}/${id}.txt`;
  if (has(files, file)) throw new Error(`条目文件已存在：${file}`);
  const relKey = file.replace(/^(?:世界书|worldbook)\//u, '');
  files[file] = formatAsYaml(value, {kind: detectKind(relKey, decl.libraries), libraries: decl.libraries});
  created.add(file);
  paths.set(id, file);
  return {library: libName, id, file};
}

function cleanEventChanges(items, {decl, catalog}, label, warnings) {
  return list(items).flatMap(item => {
    if (!isMap(item) || !isText(item.路径) || !isText(item.操作)) {
      warnings.push(`${label}已忽略缺少有效路径或操作的变化`);
      return [];
    }
    const ch = pick(item, ['路径', '操作', '值']);
    if (ch.操作 === '移除' && (ch.值 == null || ch.值 === '')) delete ch.值;
    if (/^角色\.[^.]+\.装备\.[^.]+$/u.test(ch.路径) && ch.操作 !== '移除'
      && typeof ch.值 === 'string' && ch.值.includes('/')) {
      const split = ch.值.indexOf('/');
      ch.值 = {状态: ch.值.slice(0, split).trim(), 位置: ch.值.slice(split + 1).trim()};
    }
    const errors = checkChange(ch, {decl, catalog, preset: true}).filter(issue => issue.级别 === '错误');
    if (errors.length) {
      warnings.push(`${label}已忽略变化「${ch.路径}」：${errors.map(issue => issue.说明).join('；')}`);
      return [];
    }
    return [ch];
  });
}

function buildDynamicEventYaml(item, runtime, {calendar, knownRoles, knownLocations, fallbackTime}, warnings) {
  const {id} = item;
  const {decl} = runtime;
  const label = `动态事件「${id}」`;
  let earliest = isText(item.触发时间?.最早) ? item.触发时间.最早.trim() : '';
  let latest = isText(item.触发时间?.最晚) ? item.触发时间.最晚.trim() : '';
  const start = calendar ? calendar.time(earliest)?.[0] : earliest;
  const end = calendar ? calendar.time(latest)?.[0] : latest;
  if (!earliest || !latest || start == null || end == null || start > end) {
    if (!fallbackTime) throw new Error(`${label}的触发时间不合法：${JSON.stringify(item.触发时间 ?? null)}`);
    earliest = latest = fallbackTime;
    warnings.push(`${label}触发时间缺失或无效，已使用本章时间「${fallbackTime}」`);
  }

  const changes = cleanEventChanges(item.变化, runtime, label, warnings);
  const branches = list(item.分支).map(branch => {
    const cleaned = pick(branch, EVENT_BRANCH_FIELDS);
    if (has(cleaned, '变化')) cleaned.变化 = cleanEventChanges(cleaned.变化, runtime, label, warnings);
    return cleaned;
  });
  const eventChanges = branches.length ? branches.flatMap(branch => list(branch.变化)) : changes;
  const participants = filterSyncReferences(item.核心参与者, id => id !== '玩家' && knownRoles.has(id), `${label}核心参与者`, warnings);
  const referenced = eventChanges.flatMap(ch => changeRoleReferences(ch, decl))
    .filter(id => id !== '玩家' && knownRoles.has(id));
  const participantList = [...new Set([...participants, ...referenced])];
  const locations = filterSyncReferences(item.地点, id => knownLocations.has(id), `${label}地点`, warnings);

  const allowedMain = list(decl.classification?.主类型);
  const worldType = decl.classification?.世界事件;
  let mainType = item.主类型;
  if (!allowedMain.includes(mainType)) {
    if (has(item, '主类型')) warnings.push(`${label}已忽略未声明的主类型「${mainType}」`);
    mainType = participantList.length > 0
      ? (allowedMain.find(t => t !== worldType) ?? allowedMain[0])
      : (worldType ?? allowedMain[0]);
  }

  const allowedTags = list(decl.classification?.标签);
  const tags = filterSyncReferences(item.标签, tag => allowedTags.includes(tag), `${label}标签`, warnings);
  if (!tags.length && allowedTags.length) {
    tags.push(allowedTags.find(t => /其他|日常|旅行|品鉴|悬置/u.test(t)) ?? allowedTags[0]);
  }

  const resultDecl = decl.classification?.事件结果 ?? {};
  const allowedResults = Object.keys(resultDecl);
  let results = filterSyncReferences(item.事件结果, result => allowedResults.includes(result), `${label}事件结果`, warnings);
  if (!results.length) {
    const touched = new Set(changedFields(eventChanges));
    const matched = Object.entries(resultDecl)
      .filter(([, supports]) => list(supports).some(f => touched.has(f)))
      .map(([name]) => name);
    const zeroSupport = Object.entries(resultDecl).find(([, supports]) => !list(supports).length)?.[0];
    results = matched.length ? matched : [zeroSupport ?? allowedResults[0]].filter(Boolean);
  }

  const synopsis = sentence(item.事件概要);
  const rawBranches = branches.length
    ? branches
    : [{
        分支ID: '发生',
        分支条件: '依正文经过发生。',
        分支结果: synopsis,
        ...(changes.length ? {变化: changes} : {}),
      }];

  const content = {
    事件ID: id,
    ...(isText(item.事件标题) ? {事件标题: clean(item.事件标题)} : {}),
    事件概要: synopsis,
    主类型: mainType,
    标签: tags,
    事件结果: results,
    影响范围: isText(item.影响范围) ? sentence(item.影响范围) : '当事人的经历。',
    触发时间: {最早: earliest, 最晚: latest},
    ...(locations.length ? {地点: locations} : {}),
    确认策略: CONFIRMATION_POLICIES.includes(item.确认策略) ? item.确认策略 : '自动确认',
    核心参与者: participantList,
    公开信息: normalizeStringList(item.公开信息).length ? normalizeStringList(item.公开信息).map(sentence) : [synopsis],
    ...(normalizeStringList(item.隐秘信息).length ? {隐秘信息: normalizeStringList(item.隐秘信息).map(sentence)} : {}),
    默认分支: item.默认分支 ?? rawBranches[0].分支ID,
    分支: rawBranches,
  };
  for (const key of Object.keys(content)) {
    if (!EVENT_FIELDS.includes(key)) delete content[key];
  }
  return formatAsYaml(content, {kind: {种类: '事件'}, libraries: decl.libraries});
}

export async function applyNovelSyncProposal(worldFiles, proposalInput, options = {}) {
  ensureClone();
  const warnings = [];
  const reject = (stage, errors, details = {}) => ({
    ok: false, stage, errors, warnings, ...details,
    writtenFiles: {}, deletedFiles: [], movedFiles: [], updatedChapterMarkdown: null,
  });
  let proposal;
  try {
    proposal = parseJsonOrObject(proposalInput);
  } catch (err) {
    return reject('json', [err.message]);
  }

  for (const key of SYNC_TOP_KEYS) {
    if (!has(proposal, key)) proposal[key] = [];
    if (!Array.isArray(proposal[key])) return reject('schema', [`提案字段 ${key} 须为数组`]);
  }
  const forbiddenHits = findForbiddenTerms(proposal, 'proposal');
  if (forbiddenHits.length) return reject('redline', forbiddenHits);

  const unknownKeys = Object.keys(proposal).filter(k => !SYNC_TOP_KEYS.has(k));
  if (unknownKeys.length) warnings.push(`已忽略提案中的未知顶层键：${unknownKeys.join('、')}`);

  const before = stripNovelFromWorldFiles(worldFiles);
  const nextFiles = {...before};
  const wbRoot = worldbookRootOf(before);
  const beforeCheck = await checkWorldbookCore(wbRoot, {...mountFiles(before), sampling: false, checkBasemapFiles: false});
  const baseErrors = new Set(beforeCheck.errors.map(e => `${e.规则}|${e.文件}|${e.说明}`));

  let runtime;
  try {
    runtime = await compilePlayFiles(before);
  } catch (err) {
    return reject('worldbook', [err.message]);
  }

  const {catalog, decl} = runtime;
  const isEnWorldbook = wbRoot.endsWith('/worldbook');
  const wbPrefix = isEnWorldbook ? 'worldbook' : '世界书';
  const writeWbFile = rel => `${wbPrefix}/${rel}`;
  const calendar = decl.calendar ? createCalendar(decl.calendar) : null;
  const created = new Set();
  const moved = [];
  const applied = {newRoles: [], newEntries: [], dynamicEvents: [], confirmEvents: []};

  try {
    // 1. 写入新条目（支持声明的全部库：地点、势力、装备、技能、自定义库）
    const {pathsByLibrary, pending} = prepareEntries(proposal.newEntries, decl, catalog, warnings, wbPrefix);
    while (pending.length) {
      const ready = pending.findIndex(({libName, library, parent}) =>
        library.分法 === '按种类' || !parent || pathsByLibrary.get(libName).has(parent),
      );
      const missingParent = ready < 0 ? pending.findIndex(({libName, parent, mayUseRoot}) =>
        mayUseRoot && !pending.some(item => item.libName === libName && item.id === parent),
      ) : -1;
      const [item] = pending.splice(Math.max(0, ready, missingParent), 1);
      if (missingParent >= 0) {
        warnings.push(`${item.libName}「${item.id}」已忽略不存在的上级「${item.parent}」`);
        item.parent = '';
      }
      const written = writeCustomLibraryEntry(nextFiles, decl, item, created, moved, pathsByLibrary.get(item.libName), wbPrefix);
      applied.newEntries.push(written);
    }

    // 2. 写入新角色（复用 core/play/living.mjs 同源规则）
    if (proposal.newRoles.length) {
      const currentRuntime = await compilePlayFiles(nextFiles);
      const roles = new Set(currentRuntime.catalog.groups.map(group => group.id));
      const locations = new Set((currentRuntime.catalog.entries?.地点 ?? []).map(entry => entry.id));
      const newRoles = proposal.newRoles.flatMap(item => {
        const id = item?.id;
        if (id === '玩家' || roles.has(id)) {
          warnings.push(`已跳过已有或保留的角色「${id}」`);
          return [];
        }
        if (!isValidId(id) || id.includes('\0')) throw new Error(`非法角色 ID：${JSON.stringify(id)}`);
        roles.add(id);
        const label = `新角色「${id}」`;
        const role = keepSyncFields(item, SYNC_ROLE_FIELDS, label, warnings);
        if (has(role, '初始所在') && !locations.has(role.初始所在)) {
          warnings.push(`${label}已忽略未知的初始所在「${role.初始所在}」`);
          delete role.初始所在;
        }
        if (has(role, '出生年') && (!isText(role.出生年) || (calendar && !calendar.time(role.出生年.trim())))) {
          warnings.push(`${label}已忽略无效的出生年「${role.出生年}」`);
          delete role.出生年;
        }
        return [role];
      });
      const roleRes = expansionWriter(nextFiles, currentRuntime).apply({新增角色: newRoles});
      for (const file of roleRes.created) created.add(file);
      applied.newRoles.push(...(roleRes.expansions.新增角色 ?? []));
      for (const role of newRoles) {
        const basicPath = writeWbFile(isEnWorldbook ? `characters/${role.id}/basic-info.txt` : `角色/${role.id}/基本信息.txt`);
        if (role.出生年 && has(nextFiles, basicPath)) {
          const parsedBasic = parseNovelMarkdown(`---\n${nextFiles[basicPath]}\n---\n`).frontmatter;
          parsedBasic.出生年 = role.出生年.trim();
          nextFiles[basicPath] = formatAsYaml(parsedBasic, {kind: {种类: '基本信息'}, libraries: decl.libraries});
        }
      }
    }

    // 3. 写入动态事件（重新编译以便引用同轮新增角色/地点）
    const midRuntime = await compilePlayFiles(nextFiles);
    const knownRoles = new Set(midRuntime.catalog.groups.map(g => g.id));
    const knownLocations = new Set((midRuntime.catalog.entries?.地点 ?? []).map(e => e.id));
    const knownEvents = new Set(midRuntime.catalog.events.map(ev => ev.id));

    const chapterFrontmatter = typeof options.chapterText === 'string'
      ? parseNovelMarkdown(options.chapterText).frontmatter
      : options.chapterDoc?.effectiveFrontmatter ?? options.chapterDoc?.frontmatter;
    const fallbackTime = [options.anchorTime, chapterFrontmatter?.时间].filter(isText).map(time => time.trim())
      .find(time => !calendar || calendar.time(time));

    for (const evItem of proposal.dynamicEvents) {
      const id = evItem?.id;
      if (!isValidId(id) || id.includes('\0') || id.startsWith(DEBUT_PREFIX)) {
        throw new Error(`非法动态事件 ID：${JSON.stringify(id)}`);
      }
      if (!isText(evItem.事件概要)) throw new Error(`动态事件「${id}」缺少非空 事件概要`);
      if (knownEvents.has(id)) {
        warnings.push(`已跳过已存在的事件「${id}」`);
        continue;
      }
      const yamlText = buildDynamicEventYaml(evItem, midRuntime, {calendar, knownRoles, knownLocations, fallbackTime}, warnings);
      const file = writeWbFile(isEnWorldbook ? `history/events/${evItem.id}/event.txt` : `历史/事件/${evItem.id}/事件.txt`);
      if (has(nextFiles, file)) throw new Error(`事件文件已存在：${file}`);
      nextFiles[file] = yamlText;
      created.add(file);
      knownEvents.add(evItem.id);
      applied.dynamicEvents.push({id: evItem.id, file});
    }

    // 4. 校验 confirmEvents（预设事件确认）
    const eventById = new Map(midRuntime.catalog.events.map(ev => [ev.id, ev]));
    for (const conf of proposal.confirmEvents) {
      if (!isMap(conf) || !isText(conf.事件ID) || !isText(conf.分支ID)) {
        warnings.push('已跳过缺少有效事件或分支的预设事件确认');
        continue;
      }
      const ev = eventById.get(conf.事件ID.trim());
      if (!ev) {
        warnings.push(`已跳过不存在的预设事件「${conf.事件ID}」`);
        continue;
      }
      const branches = list(ev.内容?.分支).map(b => b?.分支ID);
      if (!branches.includes(conf.分支ID.trim())) {
        warnings.push(`已跳过预设事件「${ev.id}」不存在的分支「${conf.分支ID}」`);
        continue;
      }
      let actualTime = isText(conf.实际时间) ? conf.实际时间.trim() : '';
      if (has(conf, '实际时间') && (!actualTime || (calendar && !calendar.time(actualTime)))) {
        warnings.push(`预设事件「${ev.id}」已忽略无效的实际时间「${conf.实际时间}」`);
        actualTime = '';
      }
      applied.confirmEvents.push({
        事件ID: ev.id,
        分支ID: conf.分支ID.trim(),
        ...(actualTime ? {实际时间: actualTime} : {}),
        ...(Array.isArray(conf.实际参与者) ? {实际参与者: normalizeStringList(conf.实际参与者)} : {}),
      });
    }
  } catch (err) {
    return reject('proposal', [err.message]);
  }

  // 5. 在内存中复检，只有未引入错误的提案才返回文件差异。
  const afterCheck = await checkWorldbookCore(wbRoot, {...mountFiles(nextFiles), sampling: false, checkBasemapFiles: false});
  const newErrors = afterCheck.errors.filter(e => !baseErrors.has(`${e.规则}|${e.文件}|${e.说明}`));
  if (newErrors.length > 0) {
    return reject('worldbook-check', newErrors.map(e => `${e.规则} ${e.文件}：${e.说明}`), {checkErrors: newErrors});
  }

  const diff = differences(before, nextFiles, moved);
  let updatedChapterMarkdown = null;
  if (typeof options.chapterText === 'string') {
    const parsedCh = parseNovelMarkdown(options.chapterText);
    const nextFm = {...parsedCh.frontmatter, 已记账: true};
    const chLocale = options.locale ?? (parsedCh.schemaLocale === 'en' ? 'en' : 'zh');
    updatedChapterMarkdown = stringifyNovelMarkdown(nextFm, parsedCh.body, {locale: chLocale});
  } else if (options.chapterDoc) {
    const nextFm = {...(options.chapterDoc.frontmatter ?? {}), 已记账: true};
    const chLocale = options.locale ?? (options.chapterDoc.schemaLocale === 'en' ? 'en' : 'zh');
    updatedChapterMarkdown = stringifyNovelMarkdown(nextFm, options.chapterDoc.body ?? '', {locale: chLocale});
  }

  return {
    ok: true,
    dryRun: Boolean(options.dryRun),
    applied,
    writtenFiles: diff.written,
    deletedFiles: diff.deleted,
    movedFiles: diff.moved,
    checkSummary: afterCheck.summary,
    updatedChapterPath: options.chapterPath ?? null,
    updatedChapterMarkdown,
    warnings,
  };
}

export async function buildNovelPlaySeed(worldFiles, novelTree, chapterPath, options = {}) {
  const chapter = findNovelChapter(novelTree, chapterPath);
  if (!chapter) {
    return {ok: false, errors: [`找不到指定章节：${normalizeNovelPath(chapterPath) || String(chapterPath)}`]};
  }
  let compiled;
  try {
    compiled = await compileNovelWorldbook(worldFiles);
  } catch (err) {
    return {ok: false, errors: [`世界书编译失败：${err.message}`]};
  }

  const {calendar, eventMap, groupMap, locationMap, worldlineIds} = compiled;
  const anchor = extractChapterAnchor(novelTree, chapter, options);
  const errors = [];

  if (anchor.worldline && !worldlineIds.has(anchor.worldline)) {
    errors.push(`世界线「${anchor.worldline}」在世界书中不存在`);
  }
  if (anchor.time && calendar && !calendar.time(anchor.time)) {
    errors.push(`章节时间「${anchor.time}」不符合纪年声明（${calendar.pattern}）`);
  }
  if (anchor.location && !locationMap.has(anchor.location)) {
    errors.push(`章节地点「${anchor.location}」在世界书中不存在`);
  }
  if (anchor.pov && !groupMap.has(anchor.pov)) {
    errors.push(`视角角色「${anchor.pov}」在世界书中不存在`);
  }
  for (const roleId of anchor.present) {
    if (!groupMap.has(roleId)) errors.push(`出场角色「${roleId}」在世界书中不存在`);
  }
  for (const [evId, choice] of Object.entries(anchor.rawChoices ?? {})) {
    const ev = eventMap.get(evId);
    if (!ev) errors.push(`支线历史选择事件「${evId}」不存在`);
    else if (choice !== '未发生' && !list(ev.内容?.分支).some(b => b?.分支ID === choice)) {
      errors.push(`支线历史选择事件「${evId}」不存在分支「${choice}」`);
    }
  }
  if (errors.length) return {ok: false, errors};

  const snap = resolveChapterSnapshot(compiled, anchor);
  const {state, resolvedWorldline, resolvedTime, effectiveChoices, warnings} = snap;
  const roleplay = anchor.pov ?? null;
  const presentForScene = anchor.present.filter(id => id !== roleplay
    && state?.开局?.角色组?.[id]?.启用 !== false && isRoleAlive(state, id));

  const openingCommands = [];
  for (const id of presentForScene) {
    if (state?.角色?.[id]?.已初始化 !== true) {
      openingCommands.push({确认初始化: {角色组ID: id}});
    }
  }
  const sceneCmd = {};
  if (anchor.location) {
    sceneCmd.当前地点 = {地标: anchor.location, 场景: anchor.scene || anchor.location};
  }
  if (presentForScene.length > 0) {
    sceneCmd.在场 = Object.fromEntries(presentForScene.map(id => [id, true]));
  }
  if (Object.keys(sceneCmd).length > 0) {
    openingCommands.push({写场景: sceneCmd});
  }

  const cleanBody = stripAuthorComments(chapter.body);
  const openingSummary = [
    `来源章节：${chapter.title}（${chapter.path}）`,
    anchor.whatIfPremise ? `支线前提：${anchor.whatIfPremise}` : '',
    chapter.outline ? `章节梗概：${chapter.outline}` : '',
    cleanBody ? cleanBody.slice(0, 420) : '',
  ].filter(Boolean).join('\n\n') || `从章节《${chapter.title}》开始扮演。`;

  const sealOptions = {
    开局时间: resolvedTime,
    ...(resolvedWorldline ? {世界线: resolvedWorldline} : {}),
    ...(Object.keys(effectiveChoices).length > 0 ? {历史选择: effectiveChoices} : {}),
    ...(roleplay && state.开局.角色组[roleplay]?.启用 !== true ? {角色组: {[roleplay]: {启用: true}}} : {}),
    玩家: roleplay ? {模式: '扮演', 扮演角色组: roleplay} : {模式: '自建', 档案: {}},
  };

  return {
    ok: true,
    chapterPath: chapter.path,
    seed: {
      title: chapter.title,
      worldline: resolvedWorldline,
      time: resolvedTime,
      location: anchor.location,
      scene: anchor.scene || anchor.location || '',
      present: presentForScene,
      roleplay,
      historyChoices: effectiveChoices,
      openingSummary,
      sealOptions,
      openingCommands,
    },
    warnings,
  };
}

export function stripPlayMetaTags(text) {
  return String(text ?? '')
    .replace(/<命令>[\s\S]*?<\/命令>/giu, '')
    .replace(/<\/?命令>/giu, '')
    .replace(/<世界状态>[\s\S]*?<\/世界状态>/giu, '')
    .replace(/<think>[\s\S]*?<\/think>/giu, '')
    .replace(/<!--[\s\S]*?-->/gu, '')
    .trim();
}

export function optionalPlayFloor(value, fallback = null) {
  if (value == null || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function buildPlayToNovelDraft(playSession, chatEntries = [], options = {}) {
  const session = isMap(playSession?.session) ? playSession.session : (isMap(playSession) ? playSession : {});
  const saveId = String(options.saveId ?? playSession?.saveId ?? session.saveId ?? 'save').trim();
  const rawFloors = Array.isArray(playSession?.floors)
    ? playSession.floors
    : Array.isArray(playSession)
      ? playSession
      : [];

  let normalizedFloors = rawFloors
    .map((fl, idx) => {
      const floorNum = Number.isFinite(Number(fl?.floor)) ? Number(fl.floor) : idx;
      const input = stripPlayMetaTags(fl?.input ?? '');
      const narration = stripPlayMetaTags(fl?.narration ?? '');
      const st = fl?.state ?? null;
      const time = String(st?.世界?.当前时间 ?? fl?.time ?? '').trim();
      const worldline = String(st?.开局?.世界线 ?? '').trim();
      const landmark = String(st?.世界?.当前地点?.地标 ?? '').trim();
      const scene = String(st?.世界?.当前地点?.场景 ?? '').trim();
      const present = isMap(st?.角色)
        ? Object.entries(st.角色).filter(([, v]) => v?.在场 === true).map(([id]) => id)
        : [];
      const roleplay = st?.开局?.玩家?.模式 === '扮演' ? String(st.开局.玩家.扮演角色组 ?? '').trim() : '';
      return {floor: floorNum, input, narration, time, worldline, landmark, scene, present, roleplay};
    })
    .filter(fl => fl.input.length > 0 || fl.narration.length > 0)
    .sort((a, b) => a.floor - b.floor);

  if (normalizedFloors.length === 0 && Array.isArray(chatEntries) && chatEntries.length > 0) {
    const byFloor = new Map();
    for (let i = 0; i < chatEntries.length; i++) {
      const entry = chatEntries[i];
      const floorNum = Number.isFinite(Number(entry?.floor)) ? Number(entry.floor) : i;
      if (!byFloor.has(floorNum)) {
        byFloor.set(floorNum, {floor: floorNum, input: '', narration: '', time: '', worldline: '', landmark: '', scene: '', present: [], roleplay: ''});
      }
      const bucket = byFloor.get(floorNum);
      const cleaned = stripPlayMetaTags(entry?.mes ?? entry?.message ?? '');
      if (!cleaned) continue;
      if (entry?.is_user) bucket.input = [bucket.input, cleaned].filter(Boolean).join('\n');
      else bucket.narration = [bucket.narration, cleaned].filter(Boolean).join('\n\n');
    }
    normalizedFloors = [...byFloor.values()]
      .filter(fl => fl.input || fl.narration)
      .sort((a, b) => a.floor - b.floor);
  }

  if (normalizedFloors.length === 0) {
    throw new Error('所选扮演存档中没有可改编的剧情轮次');
  }

  const minFloor = normalizedFloors[0].floor;
  const maxFloor = normalizedFloors.at(-1).floor;
  const fromFloor = optionalPlayFloor(options.fromFloor, minFloor);
  const toFloor = optionalPlayFloor(options.toFloor, maxFloor);
  if (fromFloor > toFloor) throw new Error(`轮次范围不合法：${fromFloor} > ${toFloor}`);

  const selectedFloors = normalizedFloors.filter(fl => fl.floor >= fromFloor && fl.floor <= toFloor);
  if (selectedFloors.length === 0) {
    throw new Error(`轮次范围 ${fromFloor}–${toFloor} 内没有可用剧情记录`);
  }

  const maxPerChapter = Math.max(1, Math.min(12, Number(options.maxFloorsPerChapter ?? 4)));
  const plan = [];
  let bucket = [];
  const flush = () => {
    if (!bucket.length) return;
    const idx = plan.length + 1;
    const first = bucket[0];
    const last = bucket.at(-1);
    const title = first.landmark
      ? `第 ${idx} 章 · ${first.landmark}`
      : `第 ${idx} 章 · 游历纪事（第 ${first.floor}–${last.floor} 轮）`;
    plan.push({
      index: idx - 1,
      title,
      fromFloor: first.floor,
      toFloor: last.floor,
      floorCount: bucket.length,
      anchorTime: first.time,
      anchorLocation: first.landmark,
      summary: (first.narration || first.input).replace(/\s+/gu, ' ').slice(0, 72),
    });
    bucket = [];
  };
  for (const fl of selectedFloors) {
    if (bucket.length > 0) {
      const prev = bucket.at(-1);
      const locChanged = prev.landmark && fl.landmark && prev.landmark !== fl.landmark;
      if (bucket.length >= maxPerChapter || (locChanged && bucket.length >= 2)) flush();
    }
    bucket.push(fl);
  }
  flush();

  const firstFloor = selectedFloors[0];
  const lastFloor = selectedFloors.at(-1);
  const fallbackState = playSession?.state ?? null;
  const worldline = firstFloor.worldline || fallbackState?.开局?.世界线 || '';
  const time = firstFloor.time || fallbackState?.世界?.当前时间 || '';
  const location = firstFloor.landmark || fallbackState?.世界?.当前地点?.地标 || '';
  const scene = firstFloor.scene || fallbackState?.世界?.当前地点?.场景 || '';
  const pov = isText(options.pov)
    ? options.pov.trim()
    : (firstFloor.roleplay || (fallbackState?.开局?.玩家?.模式 === '扮演' ? fallbackState.开局.玩家.扮演角色组 : ''));
  const presentSet = new Set();
  for (const fl of selectedFloors) fl.present.forEach(id => presentSet.add(id));
  if (pov) presentSet.add(pov);
  const present = [...presentSet];

  const chapterTitle = isText(options.title) ? options.title.trim() : plan[0].title;
  const outline = phrase(plan[0].summary) || `改编自存档 ${saveId} 第 ${firstFloor.floor}–${lastFloor.floor} 轮`;
  const frontmatter = {
    标题: chapterTitle,
    状态: '草稿',
    梗概: outline,
    ...(time ? {时间: time} : {}),
    ...(worldline ? {世界线: worldline} : {}),
    ...(location ? {地点: location} : {}),
    ...(scene && scene !== location ? {场景: scene} : {}),
    ...(pov ? {视角: pov} : {}),
    ...(present.length ? {出场: present} : {}),
    来源存档: {存档ID: saveId, 楼层: [firstFloor.floor, lastFloor.floor]},
    已记账: false,
  };

  const transcriptBlocks = selectedFloors.map(fl => {
    const header = [`[第 ${fl.floor} 轮]`, fl.time, fl.landmark].filter(Boolean).join(' · ');
    const parts = [header];
    if (fl.input) parts.push(`行动：${fl.input}`);
    if (fl.narration) parts.push(fl.narration);
    return parts.join('\n');
  });

  const bodyParts = [
    `<!-- 来源存档：${saveId}，轮次 ${firstFloor.floor}–${lastFloor.floor}；以下为扮演实录净文本骨架，请润色改编为正式章节 -->`,
    ...selectedFloors.map(fl => fl.narration || fl.input).filter(Boolean),
  ];
  const body = bodyParts.join('\n\n');
  const draftLocale = options.locale ?? (options.novelTree?.schemaLocale === 'en' ? 'en' : 'zh');
  const chapterMarkdown = stringifyNovelMarkdown(frontmatter, body, {locale: draftLocale});

  const style = isText(options.style) ? options.style.trim() : '克制流畅的长篇文学叙事';
  const hasNormsOption = Boolean(
    options.normsPool ||
      options.normsFiles ||
      options.globalNormsFiles ||
      isText(options.textNorms) ||
      isText(options.stylePreset),
  );
  const resolvedNorms = hasNormsOption
    ? resolveNovelNorms(
        options.novelTree ?? null,
        options.branchId ?? null,
        options.normsPool ??
          ((options.normsFiles || options.globalNormsFiles)
            ? scanNormsPool(options.normsFiles ?? {}, {globalFiles: options.globalNormsFiles ?? null})
            : scanNormsPool({})),
        {textNorms: options.textNorms, stylePreset: options.stylePreset, writingStyle: options.style},
      )
    : null;
  const resolvedStyleNote = resolvedNorms?.style.note || (isText(options.style) ? style : '');
  const targetStyleLine = resolvedNorms?.style.enabled
    ? (resolvedStyleNote
      ? `4. 目标文风：${resolvedNorms.style.active}（补充：${resolvedStyleNote}）。`
      : `4. 目标文风：${resolvedNorms.style.active}。`)
    : `4. 目标文风：${style}。`;
  const CJK_RE = /[\u4e00-\u9fff]/u;
  const transcriptText = selectedFloors
    .map(fl => [fl.input, fl.narration].filter(Boolean).join('\n'))
    .filter(Boolean)
    .join('\n');
  const preferEnglish = Boolean(transcriptText.trim()) && !CJK_RE.test(transcriptText);
  const styleBody = (preferEnglish && resolvedNorms?.style?.preset?.i18n?.en?.body)
    ? resolvedNorms.style.preset.i18n.en.body
    : resolvedNorms?.style?.content;
  const textNormsBody = (preferEnglish && resolvedNorms?.textNorms?.preset?.i18n?.en?.body)
    ? [resolvedNorms.textNorms.preset.i18n.en.body, resolvedNorms.textNorms.custom].filter(Boolean).join('\n')
    : resolvedNorms?.textNorms?.content;

  const systemLines = [
    '你是一位资深小说改编编辑，负责将 Yggdrasill 交互式扮演记录润色改编为正式长篇小说章节。',
    '1. 忠实保留原扮演记录中的人物言行、抉择、因果转折与时间/地点状态，不得篡改既定事实。',
    '2. 彻底剥离交互提示、选项编号、轮次标记与第二人称操控腔，融合成完整文学叙事。',
    `3. 叙事视点：${pov ? `以「${pov}」为 POV 视点` : '第三人称贴近主角视点'}。`,
    targetStyleLine,
    '5. 语种一致：输出章节正文必须与源扮演记录（transcript）保持同一语种（英文扮演记录改编为地道英文小说章节，中文扮演记录改编为自然中文小说章节）。',
    '6. 直接输出润色后的小说正文，不要附带元说明或系统标签。',
  ];
  if (resolvedNorms?.style.enabled) {
    const styleGuideLines = [
      !pov && resolvedNorms.style.pov ? `建议叙事人称：${resolvedNorms.style.pov}` : '',
      resolvedNorms.style.length ? `建议篇幅：${resolvedNorms.style.length}` : '',
      styleBody,
    ].filter(Boolean);
    if (styleGuideLines.length) {
      systemLines.push('', `【文风指引：${resolvedNorms.style.active}】`, ...styleGuideLines);
    }
  }
  if (resolvedNorms?.textNorms.enabled) {
    systemLines.push('', '【文本规范】', textNormsBody);
  }
  const systemPrompt = systemLines.join('\n');
  const userPrompt = [
    `改编来源：存档 ${saveId}（第 ${firstFloor.floor} 轮 至 第 ${lastFloor.floor} 轮，共 ${selectedFloors.length} 轮）`,
    `拟定章节：${chapterTitle}`,
    '',
    transcriptBlocks.join('\n\n---\n\n'),
  ].join('\n');

  return {
    ok: true,
    saveId,
    totalFloors: normalizedFloors.length,
    availableRange: {minFloor, maxFloor},
    range: {fromFloor: firstFloor.floor, toFloor: lastFloor.floor},
    anchor: {worldline: worldline || null, time: time || null, location: location || null, scene: scene || null, pov: pov || null, present},
    plan,
    selectedSection: plan[0],
    frontmatter,
    body,
    chapterMarkdown,
    ...(resolvedNorms ? {norms: resolvedNorms} : {}),
    messages: [
      {role: 'system', content: systemPrompt},
      {role: 'user', content: userPrompt},
    ],
  };
}
