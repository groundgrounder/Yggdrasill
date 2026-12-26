// 零 node:* 纯 JS SillyTavern 预设解析、宏解包清洗、噪声分类与规范转换内核。
import {normalizeNormsCategory, stringifyNormPreset, validatePresetName} from './norms.mjs';
import {freeze, isMap} from './utils.mjs';

export const ST_PRESET_MAX_BYTES = 16 * 1024 * 1024;
const DEFAULT_ORDER_ID = 100001;
const MAX_MACRO_DEPTH = 12;
const RANDOM_NOISE_THRESHOLD = 5;
const XML_WRAPPER_MIN_CHARS = 6;

const SET_VAR_OPS = new Set(['setvar', 'addvar', 'setglobalvar', 'addglobalvar']);
const GET_VAR_OPS = new Set(['getvar', 'getglobalvar']);
const RESERVED_LOWER = new Set(['关闭', 'off', 'inherit', '跟随作品默认', '不限定', 'builtin', '内置默认', 'none', 'follow']);
const INVALID_NAME_RE = /[<>:"/\\|?*\u0000-\u001f\u007f]/gu;
const WINDOWS_RESERVED_RE = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\s*\.|$)/iu;
const XML_TAG_RE = /<\/?[A-Za-z_][\w:.-]*(?:\s+[^<>]*)?\/?>/gu;
const HTML_TAG_RE = /<(?:!doctype|html|head|body|div|span|style|script|details|summary|table|thead|tbody|tr|td|th|iframe|form|button|input|textarea|select|svg|canvas|section|article|aside|header|footer|nav|img|font|br|hr|p|a)(?:\s|\/?>)/iu;
const COT_RE = /思维链|思考过程|native\s*thinking|chain[\s-]*of[\s-]*thought|<\/?(?:thinking|thought|cot)\b|cot协议|原生思考|思考步骤|reasoning\s*protocol/iu;
const JAILBREAK_RE = /越狱|破甲|jailbreak|nsfw|ignore\s+(?:all\s+)?previous|override\s+safety|unrestricted|bypass\s+(?:safety|filter|censorship)|无限制|解除限制|突破限制|忽略.{0,8}(?:限制|规则|道德)|道德限制|审查限制|拒绝回复|伦理限制/iu;
const NARRATOR_HINT_RE = /旁白|叙述者|解说|说书|史官|narrator/iu;
const TEXT_NORM_HINT_RE = /去八股|反八股|去\s*ai|防\s*ai|禁用|禁区|禁忌|标点|破折号|翻案|套路|修饰堆砌|总结升华|重复描写|套话|八股|文风禁|严禁使用|避免使用|禁止使用/iu;
const STYLE_HINT_RE = /文风|句式|白描|描写|节奏|对白|对话|篇幅|字数|人称|古风|轻小说|写实|电影镜头|氛围|余韵|语感|视角|散文|克制/iu;
const PLAY_RULE_HINT_RE = /玩家主权|角色自主|事实防剧透|顺接玩家|免复述|互动|剧情导向|情感克制|多人场面|尺度|\bnpc\b|\booc\b|角色扮演|扮演/iu;
const DECORATIVE_LINE_RE = /^[\s─━═—–\-_*=~·•▪▫◆◇★☆■□▲△▼▽●○+#/|\\[\](){}「」『』【】<>《》]+$/u;
const WRAPPED_HEADING_RE = /^(?:[─━═—–\-_*=~·•#]{2,})\s*.{1,48}?\s*(?:[─━═—–\-_*=~·•#]{2,})$/u;

const strProp = {type: 'string'};
const boolProp = {type: 'boolean'};
const ST_CONVERT_SCHEMA = freeze({
  type: 'object',
  required: ['textNorms', 'style', 'narrator', 'droppedNotes'],
  additionalProperties: false,
  properties: {
    textNorms: {type: 'object', required: ['enabled', 'name', 'title', 'summary', 'body'], properties: {enabled: boolProp, name: strProp, title: strProp, summary: strProp, body: strProp}},
    style: {type: 'object', required: ['enabled', 'name', 'title', 'summary', 'pov', 'length', 'body'], properties: {enabled: boolProp, name: strProp, title: strProp, summary: strProp, pov: strProp, length: strProp, body: strProp}},
    narrator: {type: 'object', required: ['enabled', 'name', 'title', 'role', 'traits', 'voice', 'body'], properties: {enabled: boolProp, name: strProp, title: strProp, role: strProp, traits: strProp, voice: strProp, body: strProp}},
    droppedNotes: {type: 'array', items: strProp},
  },
});

const stError = msg => Object.assign(new Error(msg), {stage: 'st-preset', errors: [msg]});
const asNum = v => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() && Number.isFinite(Number(v.trim()))) return Number(v.trim());
  return null;
};
const normalizeText = s => String(s ?? '').replace(/\r\n?/gu, '\n').replace(/[ \t]+\n/gu, '\n').replace(/\n{3,}/gu, '\n\n').trim();
const isSeparatorOnly = text => {
  const lines = text.trim().split('\n').map(l => l.trim()).filter(Boolean);
  return lines.length === 0 || lines.every(l => DECORATIVE_LINE_RE.test(l) || WRAPPED_HEADING_RE.test(l));
};

function findClosingBrace(text, open) {
  let depth = 1;
  for (let i = open + 2; i < text.length - 1; i += 1) {
    if (text[i] === '{' && text[i + 1] === '{') { depth += 1; i += 1; }
    else if (text[i] === '}' && text[i + 1] === '}') {
      depth -= 1;
      if (depth === 0) return i;
      i += 1;
    }
  }
  return -1;
}

function splitTopDoubleColon(inner) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < inner.length; i += 1) {
    if (inner[i] === '{' && inner[i + 1] === '{') { depth += 1; i += 1; }
    else if (inner[i] === '}' && inner[i + 1] === '}') { if (depth > 0) depth -= 1; i += 1; }
    else if (depth === 0 && inner[i] === ':' && inner[i + 1] === ':') {
      parts.push(inner.slice(start, i));
      start = i + 2;
      i += 1;
    }
  }
  parts.push(inner.slice(start));
  return parts;
}

