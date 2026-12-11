import {ProtocolError} from './protocol.mjs';
import {dimensionKeys, resolveDomain} from './fields.mjs';
import {codepointCompare, has, isMap, list, pairs} from './utils.mjs';

export const trimNewlines = value => value.replace(/[\r\n]+$/u, '');

export function containerText(catalog, name) {
  return list(catalog.texts).filter(record => record.文件.startsWith(`${name}/`)
    && !(name === '世界概况' && record.文件.startsWith('世界概况/世界线/')))
    .sort((left, right) => codepointCompare(left.文件, right.文件))
    .map(record => trimNewlines(record.原文 ?? '')).join('\n\n');
}

export function worldOverview(catalog, worldlineID = null) {
  const shared = containerText(catalog, '世界概况');
  if (typeof worldlineID !== 'string' || !worldlineID.length) return shared;
  const prefix = `世界概况/世界线/${worldlineID}/`;
  const extra = list(catalog.texts).filter(record => record.文件.startsWith(prefix) && record.文件.split('/').length === 4)
    .sort((left, right) => codepointCompare(left.文件, right.文件))
    .map(record => trimNewlines(record.原文 ?? '')).join('\n\n');
  return [shared, extra].filter(Boolean).join('\n\n');
}

export function formatCalendar(calendar) {
  const prefix = calendar.前缀, width = calendar.年位数, months = calendar.月数;
  const days = Array.isArray(calendar.每月天数) ? calendar.每月天数 : Array(months).fill(calendar.每月天数);
  const length = days.every(value => value === days[0]) ? `每月 ${days[0]} 天` : `各月 ${days.join('、')} 天`;
  const year = `${prefix}${'Y'.repeat(width)}年`;
  return `${year}或${year}MM月DD日（年份 ${width} 位，每年 ${months} 个月，${length}）`;
}

function keyText(schema) { return schema?.引用 ? `<${schema.引用}ID>` : '<键>'; }

function valueText(schema, decl) {
  if (schema?.取值) return schema.取值 === '纪年' ? formatCalendar(decl.calendar) : resolveDomain(schema.取值, decl).join(' / ');
  if (schema?.引用) return `<${schema.引用}ID>`;
  if (schema?.数值) return `${schema.数值[0]} 至 ${schema.数值[1]} 的整数`;
  if (schema?.集合) return valueText(schema.集合, decl);
  if (schema?.子字段) return `值为 {${pairs(schema.子字段).map(([name, child]) => `${name}: ${valueText(child, decl)}`).join(', ')}}`;
  return '文本';
}

export function writableFields(decl, {compactEquipment = false} = {}) {
  const lines = [];
  const append = (path, operation, values) => lines.push(`${path}：${operation}；${values}`);
  function visit(path, schema, mapped = false) {
    if (schema?.子字段 && !mapped) for (const [name, child] of pairs(schema.子字段)) visit(`${path}.${name}`, child);
    else if (schema?.映射) visit(`${path}.${keyText(schema.映射.键)}`, schema.映射.值, true);
    else append(path, schema?.数值 ? '增加、减少' : schema?.集合 ? '新增、移除' : mapped ? '设定、新增、移除' : '设定', valueText(schema, decl));
  }
  for (const [name, values] of pairs(decl.marks)) append(`世界.剧情标记.${name}`, '设定', values.join(' / '));
  for (const [name, schema] of pairs(decl.variables?.世界)) visit(`世界.${name}`, schema);
  for (const [name, schema] of pairs(decl.variables?.角色)) visit(`角色.<角色组ID>.${name}`, schema);
  for (const [name, dimension] of pairs(decl.ability?.维度)) {
    const root = `角色.<角色组ID>.${name}`;
    if (dimension.类型 === '集合') {
      const member = dimension.成员;
      let values = isMap(member) && member.条目库 ? `<${member.条目库}ID>` : member === '文本' ? '文本' : valueText(member, decl);
      if (member?.条件) values += `（${pairs(member.条件).map(([key, value]) => `${key}为 ${value}`).join('、')}）`;
      append(root, '新增、移除', values);
    } else {
      const mapped = dimension.类型 === '等级映射';
      append(mapped ? `${root}.<键>` : root, '提升、设定、移除', resolveDomain(`等级.${dimension.等级}`, decl).join(' / ')
        + (mapped ? `；键为 ${dimensionKeys(dimension).join(' / ')}` : ''));
    }
  }
  if (has(decl.libraries, '装备')) {
    const statuses = resolveDomain('词表.装备状态', decl).join(' / ');
    append('角色.<角色组ID>.装备.<装备ID>', '新增、设定、移除', compactEquipment
      ? `状态为 ${statuses}，写作“状态/位置”（例如“完好/随身”）`
      : `值为 {状态: ${statuses}, 位置: 文本}`);
  }
  return lines.join('\n');
}

