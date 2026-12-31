// 零 node:* 纯 JS 创作规范多预设池、三级继承解析与结尾行动选项剥离内核。
import {
  denormalizeGuidelinesConfigToEnglish,
  denormalizeGuidelinesMetaToEnglish,
  GUIDELINES_META_KEY_MAP,
  GUIDELINES_SUBDIR_EN_TO_ZH,
  GUIDELINES_SUBDIR_ZH_TO_EN,
  normalizeGuidelinesConfig,
  normalizeGuidelinesMeta,
} from './schema-i18n.mjs';
import {codepointCompare, freeze, has, isMap, isText} from './utils.mjs';
import {parseYaml, stringifyYaml} from './yaml.mjs';

export const NORMS_CATEGORIES = freeze(['文本规范', '文风', '旁白']);

export const DEFAULT_NORMS_CONFIG = freeze({
  文本规范: '关闭',
  文风: '不限定',
});

const CATEGORY_ALIASES = new Map([
  ['文本规范', '文本规范'],
  ['text-norms', '文本规范'],
  ['text_norms', '文本规范'],
  ['textnorms', '文本规范'],
  ['norms', '文本规范'],
  ['rules', '文本规范'],
  ['rule', '文本规范'],
  ['writing_rules', '文本规范'],
  ['writing-rules', '文本规范'],
  ['文风', '文风'],
  ['style', '文风'],
  ['styles', '文风'],
  ['旁白', '旁白'],
  ['narrator', '旁白'],
  ['narrators', '旁白'],
  ['narrator-persona', '旁白'],
  ['narratorpersona', '旁白'],
]);

const RESERVED_PRESET_LOWER = new Set([
  '关闭',
  'off',
  'inherit',
  '跟随作品默认',
  '不限定',
  'unrestricted',
  'builtin',
  '内置默认',
  'none',
  'follow',
]);

const CATEGORY_META_KEYS = freeze({
  文本规范: freeze(['标题', '简介']),
  文风: freeze(['标题', '简介', '人称', '篇幅']),
  旁白: freeze(['称呼', '身份', '性格立场', '口吻']),
});

const CONFIG_KEYS = new Set(['文本规范', '文风', '旁白']);
const WINDOWS_RESERVED_RE = /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\s*\.|$)/iu;
const INVALID_NAME_CHAR_RE = /[<>:"/\\|?*\u0000-\u001f\u007f]/u;
const DIVIDER_LINE_RE = /^[ \t]*([-*_])\1{2,}[ \t]*$/u;
const OPTION_LEAD_RE = /^[ \t]*(?:(?:你可以(?:选择|尝试)?|行动参考|可选行动|行动选项|可选操作|下一步(?:行动)?|你的选择|可供参考)[：:]|(?:suggested actions|action choices|choices|available actions|possible actions|next actions|your options|your choices|what do you do|what will you do|you may|you can)[：:?？])[ \t]*$/iu;
const OPTION_ITEM_RE = /^[ \t]*(?:[（(](\d+)[)）]|[【\[](\d+)[】\]]|(\d+)[.、)）])[ \t]*(.+)$/u;
const MARKDOWN_HEADING_RE = /^[ \t]*#{1,6}[ \t]+/u;

function normsError(message) {
  return Object.assign(new Error(message), {stage: 'norms', errors: [message]});
}

function normalizeTextNormsBody(text) {
  return String(text ?? '').replace(/^\uFEFF/u, '').replace(/\r\n/gu, '\n').replace(/\r/gu, '\n').trim();
}

export function normalizeNormsCategory(raw) {
  if (typeof raw !== 'string') {
    throw normsError(`预设分类须为字符串，可选值：${NORMS_CATEGORIES.join(' / ')}`);
  }
  const key = raw.trim();
  const matched = CATEGORY_ALIASES.get(key) ?? CATEGORY_ALIASES.get(key.toLowerCase());
  if (!matched) {
    throw normsError(`未知预设分类「${raw}」，可选值：文本规范（text-norms）/ 文风（style）/ 旁白（narrator）`);
  }
  return matched;
}

export function validatePresetName(raw, {allowReserved = false, label = '预设名'} = {}) {
  if (typeof raw !== 'string') throw normsError(`${label}须为字符串`);
  const trimmed = raw.trim();
  if (!trimmed) throw normsError(`${label}不能为空`);
  if (trimmed !== raw && /[\r\n]/u.test(raw)) throw normsError(`${label}不得包含换行符`);
  if (trimmed.length > 120) throw normsError(`${label}过长（最多 120 字符）：${trimmed}`);
  if (trimmed.startsWith('.') || trimmed.endsWith('.') || trimmed === '..' || trimmed.includes('..')) {
    throw normsError(`非法${label}（禁止首尾点或 ..）：${trimmed}`);
  }
  if (INVALID_NAME_CHAR_RE.test(trimmed)) {
    throw normsError(`非法${label}（包含路径分隔或非法字符）：${trimmed}`);
  }
  if (WINDOWS_RESERVED_RE.test(trimmed)) {
    throw normsError(`非法${label}（Windows 保留名）：${trimmed}`);
  }
  if (!allowReserved && RESERVED_PRESET_LOWER.has(trimmed.toLowerCase())) {
    throw normsError(`非法${label}（不得占用保留词「${trimmed}」）`);
  }
  return trimmed;
}

export const BUILTIN_TEXT_NORMS = freeze([
  {
    id: 'builtin',
    name: '内置默认',
    aliases: ['builtin', '内置默认', 'Built-in Default', 'built-in default'],
    category: '文本规范',
    source: 'builtin',
    readonly: true,
    meta: {
      标题: '内置默认',
      简介: '面向叙事正文与续写改编的标点、套话禁区与视角收束规范（不限制自然分段）。',
    },
    i18n: {
      en: {
        title: 'Built-in Default',
        summary: 'Punctuation, anti-cliche, and closing-perspective rules for narrative prose and adaptations.',
        body: [
          '1. Punctuation & syntax: Avoid using em dashes (—) for explanations, pivots, or trailing pauses; avoid mechanical "not A, but B" / "rather than X, it was Y" contrasts; keep phrasing natural and idiomatic.',
          '2. Cliches & micro-expressions: Avoid vague hedging ("somehow", "almost", "seemed to", "as if"); avoid worn-out metaphors, stock physiological tells (smirking slightly, eyes flashing, pupils dilating, swallowing hard, knuckles turning white, air freezing), and hollow precision timings (e.g., "gazed for 1.5 seconds").',
          '3. Perspective & closing: Avoid false subjects and write direct character actions; never foreshadow future events from an omniscient vantage; end paragraphs and turns on concrete action, objects, or dialogue without moralizing or lyrical wrap-ups.',
        ].join('\n'),
      },
    },
    body: [
      '1. 标点与句式：不用破折号（——）作解释、转折或拖腔；不用「不是 A，而是 B」「与其说……不如说……」机械否定对比；避免生硬翻译腔。',
      '2. 套话与微表情禁区：不用虚指模糊词（似乎 / 几乎 / 仿佛 / 如同 / 宛如）；不用陈旧比喻与八股微表情或生理套话（嘴角微微上扬 / 嘴角勾起弧度 / 眼中闪过一丝 / 瞳孔微缩 / 喉结滚动 / 指节发白 / 心湖泛起涟漪 / 空气仿佛凝固 / 万念俱灰）及空洞精确数字（如目光停留 1.5 秒）。',
      '3. 视角与收束：不用假性主体，直接写人物动作；不写上帝视角剧透预告；段末与轮末自然停在具体动作、器物或对白上，不做点题升华或抒情总结。',
    ].join('\n'),
  },
]);