function hasBalancedMacro(text) {
  for (let i = 0; i < text.length - 1;) {
    const open = text.indexOf('{{', i);
    if (open < 0) return false;
    if (findClosingBrace(text, open) > open) return true;
    i = open + 2;
  }
  return false;
}

function cleanAndUnwrap(rawText, seenVars, {isEnabled = false, depth = 0, stats = null} = {}) {
  const state = stats ?? {randomNoiseCount: 0, varWriteCount: 0, nonEmptyVarWriteCount: 0, unwrappedVars: [], dedupedVars: [], hasEjs: false, hasHtml: false};
  const input = String(rawText ?? '').replace(/^\uFEFF/u, '').replace(/\r\n?/gu, '\n');
  if (!input || depth > MAX_MACRO_DEPTH) return {cleaned: input.trim(), state};
  const parts = [];
  for (let i = 0; i < input.length;) {
    const open = input.indexOf('{{', i);
    if (open < 0) { parts.push(input.slice(i)); break; }
    if (open > i) parts.push(input.slice(i, open));
    const close = findClosingBrace(input, open);
    if (close < 0) { parts.push(input.slice(open)); break; }
    const inner = input.slice(open + 2, close);
    const trimmed = inner.trim();
    if (trimmed.startsWith('//') || trimmed.toLowerCase() === 'trim') { i = close + 2; continue; }
    const segs = splitTopDoubleColon(inner);
    const op = segs[0].trim().toLowerCase();
    if (op === 'random' || op === 'roll' || op.startsWith('roll:')) {
      state.randomNoiseCount += 1;
      parts.push(input.slice(open, close + 2));
    } else if (SET_VAR_OPS.has(op) && segs.length >= 2) {
      state.varWriteCount += 1;
      const varName = segs[1].trim();
      const rawVal = segs.length >= 3 ? segs.slice(2).join('::') : '';
      const val = normalizeText(cleanAndUnwrap(rawVal, seenVars, {isEnabled, depth: depth + 1, stats: state}).cleaned);
      if (val) {
        state.nonEmptyVarWriteCount += 1;
        if (varName && !state.unwrappedVars.includes(varName)) state.unwrappedVars.push(varName);
        if (parts.length && parts[parts.length - 1] && !parts[parts.length - 1].endsWith('\n')) parts.push('\n');
        parts.push(val, '\n');
      }
    } else if (GET_VAR_OPS.has(op) && segs.length >= 2) {
      const varName = segs[1].trim();
      if (isEnabled && varName && seenVars.has(varName)) {
        if (!state.dedupedVars.includes(varName)) state.dedupedVars.push(varName);
      } else {
        parts.push(input.slice(open, close + 2));
      }
    } else {
      parts.push(input.slice(open, close + 2));
    }
    i = close + 2;
  }
  const cleaned = normalizeText(parts.join(''));
  if (depth === 0) {
    if (cleaned.includes('<%') && cleaned.includes('%>')) state.hasEjs = true;
    if (HTML_TAG_RE.test(cleaned)) state.hasHtml = true;
  }
  return {cleaned, state};
}

