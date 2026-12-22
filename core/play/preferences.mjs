import {resolvePlayNorms, scanNormsPool, validatePresetName} from '../norms.mjs';
import {has, isMap} from '../utils.mjs';
import {DEFAULT_PLAY_PREFERENCES} from './constants.mjs';
import {fail, fromError, timestamp} from './helpers.mjs';

const PREF_TOP_KEYS = new Set(['textNorms', 'textNormsCustom', 'turnOptions', 'turnOptionsMode', 'style', 'narratorPersona']);
const PREF_PATCH_KEYS = new Set([
  'textNorms', 'textNormsCustom', 'clearTextNorms',
  'turnOptions', 'turnOptionsMode', 'style', 'narratorPersona', 'clearStyle', 'clearNarrator',
]);
const TURN_OPTIONS_MODES = new Set(['text', 'native']);
const STYLE_MODES = new Set(['inherit', 'off', 'custom']);
const STYLE_TEXT_KEYS = ['preset', 'custom', 'pov', 'length'];
const STYLE_KEYS = ['mode', ...STYLE_TEXT_KEYS];
const NARRATOR_TEXT_KEYS = ['preset', 'name', 'role', 'traits', 'voice'];
const NARRATOR_KEYS = new Set(['enabled', ...NARRATOR_TEXT_KEYS]);

export function defaultPreferencesCopy() {
  return {
    textNorms: DEFAULT_PLAY_PREFERENCES.textNorms,
    textNormsCustom: DEFAULT_PLAY_PREFERENCES.textNormsCustom,
    turnOptions: DEFAULT_PLAY_PREFERENCES.turnOptions,
    turnOptionsMode: DEFAULT_PLAY_PREFERENCES.turnOptionsMode,
    style: {...DEFAULT_PLAY_PREFERENCES.style},
    narratorPersona: {...DEFAULT_PLAY_PREFERENCES.narratorPersona},
  };
}

function readPrefString(value, label) {
  if (typeof value !== 'string') fail('preferences', [`${label} 须为字符串`]);
  return value.trim();
}

function readTurnOptionsMode(value) {
  if (typeof value !== 'string') fail('preferences', ['扮演偏好 turnOptionsMode 须为 text 或 native']);
  const normalized = value.trim().toLowerCase();
  if (!TURN_OPTIONS_MODES.has(normalized)) fail('preferences', ['扮演偏好 turnOptionsMode 须为 text 或 native']);
  return normalized;
}

function readStyleMode(value) {
  if (typeof value !== 'string') fail('preferences', ['文风偏好 style.mode 须为 inherit、off 或 custom']);
  const normalized = value.trim().toLowerCase();
  if (!STYLE_MODES.has(normalized)) fail('preferences', ['文风偏好 style.mode 须为 inherit、off 或 custom']);
  return normalized;
}

function readTextNormsPref(value) {
  if (typeof value !== 'string') fail('preferences', ['扮演偏好 textNorms 须为字符串']);
  const trimmed = value.trim();
  if (!trimmed) return 'inherit';
  const lower = trimmed.toLowerCase();
  if (lower === 'inherit' || lower === 'follow' || lower === '跟随作品默认') return 'inherit';
  if (lower === 'off' || lower === 'none' || lower === '关闭') return 'off';
  if (lower === 'builtin' || lower === '内置默认') return 'builtin';
  try {
    return validatePresetName(trimmed, {allowReserved: false, label: '文本规范预设名'});
  } catch (error) {
    fail('preferences', error.errors ?? [error.message]);
  }
}

function readNarratorPresetPref(value) {
  const trimmed = readPrefString(value, '旁白角色 narratorPersona.preset');
  if (!trimmed) return '';
  try {
    return validatePresetName(trimmed, {allowReserved: false, label: '旁白预设名'});
  } catch (error) {
    fail('preferences', error.errors ?? [error.message]);
  }
}

function indentLines(text, firstPrefix, restPrefix = firstPrefix) {
  return String(text ?? '')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .map((line, index) => `${index === 0 ? firstPrefix : restPrefix}${line}`);
}