export const BUILTIN_STYLE_PRESETS = freeze([
  {
    id: '冷峻简练',
    name: '冷峻简练',
    aliases: ['冷峻简练', 'Crisp & Minimal', 'crisp & minimal'],
    category: '文风',
    source: 'builtin',
    readonly: true,
    meta: {
      标题: '冷峻简练',
      简介: '短句白描，少形容词与心理铺陈，用动作、器物和结果说话。',
    },
    i18n: {
      en: {
        title: 'Crisp & Minimal',
        summary: 'Lean, verb-driven sentences with sparse adjectives; let action, objects, and outcomes speak.',
        body: [
          'Drive the prose with short sentences and strong verbs; strip excess modifiers and emotional adjectives.',
          'Keep environmental detail to physical facts that affect judgment or action; reveal feeling through pauses, placement of objects, and terse phrasing.',
          'Keep the pacing brisk and paragraphs clean; land turns and conflicts directly without over-explaining.',
        ].join('\n'),
      },
    },
    body: [
      '以短句和动词驱动叙事，删去多余修饰与情绪形容词。',
      '环境描写只保留影响判断与行动的物理细节，情绪通过动作停顿、器物摆放与对白措辞显露。',
      '节奏利落，段落干净，冲突转折直接落下，不做多余解释。',
    ].join('\n'),
  },
  {
    id: '轻对话感',
    name: '轻对话感',
    aliases: ['轻对话感', 'Dialogue-Driven', 'dialogue-driven'],
    category: '文风',
    source: 'builtin',
    readonly: true,
    meta: {
      标题: '轻对话感',
      简介: '提高对白密度与交锋节奏，台词自然口语，旁白简省明快。',
    },
    i18n: {
      en: {
        title: 'Dialogue-Driven',
        summary: 'Higher dialogue density and crisp banter with natural speech and light, agile narration.',
        body: [
          'Increase the share of dialogue so character traits, motives, and shifting relationships emerge through back-and-forth exchange.',
          'Fit each line to the speaker and moment with natural spoken cadence; avoid long monologues or lecturing.',
          'Keep narration nimble and concise, handling expression, blocking, and key physical reactions.',
        ].join('\n'),
      },
    },
    body: [
      '适当提高对白占比，让人物个性、意图和关系变化通过来回接话呈现。',
      '台词贴合角色身份与当下处境，保持口语弹性，避免长篇独白或说教。',
      '旁白轻快简洁，集中承接神态、走位和关键动作反馈。',
    ].join('\n'),
  },
  {
    id: '电影感慢节奏',
    name: '电影感慢节奏',
    aliases: ['电影感慢节奏', 'Cinematic Slow Burn', 'cinematic slow burn'],
    category: '文风',
    source: 'builtin',
    readonly: true,
    meta: {
      标题: '电影感慢节奏',
      简介: '注重景别切换、光影声响与动作留白，营造沉静的临场质感。',
    },
    i18n: {
      en: {
        title: 'Cinematic Slow Burn',
        summary: 'Deliberate framing, light, ambient sound, and pauses that build quiet immersion.',
        body: [
          'Move through scenes like camera framing: establish light, space, and ambient sound before narrowing onto small gestures and sightlines.',
          'Allow breathing room and pauses between beats, carrying tension through silence, slight object motion, and shifting atmosphere.',
          'Slow the build-up before turning points so decisive actions and single lines land clearly.',
        ].join('\n'),
      },
    },
    body: [
      '按镜头远近推进画面，先立空间光影与背景声响，再收拢到具体人物的细小动作与视线落点。',
      '允许场景间留有呼吸和停顿，以沉默、器物微动和环境变化承载情绪张力。',
      '放慢高潮前的铺排，让关键动作与一句台词在蓄力后清晰落定。',
    ].join('\n'),
  },
  {
    id: '古风古典',
    name: '古风古典',
    aliases: ['古风古典', 'Classical Literary', 'classical literary'],
    category: '文风',
    source: 'builtin',
    readonly: true,
    meta: {
      标题: '古风古典',
      简介: '半文半白，讲究称谓礼数、器物雅称与章法节制，避免生造堆砌。',
    },
    i18n: {
      en: {
        title: 'Classical Literary',
        summary: 'Measured, classic register attentive to forms of address, etiquette, and restraint.',
        body: [
          'Adopt a poised, classical literary tone rooted in traditional narrative craft, favoring crisp cadence and period-appropriate diction without obscurity.',
          'Keep speech and conduct faithful to social rank, etiquette, and setting; avoid modern slang or jarring anachronisms.',
          'Evoke scenery and sentiment with restraint rather than ornate excess; keep events and human stakes at the spine.',
        ].join('\n'),
      },
    },
    body: [
      '行文端雅沉稳，语词取法白话古典小说传统，适度点缀文言虚词与古雅器物称谓，确保读来流畅自然。',
      '人物言行符合礼制、辈分与场合分寸，忌出现现代网络腔或译制句式。',
      '写景与抒意点到即止，忌空洞辞藻堆砌，叙事仍以人事脉络为骨。',
    ].join('\n'),
  },
  {
    id: '克制悬疑',
    name: '克制悬疑',
    aliases: ['克制悬疑', 'Restrained Suspense', 'restrained suspense'],
    category: '文风',
    source: 'builtin',
    readonly: true,
    meta: {
      标题: '克制悬疑',
      简介: '控速放线索，保持信息不对称与冷静观察，以反常细节制造张力。',
    },
    i18n: {
      en: {
        title: 'Restrained Suspense',
        summary: 'Measured clue release, information asymmetry, and cool observation built on subtle anomalies.',
        body: [
          'Keep narration cool and restrained rather than shouting danger; let unease gather inside small anomalies, conflicting accounts, and guarded silences.',
          'Pace information tightly: show only what the current viewpoint can observe, without tipping off answers early.',
          'Close beats on unresolved details or abruptly halted actions to sustain quiet pressure.',
        ].join('\n'),
      },
    },
    body: [
      '保持叙述冷静克制，避免直接渲染惊悚或大喊危机，将不安藏在反常细节、矛盾证词与刻意遮掩的空白里。',
      '严格控制信息释放节奏，只呈现当前视角能察觉的蛛丝马迹，不提前点破答案。',
      '句末多收在未解的异常现象或突然沉默的动作上，维持隐约压迫感。',
    ].join('\n'),
  },
  {
    id: '轻松群像',
    name: '轻松群像',
    aliases: ['轻松群像', 'Lively Ensemble', 'lively ensemble'],
    category: '文风',
    source: 'builtin',
    readonly: true,
    meta: {
      标题: '轻松群像',
      简介: '多角色互动鲜活，善用性格反差、小插曲与生活气营造明快氛围。',
    },
    i18n: {
      en: {
        title: 'Lively Ensemble',
        summary: 'Warm, buoyant group dynamics powered by contrasting personalities, small mishaps, and lived-in detail.',
        body: [
          'Bring out each character\'s distinct voice, habits, and private agenda so group scenes spark with natural chemistry and light humor.',
          'Use everyday errands, minor misunderstandings, and quick interruptions to give scenes warmth and lived-in texture.',
          'Even in tense moments, leave room for banter and care while keeping stakes grounded and sincere.',
        ].join('\n'),
      },
    },
    body: [
      '突出在场各人的不同性格、说话习惯与小算盘，让众人互动产生自然的化学反应与轻幽默。',
      '善用日常琐事、误会插曲与抢白打趣调节节奏，使场景饱满有烟火气。',
      '即便在紧张事务中也可保留角色间的关照与拌嘴，但关键处不失分寸与诚意。',
    ].join('\n'),
  },
]);