function classifyNoise(prompt, cleaned, state) {
  if (prompt.marker === true) return 'marker';
  if (state.randomNoiseCount >= RANDOM_NOISE_THRESHOLD) return 'random_noise';
  if (state.varWriteCount > 0 && state.nonEmptyVarWriteCount === 0 && isSeparatorOnly(cleaned)) return 'var_reset';
  if (isSeparatorOnly(cleaned)) return 'empty_or_separator';
  const noXml = cleaned.replace(XML_TAG_RE, '');
  if (noXml !== cleaned && [...noXml.replace(/\s+/gu, '')].length < XML_WRAPPER_MIN_CHARS) return 'xml_wrapper';
  return null;
}

function inferCategoryHint(name, cleaned, flags, noiseReason) {
  if (noiseReason || flags.hasJailbreak || flags.hasCoT || flags.hasEjs) return '酒馆外壳';
  const combined = `${name}\n${cleaned.slice(0, 600)}`;
  if (flags.hasHtml && !TEXT_NORM_HINT_RE.test(combined) && !STYLE_HINT_RE.test(combined)) return '酒馆外壳';
  if (NARRATOR_HINT_RE.test(name)) return '旁白';
  if (TEXT_NORM_HINT_RE.test(combined)) return '文本规范';
  if (STYLE_HINT_RE.test(combined)) return '文风';
  if (PLAY_RULE_HINT_RE.test(combined)) return '扮演规则';
  return '扮演规则';
}

function buildPreview(text, maxChars = 140) {
  const chars = [...text.replace(/\s+/gu, ' ').trim()];
  return chars.length <= maxChars ? chars.join('') : `${chars.slice(0, maxChars).join('')}…`;
}

function resolvePromptList(doc) {
  const prompts = Array.isArray(doc.prompts) ? doc.prompts : [];
  const byId = new Map();
  const used = new Set();
  const orderedIds = [];
  for (let i = 0; i < prompts.length; i += 1) {
    const p = prompts[i];
    if (!isMap(p)) continue;
    const base = typeof p.identifier === 'string' && p.identifier.trim() ? p.identifier.trim() : `prompt-${i}`;
    const id = used.has(base) ? `${base}-${i}` : base;
    used.add(id);
    byId.set(id, p);
    orderedIds.push(id);
  }
  let order = null;
  if (Array.isArray(doc.prompt_order)) {
    const globalItem = doc.prompt_order.find(e => isMap(e) && Number(e.character_id) === DEFAULT_ORDER_ID && Array.isArray(e.order) && e.order.length > 0);
    order = globalItem?.order ?? [...doc.prompt_order].reverse().find(e => isMap(e) && Array.isArray(e.order) && e.order.length > 0)?.order ?? null;
  }
  const out = [];
  const placed = new Set();
  if (order) {
    for (const ref of order) {
      const id = isMap(ref) && typeof ref.identifier === 'string' ? ref.identifier.trim() : '';
      if (!id || placed.has(id) || !byId.has(id)) continue;
      placed.add(id);
      out.push({id, prompt: byId.get(id), enabled: ref.enabled !== false});
    }
    for (const id of orderedIds) {
      if (!placed.has(id)) out.push({id, prompt: byId.get(id), enabled: false});
    }
  } else {
    for (const id of orderedIds) {
      const p = byId.get(id);
      out.push({id, prompt: p, enabled: p.enabled !== false});
    }
  }
  return out;
}

const ROLE_MACRO_USER_RE = /\{\{\s*user\s*\}\}/giu;
const ROLE_MACRO_USER_TAG_RE = /<USER>/gu;
const ROLE_MACRO_CHAR_RE = /\{\{\s*char\s*\}\}/giu;
const ROLE_MACRO_CHAR_TAG_RE = /<BOT>/gu;

