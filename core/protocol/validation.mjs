import {checkField, resolveDomain} from '../fields.mjs';
import {checkPendingPath} from '../changes.mjs';
import {valueProblem, valueText} from '../values.mjs';
import {DEBUT_PREFIX, FORESHADOW_DUE_WINDOW_DAYS, FORESHADOW_LIMIT, FORESHADOW_OPS, PROFILE_FIELDS, ROLE_LIFE_STATES, TIME_LOOP_DEFAULT_LIMITS} from '../contract.mjs';
import {isValidId} from '../ids.mjs';
import {codepointCompare, has, isMap, isText, texts, list, pairs} from '../utils.mjs';
import {clone, getOwn, own, setOwn} from './changes.mjs';

const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const COMMON_PLAYER_KEYS = ['自定义装备', '自定义技能', '额外技能', '移除技能'];
const ROLEPLAY_PLAYER_KEYS = ['模式', '扮演角色组', ...COMMON_PLAYER_KEYS, '能力覆写', '移除能力', '额外装备', '移除装备'];
const CUSTOM_PLAYER_KEYS = ['模式', '档案', '初始能力', '初始装备', ...COMMON_PLAYER_KEYS];
const get = (value, key) => has(value, key) ? value[key] : undefined;

export function createStateValidator({catalog, decl, calendar, groups, events, chains, locations, fail, abilityValid}) {
  const enabled = (state, id) => groups.has(id) && get(state.开局.角色组, id)?.启用 === true;
  const worldlines = new Set(list(catalog.worldlines).map(worldline => worldline.id));
  function keys(value, allowed, label) {
    if (!isMap(value) || Object.keys(value).some(key => !allowed.includes(key))) fail('协议.参数', `${label}须为合法映射`);
  }
  function location(value, allowUnknown = false) {
    keys(value, ['地标', '场景'], '当前地点');
    if ((!locations.has(value.地标) && !(allowUnknown && isText(value.地标))) || !isText(value.场景)) fail('协议.参数', '当前地点须含已声明地标与场景文本');
  }
  function variable(value, schema, label, state) {
    if (schema.映射) {
      if (!isMap(value)) fail('协议.参数', `${label}须为映射`);
      for (const [key, item] of pairs(value)) {
        if (RESERVED_KEYS.has(key)) fail('协议.参数', `${label}含保留映射键`);
        const playerKey = key === '玩家' && schema.映射.键?.引用 === '角色组' && state.开局.玩家.模式 === '自建';
        if (!playerKey && checkField(key, schema.映射.键, {catalog, decl}).some(issue => issue.级别 === '错误'))
          fail('协议.参数', `${label}的映射键不合法：${key}`);
        variable(item, schema.映射.值, `${label}.${key}`, state);
      }
    } else if (schema.子字段) {
      keys(value, Object.keys(schema.子字段), label);
      for (const [key, item] of pairs(value)) variable(item, schema.子字段[key], `${label}.${key}`, state);
    } else if (checkField(value, schema, {catalog, decl, allowEmpty: true, allowPlayer: state.开局.玩家.模式 === '自建'}).some(issue => issue.级别 === '错误'))
      fail('协议.参数', `本局字段取值不合法：${label}`);
  }
  function validateEquipmentList(items, label, code) {
    if (!Array.isArray(items) || !items.length) fail(code, `${label}须为非空列表`);
    const seen = new Set(), equipStates = resolveDomain('词表.装备状态', decl);
    for (const item of items) {
      if (!isMap(item) || Object.keys(item).some(key => !['装备ID', '状态', '位置'].includes(key)))
        fail(code, `${label}项须只含装备ID、状态、位置`);
      if (!isText(item.装备ID) || !catalog.entries?.装备?.some(entry => entry.id === item.装备ID))
        fail(code, `${label}不存在：${String(item.装备ID)}`);
      if (seen.has(item.装备ID)) fail(code, `${label}重复：${item.装备ID}`);
      seen.add(item.装备ID);
      if (!equipStates.includes(item.状态) || !isText(item.位置))
        fail(code, `${label}状态或位置不合法：${item.装备ID}`);
    }
    return seen;
  }
  function validateAbilityMap(mapValue, label, code) {
    if (!isMap(mapValue) || !Object.keys(mapValue).length) fail(code, `${label}须为非空维度映射`);
    for (const [name, initial] of pairs(mapValue)) {
      const dimension = get(decl.ability?.维度, name);
      if (!isMap(dimension)) fail(code, `${label}含未声明维度：${name}`);
      if (dimension.类型 === '等级映射' && (!isMap(initial) || !Object.keys(initial).length))
        fail(code, `${label}等级映射不能为空：${name}`);
      if (!abilityValid(initial, dimension)) fail(code, `${label}取值不合法：${name}`);
    }
  }
  function validateCommonPlayer(value, code) {
    const equipStates = resolveDomain('词表.装备状态', decl);
    if (has(value, '自定义装备')) {
      if (!Array.isArray(value.自定义装备) || !value.自定义装备.length)
        fail(code, '自定义装备须为非空列表');
      const seen = new Set();
      for (const item of value.自定义装备) {
        if (!isMap(item) || Object.keys(item).some(key => !['名称', '说明', '状态', '位置'].includes(key)))
          fail(code, '自定义装备项须只含名称、说明、状态、位置');
        if (!isText(item.名称) || !isValidId(item.名称) || item.名称.includes('.') || RESERVED_KEYS.has(item.名称))
          fail(code, `自定义装备名称不合法：${String(item.名称)}`);
        if (catalog.entries?.装备?.some(entry => entry.id === item.名称))
          fail(code, `自定义装备与世界书装备重名：${item.名称}`);
        if (seen.has(item.名称)) fail(code, `自定义装备名称重复：${item.名称}`);
        seen.add(item.名称);
        if (!isText(item.说明) || !equipStates.includes(item.状态) || !isText(item.位置))
          fail(code, `自定义装备说明、状态或位置不合法：${item.名称}`);
      }
    }
    if (has(value, '自定义技能')) {
      if (!Array.isArray(value.自定义技能) || !value.自定义技能.length)
        fail(code, '自定义技能须为非空列表');
      const seen = new Set();
      for (const item of value.自定义技能) {
        if (!isMap(item) || Object.keys(item).some(key => !['名称', '说明', '限制'].includes(key)))
          fail(code, '自定义技能项须只含名称、说明、限制');
        if (!isText(item.名称) || !isText(item.说明))
          fail(code, '自定义技能名称与说明须为非空文本');
        if (has(item, '限制') && !isText(item.限制))
          fail(code, `自定义技能限制须为非空文本：${item.名称}`);
        if (seen.has(item.名称)) fail(code, `自定义技能名称重复：${item.名称}`);
        seen.add(item.名称);
      }
    }
    const hasSkillLib = has(decl.libraries, '技能') || list(catalog.entries?.技能).length > 0;
    const skillIDs = new Set(list(catalog.entries?.技能).map(entry => entry.id));
    if (has(value, '额外技能')) {
      if (!hasSkillLib) fail(code, '当前世界书未声明技能条目库，不能填写额外技能');
      if (!texts(value.额外技能)) fail(code, '额外技能须为非空无重复文本列表');
      for (const id of value.额外技能) if (!skillIDs.has(id)) fail(code, `额外技能不存在：${id}`);
    }
    if (has(value, '移除技能')) {
      if (!hasSkillLib) fail(code, '当前世界书未声明技能条目库，不能填写移除技能');
      if (!texts(value.移除技能)) fail(code, '移除技能须为非空无重复文本列表');
      for (const id of value.移除技能) if (!skillIDs.has(id)) fail(code, `移除技能不存在：${id}`);
    }
    if (has(value, '额外技能') && has(value, '移除技能')) {
      const removed = new Set(value.移除技能);
      for (const id of value.额外技能) if (removed.has(id)) fail(code, `额外技能与移除技能重叠：${id}`);
    }
  }
  function player(value, state, code = '协议.参数') {
    if (!isMap(value) || !['扮演', '自建'].includes(value.模式)) fail(code, '玩家模式不合法');
    if (value.模式 === '扮演') {
      if (Object.keys(value).some(key => !ROLEPLAY_PLAYER_KEYS.includes(key)) || !enabled(state, value.扮演角色组))
        fail(code, '扮演角色组不存在或未启用');
      validateCommonPlayer(value, code);
      if (has(value, '能力覆写')) validateAbilityMap(value.能力覆写, '扮演能力覆写', code);
      if (has(value, '移除能力')) {
        if (!texts(value.移除能力)) fail(code, '移除能力须为非空无重复字段路径列表');
        for (const field of value.移除能力) {
          const [name, key, ...tail] = field.split('.');
          const dimension = get(decl.ability?.维度, name);
          if (!dimension || tail.length || (dimension.类型 === '等级映射'
            ? !resolveDomain(`能力.${name}`, decl).includes(key) : key !== undefined))
            fail(code, `移除能力含未知字段：${field}`);
          if (has(value, '能力覆写') && isMap(value.能力覆写)) {
            const conflict = dimension.类型 === '等级映射'
              ? isMap(get(value.能力覆写, name)) && has(value.能力覆写[name], key)
              : has(value.能力覆写, name);
            if (conflict) fail(code, `移除能力与能力覆写冲突：${field}`);
          }
        }
      }
      const extraEquipIDs = has(value, '额外装备') ? validateEquipmentList(value.额外装备, '扮演额外装备', code) : new Set();
      if (has(value, '移除装备')) {
        if (!texts(value.移除装备)) fail(code, '移除装备须为非空无重复装备ID列表');
        for (const id of value.移除装备) {
          if (!catalog.entries?.装备?.some(entry => entry.id === id)) fail(code, `移除装备不存在：${id}`);
          if (extraEquipIDs.has(id)) fail(code, `额外装备与移除装备重叠：${id}`);
        }
      }
    } else {
      const fields = Object.fromEntries(Object.entries(PROFILE_FIELDS.基本信息).filter(([key]) => key !== '能力特征'));
      if (Object.keys(value).some(key => !CUSTOM_PLAYER_KEYS.includes(key)) || !isMap(value.档案)
        || Object.keys(value.档案).some(key => !has(fields, key))) fail(code, '自建玩家档案字段不合法');
      for (const [key, item] of pairs(value.档案)) {
        if (checkField(item, fields[key], {catalog, decl}).some(issue => issue.级别 === '错误'))
          fail(code, `自建玩家档案取值不合法：${key}`);
      }
      if (has(value, '初始能力')) validateAbilityMap(value.初始能力, '自建玩家初始能力', code);
      if (has(value, '初始装备')) validateEquipmentList(value.初始装备, '自建玩家初始装备', code);
      validateCommonPlayer(value, code);
    }
  }
  function serializable(value, code = '协议.参数') {
    const problem = valueProblem(value);
    if (problem) fail(code, problem === 'cycle' ? valueText.cycle : valueText.type);
  }
  function validateTimeLoop(value, state, options) {
    keys(value, ['当前存档点', '累计回溯次数', '私密记忆'], '时间回溯');
    for (const key of ['当前存档点', '累计回溯次数', '私密记忆']) {
      if (!has(value, key)) fail('协议.参数', `时间回溯缺少“${key}”`);
    }
    const checkpoint = value.当前存档点;
    keys(checkpoint, ['名称', '说明', '时间', '地点', '轮次', '世界', '角色', '事件', '待定项', '动态伏笔'], '当前存档点');
    for (const key of ['名称', '时间', '轮次', '世界', '角色', '事件', '待定项']) {
      if (!has(checkpoint, key)) fail('协议.参数', `当前存档点缺少“${key}”`);
    }
    if (!isText(checkpoint.名称)) fail('协议.参数', '当前存档点名称须为非空文本');
    if (has(checkpoint, '说明') && !isText(checkpoint.说明)) fail('协议.参数', '当前存档点说明须为非空文本');
    if (!calendar.time(checkpoint.时间)) fail('协议.参数', '当前存档点时间不合法');
    if (has(checkpoint, '地点')) location(checkpoint.地点, options.allowUnknownLocation === true);
    if (!Number.isSafeInteger(checkpoint.轮次) || checkpoint.轮次 < 0) fail('协议.参数', '当前存档点轮次须为非负整数');
    validate({
      世界: checkpoint.世界, 开局: state.开局, 角色: checkpoint.角色, 事件: checkpoint.事件, 待定项: checkpoint.待定项,
      ...(has(checkpoint, '动态伏笔') ? {动态伏笔: checkpoint.动态伏笔} : {}),
    }, true, {...options, skipTimeLoop: true});
    if (!Number.isSafeInteger(value.累计回溯次数) || value.累计回溯次数 < 0) fail('协议.参数', '累计回溯次数须为非负整数');
    if (!Array.isArray(value.私密记忆)) fail('协议.参数', '私密记忆须为列表');
    for (const item of value.私密记忆) {
      keys(item, ['轮次', '回溯前时间', '主体', '摘要'], '私密记忆项');
      for (const key of ['轮次', '回溯前时间', '主体', '摘要']) {
        if (!has(item, key)) fail('协议.参数', `私密记忆项缺少“${key}”`);
      }
      if (!Number.isSafeInteger(item.轮次) || item.轮次 < 1) fail('协议.参数', '私密记忆轮次须为正整数');
      if (!calendar.time(item.回溯前时间)) fail('协议.参数', '私密记忆回溯前时间不合法');
      if (!isText(item.主体) || !isText(item.摘要)) fail('协议.参数', '私密记忆主体与摘要须为非空文本');
    }
  }
  function validate(state, requireSealed = false, options = {}) {
    if (!isMap(state)) fail('协议.参数', '本局变量须为映射');
    serializable(state);
    if (has(state, '开局') && !isMap(state.开局)) fail('协议.参数', '开局须为映射');
    if (has(state.开局, '已封卷') && typeof state.开局.已封卷 !== 'boolean') fail('协议.参数', '已封卷须为布尔');
    if (state.开局?.已封卷 !== true) {
      if (requireSealed) fail('协议.未封卷', '写入前须先封卷');
      return;
    }
    const allowTimeLoop = decl.timeLoop?.启用 === true && options.skipTimeLoop !== true;
    keys(state, allowTimeLoop ? ['世界', '开局', '角色', '事件', '待定项', '动态伏笔', '时间回溯']
      : ['世界', '开局', '角色', '事件', '待定项', '动态伏笔'], '本局变量');
    keys(state.世界, ['当前时间', '当前地点', '剧情标记', ...Object.keys(decl.variables.世界)], '世界');
    if (has(state.世界, '当前时间') && !calendar.time(state.世界.当前时间)) fail('协议.参数', '当前时间不合法');
    if (requireSealed && !calendar.time(state.世界.当前时间)) fail('协议.参数', '写入须有当前时间');
    if (has(state.世界, '当前地点')) location(state.世界.当前地点, options.allowUnknownLocation === true);
    keys(state.世界.剧情标记, Object.keys(decl.marks), '剧情标记');
    for (const [key, value] of pairs(state.世界.剧情标记)) if (!decl.marks[key].includes(value)) fail('协议.参数', `剧情标记取值不合法：${key}`);
    for (const [key, value] of pairs(state.世界)) if (has(decl.variables.世界, key)) variable(value, decl.variables.世界[key], `世界.${key}`, state);
    keys(state.开局, ['世界线', '开局时间', '已封卷', '历史选择', '方案', '角色组', '玩家'], '开局');
    if (worldlines.size > 0) {
      if (!isText(state.开局.世界线) || !worldlines.has(state.开局.世界线)) fail('协议.参数', '开局世界线缺失或不存在');
    } else if (has(state.开局, '世界线')) {
      fail('协议.参数', '当前世界书未声明世界线');
    }
    if (!calendar.time(state.开局.开局时间)) fail('协议.参数', '开局时间不合法');
    if (!isMap(state.开局.角色组) || Object.keys(state.开局.角色组).length !== groups.size) fail('协议.参数', '开局须记录全部角色组');
    for (const [id, choice] of pairs(state.开局.角色组)) {
      keys(choice, ['启用', '版本ID'], `开局角色组“${id}”`);
      if (!groups.has(id) || typeof choice.启用 !== 'boolean' || !groups.get(id).版本清单.includes(choice.版本ID))
        fail('协议.参数', `开局角色组或版本不合法：${id}`);
    }
    player(state.开局.玩家, state);
    if (!isMap(state.开局.历史选择)) fail('协议.参数', '历史选择须为映射');
    for (const [id, branch] of pairs(state.开局.历史选择)) if (!events.has(id)
      || (branch !== '未发生' && !list(events.get(id).内容?.分支).some(item => item.分支ID === branch))) fail('协议.参数', `历史选择不合法：${id}`);
    if (has(state.开局, '方案') && !catalog.openingPlans.some(plan => plan.id === state.开局.方案)) fail('协议.参数', '开局方案不存在');
    const customEquipments = new Set(list(state.开局.玩家?.自定义装备).map(item => item.名称));
    if (!isMap(state.角色)) fail('协议.参数', '角色须为映射');
    for (const [id, run] of pairs(state.角色)) {
      if (id !== '玩家' && !enabled(state, id)) fail('协议.参数', `本局角色未启用：${id}`);
      if (id === '玩家' && state.开局.玩家.模式 !== '自建') fail('协议.参数', '扮演模式不能保存玩家角色');
      keys(run, ['在场', '所在', '装备', '能力移除记录', '已初始化', '存亡', '体貌变化', ...Object.keys(decl.ability.维度), ...Object.keys(decl.variables.角色)], `角色“${id}”`);
      if (has(run, '在场') && typeof run.在场 !== 'boolean') fail('协议.参数', '在场须为布尔');
      if (has(run, '所在') && !locations.has(run.所在)) fail('协议.参数', '所在须为地点ID');
      if (has(run, '已初始化') && typeof run.已初始化 !== 'boolean') fail('协议.参数', '已初始化须为布尔');
      if (has(run, '存亡') && !ROLE_LIFE_STATES.includes(run.存亡)) fail('协议.参数', '存亡取值不合法');
      if (has(run, '体貌变化') && (!Array.isArray(run.体貌变化) || new Set(run.体貌变化).size !== run.体貌变化.length
        || run.体貌变化.some(item => !isText(item)))) fail('协议.参数', '体貌变化须为无重复非空文本列表');
      if (has(run, '能力移除记录')) {
        if (!Array.isArray(run.能力移除记录) || new Set(run.能力移除记录).size !== run.能力移除记录.length)
          fail('协议.参数', '能力移除记录须为无重复字段路径列表');
        for (const field of run.能力移除记录) {
          const [name, key, ...tail] = typeof field === 'string' ? field.split('.') : [];
          const dimension = get(decl.ability.维度, name);
          if (!dimension || tail.length || (dimension.类型 === '等级映射'
            ? !resolveDomain(`能力.${name}`, decl).includes(key) : key !== undefined)) fail('协议.参数', '能力移除记录含未知字段');
        }
      }
      if (has(run, '装备')) {
        if (!isMap(run.装备)) fail('协议.参数', '装备须为映射');
        for (const [equipmentID, item] of pairs(run.装备)) {
          keys(item, ['状态', '位置'], '装备');
          if ((!catalog.entries.装备?.some(entry => entry.id === equipmentID) && !customEquipments.has(equipmentID))
            || !resolveDomain('词表.装备状态', decl).includes(item.状态)
            || !isText(item.位置)) fail('协议.参数', '本局装备不合法');
        }
      }
      for (const [name, dimension] of pairs(decl.ability.维度)) if (has(run, name) && !abilityValid(run[name], dimension))
        fail('协议.能力取值', `本局能力取值不合法：${id}.${name}`);
      for (const [key, value] of pairs(run)) if (has(decl.variables.角色, key)) variable(value, decl.variables.角色[key], `角色.${id}.${key}`, state);
    }
    if (!isMap(state.事件)) fail('协议.参数', '事件须为映射');
    for (const [id, record] of pairs(state.事件)) {
      keys(record, ['状态', '分支', '实际时间', '实际参与者', '摘要', '结束事件串', '地点', '关键词', '显示标题'], `事件“${id}”`);
      if (!isText(id) || ![1, 2].includes(record.状态)) fail('协议.参数', '事件ID或状态不合法');
      if (!events.has(id)) {
        if (id.startsWith(DEBUT_PREFIX)) {
          if (!groups.has(id.slice(DEBUT_PREFIX.length))) fail('协议.参数', '首次登场记录引用未知角色组');
        } else if (!isValidId(id)) fail('协议.参数', '动态事件ID不合法');
      }
      const isDynamic = !events.has(id) && !id.startsWith(DEBUT_PREFIX);
      if (has(record, '地点') && (!isDynamic || !isText(record.地点))) fail('协议.参数', `事件地点不合法：${id}`);
      if (has(record, '关键词') && (!isDynamic || !texts(record.关键词) || record.关键词.length > 3))
        fail('协议.参数', `事件关键词不合法：${id}`);
      if (has(record, '显示标题') && (!events.has(id) || record.状态 !== 1 || !isText(record.显示标题)))
        fail('协议.参数', `事件显示标题不合法：${id}`);
      if (record.状态 !== 1) continue;
      if (!isText(record.分支) || !calendar.time(record.实际时间) || !Array.isArray(record.实际参与者)) fail('协议.参数', '确认记录不完整');
      if (events.has(id)) {
        if (!list(events.get(id).内容?.分支).some(item => item.分支ID === record.分支)) fail('协议.参数', `确认记录分支不存在：${id}`);
      } else if (id.startsWith(DEBUT_PREFIX)) {
        if (!groups.has(id.slice(DEBUT_PREFIX.length)) || record.分支 !== '初始化') fail('协议.参数', '首次登场记录不合法');
      } else if (!isValidId(id) || !isText(record.摘要) || record.分支 !== '完成') fail('协议.参数', '动态事件记录不合法');
      for (const participant of record.实际参与者) if (participant === '玩家'
        ? state.开局.玩家.模式 !== '自建' : !groups.has(participant)) fail('协议.参数', '确认记录含未知参与者');
      if (has(record, '结束事件串') && !chains.has(record.结束事件串)) fail('协议.参数', '确认记录含未知事件串');
    }
    if (!Array.isArray(state.待定项)) fail('协议.参数', '待定项须为列表');
    for (const item of state.待定项) {
      keys(item, ['字段路径', '候选值', '事件ID', '说明'], '待定项');
      if (!isText(item.字段路径) || !has(item, '候选值') || !isText(item.事件ID) || !isText(item.说明)) fail('协议.参数', '待定项缺少必填字段');
      if (checkPendingPath(item.字段路径, {decl, catalog, customEquipments}).length) fail('协议.参数', '待定项的字段路径不合法');
      if (!Array.isArray(item.候选值) || !item.候选值.length) fail('协议.参数', '待定项的候选值须为非空列表');
      serializable(item.候选值);
      if (get(state.事件, item.事件ID)?.状态 !== 1) fail('协议.参数', `待定项须引用已确认事件：${item.事件ID}`);
    }
    if (has(state, '动态伏笔')) {
      if (!Array.isArray(state.动态伏笔) || !state.动态伏笔.length || state.动态伏笔.length > FORESHADOW_LIMIT)
        fail('协议.参数', `动态伏笔须为 1 至 ${FORESHADOW_LIMIT} 条的列表`);
      const seen = new Set();
      for (const item of state.动态伏笔) {
        keys(item, ['伏笔ID', '内容', '创建时间', '更新时间', '相关角色', '相关地点', '预计时间'], '动态伏笔项');
        if (!isText(item.伏笔ID) || !isValidId(item.伏笔ID)) fail('协议.参数', '动态伏笔ID不合法');
        if (seen.has(item.伏笔ID)) fail('协议.参数', `动态伏笔ID重复：${item.伏笔ID}`);
        seen.add(item.伏笔ID);
        if (!isText(item.内容)) fail('协议.参数', `动态伏笔内容须为非空文本：${item.伏笔ID}`);
        if (!calendar.time(item.创建时间) || !calendar.time(item.更新时间))
          fail('协议.参数', `动态伏笔时间不合法：${item.伏笔ID}`);
        if (has(item, '相关角色')) {
          if (!texts(item.相关角色)) fail('协议.参数', `动态伏笔相关角色须为非空无重复文本列表：${item.伏笔ID}`);
          if (state.开局.玩家.模式 === '扮演' && item.相关角色.includes('玩家'))
            fail('协议.参数', `扮演模式动态伏笔相关角色不能包含“玩家”：${item.伏笔ID}`);
        }
        if (has(item, '相关地点') && !texts(item.相关地点))
          fail('协议.参数', `动态伏笔相关地点须为非空无重复文本列表：${item.伏笔ID}`);
        if (has(item, '预计时间') && !calendar.time(item.预计时间))
          fail('协议.参数', `动态伏笔预计时间不合法：${item.伏笔ID}`);
      }
    }
    if (allowTimeLoop && has(state, '时间回溯')) validateTimeLoop(state.时间回溯, state, options);
  }
  return {validate, player, location, serializable};
}

