// 零 node:* 纯 JS 普通 SillyTavern 角色卡（v1 / v2 / v3）智能分流转换内核。
import {createMemFs, memPath} from '../adapter/memfs.mjs';
import {checkWorldbookCore} from '../checker/core.mjs';
import {FIXED_ROOTS, FORBIDDEN_TERMS, RESERVED_IDS} from './contract.mjs';
import {formatAsYaml} from './format-text.mjs';
import {isValidId} from './ids.mjs';
import {stringifyNormPreset, stringifyNormsConfig} from './norms.mjs';
import {WORLDBOOK_ROOT} from './play/helpers.mjs';
import {initSandboxSession} from './play/session.mjs';
import {purifyStPresetBody} from './st-preset.mjs';
import {codepointCompare, isMap} from './utils.mjs';
import {parseYaml} from './yaml.mjs';

const DEFAULT_START_TIME = '纪元0001年01月01日';
const MAX_STRUCTURED_ROLES = 24;
const MAX_OPENING_PLANS = 24;
const MAX_OVERVIEW_CLIP = 220;

const EXTRA_RESERVED_ENTITY_IDS = Object.freeze([
  '地点', '势力', '装备', '组织', '家族', '官方', '民间', '武器', '防具', '器物', '消耗品',
  '区域', '城镇', '建筑', '场所', '荒野',
]);

const FORBIDDEN_SYNONYMS = Object.freeze([
  ['状态0/1/2', '各阶段状态'],
  ['stat_data', '状态数据'],
  ['冲突队列', '待决事项'],
  ['候选事件', '潜在事件'],
  ['额外模型', '辅助系统'],
  ['记录规则', '记事准则'],
  ['目录规则', '编排准则'],
  ['统一格式', '通行式样'],
  ['登记规则', '造册准则'],
  ['引用边界', '参引范围'],
  ['记录边界', '记述范围'],
  ['schema', '结构规范'],
  ['状态0', '初始态'],
  ['状态1', '阶段一'],
  ['状态2', '阶段二'],
  ['变量', '数值'],
  ['索引', '名录'],
  ['路由', '调度'],
  ['条目', '细项'],
  ['注册', '备档'],
  ['挂载', '装配'],
  ['加载', '调入'],
  ['目录', '清单'],
  ['维护', '维系'],
  ['ID', '编号'],
]);

const FORBIDDEN_FALLBACK_MAP = new Map(FORBIDDEN_SYNONYMS);
const FORBIDDEN_SORTED = [...FORBIDDEN_TERMS].sort((a, b) => [...b].length - [...a].length);

const RESERVED_PRESET_LOWER = new Set([
  '关闭', 'off', 'inherit', '跟随作品默认', '不限定', 'builtin', '内置默认', 'none', 'follow',
]);

const WINDOWS_RESERVED_RE = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\s*\.|$)/iu;
const MVU_PREFIX_RE = /^\s*\[(?:mvu_plot|mvu_update|initvar)\]\s*/giu;
const ROLE_USER_RE = /Role_\{\{\s*user\s*\}\}|(?<![A-Za-z0-9_])role_user(?![A-Za-z0-9_])|\{\{\s*user\s*\}\}|<USER>/giu;
const ROLE_CHAR_RE = /Role_\{\{\s*char\s*\}\}|(?<![A-Za-z0-9_])role_char(?![A-Za-z0-9_])|\{\{\s*char\s*\}\}|<BOT>/giu;
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/gu;
const STATUS_PLACEHOLDER_RE = /<StatusPlaceHolderImpl\s*\/?>/giu;
const COMMAND_TAG_RE = /<\/?命令>/giu;
const SCRIPT_STYLE_BLOCK_RE = /<(script|style)\b[^>]*>[\s\S]*?<\/\1>/giu;
const STANDALONE_TAG_LINE_RE = /^<\/?[^>\r\n]+>$/u;
const TECHNICAL_TAG_NAME_RE = /^(?:cot|gm_chain|hlx|thinking|thought|content|meta|settings|rule|rules|instructions?|guidelines?|constraints?|updatevariable|statusplaceholderimpl|environment_details|script|style|div|span|section|article|header|footer|nav|aside|table|thead|tbody|tr|td|th|details|summary|iframe|form|button|input|textarea|select|canvas|svg|img|br|hr|p|a|ul|ol|li|pre|code|h[1-6]|html|head|body|cast_opening|start|opening|home|menu|命令|角色名)$/iu;
const SHELL_TITLE_RE = /(?:变量更新|变量初始化|数值更新|数值初始化|init\s*var|update\s*variable|思维链|行动分析|内心(?:状态)?分析|生理分析|多角关系分析|分析约束库|合理性审查|\bcot\b|chain[\s-]*of[\s-]*thought|插图|生图|状态栏|系统美化|检定模块\s*[>＞·_\s-]*\s*美化|界面美化|前端美化|标签强调|美化模板|ui\s*模板)/iu;
const MVU_BODY_RE = /_\.(?:set|assign|insert|remove)\s*\(|<UpdateVariable>|\[initvar\]|\[mvu_update\]/iu;
const COT_TAG_RE = /<(?:cot|gm_chain|hlx|thinking)\b/iu;
const ENV_DETAILS_RE = /<environment_details\b/iu;
const STYLE_TITLE_RE = /(?:文风|写作风格|叙事风格|笔风|语风)/u;
const NSFW_STYLE_RE = /(?:nsfw|r-?18|成人|色情|情色|肉戏|亲密描写|体态|床戏|工口|发情|涩涩)/iu;
const TEXT_NORM_TITLE_RE = /(?:故事约束|反\s*ooc|叙事规范|叙事准则|写作约束|写作规范|文本规范|文风规范|扮演规范|去八股|反八股|去\s*ai|防\s*ai|通用约束)/iu;
const WORLD_SIM_RE = /(?:扮演\s*gm|\bgm\b.{0,12}(?:主持|叙事|世界)|跑团|世界模拟器|群像|多角色|每个角色.{0,12}(?:按|依).{0,12}(?:设定|性格|自身).{0,8}运转|不绑定具体人物(?:情节|故事)|无固定主角|沙盒世界)/iu;
const EXPLICIT_ROLE_PROFILE_RE = /(?:角色性格档案|角色档案|人物档案|角色构筑)/u;
const ROLE_EXCLUDE_TITLE_RE = /(?:速览|排行榜|名单|总览|名录|图鉴|列表|生成规则|设定规则|构筑规则|分析|模板|指南|关系表|事件[_·:\s-]|副本)/iu;
const ROSTER_TITLE_RE = /(?:人物速览|角色速览|角色列表|主要角色|登场人物|排行榜名单|角色名录|人物名录)/iu;
const LOCATION_PREFIX_RE = /^(?:主城设施|核心设施|设施|地点|场景|区域|地标)[_·:\s-]+/iu;
const FACTION_PREFIX_RE = /^(?:现实势力|势力详情|主要势力|势力|组织|宗门|门派|帮派|阵营|商会|协会|社团)[_·:\s-]+/iu;
const ROLE_SUFFIX_RE = /(?:[_·:\s-]+)?(?:nsfw|r-?18|角色性格档案|角色档案|人物档案|性格档案|角色构筑|人物设定|角色设定|详细设定|补充设定|扩展设定|人设|档案|构筑|补充|扩展|拓展|详情|详细|设定)$/iu;
const SYSTEM_RULE_TOPIC_RE = /(?:规则|体系|系统|等级|技能|骰|检定|商店|物品|道具|装备|货币|数值|经济|战斗|修炼|功法|魔法|课程|课表|作息|时间表|日程|制度|机制|属性)/iu;
const ROSTER_TOPIC_RE = /(?:速览|名录|排行榜|名单|关系|群像|\bnpc\b|人物|角色)/iu;
const EVENT_TOPIC_RE = /(?:事件|剧情|传闻|委托|任务|支线|历史|编年|大事记|往事|谣言|副本)/iu;
const ROLE_SUBKEY_NAMES = new Set([
  '别名', '昵称', '称号', '基本', '基本信息', '基础信息', '外貌', '外观', '体型', '身材',
  '性格', '具体行为', '行为', '身份', '核心身份', '背景', '经历', '出身', '说话方式', '口吻',
  '穿着', '服饰', '衣着', '爱好', '喜好', '弱点', '技能', '能力', '年龄', '性别', '种族',
  '位置', '所在', '常驻', '价值观', '准则', 'name', 'alias', 'gender', 'race', 'appearance',
  'personality', 'background', 'occupation', 'role', 'speech',
]);
const UI_STUB_WORD_RE = /^(?:主页|首页|菜单|选角|捏人|开场页|选角开场页|标题页|开始界面|欢迎页|loading|start|home|menu|opening|index)$/iu;
const OFFWORLD_RULE_RE = /(?:<故事约束>|故事约束|扮演\s*gm|本规则|叙事规则|写作约束|AI\s*只负责|禁止代写|\bOOC\b)/iu;
const MARKDOWN_BLOCK_RE = /(?:^|\n)\s*(?:#{2,6}\s|[-*+]\s+\*)/u;

function utf8ByteLength(text) {
  const s = String(text ?? '');
  if (typeof TextEncoder === 'function') return new TextEncoder().encode(s).byteLength;
  let bytes = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return bytes;
}

function asString(value) {
  return typeof value === 'string' ? value : '';
}

function asStringArray(value) {
  if (Array.isArray(value)) {
    return value.map(item => (typeof item === 'string' ? item.trim() : String(item ?? '').trim())).filter(Boolean);
  }
  if (typeof value === 'string') {
    return value.split(/[,，、;；]/u).map(s => s.trim()).filter(Boolean);
  }
  return [];
}

function singleLine(text) {
  return String(text ?? '').replace(/\s+/gu, ' ').trim();
}

function clipChars(text, maxLen) {
  const chars = [...String(text ?? '')];
  if (chars.length <= maxLen) return chars.join('');
  return chars.slice(0, Math.max(0, maxLen)).join('').replace(/[\s，,；;、·-]+$/u, '');
}

function clipSentence(text, maxLen) {
  const s = String(text ?? '').trim();
  const chars = [...s];
  if (chars.length <= maxLen) return s;
  const sliced = chars.slice(0, maxLen).join('');
  const cut = Math.max(sliced.lastIndexOf('。'), sliced.lastIndexOf('！'), sliced.lastIndexOf('？'), sliced.lastIndexOf('；'));
  if (cut >= Math.floor(maxLen * 0.45)) return sliced.slice(0, cut + 1).trim();
  return `${sliced.replace(/[\s，,；;、·-]+$/u, '').trim()}。`;
}

function stripMvuPrefixes(text) {
  let out = String(text ?? '').replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n');
  while (MVU_PREFIX_RE.test(out)) {
    MVU_PREFIX_RE.lastIndex = 0;
    out = out.replace(MVU_PREFIX_RE, '');
  }
  MVU_PREFIX_RE.lastIndex = 0;
  return out;
}

function replaceEmDashes(text) {
  return String(text ?? '')
    .replace(/([：:，,、])[ \t]*[\u2014\u2015]+/gu, '$1')
    .replace(/[\u2014\u2015]+[ \t]*([。！？；，,、）】\]])/gu, '$1')
    .replace(/^[ \t]*[\u2014\u2015]+[ \t]*/gmu, '')
    .replace(/[ \t]*[\u2014\u2015]+[ \t]*$/gmu, '')
    .replace(/[\u2014\u2015]+/gu, '，');
}

function replaceForbiddenTerms(text) {
  let out = String(text ?? '')
    .replace(/stat_data/giu, '状态数据')
    .replace(/schema/giu, '结构规范');
  for (const [term, replacement] of FORBIDDEN_SYNONYMS) {
    out = out.replaceAll(term, replacement);
  }
  for (const term of FORBIDDEN_SORTED) {
    if (out.includes(term)) {
      const replacement = FORBIDDEN_FALLBACK_MAP.get(term) ?? '相关信息';
      out = out.replaceAll(term, replacement);
    }
  }
  return out;
}

function applyRoleLabel(text, charLabel) {
  const safeChar = charLabel && String(charLabel).trim() ? String(charLabel).trim() : '角色';
  let out = String(text ?? '')
    .replace(ROLE_USER_RE, '玩家')
    .replace(ROLE_CHAR_RE, safeChar);
  const escapedChar = safeChar.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const spaceRe = new RegExp(
    `(?<=[\\u4e00-\\u9fff\\u3000-\\u303f\\uff00-\\uffef])[ \\t]+(?=(?:玩家|角色|${escapedChar}))|(?<=(?:玩家|角色|${escapedChar}))[ \\t]+(?=[\\u4e00-\\u9fff\\u3000-\\u303f\\uff00-\\uffef])`,
    'gu',
  );
  out = out.replace(spaceRe, '');
  return out;
}

function stripStandaloneTagLines(text) {
  const lines = String(text ?? '').split('\n');
  const out = [];
  for (const rawLine of lines) {
    let line = rawLine.replace(/[ \t]+$/gu, '');
    let trimmed = line.trim();
    if (!trimmed) {
      out.push('');
      continue;
    }
    let dropped = false;
    let guard = 0;
    while (STANDALONE_TAG_LINE_RE.test(trimmed) && guard < 6) {
      guard += 1;
      const isClosing = trimmed.startsWith('</');
      const isSelfClosing = trimmed.endsWith('/>');
      const inner = trimmed.slice(isClosing ? 2 : 1, isSelfClosing ? -2 : -1).trim();
      if (!inner || isClosing || isSelfClosing) {
        dropped = true;
        break;
      }
      const tagName = inner.split(/\s+/u)[0];
      if (inner.includes('=') || TECHNICAL_TAG_NAME_RE.test(tagName) || !/[\u4e00-\u9fff]/u.test(inner)) {
        dropped = true;
        break;
      }
      // 带中文语义的小标题（如 <现代都市设定>）剥去尖括号转为纯文本
      trimmed = inner.replace(/[<>]/gu, '').trim();
      line = trimmed;
      if (!trimmed) {
        dropped = true;
        break;
      }
    }
    if (!dropped && STANDALONE_TAG_LINE_RE.test(trimmed)) {
      dropped = true;
    }
    if (!dropped) out.push(line);
  }
  return out.join('\n');
}

export function formatYggIssues(errors) {
  if (!Array.isArray(errors) || errors.length === 0) return '';
  return errors.map(item => {
    if (typeof item === 'string') return item;
    if (item && typeof item === 'object') {
      const rule = typeof item.规则 === 'string' && item.规则 ? item.规则 : (typeof item.rule === 'string' ? item.rule : '检查');
      const file = typeof item.文件 === 'string' && item.文件 ? item.文件 : (typeof item.file === 'string' ? item.file : '');
      const msg = typeof item.说明 === 'string' && item.说明 ? item.说明 : (typeof item.message === 'string' ? item.message : JSON.stringify(item));
      return file ? `${rule}（${file}）：${msg}` : `${rule}：${msg}`;
    }
    return String(item);
  }).join('；');
}

/**
 * 面向世界书正文与键名的确定性合规净化器：确保 0 禁用词、0 破折号、0 单行包裹标签。
 */
export function sanitizeForWorldbookText(text, {charLabel = '角色'} = {}) {
  let out = stripMvuPrefixes(text)
    .replace(HTML_COMMENT_RE, '')
    .replace(STATUS_PLACEHOLDER_RE, '')
    .replace(COMMAND_TAG_RE, '');
  out = applyRoleLabel(out, charLabel);
  out = stripStandaloneTagLines(out);
  out = replaceEmDashes(out);
  out = replaceForbiddenTerms(out);
  out = out
    .replace(/\n{3,}/gu, '\n\n')
    .split('\n')
    .map(line => line.replace(/[ \t]+$/gu, ''))
    .join('\n')
    .trim();
  return out;
}

function sanitizeKeyLabel(rawKey, charLabel) {
  let key = sanitizeForWorldbookText(String(rawKey ?? ''), {charLabel})
    .replace(/[<>]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  key = replaceForbiddenTerms(replaceEmDashes(key));
  return key || '设定补充';
}

function sanitizeWorldbookValue(value, opts) {
  if (typeof value === 'string') return sanitizeForWorldbookText(value, opts);
  if (Array.isArray(value)) return value.map(item => sanitizeWorldbookValue(item, opts));
  if (isMap(value)) {
    const out = {};
    const used = new Set();
    for (const [rawKey, child] of Object.entries(value)) {
      const base = sanitizeKeyLabel(rawKey, opts.charLabel);
      let key = base;
      let idx = 2;
      while (used.has(key)) {
        key = `${base}（${idx}）`;
        idx += 1;
      }
      used.add(key);
      out[key] = sanitizeWorldbookValue(child, opts);
    }
    return out;
  }
  return value;
}

function stripBracketedParts(text) {
  const original = String(text ?? '').trim();
  const stripped = original
    .replace(/（[^）]*）/gu, '')
    .replace(/\([^)]*\)/gu, '')
    .replace(/【[^】]*】/gu, '')
    .replace(/\[[^\]]*\]/gu, '')
    .trim();
  return stripped || original.replace(/[（）()【】\[\]「」『』]/gu, '');
}