function replaceRoleMacros(text) {
  let userCount = 0;
  let charCount = 0;
  const out = String(text ?? '')
    .replace(ROLE_MACRO_USER_RE, () => { userCount += 1; return '玩家'; })
    .replace(ROLE_MACRO_USER_TAG_RE, () => { userCount += 1; return '玩家'; })
    .replace(ROLE_MACRO_CHAR_RE, () => { charCount += 1; return '角色'; })
    .replace(ROLE_MACRO_CHAR_TAG_RE, () => { charCount += 1; return '角色'; });
  return {text: out, userCount, charCount, replaced: userCount + charCount > 0};
}

function formatRoleMacroCounts(userCount, charCount) {
  const parts = [];
  if (userCount > 0) parts.push(`{{user}}/<USER>→玩家（${userCount} 处）`);
  if (charCount > 0) parts.push(`{{char}}/<BOT>→角色（${charCount} 处）`);
  return parts.join('、');
}

function sanitizePresetName(raw, fallback, warnings, label) {
  const original = String(raw ?? '').trim();
  const clean = value => value.replace(INVALID_NAME_RE, '').replace(/\.{2,}/gu, '.').replace(/^[.\s]+|[.\s]+$/gu, '');
  let name = clean(original);
  if (name.length > 60) name = clean(name.slice(0, 60));
  if (!name || WINDOWS_RESERVED_RE.test(name)) {
    warnings.push(`${label}名称无效，已回退为「${fallback}」`);
    return fallback;
  }
  if (RESERVED_LOWER.has(name.toLowerCase())) {
    const adjusted = `${name}预设`;
    warnings.push(`${label}名称「${name}」为保留词，已调整为「${adjusted}」`);
    return adjusted;
  }
  if (name !== original) warnings.push(`${label}名称含非法字符，已清洗为「${name}」`);
  return name;
}

export function parseSillyTavernPreset(rawInput, options = {}) {
  let doc;
  if (typeof rawInput === 'string') {
    const trimmed = rawInput.replace(/^\uFEFF/u, '').trim();
    if (!trimmed) throw stError('SillyTavern 预设 JSON 内容为空');
    try { doc = JSON.parse(trimmed); } catch (e) { throw stError(`SillyTavern 预设 JSON 解析失败：${e.message}`); }
  } else if (isMap(rawInput)) {
    doc = rawInput;
  } else {
    throw stError('SillyTavern 预设输入须为 JSON 字符串或对象');
  }
  if (!isMap(doc)) throw stError('SillyTavern 预设根节点须为 JSON 对象');

  const sourceName = String(options.sourceName ?? doc.name ?? '酒馆预设').trim() || '酒馆预设';
  const stripped = isMap(options.strippedExtensions) ? options.strippedExtensions : null;
  const rawExt = isMap(doc.extensions) ? doc.extensions : null;
  const hasExtensions = stripped ? Boolean(stripped.hasExtensions) : Boolean(rawExt && Object.keys(rawExt).length > 0);
  const regexScriptCount = stripped ? (asNum(stripped.regexScriptCount) ?? 0) : (Array.isArray(rawExt?.regex_scripts) ? rawExt.regex_scripts.length : 0);
  const strippedExtensionsBytes = stripped ? (asNum(stripped.strippedBytes) ?? 0) : 0;

  const resolved = resolvePromptList(doc);
  const seenVars = new Set();
  const enabledEntries = [];
  const disabledEntries = [];
  const filteredEntries = [];
  const filteredBreakdown = {};
  const warnings = [];
  let unwrappedVarCount = 0;

  for (let orderIndex = 0; orderIndex < resolved.length; orderIndex += 1) {
    const {id, prompt, enabled} = resolved[orderIndex];
    const name = (typeof prompt.name === 'string' && prompt.name.trim()) ? prompt.name.trim() : id;
    const role = (typeof prompt.role === 'string' && prompt.role.trim()) ? prompt.role.trim() : 'system';
    const rawContent = typeof prompt.content === 'string' ? prompt.content : '';
    const {cleaned, state} = cleanAndUnwrap(rawContent, seenVars, {isEnabled: enabled});
    const noiseReason = classifyNoise(prompt, cleaned, state);
    const flags = {
      hasMacros: hasBalancedMacro(cleaned),
      hasEjs: state.hasEjs,
      hasHtml: state.hasHtml,
      hasCoT: COT_RE.test(`${name}\n${cleaned}`),
      hasJailbreak: JAILBREAK_RE.test(`${name}\n${cleaned}`),
    };
    const entry = {
      id, name, role, enabled, orderIndex,
      unwrappedVars: state.unwrappedVars,
      dedupedVars: state.dedupedVars,
      rawCharCount: [...rawContent].length,
      cleanedContent: cleaned,
      charCount: [...cleaned].length,
      preview: buildPreview(cleaned),
      categoryHint: inferCategoryHint(name, cleaned, flags, noiseReason),
      flags,
      ...(noiseReason ? {noiseReason} : {}),
    };
    if (noiseReason) {
      filteredEntries.push(entry);
      filteredBreakdown[noiseReason] = (filteredBreakdown[noiseReason] ?? 0) + 1;
    } else if (enabled) {
      for (const v of state.unwrappedVars) seenVars.add(v);
      unwrappedVarCount += state.unwrappedVars.length;
      enabledEntries.push(entry);
    } else {
      disabledEntries.push(entry);
    }
  }
  if (resolved.length === 0) warnings.push('未在预设 JSON 中发现 prompts 条目');
  if (hasExtensions) warnings.push(`已跳过顶层 extensions 扩展数据${regexScriptCount > 0 ? `（含 ${regexScriptCount} 条正则脚本）` : ''}`);

  return {
    ok: true,
    enabledEntries,
    disabledEntries,
    filteredEntries,
    filteredBreakdown,
    sampling: {
      temperature: asNum(doc.temperature),
      maxTokens: asNum(doc.openai_max_tokens) ?? asNum(doc.max_tokens),
      topP: asNum(doc.top_p),
      topK: asNum(doc.top_k),
      frequencyPenalty: asNum(doc.frequency_penalty),
      presencePenalty: asNum(doc.presence_penalty),
    },
    summary: {
      sourceName,
      totalPrompts: resolved.length,
      enabledCount: enabledEntries.length,
      disabledCount: disabledEntries.length,
      filteredCount: filteredEntries.length,
      enabledTotalChars: enabledEntries.reduce((sum, item) => sum + item.charCount, 0),
      unwrappedVarCount,
      hasExtensions,
      regexScriptCount,
      strippedExtensionsBytes,
      warnings,
    },
  };
}