export function locationList(catalog) {
  const entries = list(catalog.entries?.地点), lines = [], visited = new Set();
  function visit(parent, depth) {
    for (const entry of entries.filter(item => (item.上级 ?? null) === parent).sort((a, b) => codepointCompare(a.id, b.id))) {
      if (visited.has(entry.id)) continue;
      visited.add(entry.id);
      lines.push(`${'  '.repeat(depth)}${entry.id}（${entry.内容?.类型}）`);
      visit(entry.id, depth + 1);
    }
  }
  visit(null, 0);
  return lines.join('\n') || '无';
}

function timeLoopSection(timeLoop, {bookkeeping = false} = {}) {
  const subjects = list(timeLoop.回溯主体).join('、') || '无';
  const retained = list(timeLoop.跨周目保留字段);
  const retainedText = retained.length ? retained.join('、') : '无';
  if (bookkeeping === true) {
    return [
      '## 时间回溯',
      '',
      '本卡已启用时间回溯。',
      `- 回溯主体：${subjects}`,
      `- 跨周目保留字段：${retainedText}`,
      '- 叙事指引：当有效回溯主体（无论为 NPC 还是玩家扮演）在剧情中遭遇致命绝境、明确死亡或触发本卡回溯条件时，果断写出触发瞬间并切回当前回溯锚点重开，切勿因角色由玩家扮演而强行免死救场，亦勿对 NPC 回溯主体或旁人强行安排越界脱困或替死；后台系统将自动回滚状态、继承跨周目保留字段并记录本轮私密记忆。',
      '- 锚点规则：<回溯锚点> 仅用于叙事者在触发回溯时承接回退场景；回溯发生前，包括回溯主体在内的所有角色均不知晓锚点位置或是否已前移，严禁在正文中提前提及或暗示。',
      '- 记忆隔离规则：<回溯记忆> 中的内容仅为对应回溯主体单方面保留的失败周目私密记忆；其余角色仅依当前客观时间轴认知，绝不提前知情，不得借其他角色之口提及或猜中。',
    ].join('\n');
  }
  const strategy = timeLoop.存档点策略 ?? '单向不可逆前移';
  const strategyNote = strategy === '单向不可逆前移'
    ? '新存档点时间不得早于当前存档点时间。'
    : '可在任意合法时间重新锚定存档点。';
  return [
    '## 时间回溯',
    '',
    '本卡已启用时间回溯。',
    `- 回溯主体：${subjects}`,
    `- 存档点策略：${strategy}（${strategyNote}）`,
    `- 跨周目保留字段：${retainedText}`,
    '- 设立存档点：{名称, 说明}（说明可选）：将当前世界、角色、事件与待定项存为当前存档点。',
    '- 触发回溯：{摘要, 主体, 保留变化}（主体与保留变化可选）：将世界、角色、事件与待定项恢复至当前存档点，自动继承跨周目保留字段，仅允许在保留变化中修改跨周目保留字段白名单内路径，并向私密记忆追加本轮失败周目摘要。',
    '- 记忆隔离规则：<回溯记忆> 中的内容仅为对应回溯主体单方面保留的失败周目私密记忆；其余角色仅依当前客观时间轴认知，绝不提前知情，不得借其他角色之口提及或猜中。',
  ].join('\n');
}

export function protocolText({catalog, decl, templates, bookkeeping = false}) {
  const values = {'纪年格式': formatCalendar(decl.calendar), '单次增减上限': decl.variables.单次增减上限,
    '可写字段': writableFields(decl), '地点列表': locationList(catalog), '本卡扮演准则': containerText(catalog, '扮演准则') || '无'};
  const base = ['变量更新规则', '角色通用约束', '扮演准则'].map(name => {
    if (typeof templates?.[name] !== 'string') throw new ProtocolError('协议.参数', `缺少模板“${name}”`);
    return trimNewlines(templates[name]).replace(/\{\{([^{}]*)\}\}/gu, (match, key) => {
      if (!has(values, key)) throw new ProtocolError('模板.占位符', `未知模板占位符“${key}”`);
      return String(values[key]);
    });
  }).join('\n\n');
  return decl?.timeLoop?.启用 === true ? `${base}\n\n${timeLoopSection(decl.timeLoop, {bookkeeping: bookkeeping === true})}` : base;
}
