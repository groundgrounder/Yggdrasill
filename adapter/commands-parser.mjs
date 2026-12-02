// 关闭记账时的正文命令：提取 <命令> 块、逐条容错解析，再把合法命令交给协议执行。
// 整块解析失败时按顶层的“- ”逐条解析，一条写坏不连累同块的其它命令；全失败时命令为 null。
import {applyCommands} from '../core/commands.mjs';
import {parseYaml} from '../core/yaml.mjs';
import {bookkeepingMeta, failure} from './records.mjs';

export const COMMAND_BLOCK = /<命令>\s*\n?([\s\S]*?)<\/命令>/g;
export const stripCommands = text => text.replace(COMMAND_BLOCK, '').trim();

// 第三方社区预设只读清洗器：仅在内存中剥离常见思维链、选项与辅助块，绝不改写原消息文本或影响楼层指纹。
const HTML_COMMENT_BLOCK = /<!--[\s\S]*?-->/g;
const THINK_TAG_PATTERN = 'think|thinking|thought|cot|reasoning|think_[a-z0-9_~-]+|report_[a-z0-9_~-]+|[a-z0-9_-]+_planning[a-z0-9_~-]*';
const ORPHAN_THINK_TAG_PATTERN = 'think|thinking|thought|cot|reasoning|think_[a-z0-9_~-]+|[a-z0-9_-]+_planning[a-z0-9_~-]*';
const AUX_TAG_PATTERN = 'options|choices|advice|summary|status|progress|wlog|memory_log|affinity|parallel_line|background|tucao|danmu|comment|draft|current_event|htmlcontent|disclaimer|time|details|style|script|guifan|os|fox|fox_[a-z0-9_]+';
const PAIRED_THINK_BLOCK = new RegExp(`<(${THINK_TAG_PATTERN})(?:\\s[^>]*)?>[\\s\\S]*?<\\/\\1\\s*>`, 'gi');
const ORPHAN_THINK_CLOSE = new RegExp(`<\\/(${ORPHAN_THINK_TAG_PATTERN})\\s*>`, 'gi');
const PAIRED_STORY_NOISE_BLOCK = new RegExp(`<(${THINK_TAG_PATTERN}|${AUX_TAG_PATTERN})(?:\\s[^>]*)?>[\\s\\S]*?<\\/\\1\\s*>`, 'gi');
const SMALL_BLOCK = /<small(?:\s[^>]*)?>([\s\S]*?)<\/small\s*>/gi;
const OPTION_SMALL_HINT = /(?:1️⃣|2️⃣|选项|行动|建议|(?:^|\n)\s*1\.\s)/u;
const STORY_CONTAINER_TAG = /<\/?(?:content|game|story_scene)(?:\s[^>]*)?>/gi;
const USER_AUX_BLOCK = /<(fox_input|fox_tip|advice|preset_input|comment|style|script)(?:\s[^>]*)?>[\s\S]*?<\/\1\s*>/gi;
const ORPHAN_COMMENT_CLOSE = /<\/comment\s*>/gi;
const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function stripFixedPoint(text, pattern, maxPasses = 6) {
  let cur = text, changed = false;
  for (let pass = 0; pass < maxPasses; pass++) {
    const next = cur.replace(pattern, '');
    if (next === cur) break;
    cur = next;
    changed = true;
  }
  return {text: cur, changed};
}

export function extractStoryText(text, {fallbackToBase = true} = {}) {
  const base = stripCommands(String(text ?? ''));
  if (!base || !base.includes('<')) return base;
  let cur = base, changed = false;

  const noComments = cur.replace(HTML_COMMENT_BLOCK, '');
  if (noComments !== cur) { cur = noComments; changed = true; }

  const pairedThink = stripFixedPoint(cur, PAIRED_THINK_BLOCK, 6);
  if (pairedThink.changed) { cur = pairedThink.text; changed = true; }

  for (let pass = 0; pass < 4; pass++) {
    ORPHAN_THINK_CLOSE.lastIndex = 0;
    let cut = false, match;
    while ((match = ORPHAN_THINK_CLOSE.exec(cur)) !== null) {
      const before = cur.slice(0, match.index);
      const openRe = new RegExp(`<${escapeRegExp(match[1])}(?:\\s[^>]*)?>`, 'i');
      if (openRe.test(before)) continue;
      const after = cur.slice(match.index + match[0].length);
      if (!after.trim() && fallbackToBase) continue;
      cur = after;
      changed = true;
      cut = true;
      break;
    }
    if (!cut) break;
  }

  const pairedNoise = stripFixedPoint(cur, PAIRED_STORY_NOISE_BLOCK, 6);
  if (pairedNoise.changed) { cur = pairedNoise.text; changed = true; }

  const noOrphanComment = cur.replace(ORPHAN_COMMENT_CLOSE, '');
  if (noOrphanComment !== cur) { cur = noOrphanComment; changed = true; }

  const noOptionSmall = cur.replace(SMALL_BLOCK, (full, inner) => {
    if (OPTION_SMALL_HINT.test(inner)) {
      changed = true;
      return '';
    }
    return full;
  });
  cur = noOptionSmall;

  const unwrapped = cur.replace(STORY_CONTAINER_TAG, '');
  if (unwrapped !== cur) { cur = unwrapped; changed = true; }

  if (!changed) return base;
  const cleaned = cur.replace(/(?:\r?\n[ \t]*){3,}/g, '\n\n').trim();
  return fallbackToBase ? (cleaned || base) : cleaned;
}

