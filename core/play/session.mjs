import {adaptOpeningCommands} from '../../adapter/opening.mjs';
import {createBookkeeper, validateSchema} from '../../adapter/bookkeeper.mjs';
import {extractStoryText, extractUserText} from '../../adapter/commands-parser.mjs';
import {createCalendar} from '../calendar.mjs';
import {buildContinuationPatch} from '../canonize.mjs';
import {applyCommands} from '../commands.mjs';
import {FIXED_ROOTS} from '../contract.mjs';
import {formatAsYaml} from '../format-text.mjs';
import {createProtocol} from '../protocol.mjs';
import {createRouter, renderContext, route} from '../router.mjs';
import {readSettings} from '../settings.mjs';
import {has, isMap, isText} from '../utils.mjs';
import {DEFAULT_PLAY_TEMPLATES, DEFAULT_SANDBOX_FILES} from './constants.mjs';
import {
  checkPlayFiles, compilePlayFiles, differences, ensureClone, fail, failure, fileKey, fromError,
  historyFile, jsonClone, normalizeFiles, pick, PROJECT_ROOT, readFace, timestamp, WORLDBOOK_ROOT, worldbookFile,
} from './helpers.mjs';
import {
  defaultPreferencesCopy, formatNarratorIsolationBlock, formatPlayPreferencesBlock,
  normalizePlayPreferences, updatePlayPreferences,
} from './preferences.mjs';
import {buildLivingExtensionRules, buildLivingExtensionSchema, expansionWriter, sentence} from './living.mjs';
import {summarizePlayState} from './cast.mjs';
import {buildPromptGuide} from './prompt-format.mjs';
import {fillBookkeeperDefaults, fillExtensionDefaults} from './normalize.mjs';

function floorChat(session, state, narration, input = '') {
  const makeLine = (is_user, name, mes) => ({is_user, name, mes, send_date: session.updatedAt, floor: session.currentFloor});
  const player = state.开局.玩家;
  return [
    ...(input ? [makeLine(true, player.档案?.姓名 || player.扮演角色组 || '玩家', input)] : []),
    ...(narration ? [makeLine(false, session.title, narration)] : []),
  ];
}

function initialResult(files, {saveId, title, mode, living, preferences, nowIso, narration = '', commands = []}, state, catalog = null) {
  const time = timestamp(nowIso);
  const session = {saveId, title, mode, living, preferences: normalizePlayPreferences(preferences), currentFloor: 0, createdAt: time, updatedAt: time};
  const floorRecord = {floor: 0, timestamp: time, input: '', narration, keepJson: null, expansions: null,
    createdFiles: [], movedFiles: [], commands, applied: [], warnings: [], state};
  return {ok: true, files, session, state, floorRecord, chatLines: floorChat(session, state, narration),
    summary: summarizePlayState(session, state, catalog)};
}

function keeperFor({catalog, decl}) {
  const protocol = createProtocol({catalog, decl});
  return {protocol, bookkeeper: createBookkeeper({protocol, catalog, decl})};
}

function parseKeep(value) {
  if (typeof value === 'string') {
    const raw = value.trim();
    const fenced = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/iu);
    return JSON.parse(fenced ? fenced[1] : raw);
  }
  return jsonClone(value);
}

// 仅递归裁剪封闭对象的表外键。保留声明字段的类型和取值，交给校验处理。
function pruneUnknownFields(value, schema) {
  if (schema?.type === 'array' && Array.isArray(value)) {
    return value.map(item => pruneUnknownFields(item, schema.items));
  }
  if (schema?.type !== 'object' || !isMap(value)) return value;
  return Object.fromEntries(Object.entries(value).flatMap(([key, child]) => {
    if (has(schema.properties, key)) return [[key, pruneUnknownFields(child, schema.properties[key])]];
    if (schema.additionalProperties === false) return [];
    return [[key, pruneUnknownFields(child, schema.additionalProperties)]];
  }));
}

