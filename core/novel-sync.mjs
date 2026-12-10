// 零 node:* 纯 JS 章末记账回写世界书、从章开局试戏种子与游玩转章改编内核。
import {checkWorldbookCore} from '../checker/core.mjs';
import {createCalendar} from './calendar.mjs';
import {changedFields} from './changes.mjs';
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
  WORLDBOOK_ROOT,
  worldbookFile,
} from './play/helpers.mjs';
import {has, isMap, isText, list} from './utils.mjs';
import {
  compileNovelWorldbook,
  extractChapterAnchor,
  resolveChapterSnapshot,
  stripNovelFromWorldFiles,
} from './novel-engine.mjs';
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
  if (typeof input === 'string') {
    const raw = input.trim();
    const fenced = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/iu);
    const parsed = JSON.parse(fenced ? fenced[1] : raw);
    if (!isMap(parsed)) throw new Error('同步提案须为 JSON 对象');
    return parsed;
  }
  throw new Error('同步提案须为对象或 JSON 字符串');
}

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
                  操作: {type: 'string', enum: ['设定', '增加', '减少', '新增', '移除']},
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

  const system = [
    '你是 Yggdrasill 小说章末事实提炼与世界书同步记账员（隔离子代理模式）。',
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
    '【已有对象 ID（避免重名）】',
    `- 已有角色（${knownIds.roles.length}）：${knownIds.roles.slice(0, 40).join('、') || '无'}`,
    `- 已有地点（${(knownIds.libraries.地点 ?? []).length}）：${(knownIds.libraries.地点 ?? []).slice(0, 40).join('、') || '无'}`,
    `- 已有事件数：${knownIds.events.length}`,
    ...(isText(options.hint) ? ['', `【补充提示】\n${options.hint.trim()}`] : []),
  ].join('\n');

  const fm = parsed.frontmatter ?? {};
  const user = [
    `章节路径：${parsed.path || '（未指定）'}`,
    `章节标题：${parsed.title || fm.标题 || '（未指定）'}`,
    `章节时间：${fm.时间 ?? '（未指定）'}`,
    `章节地点：${fm.地点 ?? '（未指定）'}`,
    `出场角色：${normalizeStringList(fm.出场).join('、') || '（未指定）'}`,
    '',
    '【待提炼小说正文】',
    stripAuthorComments(parsed.body) || '（正文为空）',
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

function writeCustomLibraryEntry(files, catalog, decl, item, created, moved, entriesByLib) {
  const libName = item.库名 ?? item.library;
  if (!isText(libName) || !has(decl.libraries, libName)) {
    throw new Error(`未声明的条目库：${String(libName)}`);
  }
  const id = item.id;
  if (!isValidId(id) || id.includes('\0')) throw new Error(`非法条目 ID：${JSON.stringify(id)}`);
  const library = decl.libraries[libName];
  if (!entriesByLib.has(libName)) {
    entriesByLib.set(libName, new Map((catalog.entries[libName] ?? []).map(entry => [entry.id, worldbookFile(entry.文件)])));
  }
  const paths = entriesByLib.get(libName);
  if (paths.has(id)) throw new Error(`${libName} ID 已存在：${id}`);

  const rawFields = isMap(item.字段) ? {...item, ...item.字段} : item;
  const declaredFieldNames = Object.keys(library.字段 ?? {});
  const extraUnknownKeys = Object.keys(rawFields).filter(k =>
    !['库名', 'library', 'id', '名称', '上级', '唯一', '字段', ...declaredFieldNames].includes(k),
  );
  if (extraUnknownKeys.length) {
    throw new Error(`${libName}「${id}」包含未声明字段：${extraUnknownKeys.join('、')}`);
  }
  const fields = pick(rawFields, declaredFieldNames);
  const value = {
    [`${libName}ID`]: id,
    ...pick(rawFields, ['名称', ...(libName === '装备' ? ['唯一'] : [])]),
    ...fields,
  };

  let directory = worldbookFile(libName);
  if (library.分法 === '按种类') {
    for (const level of list(library.分级)) {
      const levelVal = fields[level];
      const domain = resolveDomain(library.字段?.[level]?.取值, decl);
      if (!isText(levelVal) || (domain.length && !domain.includes(levelVal)) || /[\\/\0]/u.test(levelVal) || ['.', '..'].includes(levelVal)) {
        throw new Error(`${libName}「${id}」缺少合法分级字段「${level}」`);
      }
      directory = `${directory}/${levelVal}`;
    }
  } else if (isText(rawFields.上级)) {
    const parent = rawFields.上级.trim();
    if (!isValidId(parent)) throw new Error(`非法上级 ID：${parent}`);
    const from = paths.get(parent);
    if (!from) throw new Error(`${libName}「${id}」的上级不存在：${parent}`);
    directory = from.slice(0, from.lastIndexOf('/'));
    if (directory.split('/').at(-1) !== parent || directory === worldbookFile(libName)) {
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
  files[file] = formatAsYaml(value, {kind: detectKind(file.slice('世界书/'.length), decl.libraries), libraries: decl.libraries});
  created.add(file);
  paths.set(id, file);
  return {library: libName, id, file};
}

function buildDynamicEventYaml(item, {decl, calendar, knownRoles, knownLocations, knownEvents, fallbackTime}) {
  const id = item?.id;
  if (!isValidId(id) || id.includes('\0') || id.startsWith(DEBUT_PREFIX)) {
    throw new Error(`非法动态事件 ID：${JSON.stringify(id)}`);
  }
  if (knownEvents.has(id)) throw new Error(`事件 ID 已存在：${id}`);
  if (!isText(item.事件概要)) throw new Error(`动态事件「${id}」缺少非空 事件概要`);

  const earliest = isText(item.触发时间?.最早) ? item.触发时间.最早.trim() : fallbackTime;
  const latest = isText(item.触发时间?.最晚) ? item.触发时间.最晚.trim() : earliest;
  if (!earliest || !latest || (calendar && (!calendar.time(earliest) || !calendar.time(latest)))) {
    throw new Error(`动态事件「${id}」的触发时间不合法：${JSON.stringify(item.触发时间 ?? fallbackTime)}`);
  }
  if (calendar && calendar.time(earliest)[0] > calendar.time(latest)[0]) {
    throw new Error(`动态事件「${id}」的触发时间窗口为空`);
  }

  const changes = Array.isArray(item.变化) ? item.变化 : [];
  const participants = new Set(normalizeStringList(item.核心参与者));
  for (const ch of changes) {
    const parts = typeof ch?.路径 === 'string' ? ch.路径.split('.') : [];
    if (parts[0] === '角色' && parts[1] && parts[1] !== '玩家') participants.add(parts[1]);
  }
  const participantList = [...participants];
  for (const pid of participantList) {
    if (!knownRoles.has(pid) || pid === '玩家') {
      throw new Error(`动态事件「${id}」的核心参与者未在世界书登记：${pid}`);
    }
  }
  const locations = normalizeStringList(item.地点);
  for (const loc of locations) {
    if (!knownLocations.has(loc)) {
      throw new Error(`动态事件「${id}」引用了不存在的地点：${loc}`);
    }
  }

  const allowedMain = list(decl.classification?.主类型);
  const worldType = decl.classification?.世界事件;
  let mainType = item.主类型;
  if (mainType !== undefined) {
    if (!allowedMain.includes(mainType)) throw new Error(`动态事件「${id}」主类型「${mainType}」未在事件分类声明`);
  } else {
    mainType = participantList.length > 0
      ? (allowedMain.find(t => t !== worldType) ?? allowedMain[0])
      : (worldType ?? allowedMain[0]);
  }

  const allowedTags = list(decl.classification?.标签);
  const tags = normalizeStringList(item.标签);
  if (tags.length) {
    for (const tag of tags) {
      if (!allowedTags.includes(tag)) throw new Error(`动态事件「${id}」标签「${tag}」未在事件分类声明`);
    }
  } else if (allowedTags.length) {
    tags.push(allowedTags.find(t => /其他|日常|旅行|品鉴|悬置/u.test(t)) ?? allowedTags[0]);
  }

  const resultDecl = decl.classification?.事件结果 ?? {};
  const allowedResults = Object.keys(resultDecl);
  let results = normalizeStringList(item.事件结果);
  if (results.length) {
    for (const res of results) {
      if (!allowedResults.includes(res)) throw new Error(`动态事件「${id}」事件结果「${res}」未在事件分类声明`);
    }
  } else {
    const touched = new Set(changedFields(changes));
    const matched = Object.entries(resultDecl)
      .filter(([, supports]) => list(supports).some(f => touched.has(f)))
      .map(([name]) => name);
    if (matched.length) results = matched;
    else {
      const zeroSupport = Object.entries(resultDecl).find(([, supports]) => !list(supports).length)?.[0];
      results = [zeroSupport ?? allowedResults[0]].filter(Boolean);
    }
  }

  const synopsis = sentence(item.事件概要);
  const rawBranches = Array.isArray(item.分支) && item.分支.length > 0
    ? item.分支.map(b => pick(b, EVENT_BRANCH_FIELDS))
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
  let proposal;
  try {
    proposal = parseJsonOrObject(proposalInput);
  } catch (err) {
    return {ok: false, stage: 'json', errors: [err.message], writtenFiles: {}, deletedFiles: [], movedFiles: [], updatedChapterMarkdown: null};
  }

  const unknownKeys = Object.keys(proposal).filter(k => !SYNC_TOP_KEYS.has(k));
  if (unknownKeys.length) {
    return {
      ok: false,
      stage: 'schema',
      errors: [`提案包含未知顶层键：${unknownKeys.join('、')}`],
      writtenFiles: {},
      deletedFiles: [],
      movedFiles: [],
      updatedChapterMarkdown: null,
    };
  }
  for (const key of SYNC_TOP_KEYS) {
    if (has(proposal, key) && !Array.isArray(proposal[key])) {
      return {
        ok: false,
        stage: 'schema',
        errors: [`提案字段 ${key} 须为数组`],
        writtenFiles: {},
        deletedFiles: [],
        movedFiles: [],
        updatedChapterMarkdown: null,
      };
    }
  }

  const forbiddenHits = findForbiddenTerms(proposal, 'proposal');
  if (forbiddenHits.length) {
    return {
      ok: false,
      stage: 'redline',
      errors: forbiddenHits,
      writtenFiles: {},
      deletedFiles: [],
      movedFiles: [],
      updatedChapterMarkdown: null,
    };
  }

  const before = stripNovelFromWorldFiles(worldFiles);
  const nextFiles = {...before};
  const beforeCheck = await checkWorldbookCore(WORLDBOOK_ROOT, {...mountFiles(before), sampling: false});
  const baseErrors = new Set(beforeCheck.errors.map(e => `${e.规则}|${e.文件}|${e.说明}`));

  let runtime;
  try {
    runtime = await compilePlayFiles(before);
  } catch (err) {
    return {ok: false, stage: 'worldbook', errors: [err.message], writtenFiles: {}, deletedFiles: [], movedFiles: [], updatedChapterMarkdown: null};
  }

  const {catalog, decl} = runtime;
  const calendar = decl.calendar ? createCalendar(decl.calendar) : null;
  const created = new Set();
  const moved = [];
  const applied = {newRoles: [], newEntries: [], dynamicEvents: [], confirmEvents: []};

  try {
    // 1. 写入新条目（支持声明的全部库：地点、势力、装备、技能、自定义库）
    const entriesByLib = new Map();
    const pendingEntries = [...(proposal.newEntries ?? [])];
    while (pendingEntries.length) {
      const idx = pendingEntries.findIndex(item => {
        const lib = item?.库名 ?? item?.library;
        const parent = item?.上级 ?? item?.字段?.上级;
        if (!parent || !has(decl.libraries, lib)) return true;
        if (!entriesByLib.has(lib)) {
          entriesByLib.set(lib, new Map((catalog.entries[lib] ?? []).map(e => [e.id, worldbookFile(e.文件)])));
        }
        return entriesByLib.get(lib).has(parent);
      });
      const current = pendingEntries.splice(Math.max(0, idx), 1)[0];
      const written = writeCustomLibraryEntry(nextFiles, catalog, decl, current, created, moved, entriesByLib);
      applied.newEntries.push(written);
    }

    // 2. 写入新角色（复用 core/play/living.mjs 同源规则）
    const newRoles = proposal.newRoles ?? [];
    if (newRoles.length) {
      const currentRuntime = await compilePlayFiles(nextFiles);
      const roleRes = expansionWriter(nextFiles, currentRuntime).apply({新增角色: newRoles});
      for (const file of roleRes.created) created.add(file);
      for (const id of roleRes.expansions.新增角色 ?? []) applied.newRoles.push(id);
      // 补写出生年（如有提供且合法）
      for (const roleItem of newRoles) {
        if (isText(roleItem.出生年)) {
          if (calendar && !calendar.time(roleItem.出生年.trim())) {
            throw new Error(`新角色「${roleItem.id}」的出生年不符合纪年声明：${roleItem.出生年}`);
          }
          const basicPath = `世界书/角色/${roleItem.id}/基本信息.txt`;
          if (has(nextFiles, basicPath)) {
            const parsedBasic = parseNovelMarkdown(`---\n${nextFiles[basicPath]}\n---\n`).frontmatter;
            parsedBasic.出生年 = roleItem.出生年.trim();
            nextFiles[basicPath] = formatAsYaml(parsedBasic, {kind: {种类: '基本信息'}, libraries: decl.libraries});
          }
        }
      }
    }

    // 3. 写入动态事件（重新编译以便引用同轮新增角色/地点）
    const midRuntime = await compilePlayFiles(nextFiles);
    const knownRoles = new Set(midRuntime.catalog.groups.map(g => g.id));
    const knownLocations = new Set((midRuntime.catalog.entries?.地点 ?? []).map(e => e.id));
    const knownEvents = new Set(midRuntime.catalog.events.map(ev => ev.id));

    let fallbackTime = isText(options.anchorTime) ? options.anchorTime.trim() : null;
    if (!fallbackTime && isText(options.chapterText)) {
      const chFm = parseNovelMarkdown(options.chapterText).frontmatter;
      if (isText(chFm.时间)) fallbackTime = chFm.时间.trim();
    } else if (!fallbackTime && isText(options.chapterDoc?.frontmatter?.时间)) {
      fallbackTime = options.chapterDoc.frontmatter.时间.trim();
    }

    for (const evItem of proposal.dynamicEvents ?? []) {
      const yamlText = buildDynamicEventYaml(evItem, {
        decl: midRuntime.decl,
        calendar,
        knownRoles,
        knownLocations,
        knownEvents,
        fallbackTime,
      });
      const file = `世界书/历史/事件/${evItem.id}/事件.txt`;
      if (has(nextFiles, file)) throw new Error(`事件文件已存在：${file}`);
      nextFiles[file] = yamlText;
      created.add(file);
      knownEvents.add(evItem.id);
      applied.dynamicEvents.push({id: evItem.id, file});
    }

    // 4. 校验 confirmEvents（预设事件确认）
    const eventById = new Map(midRuntime.catalog.events.map(ev => [ev.id, ev]));
    for (const conf of proposal.confirmEvents ?? []) {
      if (!isMap(conf) || !isText(conf.事件ID) || !isText(conf.分支ID)) {
        throw new Error('confirmEvents 每项须含非空 事件ID 与 分支ID');
      }
      const ev = eventById.get(conf.事件ID.trim());
      if (!ev) throw new Error(`确认的预设事件不存在：${conf.事件ID}`);
      const branches = list(ev.内容?.分支).map(b => b?.分支ID);
      if (!branches.includes(conf.分支ID.trim())) {
        throw new Error(`预设事件「${ev.id}」不存在分支「${conf.分支ID}」`);
      }
      if (isText(conf.实际时间) && calendar && !calendar.time(conf.实际时间.trim())) {
        throw new Error(`预设事件「${ev.id}」的实际时间不合法：${conf.实际时间}`);
      }
      applied.confirmEvents.push({
        事件ID: ev.id,
        分支ID: conf.分支ID.trim(),
        ...(isText(conf.实际时间) ? {实际时间: conf.实际时间.trim()} : {}),
        ...(Array.isArray(conf.实际参与者) ? {实际参与者: normalizeStringList(conf.实际参与者)} : {}),
      });
    }
  } catch (err) {
    return {
      ok: false,
      stage: 'proposal',
      errors: [err.message],
      writtenFiles: {},
      deletedFiles: [],
      movedFiles: [],
      updatedChapterMarkdown: null,
    };
  }

  // 5. 内存中用 checkWorldbookCore 复检确认 0 新增世界书错误
  const afterCheck = await checkWorldbookCore(WORLDBOOK_ROOT, {...mountFiles(nextFiles), sampling: false});
  const newErrors = afterCheck.errors.filter(e => !baseErrors.has(`${e.规则}|${e.文件}|${e.说明}`));
  if (newErrors.length > 0) {
    return {
      ok: false,
      stage: 'worldbook-check',
      errors: newErrors.map(e => `${e.规则} ${e.文件}：${e.说明}`),
      checkErrors: newErrors,
      writtenFiles: {},
      deletedFiles: [],
      movedFiles: [],
      updatedChapterMarkdown: null,
    };
  }

  const diff = differences(before, nextFiles, moved);
  let updatedChapterMarkdown = null;
  if (typeof options.chapterText === 'string') {
    const parsedCh = parseNovelMarkdown(options.chapterText);
    const nextFm = {...parsedCh.frontmatter, 已记账: true};
    updatedChapterMarkdown = stringifyNovelMarkdown(nextFm, parsedCh.body);
  } else if (options.chapterDoc) {
    const nextFm = {...(options.chapterDoc.frontmatter ?? {}), 已记账: true};
    updatedChapterMarkdown = stringifyNovelMarkdown(nextFm, options.chapterDoc.body ?? '');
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
    warnings: [],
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
    `试戏来源章节：${chapter.title}（${chapter.path}）`,
    anchor.whatIfPremise ? `支线前提：${anchor.whatIfPremise}` : '',
    chapter.outline ? `章节梗概：${chapter.outline}` : '',
    cleanBody ? cleanBody.slice(0, 420) : '',
  ].filter(Boolean).join('\n\n') || `从章节《${chapter.title}》开局试戏。`;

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
    throw new Error('所选游玩存档中没有可改编的剧情楼层');
  }

  const minFloor = normalizedFloors[0].floor;
  const maxFloor = normalizedFloors.at(-1).floor;
  const fromFloor = optionalPlayFloor(options.fromFloor, minFloor);
  const toFloor = optionalPlayFloor(options.toFloor, maxFloor);
  if (fromFloor > toFloor) throw new Error(`楼层范围不合法：${fromFloor} > ${toFloor}`);

  const selectedFloors = normalizedFloors.filter(fl => fl.floor >= fromFloor && fl.floor <= toFloor);
  if (selectedFloors.length === 0) {
    throw new Error(`楼层范围 ${fromFloor}–${toFloor} 内没有可用剧情记录`);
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
      : `第 ${idx} 章 · 游历纪事（${first.floor}–${last.floor} 楼）`;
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
  const outline = phrase(plan[0].summary) || `改编自存档 ${saveId} 第 ${firstFloor.floor}–${lastFloor.floor} 楼`;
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
    const header = [`[第 ${fl.floor} 楼]`, fl.time, fl.landmark].filter(Boolean).join(' · ');
    const parts = [header];
    if (fl.input) parts.push(`行动：${fl.input}`);
    if (fl.narration) parts.push(fl.narration);
    return parts.join('\n');
  });

  const bodyParts = [
    `<!-- 来源存档：${saveId}，楼层 ${firstFloor.floor}–${lastFloor.floor}；以下为游玩实录净文本骨架，请润色改编为正式章节 -->`,
    ...selectedFloors.map(fl => fl.narration || fl.input).filter(Boolean),
  ];
  const body = bodyParts.join('\n\n');
  const chapterMarkdown = stringifyNovelMarkdown(frontmatter, body);

  const style = isText(options.style) ? options.style.trim() : '克制流畅的长篇文学叙事';
  const systemPrompt = [
    '你是一位资深小说改编编辑，负责将 Yggdrasill 交互式游玩记录润色改编为正式长篇小说章节。',
    '1. 忠实保留原游玩记录中的人物言行、抉择、因果转折与时间/地点状态，不得篡改既定事实。',
    '2. 彻底剥离交互提示、选项编号、楼层标记与第二人称操控腔，融合成完整文学叙事。',
    `3. 叙事视点：${pov ? `以「${pov}」为 POV 视点` : '第三人称贴近主角视点'}。`,
    `4. 目标文风：${style}。`,
    '5. 直接输出润色后的小说正文，不要附带元说明或系统标签。',
  ].join('\n');
  const userPrompt = [
    `改编来源：存档 ${saveId}（第 ${firstFloor.floor} 楼 至 第 ${lastFloor.floor} 楼，共 ${selectedFloors.length} 楼）`,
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
    messages: [
      {role: 'system', content: systemPrompt},
      {role: 'user', content: userPrompt},
    ],
  };
}