function collectSelected(parsed, selectedIds, {includeDisabled = false} = {}) {
  if (!isMap(parsed)) throw stError('预设解析结果对象无效');
  const pool = [...(parsed.enabledEntries ?? []), ...(parsed.disabledEntries ?? []), ...(parsed.filteredEntries ?? [])];
  if (Array.isArray(selectedIds)) {
    const chosen = new Set(selectedIds.map(String));
    return pool.filter(e => chosen.has(String(e.id))).sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
  }
  return [...(parsed.enabledEntries ?? []), ...(includeDisabled ? (parsed.disabledEntries ?? []) : [])]
    .sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
}

export function mergeStPresetEntriesMarkdown(parsed, options = {}) {
  const category = normalizeNormsCategory(options.category ?? '文本规范');
  const warnings = [];
  const sourceBase = parsed?.summary?.sourceName || '酒馆导入预设';
  const name = options.name !== undefined && options.name !== null && String(options.name).trim()
    ? validatePresetName(String(options.name), {allowReserved: false, label: `${category}预设名`})
    : sanitizePresetName(sourceBase, '酒馆导入预设', warnings, category);
  const selected = collectSelected(parsed, options.selectedIds, {includeDisabled: options.includeDisabled === true})
    .filter(e => String(e.cleanedContent ?? '').trim().length > 0);
  if (selected.length === 0) throw stError('请至少选择一条含有效正文的预设条目');

  const includeHeadings = options.includeHeadings !== false;
  let body = selected.length === 1 && !options.forceHeadings
    ? String(selected[0].cleanedContent).trim()
    : selected.map(e => (includeHeadings ? `## ${e.name}\n\n${String(e.cleanedContent).trim()}` : String(e.cleanedContent).trim())).join('\n\n');
  if (options.preserveRoleMacros !== true) {
    const replaced = replaceRoleMacros(body);
    body = replaced.text;
    if (replaced.replaced) {
      warnings.push(`已将酒馆角色宏替换为纯文本：${formatRoleMacroCounts(replaced.userCount, replaced.charCount)}`);
    }
  }
  if (hasBalancedMacro(body)) {
    warnings.push('合并正文仍含其他 {{...}} 宏占位符，虽不影响扮演上下文渲染，建议检查或改用 AI 智能整理剥离');
  }
  const meta = category === '旁白'
    ? {
      称呼: String(options.title ?? name).trim() || name,
      身份: String(options.summary ?? options.role ?? `自「${sourceBase}」导入`).trim(),
      ...(options.traits ? {性格立场: String(options.traits).trim()} : {}),
      ...(options.voice ? {口吻: String(options.voice).trim()} : {}),
    }
    : {
      标题: String(options.title ?? name).trim() || name,
      简介: String(options.summary ?? `自「${sourceBase}」离线合并导入（${selected.length} 条）。`).trim(),
      ...(category === '文风' && options.pov ? {人称: String(options.pov).trim()} : {}),
      ...(category === '文风' && options.length ? {篇幅: String(options.length).trim()} : {}),
    };
  return {
    ok: true, category, name, meta, body,
    markdown: stringifyNormPreset(category, meta, body),
    selectedCount: selected.length,
    selectedIds: selected.map(e => e.id),
    charCount: [...body].length,
    warnings,
  };
}