export function normalizePlayPreferences(raw = null) {
  if (raw === null || raw === undefined) return defaultPreferencesCopy();
  if (!isMap(raw)) fail('preferences', ['扮演偏好须为映射对象']);
  for (const key of Object.keys(raw)) {
    if (!PREF_TOP_KEYS.has(key)) fail('preferences', [`未知扮演偏好字段：${key}`]);
  }
  let textNorms = DEFAULT_PLAY_PREFERENCES.textNorms;
  if (has(raw, 'textNorms') && raw.textNorms !== undefined) {
    textNorms = readTextNormsPref(raw.textNorms);
  }
  let textNormsCustom = DEFAULT_PLAY_PREFERENCES.textNormsCustom;
  if (has(raw, 'textNormsCustom') && raw.textNormsCustom !== undefined) {
    textNormsCustom = readPrefString(raw.textNormsCustom, '扮演偏好 textNormsCustom');
  }
  let turnOptions = DEFAULT_PLAY_PREFERENCES.turnOptions;
  if (has(raw, 'turnOptions') && raw.turnOptions !== undefined) {
    if (typeof raw.turnOptions !== 'boolean') fail('preferences', ['扮演偏好 turnOptions 须为布尔值']);
    turnOptions = raw.turnOptions;
  }
  let turnOptionsMode = DEFAULT_PLAY_PREFERENCES.turnOptionsMode;
  if (has(raw, 'turnOptionsMode') && raw.turnOptionsMode !== undefined) {
    turnOptionsMode = readTurnOptionsMode(raw.turnOptionsMode);
  }

  const style = {...DEFAULT_PLAY_PREFERENCES.style};
  if (has(raw, 'style') && raw.style !== undefined) {
    if (typeof raw.style === 'string') {
      style.custom = raw.style.trim();
      style.mode = style.custom ? 'custom' : 'inherit';
    } else if (isMap(raw.style)) {
      for (const key of Object.keys(raw.style)) {
        if (!STYLE_KEYS.includes(key)) fail('preferences', [`未知文风偏好字段：style.${key}`]);
      }
      for (const key of STYLE_TEXT_KEYS) {
        if (has(raw.style, key) && raw.style[key] !== undefined) {
          style[key] = readPrefString(raw.style[key], `文风偏好 style.${key}`);
        }
      }
      if (has(raw.style, 'mode') && raw.style.mode !== undefined) {
        style.mode = readStyleMode(raw.style.mode);
      } else {
        style.mode = STYLE_TEXT_KEYS.some(key => Boolean(style[key])) ? 'custom' : 'inherit';
      }
    } else {
      fail('preferences', ['扮演偏好 style 须为对象或字符串']);
    }
  }

  const narratorPersona = {...DEFAULT_PLAY_PREFERENCES.narratorPersona};
  if (has(raw, 'narratorPersona') && raw.narratorPersona !== undefined) {
    if (!isMap(raw.narratorPersona)) fail('preferences', ['扮演偏好 narratorPersona 须为对象']);
    for (const key of Object.keys(raw.narratorPersona)) {
      if (!NARRATOR_KEYS.has(key)) fail('preferences', [`未知旁白角色字段：narratorPersona.${key}`]);
    }
    for (const key of NARRATOR_TEXT_KEYS) {
      if (has(raw.narratorPersona, key) && raw.narratorPersona[key] !== undefined) {
        narratorPersona[key] = key === 'preset'
          ? readNarratorPresetPref(raw.narratorPersona[key])
          : readPrefString(raw.narratorPersona[key], `旁白角色 narratorPersona.${key}`);
      }
    }
    if (has(raw.narratorPersona, 'enabled') && raw.narratorPersona.enabled !== undefined) {
      if (typeof raw.narratorPersona.enabled !== 'boolean') {
        fail('preferences', ['旁白角色 narratorPersona.enabled 须为布尔值']);
      }
      narratorPersona.enabled = raw.narratorPersona.enabled;
    } else {
      narratorPersona.enabled = NARRATOR_TEXT_KEYS.some(key => Boolean(narratorPersona[key]));
    }
  }

  return {textNorms, textNormsCustom, turnOptions, turnOptionsMode, style, narratorPersona};
}