function readOwnPath(root, parts) {
  let current = root;
  for (const part of parts) {
    if (!isMap(current) || !own(current, part)) return {found: false, value: undefined};
    current = getOwn(current, part);
  }
  return current === undefined ? {found: false, value: undefined} : {found: true, value: current};
}

function writeOwnPath(root, parts, value) {
  let parent = root;
  for (const part of parts.slice(0, -1)) {
    if (!isMap(getOwn(parent, part))) setOwn(parent, part, {});
    parent = getOwn(parent, part);
  }
  setOwn(parent, parts.at(-1), value);
}

export function resolveTimeLoopSubjects(state, decl) {
  if (decl?.timeLoop?.启用 !== true) return [];
  const out = [];
  const player = state?.开局?.玩家;
  const isGroupEnabled = id => getOwn(state?.开局?.角色组, id)?.启用 === true;
  for (const item of list(decl.timeLoop.回溯主体)) {
    if (item === '玩家') {
      if (player?.模式 === '扮演') {
        const roleplay = player.扮演角色组;
        if (isText(roleplay) && isGroupEnabled(roleplay)) out.push(roleplay);
      } else if (player?.模式 === '自建') {
        out.push('玩家');
      }
    } else if (isText(item) && isGroupEnabled(item)) {
      out.push(item);
    }
  }
  return [...new Set(out)];
}