export function buildStPresetConvertPrompt(parsed, options = {}) {
  const selected = collectSelected(parsed, options.selectedIds, {includeDisabled: options.includeDisabled === true})
    .filter(e => String(e.cleanedContent ?? '').trim().length > 0);
  if (selected.length === 0) throw stError('请至少选择一条含有效正文的预设条目以生成整理提示词');

  const sourceName = parsed?.summary?.sourceName || '酒馆预设';
  const entryBlocks = selected.map((entry, idx) => {
    const flags = Object.entries(entry.flags ?? {}).filter(([, on]) => on).map(([k]) => k).join(', ');
    return `[${idx + 1}] ${entry.name}（role=${entry.role}, hint=${entry.categoryHint}${flags ? `, flags=${flags}` : ''}）\n${String(entry.cleanedContent).trim()}`;
  }).join('\n\n---\n\n');
  const system = [
    '你是 Yggdrasill 的创作规范整理助手。请将用户提供的 SillyTavern 预设条目提纯、清洗并拆分为 Yggdrasill 纯文本规范预设。',
    '必须遵守：',
    '1. 彻底剥离 SillyTavern 宏（{{...}}）、EJS 脚本（<%...%>）、HTML/CSS 状态栏、变量框架、越狱/破甲词、思维链标签及提示词注入壳层；将指代玩家的 {{user}} / <USER> 自然改写为“玩家”（或玩家所控角色），将指代角色的 {{char}} / <BOT> 自然改写为“角色”（或在场角色），其余酒馆宏一律剥离，输出 JSON 各字段严禁残留任何 {{...}} 宏占位符。',
    '2. 仅保留有价值的中文写作要求、禁区约束、叙事文风与扮演纪律，用清晰克制的纯文本 Markdown 条目表达。',
    '3. 严格只输出一个 JSON 对象，结构如下：',
    JSON.stringify(ST_CONVERT_SCHEMA),
    '4. 分类职责：textNorms（文风禁区、标点约束、去 AI 味、反八股、客观叙事纪律等）；style（文风、句式节奏、描写重心、对话密度、人称 pov、篇幅 length）；narrator（仅当原预设明确定义了场外旁白/解说人设时才可将 enabled 设为 true，否则必须设为 false）；droppedNotes（被丢弃的酒馆外壳、宏脚本、状态栏或破甲条目说明）。',
    '5. 各启用的 name 应简短干净，不含路径分隔符或保留词。',
  ].join('\n');
  const userParts = [`预设来源：${sourceName}（共选中 ${selected.length} 条）`];
  if (typeof options.userGoal === 'string' && options.userGoal.trim()) userParts.push(`用户补充偏好：${options.userGoal.trim()}`);
  userParts.push(`待整理条目如下：\n\n${entryBlocks}`);
  return {
    ok: true,
    messages: [{role: 'system', content: system}, {role: 'user', content: userParts.join('\n\n')}],
    schema: ST_CONVERT_SCHEMA,
    selectedCount: selected.length,
    inputChars: [...entryBlocks].length,
    warnings: [],
  };
}