function containsAnyForbidden(text) {
  return FORBIDDEN_TERMS.some(term => text.includes(term));
}

/**
 * 合规中文短 ID 生成器：避开保留字、库/分类同名与 25 禁用词，截断至 maxLen 字并自动数字去重。
 */
export function makeSafeYggEntityId(rawName, usedIds = null, {forbiddenSet = null, maxLen = 12, fallbackPrefix = '细项'} = {}) {
  const used = usedIds instanceof Set ? usedIds : new Set(Array.isArray(usedIds) ? usedIds : []);
  const forbidden = new Set([...RESERVED_IDS, ...EXTRA_RESERVED_ENTITY_IDS, ...FORBIDDEN_TERMS]);
  if (forbiddenSet) {
    for (const item of forbiddenSet) {
      if (typeof item === 'string' && item) forbidden.add(item);
    }
  }
  const cleanAtom = raw => {
    let s = stripMvuPrefixes(String(raw ?? ''));
    s = s.replace(LOCATION_PREFIX_RE, '').replace(FACTION_PREFIX_RE, '');
    s = stripBracketedParts(s);
    s = replaceForbiddenTerms(replaceEmDashes(s));
    s = s
      .replace(/[\x00-\x1f\x7f./\\:*?"<>|#`~_!@$%^&+=;,，。：；！？、'"“”‘’「」『』【】\[\]()（）\s]+/gu, '')
      .replace(/^[·-]+|[·-]+$/gu, '');
    return s;
  };

  let base = clipChars(cleanAtom(rawName), maxLen).replace(/[·-]+$/gu, '');
  let needsNumber = false;
  if (!base || !isValidId(base) || forbidden.has(base) || containsAnyForbidden(base)) {
    const fb = clipChars(cleanAtom(fallbackPrefix), Math.max(1, maxLen - 2)).replace(/[·-]+$/gu, '') || '细项';
    base = fb;
    if (forbidden.has(base) || containsAnyForbidden(base) || !isValidId(base)) needsNumber = true;
  }

  const isAcceptable = cand =>
    Boolean(cand) &&
    [...cand].length <= maxLen &&
    isValidId(cand) &&
    !forbidden.has(cand) &&
    !containsAnyForbidden(cand) &&
    !used.has(cand);

  if (!needsNumber && isAcceptable(base)) {
    if (usedIds instanceof Set) usedIds.add(base);
    return base;
  }

  const start = needsNumber ? 1 : 2;
  for (let i = start; i <= 9999; i += 1) {
    const suffix = String(i);
    const head = clipChars(base, Math.max(1, maxLen - suffix.length)).replace(/[·-]+$/gu, '') || '项';
    const candidate = `${head}${suffix}`;
    if (isAcceptable(candidate)) {
      if (usedIds instanceof Set) usedIds.add(candidate);
      return candidate;
    }
  }
  const emergency = `项${Date.now() % 100000}`;
  if (usedIds instanceof Set) usedIds.add(emergency);
  return emergency;
}

function sanitizeFilenameSegment(raw, maxLen = 48) {
  let cleaned = asString(raw)
    .replace(/[\x00-\x1f\x7f]/gu, '')
    .replace(/[\\/:*?"<>|]/gu, '_')
    .replace(/\s+/gu, '-')
    .replace(/-+/gu, '-')
    .replace(/^[-_.]+|[-_.]+$/gu, '');
  if (!cleaned || WINDOWS_RESERVED_RE.test(cleaned)) return 'untitled';
  cleaned = clipChars(cleaned, maxLen).replace(/[-_.]+$/gu, '');
  return !cleaned || WINDOWS_RESERVED_RE.test(cleaned) ? 'untitled' : cleaned;
}

function sanitizePresetFilename(raw, fallback, usedNames) {
  let base = stripMvuPrefixes(raw)
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]/gu, '')
    .replace(/\.{2,}/gu, '.')
    .replace(/^[.\s-]+|[.\s-]+$/gu, '');
  base = clipChars(base, 48).replace(/[.\s]+$/gu, '');
  if (!base || WINDOWS_RESERVED_RE.test(base) || RESERVED_PRESET_LOWER.has(base.toLowerCase())) {
    base = fallback;
  }
  let candidate = base;
  let idx = 2;
  while (usedNames.has(candidate)) {
    const suffix = `-${idx}`;
    candidate = `${clipChars(base, Math.max(1, 48 - suffix.length))}${suffix}`;
    idx += 1;
  }
  usedNames.add(candidate);
  return candidate;
}