export function expandRetainedPaths(state, decl, subject) {
  if (decl?.timeLoop?.启用 !== true) return [];
  const out = [];
  const playerMode = state?.开局?.玩家?.模式;
  const isGroupEnabled = id => getOwn(state?.开局?.角色组, id)?.启用 === true;
  const isValidRoleTarget = id => (id === '玩家' ? playerMode === '自建' : isText(id) && isGroupEnabled(id));
  const mappingKeyActive = (schema, parts, start) => {
    let current = schema;
    for (let index = start; index < parts.length; index++) {
      if (isMap(current?.映射)) {
        const key = parts[index];
        if (current.映射.键?.引用 === '角色组' && !isValidRoleTarget(key)) return false;
        return true;
      }
      if (isMap(current?.子字段)) current = getOwn(current.子字段, parts[index]);
      else return true;
    }
    return true;
  };
  for (const template of list(decl.timeLoop.跨周目保留字段)) {
    if (!isText(template)) continue;
    const parts = template.split('.');
    if (parts[0] === '世界') {
      if (parts[1] !== '剧情标记' && has(decl.variables?.世界, parts[1])
        && !mappingKeyActive(decl.variables.世界[parts[1]], parts, 2)) continue;
      out.push(template);
    } else if (parts[0] === '角色' && parts.length >= 3) {
      const target = parts[1] === '<主体>' ? subject : parts[1];
      if (!isValidRoleTarget(target)) continue;
      const expandedParts = ['角色', target, ...parts.slice(2)];
      if (has(decl.variables?.角色, expandedParts[2])
        && !mappingKeyActive(decl.variables.角色[expandedParts[2]], expandedParts, 3)) continue;
      out.push(expandedParts.join('.'));
    }
  }
  return [...new Set(out)];
}

