function shape({type, properties, items}) {
  switch (type) {
    case 'object': return Object.fromEntries(Object.entries(properties).map(([key, field]) => [key, shape(field)]));
    case 'array': return items.type === 'object' ? [shape(items)] : [];
    default: return '';
  }
}

export function buildPromptGuide({properties}, {enabledRoles = [], hasKnownRoleList = false, selfBuiltPlayer = false} = {}) {
  const {世界扩展: extension, ...core} = properties;
  const skeleton = shape({type: 'object', properties: core});
  const choices = [
    ['时间.方式', core.时间.properties.方式],
    [core.时间回溯 ? '变化及保留变化.操作' : '变化.操作', core.新情况.items.properties.变化.items.properties.操作],
    ['动态伏笔.操作', core.动态伏笔.items.properties.操作],
    ['时间回溯.操作', core.时间回溯?.properties.操作],
  ];
  const listRoles = !hasKnownRoleList && enabledRoles.length > 0;
  let references = '上方「本局」「地点列表」「可写字段」';
  if (hasKnownRoleList) references += '与已登记角色组';
  if (listRoles) references += '及下方「可用角色组」';
  const lines = [
    '## 输出 JSON 格式',
    '只输出一个 JSON 对象。仅填写本轮有变动的字段，无变动的字段或空列表可省略，全无变化时可输出 {}。若原在场角色全部离场，明确写 "在场":[]。',
    JSON.stringify(skeleton),
    choices.filter(([, field]) => field).map(([path, field]) => `${path}：${field.enum.join('/')}`).join('；'),
    `地标、角色组 ID 和变化路径参照${references}。`,
  ];
  if (listRoles) lines.push(`可用角色组：${enabledRoles.join('、')}`);
  if (selfBuiltPlayer) {
    lines.push('自建玩家受伤、装备、身份或知识变动记入变化路径 角色.玩家.<字段>（在场与实际参与者仍不填玩家）。');
  }
  if (extension) {
    lines.push('世界扩展为对象，以下各项为对象列表（无新增可省略）：');
    for (const [name, {items}] of Object.entries(extension.properties)) {
      const fields = name === '新增角色' ? Object.keys(items.properties) : items.required;
      const types = items.properties.类型?.enum;
      const typeHint = types?.length && types.length <= 8 ? `；类型：${types.join('/')}` : '';
      lines.push(`${name}：${fields.join('、')}${name === '新增角色' ? '（仅 id 必填）' : `（必填${typeHint}）`}`);
      for (const {if: condition, then} of items.allOf ?? []) {
        if (then.required.length) lines.push(`类型为${condition.properties.类型.const}时还须填${then.required.join('、')}`);
      }
    }
  }
  return lines.join('\n');
}
