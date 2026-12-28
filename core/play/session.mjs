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
import {protocolText} from '../text.mjs';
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
import {extractNormsFiles} from '../norms.mjs';
import {buildLivingExtensionRules, buildLivingExtensionSchema, expansionWriter, sentence} from './living.mjs';
import {summarizePlayState} from './cast.mjs';
import {buildPromptGuide} from './prompt-format.mjs';
import {fillBookkeeperDefaults, fillExtensionDefaults} from './normalize.mjs';
import {
  filterPlayForeshadows, formatForeshadowBookkeeperRules, matchesForeshadowText,
  sanitizeDynamicEventKeywords, sanitizeRoutedDynamicEvents, updateForeshadowMeta,
} from './foreshadow.mjs';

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
    createdFiles: [], movedFiles: [], commands, applied: [], warnings: [], state, foreshadowMeta: null};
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

function cleanBookkeeperOutput(value, schema, {roleplay, names}, catalog, state) {
  const output = pruneUnknownFields(value, schema);
  if (has(output, '在场')) {
    output.在场 = cleanRoleIDs(output.在场, id => names.has(id) ? null : id);
  }
  for (const [key, field] of [['新情况', '实际参与者'], ['动态伏笔', '相关角色']]) {
    if (!Array.isArray(output[key])) continue;
    for (const item of output[key]) {
      if (has(item, field)) item[field] = cleanRoleIDs(item[field], id => id === '玩家' ? roleplay : id);
      if (key === '新情况' && has(item, '关键词')) item.关键词 = sanitizeDynamicEventKeywords(item.关键词, catalog, state);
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

function buildDefaultOpeningCommands(protocol, catalog, state, plan) {
  const roleplay = state.开局?.玩家?.模式 === '扮演' && isText(state.开局.玩家.扮演角色组)
    ? state.开局.玩家.扮演角色组.trim()
    : null;
  const roleplayGroup = roleplay ? catalog.groups.find(g => g.id === roleplay) : null;
  const rawStartLoc = isText(plan?.内容?.开局地点)
    ? plan.内容.开局地点.trim()
    : (roleplay ? (state.角色?.[roleplay]?.所在 ?? roleplayGroup?.内容?.初始所在) : null);
  const startLoc = isText(rawStartLoc) ? rawStartLoc.trim() : null;
  if (!startLoc || !(catalog.entries?.地点 ?? []).some(item => item.id === startLoc)) {
    return [];
  }
  const commands = [];
  const profileOk = id => {
    try { return protocol.resolveProfile(state, id).结果 === '成立'; }
    catch { return false; }
  };
  if (roleplay
    && state.开局?.角色组?.[roleplay]?.启用 === true
    && state.角色?.[roleplay]?.已初始化 !== true
    && roleplayGroup?.内容?.初始化方式 !== '出场自动'
    && profileOk(roleplay)) {
    commands.push({确认初始化: {角色组ID: roleplay}});
  }
  const presentMap = {};
  for (const g of catalog.groups) {
    if (g.id === roleplay) continue;
    if (state.开局?.角色组?.[g.id]?.启用 !== true) continue;
    const life = state.角色?.[g.id]?.存亡;
    if (life === '已故' || life === '退场') continue;
    if ((state.角色?.[g.id]?.所在 ?? g.内容?.初始所在) !== startLoc) continue;
    if (!profileOk(g.id)) continue;
    if (state.角色?.[g.id]?.已初始化 !== true && g.内容?.初始化方式 !== '出场自动') {
      commands.push({确认初始化: {角色组ID: g.id}});
    }
    presentMap[g.id] = true;
  }
  commands.push({
    写场景: {
      当前地点: {地标: startLoc, 场景: startLoc},
      ...(Object.keys(presentMap).length ? {在场: presentMap} : {}),
    },
  });
  return commands;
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
    const explicitCommands = Array.isArray(byPlan?.开场命令) && byPlan.开场命令.length > 0
      ? byPlan.开场命令
      : (Array.isArray(face?.开场命令) && face.开场命令.length > 0 ? face.开场命令 : []);
    const commands = explicitCommands.length > 0
      ? adaptOpeningCommands(explicitCommands, state.开局.玩家, {
        enabledGroups: Object.fromEntries(Object.entries(state.开局.角色组).map(([id, choice]) => [id, choice.启用])),
        optionalPresent: byPlan?.可选在场 ?? face?.可选在场 ?? [],
      })
      : buildDefaultOpeningCommands(protocol, catalog, state, plan);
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

export async function buildPlayContext({files, state, session = null, recentMessages = [], input = '', templates, settings, bookkeeping = true, preferences, normsPool, normsFiles}) {
  ensureClone();
  const split = extractNormsFiles(files);
  const {catalog, decl, mount} = await compilePlayFiles(normalizeFiles(split.restFiles));
  const protocol = createProtocol({catalog, decl});
  const mergedTemplates = {...DEFAULT_PLAY_TEMPLATES, ...templates};
  if (typeof mergedTemplates.扮演准则 === 'string') mergedTemplates.扮演准则 = mergedTemplates.扮演准则.replace(/[\r\n]+$/u, '');
  if (bookkeeping) {
    mergedTemplates.变量更新规则 = [
      '# 本局', '',
      '只写故事正文。系统独立更新本局状态，数值和协议命令留给后台同步。',
      '待登记事件已经发生。候选事件随剧情自然展开。动态伏笔是按需取用的背景备忘，仅在时机契合或玩家主动触及时自然呼应。玩家专注当下互动时，让伏笔保持静置。', '',
      '## 地点', '', '{{地点列表}}',
    ].join('\n');
  }
  const router = createRouter({catalog, decl, protocol, settings: settings ?? await readSettings(PROJECT_ROOT, {...mount, decl}),
    templates: mergedTemplates, bookkeeping});
  const preferencesBlock = formatPlayPreferencesBlock(preferences, {normsPool, normsFiles: normsFiles ?? split.normsFiles}).replace(/[\r\n]+$/u, '');
  const baseProtocol = decl?.timeLoop?.启用 === true
    ? protocolText({catalog, decl: {...router.decl, timeLoop: null}, templates: mergedTemplates, bookkeeping})
    : router.text;
  const {routedState, suppressed} = filterPlayForeshadows({state, session, recentMessages, input, catalog, calendar: router.calendar});
  const priorMessages = recentMessages.map(message => typeof message === 'string' ? message : message.mes);
  const messages = input ? [...priorMessages, input] : priorMessages;
  const sanitizedState = sanitizeRoutedDynamicEvents(routedState, catalog, {
    messages: priorMessages, input, historyLimit: router.settings.经历?.条数 ?? 0,
    mentionWindow: router.settings.提及窗口 ?? 0, calendar: router.calendar,
  });
  const {context, audit} = route(router, sanitizedState, messages);
  context.协议 = decl?.timeLoop?.启用 === true
    ? `${baseProtocol}\n\n${preferencesBlock}${router.text.slice(baseProtocol.length)}`
    : `${router.text}\n\n${preferencesBlock}`;
  // 路由只认完整 ID。用本轮的主体匹配补足伏笔点名，并保留其余上下文对原始消息的路由结果。
  const impliedIds = (audit.动态伏笔?.略过 ?? []).filter(item => item.原因 === '无关联')
    .map(item => item.伏笔ID).filter(id => matchesForeshadowText(id, input, catalog));
  if (impliedIds.length) {
    const namedRouter = router.settings.提及窗口 ? router : {...router, settings: {...router.settings, 提及窗口: 1}};
    const {context: marked, audit: markedAudit} = route(namedRouter, sanitizedState,
      [...messages.slice(0, -1), [input, ...impliedIds].join('\n')]);
    if (marked.事件?.动态伏笔) (context.事件 ??= {}).动态伏笔 = marked.事件.动态伏笔;
    audit.动态伏笔 = markedAudit.动态伏笔;
  }
  if (suppressed.length) {
    audit.动态伏笔 ??= {选入: [], 略过: [], 字符: 0, 预算: {...router.settings.动态伏笔}};
    audit.动态伏笔.略过.push(...suppressed);
  }
  return {rendered: renderContext(context), audit, context};
}

export async function buildPlayBookkeeperPrompt({files, state, input = '', narration, hint = '', living = false, preferences, normsPool, normsFiles}) {
  ensureClone();
  const prefs = normalizePlayPreferences(preferences);
  const split = extractNormsFiles(files);
  const runtime = await compilePlayFiles(normalizeFiles(split.restFiles));
  const {catalog, decl} = runtime;
  const {bookkeeper} = keeperFor(runtime);
  const request = bookkeeper.request(state, {input: extractUserText(input), narration: extractStoryText(narration, {fallbackToBase: false}), hint});
  const schema = jsonClone(request.schema.value);
  // 扮演层在末尾补充伏笔专节。合并重复规则，并维持空白沙盒的记账体量。
  let system = request.prompts[0].content
    .replace('据正文记录变化，输出 JSON。', '据正文记变化，输出JSON。')
    .replace(/^- 动态伏笔：[^\n]*$/mu, line => line.includes('候选或将到预设事件')
      ? '- 候选或将到预设事件已涵盖的剧情不另建伏笔。' : '')
    .replace('\n\n- 空项', '\n- 空项')
    .replace('空项填空串或空列表。', '空项填空串/空表。')
    .replace('没有过去时间，方式填“不变”。正文写出了具体日期，或能算出日期，填“写日期”。', '未推进“不变”，可定日期“写日期”，')
    .replace('拿不准时宁早勿晚。', '宁早勿晚。')
    .replace('地标从列表选，未换留空；若同一地标内切换具体场景，地标留空或填原值，场景填短语。', '地标列表选(未换留空)，同地标换场景填短语。')
    .replace('填正文末全部在场且存活的已启用角色组 ID，排除扮演组、已故或退场者；切勿填写“玩家”或未登记名。', '正文末在场存活启用组ID，排扮演组/退场/玩家/未登记。')
    .replace('宁缺毋滥，只记有长远后果的独立事件。', '只记长远事件。')
    .replace(/新情况每项的“事件ID”与“摘要”必填且非空，事件ID须为新拟简短词组/u, '填非空新ID和摘要')
    .replace('实际参与者限已启用组（含扮演组，排除玩家）。变化按可写字段用已有ID，可为空列表。', '参与者限启用组(含扮演组,禁玩家),变化用已有ID。')
    .replace('（例如“完好/随身”）', '')
    .replace('关键词0–3个。', '词0-3个。')
    .replace('动态伏笔兑现并产生长期后果时可另记事件。', '兑现可另记。')
    .replace('思考过程、行动选项、场外平行线、吐槽留言、时间或状态装饰栏，一律忽略，只按实际发生的剧情正文记账。', '只记正文，略思考/选项/场外/吐槽/状态栏。')
    .replace('已在“近期动态事件”记录过的同一件事勿重复建新事件或复用旧事件ID。', '近期动态勿重建/复用ID。')
    .replace('年份 4 位，每年 12 个月，每月 30 天', '4位年/12月/30天')
    .replace('存续 / 已故 / 退场', '存续/已故/退场')
    .replace('（死亡/永久退场设已故/退场并离场；复活回归设存续）', '(死/退离场,复活存续)')
    .replace('（外伤、残缺、易容、变装、重塑等长期变化，恢复则移除）', '(长期,恢复移)')
    .replace('；-100 至 100 的整数', '；-100~100整数')
    .replace('陌生 / 相识 / 友好 / 信任 / 疏远', '陌生/相识/友好/信任/疏远')
    .replace('状态为 完好 / 破损 / 报废，写作“状态/位置”（例如“完好/随身”）', '完好/破损/报废，“状态/位置”')
    .replaceAll('设定、新增、移除', '设/增/移')
    .replaceAll('新增、设定、移除', '增/设/移')
    .replaceAll('新增、移除', '增/移')
    .replaceAll('增加、减少', '增/减');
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
    system += `\n\n${formatNarratorIsolationBlock(prefs.narratorPersona, {normsPool, normsFiles: normsFiles ?? split.normsFiles})}`;
  }
  system += `\n\n${formatForeshadowBookkeeperRules()}`;
  return {living, knownRoles, knownLocations: (catalog.entries.地点 ?? []).map(entry => entry.id),
    system, user: request.prompts[1].content, schema,
    promptGuide: buildPromptGuide(schema, {enabledRoles: guideRoles, hasKnownRoleList, selfBuiltPlayer: state.开局?.玩家?.模式 === '自建'})};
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
    const turnText = {input: extractUserText(input), narration: extractStoryText(narration, {fallbackToBase: false})};
    const request = bookkeeper.request(nextBase, turnText);
    const schema = request.schema.value;
    const coreKeep = cleanBookkeeperOutput(rawCoreKeep, schema, protagonist, runtime.catalog, nextBase);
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
    const failedCommands = new Set(result.失败.map(item => item.序号));
    const appliedForeshadows = commands.flatMap((command, index) =>
      command.动态伏笔 && !failedCommands.has(index + 1) ? [command.动态伏笔] : []);
    const foreshadowMeta = updateForeshadowMeta({
      ...turnText, prevMeta: session.foreshadowMeta, prevState: state, nextState, keepJson: {动态伏笔: appliedForeshadows},
      nextFloor: nextSession.currentFloor, catalog: runtime.catalog, calendar: createCalendar(runtime.decl.calendar),
    });
    if (foreshadowMeta) nextSession.foreshadowMeta = foreshadowMeta;
    else delete nextSession.foreshadowMeta;
    const floorRecord = {floor: nextSession.currentFloor, timestamp: nextSession.updatedAt, input, narration, keepJson: recordedKeep,
      expansions, createdFiles: fileOps.created, movedFiles: fileOps.moved, commands, applied: result.已写入, warnings,
      state: nextState, foreshadowMeta: foreshadowMeta ?? null};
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
    const legacyMeta = () => Object.fromEntries((target.state.动态伏笔 ?? []).flatMap(({伏笔ID: id}) => {
      const meta = has(session.foreshadowMeta, id) ? session.foreshadowMeta[id] : undefined;
      return meta && (meta.createdFloor ?? 0) <= targetFloor ? [[id, meta]] : [];
    }));
    const foreshadowMeta = has(target, 'foreshadowMeta') ? target.foreshadowMeta : legacyMeta();
    if (foreshadowMeta && Object.keys(foreshadowMeta).length) nextSession.foreshadowMeta = jsonClone(foreshadowMeta);
    else delete nextSession.foreshadowMeta;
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