export function matchesRetainedPath(changePath, expandedPaths) {
  if (!isText(changePath) || !Array.isArray(expandedPaths)) return false;
  const segments = changePath.split('.');
  if (segments.some(part => !isText(part) || RESERVED_KEYS.has(part))) return false;
  return expandedPaths.some(pattern => isText(pattern)
    && (changePath === pattern || changePath.startsWith(`${pattern}.`)));
}

export function createTimeLoopTools({decl, calendar, dimensions, changeTools, checkState, writeBase, finishWrite, fail}) {
  function setCheckpoint(state, params) {
    if (decl.timeLoop?.启用 !== true) fail('协议.参数', '当前世界书未启用时间回溯');
    checkState(state, true);
    if (!isMap(params) || Object.keys(params).some(key => !['名称', '说明'].includes(key))
      || !isText(params.名称) || (has(params, '说明') && !isText(params.说明)))
      fail('协议.参数', '设立存档点参数不合法');
    const context = writeBase(state, {checked: true}), {draft} = context;
    const prev = draft.时间回溯;
    if (decl.timeLoop.存档点策略 === '单向不可逆前移' && prev?.当前存档点) {
      if (calendar.time(draft.世界.当前时间)[0] < calendar.time(prev.当前存档点.时间)[0])
        fail('协议.时间回溯', '单向不可逆策略不允许设立早于当前存档点时间的存档点');
    }
    const result = finishWrite(context);
    const prevCount = prev?.累计回溯次数 ?? 0;
    const prevMemories = list(prev?.私密记忆);
    result.state.时间回溯 = {
      当前存档点: {
        名称: params.名称,
        ...(has(params, '说明') ? {说明: params.说明} : {}),
        时间: result.state.世界.当前时间,
        ...(has(result.state.世界, '当前地点') ? {地点: clone(result.state.世界.当前地点)} : {}),
        轮次: prevCount,
        世界: clone(result.state.世界),
        角色: clone(result.state.角色),
        事件: clone(result.state.事件),
        待定项: clone(result.state.待定项),
        ...(has(result.state, '动态伏笔') ? {动态伏笔: clone(result.state.动态伏笔)} : {}),
      },
      累计回溯次数: prevCount,
      私密记忆: clone(prevMemories),
    };
    return result;
  }

  function triggerRollback(state, params) {
    if (decl.timeLoop?.启用 !== true) fail('协议.参数', '当前世界书未启用时间回溯');
    checkState(state, true);
    if (!state.时间回溯?.当前存档点) fail('协议.时间回溯', '尚未设立存档点，无法触发回溯');
    if (!isMap(params) || Object.keys(params).some(key => !['摘要', '主体', '保留变化'].includes(key))
      || !isText(params.摘要) || (has(params, '主体') && !isText(params.主体))
      || (has(params, '保留变化') && !Array.isArray(params.保留变化)))
      fail('协议.参数', '触发回溯参数不合法');
    const subjects = resolveTimeLoopSubjects(state, decl);
    let subject;
    if (!has(params, '主体')) {
      if (!subjects.length) fail('协议.时间回溯', '当前局没有已启用的有效回溯主体');
      subject = subjects[0];
    } else {
      if (!subjects.includes(params.主体)) fail('协议.参数', `回溯主体未启用或未声明：${params.主体}`);
      subject = params.主体;
    }
    const checkpoint = state.时间回溯.当前存档点;
    const draft = {
      世界: clone(checkpoint.世界),
      开局: clone(state.开局),
      角色: clone(checkpoint.角色),
      事件: clone(checkpoint.事件),
      待定项: clone(checkpoint.待定项),
      ...(has(checkpoint, '动态伏笔') ? {动态伏笔: clone(checkpoint.动态伏笔)} : {}),
    };
    const expandedPaths = expandRetainedPaths(state, decl, subject);
    for (const retainedPath of expandedPaths) {
      const parts = retainedPath.split('.');
      const found = readOwnPath(state, parts);
      if (!found.found) continue;
      const copied = clone(found.value);
      writeOwnPath(draft, parts, copied);
      if (parts[0] === '角色' && parts[2] === '装备') {
        if (parts.length === 4 && changeTools.isUniqueEquipment(parts[3])) {
          changeTools.stripUniqueFromOthers(draft, parts[3], parts[1]);
        } else if (parts.length === 3 && isMap(copied)) {
          for (const equipID of Object.keys(copied)) {
            if (changeTools.isUniqueEquipment(equipID)) changeTools.stripUniqueFromOthers(draft, equipID, parts[1]);
          }
        }
      } else if (parts[0] === '角色' && has(dimensions, parts[2])) {
        const run = getOwn(draft.角色, parts[1]);
        if (Array.isArray(run?.能力移除记录)) {
          if (parts.length === 4) {
            const rel = `${parts[2]}.${parts[3]}`;
            run.能力移除记录 = run.能力移除记录.filter(item => item !== rel);
          } else if (dimensions[parts[2]].类型 === '等级映射' && isMap(copied)) {
            const keys = new Set(Object.keys(copied).map(key => `${parts[2]}.${key}`));
            run.能力移除记录 = run.能力移除记录.filter(item => !keys.has(item));
          } else {
            run.能力移除记录 = run.能力移除记录.filter(item => item !== parts[2]);
          }
          if (!run.能力移除记录.length) delete run.能力移除记录;
        }
      }
    }
    const retainedChanges = params.保留变化 ?? [];
    for (const change of retainedChanges) {
      if (!isMap(change)) fail('协议.变化', '变化项须为映射');
      if (!isText(change.路径) || !matchesRetainedPath(change.路径, expandedPaths))
        fail('协议.时间回溯', `保留变化路径不在跨周目保留白名单内：${String(change.路径)}`);
    }
    if (retainedChanges.length) changeTools.applyChangesToState(draft, retainedChanges);
    const nextCount = state.时间回溯.累计回溯次数 + 1;
    const trimmed = [
      ...clone(list(state.时间回溯.私密记忆)),
      {轮次: nextCount, 回溯前时间: state.世界.当前时间, 主体: subject, 摘要: params.摘要},
    ];
    const maxCount = decl.timeLoop.私密记忆上限?.条数 ?? TIME_LOOP_DEFAULT_LIMITS.条数;
    const maxChars = decl.timeLoop.私密记忆上限?.字符 ?? TIME_LOOP_DEFAULT_LIMITS.字符;
    const totalChars = items => items.reduce((sum, item) => sum + [...JSON.stringify(item)].length, 0);
    while (trimmed.length > 1 && (trimmed.length > maxCount || totalChars(trimmed) > maxChars)) trimmed.shift();
    draft.时间回溯 = {
      当前存档点: clone(checkpoint),
      累计回溯次数: nextCount,
      私密记忆: trimmed,
    };
    checkState(draft, true);
    return {state: draft, 已写入: []};
  }

  return {setCheckpoint, triggerRollback};
}