function protagonistOf(state, catalog) {
  const player = state.开局?.玩家;
  const roleplay = player?.模式 === '扮演' ? player.扮演角色组 : null;
  const group = catalog.groups.find(group => group.id === roleplay);
  const names = new Set(['玩家', roleplay, group?.内容?.显示名, player?.档案?.姓名]
    .filter(isText).map(name => name.trim()));
  return {roleplay, names};
}

function cleanExtension(value, schema, {catalog}, protagonistNames) {
  const extension = pruneUnknownFields(value, schema);
  if (!isMap(extension)) return extension;
  for (const [action, entries] of [
    ['新增角色', catalog.groups], ['新增地点', catalog.entries.地点],
    ['新增势力', catalog.entries.势力], ['新增装备', catalog.entries.装备],
  ]) {
    if (!Array.isArray(extension[action])) continue;
    const role = action === '新增角色';
    const seen = new Set((entries ?? []).map(entry => entry.id));
    const itemSchema = schema.properties[action].items;
    extension[action] = extension[action].filter(item => {
      // 有真实校验错误的项即使重名，也须由后续校验报错。
      if (validateSchema(item, itemSchema).length) return true;
      if (seen.has(item.id) || (role && (protagonistNames.has(item.id) ||
          protagonistNames.has(item.显示名?.trim())))) return false;
      seen.add(item.id);
      return true;
    });
  }
  return extension;
}

function cleanRoleIDs(value, resolve) {
  if (!Array.isArray(value)) return value;
  const seen = new Set();
  return value.flatMap(item => {
    if (typeof item !== 'string') return [item];
    const id = resolve(item.trim());
    if (!id || seen.has(id)) return [];
    seen.add(id);
    return [id];
  });
}

function cleanBookkeeperOutput(value, schema, {roleplay, names}) {
  const output = pruneUnknownFields(value, schema);
  if (has(output, '在场')) {
    output.在场 = cleanRoleIDs(output.在场, id => names.has(id) ? null : id);
  }
  for (const [key, field] of [['新情况', '实际参与者'], ['动态伏笔', '相关角色']]) {
    if (!Array.isArray(output[key])) continue;
    for (const item of output[key]) {
      if (has(item, field)) item[field] = cleanRoleIDs(item[field], id => id === '玩家' ? roleplay : id);
    }
  }
  return output;
}