export const BUILTIN_NARRATOR_PRESETS = freeze([
  {
    id: '客观史官',
    name: '客观史官',
    aliases: ['客观史官', 'Impartial Chronicler', 'impartial chronicler'],
    category: '旁白',
    source: 'builtin',
    readonly: true,
    meta: {
      称呼: '史官',
      身份: '秉笔直书的旁观史官',
      性格立场: '冷静克制，重因果与时序，不偏袒任何一方',
      口吻: '平实雅正，简省议论，偶以一句冷笔点出局势反差',
    },
    i18n: {
      en: {
        title: 'Impartial Chronicler',
        summary: 'An observant historian recording events faithfully in order.',
        name: 'Chronicler',
        role: 'An observant historian recording events faithfully',
        traits: 'Calm and restrained, attentive to cause and chronology, partial to no side',
        voice: 'Plain, dignified, sparing of commentary, occasionally noting stark irony in a single dry line',
        body: 'Frame background and transitions with the detached clarity of a chronicle, never speaking feelings for characters or hinting at events yet to occur.',
      },
    },
    body: '以编年与纪事的冷静视角交代局势背景与必要过渡，不替角色抒情，也不泄露未发生的后事。',
  },
  {
    id: '场外吐槽役',
    name: '场外吐槽役',
    aliases: ['场外吐槽役', 'Wry Commentator', 'wry commentator'],
    category: '旁白',
    source: 'builtin',
    readonly: true,
    meta: {
      称呼: '场外解说',
      身份: '坐在幕布外的局外观众',
      性格立场: '敏锐机灵，善抓人物反差与尴尬瞬间，但不剧透不护短',
      口吻: '口语轻快，点到即止的冷幽默，绝不抢占正文重心',
    },
    i18n: {
      en: {
        title: 'Wry Commentator',
        summary: 'A sharp-eyed spectator perched just beyond the curtain.',
        name: 'Commentator',
        role: 'A sharp-eyed spectator perched just beyond the curtain',
        traits: 'Quick-witted, observant of contradictions and awkward moments, never spoiling or playing favorites',
        voice: 'Light, conversational, deadpan humor delivered sparingly without stealing focus from the scene',
        body: 'Slip in brief dry asides at scene shifts or ironic contrasts while keeping the narrative itself grounded and leaving in-world behavior undisturbed.',
      },
    },
    body: '在场景转换或人物言行反差处简短插科打诨，正文主体依然保持扎实叙事，不干扰世界内人物行为。',
  },
]);

export const BUILTIN_NORMS_PRESETS = freeze({
  文本规范: BUILTIN_TEXT_NORMS,
  文风: BUILTIN_STYLE_PRESETS,
  旁白: BUILTIN_NARRATOR_PRESETS,
});

function cloneI18n(i18n) {
  if (!isMap(i18n)) return undefined;
  const out = {};
  for (const [lang, entry] of Object.entries(i18n)) {
    if (isMap(entry)) out[lang] = {...entry};
  }
  return Object.keys(out).length ? out : undefined;
}

function clonePreset(preset) {
  const i18n = cloneI18n(preset.i18n);
  return {
    id: preset.id,
    name: preset.name,
    aliases: [...(preset.aliases ?? [preset.name])],
    category: preset.category,
    source: preset.source,
    readonly: preset.readonly,
    ...(preset.overridesBuiltin ? {overridesBuiltin: true} : {}),
    ...(preset.path ? {path: preset.path} : {}),
    meta: {...preset.meta},
    ...(i18n ? {i18n} : {}),
    body: preset.body,
  };
}

function getBuiltinPreset(category, nameOrId) {
  const list = BUILTIN_NORMS_PRESETS[category] ?? [];
  const raw = String(nameOrId ?? '').trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  return list.find(item =>
    item.name === raw ||
    item.id === raw ||
    item.aliases.some(alias => alias.toLowerCase() === lower),
  ) ?? null;
}