export function updatePlayPreferences(session, patch, {nowIso} = {}) {
  try {
    if (!isMap(session)) fail('preferences', ['session 须为映射对象']);
    if (!isMap(patch)) fail('preferences', ['扮演偏好更新补丁须为映射对象']);
    for (const key of Object.keys(patch)) {
      if (!PREF_PATCH_KEYS.has(key)) fail('preferences', [`未知扮演偏好更新字段：${key}`]);
    }
    for (const flag of ['clearTextNorms', 'clearStyle', 'clearNarrator']) {
      if (has(patch, flag) && patch[flag] !== undefined && typeof patch[flag] !== 'boolean') {
        fail('preferences', [`${flag} 须为布尔值`]);
      }
    }
    if (patch.clearTextNorms === true && (
      (has(patch, 'textNorms') && patch.textNorms !== undefined && patch.textNorms !== null) ||
      (has(patch, 'textNormsCustom') && patch.textNormsCustom !== undefined && patch.textNormsCustom !== null)
    )) {
      fail('preferences', ['clearTextNorms 不能与 textNorms 或 textNormsCustom 同时指定']);
    }
    if (patch.clearStyle === true && has(patch, 'style') && patch.style !== undefined && patch.style !== null) {
      fail('preferences', ['clearStyle 不能与 style 同时指定']);
    }
    if (patch.clearNarrator === true && has(patch, 'narratorPersona') && patch.narratorPersona !== undefined && patch.narratorPersona !== null) {
      fail('preferences', ['clearNarrator 不能与 narratorPersona 同时指定']);
    }

    const base = normalizePlayPreferences(session.preferences);
    let nextTextNorms = base.textNorms;
    let nextTextNormsCustom = base.textNormsCustom;
    if (patch.clearTextNorms === true) {
      nextTextNorms = DEFAULT_PLAY_PREFERENCES.textNorms;
      nextTextNormsCustom = DEFAULT_PLAY_PREFERENCES.textNormsCustom;
    } else {
      if (has(patch, 'textNorms') && patch.textNorms !== undefined) {
        nextTextNorms = patch.textNorms === null ? DEFAULT_PLAY_PREFERENCES.textNorms : readTextNormsPref(patch.textNorms);
      }
      if (has(patch, 'textNormsCustom') && patch.textNormsCustom !== undefined) {
        nextTextNormsCustom = patch.textNormsCustom === null
          ? DEFAULT_PLAY_PREFERENCES.textNormsCustom
          : readPrefString(patch.textNormsCustom, '扮演偏好 textNormsCustom');
      }
    }

    let nextTurnOptions = base.turnOptions;
    if (has(patch, 'turnOptions') && patch.turnOptions !== undefined) {
      if (typeof patch.turnOptions !== 'boolean') fail('preferences', ['扮演偏好 turnOptions 须为布尔值']);
      nextTurnOptions = patch.turnOptions;
    }
    let nextTurnOptionsMode = base.turnOptionsMode;
    if (has(patch, 'turnOptionsMode') && patch.turnOptionsMode !== undefined) {
      nextTurnOptionsMode = readTurnOptionsMode(patch.turnOptionsMode);
    }

    let nextStyle = {...base.style};
    if (patch.clearStyle === true || (has(patch, 'style') && patch.style === null)) {
      nextStyle = {...DEFAULT_PLAY_PREFERENCES.style};
    } else if (has(patch, 'style') && patch.style !== undefined) {
      if (typeof patch.style === 'string') {
        nextStyle.custom = patch.style.trim();
        if (nextStyle.custom) nextStyle.mode = 'custom';
      } else if (isMap(patch.style)) {
        for (const key of Object.keys(patch.style)) {
          if (!STYLE_KEYS.includes(key)) fail('preferences', [`未知文风偏好字段：style.${key}`]);
        }
        let hasNonEmptyText = false;
        for (const key of STYLE_TEXT_KEYS) {
          if (has(patch.style, key) && patch.style[key] !== undefined) {
            nextStyle[key] = readPrefString(patch.style[key], `文风偏好 style.${key}`);
            if (nextStyle[key]) hasNonEmptyText = true;
          }
        }
        if (has(patch.style, 'mode') && patch.style.mode !== undefined) {
          nextStyle.mode = readStyleMode(patch.style.mode);
        } else if (hasNonEmptyText) {
          nextStyle.mode = 'custom';
        }
      } else {
        fail('preferences', ['扮演偏好 style 须为对象、字符串或 null']);
      }
    }

    let nextNarrator = {...base.narratorPersona};
    if (patch.clearNarrator === true || (has(patch, 'narratorPersona') && patch.narratorPersona === null)) {
      nextNarrator = {...DEFAULT_PLAY_PREFERENCES.narratorPersona};
    } else if (has(patch, 'narratorPersona') && patch.narratorPersona !== undefined) {
      if (!isMap(patch.narratorPersona)) fail('preferences', ['扮演偏好 narratorPersona 须为对象或 null']);
      for (const key of Object.keys(patch.narratorPersona)) {
        if (!NARRATOR_KEYS.has(key)) fail('preferences', [`未知旁白角色字段：narratorPersona.${key}`]);
      }
      let hasNonEmptyText = false;
      for (const key of NARRATOR_TEXT_KEYS) {
        if (has(patch.narratorPersona, key) && patch.narratorPersona[key] !== undefined) {
          nextNarrator[key] = key === 'preset'
            ? readNarratorPresetPref(patch.narratorPersona[key])
            : readPrefString(patch.narratorPersona[key], `旁白角色 narratorPersona.${key}`);
          if (nextNarrator[key]) hasNonEmptyText = true;
        }
      }
      if (has(patch.narratorPersona, 'enabled') && patch.narratorPersona.enabled !== undefined) {
        if (typeof patch.narratorPersona.enabled !== 'boolean') {
          fail('preferences', ['旁白角色 narratorPersona.enabled 须为布尔值']);
        }
        nextNarrator.enabled = patch.narratorPersona.enabled;
      } else if (hasNonEmptyText) {
        nextNarrator.enabled = true;
      }
    }

    const nextPrefs = normalizePlayPreferences({
      textNorms: nextTextNorms,
      textNormsCustom: nextTextNormsCustom,
      turnOptions: nextTurnOptions,
      turnOptionsMode: nextTurnOptionsMode,
      style: nextStyle,
      narratorPersona: nextNarrator,
    });
    return {
      ok: true,
      session: {...session, preferences: nextPrefs, updatedAt: timestamp(nowIso)},
      preferences: nextPrefs,
    };
  } catch (error) {
    return fromError('preferences', error);
  }
}