export async function initSandboxSession(spec, {defaults, preferences, nowIso} = {}) {
  ensureClone();
  try {
    if (!isMap(spec) || !isText(spec.开局时间)) fail('spec', ['spec 缺少开局时间']);
    let resolvedPreferences = defaultPreferencesCopy();
    const specPreferences = has(spec, '扮演偏好') && spec.扮演偏好 !== undefined ? spec.扮演偏好 : spec.游玩偏好;
    if (specPreferences !== undefined) {
      try { resolvedPreferences = normalizePlayPreferences(specPreferences); }
      catch (error) { fail('spec', error.errors ?? [error.message]); }
    }
    if (preferences !== undefined && preferences !== null) {
      const merged = updatePlayPreferences({preferences: resolvedPreferences}, preferences);
      if (!merged.ok) fail('preferences', merged.errors);
      resolvedPreferences = merged.preferences;
    }
    const calendar = {前缀: '纪元', 年位数: 4, 月数: 12, 每月天数: 30, ...spec.纪年};
    if (!createCalendar(calendar).time(spec.开局时间)) fail('spec', ['开局时间须符合本局纪年']);
    const files = {...normalizeFiles(DEFAULT_SANDBOX_FILES), ...normalizeFiles(defaults ?? {})};
    files['世界书/设定/纪年.yaml'] = formatAsYaml(calendar);
    const overview = spec.世界概况 ?? {背景概况: '一个等待展开的自由沙盒世界。'};
    files['世界书/世界概况/世界背景.txt'] = formatAsYaml(typeof overview === 'string' ? {背景概况: sentence(overview)} : overview);
    if (spec.扮演准则) files['世界书/扮演准则/本局约定.txt'] =
      formatAsYaml(typeof spec.扮演准则 === 'string' ? {基调与文风: sentence(spec.扮演准则)} : spec.扮演准则);
    const base = await compilePlayFiles(files);
    const fields = {初始地点: '新增地点', 初始势力: '新增势力', 初始装备: '新增装备', 初始角色: '新增角色'};
    const seed = Object.fromEntries(Object.entries(fields).filter(([key]) => has(spec, key)).map(([key, action]) => [action, spec[key]]));
    const schema = buildLivingExtensionSchema(base.decl, {initial: true});
    for (const action of Object.keys(seed)) {
      if (!has(schema.properties, action)) fail('spec', [`当前声明不支持 ${action}`]);
      const items = schema.properties[action].items;
      if (items.properties.类型) items.required = items.required.filter(key => key !== '类型');
    }
    schema.required = [];
    const errors = validateSchema(seed, schema);
    if (errors.length) fail('spec', errors);
    expansionWriter(files, base, {initial: true}).apply(seed);
    await checkPlayFiles(files, true);
    const {catalog, decl} = await compilePlayFiles(files);
    const protocol = createProtocol({catalog, decl});
    let state = protocol.seal({开局时间: spec.开局时间, 玩家: spec.玩家 ?? {模式: '自建', 档案: {}}});
    const scene = spec.初始场景;
    const commands = [];
    if (scene?.地标 || scene?.在场?.length) {
      commands.push({写场景: {
        ...(scene.地标 ? {当前地点: {地标: scene.地标, 场景: scene.场景 || scene.地标}} : {}),
        ...(scene.在场?.length ? {在场: Object.fromEntries(scene.在场.map(id => [id, true]))} : {}),
      }});
      const applied = applyCommands(protocol, state, commands);
      if (applied.失败.length) fail('protocol', applied.失败);
      state = applied.state;
    }
    const saveId = spec.saveId ?? spec.标题 ?? '沙盒';
    return initialResult(files, {saveId, title: spec.标题 ?? saveId, mode: 'sandbox', living: true,
      preferences: resolvedPreferences, narration: spec.开场白, commands, nowIso}, state, catalog);
  } catch (error) { return fromError('spec', error); }
}

export async function initCardSession({files, title, saveId, living = false, sealOptions = {}, preferences, nowIso} = {}) {
  ensureClone();
  try {
    const resolvedPreferences = normalizePlayPreferences(preferences);
    const nextFiles = normalizeFiles(files);
    await checkPlayFiles(nextFiles, true);
    const {catalog, decl} = await compilePlayFiles(nextFiles);
    const face = readFace(nextFiles);
    const planID = sealOptions.方案 ?? face?.开局?.方案;
    const plan = catalog.openingPlans.find(item => item.id === planID);
    const byPlan = face?.按方案?.[planID];
    const overrides = pick(plan?.内容, ['世界线', '开局时间', '角色组', '历史选择', '玩家']);
    const config = {...face?.开局, ...overrides, ...pick(byPlan, ['玩家']), ...sealOptions};
    const protocol = createProtocol({catalog, decl});
    let state = protocol.seal(config);
    const commands = adaptOpeningCommands(byPlan?.开场命令 ?? face?.开场命令 ?? [], state.开局.玩家, {
      enabledGroups: Object.fromEntries(Object.entries(state.开局.角色组).map(([id, choice]) => [id, choice.启用])),
      optionalPresent: byPlan?.可选在场 ?? face?.可选在场 ?? [],
    });
    if (commands.length) {
      const applied = applyCommands(protocol, state, commands);
      if (applied.失败.length) fail('protocol', applied.失败);
      state = applied.state;
    }
    title = title ?? face?.名称 ?? saveId ?? '世界书';
    return initialResult(nextFiles, {saveId: saveId ?? title, title, mode: 'card', living,
      preferences: resolvedPreferences, nowIso, narration: byPlan?.开场白 ?? face?.开场白, commands}, state, catalog);
  } catch (error) { return fromError('worldbook', error); }
}