function detectFeatures(text = '', extensions = null) {
  const source = asString(text);
  const ext = isMap(extensions) ? extensions : {};
  const hasEjs = /<%|%>|\b(?:getvar|setvar|getwi)\s*\(/iu.test(source);
  const hasMvu = /_\.set\s*\(|<UpdateVariable>|\[InitVar\]|\bstat_data\b|\bmvu\b/iu.test(source);
  const hasTavernHelper = Boolean(ext.tavern_helper) || /\b(?:TavernHelper|STScript)\b/iu.test(source);
  const hasRegexScripts = Array.isArray(ext.regex_scripts) && ext.regex_scripts.length > 0;
  const hasHtmlUi = /<(?:style|div|table|details|script)(?:\s|>|$)/iu.test(source);
  const multiCharKeywords = /(?:多角色|群像|主要角色|角色列表|登场人物|characters?\s*:)/iu.test(source);
  const charHeadings = source.match(/(?:^|\n)\s*(?:#{1,4}\s*|(?:角色|人物)\s*[一二三四五六七八九十\d]+[：:.]|\*\*[^*\n]{1,16}\*\*\s*[：:])/gu) ?? [];
  return {hasEjs, hasMvu, hasTavernHelper, hasRegexScripts, hasHtmlUi, isMultiCharacter: multiCharKeywords || charHeadings.length >= 3};
}

function normalizeLoreEntry(entry, idx) {
  const keys = asStringArray(entry.keys ?? entry.key);
  const secondaryKeys = asStringArray(entry.secondary_keys ?? entry.keysecondary);
  const comment = asString(entry.comment ?? entry.name);
  const content = asString(entry.content);
  let enabled = true;
  if (typeof entry.enabled === 'boolean') enabled = entry.enabled;
  else if (typeof entry.disable === 'boolean') enabled = !entry.disable;
  return {
    index: idx + 1,
    uid: entry.uid ?? entry.id ?? null,
    comment,
    content,
    enabled,
    constant: Boolean(entry.constant),
    selective: Boolean(entry.selective),
    keys,
    secondary_keys: secondaryKeys,
    position: entry.position ?? null,
    order: entry.insertion_order ?? entry.order ?? null,
    depth: entry.depth ?? entry.extensions?.depth ?? null,
    detected_flags: detectFeatures(content),
  };
}

function extractEntriesList(rawEntries) {
  if (Array.isArray(rawEntries)) {
    return rawEntries.filter(isMap).map((item, idx) => normalizeLoreEntry(item, idx));
  }
  if (isMap(rawEntries)) {
    const keys = Object.keys(rawEntries).sort((a, b) => {
      const na = Number(a);
      const nb = Number(b);
      if (Number.isFinite(na) && Number.isFinite(nb) && String(na) === a && String(nb) === b) return na - nb;
      return codepointCompare(a, b);
    });
    return keys.map(k => rawEntries[k]).filter(isMap).map((item, idx) => normalizeLoreEntry(item, idx));
  }
  return [];
}

function normalizeStCard(rawCard) {
  const raw = typeof rawCard === 'string' ? JSON.parse(rawCard) : rawCard;
  if (!isMap(raw)) throw new Error('角色卡 JSON 顶层须为对象');
  let spec = 'chara_card_v1';
  let data = raw;
  if (raw.spec === 'chara_card_v3' && isMap(raw.data)) { spec = 'chara_card_v3'; data = raw.data; }
  else if (raw.spec === 'chara_card_v2' && isMap(raw.data)) { spec = 'chara_card_v2'; data = raw.data; }
  else if (isMap(raw.data) && typeof raw.data.name === 'string') { spec = typeof raw.spec === 'string' ? raw.spec : 'chara_card_v2'; data = raw.data; }

  const extensions = isMap(data.extensions) ? data.extensions : (isMap(raw.extensions) ? raw.extensions : {});
  const characterBook = data.character_book ?? raw.character_book ?? null;
  const loreEntries = isMap(characterBook) ? extractEntriesList(characterBook.entries) : [];
  const regexScripts = Array.isArray(extensions.regex_scripts) ? extensions.regex_scripts : [];
  const otherExtensions = {};
  for (const key of Object.keys(extensions).sort(codepointCompare)) {
    if (key === 'regex_scripts' || key === 'character_book') continue;
    otherExtensions[key] = extensions[key];
  }
  const card = {
    name: asString(data.name ?? raw.name),
    description: asString(data.description ?? raw.description),
    personality: asString(data.personality ?? raw.personality),
    scenario: asString(data.scenario ?? raw.scenario),
    first_mes: asString(data.first_mes ?? raw.first_mes),
    mes_example: asString(data.mes_example ?? raw.mes_example),
    system_prompt: asString(data.system_prompt ?? raw.system_prompt),
    post_history_instructions: asString(data.post_history_instructions ?? raw.post_history_instructions),
    creator_notes: asString(data.creator_notes ?? raw.creator_notes),
    creator: asString(data.creator ?? raw.creator),
    character_version: asString(data.character_version ?? raw.character_version),
    tags: asStringArray(data.tags ?? raw.tags),
    alternate_greetings: Array.isArray(data.alternate_greetings)
      ? data.alternate_greetings.map(asString)
      : (Array.isArray(raw.alternate_greetings) ? raw.alternate_greetings.map(asString) : []),
  };
  return {spec, card, loreEntries, regexScripts, extensions, otherExtensions};
}

function classifyRegexScripts(scripts) {
  let displayOnly = 0;
  let promptRewrite = 0;
  for (const script of scripts) {
    if (!isMap(script)) continue;
    const placement = Array.isArray(script.placement) ? script.placement : [];
    const isPrompt = Boolean(script.promptOnly) || placement.includes(1);
    const isDisplay = (Boolean(script.markdownOnly) || placement.includes(2)) && !isPrompt;
    if (isDisplay) displayOnly += 1;
    else if (isPrompt || placement.length > 0) promptRewrite += 1;
  }
  return {total: scripts.length, display_only: displayOnly, prompt_rewrite: promptRewrite};
}

function buildArchiveFiles(normalized) {
  const {spec, card, loreEntries, regexScripts, extensions, otherExtensions} = normalized;
  const archivePrefix = '来源资料/原卡拆包';
  const files = {};
  const writtenRel = [];
  const put = (rel, content) => { files[`${archivePrefix}/${rel}`] = content; writtenRel.push(rel); };

  const greetings = [];
  if (card.first_mes) {
    greetings.push({index: 0, kind: 'first_mes', chars: card.first_mes.length, detected_flags: detectFeatures(card.first_mes), content: card.first_mes});
  }
  card.alternate_greetings.forEach((text, altIdx) => {
    greetings.push({index: greetings.length, kind: 'alternate_greeting', alternate_index: altIdx, chars: text.length, detected_flags: detectFeatures(text), content: text});
  });

  const coreSections = [
    ['name', card.name], ['creator', card.creator], ['character_version', card.character_version],
    ['tags', card.tags.length ? card.tags.join(', ') : ''], ['description', card.description],
    ['personality', card.personality], ['scenario', card.scenario], ['mes_example', card.mes_example],
    ['system_prompt', card.system_prompt], ['post_history_instructions', card.post_history_instructions],
    ['creator_notes', card.creator_notes],
  ];
  const coreMd = ['# 原卡核心字段', '', ...coreSections.flatMap(([h, v]) => [`## ${h}`, '', v || '（空）', ''])].join('\n');
  put('card-core.md', coreMd);
  put('greetings.json', `${JSON.stringify(greetings, null, 2)}\n`);
  const greetLines = ['# 原卡开场白', ''];
  if (!greetings.length) greetLines.push('（无开场白）', '');
  for (const item of greetings) {
    const label = item.kind === 'first_mes' ? '## [0] first_mes' : `## [${item.index}] alternate_greetings[${item.alternate_index}]`;
    const activeFlags = Object.entries(item.detected_flags).filter(([, v]) => v).map(([k]) => k);
    greetLines.push(label, '', `- 字符数：${item.chars}`, `- 特征标记：${activeFlags.length ? activeFlags.join(', ') : '无'}`, '', item.content || '（空）', '');
  }
  put('greetings.md', greetLines.join('\n'));

  const padWidth = Math.max(3, String(loreEntries.length).length);
  const usedNames = new Set();
  const loreIndex = [];
  for (const entry of loreEntries) {
    const prefix = String(entry.index).padStart(padWidth, '0');
    const baseTitle = sanitizeFilenameSegment(entry.comment || entry.keys[0] || `entry-${prefix}`);
    let fileName = `${prefix}-${baseTitle}.md`;
    let suffix = 2;
    while (usedNames.has(fileName)) { fileName = `${prefix}-${baseTitle}-${suffix}.md`; suffix += 1; }
    usedNames.add(fileName);
    const relPath = `lorebook/entries/${fileName}`;
    const activeFlags = Object.entries(entry.detected_flags).filter(([, v]) => v).map(([k]) => k);
    loreIndex.push({
      index: entry.index, file: relPath, uid: entry.uid, source_file: 'card.json',
      comment: entry.comment, enabled: entry.enabled, constant: entry.constant,
      keys: entry.keys, chars: entry.content.length, detected_flags: entry.detected_flags,
    });
    put(relPath, [
      `# ${entry.comment || `条目 ${entry.index}`}`, '',
      `- index: ${entry.index}`, `- uid: ${entry.uid ?? ''}`, '- source_file: card.json',
      `- comment: ${entry.comment}`, `- enabled: ${entry.enabled}`, `- constant: ${entry.constant}`,
      `- selective: ${entry.selective}`, `- keys: ${JSON.stringify(entry.keys)}`,
      `- secondary_keys: ${JSON.stringify(entry.secondary_keys)}`,
      `- position: ${entry.position ?? ''}`, `- order: ${entry.order ?? ''}`, `- depth: ${entry.depth ?? ''}`,
      `- detected_flags: ${activeFlags.length ? activeFlags.join(', ') : 'none'}`, '',
      '## content', '', entry.content || '（空）', '',
    ].join('\n'));
  }
  put('lorebook/index.json', `${JSON.stringify(loreIndex, null, 2)}\n`);

  const regexSummary = classifyRegexScripts(regexScripts);
  const otherExtKeys = Object.keys(otherExtensions).sort(codepointCompare);
  if (regexScripts.length > 0 || otherExtKeys.length > 0) {
    const extSummaries = otherExtKeys.map(key => {
      const value = otherExtensions[key];
      const serialized = JSON.stringify(value) ?? '';
      const info = {key, type: Array.isArray(value) ? 'array' : typeof value, bytes: utf8ByteLength(serialized)};
      if (Array.isArray(value)) info.itemCount = value.length;
      else if (isMap(value)) {
        info.childKeys = Object.keys(value).slice(0, 20);
        if (Array.isArray(value.scripts)) info.scriptCount = value.scripts.length;
      }
      return info;
    });
    const scriptItems = regexScripts.map((script, idx) => {
      const s = isMap(script) ? script : {};
      const findRegex = asString(s.findRegex);
      const replaceStr = asString(s.replaceString);
      return {
        index: idx,
        name: asString(s.scriptName ?? s.name),
        disabled: Boolean(s.disabled),
        placement: Array.isArray(s.placement) ? s.placement : [],
        markdownOnly: Boolean(s.markdownOnly),
        promptOnly: Boolean(s.promptOnly),
        findRegexPreview: clipChars(findRegex, 160),
        replaceStringBytes: utf8ByteLength(replaceStr),
      };
    });
    put('scripts/summary.json', `${JSON.stringify({regex_summary: regexSummary, regex_scripts: scriptItems, extensions: extSummaries}, null, 2)}\n`);
  }

  const allTextParts = [
    card.description, card.personality, card.scenario, card.first_mes, card.mes_example,
    card.system_prompt, card.post_history_instructions, card.creator_notes,
    ...card.alternate_greetings, ...loreEntries.map(e => e.content),
  ];
  const features = detectFeatures(allTextParts.join('\n'), extensions);
  if (loreEntries.filter(e => /(?:角色|人物|人设|character|npc)/iu.test(`${e.comment} ${e.keys.join(' ')}`)).length >= 3) {
    features.isMultiCharacter = true;
  }
  const manifest = {
    format_version: 1,
    inputs: [{file: 'card.json', kind: 'json-card', spec}],
    card: {name: card.name, creator: card.creator, character_version: card.character_version, tags: card.tags, has_card: true},
    counts: {
      greetings: greetings.length,
      lorebook_total: loreEntries.length,
      lorebook_enabled: loreEntries.filter(e => e.enabled).length,
      lorebook_disabled: loreEntries.filter(e => !e.enabled).length,
      lorebook_constant: loreEntries.filter(e => e.constant).length,
      regex_scripts: regexSummary.total,
      regex_scripts_display_only: regexSummary.display_only,
      regex_scripts_prompt_rewrite: regexSummary.prompt_rewrite,
      extension_keys: otherExtKeys.length,
    },
    features,
    files: [...writtenRel, 'manifest.json'].sort(codepointCompare),
  };
  put('manifest.json', `${JSON.stringify(manifest, null, 2)}\n`);
  return {files, manifest};
}

function isRuntimeShellEntry(entry) {
  const title = stripMvuPrefixes(entry.comment).trim();
  const raw = asString(entry.content).trim();
  if (!raw) return true;
  if (/^\s*\[(?:mvu_update|initvar)\]/iu.test(raw) || MVU_BODY_RE.test(raw)) return true;
  if (SHELL_TITLE_RE.test(title)) return true;
  if (ENV_DETAILS_RE.test(raw)) return true;
  if (COT_TAG_RE.test(raw)) return true;
  if (STATUS_PLACEHOLDER_RE.test(raw)) {
    const plain = raw.replace(STATUS_PLACEHOLDER_RE, '').replace(/<[^>]+>/gu, '').trim();
    if ([...plain].length < 40) return true;
  }
  if (/<!DOCTYPE\s+html/iu.test(raw) || /<script\b/iu.test(raw) || /<style\b/iu.test(raw)) {
    const plain = raw.replace(SCRIPT_STYLE_BLOCK_RE, '').replace(/<[^>]+>/gu, '').trim();
    if ([...plain].length < 60) return true;
  }
  return false;
}

function isExplicitRoleProfileEntry(entry) {
  const title = stripMvuPrefixes(entry.comment).trim();
  return EXPLICIT_ROLE_PROFILE_RE.test(title) && !ROLE_EXCLUDE_TITLE_RE.test(title);
}

function isStyleEntry(entry) {
  const title = stripMvuPrefixes(entry.comment).trim();
  return STYLE_TITLE_RE.test(title) && !/(?:生成规则|模板|美化|标签强调|分析)/u.test(title);
}

function isTextNormEntry(entry) {
  const title = stripMvuPrefixes(entry.comment).trim();
  return TEXT_NORM_TITLE_RE.test(title) && !/(?:分析约束库|变量|思维链)/u.test(title);
}

function tryParseStructuredBlock(rawText) {
  const cleaned = stripMvuPrefixes(rawText).replace(HTML_COMMENT_RE, '').trim();
  if (!cleaned) return null;
  const unwrapped = stripStandaloneTagLines(cleaned).trim();
  const candidates = [unwrapped];
  const fenceMatch = unwrapped.match(/```(?:json|yaml|yml)?\s*([\s\S]*?)```/iu);
  if (fenceMatch) candidates.unshift(fenceMatch[1].trim());
  for (const text of candidates) {
    if (!text) continue;
    if ((text.startsWith('{') && text.endsWith('}')) || (text.startsWith('[') && text.endsWith(']'))) {
      try {
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === 'object') return parsed;
      } catch { /* 继续尝试其他解析方式 */ }
    }
  }
  const firstBrace = unwrapped.indexOf('{');
  const lastBrace = unwrapped.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      const parsed = JSON.parse(unwrapped.slice(firstBrace, lastBrace + 1));
      if (parsed && typeof parsed === 'object') return parsed;
    } catch { /* 非纯 JSON */ }
  }
  if (MARKDOWN_BLOCK_RE.test(unwrapped)) return null;
  const yamlLines = unwrapped.split('\n').filter(l => /^[^\s#:：-][^:：]*:\s*(?:.+)?$/u.test(l.trim())).length;
  if (yamlLines >= 2) {
    try {
      const parsed = parseYaml(unwrapped);
      if (isMap(parsed) && Object.keys(parsed).length > 0) return parsed;
    } catch { /* 非法 YAML 回退纯文本 */ }
  }
  return null;
}

function renderStructuredValue(value, depth = 0) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  if (Array.isArray(value)) {
    const simple = value.every(item => item === null || typeof item !== 'object');
    if (simple) return value.map(item => String(item ?? '').trim()).filter(Boolean).join('、');
    const pad = '  '.repeat(depth);
    return value.map(item => `${pad}- ${renderStructuredValue(item, depth + 1).trimStart()}`).join('\n');
  }
  if (isMap(value)) {
    const pad = '  '.repeat(depth);
    const lines = [];
    for (const [k, v] of Object.entries(value)) {
      const rendered = renderStructuredValue(v, depth + 1);
      if (!rendered) continue;
      if (rendered.includes('\n')) lines.push(`${pad}${k}：\n${rendered}`);
      else lines.push(`${pad}${k}：${rendered}`);
    }
    return lines.join('\n');
  }
  return '';
}

function inferLocationType(name, desc) {
  const s = `${name} ${desc}`;
  if (/(?:教学楼|实验楼|办公楼|宿舍|图书馆|体育馆|博物馆|大楼|高楼|塔|楼|馆|厅|院|阁|殿|宫|舍|室|屋|房|店|铺|吧|庙|寺|教堂|医院|诊所|车站|机场|中心|大厦|广场厅)/u.test(s)) return '建筑';
  if (/(?:城|镇|市|村|郡|县|乡|都)/u.test(s)) return '城镇';
  if (/(?:区域|片区|街区|商业街|老街|区|街|路|巷|港|湾|岛|山|岭|林|原|湖|海|园区|校园|学园|广场)/u.test(s)) return '区域';
  if (/(?:荒野|荒原|峡谷|洞窟|山洞|沙漠|戈壁|密林|森林|废墟|遗迹)/u.test(s)) return '荒野';
  return '场所';
}

function inferFactionType(name, desc) {
  const s = `${name} ${desc}`;
  if (/(?:政府|官方|军方|军队|警|局|部|署|厅|法院|朝廷|帝国|王国|皇室|市政|内政|国家|议会|公安|城管|委员会|部门)/u.test(s)) return '官方';
  if (/(?:家族|世家|氏族|门阀|豪门|财阀|宗族)/u.test(s)) return '家族';
  if (/(?:民间|街坊|平民|村落|散修|江湖|市井|民间团体)/u.test(s)) return '民间';
  return '组织';
}

function extractLocationsFromObject(obj, out, charLabel) {
  if (!obj || typeof obj !== 'object') return false;
  let foundAny = false;
  if (Array.isArray(obj)) {
    for (const item of obj) {
      if (!isMap(item)) continue;
      const rawName = asString(item.地点 ?? item.名称 ?? item.名字 ?? item.场所 ?? item.设施 ?? item.name ?? item.title ?? item.location).trim();
      if (!rawName) continue;
      const locParts = [];
      for (const key of ['位置', '地址', '区域', '所在', 'area']) {
        if (item[key]) locParts.push(`位置：${renderStructuredValue(item[key])}`);
      }
      for (const key of ['功能', '用途', '简介', '概况', '说明', '描述', '特点', '备注', 'description', 'desc']) {
        if (item[key]) locParts.push(renderStructuredValue(item[key]));
      }
      const desc = singleLine(sanitizeForWorldbookText(locParts.join('；') || `${rawName}。`, {charLabel}));
      const safeName = sanitizeForWorldbookText(rawName, {charLabel});
      out.push({rawName, name: singleLine(safeName), type: inferLocationType(rawName, desc), desc: clipSentence(desc, 360)});
      foundAny = true;
    }
    return foundAny;
  }
  for (const [k, v] of Object.entries(obj)) {
    if (Array.isArray(v) && /(?:地点|场所|设施|场景|建筑|区域|locations?|places?)/iu.test(k)) {
      if (extractLocationsFromObject(v, out, charLabel)) foundAny = true;
    } else if (isMap(v)) {
      if (extractLocationsFromObject(v, out, charLabel)) foundAny = true;
    }
  }
  return foundAny;
}

function extractFactionsFromObject(obj, out, charLabel) {
  if (!obj || typeof obj !== 'object') return false;
  let foundAny = false;
  if (Array.isArray(obj)) {
    for (const item of obj) {
      if (!isMap(item)) continue;
      const rawName = asString(item.势力 ?? item.组织 ?? item.名称 ?? item.名字 ?? item.name ?? item.title).trim();
      if (!rawName) continue;
      const parts = [];
      for (const key of ['概况', '简介', '说明', '描述', '定位', '宗旨', '成员', '地盘', '总部', 'description']) {
        if (item[key]) parts.push(renderStructuredValue(item[key]));
      }
      const desc = singleLine(sanitizeForWorldbookText(parts.join('；') || `${rawName}。`, {charLabel}));
      out.push({rawName, name: singleLine(sanitizeForWorldbookText(rawName, {charLabel})), type: inferFactionType(rawName, desc), desc: clipSentence(desc, 360)});
      foundAny = true;
    }
    return foundAny;
  }
  for (const [k, v] of Object.entries(obj)) {
    if (Array.isArray(v) && /(?:势力|组织|宗门|门派|帮派|阵营|商会|协会|factions?)/iu.test(k)) {
      if (extractFactionsFromObject(v, out, charLabel)) foundAny = true;
    }
  }
  return foundAny;
}

function normalizeRoleMergeKey(rawTitle) {
  let s = stripMvuPrefixes(rawTitle).trim();
  s = stripBracketedParts(s);
  s = s.replace(/^(?:角色|人物|npc)[_·:\s-]+/iu, '');
  let prev;
  do {
    prev = s;
    s = s.replace(ROLE_SUFFIX_RE, '').trim();
  } while (s && s !== prev);
  return s.replace(/^[_·:\s-]+|[_·:\s-]+$/gu, '').trim();
}

function countRoleSubkeys(obj) {
  if (!isMap(obj)) return 0;
  let hits = 0;
  for (const k of Object.keys(obj)) {
    const lk = k.trim().toLowerCase();
    if (ROLE_SUBKEY_NAMES.has(k.trim()) || ROLE_SUBKEY_NAMES.has(lk)) hits += 1;
  }
  return hits;
}

function extractRoleRecordFromObj(fallbackName, obj, opts) {
  const flat = {};
  const addText = (bucket, val) => {
    const rendered = renderStructuredValue(val);
    if (rendered) bucket.push(rendered);
  };
  const visit = (node, prefix = '') => {
    if (!isMap(node)) return;
    for (const [k, v] of Object.entries(node)) {
      const key = k.trim();
      if (['基本', '基本信息', '基础信息', '基础'].includes(key) && isMap(v)) { visit(v, key); continue; }
      if (['别名', '昵称', '称号', 'alias'].includes(key.toLowerCase())) { flat.aliases = [...(flat.aliases ?? []), ...asStringArray(v)]; continue; }
      if (['性别', 'gender'].includes(key.toLowerCase())) { if (!flat.gender) flat.gender = renderStructuredValue(v); continue; }
      if (['种族', 'race'].includes(key.toLowerCase())) { if (!flat.race) flat.race = renderStructuredValue(v); continue; }
      if (['核心身份', '身份', '职业', '定位', 'occupation', 'role'].includes(key.toLowerCase())) { flat.identities = [...(flat.identities ?? []), ...asStringArray(v)]; continue; }
      if (['外貌', '外观', '体型', '身材', '体貌', 'appearance'].includes(key.toLowerCase())) { addText(flat.appearance ??= [], v); continue; }
      if (['穿着', '服饰', '衣着', '穿搭', 'attire'].includes(key.toLowerCase())) { flat.attire = [...(flat.attire ?? []), ...asStringArray(v)]; continue; }
      if (['性格', '具体行为', '行为', '行为准则', '习惯', 'personality'].includes(key.toLowerCase())) { addText(flat.behavior ??= [], v); continue; }
      if (['价值观', '价值优先', '目标', '动机'].includes(key)) { flat.values = [...(flat.values ?? []), ...asStringArray(v)]; continue; }
      if (['自称', '口吻', '说话方式', '表达', 'speech'].includes(key.toLowerCase())) { addText(flat.speech ??= [], v); continue; }
      if (['出身', '背景', '经历', '简介', '概况', '说明', 'background'].includes(key.toLowerCase())) { addText(flat.origin ??= [], v); continue; }
      if (['位置', '所在', '常驻', '常驻地点', '活动区域'].includes(key)) { addText(flat.locationHint ??= [], v); continue; }
      if (key === '姓名' || key === '名称' || key === '名字' || key.toLowerCase() === 'name') {
        const nm = renderStructuredValue(v);
        if (nm && !flat.name) flat.name = nm;
        continue;
      }
      addText(flat.extra ??= [], `${prefix ? `${prefix}·` : ''}${key}：${renderStructuredValue(v)}`);
    }
  };
  visit(obj);
  const rawDisplay = singleLine(flat.name || fallbackName);
  const rawOrigin = [...(flat.origin ?? []), ...(flat.extra ?? [])].join('；');
  return {
    baseName: rawDisplay,
    aliases: flat.aliases ?? [],
    gender: clipChars(singleLine(sanitizeForWorldbookText(flat.gender ?? '', opts)), 16),
    race: clipChars(singleLine(sanitizeForWorldbookText(flat.race ?? '', opts)), 16),
    origin: clipSentence(singleLine(sanitizeForWorldbookText(rawOrigin, opts)), MAX_OVERVIEW_CLIP),
    appearance: clipSentence(singleLine(sanitizeForWorldbookText((flat.appearance ?? []).join('；'), opts)), 200),
    identities: (flat.identities ?? []).map(x => clipChars(singleLine(sanitizeForWorldbookText(x, opts)).replace(/[。．.!！?？;；]+$/gu, ''), 24)).filter(Boolean).slice(0, 3),
    attire: (flat.attire ?? []).map(x => clipSentence(singleLine(sanitizeForWorldbookText(x, opts)), 80)).filter(Boolean).slice(0, 4),
    behavior: (flat.behavior ?? []).map(x => clipSentence(singleLine(sanitizeForWorldbookText(x, opts)), 100)).filter(Boolean).slice(0, 4),
    values: (flat.values ?? []).map(x => clipChars(singleLine(sanitizeForWorldbookText(x, opts)).replace(/[。．.!！?？;；]+$/gu, ''), 20)).filter(Boolean).slice(0, 4),
    speech: clipSentence(singleLine(sanitizeForWorldbookText((flat.speech ?? []).join('；'), opts)), 120),
    locationHint: singleLine(sanitizeForWorldbookText((flat.locationHint ?? []).join('；'), opts)),
    rawSearchText: `${renderStructuredValue(obj)}`,
  };
}

function extractRoleRecordFromText(baseName, rawText, opts) {
  const cleaned = sanitizeForWorldbookText(rawText, opts);
  const grab = re => {
    const m = cleaned.match(re);
    return m ? singleLine(m[1]) : '';
  };
  const gender = grab(/(?:性别|Gender)[：:]\s*([^\n；;，,]{1,12})/iu);
  const race = grab(/(?:种族|Race)[：:]\s*([^\n；;，,]{1,16})/iu);
  const identityRaw = grab(/(?:核心身份|身份|职业|定位)[：:]\s*([^\n；;]{1,40})/iu);
  const appearance = clipSentence(grab(/(?:外貌|外观|体型)[：:]\s*([^\n]{2,180})/iu), 180);
  const attire = grab(/(?:穿着|服饰|衣着)[：:]\s*([^\n]{2,100})/iu);
  const behavior = grab(/(?:性格|行为准则|行为)[：:]\s*([^\n]{2,160})/iu);
  const locHint = grab(/(?:常驻|所在|位置|住在|活动于)[：:]\s*([^\n；;]{1,40})/iu);
  return {
    baseName,
    aliases: [],
    gender: clipChars(gender, 16),
    race: clipChars(race, 16),
    origin: clipSentence(singleLine(cleaned), MAX_OVERVIEW_CLIP),
    appearance: appearance ? clipSentence(singleLine(appearance), 180) : '',
    identities: identityRaw ? asStringArray(identityRaw).map(x => clipChars(singleLine(x).replace(/[。．.!！?？;；]+$/gu, ''), 24)).filter(Boolean).slice(0, 3) : [],
    attire: attire ? [clipSentence(singleLine(attire), 80)] : [],
    behavior: behavior ? [clipSentence(singleLine(behavior), 100)] : [],
    values: [],
    speech: '',
    locationHint: singleLine(locHint),
    rawSearchText: stripMvuPrefixes(rawText),
  };
}

function extractRoleCandidates(entry, opts) {
  const title = stripMvuPrefixes(entry.comment).trim();
  const isNsfwSupp = NSFW_STYLE_RE.test(title);
  const baseKey = normalizeRoleMergeKey(title);
  if (!baseKey || /^(?:user|玩家|bot|char)$/iu.test(baseKey)) return {candidates: [], isNsfwSupp: false, baseKey: ''};
  if (ROLE_EXCLUDE_TITLE_RE.test(title) && !isExplicitRoleProfileEntry(entry)) return {candidates: [], isNsfwSupp: false, baseKey: ''};

  const structured = tryParseStructuredBlock(entry.content);
  const isExplicit = isExplicitRoleProfileEntry(entry);
  const hasCues = /(?:姓名|性别|外貌|性格|核心性格|说话习惯|自称|角色扮演|你扮演)[：:\s]/u.test(entry.content);

  if (structured && isMap(structured)) {
    if (countRoleSubkeys(structured) >= 2 && (isExplicit || baseKey.length <= 16)) {
      return {candidates: [{mergeKey: baseKey, isNsfwSupp, enabled: entry.enabled, isExplicit, record: extractRoleRecordFromObj(baseKey, structured, opts)}], isNsfwSupp, baseKey};
    }
    const topKeys = Object.keys(structured);
    if (topKeys.length >= 1 && topKeys.length <= 12) {
      const results = [];
      for (const personKey of topKeys) {
        const sub = structured[personKey];
        if (isMap(sub) && countRoleSubkeys(sub) >= 2) {
          const pk = normalizeRoleMergeKey(personKey) || singleLine(personKey);
          if (pk && !/^(?:user|玩家)$/iu.test(pk)) {
            results.push({mergeKey: pk, isNsfwSupp, enabled: entry.enabled, isExplicit: true, record: extractRoleRecordFromObj(pk, sub, opts)});
          }
        }
      }
      if (results.length > 0) return {candidates: results, isNsfwSupp, baseKey};
    }
  }

  if (isExplicit || (entry.enabled && hasCues && [...baseKey].length <= 14)) {
    return {candidates: [{mergeKey: baseKey, isNsfwSupp, enabled: entry.enabled, isExplicit, record: extractRoleRecordFromText(baseKey, entry.content, opts)}], isNsfwSupp, baseKey};
  }
  return {candidates: [], isNsfwSupp, baseKey};
}

function mergeRoleRecord(target, incoming) {
  if (incoming.isNsfwSupp) return target;
  const t = target.record;
  const s = incoming.record;
  target.enabled = target.enabled || incoming.enabled;
  target.isExplicit = target.isExplicit || incoming.isExplicit;
  t.aliases = [...new Set([...t.aliases, ...s.aliases])];
  if (!t.gender && s.gender) t.gender = s.gender;
  if (!t.race && s.race) t.race = s.race;
  if ((!t.origin || [...s.origin].length > [...t.origin].length) && s.origin) t.origin = s.origin;
  if (!t.appearance && s.appearance) t.appearance = s.appearance;
  if (!t.identities.length && s.identities.length) t.identities = s.identities;
  if (!t.attire.length && s.attire.length) t.attire = s.attire;
  if (!t.behavior.length && s.behavior.length) t.behavior = s.behavior;
  if (!t.values.length && s.values.length) t.values = s.values;
  if (!t.speech && s.speech) t.speech = s.speech;
  if (!t.locationHint && s.locationHint) t.locationHint = s.locationHint;
  t.rawSearchText = `${t.rawSearchText}\n${s.rawSearchText}`;
  return target;
}

function scoreRoleCompleteness(roleEntry) {
  const r = roleEntry.record;
  let score = roleEntry.enabled ? 3 : 1;
  if (roleEntry.isExplicit) score += 2;
  if (r.gender) score += 1;
  if (r.race) score += 1;
  if (r.origin) score += 2;
  if (r.appearance) score += 2;
  if (r.identities.length) score += 2;
  if (r.attire.length) score += 1;
  if (r.behavior.length) score += 1;
  if (r.speech) score += 1;
  return score;
}

function countRosterNames(entries) {
  const names = new Set();
  for (const entry of entries) {
    if (!entry.enabled) continue;
    const title = stripMvuPrefixes(entry.comment).trim();
    if (!ROSTER_TITLE_RE.test(title)) continue;
    const structured = tryParseStructuredBlock(entry.content);
    if (Array.isArray(structured)) {
      for (const item of structured) {
        const n = typeof item === 'string' ? item : asString(item?.姓名 ?? item?.名称 ?? item?.名字 ?? item?.name);
        if (n.trim()) names.add(n.trim());
      }
      continue;
    }
    if (isMap(structured)) {
      for (const k of Object.keys(structured)) {
        if (k.trim() && !/^(?:说明|备注|总览)$/u.test(k.trim())) names.add(k.trim());
      }
      continue;
    }
    for (const line of entry.content.split('\n')) {
      const m = line.match(/^\s*(?:[-*+]|\d+[.、)])\s*(?:\*\*)?([^\s*：:（(—-]{1,12})/u);
      if (m) names.add(m[1].trim());
    }
  }
  return names.size;
}

function findMatchingLocationId(roleRecord, locations) {
  if (!locations.length) return '';
  const ordered = [...locations].sort((a, b) => [...(b.name || b.id)].length - [...(a.name || a.id)].length);
  const candidates = ordered.filter(loc => [...(loc.name || loc.id)].length >= 2);
  if (roleRecord.locationHint) {
    for (const loc of candidates) {
      if (roleRecord.locationHint.includes(loc.id) || (loc.name && roleRecord.locationHint.includes(loc.name))) return loc.id;
    }
  }
  const haystack = `${roleRecord.origin}\n${roleRecord.rawSearchText}`;
  for (const loc of candidates) {
    const label = loc.name || loc.id;
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
    const nearRe = new RegExp(`(?:常驻|住在|居住|位于|所属|负责|镇守|经营|活动于|守在|驻守|任职于)[^。；\\n]{0,12}${escaped}`, 'u');
    if (nearRe.test(haystack)) return loc.id;
  }
  for (const loc of candidates) {
    if (haystack.includes(loc.id) || (loc.name && haystack.includes(loc.name))) return loc.id;
  }
  return '';
}

/**
 * 清洗开场白并判定是否为前端触发桩（如 <cast_opening />、<捏人233>、【主页】）。
 */
export function cleanAndClassifyGreeting(raw, {charLabel = '角色'} = {}) {
  let text = String(raw ?? '').replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n');
  text = text
    .replace(HTML_COMMENT_RE, '')
    .replace(STATUS_PLACEHOLDER_RE, '')
    .replace(COMMAND_TAG_RE, '')
    .replace(SCRIPT_STYLE_BLOCK_RE, '')
    .trim();

  // 剥除外层 <content>...</content> 标签（兼容多层包裹）
  let prev;
  do {
    prev = text;
    text = text.replace(/^\s*<content\b[^>]*>\s*([\s\S]*?)\s*<\/content>\s*$/iu, '$1').trim();
  } while (text !== prev);

  // 移除首尾残留的单独成行 <content> / </content> 或空壳标签
  text = text
    .replace(/^\s*<\/?content\b[^>]*>\s*$/gimu, '')
    .replace(STATUS_PLACEHOLDER_RE, '')
    .trim();

  if (!text) return {valid: false, text: '', reason: 'empty'};

  const plainWithoutTags = text.replace(/<\/?[^>\n]+>/gu, '').trim();
  if (!plainWithoutTags) return {valid: false, text: '', reason: 'tag_only'};

  const charCount = [...text].length;
  if (charCount <= 40) {
    if (/^<[^>\n]+>$/u.test(text)) return {valid: false, text: '', reason: 'trigger_tag'};
    if (/^(?:【[^】]{1,20}】|\[[^\]]{1,20}\]|\([^)]{1,20}\)|（[^）]{1,20}）)$/u.test(text)) {
      return {valid: false, text: '', reason: 'bracket_stub'};
    }
    const strippedUi = plainWithoutTags.replace(/[\[\]()（）【】「」『』《》<>〈〉\s\d._-]/gu, '');
    if (!strippedUi || UI_STUB_WORD_RE.test(strippedUi)) return {valid: false, text: '', reason: 'ui_stub'};
  }

  const display = applyRoleLabel(text, charLabel).replace(/\n{3,}/gu, '\n\n').trim();
  return {valid: true, text: display, reason: 'ok'};
}