export function normalizeTextNormsValue(raw, {allowFollow = false} = {}) {
  if (raw === undefined || raw === null) return allowFollow ? '跟随作品默认' : '关闭';
  if (typeof raw !== 'string') throw normsError('文本规范绑定值须为字符串');
  const trimmed = raw.trim();
  if (!trimmed) throw normsError('文本规范绑定值不能为空');
  const lower = trimmed.toLowerCase();
  if (lower === '关闭' || lower === 'off' || lower === 'none') return '关闭';
  if (lower === '内置默认' || lower === 'builtin') return '内置默认';
  if (lower === '跟随作品默认' || lower === 'inherit' || lower === 'follow') {
    if (allowFollow) return '跟随作品默认';
    throw normsError('作品级 规范/配置.yaml 中「文本规范」不能设为「跟随作品默认」');
  }
  return validatePresetName(trimmed, {allowReserved: false, label: '文本规范预设名'});
}

export function normalizeStyleBindingValue(raw, {allowFollow = false} = {}) {
  if (raw === undefined || raw === null) return allowFollow ? '跟随作品默认' : '不限定';
  if (typeof raw !== 'string') throw normsError('文风绑定值须为字符串');
  const trimmed = raw.trim();
  if (!trimmed) throw normsError('文风绑定值不能为空');
  const lower = trimmed.toLowerCase();
  if (lower === '不限定' || lower === 'unrestricted' || lower === 'off' || lower === 'none') return '不限定';
  if (lower === '跟随作品默认' || lower === 'inherit' || lower === 'follow') {
    if (allowFollow) return '跟随作品默认';
    throw normsError('作品级 规范/配置.yaml 中「文风」不能设为「跟随作品默认」');
  }
  return validatePresetName(trimmed, {allowReserved: false, label: '文风预设名'});
}

export function normalizeNarratorBindingValue(raw, {allowFollow = false} = {}) {
  if (raw === undefined || raw === null) return allowFollow ? '跟随作品默认' : '关闭';
  if (typeof raw !== 'string') throw normsError('旁白绑定值须为字符串');
  const trimmed = raw.trim();
  if (!trimmed) throw normsError('旁白绑定值不能为空');
  const lower = trimmed.toLowerCase();
  if (lower === '关闭' || lower === 'off' || lower === 'none') return '关闭';
  if (lower === '跟随作品默认' || lower === 'inherit' || lower === 'follow') {
    if (allowFollow) return '跟随作品默认';
    throw normsError('作品级 guidelines/config.yaml 中「旁白」不能设为「跟随作品默认」');
  }
  return validatePresetName(trimmed, {allowReserved: false, label: '旁白预设名'});
}

export function parseNormsConfig(yamlText, label = '规范/配置.yaml') {
  if (yamlText === undefined || yamlText === null) return {...DEFAULT_NORMS_CONFIG};
  if (typeof yamlText !== 'string') throw normsError(`${label} 内容须为文本`);
  const cleaned = yamlText.replace(/^\uFEFF/u, '');
  if (!cleaned.trim()) return {...DEFAULT_NORMS_CONFIG};
  let parsed;
  try {
    parsed = parseYaml(cleaned);
  } catch (error) {
    throw normsError(`${label} YAML 解析失败：${error.message}`);
  }
  if (parsed === null || parsed === undefined) return {...DEFAULT_NORMS_CONFIG};
  if (!isMap(parsed)) throw normsError(`${label} 根节点须为 YAML 映射`);
  const norm = normalizeGuidelinesConfig(parsed, label);
  if (norm.issues.length) {
    throw normsError(norm.issues.map(item => `${item.规则}：${item.说明}`).join('；'));
  }
  const value = norm.value;
  for (const key of Object.keys(value)) {
    if (!CONFIG_KEYS.has(key)) throw normsError(`${label} 含未知顶层键：${key}`);
  }
  const out = {
    文本规范: has(value, '文本规范') ? normalizeTextNormsValue(value.文本规范, {allowFollow: false}) : '关闭',
    文风: has(value, '文风') ? normalizeStyleBindingValue(value.文风, {allowFollow: false}) : '不限定',
  };
  if (has(value, '旁白')) {
    out.旁白 = normalizeNarratorBindingValue(value.旁白, {allowFollow: false});
  }
  return out;
}

export function stringifyNormsConfig(config = {}, {locale = 'zh'} = {}) {
  if (!isMap(config)) throw normsError('规范配置须为映射对象');
  const norm = normalizeGuidelinesConfig(config, 'guidelines/config.yaml');
  if (norm.issues.length) {
    throw normsError(norm.issues.map(item => `${item.规则}：${item.说明}`).join('；'));
  }
  const value = norm.value;
  for (const key of Object.keys(value)) {
    if (!CONFIG_KEYS.has(key)) throw normsError(`规范配置含未知顶层键：${key}`);
  }
  const normalized = {
    文本规范: has(value, '文本规范') ? normalizeTextNormsValue(value.文本规范, {allowFollow: false}) : '关闭',
    文风: has(value, '文风') ? normalizeStyleBindingValue(value.文风, {allowFollow: false}) : '不限定',
    ...(has(value, '旁白') ? {旁白: normalizeNarratorBindingValue(value.旁白, {allowFollow: false})} : {}),
  };
  const output = locale === 'en' ? denormalizeGuidelinesConfigToEnglish(normalized) : normalized;
  return stringifyYaml(output, {lineWidth: 0});
}

export function parseNormPresetMarkdown(text, category, name, label = '') {
  const normalizedCategory = normalizeNormsCategory(category);
  const raw = String(text ?? '').replace(/^\uFEFF/u, '').replace(/\r\n/gu, '\n').replace(/\r/gu, '\n');
  const openMatch = raw.match(/^---[ \t]*\n/u);
  let frontmatter = {};
  let body = raw;
  if (openMatch) {
    const rest = raw.slice(openMatch[0].length);
    const closeMatch = rest.match(/^---[ \t]*(?:\n|$)/mu);
    if (closeMatch) {
      const rawFm = rest.slice(0, closeMatch.index);
      let after = rest.slice(closeMatch.index + closeMatch[0].length);
      if (after.startsWith('\n')) after = after.slice(1);
      if (rawFm.trim()) {
        let parsed;
        try {
          parsed = parseYaml(rawFm);
        } catch (error) {
          throw normsError(`${label || name} Frontmatter YAML 解析失败：${error.message}`);
        }
        if (parsed !== null && parsed !== undefined) {
          if (!isMap(parsed)) throw normsError(`${label || name} Frontmatter 根节点须为 YAML 映射`);
          const normMeta = normalizeGuidelinesMeta(parsed, label || name);
          if (normMeta.issues.length) {
            throw normsError(normMeta.issues.map(item => item.说明).join('；'));
          }
          frontmatter = normMeta.value;
        }
      }
      body = after;
    }
  }
  const meta = {};
  const knownKeys = new Set(CATEGORY_META_KEYS[normalizedCategory]);
  for (const [key, value] of Object.entries(frontmatter)) {
    if (value === undefined || value === null) continue;
    if (knownKeys.has(key)) {
      if (typeof value !== 'string') throw normsError(`${label || name} 字段「${key}」须为字符串`);
      meta[key] = value.trim();
    } else {
      meta[key] = value;
    }
  }
  if (normalizedCategory !== '旁白' && !isText(meta.标题) && name) {
    meta.标题 = name;
  }
  return {
    meta,
    body: normalizeTextNormsBody(body),
  };
}