export function extractUserText(text) {
  const base = stripCommands(String(text ?? ''));
  if (!base || !base.includes('<')) return base;
  let cur = base, changed = false;

  const noComments = cur.replace(HTML_COMMENT_BLOCK, '');
  if (noComments !== cur) { cur = noComments; changed = true; }

  const paired = stripFixedPoint(cur, USER_AUX_BLOCK, 4);
  if (paired.changed) { cur = paired.text; changed = true; }

  const noOrphanComment = cur.replace(ORPHAN_COMMENT_CLOSE, '');
  if (noOrphanComment !== cur) { cur = noOrphanComment; changed = true; }

  if (!changed) return base;
  const cleaned = cur.replace(/(?:\r?\n[ \t]*){3,}/g, '\n\n').trim();
  return cleaned || base;
}

export function parseBlock(body) {
  try {
    const value = parseYaml(body);
    if (value == null) return [];
    return Array.isArray(value) ? value.map(command => ({命令: command})) : [{错误: '命令块须为 YAML 列表'}];
  } catch {}
  const lines = body.split('\n');
  const indent = Math.min(...lines.filter(line => /^\s*- /.test(line)).map(line => line.search(/\S/)));
  if (!Number.isFinite(indent)) return [{错误: '命令块不是合法的 YAML，也没有以“- ”开头的条目'}];
  const items = [];
  for (const line of lines) {
    if (line.search(/\S/) === indent && line.slice(indent).startsWith('- ')) items.push([line.slice(indent)]);
    else if (items.length && line.trim()) items.at(-1).push(line.slice(Math.min(indent, line.search(/\S/))));
  }
  return items.map(item => {
    try {
      const value = parseYaml(item.join('\n'));
      if (Array.isArray(value) && value.length === 1) return {命令: value[0]};
    } catch (error) { return {错误: '不是合法的 YAML：' + error.message.split('\n')[0] + '（' + item[0].slice(0, 40) + '）'}; }
    return {错误: '不是一条命令（' + item[0].slice(0, 40) + '）'};
  });
}

export function parseCommands(text) {
  return [...text.matchAll(COMMAND_BLOCK)].flatMap(match => parseBlock(match[1]
    .replace(/^\s*\u0060{3}[^\n]*\n/, '').replace(/\n\u0060{3}\s*$/, '')));
}

function execute(protocol, base, commands, extra = {}) {
  try {
    const result = applyCommands(protocol, base, commands);
    const failed = new Set((result.失败 ?? []).map(item => Number(item.序号) - 1));
    const failures = (result.失败 ?? []).map(item => failure('协议执行', item.错误码, item.说明,
      {...(Number.isSafeInteger(item.序号) ? {序号: item.序号} : {}), ...(item.命令 ? {命令: item.命令} : {})}));
    return {本局: result.state, 命令: commands.filter((command, index) => !failed.has(index)), 失败: failures,
      已写入: result.已写入, 命令数: commands.length, ...extra};
  } catch (error) {
    return {本局: base, 命令: null, 失败: [failure('执行', error.code ?? '执行.异常', error.message)],
      已写入: [], 命令数: Array.isArray(commands) ? commands.length : 0, ...extra};
  }
}

// 旧方式也写正式记录；解析失败项不进入可重放命令。没有任何合法命令且发生解析错误时，命令为 null。
export function fromText(protocol, base, text) {
  const items = parseCommands(text), positions = [], commands = [], parseFailures = [];
  items.forEach((item, index) => {
    if (item.错误) parseFailures.push(failure('解析', '命令.解析', item.错误, {序号: index + 1, 命令: '解析'}));
    else { positions.push(index + 1); commands.push(item.命令); }
  });
  const record = execute(protocol, base, commands);
  record.失败 = [...parseFailures, ...record.失败.map(item => Number.isSafeInteger(item.序号)
    ? {...item, 序号: positions[item.序号 - 1]} : item)].sort((left, right) => (left.序号 ?? 0) - (right.序号 ?? 0));
  record.命令数 = items.length;
  if (parseFailures.length && !record.命令?.length) record.命令 = null;
  record.记账 = bookkeepingMeta('正文', '正文命令',
    record.命令 === null ? '解析失败' : record.失败.length ? '部分失败' : '成功', 1);
  return record;
}