export function formatPlayPreferencesBlock(preferences = null, {normsPool = null, normsFiles = null} = {}) {
  const prefs = normalizePlayPreferences(preferences);
  const pool = normsPool ?? (normsFiles ? scanNormsPool(normsFiles) : null);
  const resolved = resolvePlayNorms(prefs, pool);

  let textNormsLines;
  if (resolved.textNorms.enabled) {
    const label = resolved.textNorms.preset?.name ?? (resolved.textNorms.active !== '关闭' ? resolved.textNorms.active : '自定义要求');
    const originNote = resolved.textNorms.origin === 'project' ? '，跟随作品默认' : '';
    textNormsLines = [
      `- 文本规范：已启用（${label}${originNote}）。`,
      ...indentLines(resolved.textNorms.content, '  '),
    ];
  } else if (resolved.textNorms.missing) {
    textNormsLines = [`- 文本规范：未找到预设「${resolved.textNorms.active}」（暂按关闭处理）。`];
  } else {
    textNormsLines = ['- 文本规范：已关闭。'];
  }

  let styleLines;
  if (resolved.style.mode === 'off') {
    styleLines = ['- 文风与节奏：已关闭预设文风（沿用本卡自然节奏）。'];
  } else if (resolved.style.enabled || resolved.style.missing) {
    const styleParts = [
      resolved.style.preset ? `预设：${resolved.style.preset}` : '',
      resolved.style.custom ? `要求：${resolved.style.custom}` : '',
      resolved.style.pov ? `人称：${resolved.style.pov}` : '',
      resolved.style.length ? `篇幅：${resolved.style.length}` : '',
    ].filter(Boolean);
    const originNote = resolved.style.origin === 'project' ? '（跟随作品默认）' : '';
    styleLines = [
      styleParts.length
        ? `- 文风与节奏：${styleParts.join('；')}${originNote}。正文在句式节奏、对话占比与描写重心上贴合上述风格。`
        : '- 文风与节奏：沿用本卡既有文风与自然节奏。',
    ];
    if (resolved.style.missing) {
      styleLines.push(`  - 提示：未找到文风预设「${resolved.style.preset}」，暂跳过预设正文。`);
    } else if (resolved.style.content) {
      styleLines.push(...indentLines(resolved.style.content, '  - 文风指引：', '    '));
    }
  } else {
    styleLines = ['- 文风与节奏：沿用本卡既有文风与自然节奏。'];
  }

  const optionsLine = !prefs.turnOptions
    ? '- 结尾行动选项：已关闭（输出纯净正文后直接结束本轮，正文、NPC 与旁白均不以提问或列选项代偿）。'
    : prefs.turnOptionsMode === 'native'
      ? '- 结尾行动选项：已开启（宿主原生提问控件：纯净正文发完后调用宿主原生提问交互控件给出 2–4 个行动参考，无原生控件时降级为场外文字编号，正文保持纯净、NPC 不充当选项菜单，选项绝不写入正文与存档）。'
      : '- 结尾行动选项：已开启（文字形式：纯净正文发完后在场外分隔线后附 2–4 条编号行动参考并立刻结束本轮，正文保持纯净、NPC 不充当选项菜单，选项绝不写入正文与存档）。';

  let narratorLines;
  if (resolved.narratorPersona.enabled) {
    const personaParts = [
      resolved.narratorPersona.name ? `称呼：${resolved.narratorPersona.name}` : '',
      resolved.narratorPersona.role ? `身份：${resolved.narratorPersona.role}` : '',
      resolved.narratorPersona.traits ? `性格立场：${resolved.narratorPersona.traits}` : '',
      resolved.narratorPersona.voice ? `口吻：${resolved.narratorPersona.voice}` : '',
    ].filter(Boolean);
    const personaDesc = personaParts.length ? personaParts.join('；') : '已启用自定义旁白人设';
    narratorLines = [
      `- 旁白角色：已启用（${personaDesc}）。`,
      ...(resolved.narratorPersona.missing ? [`  - 提示：未找到旁白预设「${resolved.narratorPersona.preset}」，暂按已填字段生效。`] : []),
      ...(resolved.narratorPersona.body ? indentLines(resolved.narratorPersona.body, '  - 旁白说明：', '    ') : []),
      '  - 超验讲述：旁白角色为超验讲述者，可用该人设口吻讲述场景、交代必知背景、适度点评，并在玩家主动搭话时作元叙事回应。',
      '  - 物理隔离：世界内人物无法感知旁白角色，旁白角色不干预世界物理事实。',
      '  - 严守边界：依然严守防剧透（不泄未揭示伏笔、候选事件或人物未公开的私心）与玩家主权。',
      '  - 收束克制：旁白角色只做播报与点评，收束于陈述或现场画面，不在句末向玩家抛「您接下来打算……？」「选 A 还是选 B？」式主持提问。',
    ];
  } else {
    narratorLines = ['- 旁白角色：未启用（使用常规客观旁白）。'];
  }

  return [
    '## 扮演叙事与本局偏好',
    '',
    '### 人物心智与背景分工',
    '- 人物自主，不做主持人：在场人物从此刻的心理模型出发（当下欲求、对玩家的实时判断、当下身心状态），按自己的利害与性格开口或动手推进自身安排。不替玩家汇总全场线索，不代列「A 还是 B」方案请玩家裁决。下属请示时也只从自身有限视角汇报，并给出个人倾向。',
    '- 背景分工与伏笔克制：当下必知的背景与常识由旁白直白、简练交代。角色应隐瞒的底细、未揭示伏笔及无关的设定细节留白不入正文。动态伏笔只作按需备忘，玩家未主动触及且无必要节点时保持静置。',
    '- 镜头切口收束：每轮正文自然停在正在发生的现场动作、环境声响、人物神态停顿或刚落地的局面张力上。正文末尾含所有 NPC 对白与旁白，不以「你接下来打算怎么办」「选 A 还是选 B」「想先做哪件」式提问收尾，也不以「众人静静等着你的决定、下一步动作或发落」式集体定格收尾。',
    '',
    '### 当前偏好状态',
    ...textNormsLines,
    ...styleLines,
    optionsLine,
    ...narratorLines,
  ].join('\n');
}

export function formatNarratorIsolationBlock(narratorPersona, {normsPool = null, normsFiles = null} = {}) {
  let effective = isMap(narratorPersona) ? narratorPersona : {};
  if (effective.preset) {
    const pool = normsPool ?? (normsFiles ? scanNormsPool(normsFiles) : null);
    effective = resolvePlayNorms({narratorPersona: {enabled: true, ...effective}}, pool).narratorPersona;
  }
  const label = effective.name || '未命名旁白角色';
  const roleNote = effective.role ? `（身份：${effective.role}）` : '';
  return [
    '## 旁白角色隔离',
    `本局启用了超验/场外旁白角色：${label}${roleNote}。`,
    '- 该旁白角色的叙述腔调、点评吐槽，以及玩家与旁白角色之间的元叙事搭话，均非世界内人物与事实。',
    '- 严禁将该旁白角色作为新增角色建档，严禁写入在场或所在，严禁将旁白互动记入新情况、动态伏笔或角色关系变化。',
  ].join('\n');
}