function summarizeGreetingForPlan(greetingText, charLabel) {
  const sanitized = sanitizeForWorldbookText(greetingText, {charLabel});
  const paragraphs = sanitized.split(/\n{2,}/u).map(p => singleLine(p)).filter(Boolean);
  let summary = paragraphs[0] ?? sanitized;
  if ([...summary].length < 40 && paragraphs.length > 1) {
    summary = `${summary} ${paragraphs[1]}`;
  }
  return clipSentence(summary, 96) || '预设开局场景。';
}

function summarizeDefaultPlan(greetingText, charLabel, fallbackText) {
  const context = singleLine(sanitizeForWorldbookText(fallbackText || '', {charLabel}));
  let summary = summarizeGreetingForPlan(greetingText, charLabel);
  const pads = [
    '故事由此展开，新的篇章正等待开启。',
    '场中细节与各方动向尚待探明，前路留待来者抉择。',
    '细微线索隐于日常往来之中，局势随时可能推进。',
  ];
  const append = (base, addition) => {
    if (!addition || base.includes(addition)) return base;
    const joiner = /[。！？…]$/u.test(base) ? '' : '。';
    return singleLine(`${base}${joiner}${addition}`);
  };
  if ([...summary].length < 40 && context) summary = append(summary, context);
  for (const pad of pads) {
    if ([...summary].length >= 40) break;
    summary = append(summary, pad);
  }
  const clipped = clipSentence(summary, 100);
  return [...clipped].length > 100 ? clipChars(clipped, 100) : clipped;
}