export async function buildPlayContext({files, state, recentMessages = [], input = '', templates, settings, bookkeeping = true, preferences}) {
  ensureClone();
  const {catalog, decl, mount} = await compilePlayFiles(normalizeFiles(files));
  const protocol = createProtocol({catalog, decl});
  const mergedTemplates = {...DEFAULT_PLAY_TEMPLATES, ...templates};
  const roleplayBase = String(mergedTemplates.扮演准则 ?? '').replace(/[\r\n]+$/u, '');
  mergedTemplates.扮演准则 = `${roleplayBase}\n\n${formatPlayPreferencesBlock(preferences)}`;
  if (bookkeeping) {
    mergedTemplates.变量更新规则 = [
      '# 本局', '',
      '只写故事正文。系统独立更新本局状态，数值和协议命令留给后台同步。',
      '待登记事件已经发生。候选事件随剧情自然展开，动态伏笔顺着现场线索推进。', '',
      '## 地点', '', '{{地点列表}}',
    ].join('\n');
  }
  const router = createRouter({catalog, decl, protocol, settings: settings ?? await readSettings(PROJECT_ROOT, {...mount, decl}),
    templates: mergedTemplates, bookkeeping});
  const messages = recentMessages.map(message => typeof message === 'string' ? message : message.mes);
  const {context, audit} = route(router, state, input ? [...messages, input] : messages);
  return {rendered: renderContext(context), audit, context};
}

export async function buildPlayBookkeeperPrompt({files, state, input = '', narration, hint = '', living = false, preferences}) {
  ensureClone();
  const prefs = normalizePlayPreferences(preferences);
  const runtime = await compilePlayFiles(normalizeFiles(files));
  const {catalog, decl} = runtime;
  const {bookkeeper} = keeperFor(runtime);
  const request = bookkeeper.request(state, {input: extractUserText(input), narration: extractStoryText(narration, {fallbackToBase: false}), hint});
  const schema = jsonClone(request.schema.value);
  let system = request.prompts[0].content;
  const knownRoles = catalog.groups.map(group => group.id);
  const enabledRoles = knownRoles.filter(id => state.开局?.角色组?.[id]?.启用 === true);
  const roleplay = state.开局?.玩家?.模式 === '扮演' ? state.开局.玩家.扮演角色组 : null;
  // 扮演组已在本局事实中列出。在只有扮演组的空白作品中无需重复列举。
  const hasKnownRoleList = living && knownRoles.length > 0 && !(knownRoles.length === 1 && knownRoles[0] === roleplay);
  const guideRoles = enabledRoles.length === 1 && enabledRoles[0] === roleplay ? [] : enabledRoles;
  if (living) {
    schema.properties.世界扩展 = buildLivingExtensionSchema(decl);
    schema.required.push('世界扩展');
    // 生成时新 ID 尚未入库。提交时改用重编译后的严格核心 Schema 校验引用。
    const fields = schema.properties;
    if (has(fields.世界扩展.properties, '新增角色')) {
      delete fields.在场.items.enum;
      delete fields.新情况.items.properties.实际参与者.items.enum;
      delete fields.动态伏笔.items.properties.相关角色.items.enum;
    }
    if (has(fields.世界扩展.properties, '新增地点')) {
      delete fields.地点.properties.地标.enum;
      delete fields.动态伏笔.items.properties.相关地点.items.enum;
    }
    system += `\n\n${buildLivingExtensionRules(decl)}`;
    if (hasKnownRoleList) {
      system += `\n当前已登记角色组（严禁重复写入新增角色）：${knownRoles.join('、')}`;
    }
  }
  if (prefs.narratorPersona.enabled) {
    system += `\n\n${formatNarratorIsolationBlock(prefs.narratorPersona)}`;
  }
  return {living, knownRoles, knownLocations: (catalog.entries.地点 ?? []).map(entry => entry.id),
    system, user: request.prompts[1].content, schema,
    promptGuide: buildPromptGuide(schema, {enabledRoles: guideRoles, hasKnownRoleList})};
}