export function createForeshadowTools({calendar, checkState, writeBase, finishWrite, fail}) {
  function writeForeshadowing(state, params) {
    checkState(state, true);
    const allowed = ['操作', '伏笔ID', '内容', '相关角色', '相关地点', '预计时间', '结果'];
    if (!isMap(params) || Object.keys(params).some(key => !allowed.includes(key))
      || !FORESHADOW_OPS.includes(params.操作) || !isText(params.伏笔ID) || !isValidId(params.伏笔ID))
      fail('协议.参数', '动态伏笔参数不合法');
    const context = writeBase(state, {checked: true}), {draft, writeIDs} = context;
    const id = params.伏笔ID, op = params.操作, now = draft.世界.当前时间;
    const roleplayMode = draft.开局.玩家.模式 === '扮演';
    if (op === '新增') {
      if (has(params, '结果')) fail('协议.参数', '新增动态伏笔不能携带结果');
      if (!isText(params.内容)) fail('协议.参数', '新增动态伏笔须提供非空内容');
      if (has(params, '相关角色')) {
        if (!texts(params.相关角色)) fail('协议.参数', '动态伏笔相关角色须为非空无重复文本列表');
        if (roleplayMode && params.相关角色.includes('玩家'))
          fail('协议.参数', '扮演模式动态伏笔相关角色不能包含“玩家”');
      }
      if (has(params, '相关地点') && !texts(params.相关地点))
        fail('协议.参数', '动态伏笔相关地点须为非空无重复文本列表');
      if (has(params, '预计时间') && !calendar.time(params.预计时间))
        fail('协议.参数', '动态伏笔预计时间不合法');
      if (list(draft.动态伏笔).some(item => item.伏笔ID === id))
        fail('协议.参数', `动态伏笔已存在：${id}`);
      const item = {
        伏笔ID: id,
        内容: params.内容,
        创建时间: now,
        更新时间: now,
        ...(has(params, '相关角色') ? {相关角色: [...params.相关角色]} : {}),
        ...(has(params, '相关地点') ? {相关地点: [...params.相关地点]} : {}),
        ...(has(params, '预计时间') ? {预计时间: params.预计时间} : {}),
      };
      if (!Array.isArray(draft.动态伏笔)) draft.动态伏笔 = [];
      draft.动态伏笔.push(item);
      writeIDs.push(`新增伏笔：${id}`);
      if (draft.动态伏笔.length > FORESHADOW_LIMIT) {
        const [nowStart] = calendar.time(now);
        const existing = draft.动态伏笔.slice(0, -1);
        const isProtected = entry => {
          if (!has(entry, '预计时间')) return false;
          const due = calendar.time(entry.预计时间);
          return Boolean(due && nowStart >= due[0] - FORESHADOW_DUE_WINDOW_DAYS
            && nowStart < due[1] + FORESHADOW_DUE_WINDOW_DAYS);
        };
        const nonProtected = existing.filter(entry => !isProtected(entry));
        const pool = nonProtected.length ? nonProtected : existing;
        pool.sort((a, b) => calendar.time(a.更新时间)[0] - calendar.time(b.更新时间)[0]
          || calendar.time(a.创建时间)[0] - calendar.time(b.创建时间)[0]
          || codepointCompare(a.伏笔ID, b.伏笔ID));
        const evicted = pool[0];
        draft.动态伏笔 = draft.动态伏笔.filter(entry => entry.伏笔ID !== evicted.伏笔ID);
        writeIDs.push(`自动归档伏笔：${evicted.伏笔ID}`);
      }
    } else if (op === '更新') {
      if (has(params, '结果')) fail('协议.参数', '更新动态伏笔不能携带结果');
      if (!['内容', '相关角色', '相关地点', '预计时间'].some(key => has(params, key)))
        fail('协议.参数', '更新动态伏笔须至少提供一个可更新字段');
      const target = Array.isArray(draft.动态伏笔) ? draft.动态伏笔.find(item => item.伏笔ID === id) : null;
      if (!target) fail('协议.参数', `动态伏笔不存在：${id}`);
      if (has(params, '内容')) {
        if (!isText(params.内容)) fail('协议.参数', '动态伏笔内容须为非空文本');
        target.内容 = params.内容;
      }
      if (has(params, '相关角色')) {
        if (Array.isArray(params.相关角色) && params.相关角色.length === 0) delete target.相关角色;
        else {
          if (!texts(params.相关角色)) fail('协议.参数', '动态伏笔相关角色须为非空无重复文本列表');
          if (roleplayMode && params.相关角色.includes('玩家'))
            fail('协议.参数', '扮演模式动态伏笔相关角色不能包含“玩家”');
          target.相关角色 = [...params.相关角色];
        }
      }
      if (has(params, '相关地点')) {
        if (Array.isArray(params.相关地点) && params.相关地点.length === 0) delete target.相关地点;
        else {
          if (!texts(params.相关地点)) fail('协议.参数', '动态伏笔相关地点须为非空无重复文本列表');
          target.相关地点 = [...params.相关地点];
        }
      }
      if (has(params, '预计时间')) {
        if (params.预计时间 === '') delete target.预计时间;
        else {
          if (!calendar.time(params.预计时间)) fail('协议.参数', '动态伏笔预计时间不合法');
          target.预计时间 = params.预计时间;
        }
      }
      target.更新时间 = now;
      writeIDs.push(`更新伏笔：${id}`);
    } else {
      for (const key of ['内容', '相关角色', '相关地点', '预计时间']) {
        if (has(params, key)) fail('协议.参数', `完结动态伏笔不能携带“${key}”`);
      }
      if (has(params, '结果') && !isText(params.结果)) fail('协议.参数', '完结动态伏笔结果须为非空文本');
      const index = Array.isArray(draft.动态伏笔) ? draft.动态伏笔.findIndex(item => item.伏笔ID === id) : -1;
      if (index < 0) fail('协议.参数', `动态伏笔不存在：${id}`);
      draft.动态伏笔.splice(index, 1);
      if (!draft.动态伏笔.length) delete draft.动态伏笔;
      writeIDs.push(`完结伏笔：${id}`);
    }
    const result = finishWrite(context);
    checkState(result.state, true);
    return result;
  }

  return {writeForeshadowing};
}