function derivePlanId(greetingText, idx, usedPlanIds) {
  const firstLine = greetingText.split('\n').map(l => l.trim()).find(Boolean) ?? '';
  const headingMatch = firstLine.match(/^(?:#{1,4}\s*|【|\[|「|『)([^】\]」』\n]{2,10})/u);
  const rawCandidate = headingMatch ? headingMatch[1] : `开局${idx + 1}`;
  return makeSafeYggEntityId(rawCandidate, usedPlanIds, {fallbackPrefix: '开局', maxLen: 12});
}

function synthesizeFallbackGreeting({title, locations, roles, overviewText}) {
  const loc = locations[0]?.name || locations[0]?.id || '';
  const roleNames = roles.slice(0, 3).map(r => r.显示名 || r.id).filter(Boolean);
  const parts = [];
  if (loc) parts.push(`${title}的故事在${loc}缓缓启幕。`);
  else parts.push(`${title}的序幕缓缓拉开。`);
  if (roleNames.length > 0) parts.push(`${roleNames.join('、')}等人各自站在自己的位置上，等待局势展开。`);
  const snippet = clipSentence(singleLine(overviewText), 100);
  if (snippet && !snippet.includes('<')) parts.push(snippet);
  return parts.join('');
}

function classifyLoreTheme(title, content) {
  const s = `${title} ${clipChars(content, 120)}`;
  if (SYSTEM_RULE_TOPIC_RE.test(title) || SYSTEM_RULE_TOPIC_RE.test(s)) return '体系与规则.txt';
  if (ROSTER_TOPIC_RE.test(title)) return '群像与名录.txt';
  if (EVENT_TOPIC_RE.test(title)) return '事件与传闻.txt';
  return '世界背景.txt';
}

function cleanNormBody(rawText) {
  const stripped = stripMvuPrefixes(rawText).replace(STATUS_PLACEHOLDER_RE, '').replace(COMMAND_TAG_RE, '');
  const purified = purifyStPresetBody(stripped);
  return stripStandaloneTagLines(purified).replace(/<\/?故事约束>/giu, '').replace(/\n{3,}/gu, '\n\n').trim();
}

function normBodyKey(text) {
  return singleLine(text);
}

function mergeNormBody(existing, incoming) {
  const left = String(existing ?? '').trim();
  const right = String(incoming ?? '').trim();
  if (!left) return right;
  if (!right || normBodyKey(left).includes(normBodyKey(right)) || normBodyKey(right).includes(normBodyKey(left))) {
    return [...left].length >= [...right].length ? left : right;
  }
  return `${left}\n\n${right}`;
}

function bindPrimaryTextNorm(textNormPresets, {baseName, body, usedNormNames}) {
  const key = normBodyKey(body);
  if (!key) return;
  const existingIndex = textNormPresets.findIndex(preset => preset.name === baseName || preset.title === baseName
    || ['故事约束', '主持约束'].includes(preset.name) || normBodyKey(preset.body) === key);
  if (existingIndex >= 0) {
    const [existing] = textNormPresets.splice(existingIndex, 1);
    existing.body = mergeNormBody(existing.body, body);
    textNormPresets.unshift(existing);
    return;
  }
  const name = sanitizePresetFilename(baseName, '故事约束', usedNormNames);
  textNormPresets.unshift({name, body, title: name});
}

/**
 * 将普通 SillyTavern 角色卡智能分流转换为合规世界树工作区文件表（零 node:*）。
 */
export async function convertStCardToWorldbook(rawCard, {defaults = {}, nowIso} = {}) {
  const normalized = normalizeStCard(rawCard);
  const {card, loreEntries} = normalized;
  const archive = buildArchiveFiles(normalized);

  const rawTitle = singleLine(sanitizeForWorldbookText(card.name, {charLabel: '角色'})) || '导入角色卡';
  const title = rawTitle;

  // 1. 预扫世界书：隔离运行外壳，提取文风/规范、地点、势力、角色与其余启用设定
  const stylePresets = [];
  const textNormPresets = [];
  const usedStyleNames = new Set();
  const usedNormNames = new Set();
  const rawLocations = [];
  const rawFactions = [];
  const roleMap = new Map();
  const deferredRoleSupps = [];
  const remainingLore = [];
  const tempOpts = {charLabel: '角色'};
  let isolatedShellCount = 0;

  for (const entry of loreEntries) {
    const cleanTitle = stripMvuPrefixes(entry.comment).trim();
    if (isRuntimeShellEntry(entry)) {
      isolatedShellCount += 1;
      continue;
    }
    if (!entry.enabled) {
      if (isExplicitRoleProfileEntry(entry)) {
        const {candidates} = extractRoleCandidates(entry, tempOpts);
        for (const cand of candidates) {
          if (cand.isNsfwSupp) deferredRoleSupps.push(cand);
          else if (roleMap.has(cand.mergeKey)) mergeRoleRecord(roleMap.get(cand.mergeKey), cand);
          else roleMap.set(cand.mergeKey, cand);
        }
      }
      continue;
    }

    if (isStyleEntry(entry)) {
      const body = cleanNormBody(entry.content);
      if (body) {
        const name = sanitizePresetFilename(cleanTitle, '导入文风', usedStyleNames);
        stylePresets.push({name, isDefaultEligible: !NSFW_STYLE_RE.test(cleanTitle), body, title: name});
      }
      continue;
    }
    if (isTextNormEntry(entry)) {
      const body = cleanNormBody(entry.content);
      if (body) {
        const name = sanitizePresetFilename(cleanTitle, '故事约束', usedNormNames);
        textNormPresets.push({name, body, title: name});
      }
      continue;
    }

    // 尝试提取结构化地点/势力列表
    const parsed = tryParseStructuredBlock(entry.content);
    let consumedAsEntity = false;
    if (parsed) {
      const foundLocs = extractLocationsFromObject(parsed, rawLocations, '角色');
      const foundFacs = extractFactionsFromObject(parsed, rawFactions, '角色');
      if (foundLocs || foundFacs) consumedAsEntity = true;
    }
    if (!consumedAsEntity && LOCATION_PREFIX_RE.test(cleanTitle)) {
      const rawName = cleanTitle.replace(LOCATION_PREFIX_RE, '').trim();
      if (rawName) {
        const descText = parsed ? renderStructuredValue(parsed) : entry.content;
        const desc = clipSentence(singleLine(sanitizeForWorldbookText(descText, tempOpts)), 360) || `${rawName}。`;
        rawLocations.push({rawName, name: singleLine(sanitizeForWorldbookText(rawName, tempOpts)), type: inferLocationType(rawName, desc), desc});
        consumedAsEntity = true;
      }
    }
    if (!consumedAsEntity && FACTION_PREFIX_RE.test(cleanTitle) && !/(?:一览|列表|生成规则|分析|总览)/u.test(cleanTitle)) {
      const rawName = cleanTitle.replace(FACTION_PREFIX_RE, '').trim();
      if (rawName) {
        const descText = parsed ? renderStructuredValue(parsed) : entry.content;
        const desc = clipSentence(singleLine(sanitizeForWorldbookText(descText, tempOpts)), 360) || `${rawName}。`;
        rawFactions.push({rawName, name: singleLine(sanitizeForWorldbookText(rawName, tempOpts)), type: inferFactionType(rawName, desc), desc});
        consumedAsEntity = true;
      }
    }
    if (!consumedAsEntity) {
      const {candidates, isNsfwSupp, baseKey} = extractRoleCandidates(entry, tempOpts);
      if (candidates.length > 0) {
        for (const cand of candidates) {
          if (cand.isNsfwSupp) deferredRoleSupps.push(cand);
          else if (roleMap.has(cand.mergeKey)) mergeRoleRecord(roleMap.get(cand.mergeKey), cand);
          else roleMap.set(cand.mergeKey, cand);
        }
        consumedAsEntity = true;
      } else if (isNsfwSupp && baseKey) {
        // 隔离纯 NSFW 角色补充条目，避免误建假人或混入世界背景
        isolatedShellCount += 1;
        consumedAsEntity = true;
      }
    }
    if (!consumedAsEntity) {
      remainingLore.push({title: cleanTitle || `设定${entry.index}`, content: entry.content, parsed});
    }
  }
  for (const supp of deferredRoleSupps) {
    if (roleMap.has(supp.mergeKey)) mergeRoleRecord(roleMap.get(supp.mergeKey), supp);
    else isolatedShellCount += 1;
  }

  // 2. 识别卡形态：单人卡 vs 群像 / GM 世界卡
  const metaText = `${card.description}\n${card.system_prompt}\n${card.scenario}`;
  const rosterCount = countRosterNames(loreEntries);
  const isMultiOrWorld = WORLD_SIM_RE.test(metaText) || roleMap.size >= 2 || rosterCount >= 3;
  const cardForm = isMultiOrWorld ? 'multi_or_world' : 'single_character';
  const singleRoleBase = singleLine(stripMvuPrefixes(card.name)) || title;
  const charLabel = isMultiOrWorld ? '角色' : (singleLine(replaceForbiddenTerms(replaceEmDashes(singleRoleBase))) || '角色');
  const wbOpts = {charLabel};

  // 3. 群像/世界卡若 description / system_prompt 含主持规则，也提炼进 规范/文本规范/
  const descriptionIsOffworldRule = isMultiOrWorld && OFFWORLD_RULE_RE.test(card.description);
  const scenarioIsOffworldRule = isMultiOrWorld && OFFWORLD_RULE_RE.test(card.scenario);
  if (isMultiOrWorld) {
    const rulePieces = [];
    if (descriptionIsOffworldRule) rulePieces.push(cleanNormBody(card.description));
    if (card.system_prompt && (descriptionIsOffworldRule || OFFWORLD_RULE_RE.test(card.system_prompt)
      || /(?:主持|叙事|禁止|准则|规则)/iu.test(card.system_prompt))) {
      rulePieces.push(cleanNormBody(card.system_prompt));
    }
    const ruleBody = [...new Set(rulePieces.filter(Boolean))].join('\n\n');
    if (ruleBody) bindPrimaryTextNorm(textNormPresets, {baseName: `${title}主持约束`, body: ruleBody, usedNormNames});
  }

  // 4. 构建合规地点与势力列表（去重）
  const usedLocationIds = new Set();
  const locByRaw = new Map();
  for (const loc of rawLocations) {
    const key = loc.name || loc.rawName;
    if (!key) continue;
    const prev = locByRaw.get(key);
    if (!prev || [...loc.desc].length > [...prev.desc].length) locByRaw.set(key, loc);
  }
  const locations = [];
  for (const loc of locByRaw.values()) {
    const id = makeSafeYggEntityId(loc.rawName, usedLocationIds, {fallbackPrefix: '地点'});
    const safeName = singleLine(sanitizeForWorldbookText(loc.rawName, wbOpts)) || id;
    const safeDesc = singleLine(sanitizeForWorldbookText(loc.desc, wbOpts)) || `${safeName}。`;
    locations.push({id, ...(safeName !== id ? {名称: safeName} : {}), 类型: loc.type, 概况: safeDesc});
  }

  const usedFactionIds = new Set();
  const facByKey = new Map();
  for (const fac of rawFactions) {
    const key = fac.name || fac.rawName;
    if (!key) continue;
    const prev = facByKey.get(key);
    if (prev) {
      if (!prev.desc.includes(fac.desc)) prev.desc = clipSentence(singleLine(`${prev.desc} ${fac.desc}`), 400);
    } else {
      facByKey.set(key, {...fac});
    }
  }
  const factions = [];
  for (const fac of facByKey.values()) {
    const id = makeSafeYggEntityId(fac.rawName, usedFactionIds, {fallbackPrefix: '势力'});
    const safeName = singleLine(sanitizeForWorldbookText(fac.rawName, wbOpts)) || id;
    const safeDesc = singleLine(sanitizeForWorldbookText(fac.desc, wbOpts)) || `${safeName}。`;
    factions.push({id, ...(safeName !== id ? {名称: safeName} : {}), 类型: fac.type, 概况: safeDesc});
  }

  // 5. 构建合规角色列表（严禁在 multi_or_world 下把 card.name 硬建为假单人 NPC）
  const usedRoleIds = new Set();
  const sortedRoles = [...roleMap.values()].sort((a, b) => scoreRoleCompleteness(b) - scoreRoleCompleteness(a));
  const selectedRoleEntries = sortedRoles.slice(0, MAX_STRUCTURED_ROLES);
  const overflowRoleEntries = sortedRoles.slice(MAX_STRUCTURED_ROLES);
  const initialRoles = [];

  for (const item of selectedRoleEntries) {
    const r = item.record;
    const id = makeSafeYggEntityId(r.baseName || item.mergeKey, usedRoleIds, {fallbackPrefix: '角色'});
    const displayName = singleLine(sanitizeForWorldbookText(r.baseName || item.mergeKey, wbOpts)) || id;
    const aliases = r.aliases.map(a => singleLine(sanitizeForWorldbookText(a, wbOpts))).filter(a => a && a !== id && a !== displayName);
    const locId = findMatchingLocationId(r, locations);
    const roleObj = {
      id,
      显示名: displayName,
      ...(aliases.length ? {别名: [...new Set(aliases)]} : {}),
      ...(r.gender ? {性别: r.gender} : {}),
      ...(r.race ? {种族: r.race} : {}),
      出身: r.origin || `${displayName}的详细来历待展开。`,
      ...(r.appearance ? {体型或外貌: r.appearance} : {}),
      核心身份: r.identities.length ? r.identities : [displayName],
      ...(r.attire.length ? {穿着习惯: r.attire} : {}),
      ...(locId ? {初始所在: locId} : {}),
      ...(r.behavior.length ? {行为准则: r.behavior} : {}),
      ...(r.values.length ? {价值优先: r.values} : {}),
      ...(r.speech ? {自称与称呼: r.speech} : {}),
    };
    const sanitizedRole = sanitizeWorldbookValue(roleObj, wbOpts);
    sanitizedRole.id = id;
    sanitizedRole.显示名 = singleLine(sanitizedRole.显示名) || id;
    sanitizedRole.出身 = singleLine(sanitizedRole.出身) || `${sanitizedRole.显示名}的详细来历待展开。`;
    if (sanitizedRole.性别) sanitizedRole.性别 = singleLine(sanitizedRole.性别);
    if (sanitizedRole.种族) sanitizedRole.种族 = singleLine(sanitizedRole.种族);
    if (sanitizedRole.体型或外貌) sanitizedRole.体型或外貌 = singleLine(sanitizedRole.体型或外貌);
    if (sanitizedRole.自称与称呼) sanitizedRole.自称与称呼 = singleLine(sanitizedRole.自称与称呼);
    sanitizedRole.核心身份 = (Array.isArray(sanitizedRole.核心身份) ? sanitizedRole.核心身份 : [])
      .map(v => singleLine(v).replace(/[。．.!！?？;；]+$/gu, '')).filter(Boolean);
    if (!sanitizedRole.核心身份.length) sanitizedRole.核心身份 = [sanitizedRole.显示名.replace(/[。．.!！?？;；]+$/gu, '') || id];
    for (const listKey of ['别名', '穿着习惯', '行为准则', '价值优先']) {
      if (Array.isArray(sanitizedRole[listKey])) {
        const cleanedList = sanitizedRole[listKey]
          .map(v => listKey === '价值优先' ? singleLine(v).replace(/[。．.!！?？;；]+$/gu, '') : singleLine(v))
          .filter(Boolean);
        if (cleanedList.length) sanitizedRole[listKey] = cleanedList;
        else delete sanitizedRole[listKey];
      }
    }
    initialRoles.push(sanitizedRole);
  }

  let primarySingleRoleId = null;
  if (!isMultiOrWorld && initialRoles.length === 0) {
    const id = makeSafeYggEntityId(singleRoleBase, usedRoleIds, {fallbackPrefix: '角色'});
    primarySingleRoleId = id;
    const displayName = singleLine(sanitizeForWorldbookText(singleRoleBase, wbOpts)) || id;
    const originText = clipSentence(singleLine(sanitizeForWorldbookText(card.description, wbOpts)), MAX_OVERVIEW_CLIP) || '来自导入角色卡的主要人物。';
    initialRoles.push({
      id,
      显示名: displayName,
      出身: originText,
      核心身份: [displayName],
      ...(locations[0]?.id ? {初始所在: locations[0].id} : {}),
    });
  } else if (!isMultiOrWorld && initialRoles.length > 0) {
    primarySingleRoleId = initialRoles[0].id;
  }

  // 6. 组装 世界书/世界概况/*.txt（零 6 条截断）
  const themeBuckets = {
    '世界背景.txt': {},
    '体系与规则.txt': {},
    '群像与名录.txt': {},
    '事件与传闻.txt': {},
  };
  const usedBucketKeys = Object.fromEntries(Object.keys(themeBuckets).map(k => [k, new Set()]));
  const addToBucket = (fileName, rawKey, rawVal) => {
    const val = sanitizeForWorldbookText(rawVal, wbOpts);
    if (!val) return;
    const baseKey = sanitizeKeyLabel(rawKey, charLabel);
    let key = baseKey;
    let idx = 2;
    while (usedBucketKeys[fileName].has(key)) { key = `${baseKey}（${idx}）`; idx += 1; }
    usedBucketKeys[fileName].add(key);
    themeBuckets[fileName][key] = val;
  };

  const scenarioClean = sanitizeForWorldbookText(card.scenario, wbOpts);
  const descClean = sanitizeForWorldbookText(card.description, wbOpts);
  if (scenarioClean && !scenarioIsOffworldRule) addToBucket('世界背景.txt', '场景背景', scenarioClean);
  if (descClean && !descriptionIsOffworldRule) addToBucket('世界背景.txt', isMultiOrWorld ? '核心设定' : '角色背景', descClean);

  for (const item of remainingLore) {
    const rendered = item.parsed ? renderStructuredValue(item.parsed) : item.content;
    const fileName = classifyLoreTheme(item.title, rendered);
    addToBucket(fileName, item.title, rendered);
  }
  for (const item of overflowRoleEntries) {
    const r = item.record;
    const summary = [r.gender && `性别：${r.gender}`, r.identities.length && `身份：${r.identities.join('、')}`, r.origin, r.appearance].filter(Boolean).join('；');
    addToBucket('群像与名录.txt', r.baseName || item.mergeKey, summary);
  }
  if (Object.keys(themeBuckets['世界背景.txt']).length === 0) {
    addToBucket('世界背景.txt', '背景概况', `${title}。`);
  }

  // 7. 扮演准则
  const guidelineParts = [];
  if (card.personality) guidelineParts.push(sanitizeForWorldbookText(card.personality, wbOpts));
  if (card.system_prompt) guidelineParts.push(sanitizeForWorldbookText(card.system_prompt, wbOpts));
  if (isMultiOrWorld && textNormPresets.length > 0 && guidelineParts.length === 0) {
    guidelineParts.push(clipSentence(sanitizeForWorldbookText(textNormPresets[0].body, wbOpts), 400));
  }

  // 8. 开场白清洗、触发桩自动回退与 alternate_greetings -> 开局方案
  const rawGreetings = [card.first_mes, ...card.alternate_greetings];
  const validGreetings = [];
  const seenGreetingTexts = new Set();
  for (const rawG of rawGreetings) {
    const res = cleanAndClassifyGreeting(rawG, wbOpts);
    if (!res.valid) continue;
    if (seenGreetingTexts.has(res.text)) continue;
    seenGreetingTexts.add(res.text);
    validGreetings.push(res.text);
    if (validGreetings.length >= MAX_OPENING_PLANS) break;
  }

  const overviewPreview = (scenarioClean && !scenarioIsOffworldRule
    ? scenarioClean
    : Object.values(themeBuckets['世界背景.txt'])[0]) || `${title}。`;
  const defaultGreeting = validGreetings.length > 0
    ? validGreetings[0]
    : synthesizeFallbackGreeting({title, locations, roles: initialRoles, overviewText: overviewPreview});

  // 9. 调用 initSandboxSession 生成合规世界树底座
  const presentIds = !isMultiOrWorld && primarySingleRoleId ? [primarySingleRoleId] : [];
  const startLoc = locations[0]?.id ?? '';
  const spec = {
    标题: title,
    开局时间: DEFAULT_START_TIME,
    世界概况: themeBuckets['世界背景.txt'],
    ...(guidelineParts.length ? {扮演准则: guidelineParts.join('\n\n')} : {}),
    ...(locations.length ? {初始地点: locations} : {}),
    ...(factions.length ? {初始势力: factions} : {}),
    ...(initialRoles.length ? {初始角色: initialRoles} : {}),
    ...((presentIds.length || startLoc) ? {初始场景: {...(startLoc ? {地标: startLoc} : {}), ...(presentIds.length ? {在场: presentIds} : {})}} : {}),
    开场白: defaultGreeting,
  };
  const sandbox = await initSandboxSession(spec, {defaults, ...(nowIso ? {nowIso} : {})});
  if (!sandbox.ok) {
    throw new Error(`普通角色卡转换为世界树失败：${formatYggIssues(sandbox.errors)}`);
  }

  const files = {...sandbox.files};
  // 写入其余世界概况分卷（单层 .txt YAML 映射）
  for (const fileName of ['体系与规则.txt', '群像与名录.txt', '事件与传闻.txt']) {
    if (Object.keys(themeBuckets[fileName]).length > 0) {
      files[`世界书/世界概况/${fileName}`] = formatAsYaml(themeBuckets[fileName], {kind: {种类: '文本容器'}});
    }
  }

  // 多条有效开场白 -> 开局方案 + 卡面.yaml 按方案；零/单开场白 -> 默认开局方案
  const usedPlanIds = new Set();
  const planOpenings = {};
  let defaultPlanId = null;
  if (validGreetings.length >= 2) {
    validGreetings.forEach((greetingText, idx) => {
      const planId = derivePlanId(greetingText, idx, usedPlanIds);
      if (idx === 0) defaultPlanId = planId;
      const summary = summarizeGreetingForPlan(greetingText, charLabel);
      const matchedLoc = locations.find(loc => greetingText.includes(loc.名称 || loc.id) || greetingText.includes(loc.id));
      const planObj = {
        概述: summary,
        开局时间: DEFAULT_START_TIME,
        ...(matchedLoc ? {开局地点: matchedLoc.id} : {}),
      };
      files[`世界书/历史/开局方案/${planId}.yaml`] = formatAsYaml(planObj, {kind: {种类: '开局方案'}});
      planOpenings[planId] = {开场白: greetingText};
    });
  } else {
    defaultPlanId = '默认开局';
    const matchedLoc = locations.find(loc => defaultGreeting.includes(loc.名称 || loc.id) || defaultGreeting.includes(loc.id));
    const planObj = {
      概述: summarizeDefaultPlan(defaultGreeting, charLabel, overviewPreview),
      开局时间: DEFAULT_START_TIME,
      ...(matchedLoc ? {开局地点: matchedLoc.id} : {}),
    };
    files[`世界书/历史/开局方案/${defaultPlanId}.yaml`] = formatAsYaml(planObj, {kind: {种类: '开局方案'}});
  }
  if (defaultPlanId) {
    if (sandbox.state?.开局) sandbox.state.开局.方案 = defaultPlanId;
    if (sandbox.summary) sandbox.summary.方案 = defaultPlanId;
  }

  // 10. 最终对全部 世界书/** 实跑 checkWorldbookCore（真实内存路径集，不注入虚拟固定根）
  const memFs = createMemFs(Object.fromEntries(Object.entries(files).map(([key, value]) => [`/项目/${key}`, value])));
  const checkRes = await checkWorldbookCore(WORLDBOOK_ROOT, {fs: memFs, path: memPath, sampling: true, checkBasemapFiles: false});
  const hasRoleFiles = Object.keys(files).some(key => key.startsWith('世界书/角色/'));
  const checkErrors = checkRes.errors.filter(error => !(
    error.规则 === '目录.缺少固定根' && !hasRoleFiles && String(error.说明 ?? '').includes('“角色”')
  ));
  const missingRoots = FIXED_ROOTS.filter(root => !Object.keys(files).some(key => key.startsWith(`世界书/${root}/`)));
  if (missingRoots.some(root => root !== '角色' || hasRoleFiles)) {
    throw new Error(`角色卡转换缺少世界书固定根：${missingRoots.join('、')}`);
  }
  if (checkErrors.length > 0) {
    throw new Error(`角色卡转换为世界书后未通过静态检查：${formatYggIssues(checkErrors)}`);
  }

  // 11. 写入 规范/（文风 / 文本规范 / 配置.yaml）
  for (const style of stylePresets) {
    files[`规范/文风/${style.name}.md`] = stringifyNormPreset('文风', {标题: style.title, 简介: `自「${title}」提取的文风指引。`}, style.body);
  }
  for (const norm of textNormPresets) {
    files[`规范/文本规范/${norm.name}.md`] = stringifyNormPreset('文本规范', {标题: norm.title, 简介: `自「${title}」提取的通用叙事约束。`}, norm.body);
  }
  const defaultNormName = textNormPresets[0]?.name ?? null;
  const defaultStyleName = stylePresets.find(item => item.isDefaultEligible)?.name ?? null;
  if (defaultNormName || defaultStyleName) {
    files['规范/配置.yaml'] = stringifyNormsConfig({
      文本规范: defaultNormName ?? '关闭',
      文风: defaultStyleName ?? '不限定',
    });
  }

  // 12. 写入 卡面.yaml 与 来源资料/原卡拆包/
  const cardIdToken = makeSafeYggEntityId(primarySingleRoleId ?? title, new Set(), {fallbackPrefix: '导入', maxLen: 12});
  const rawFaceDesc = singleLine(overviewPreview) || `${title}。`;
  const faceObj = {
    卡ID: `yggdrasill.st.${cardIdToken}`,
    卡版本: String(card.character_version || '1.0.0'),
    名称: title,
    描述: clipSentence(rawFaceDesc, 200),
    开局: {
      开局时间: DEFAULT_START_TIME,
      ...(defaultPlanId ? {方案: defaultPlanId} : {}),
      玩家: {模式: '自建', 档案: {}},
    },
    开场白: defaultGreeting,
    ...(Object.keys(planOpenings).length > 0 ? {按方案: planOpenings} : {}),
  };
  files['卡面.yaml'] = formatAsYaml(faceObj);
  Object.assign(files, archive.files);

  return {
    ok: true,
    kind: 'sillytavern',
    cardForm,
    title,
    description: faceObj.描述,
    openingGreeting: defaultGreeting,
    files,
    originCard: null,
    manifest: archive.manifest,
    worldbookHash: null,
    programFingerprint: null,
    sandboxInit: sandbox,
    stats: {
      isolatedShellCount,
      locationCount: locations.length,
      factionCount: factions.length,
      roleCount: initialRoles.length,
      overflowRoleCount: overflowRoleEntries.length,
      stylePresetCount: stylePresets.length,
      textNormPresetCount: textNormPresets.length,
      openingPlanCount: validGreetings.length >= 2 ? Object.keys(planOpenings).length : 1,
      validGreetingCount: validGreetings.length,
    },
  };
}
