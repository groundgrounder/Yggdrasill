import {has, isMap} from '../utils.mjs';

// 只补当前 Schema 声明且未提供的默认值。显式坏类型留给严格校验。
function fillObject(value, fields, defaults) {
  if (!isMap(value)) return;
  for (const [key, fallback] of Object.entries(defaults)) {
    if (has(fields, key) && !has(value, key)) value[key] = fallback;
  }
}

function fillChanges(changes, schema) {
  if (!Array.isArray(changes)) return;
  for (const change of changes) {
    if (change?.操作 === '移除') fillObject(change, schema.items.properties, {值: ''});
  }
}

export function fillBookkeeperDefaults(value, {properties}) {
  const loopDefaults = {名称: '', 说明: '', 摘要: '', 主体: '', 保留变化: []};
  fillObject(value, properties, {
    时间: {方式: '不变'}, 地点: {}, 在场: [], 发生的事件: [], 新情况: [], 动态伏笔: [],
    时间回溯: {操作: '无'},
  });
  fillObject(value.时间, properties.时间?.properties, {日期: '', 事件ID: ''});
  fillObject(value.地点, properties.地点?.properties, {地标: '', 场景: ''});
  fillObject(value.时间回溯, properties.时间回溯?.properties, loopDefaults);
  if (isMap(value.时间回溯) && properties.时间回溯) {
    fillChanges(value.时间回溯.保留变化, properties.时间回溯.properties.保留变化);
  }

  if (Array.isArray(value.发生的事件) && properties.发生的事件) {
    for (const event of value.发生的事件) fillObject(event, properties.发生的事件.items.properties, {显示标题: ''});
  }
  if (Array.isArray(value.新情况)) {
    const fields = properties.新情况.items.properties;
    for (const event of value.新情况) {
      fillObject(event, fields, {实际参与者: [], 关键词: [], 变化: [], 结束事件串: ''});
      if (isMap(event)) fillChanges(event.变化, fields.变化);
    }
  }
  if (Array.isArray(value.动态伏笔)) {
    const fields = properties.动态伏笔.items.properties;
    for (const clue of value.动态伏笔) {
      fillObject(clue, fields, {内容: '', 相关角色: [], 相关地点: [], 预计时间: '', 结果: ''});
    }
  }
}

export function fillExtensionDefaults(value, {properties}) {
  const defaults = Object.fromEntries(Object.entries(properties)
    .filter(([, field]) => field.type === 'array').map(([key]) => [key, []]));
  fillObject(value, properties, defaults);
}