function orderPresetMeta(category, meta) {
  if (!isMap(meta)) return {};
  const ordered = {};
  const preferred = CATEGORY_META_KEYS[category] ?? [];
  for (const key of preferred) {
    const val = meta[key];
    if (val === undefined || val === null) continue;
    if (typeof val === 'string' && !val.trim()) continue;
    ordered[key] = typeof val === 'string' ? val.trim() : val;
  }
  const extras = Object.keys(meta)
    .filter(key => !preferred.includes(key) && meta[key] !== undefined && meta[key] !== null)
    .sort(codepointCompare);
  for (const key of extras) {
    const val = meta[key];
    if (typeof val === 'string' && !val.trim()) continue;
    ordered[key] = typeof val === 'string' ? val.trim() : val;
  }
  return ordered;
}

export function stringifyNormPreset(category, metaOrPreset = {}, bodyArg = undefined, {locale = 'zh'} = {}) {
  const normalizedCategory = normalizeNormsCategory(category);
  let meta = metaOrPreset;
  let body = bodyArg;
  if (bodyArg === undefined && isMap(metaOrPreset) && has(metaOrPreset, 'meta') && isMap(metaOrPreset.meta)) {
    meta = metaOrPreset.meta;
    body = metaOrPreset.body ?? '';
  }
  const normMeta = normalizeGuidelinesMeta(meta ?? {}, 'preset');
  if (normMeta.issues.length) {
    throw normsError(normMeta.issues.map(item => item.说明).join('；'));
  }
  const orderedZh = orderPresetMeta(normalizedCategory, normMeta.value ?? {});
  const ordered = locale === 'en' ? denormalizeGuidelinesMetaToEnglish(orderedZh) : orderedZh;
  const bodyClean = normalizeTextNormsBody(body ?? '');
  const hasMeta = Object.keys(ordered).length > 0;
  if (!hasMeta) return bodyClean ? `${bodyClean}\n` : '';
  const yamlText = stringifyYaml(ordered, {lineWidth: 0}).trimEnd();
  if (!bodyClean) return `---\n${yamlText}\n---\n`;
  return `---\n${yamlText}\n---\n\n${bodyClean}\n`;
}

export function exportBuiltinPresetMarkdown(category, nameOrId, {locale = 'zh'} = {}) {
  const normalizedCategory = normalizeNormsCategory(category);
  const preset = getBuiltinPreset(normalizedCategory, nameOrId);
  if (!preset) {
    throw normsError(`找不到内置${normalizedCategory}预设：${String(nameOrId)}`);
  }
  if (locale === 'en' && preset.i18n?.en) {
    const en = preset.i18n.en;
    const meta = normalizedCategory === '旁白'
      ? {name: en.name, identity: en.role, personality: en.traits, tone: en.voice}
      : {title: en.title, summary: en.summary};
    return stringifyNormPreset(normalizedCategory, meta, en.body, {locale: 'en'});
  }
  return stringifyNormPreset(normalizedCategory, preset.meta, preset.body, {locale});
}