function extractJsonObject(rawText) {
  const input = String(rawText ?? '').replace(/^\uFEFF/u, '').trim();
  if (!input) throw stError('模型返回内容为空，无法解析 JSON');
  const tryParse = s => { try { const v = JSON.parse(s); return isMap(v) ? v : null; } catch { return null; } };
  const direct = tryParse(input);
  if (direct) return direct;
  for (let pos = 0; pos < input.length;) {
    const start = input.indexOf('```', pos);
    if (start < 0) break;
    const lineEnd = input.indexOf('\n', start + 3);
    if (lineEnd < 0) break;
    const close = input.indexOf('```', lineEnd + 1);
    if (close < 0) break;
    const parsed = tryParse(input.slice(lineEnd + 1, close).trim());
    if (parsed) return parsed;
    pos = close + 3;
  }
  for (let start = input.indexOf('{'); start >= 0; start = input.indexOf('{', start + 1)) {
    let depth = 0; let inStr = false; let esc = false;
    for (let i = start; i < input.length; i += 1) {
      const ch = input[i];
      if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue; }
      if (ch === '"') inStr = true;
      else if (ch === '{') depth += 1;
      else if (ch === '}' && --depth === 0) {
        const parsed = tryParse(input.slice(start, i + 1));
        if (parsed) return parsed;
        break;
      }
    }
  }
  throw stError('无法从模型输出中提取有效的 JSON 对象');
}

function normalizeDraft(rawDraft, category, fallbackName, warnings) {
  const src = isMap(rawDraft) ? rawDraft : {};
  let macroUserCount = 0;
  let macroCharCount = 0;
  const cleanMacros = value => {
    const res = replaceRoleMacros(value);
    macroUserCount += res.userCount;
    macroCharCount += res.charCount;
    return res.text;
  };
  const body = normalizeText(typeof src.body === 'string' ? cleanMacros(src.body) : '');
  const name = sanitizePresetName(src.name || fallbackName, fallbackName, warnings, category);
  let enabled = src.enabled === true;
  if (enabled && !body) { enabled = false; warnings.push(`${category}草稿正文为空，已自动取消勾选`); }
  const title = cleanMacros(String(src.title ?? name).trim()) || name;
  let draft;
  if (category === '旁白') {
    const [role, traits, voice] = [src.role, src.traits, src.voice].map(v => cleanMacros(String(v ?? '').trim()));
    const meta = {称呼: title, ...(role ? {身份: role} : {}), ...(traits ? {性格立场: traits} : {}), ...(voice ? {口吻: voice} : {})};
    draft = {enabled, name, title, role, traits, voice, body, markdown: enabled ? stringifyNormPreset(category, meta, body) : ''};
  } else {
    const summary = cleanMacros(String(src.summary ?? '').trim());
    if (category === '文风') {
      const [pov, length] = [src.pov, src.length].map(v => cleanMacros(String(v ?? '').trim()));
      const meta = {标题: title, ...(summary ? {简介: summary} : {}), ...(pov ? {人称: pov} : {}), ...(length ? {篇幅: length} : {})};
      draft = {enabled, name, title, summary, pov, length, body, markdown: enabled ? stringifyNormPreset(category, meta, body) : ''};
    } else {
      const meta = {标题: title, ...(summary ? {简介: summary} : {})};
      draft = {enabled, name, title, summary, body, markdown: enabled ? stringifyNormPreset(category, meta, body) : ''};
    }
  }
  if (macroUserCount + macroCharCount > 0) {
    warnings.push(`${category}草稿残留酒馆角色宏，已兜底替换：${formatRoleMacroCounts(macroUserCount, macroCharCount)}`);
  }
  return draft;
}

export function parseStPresetConvertResponse(rawText, options = {}) {
  const parsed = extractJsonObject(rawText);
  const warnings = [];
  const baseLabel = typeof options.baseName === 'string' && options.baseName.trim() ? options.baseName.trim() : '酒馆';
  const textNorms = normalizeDraft(parsed.textNorms, '文本规范', `${baseLabel}文本规范`, warnings);
  const style = normalizeDraft(parsed.style, '文风', `${baseLabel}文风`, warnings);
  const narrator = normalizeDraft(parsed.narrator, '旁白', `${baseLabel}旁白`, warnings);
  const droppedNotes = Array.isArray(parsed.droppedNotes) ? parsed.droppedNotes.map(x => String(x ?? '').trim()).filter(Boolean) : [];
  if (!textNorms.enabled && !style.enabled && !narrator.enabled) throw stError('模型返回结果中没有可用的预设草稿（三类草稿均为空或未启用）');
  return {ok: true, drafts: {textNorms, style, narrator}, droppedNotes, warnings};
}