export async function commitPlayTurn({files, session, state, input = '', narration, keepJson, allowPartial = false, nowIso}) {
  ensureClone();
  let parsed;
  try { parsed = parseKeep(keepJson); }
  catch (error) { return fromError('json', error); }
  if (!isMap(parsed)) return failure('schema', ['记账 JSON 须为映射'], {commands: []});
  if (!isText(narration)) return failure('schema', ['正文须为非空文本'], {commands: []});
  try {
    const before = normalizeFiles(files), nextFiles = {...before};
    let runtime = await compilePlayFiles(before);
    const nextBase = jsonClone(state);
    const {世界扩展: rawExtension, ...rawCoreKeep} = parsed;
    const protagonist = protagonistOf(state, runtime.catalog);
    let expansions = {}, moved = [], extension;
    if (has(parsed, '世界扩展')) {
      if (session.living !== true) return failure('extension-schema', ['本局未启用世界扩展']);
      const schema = buildLivingExtensionSchema(runtime.decl);
      extension = cleanExtension(rawExtension, schema, runtime, protagonist.names);
      fillExtensionDefaults(extension, schema);
      const issues = validateSchema(extension, schema);
      if (issues.length) return failure('extension-schema', issues);
      const written = expansionWriter(nextFiles, runtime).apply(extension);
      ({expansions, moved} = written);
      if (written.created.length || moved.length) {
        await checkPlayFiles(nextFiles, false);
        runtime = await compilePlayFiles(nextFiles);
        for (const id of expansions.新增角色 ?? []) {
          Object.defineProperty(nextBase.开局.角色组, id, {value: {启用: true, 版本ID: id},
            enumerable: true, writable: true, configurable: true});
        }
      }
    }
    const {protocol, bookkeeper} = keeperFor(runtime);
    const request = bookkeeper.request(nextBase, {input: extractUserText(input), narration: extractStoryText(narration, {fallbackToBase: false})});
    const schema = request.schema.value;
    const coreKeep = cleanBookkeeperOutput(rawCoreKeep, schema, protagonist);
    fillBookkeeperDefaults(coreKeep, schema);
    const issues = validateSchema(coreKeep, schema);
    if (issues.length) return failure('schema', issues, {commands: []});
    // 省略在场表示维持现状，显式空列表表示所有非扮演角色离场。
    if (!has(rawCoreKeep, '在场')) {
      coreKeep.在场 = schema.properties.在场.items.enum.filter(id => nextBase.角色?.[id]?.在场 === true);
    }
    const {commands, errors} = bookkeeper.toCommands(nextBase, coreKeep);
    const result = applyCommands(protocol, nextBase, commands);
    const warnings = [...errors, ...result.失败.map(item => `${item.命令} (#${item.序号}) ${item.错误码}：${item.说明}`)];
    if (warnings.length && !allowPartial) return failure('protocol', warnings, {commands});
    const nextSession = {...session, currentFloor: session.currentFloor + 1, updatedAt: timestamp(nowIso)};
    const nextState = result.state;
    const fileOps = differences(before, nextFiles, moved);
    const recordedKeep = extension === undefined ? coreKeep : {...coreKeep, 世界扩展: extension};
    const floorRecord = {floor: nextSession.currentFloor, timestamp: nextSession.updatedAt, input, narration, keepJson: recordedKeep,
      expansions, createdFiles: fileOps.created, movedFiles: fileOps.moved, commands, applied: result.已写入, warnings, state: nextState};
    return {ok: true, files: nextFiles, fileOps, session: nextSession, state: nextState, floorRecord,
      chatLines: floorChat(nextSession, nextState, narration, input), expansions, applied: result.已写入, warnings,
      summary: summarizePlayState(nextSession, nextState, runtime.catalog)};
  } catch (error) { return fromError('worldbook', error); }
}