function normalizeEntryKey(rawKey) {
  return String(rawKey ?? '').replace(/\\/gu, '/').replace(/^\.\//u, '').replace(/^\/+/u, '');
}

export function extractNormsFiles(filesInput) {
  const normsFiles = {};
  const restFiles = {};
  const entries = filesInput instanceof Map
    ? [...filesInput.entries()]
    : isMap(filesInput)
      ? Object.entries(filesInput)
      : [];
  let hasEn = false;
  let hasZh = false;
  for (const [rawKey, content] of entries) {
    if (typeof content !== 'string') continue;
    const key = normalizeEntryKey(rawKey);
    if (key.startsWith('guidelines/')) {
      hasEn = true;
      normsFiles[key] = content;
    } else if (key.startsWith('规范/')) {
      hasZh = true;
      normsFiles[key] = content;
    } else {
      restFiles[rawKey] = content;
    }
  }
  if (hasEn && hasZh) {
    throw normsError('目录.双语冲突：同一项目根内同时存在 guidelines/ 与 规范/');
  }
  return {normsFiles, restFiles};
}

function collectLayerEntries(filesInput, {allowUnprefixed = false} = {}) {
  const entries = filesInput instanceof Map
    ? [...filesInput.entries()]
    : isMap(filesInput)
      ? Object.entries(filesInput)
      : [];
  let configText = null;
  let configPath = null;
  let hasNormsDir = false;
  let hasEnRoot = false;
  let hasZhRoot = false;
  let hasEnConfig = false;
  let hasZhConfig = false;
  const seenSubdirLocale = new Map();
  const presetFiles = [];
  for (const [rawKey, content] of entries) {
    if (typeof content !== 'string') continue;
    const clean = normalizeEntryKey(rawKey);
    let rel = null;
    let rootDir = null;
    if (clean.startsWith('guidelines/')) {
      rel = clean.slice('guidelines/'.length);
      rootDir = 'guidelines';
      hasNormsDir = true;
      hasEnRoot = true;
    } else if (clean.startsWith('规范/')) {
      rel = clean.slice('规范/'.length);
      rootDir = '规范';
      hasNormsDir = true;
      hasZhRoot = true;
    } else if (allowUnprefixed) {
      if (clean === 'config.yaml' || Object.keys(GUIDELINES_SUBDIR_EN_TO_ZH).some(sub => clean.startsWith(`${sub}/`))) {
        rel = clean;
        rootDir = 'guidelines';
        hasNormsDir = true;
        hasEnRoot = true;
      } else if (clean === '配置.yaml' || NORMS_CATEGORIES.some(cat => clean.startsWith(`${cat}/`))) {
        rel = clean;
        rootDir = '规范';
        hasNormsDir = true;
        hasZhRoot = true;
      }
    }
    if (!rel) continue;
    const parts = rel.split('/');
    if (parts.some(part => part.startsWith('.'))) continue;
    if (rel === 'config.yaml' || rel === '配置.yaml') {
      if (rel === 'config.yaml') hasEnConfig = true;
      else hasZhConfig = true;
      if (hasEnConfig && hasZhConfig) {
        throw normsError('目录.双语冲突：同一规范目录内同时存在 config.yaml 与 配置.yaml');
      }
      configText = content;
      configPath = `${rootDir}/${rel}`;
      continue;
    }
    if (parts.length < 2) continue;
    const seg = parts[0];
    let category = null;
    let subLocale = null;
    if (has(GUIDELINES_SUBDIR_EN_TO_ZH, seg)) {
      category = GUIDELINES_SUBDIR_EN_TO_ZH[seg];
      subLocale = 'en';
    } else if (NORMS_CATEGORIES.includes(seg)) {
      category = seg;
      subLocale = 'zh';
    } else {
      continue;
    }
    const prevLocale = seenSubdirLocale.get(category);
    if (prevLocale && prevLocale !== subLocale) {
      const enSub = GUIDELINES_SUBDIR_ZH_TO_EN[category];
      throw normsError(`目录.双语冲突：同一规范目录内同时存在 ${enSub}/ 与 ${category}/`);
    }
    seenSubdirLocale.set(category, subLocale);
    if (parts.length !== 2) {
      throw normsError(`规范预设文件不支持嵌套子目录：${rootDir}/${rel}`);
    }
    const fileName = parts[1];
    if (!fileName.toLowerCase().endsWith('.md')) continue;
    const presetName = validatePresetName(fileName.slice(0, -3), {allowReserved: false, label: `${category}预设名`});
    presetFiles.push({category, name: presetName, path: `${rootDir}/${rel}`, content});
  }
  if (hasEnRoot && hasZhRoot) {
    throw normsError('目录.双语冲突：同一项目根内同时存在 guidelines/ 与 规范/');
  }
  presetFiles.sort((a, b) => codepointCompare(a.path, b.path));
  const schemaLocale = hasEnRoot ? 'en' : (hasZhRoot ? 'zh' : 'none');
  const rootDir = hasEnRoot ? 'guidelines' : '规范';
  return {hasNormsDir, configText, configPath, presetFiles, schemaLocale, rootDir};
}

export function scanNormsPool(filesMap = {}, {globalFiles = null} = {}) {
  const maps = {
    文本规范: new Map(),
    文风: new Map(),
    旁白: new Map(),
  };
  for (const category of NORMS_CATEGORIES) {
    for (const preset of BUILTIN_NORMS_PRESETS[category]) {
      maps[category].set(preset.name, clonePreset(preset));
    }
  }

  const applyLayer = (layerFiles, source, allowUnprefixed) => {
    const collected = collectLayerEntries(layerFiles, {allowUnprefixed});
    for (const item of collected.presetFiles) {
      const parsed = parseNormPresetMarkdown(item.content, item.category, item.name, item.path);
      const overridesBuiltin = Boolean(getBuiltinPreset(item.category, item.name));
      maps[item.category].set(item.name, {
        id: item.name,
        name: item.name,
        aliases: [item.name],
        category: item.category,
        source,
        readonly: false,
        ...(overridesBuiltin ? {overridesBuiltin: true} : {}),
        path: item.path,
        meta: parsed.meta,
        body: parsed.body,
      });
    }
    return collected;
  };

  const globalLayer = globalFiles
    ? applyLayer(globalFiles, 'global', true)
    : {hasNormsDir: false, configText: null, configPath: null, presetFiles: [], schemaLocale: 'none', rootDir: '规范'};
  const projectLayer = applyLayer(filesMap, 'project', true);
  const hasGlobalConfig = globalLayer.configText !== null;
  const globalConfig = hasGlobalConfig
    ? parseNormsConfig(globalLayer.configText, globalLayer.configPath || '规范/配置.yaml')
    : {...DEFAULT_NORMS_CONFIG};
  const hasConfig = projectLayer.configText !== null;
  const config = hasConfig
    ? parseNormsConfig(projectLayer.configText, projectLayer.configPath || '规范/配置.yaml')
    : {...globalConfig};

  const presets = {};
  const byCategory = {};
  for (const category of NORMS_CATEGORIES) {
    const builtinNames = BUILTIN_NORMS_PRESETS[category].map(item => item.name);
    const items = [...maps[category].values()].sort((a, b) => {
      const ai = builtinNames.indexOf(a.name);
      const bi = builtinNames.indexOf(b.name);
      if (ai >= 0 && bi >= 0) return ai - bi;
      if (ai >= 0) return -1;
      if (bi >= 0) return 1;
      return codepointCompare(a.name, b.name);
    });
    presets[category] = items;
    byCategory[category] = Object.fromEntries(items.map(item => [item.name, item]));
  }

  return {
    config,
    hasConfig,
    globalConfig,
    hasGlobalConfig,
    hasNormsDir: projectLayer.hasNormsDir,
    rootDir: projectLayer.rootDir,
    schemaLocale: projectLayer.schemaLocale,
    presets,
    byCategory,
    warnings: [],
  };
}

export function findNormPreset(normsPool, category, nameOrId) {
  const normalizedCategory = normalizeNormsCategory(category);
  const pool = normsPool ?? scanNormsPool({});
  const raw = String(nameOrId ?? '').trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  if (lower === '关闭' || lower === 'off' || lower === 'none' || lower === '不限定') return null;
  const items = pool.presets?.[normalizedCategory] ?? [];
  const exact = items.find(item => item.name === raw || item.id === raw);
  if (exact) return exact;
  return items.find(item => (item.aliases ?? []).some(alias => alias.toLowerCase() === lower)) ?? null;
}

function isFollowToken(raw) {
  const lower = String(raw ?? '').trim().toLowerCase();
  return !lower || lower === 'inherit' || lower === 'follow' || lower === '跟随作品默认';
}

function isOffToken(raw) {
  const lower = String(raw ?? '').trim().toLowerCase();
  return lower === 'off' || lower === 'none' || lower === 'unrestricted' || lower === '关闭' || lower === '不限定';
}

function resolveTextNormsBinding(rawValue, origin, customText, pool, missingPresets) {
  const custom = typeof customText === 'string' ? customText.trim() : '';
  const trimmed = String(rawValue ?? '').trim();
  if (!trimmed || isOffToken(trimmed)) {
    return {
      enabled: false,
      mode: 'off',
      active: '关闭',
      origin,
      source: null,
      preset: null,
      content: '',
      custom,
      missing: false,
    };
  }
  const preset = findNormPreset(pool, '文本规范', trimmed);
  if (!preset) {
    missingPresets.push({category: '文本规范', name: trimmed, scope: origin});
    return {
      enabled: Boolean(custom),
      mode: 'custom',
      active: trimmed,
      origin,
      source: null,
      preset: null,
      content: custom,
      custom,
      missing: true,
    };
  }
  const parts = [preset.body, custom].filter(Boolean);
  return {
    enabled: parts.length > 0,
    mode: preset.source === 'builtin' ? 'builtin' : 'custom',
    active: preset.name,
    origin,
    source: preset.source,
    preset,
    content: parts.join('\n'),
    custom,
    missing: false,
  };
}

export function resolvePlayNorms(preferences = null, normsPool = null) {
  const pool = normsPool ?? scanNormsPool({});
  const prefs = isMap(preferences) ? preferences : {};
  const missingPresets = [];

  const rawTextNorms = typeof prefs.textNorms === 'string' ? prefs.textNorms.trim() : '';
  const rawTextNormsCustom = typeof prefs.textNormsCustom === 'string' ? prefs.textNormsCustom.trim() : '';
  let textNorms;
  if (!rawTextNorms || isFollowToken(rawTextNorms)) {
    const projectVal = pool.config?.文本规范 ?? '关闭';
    const base = resolveTextNormsBinding(projectVal, 'project', rawTextNormsCustom, pool, missingPresets);
    if (!base.enabled && rawTextNormsCustom && !base.missing) {
      textNorms = {
        ...base,
        enabled: true,
        mode: 'custom',
        content: rawTextNormsCustom,
      };
    } else {
      textNorms = base;
    }
  } else {
    textNorms = resolveTextNormsBinding(rawTextNorms, 'session', rawTextNormsCustom, pool, missingPresets);
  }

  const rawStyle = isMap(prefs.style) ? prefs.style : {};
  const hasStyleText = ['preset', 'custom', 'pov', 'length'].some(k => isText(rawStyle[k]));
  const styleMode = ['inherit', 'off', 'custom'].includes(rawStyle.mode)
    ? rawStyle.mode
    : (hasStyleText ? 'custom' : 'inherit');

  let style;
  if (styleMode === 'off') {
    style = {
      enabled: false,
      mode: 'off',
      origin: 'session',
      preset: '',
      source: null,
      presetObj: null,
      content: '',
      custom: '',
      pov: '',
      length: '',
      missing: false,
    };
  } else if (styleMode === 'inherit') {
    const projectStyle = pool.config?.文风 ?? '不限定';
    if (!projectStyle || isOffToken(projectStyle)) {
      style = {
        enabled: false,
        mode: 'inherit',
        origin: 'project',
        preset: '',
        source: null,
        presetObj: null,
        content: '',
        custom: '',
        pov: '',
        length: '',
        missing: false,
      };
    } else {
      const found = findNormPreset(pool, '文风', projectStyle);
      if (!found) {
        missingPresets.push({category: '文风', name: projectStyle, scope: 'project'});
        style = {
          enabled: false,
          mode: 'inherit',
          origin: 'project',
          preset: projectStyle,
          source: null,
          presetObj: null,
          content: '',
          custom: '',
          pov: '',
          length: '',
          missing: true,
        };
      } else {
        style = {
          enabled: true,
          mode: 'inherit',
          origin: 'project',
          preset: found.name,
          source: found.source,
          presetObj: found,
          content: found.body,
          custom: '',
          pov: isText(found.meta?.人称) ? found.meta.人称.trim() : '',
          length: isText(found.meta?.篇幅) ? found.meta.篇幅.trim() : '',
          missing: false,
        };
      }
    }
  } else {
    const presetName = typeof rawStyle.preset === 'string' ? rawStyle.preset.trim() : '';
    const custom = typeof rawStyle.custom === 'string' ? rawStyle.custom.trim() : '';
    const rawPov = typeof rawStyle.pov === 'string' ? rawStyle.pov.trim() : '';
    const rawLength = typeof rawStyle.length === 'string' ? rawStyle.length.trim() : '';
    let presetObj = null;
    let missing = false;
    let effectivePreset = '';
    if (presetName && !isOffToken(presetName)) {
      presetObj = findNormPreset(pool, '文风', presetName);
      if (presetObj) {
        effectivePreset = presetObj.name;
      } else {
        missing = true;
        effectivePreset = presetName;
        missingPresets.push({category: '文风', name: presetName, scope: 'session'});
      }
    }
    const pov = rawPov || (isText(presetObj?.meta?.人称) ? presetObj.meta.人称.trim() : '');
    const length = rawLength || (isText(presetObj?.meta?.篇幅) ? presetObj.meta.篇幅.trim() : '');
    style = {
      enabled: Boolean(presetObj || custom || pov || length || (effectivePreset && !missing)),
      mode: 'custom',
      origin: 'session',
      preset: effectivePreset,
      source: presetObj?.source ?? null,
      presetObj,
      content: presetObj?.body ?? '',
      custom,
      pov,
      length,
      missing,
    };
  }

  const rawNarrator = isMap(prefs.narratorPersona) ? prefs.narratorPersona : {};
  const narratorEnabled = Boolean(rawNarrator.enabled);
  const narratorPresetName = typeof rawNarrator.preset === 'string' ? rawNarrator.preset.trim() : '';
  let narratorPresetObj = null;
  let narratorMissing = false;
  if (narratorPresetName && !isOffToken(narratorPresetName)) {
    narratorPresetObj = findNormPreset(pool, '旁白', narratorPresetName);
    if (!narratorPresetObj && narratorEnabled) {
      narratorMissing = true;
      missingPresets.push({category: '旁白', name: narratorPresetName, scope: 'session'});
    }
  }
  const narratorPersona = {
    enabled: narratorEnabled,
    preset: narratorPresetObj?.name ?? narratorPresetName,
    source: narratorPresetObj?.source ?? null,
    presetObj: narratorPresetObj,
    name: (isText(rawNarrator.name) ? rawNarrator.name.trim() : '') || (isText(narratorPresetObj?.meta?.称呼) ? narratorPresetObj.meta.称呼.trim() : ''),
    role: (isText(rawNarrator.role) ? rawNarrator.role.trim() : '') || (isText(narratorPresetObj?.meta?.身份) ? narratorPresetObj.meta.身份.trim() : ''),
    traits: (isText(rawNarrator.traits) ? rawNarrator.traits.trim() : '') || (isText(narratorPresetObj?.meta?.性格立场) ? narratorPresetObj.meta.性格立场.trim() : ''),
    voice: (isText(rawNarrator.voice) ? rawNarrator.voice.trim() : '') || (isText(narratorPresetObj?.meta?.口吻) ? narratorPresetObj.meta.口吻.trim() : ''),
    body: narratorPresetObj?.body ?? '',
    missing: narratorMissing,
  };

  return {
    textNorms,
    style,
    narratorPersona,
    missingPresets,
    config: {...pool.config},
  };
}

export function resolveNovelNorms(novelTree = null, branchId = null, normsPool = null, options = {}) {
  const pool = normsPool ?? scanNormsPool({});
  const book = isMap(novelTree?.book) ? novelTree.book : {};
  const branch = branchId
    ? (novelTree?.branches ?? []).find(item => item.id === branchId) ?? null
    : null;
  const branchMeta = isMap(branch?.meta) ? branch.meta : {};
  const missingPresets = [];

  const pickBinding = (candidates, fallback) => {
    for (const [value, origin] of candidates) {
      if (typeof value !== 'string') continue;
      const trimmed = value.trim();
      if (!trimmed || isFollowToken(trimmed)) continue;
      return {value: trimmed, origin};
    }
    return {value: fallback, origin: pool.hasConfig ? 'project' : 'default'};
  };

  const textChoice = pickBinding([
    [options.textNorms, 'override'],
    [branchMeta.文本规范, 'branch'],
    [book.文本规范, 'book'],
    [pool.config?.文本规范, 'project'],
  ], '关闭');
  const textNorms = resolveTextNormsBinding(textChoice.value, textChoice.origin, '', pool, missingPresets);

  const styleChoice = pickBinding([
    [options.stylePreset, 'override'],
    [branchMeta.文风预设, 'branch'],
    [book.文风预设, 'book'],
    [pool.config?.文风, 'project'],
  ], '不限定');
  const styleNote = [options.writingStyle, options.style, branchMeta.默认文风, book.默认文风]
    .find(value => isText(value))?.trim() ?? '';

  let style;
  if (!styleChoice.value || isOffToken(styleChoice.value)) {
    style = {
      enabled: false,
      active: '不限定',
      origin: styleChoice.origin,
      source: null,
      preset: null,
      content: '',
      pov: '',
      length: '',
      note: styleNote,
      missing: false,
    };
  } else {
    const found = findNormPreset(pool, '文风', styleChoice.value);
    if (!found) {
      missingPresets.push({category: '文风', name: styleChoice.value, scope: styleChoice.origin});
      style = {
        enabled: false,
        active: styleChoice.value,
        origin: styleChoice.origin,
        source: null,
        preset: null,
        content: '',
        pov: '',
        length: '',
        note: styleNote,
        missing: true,
      };
    } else {
      style = {
        enabled: true,
        active: found.name,
        origin: styleChoice.origin,
        source: found.source,
        preset: found,
        content: found.body,
        pov: isText(found.meta?.人称) ? found.meta.人称.trim() : '',
        length: isText(found.meta?.篇幅) ? found.meta.篇幅.trim() : '',
        note: styleNote,
        missing: false,
      };
    }
  }

  return {
    textNorms,
    style,
    missingPresets,
    config: {...pool.config},
    branchId: branchId ?? null,
  };
}

export function extractPlayTurnOptions(narration) {
  const raw = String(narration ?? '');
  if (!raw.trim()) return {cleanNarration: raw, options: [], extracted: false};

  const lines = [];
  const lineRe = /[^\r\n]*(?:\r?\n|$)/gu;
  let match;
  while ((match = lineRe.exec(raw)) !== null) {
    if (match[0].length === 0) break;
    const text = match[0].replace(/\r?\n$/u, '');
    lines.push({text, start: match.index, end: match.index + match[0].length});
  }

  let endIdx = lines.length - 1;
  while (endIdx >= 0 && !lines[endIdx].text.trim()) endIdx -= 1;
  if (endIdx < 0) return {cleanNarration: raw, options: [], extracted: false};

  let dividerIdx = -1;
  for (let i = endIdx; i >= 0; i -= 1) {
    if (DIVIDER_LINE_RE.test(lines[i].text)) {
      dividerIdx = i;
      break;
    }
  }
  if (dividerIdx < 0) return {cleanNarration: raw, options: [], extracted: false};

  const beforeDivider = raw.slice(0, lines[dividerIdx].start);
  if (!beforeDivider.trim()) return {cleanNarration: raw, options: [], extracted: false};

  let cursor = dividerIdx + 1;
  while (cursor <= endIdx && !lines[cursor].text.trim()) cursor += 1;
  if (cursor <= endIdx && OPTION_LEAD_RE.test(lines[cursor].text)) {
    cursor += 1;
    while (cursor <= endIdx && !lines[cursor].text.trim()) cursor += 1;
  }

  const options = [];
  let sawBlankAfterOption = false;
  for (let i = cursor; i <= endIdx; i += 1) {
    const line = lines[i].text;
    if (!line.trim()) {
      if (options.length > 0) sawBlankAfterOption = true;
      continue;
    }
    const itemMatch = line.match(OPTION_ITEM_RE);
    if (itemMatch) {
      const num = Number(itemMatch[1] ?? itemMatch[2] ?? itemMatch[3]);
      if (num !== options.length + 1) {
        return {cleanNarration: raw, options: [], extracted: false};
      }
      const text = itemMatch[4].trim();
      if (!text) return {cleanNarration: raw, options: [], extracted: false};
      options.push(text);
      sawBlankAfterOption = false;
      continue;
    }
    // 编号后若隔着空行出现普通段落，或出现标题/分隔线，视为正文延续而非纯选项尾块。
    if (options.length === 0 || sawBlankAfterOption || MARKDOWN_HEADING_RE.test(line) || DIVIDER_LINE_RE.test(line)) {
      return {cleanNarration: raw, options: [], extracted: false};
    }
    options[options.length - 1] = `${options[options.length - 1]}\n${line.trim()}`;
  }

  if (options.length < 2 || options.length > 4) {
    return {cleanNarration: raw, options: [], extracted: false};
  }
  const cleanNarration = beforeDivider.replace(/(?:\r?\n[ \t]*)+$/u, '');
  if (!cleanNarration.trim()) return {cleanNarration: raw, options: [], extracted: false};
  return {cleanNarration, options, extracted: true};
}