export function rollbackPlaySession({files, session, floors, targetFloor, chatLines = [], nowIso}) {
  if (!Number.isInteger(targetFloor) || targetFloor < 0 || targetFloor >= session.currentFloor) {
    return failure('undo', [`目标轮次须为 0 至 ${session.currentFloor - 1} 的整数`]);
  }
  try {
    const before = normalizeFiles(files), nextFiles = {...before};
    const byFloor = new Map(Object.values(floors).map(record => [record.floor, record]));
    const target = byFloor.get(targetFloor);
    if (!isMap(target?.state)) throw new Error(`缺少目标轮次快照：${targetFloor}`);
    const removedFloors = [], moved = [];
    for (let floor = session.currentFloor; floor > targetFloor; floor--) {
      const record = byFloor.get(floor);
      if (!record) throw new Error(`缺少轮次快照：${floor}`);
      for (const file of record.createdFiles ?? []) delete nextFiles[historyFile(file)];
      for (const {from, to} of [...(record.movedFiles ?? [])].reverse()) {
        const oldPath = historyFile(from), newPath = historyFile(to);
        if (!has(nextFiles, newPath) || has(nextFiles, oldPath)) throw new Error(`无法还原条目移位：${newPath}`);
        nextFiles[oldPath] = nextFiles[newPath];
        delete nextFiles[newPath];
        moved.push({from: newPath, to: oldPath});
      }
      removedFloors.push(floor);
    }
    const netMoves = moved.filter(({from, to}) => has(before, from) && has(nextFiles, to));
    const nextSession = {...session, currentFloor: targetFloor, updatedAt: timestamp(nowIso)};
    return {ok: true, files: nextFiles, fileOps: differences(before, nextFiles, netMoves), session: nextSession,
      state: jsonClone(target.state), chatLines: chatLines.filter(line => (typeof line === 'string' ? JSON.parse(line) : line).floor <= targetFloor),
      removedFloors};
  } catch (error) { return fromError('undo', error); }
}

export async function exportPlayToCanon({files, session, state, chatLines = [], options = {}}) {
  ensureClone();
  try {
    const exportedFiles = normalizeFiles(files);
    const {catalog, decl} = await compilePlayFiles(exportedFiles);
    const face = readFace(exportedFiles);
    const messages = chatLines.map(line => typeof line === 'string' ? JSON.parse(line) : line);
    const bundle = {
      root: WORLDBOOK_ROOT,
      files: Object.fromEntries(Object.entries(exportedFiles).map(([key, value]) => [`${PROJECT_ROOT}/${key}`, value])),
      planOpenings: face?.按方案, openingGreeting: face?.开场白,
    };
    const patch = await buildContinuationPatch({catalog, decl, bundle, state, messages, options: {...options,
      adoptCustomPlayer: options.adoptCustomPlayer ?? options.adoptPlayer ?? false,
      promoteDynamicEvents: options.promoteDynamicEvents ?? options.promoteEvents ?? false}});
    if (!patch.ok) return failure('export', patch.warnings);
    for (const key of patch.deletedFiles) delete exportedFiles[fileKey(key.slice(PROJECT_ROOT.length + 1))];
    for (const [key, value] of Object.entries(patch.filesPatch)) exportedFiles[fileKey(key.slice(PROJECT_ROOT.length + 1))] = value;
    const {planID, planOpening} = patch;
    const greeting = [planOpening.开场白, face?.开场白].find(value => isText(value) && !/<\/?命令>/u.test(value))
      ?? '故事从这里继续。';
    const opening = {...planOpening, 开场白: greeting};
    const nextFace = {
      ...(face ?? {
        卡ID: session.saveId, 卡版本: '1.0.0', 名称: session.title, 描述: '从扮演存档延续的世界书。',
        开局: {方案: planID, 玩家: opening.玩家},
        开场白: greeting, 开场命令: opening.开场命令,
      }),
      按方案: {...face?.按方案, [planID]: {...opening, 可选在场: [], 必需角色组: []}},
    };
    const faceYaml = formatAsYaml(nextFace);
    exportedFiles['卡面.yaml'] = faceYaml;
    // 成品卡只记录文件。用检查器忽略的占位文件让解包保留空的固定根。
    const paths = Object.keys(exportedFiles);
    for (const name of FIXED_ROOTS) {
      const prefix = worldbookFile(`${name}/`);
      if (!paths.some(file => file.startsWith(prefix))) exportedFiles[`${prefix}.gitkeep`] = '';
    }
    const check = await checkPlayFiles(exportedFiles, true);
    return {ok: true, files: exportedFiles, faceYaml, planID, summary: {...patch.summary, check: check.summary},
      warnings: patch.warnings};
  } catch (error) { return fromError('export', error); }
}
