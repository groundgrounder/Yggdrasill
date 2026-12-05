import {adaptOpeningCommands} from '../adapter/opening.mjs';
import {createBookkeeper, validateSchema} from '../adapter/bookkeeper.mjs';
import {createMemFs, memPath} from '../adapter/memfs.mjs';
import {checkWorldbookCore} from '../checker/core.mjs';
import {createCalendar} from './calendar.mjs';
import {buildContinuationPatch} from './canonize.mjs';
import {compileWorldbook} from './catalog.mjs';
import {applyCommands} from './commands.mjs';
import {DEBUT_PREFIX, FIXED_ROOTS} from './contract.mjs';
import {resolveDomain} from './fields.mjs';
import {detectKind, formatAsYaml} from './format-text.mjs';
import {isValidId} from './ids.mjs';
import {createProtocol, playerID} from './protocol.mjs';
import {groupDisplayName, resolveEffectiveProfile} from './profiles.mjs';
import {createRouter, renderContext, route} from './router.mjs';
import {readSettings} from './settings.mjs';
import {codepointCompare, has, isMap, isText, list} from './utils.mjs';
import {parseYaml} from './yaml.mjs';

export const DEFAULT_SANDBOX_FILES = Object.freeze({
  '设定/事件分类.yaml': `# 世界树默认声明（见 docs/01-世界书.md“设定”）：复制进本卡的 设定/ 后修改，复制以后即为本卡的声明。
主类型: [世界, 关系, 个人]
世界事件: 世界
标签: [战斗, 修习, 旅行, 交易, 家庭, 天灾]
事件结果:
  关系变化: [关系, 好感度]
  能力变化: [装备]        # 本卡的能力维度加在这里
  身份变化: [身份, 职位, 档案切期]
  知识变化: [知识]
  剧情条件变化: [剧情标记]
`,
  '设定/本局变量.yaml': `# 世界树默认声明（见 docs/01-世界书.md“设定”）：复制进本卡的 设定/ 后修改，复制以后即为本卡的声明。
# 身份、职位、知识的用法见 docs/写作规范.md“状态”；职位以势力为键，本卡须有势力库，没有时改写或删去职位。
词表:
  关系阶段: [陌生, 相识, 友好, 信任, 疏远]
  装备状态: [完好, 破损, 报废]   # 一层骨架的装备状态引用它，必须声明
角色:
  关系: {映射: {键: {引用: 角色组}, 值: {取值: 词表.关系阶段}}}
  好感度: {映射: {键: {引用: 角色组}, 值: {数值: [-100, 100]}}}
  身份: {集合: {形态: 文本}}
  职位: {映射: {键: {引用: 势力}, 值: {形态: 文本}}}
  知识: {集合: {形态: 文本}}
`,
  '设定/条目库.yaml': `地点:
  分法: 按上下级
  字段:
    类型:
      必填: true
      取值: [区域, 城镇, 建筑, 场所, 荒野]
    概况:
      必填: true
      形态: 文本
势力:
  分法: 按种类
  分级: [类型]
  字段:
    类型:
      必填: true
      取值: [组织, 家族, 官方, 民间]
    概况:
      必填: true
      形态: 文本
装备:
  分法: 按种类
  分级: [类型]
  字段:
    类型:
      必填: true
      取值: [武器, 防具, 器物, 消耗品]
    说明:
      必填: true
      形态: 文本
`,
  '设定/角色分类.yaml': `角色包:
  - 自由登场
分类:
  - 人物
`,
});

export const DEFAULT_PLAY_TEMPLATES = Object.freeze({
  变量更新规则: `# 变量更新规则

本局状态只由命令改变。每轮回复的末尾，把本轮剧情中确实发生的变化写成命令，放进一个 <命令> 标签，内容是 YAML 列表，每项以命令名为键。本轮没有变化时不写。正文里不要宣布数值或状态的改变。

\`\`\`
<命令>
- 确认事件: {事件ID: <事件ID>, 分支ID: <分支ID>}
- 写场景: {当前时间: <时间>}
</命令>
\`\`\`

## 命令

- 确认事件：{事件ID, 分支ID, 实际参与者}
  - 候选事件在剧情中发生时写。分支只从候选给出的分支中选。
  - 实际参与者写实际参与的角色组，可省略；核心参与者会自动计入。
  - 事件的变化由系统写入，不要另写。
- 动态事件：{事件ID, 摘要, 实际参与者, 变化, 结束事件串, 地点, 关键词}
  - 候选之外、会留下长期结果的事写成动态事件：关系转变，取得或失去物品，受伤，学会或失去能力，得知会影响以后行为的事实。单纯口头约定或尚未落地的隐患只写动态伏笔，已产生实质后果或状态变化才写动态事件。
  - 事件ID 是简短的世界内短语，不与已有事件重复；摘要一句话写清发生了什么。
  - 变化是列表，每项 {路径, 操作, 值}，只用“可写字段”中的路径与操作；移除不带值。
  - 进行中的事件串在这里提前了结时，写结束事件串。地点（地标）与关键词（1 至 3 个简短检索词）均可选，用于后续按地点或提及召回。
- 动态伏笔：{操作, 伏笔ID, 内容, 相关角色, 相关地点, 预计时间, 结果}
  - 记录尚未落地的口头约定、隐秘线索、暗中调查、倒计时或隐患；单纯约定或未落地隐患只写动态伏笔，不另建动态事件，待产生实质后果或状态变化时再写动态事件并完结对应伏笔。
  - 操作为新增、更新或完结；伏笔ID 是简短的世界内短语，活跃列表内不重复。
  - 新增必填内容，可选相关角色、相关地点与预计时间（写作 {{纪年格式}}）；活跃伏笔超过 12 条时系统自动归档最旧非临期项。
  - 更新须至少提供内容、相关角色、相关地点或预计时间之一；相关角色或相关地点传空列表、预计时间传空串可清空对应字段。
  - 完结只填操作、伏笔ID 与可选结果（不填内容、相关角色、相关地点与预计时间），将该线索从活跃列表移除。
- 确认初始化：{角色组ID}
  - 角色组第一次写为在场、或在“待初始化”中列出时，写这一条确认；与写场景同轮时，先写这一条。已经初始化的不必写。
- 写场景：{当前时间, 当前地点: {地标, 场景}, 在场: {角色组ID: 是否}, 所在: {角色组ID: 地点ID}}
  - 时间推进、换场、有人来去时写，各项可省略。
  - 时间只能向前，写作 {{纪年格式}}。正文里过去了多久，就把当前时间写到那一刻；一次跳过几天到几年，只写终点。跳过的这段里发生了的候选事件，先确认，再写时间；其间到期的其它事件由系统登记或排除。
  - 地标从“地点”中选；场景是一个短语，写明在地标的哪一处。
  - 在场的人随当前地点移动。有人留在原地时，同一条里把他的在场写为否，他的所在会记为离开时的地标。不在场的人去了别处，写所在。
  - 在场的键须是已启用的角色组；扮演角色组与“玩家”不写，当前地点写入后即视为在场。
- 待定项：{操作, 字段路径, 候选值, 事件ID, 说明}
  - 不确定某个结果该取哪个值时不要猜：写一条“新增”的待定项，列出候选值，写明由哪个已确认事件引起。
  - 剧情明确后，用动态事件写入结果，再写一条“移除”的待定项。

## 待登记事件

“待登记”中的事件已经发生，按已发生的事实叙述。系统会在下一次写入时登记它们，不必另写确认。

## 可写字段

\`<角色组ID>\` 在自建模式下也可以是“玩家”。增加、减少的值是正整数，一次不超过 {{单次增减上限}}。

{{可写字段}}
角色.<角色组ID>.存亡：设定；存续 / 已故 / 退场（角色死亡或永久退场时设为已故或退场并自动离场，复活或回归时可设回存续）
角色.<角色组ID>.体貌变化：新增、移除；文本（记录与静态稳定体貌冲突的外伤、残缺、易容、变装、重塑等长期外貌变化，恢复时移除）

## 地点

{{地点列表}}

## 只读

开局选择、事件记录、当前档案、可用技能由系统维护或计算，不要用命令改写。能力的变化写进动态事件的变化。已确认经历不改写。
`,
  扮演准则: `# 扮演准则

## 出场

- 只有“在场角色”中的人在场。启用了的角色不等于已经出场；档案出身里提到的人物只作背景。
- 新的角色出场要有剧情理由，并在剧情里交代他来到当前场景；第一次出场的，先交代他的来历。
- 标为玩家扮演（\`玩家扮演: true\`）的角色由玩家操控（无论自建角色还是扮演原卡角色），言行、行动与想法均由玩家决定，不替其代言、代行动或决定想法；其余所有在场人物（含原作核心人物）均由叙事者扮演，不与玩家角色混淆身份。
- 玩家只决定其所控角色的意图、发言与行动尝试，不单方面决定行动结果、实力差距、他人立场或世界法则；面对实力悬殊、情报不足、致命危机或硬性禁忌时，依当前能力、世界状态与人物立场客观裁定成败、受创、反噬乃至死亡，不因角色由玩家扮演而强行救场、放水或无条件顺从，亦不令非玩家角色跨越情报、行程或能力边界凭空出手替玩家或彼此脱困。

## 叙述

- 条目与档案中的介绍是常态，当前状况以剧情为准。
- 只描写当前视角能感知的内容。

## 本卡

{{本卡扮演准则}}
`,
  角色通用约束: `# 角色通用约束

## 知识边界

- 角色只知道自己经历过、被告知过、当场能感知到的事。
- 经历中的隐秘信息属实，但只有角色知情或主观记忆里写到的人知道；其他角色不知道，也不会凭空猜中。
- 角色知道、猜测或记得某事，不等于它在世界中成立。世界中的事实以世界状态与已确认经历为准。

## 能力边界

- 角色只能使用可用技能中的技能。档案里的技能补充只说明他用这个技能时的特点，不代表已经掌握。
- 当前能力中没有的等级就是没有掌握，不按身份、年龄或名望推断。
- 能力的各个维度互不推出：一门技艺的等级高，不代表其它技艺或名望也高。

## 事件与关系

- 角色之间的关系、身份与持有物、身体状况与所在，只按本局状态叙述。它们的改变要有剧情中的事件或场景变化。
- 候选事件还没有发生。叙述可以朝它推进，但确认之前不把它当作已发生，也不提前写出它的结果。
- 动态伏笔是尚未落地的未竟线索；剧情走到契合时机时可自然回收或推进，未落地前不把其当作已发生结果。
- 已确认经历是既成事实，不改写，不否认。

## 表达

- 说话方式按档案的表达规律。事件触发语料中的候选台词适用时直接使用，不改写成同义句。
- 不写档案表现禁区中列出的写法。

## 表现一致性

- 档案是这个时期的常态；当前的处境、情绪与关系以剧情和本局状态为准。
- 若角色本局状态中含“体貌变化”（如外伤、残缺、易容、变装、重塑等），叙述其外貌与身体状态时以“体貌变化”为准，覆写静态档案“稳定体貌”中与之冲突的旧描写。
- 若角色本局状态中“存亡”为“已故”或“退场”（或已确认经历中该角色已死亡、永久退场），不得再将其当作存活在场人物描写。
- 被提及角色只给了称呼，不在场；不替他们写言行，不补写他们的档案。
`,
});

export const DEFAULT_PLAY_PREFERENCES = Object.freeze({
  turnOptions: true,
  turnOptionsMode: 'text',
  style: Object.freeze({
    preset: '',
    custom: '',
    pov: '',
    length: '',
  }),
  narratorPersona: Object.freeze({
    enabled: false,
    name: '',
    role: '',
    traits: '',
    voice: '',
  }),
});

const PREF_TOP_KEYS = new Set(['turnOptions', 'turnOptionsMode', 'style', 'narratorPersona']);
const PREF_PATCH_KEYS = new Set(['turnOptions', 'turnOptionsMode', 'style', 'narratorPersona', 'clearStyle', 'clearNarrator']);
const TURN_OPTIONS_MODES = new Set(['text', 'native']);
const STYLE_KEYS = ['preset', 'custom', 'pov', 'length'];
const NARRATOR_TEXT_KEYS = ['name', 'role', 'traits', 'voice'];
const NARRATOR_KEYS = new Set(['enabled', ...NARRATOR_TEXT_KEYS]);

function defaultPreferencesCopy() {
  return {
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
  if (typeof value !== 'string') fail('preferences', ['游玩偏好 turnOptionsMode 须为 text 或 native']);
  const normalized = value.trim().toLowerCase();
  if (!TURN_OPTIONS_MODES.has(normalized)) fail('preferences', ['游玩偏好 turnOptionsMode 须为 text 或 native']);
  return normalized;
}

export function normalizePlayPreferences(raw = null) {
  if (raw === null || raw === undefined) return defaultPreferencesCopy();
  if (!isMap(raw)) fail('preferences', ['游玩偏好须为映射对象']);
  for (const key of Object.keys(raw)) {
    if (!PREF_TOP_KEYS.has(key)) fail('preferences', [`未知游玩偏好字段：${key}`]);
  }
  let turnOptions = DEFAULT_PLAY_PREFERENCES.turnOptions;
  if (has(raw, 'turnOptions') && raw.turnOptions !== undefined) {
    if (typeof raw.turnOptions !== 'boolean') fail('preferences', ['游玩偏好 turnOptions 须为布尔值']);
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
    } else if (isMap(raw.style)) {
      for (const key of Object.keys(raw.style)) {
        if (!STYLE_KEYS.includes(key)) fail('preferences', [`未知文风偏好字段：style.${key}`]);
      }
      for (const key of STYLE_KEYS) {
        if (has(raw.style, key) && raw.style[key] !== undefined) {
          style[key] = readPrefString(raw.style[key], `文风偏好 style.${key}`);
        }
      }
    } else {
      fail('preferences', ['游玩偏好 style 须为对象或字符串']);
    }
  }

  const narratorPersona = {...DEFAULT_PLAY_PREFERENCES.narratorPersona};
  if (has(raw, 'narratorPersona') && raw.narratorPersona !== undefined) {
    if (!isMap(raw.narratorPersona)) fail('preferences', ['游玩偏好 narratorPersona 须为对象']);
    for (const key of Object.keys(raw.narratorPersona)) {
      if (!NARRATOR_KEYS.has(key)) fail('preferences', [`未知旁白角色字段：narratorPersona.${key}`]);
    }
    for (const key of NARRATOR_TEXT_KEYS) {
      if (has(raw.narratorPersona, key) && raw.narratorPersona[key] !== undefined) {
        narratorPersona[key] = readPrefString(raw.narratorPersona[key], `旁白角色 narratorPersona.${key}`);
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

  return {turnOptions, turnOptionsMode, style, narratorPersona};
}

export function updatePlayPreferences(session, patch, {nowIso} = {}) {
  try {
    if (!isMap(session)) fail('preferences', ['session 须为映射对象']);
    if (!isMap(patch)) fail('preferences', ['游玩偏好更新补丁须为映射对象']);
    for (const key of Object.keys(patch)) {
      if (!PREF_PATCH_KEYS.has(key)) fail('preferences', [`未知游玩偏好更新字段：${key}`]);
    }
    if (has(patch, 'clearStyle') && patch.clearStyle !== undefined && typeof patch.clearStyle !== 'boolean') {
      fail('preferences', ['clearStyle 须为布尔值']);
    }
    if (has(patch, 'clearNarrator') && patch.clearNarrator !== undefined && typeof patch.clearNarrator !== 'boolean') {
      fail('preferences', ['clearNarrator 须为布尔值']);
    }
    if (patch.clearStyle === true && has(patch, 'style') && patch.style !== undefined && patch.style !== null) {
      fail('preferences', ['clearStyle 不能与 style 同时指定']);
    }
    if (patch.clearNarrator === true && has(patch, 'narratorPersona') && patch.narratorPersona !== undefined && patch.narratorPersona !== null) {
      fail('preferences', ['clearNarrator 不能与 narratorPersona 同时指定']);
    }

    const base = normalizePlayPreferences(session.preferences);
    let nextTurnOptions = base.turnOptions;
    if (has(patch, 'turnOptions') && patch.turnOptions !== undefined) {
      if (typeof patch.turnOptions !== 'boolean') fail('preferences', ['游玩偏好 turnOptions 须为布尔值']);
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
      } else if (isMap(patch.style)) {
        for (const key of Object.keys(patch.style)) {
          if (!STYLE_KEYS.includes(key)) fail('preferences', [`未知文风偏好字段：style.${key}`]);
        }
        for (const key of STYLE_KEYS) {
          if (has(patch.style, key) && patch.style[key] !== undefined) {
            nextStyle[key] = readPrefString(patch.style[key], `文风偏好 style.${key}`);
          }
        }
      } else {
        fail('preferences', ['游玩偏好 style 须为对象、字符串或 null']);
      }
    }

    let nextNarrator = {...base.narratorPersona};
    if (patch.clearNarrator === true || (has(patch, 'narratorPersona') && patch.narratorPersona === null)) {
      nextNarrator = {...DEFAULT_PLAY_PREFERENCES.narratorPersona};
    } else if (has(patch, 'narratorPersona') && patch.narratorPersona !== undefined) {
      if (!isMap(patch.narratorPersona)) fail('preferences', ['游玩偏好 narratorPersona 须为对象或 null']);
      for (const key of Object.keys(patch.narratorPersona)) {
        if (!NARRATOR_KEYS.has(key)) fail('preferences', [`未知旁白角色字段：narratorPersona.${key}`]);
      }
      let hasNonEmptyText = false;
      for (const key of NARRATOR_TEXT_KEYS) {
        if (has(patch.narratorPersona, key) && patch.narratorPersona[key] !== undefined) {
          nextNarrator[key] = readPrefString(patch.narratorPersona[key], `旁白角色 narratorPersona.${key}`);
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

export function formatPlayPreferencesBlock(preferences = null) {
  const prefs = normalizePlayPreferences(preferences);
  const styleParts = [
    prefs.style.preset ? `预设：${prefs.style.preset}` : '',
    prefs.style.custom ? `要求：${prefs.style.custom}` : '',
    prefs.style.pov ? `人称：${prefs.style.pov}` : '',
    prefs.style.length ? `篇幅：${prefs.style.length}` : '',
  ].filter(Boolean);
  const styleLine = styleParts.length
    ? `- 文风与节奏：${styleParts.join('；')}。正文在句式节奏、对话占比与描写重心上贴合上述风格。`
    : '- 文风与节奏：沿用本卡既有文风与自然节奏。';
  const optionsLine = !prefs.turnOptions
    ? '- 结尾行动选项：已关闭（输出纯净正文后直接结束本轮）。'
    : prefs.turnOptionsMode === 'native'
      ? '- 结尾行动选项：已开启（宿主原生提问控件：纯净正文发完后调用宿主原生提问交互控件给出 2–4 个行动参考，无原生控件时降级为场外文字编号，正文保持纯净、NPC 不充当选项菜单，选项绝不写入正文与存档）。'
      : '- 结尾行动选项：已开启（文字形式：纯净正文发完后在场外分隔线后附 2–4 条编号行动参考并立刻结束本轮，正文保持纯净、NPC 不充当选项菜单，选项绝不写入正文与存档）。';

  let narratorLines;
  if (prefs.narratorPersona.enabled) {
    const personaParts = [
      prefs.narratorPersona.name ? `称呼：${prefs.narratorPersona.name}` : '',
      prefs.narratorPersona.role ? `身份：${prefs.narratorPersona.role}` : '',
      prefs.narratorPersona.traits ? `性格立场：${prefs.narratorPersona.traits}` : '',
      prefs.narratorPersona.voice ? `口吻：${prefs.narratorPersona.voice}` : '',
    ].filter(Boolean);
    const personaDesc = personaParts.length ? personaParts.join('；') : '已启用自定义旁白人设';
    narratorLines = [
      `- 旁白角色：已启用（${personaDesc}）。`,
      '  - 超验讲述：旁白角色为超验讲述者，可用该人设口吻讲述场景、交代必知背景、适度点评，并在玩家主动搭话时作元叙事回应。',
      '  - 物理隔离：世界内人物无法感知旁白角色，旁白角色不干预世界物理事实。',
      '  - 严守边界：依然严守防剧透（不泄未揭示伏笔、候选事件或人物未公开的私心）与玩家主权。',
    ];
  } else {
    narratorLines = ['- 旁白角色：未启用（使用常规客观旁白）。'];
  }

  return [
    '## 游玩叙事与本局偏好',
    '',
    '### 人物心智与背景分工',
    '- 在场人物发言与行动从此刻的心理模型出发（当下欲求、对玩家的实时判断、当下身心状态），每一句台词都服务于他自己的目的（试探、讲条件、套话、敷衍、辩解、施压、宣泄或推进自身安排），说完做完按自身节奏顺势往下走，让画面自然停在有张力的现场状态。',
    '- 当下必知的背景与常识由旁白直白、简练交代；应隐瞒的底细、未揭示伏笔及与当下无关的设定细节留白不入正文。',
    '',
    '### 当前偏好状态',
    styleLine,
    optionsLine,
    ...narratorLines,
  ].join('\n');
}

function formatNarratorIsolationBlock(narratorPersona) {
  const label = narratorPersona.name || '未命名旁白角色';
  const roleNote = narratorPersona.role ? `（身份：${narratorPersona.role}）` : '';
  return [
    '## 旁白角色隔离',
    `本局启用了超验/场外旁白角色：${label}${roleNote}。`,
    '- 该旁白角色的叙述腔调、点评吐槽，以及玩家与旁白角色之间的元叙事搭话，均非世界内人物与事实。',
    '- 严禁将该旁白角色作为新增角色建档，严禁写入在场或所在，严禁将旁白互动记入新情况、动态伏笔或角色关系变化。',
  ].join('\n');
}

const projectRoot = '/项目';
const worldbookRoot = `${projectRoot}/世界书`;
const worldbookFile = file => `世界书/${file}`;
const jsonClone = value => JSON.parse(JSON.stringify(value));
const pick = (value, keys) => Object.fromEntries(keys.filter(key => has(value, key)).map(key => [key, value[key]]));
const failure = (stage, errors, extra = {}) => ({ok: false, stage, errors, ...extra});
const fail = (stage, errors) => {
  throw Object.assign(new Error(errors.map(item => item.说明 ?? item).join('；')), {stage, errors});
};
const fromError = (stage, error) => failure(error.stage ?? stage, error.errors ?? [error.message]);
const timestamp = nowIso => nowIso ?? new Date().toISOString();

const libraries = [
  {key: 'locations', name: '地点', action: '新增地点', preferred: '场所'},
  {key: 'factions', name: '势力', action: '新增势力', preferred: '组织'},
  {key: 'equipments', name: '装备', action: '新增装备', preferred: '器物'},
];

function fileKey(file) {
  if (typeof file !== 'string' || /^[\\/]|^[A-Za-z]:/.test(file) || file.split('/').includes('..')) {
    throw new Error(`非法游玩文件路径：${file}`);
  }
  const key = memPath.join(file);
  if (!key || key === '世界书') throw new Error(`非法游玩文件路径：${file}`);
  if (key.startsWith('世界书/') || ['卡面.yaml', 'yggdrasill.yaml'].includes(key) || key.startsWith('外观/')) return key;
  return worldbookFile(key);
}

function normalizeFiles(files) {
  if (!isMap(files)) throw new Error('游玩文件表须为路径到文本的映射');
  const result = Object.create(null);
  for (const [file, text] of Object.entries(files)) {
    const key = fileKey(file);
    if (has(result, key) || typeof text !== 'string') throw new Error(`游玩文件重复或内容不是文本：${key}`);
    result[key] = text;
  }
  for (const file of Object.keys(result)) {
    const parts = file.split('/');
    for (let depth = 1; depth < parts.length; depth++) {
      if (has(result, parts.slice(0, depth).join('/'))) throw new Error(`游玩文件与目录同名：${file}`);
    }
  }
  return {...result};
}

// 文件表不能表示空目录。固定根在内存挂载时补齐，CLI 写入实际目录。
function mountFiles(files) {
  const fs = createMemFs(Object.fromEntries(Object.entries(files).map(([key, value]) => [`${projectRoot}/${key}`, value])));
  async function readdir(dir) {
    let entries;
    try { entries = await fs.readdir(dir); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      if (dir === worldbookRoot || FIXED_ROOTS.some(name => dir === `${worldbookRoot}/${name}`)) entries = [];
      else throw error;
    }
    if (dir === worldbookRoot) {
      for (const name of FIXED_ROOTS) {
        if (!entries.some(entry => entry.name === name)) entries.push({name, isFile: () => false, isDirectory: () => true});
      }
    }
    return entries;
  }
  return {fs: {...fs, readdir}, path: memPath};
}

async function compile(files) {
  const mount = mountFiles(files);
  const {catalog, decl, readIssues, loadIssues} = await compileWorldbook(worldbookRoot, mount);
  const errors = [...readIssues, ...loadIssues].filter(item => item.级别 === '错误');
  if (errors.length) fail('worldbook', errors);
  return {catalog, decl, mount};
}

async function checkFiles(files, sampling) {
  const check = await checkWorldbookCore(worldbookRoot, {...mountFiles(files), sampling});
  if (check.errors.length) fail('worldbook', check.errors);
  return check;
}

const choose = (values = [], preferred) => values.includes(preferred) ? preferred : values[0];

export function extractLivingCapabilities(decl) {
  const result = Object.fromEntries(libraries.map(({key, name, preferred}) => {
    const library = decl?.libraries?.[name];
    const fields = library?.字段 ?? {};
    const type = fields.类型;
    const types = resolveDomain(type?.取值, decl);
    const levels = library?.分级 ?? [];
    return [key, {
      enabled: Boolean(library),
      types: [...types],
      defaultType: choose(types, preferred) ?? (type?.形态 === '文本' ? preferred : null),
      byKind: library?.分法 === '按种类',
      levels: [...levels],
      requiredFields: [...new Set([...levels, ...Object.keys(fields).filter(field => fields[field].必填)])],
    }];
  }));
  const rolePackage = choose(decl?.roleClasses?.角色包, '自由登场');
  const roleCategory = choose(decl?.roleClasses?.分类, '人物');
  if (rolePackage !== undefined) result.rolePackage = rolePackage;
  if (roleCategory !== undefined) result.roleCategory = roleCategory;
  return result;
}

const text = {type: 'string'};
const array = items => ({type: 'array', items});
const object = (properties, required = Object.keys(properties)) =>
  ({type: 'object', properties, required, additionalProperties: false});
const knownRoleFields = {
  id: text, 显示名: text, 别名: array(text), 性别: text, 种族: text, 出身: text, 体型或外貌: text,
  体貌特征: array(text), 穿着习惯: array(text), 初始所在: text, 核心身份: array(text), 行为准则: array(text),
  价值优先: array(text), 自称与称呼: text, 通用反应: array(object({情境: text, 表现: text})), 表现禁区: array(text),
};

function entryFieldSchema(field, decl) {
  const {取值: domain, 列表: many, 形态: shape, 子字段: children, 映射: mapping} = field;
  const values = resolveDomain(domain, decl);
  const item = values.length ? {...text, enum: [...values]} : text;
  if (children) return object(Object.fromEntries(Object.entries(children).map(([key, value]) => [key, entryFieldSchema(value, decl)])),
    Object.keys(children).filter(key => children[key].必填));
  if (mapping) return {type: 'object', propertyNames: entryFieldSchema(mapping.键, decl),
    additionalProperties: entryFieldSchema(mapping.值, decl)};
  if (shape === '情境列表') return array({type: 'object', minProperties: 1, maxProperties: 1, additionalProperties: text});
  return many || shape?.endsWith('列表') ? array(item) : item;
}

export function buildLivingExtensionSchema(decl) {
  const caps = extractLivingCapabilities(decl);
  const properties = {};
  for (const {key, name, action} of libraries) {
    const cap = caps[key];
    if (!cap.enabled) continue;
    const fields = decl.libraries[name].字段;
    const columns = Object.fromEntries(Object.entries(fields).map(([field, value]) => [field, entryFieldSchema(value, decl)]));
    const required = ['id', ...cap.requiredFields.filter(field => !fields[field]?.适用类型 || cap.levels.includes(field))];
    const conditional = cap.types.flatMap(type => {
      const applicable = Object.keys(fields).filter(field => fields[field].适用类型?.includes(type));
      const inapplicable = Object.keys(fields).filter(field => fields[field].适用类型 && !fields[field].适用类型.includes(type));
      const needed = applicable.filter(field => fields[field].必填);
      if (!needed.length && !inapplicable.length) return [];
      return [{
        if: {properties: {类型: {const: type}}, required: ['类型']},
        then: {required: needed, properties: Object.fromEntries(inapplicable.map(field => [field, false]))},
      }];
    });
    const schema = object({...columns, id: text, 名称: text, ...(!cap.byKind ? {上级: text} : {}),
      ...(name === '装备' ? {唯一: {type: 'boolean', enum: [true, false]}} : {})}, required);
    if (conditional.length) schema.allOf = conditional;
    properties[action] = array(schema);
  }
  if (caps.rolePackage && caps.roleCategory) properties.新增角色 = array(object(knownRoleFields, ['id']));
  return jsonClone(object(properties));
}

export function buildLivingExtensionRules(decl) {
  const caps = extractLivingCapabilities(decl);
  const rules = ['## 世界扩展', '只登记本轮正文确立且将持续使用的新对象。已经登记的对象沿用已有 ID。'];
  for (const {key, name, action} of libraries) {
    const cap = caps[key];
    if (!cap.enabled) continue;
    const library = decl.libraries[name];
    const details = [
      cap.types.length ? `类型可取 ${cap.types.join('、')}` : cap.defaultType ? `类型可用自由文本，建议 ${cap.defaultType}` : '',
      cap.requiredFields.length ? `按 Schema 填写必填字段 ${cap.requiredFields.join('、')}` : '',
      cap.byKind ? `分类目录由 ${cap.levels.join('、')} 决定` : '有上级时用上级字段填写其 ID',
      library.上级类型 ? `上下级类型约束 ${JSON.stringify(library.上级类型)}，空列表表示放在库根` : '',
    ].filter(Boolean);
    rules.push(`- ${action}${details.length ? `：${details.join('，')}。` : '。'}`);
  }
  if (caps.rolePackage && caps.roleCategory) {
    rules.push(`- 新增角色：登记具名角色，自动使用角色包“${caps.rolePackage}”与分类“${caps.roleCategory}”；行为准则、价值优先与通用反应优先提炼角色在正文中显露的真实诉求、行事习惯与待人分寸。`);
  }
  rules.push('新角色与地点的 ID 可在同一份 JSON 的在场、事件、伏笔及角色关系中引用。无需扩展时，各项填空列表。');
  return rules.join('\n');
}

const entryId = value => {
  if (!isValidId(value) || value.includes('\0')) throw new Error(`非法条目或角色 ID：${JSON.stringify(value)}`);
  return value;
};
const clean = (value, fallback = '') => String(value ?? '').trim().replace(/——+/gu, '，') || fallback;
const phrase = value => clean(value).replace(/[。！？；.!?;]+$/u, '').trim();
const sentence = (value, fallback = '') => {
  const result = clean(value, fallback);
  return result && !/[。！？.!?]$/u.test(result) ? `${result}。` : result;
};
const texts = (values, prepare) => [...new Set((values ?? []).map(value => prepare(value)).filter(Boolean))];
const fillTwo = (values, fallback) => [...values, ...fallback.filter(value => !values.includes(value)).slice(0, Math.max(0, 2 - values.length))];
const dirname = file => file.slice(0, file.lastIndexOf('/'));
const historyFile = file => {
  const key = fileKey(file);
  if (!key.startsWith('世界书/')) throw new Error(`楼层文件变更须在世界书目录内：${file}`);
  return key;
};

function expansionWriter(files, {catalog, decl}, {initial = false} = {}) {
  const caps = extractLivingCapabilities(decl);
  const entries = Object.fromEntries(libraries.map(({name}) => [name,
    new Map((catalog.entries[name] ?? []).map(entry => [entry.id, worldbookFile(entry.文件)]))]));
  const roleIDs = new Set(catalog.groups.map(group => group.id));
  const created = new Set(), moves = [];
  const expansions = {};
  function put(file, value) {
    if (has(files, file)) throw new Error(`扩展文件已存在：${file}`);
    files[file] = formatAsYaml(value, {kind: detectKind(file.slice('世界书/'.length), decl.libraries), libraries: decl.libraries});
    created.add(file);
  }
  function entry(item, name, cap) {
    const id = entryId(item.id), library = decl.libraries[name];
    const paths = entries[name];
    if (paths.has(id)) throw new Error(`${name} ID 已存在：${id}`);
    const fields = pick(item, Object.keys(library.字段));
    if (initial && !has(fields, '类型') && cap.defaultType) fields.类型 = cap.defaultType;
    const value = {[`${name}ID`]: id, ...pick(item, ['名称', ...(name === '装备' ? ['唯一'] : [])]), ...fields};
    let directory = worldbookFile(name);
    if (cap.byKind) {
      const levels = cap.levels.map(level => {
        const value = fields[level];
        if (!resolveDomain(library.字段[level].取值, decl).includes(value) ||
          typeof value !== 'string' || /[\\/\0]/u.test(value) || ['.', '..'].includes(value)) {
          throw new Error(`${name}“${id}”缺少合法分级字段“${level}”`);
        }
        return value;
      });
      directory = [directory, ...levels].join('/');
    } else if (item.上级) {
      const parent = entryId(item.上级);
      const from = paths.get(parent);
      if (!from) throw new Error(`${name}“${id}”的上级不存在：${parent}`);
      directory = dirname(from);
      if (directory.split('/').at(-1) !== parent || directory === worldbookFile(name)) {
        directory = `${directory}/${parent}`;
        const to = `${directory}/${parent}.txt`;
        if (has(files, to)) throw new Error(`上级条目目标路径已存在：${to}`);
        files[to] = files[from];
        delete files[from];
        // 本轮刚创建的父条目只记录最终路径，撤销时无需还原中间路径。
        if (created.delete(from)) created.add(to);
        else moves.push({from, to});
        paths.set(parent, to);
      }
    }
    if (id === name || (cap.byKind && id === directory.split('/').at(-1))) {
      throw new Error(`${name} ID 与库说明或分类目录同名：${id}`);
    }
    const file = `${directory}/${id}.txt`;
    put(file, value);
    paths.set(id, file);
    return id;
  }
  function role(item) {
    const id = entryId(item.id);
    if (roleIDs.has(id)) throw new Error(`角色组 ID 已存在：${id}`);
    const dir = `世界书/角色/${id}`, profileID = `${id}·初遇期`;
    const name = clean(item.显示名, id);
    const aliases = texts(item.别名, cleanValue => clean(cleanValue)).filter(alias => alias !== name && alias !== id);
    const traits = texts(item.体貌特征, phrase), attire = texts(item.穿着习惯, sentence);
    const identities = texts(item.核心身份, phrase);
    const taboos = texts(item.表现禁区, value => {
      const line = sentence(value);
      return line && !line.startsWith('不') ? `不${line}` : line;
    });
    put(`${dir}/角色组.yaml`, {
      显示名: name, ...(aliases.length ? {别名: aliases} : {}),
      ...(caps.rolePackage ? {角色包: caps.rolePackage} : {}),
      ...(caps.roleCategory ? {分类: caps.roleCategory} : {}),
      默认启用: true, 初始化方式: '出场自动',
      ...(isText(item.初始所在) ? {初始所在: item.初始所在} : {}),
      档案: [{档案ID: profileID, 默认: true}],
    });
    put(`${dir}/基本信息.txt`, {
      姓名: name, 性别: clean(item.性别, '未知'), 种族: clean(item.种族, '人类'), 出身: sentence(item.出身, '来历尚待展开'),
      稳定体貌: {体型: sentence(item.体型或外貌, '寻常身形'), ...(traits.length ? {特征: traits} : {})},
      ...(attire.length ? {穿着习惯: attire} : {}),
      能力特征: {特征: [], 技能补充: []},
    });
    const reactions = (item.通用反应 ?? []).filter(value => isText(value?.情境) && isText(value?.表现))
      .map(value => ({[phrase(value.情境)]: sentence(value.表现)}));
    put(`${dir}/档案/${profileID}/角色印象.txt`, {
      核心身份: identities.length ? identities : [name],
      行为准则: fillTwo(texts(item.行为准则, sentence), ['按当下处境与自身利害行事。', '依据实际相处态度回应他人。']),
      价值优先: fillTwo(texts(item.价值优先, phrase), ['自身安危', '眼前目标']),
      表达规律: {自称与称呼: sentence(item.自称与称呼, '按常理自称与称呼他人')},
      通用反应: [...reactions, {面对陌生试探: '保持观察。'}, {面对突发变故: '先稳住局面再作决断。'}].slice(0, Math.max(2, reactions.length)),
      表现禁区: taboos.length ? taboos : ['不提前断言未知之事。'],
    });
    roleIDs.add(id);
    return id;
  }
  function apply(extension) {
    for (const {key, name, action} of libraries) {
      if (!caps[key].enabled) continue;
      const pending = [...(extension[action] ?? [])];
      const ids = expansions[action] = [];
      while (pending.length) {
        // 同轮地点可任意排序。无可写父节点时交给写入器报告缺失或循环。
        const index = pending.findIndex(item => !item.上级 || entries[name].has(item.上级));
        ids.push(entry(pending.splice(Math.max(0, index), 1)[0], name, caps[key]));
      }
    }
    if (caps.rolePackage && caps.roleCategory) expansions.新增角色 = (extension.新增角色 ?? []).map(role);
    return {expansions, created: [...created], moved: moves};
  }
  return {apply};
}

function differences(before, after, moved = []) {
  const written = Object.fromEntries(Object.entries(after).filter(([file, content]) => before[file] !== content));
  const deleted = Object.keys(before).filter(file => !has(after, file));
  const destinations = new Set(moved.map(move => move.to));
  const created = Object.keys(written).filter(file => !has(before, file) && !destinations.has(file));
  return {created, moved, written, deleted};
}

export function resolveLocationChain(catalog, landmark) {
  if (typeof landmark !== 'string') return [];
  const start = landmark.trim();
  if (!start) return [];
  const locations = Array.isArray(catalog?.entries?.地点) ? catalog.entries.地点 : [];
  const byId = new Map(locations.filter(entry => typeof entry?.id === 'string' && entry.id).map(entry => [entry.id, entry]));
  const chain = [];
  const seen = new Set();
  let current = start;
  while (current && !seen.has(current)) {
    seen.add(current);
    chain.push(current);
    const parent = byId.get(current)?.上级;
    current = typeof parent === 'string' ? parent.trim() : '';
  }
  return chain.reverse();
}

export function formatPlayReceipt({floor, time, locationChain = [], scene = ''} = {}) {
  const trimmedTime = typeof time === 'string' ? time.trim() : '';
  const chain = (Array.isArray(locationChain) ? locationChain : [])
    .map(item => typeof item === 'string' ? item.trim() : '')
    .filter(Boolean);
  const trimmedScene = typeof scene === 'string' ? scene.trim() : '';
  const parts = [
    '已落档',
    `第 ${floor} 楼`,
    ...(trimmedTime ? [trimmedTime] : []),
    ...(chain.length ? [chain.join('·')] : []),
    ...(trimmedScene && trimmedScene !== chain.at(-1) ? [trimmedScene] : []),
  ];
  return `（${parts.join(' · ')}）`;
}

export function summarizePlayState(session, state, catalog = null) {
  const events = Object.entries(state.事件).filter(([id, record]) => !id.startsWith(DEBUT_PREFIX) && record.状态 === 1)
    .map(([id, record]) => ({id, 时间: record.实际时间, 摘要: record.摘要 ?? record.分支}));
  const location = state.世界?.当前地点 ?? null;
  const locationChain = location?.地标 ? resolveLocationChain(catalog, location.地标) : [];
  return {
    saveId: session.saveId, title: session.title, mode: session.mode, living: session.living, floor: session.currentFloor,
    preferences: normalizePlayPreferences(session?.preferences),
    当前时间: state.世界.当前时间, 当前地点: location, 当前地点链: locationChain,
    落档回执: formatPlayReceipt({floor: session.currentFloor, time: state.世界?.当前时间 ?? '', locationChain, scene: location?.场景 ?? ''}),
    在场: Object.keys(state.角色).filter(id => state.角色[id].在场 === true),
    角色总数: Object.keys(state.开局.角色组).length, 已记录事件数: events.length, 最近事件: events.slice(-5),
    活跃动态伏笔: state.动态伏笔 ?? [], 玩家状态: state.角色[playerID(state)] ?? null,
    方案: state.开局.方案 ?? null, 世界线: state.开局.世界线 ?? null,
  };
}

function isNonEmptyValue(value) {
  if (value === undefined || value === null || value === '') return false;
  if (Array.isArray(value)) return value.length > 0;
  if (isMap(value)) return Object.keys(value).length > 0;
  return true;
}

function formatCompactValue(value) {
  if (Array.isArray(value)) return value.map(formatCompactValue).filter(Boolean).join('、');
  if (isMap(value)) {
    return Object.entries(value)
      .filter(([, item]) => isNonEmptyValue(item))
      .map(([key, item]) => `${key}：${formatCompactValue(item)}`)
      .filter(Boolean)
      .join('、');
  }
  return String(value ?? '');
}

export async function inspectPlayCast({files, session, state, role = '', presentOnly = false} = {}) {
  ensureClone();
  try {
    const {catalog, decl} = await compile(normalizeFiles(files));
    const protocol = createProtocol({catalog, decl});
    const view = protocol.createReadView(state);
    const effective = view.state;
    const calendar = createCalendar(decl.calendar);
    const groupsById = new Map(catalog.groups.map(group => [group.id, group]));
    const selfID = playerID(effective);
    const currentTime = effective.世界?.当前时间 ?? null;
    const currentYear = calendar.year(currentTime);
    const currentLocation = effective.世界?.当前地点 ?? null;
    const currentLocationChain = currentLocation?.地标 ? resolveLocationChain(catalog, currentLocation.地标) : [];
    const variableKeys = Object.keys(decl.variables?.角色 ?? {});
    const playerCustomSkills = Array.isArray(effective.开局?.玩家?.自定义技能)
      ? effective.开局.玩家.自定义技能.filter(Boolean)
      : [];

    const visibleIDs = [];
    if (isText(selfID)) visibleIDs.push(selfID);
    const presentOthers = [];
    const appearedOthers = [];
    for (const group of catalog.groups) {
      if (group.id === selfID) continue;
      if (effective.开局?.角色组?.[group.id]?.启用 !== true) continue;
      const roleState = effective.角色?.[group.id];
      if (roleState?.已初始化 !== true && roleState?.在场 !== true) continue;
      if (roleState?.在场 === true) presentOthers.push(group.id);
      else appearedOthers.push(group.id);
    }
    presentOthers.sort(codepointCompare);
    appearedOthers.sort(codepointCompare);
    visibleIDs.push(...presentOthers, ...appearedOthers);

    const entries = visibleIDs.map(id => {
      const isCustomPlayer = id === '玩家';
      const isPlayer = id === selfID;
      const group = isCustomPlayer ? null : groupsById.get(id) ?? null;
      const roleState = effective.角色?.[id] ?? {};
      const present = isPlayer ? Boolean(currentLocation?.地标) : roleState.在场 === true;
      const alive = isText(roleState.存亡) ? roleState.存亡 : '存续';

      let displayName;
      const matchTerms = new Set([id]);
      if (isCustomPlayer) {
        displayName = isText(effective.开局?.玩家?.档案?.姓名) ? effective.开局.玩家.档案.姓名.trim() : '玩家';
        matchTerms.add(displayName);
      } else {
        displayName = group ? (groupDisplayName(group, effective) || group.id) : id;
        matchTerms.add(displayName);
        if (group) {
          if (isText(group.内容?.显示名)) matchTerms.add(group.内容.显示名.trim());
          for (const alias of list(group.内容?.别名)) {
            if (isText(alias)) matchTerms.add(alias.trim());
          }
          const versionID = effective.开局?.角色组?.[group.id]?.版本ID;
          const version = list(group.内容?.版本).find(item => item?.版本ID === versionID);
          if (isText(version?.显示名)) matchTerms.add(version.显示名.trim());
          for (const alias of list(version?.别名)) {
            if (isText(alias)) matchTerms.add(alias.trim());
          }
        }
      }

      let profileId = null;
      if (!isCustomPlayer && group) {
        const resolved = view.resolveProfile(id);
        if (resolved.结果 === '成立') profileId = resolved.档案ID;
      }

      const birth = isCustomPlayer
        ? effective.开局?.玩家?.档案?.出生年
        : (group && profileId ? resolveEffectiveProfile(group, profileId, decl)?.基本信息?.出生年 : null);
      const birthYear = calendar.year(birth);
      const age = currentYear !== null && birthYear !== null && currentYear >= birthYear
        ? currentYear - birthYear
        : null;

      const location = present ? (currentLocation?.地标 ?? null) : (roleState.所在 ?? null);
      const locationChain = location ? resolveLocationChain(catalog, location) : [];
      const scene = present ? (currentLocation?.场景 ?? null) : null;
      const appearanceChanges = Array.isArray(roleState.体貌变化) ? [...roleState.体貌变化] : [];
      const abilities = view.currentAbility(id) ?? {};
      const availableSkills = view.availableSkills(id) ?? [];
      const customSkills = isPlayer && playerCustomSkills.length ? jsonClone(playerCustomSkills) : [];
      const equipment = isMap(roleState.装备) ? jsonClone(roleState.装备) : {};

      const variables = {};
      for (const key of variableKeys) {
        if (!has(roleState, key)) continue;
        const value = roleState[key];
        if (isNonEmptyValue(value)) variables[key] = jsonClone(value);
      }

      return {
        matchTerms,
        card: {
          id,
          displayName,
          isPlayer,
          present,
          alive,
          profileId,
          age,
          location,
          locationChain,
          scene,
          appearanceChanges,
          abilities,
          availableSkills,
          customSkills,
          equipment,
          variables,
        },
      };
    });

    const knownCount = entries.length;
    const presentCount = entries.filter(entry => entry.card.present).length;

    let filtered = presentOnly ? entries.filter(entry => entry.card.isPlayer || entry.card.present) : entries;
    const query = typeof role === 'string' ? role.trim() : '';
    if (query) {
      filtered = filtered.filter(entry => entry.matchTerms.has(query));
      if (!filtered.length) return failure('cast', [`未找到已出场角色：${query}`]);
    }

    const floor = session?.currentFloor ?? 0;
    return {
      ok: true,
      saveId: session?.saveId ?? null,
      title: session?.title ?? null,
      floor,
      当前时间: currentTime,
      当前地点: currentLocation ? jsonClone(currentLocation) : null,
      当前地点链: currentLocationChain,
      落档回执: formatPlayReceipt({
        floor,
        time: currentTime ?? '',
        locationChain: currentLocationChain,
        scene: currentLocation?.场景 ?? '',
      }),
      presentCount,
      knownCount,
      roles: filtered.map(entry => entry.card),
    };
  } catch (error) { return fromError('cast', error); }
}

export function formatPlayCast(result) {
  const title = isText(result?.title) ? result.title.trim() : (isText(result?.saveId) ? result.saveId.trim() : '角色面板');
  const floor = result?.floor ?? 0;
  const time = isText(result?.当前时间) ? result.当前时间.trim() : '';
  const chain = (Array.isArray(result?.当前地点链) ? result.当前地点链 : [])
    .map(item => typeof item === 'string' ? item.trim() : '')
    .filter(Boolean);
  const scene = isText(result?.当前地点?.场景) ? result.当前地点.场景.trim() : '';
  const placeParts = [
    ...(chain.length ? [chain.join('·')] : []),
    ...(scene && scene !== chain.at(-1) ? [scene] : []),
  ];
  const headerParts = [
    title,
    `第 ${floor} 楼`,
    ...(time ? [time] : []),
    ...(placeParts.length ? [placeParts.join(' · ')] : []),
    `在场 ${result?.presentCount ?? 0} / 已出场 ${result?.knownCount ?? 0}`,
  ];
  const blocks = [`# ${headerParts.join(' · ')}`];
  const roles = Array.isArray(result?.roles) ? result.roles : [];
  if (!roles.length) {
    blocks.push('（当前无已出场角色）');
    return blocks.join('\n\n');
  }
  for (const role of roles) {
    const label = role.id !== '玩家' && isText(role.displayName) && role.displayName !== role.id
      ? `${role.displayName}（${role.id}）`
      : (isText(role.displayName) ? role.displayName : role.id);
    const tags = [];
    if (role.isPlayer) {
      tags.push('[玩家]');
      if (role.present) tags.push('[在场]');
    } else {
      tags.push(role.present ? '[在场]' : '[已出场]');
    }
    if (isText(role.alive) && role.alive !== '存续') tags.push(`[${role.alive}]`);
    const lines = [`### ${label} ${tags.join(' ')}`];

    const profileParts = [];
    if (isText(role.profileId)) profileParts.push(`档案：${role.profileId}`);
    if (Number.isInteger(role.age)) profileParts.push(`年龄：${role.age}岁`);
    if (profileParts.length) lines.push(`- ${profileParts.join(' · ')}`);

    const roleChain = (Array.isArray(role.locationChain) ? role.locationChain : [])
      .map(item => typeof item === 'string' ? item.trim() : '')
      .filter(Boolean);
    const fallbackLoc = isText(role.location) ? role.location.trim() : '';
    const locText = roleChain.length ? roleChain.join('·') : fallbackLoc;
    if (locText) {
      const roleScene = role.present && isText(role.scene) ? role.scene.trim() : '';
      const lastLoc = roleChain.at(-1) ?? fallbackLoc;
      lines.push(`- 所在：${locText}${roleScene && roleScene !== lastLoc ? ` · ${roleScene}` : ''}`);
    }

    if (Array.isArray(role.appearanceChanges) && role.appearanceChanges.length) {
      lines.push(`- 体貌变化：${role.appearanceChanges.join('；')}`);
    }

    if (isMap(role.abilities)) {
      const abilityParts = [];
      for (const [dim, val] of Object.entries(role.abilities)) {
        if (!isNonEmptyValue(val)) continue;
        const formatted = formatCompactValue(val);
        if (!formatted) continue;
        if (isMap(val) || Array.isArray(val)) abilityParts.push(`${dim}（${formatted}）`);
        else abilityParts.push(`${dim}：${formatted}`);
      }
      if (abilityParts.length) lines.push(`- 能力：${abilityParts.join('；')}`);
    }

    const presetSkills = Array.isArray(role.availableSkills) ? role.availableSkills.filter(isText) : [];
    const customSkills = Array.isArray(role.customSkills)
      ? role.customSkills
        .map(item => {
          if (isText(item)) return item.trim();
          if (isMap(item) && isText(item.名称)) {
            const detail = [isText(item.说明) ? item.说明.trim() : '', isText(item.限制) ? `限制：${item.限制.trim()}` : '']
              .filter(Boolean)
              .join('；');
            return detail ? `${item.名称.trim()}（${detail}）` : item.名称.trim();
          }
          return '';
        })
        .filter(Boolean)
      : [];
    if (presetSkills.length || customSkills.length) {
      const skillSections = [];
      if (presetSkills.length) skillSections.push(presetSkills.join('、'));
      if (customSkills.length) skillSections.push(`自定义：${customSkills.join('；')}`);
      lines.push(`- 可用技能：${skillSections.join('；')}`);
    }

    if (isMap(role.equipment)) {
      const equipParts = Object.entries(role.equipment)
        .filter(([, info]) => isNonEmptyValue(info))
        .map(([name, info]) => {
          if (isMap(info)) {
            const details = [info.状态, info.位置].filter(isText);
            return details.length ? `${name}（${details.join('，')}）` : name;
          }
          return `${name}：${formatCompactValue(info)}`;
        });
      if (equipParts.length) lines.push(`- 装备：${equipParts.join('；')}`);
    }

    if (isMap(role.variables)) {
      for (const [key, val] of Object.entries(role.variables)) {
        if (!isNonEmptyValue(val)) continue;
        const formatted = formatCompactValue(val);
        if (formatted) lines.push(`- ${key}：${formatted}`);
      }
    }

    blocks.push(lines.join('\n'));
  }
  return blocks.join('\n\n');
}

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
    createdFiles: [], movedFiles: [], commands, applied: [], warnings: [], state};
  return {ok: true, files, session, state, floorRecord, chatLines: floorChat(session, state, narration),
    summary: summarizePlayState(session, state, catalog)};
}

// 这些旧有纯内存模块也会在没有 Web API 的嵌入式 JS 环境中调用克隆。
function ensureClone() {
  if (typeof globalThis.structuredClone !== 'function') {
    globalThis.structuredClone = value => value === undefined ? undefined : jsonClone(value);
  }
}

export async function initSandboxSession(spec, {defaults, preferences, nowIso} = {}) {
  ensureClone();
  try {
    if (!isMap(spec) || !isText(spec.开局时间)) fail('spec', ['spec 缺少开局时间']);
    let resolvedPreferences = defaultPreferencesCopy();
    if (has(spec, '游玩偏好') && spec.游玩偏好 !== undefined) {
      try { resolvedPreferences = normalizePlayPreferences(spec.游玩偏好); }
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
    const base = await compile(files);
    const fields = {初始地点: '新增地点', 初始势力: '新增势力', 初始装备: '新增装备', 初始角色: '新增角色'};
    const seed = Object.fromEntries(Object.entries(fields).filter(([key]) => has(spec, key)).map(([key, action]) => [action, spec[key]]));
    const schema = buildLivingExtensionSchema(base.decl);
    for (const action of Object.keys(seed)) {
      if (!has(schema.properties, action)) fail('spec', [`当前声明不支持 ${action}`]);
      const items = schema.properties[action].items;
      if (items.properties.类型) items.required = items.required.filter(key => key !== '类型');
    }
    schema.required = [];
    const errors = validateSchema(seed, schema);
    if (errors.length) fail('spec', errors);
    expansionWriter(files, base, {initial: true}).apply(seed);
    await checkFiles(files, true);
    const {catalog, decl} = await compile(files);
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

function readFace(files) {
  if (!has(files, '卡面.yaml')) return null;
  const face = parseYaml(files['卡面.yaml']);
  if (!isMap(face)) throw new Error('卡面须为 YAML 映射');
  return face;
}

export async function initCardSession({files, title, saveId, living = false, sealOptions = {}, preferences, nowIso} = {}) {
  ensureClone();
  try {
    const resolvedPreferences = normalizePlayPreferences(preferences);
    const nextFiles = normalizeFiles(files);
    await checkFiles(nextFiles, true);
    const {catalog, decl} = await compile(nextFiles);
    const face = readFace(nextFiles);
    const planID = sealOptions.方案 ?? face?.开局?.方案;
    const plan = catalog.openingPlans.find(item => item.id === planID);
    const byPlan = face?.按方案?.[planID];
    const overrides = pick(plan?.内容, ['世界线', '开局时间', '角色组', '历史选择', '玩家']);
    const config = {...face?.开局, ...overrides, ...pick(byPlan, ['玩家']), ...sealOptions};
    const protocol = createProtocol({catalog, decl});
    let state = protocol.seal(config);
    const commands = adaptOpeningCommands(byPlan?.开场命令 ?? face?.开场命令 ?? [], state.开局.玩家, {
      enabledGroups: Object.fromEntries(Object.entries(state.开局.角色组).map(([id, choice]) => [id, choice.启用])),
      optionalPresent: byPlan?.可选在场 ?? face?.可选在场 ?? [],
    });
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

export async function buildPlayContext({files, state, recentMessages = [], input = '', templates, settings, bookkeeping = true, preferences}) {
  ensureClone();
  const {catalog, decl, mount} = await compile(normalizeFiles(files));
  const protocol = createProtocol({catalog, decl});
  const mergedTemplates = {...DEFAULT_PLAY_TEMPLATES, ...templates};
  const roleplayBase = String(mergedTemplates.扮演准则 ?? '').replace(/[\r\n]+$/u, '');
  mergedTemplates.扮演准则 = `${roleplayBase}\n\n${formatPlayPreferencesBlock(preferences)}`;
  if (bookkeeping) {
    mergedTemplates.变量更新规则 = [
      '# 本局', '',
      '只写故事正文。系统独立更新本局状态，数值和协议命令留给记账。',
      '待登记事件已经发生。候选事件随剧情自然展开，动态伏笔顺着现场线索推进。', '',
      '## 地点', '', '{{地点列表}}',
    ].join('\n');
  }
  const router = createRouter({catalog, decl, protocol, settings: settings ?? await readSettings(projectRoot, {...mount, decl}),
    templates: mergedTemplates, bookkeeping});
  const messages = recentMessages.map(message => typeof message === 'string' ? message : message.mes);
  const {context, audit} = route(router, state, input ? [...messages, input] : messages);
  return {rendered: renderContext(context), audit, context};
}

function keeperFor({catalog, decl}) {
  const protocol = createProtocol({catalog, decl});
  return {protocol, bookkeeper: createBookkeeper({protocol, catalog, decl})};
}

export async function buildPlayBookkeeperPrompt({files, state, input = '', narration, hint = '', living = false, preferences}) {
  ensureClone();
  const prefs = normalizePlayPreferences(preferences);
  const runtime = await compile(normalizeFiles(files));
  const {catalog, decl} = runtime;
  const {bookkeeper} = keeperFor(runtime);
  const request = bookkeeper.request(state, {input, narration, hint});
  const schema = jsonClone(request.schema.value);
  let system = request.prompts[0].content;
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
  }
  if (prefs.narratorPersona.enabled) {
    system += `\n\n${formatNarratorIsolationBlock(prefs.narratorPersona)}`;
  }
  return {living, knownRoles: Object.keys(state.开局.角色组), knownLocations: (catalog.entries.地点 ?? []).map(entry => entry.id),
    system, user: request.prompts[1].content, schema};
}

function parseKeep(value) {
  if (typeof value === 'string') {
    const raw = value.trim();
    const fenced = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/iu);
    return JSON.parse(fenced ? fenced[1] : raw);
  }
  return jsonClone(value);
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
    let runtime = await compile(before);
    const nextBase = jsonClone(state);
    const {世界扩展: extension, ...coreKeep} = parsed;
    let expansions = {}, moved = [];
    if (has(parsed, '世界扩展')) {
      if (session.living !== true) return failure('extension-schema', ['本局未启用世界扩展']);
      const issues = validateSchema(extension, buildLivingExtensionSchema(runtime.decl));
      if (issues.length) return failure('extension-schema', issues);
      const written = expansionWriter(nextFiles, runtime).apply(extension);
      ({expansions, moved} = written);
      if (written.created.length || moved.length) {
        await checkFiles(nextFiles, false);
        runtime = await compile(nextFiles);
        for (const id of expansions.新增角色 ?? []) {
          Object.defineProperty(nextBase.开局.角色组, id, {value: {启用: true, 版本ID: id},
            enumerable: true, writable: true, configurable: true});
        }
      }
    }
    const {protocol, bookkeeper} = keeperFor(runtime);
    const request = bookkeeper.request(nextBase, {input, narration});
    const issues = validateSchema(coreKeep, request.schema.value);
    if (issues.length) return failure('schema', issues, {commands: []});
    const {commands, errors} = bookkeeper.toCommands(nextBase, coreKeep);
    const result = applyCommands(protocol, nextBase, commands);
    const warnings = [...errors, ...result.失败.map(item => `${item.命令} (#${item.序号}) ${item.错误码}：${item.说明}`)];
    if (warnings.length && !allowPartial) return failure('protocol', warnings, {commands});
    const nextSession = {...session, currentFloor: session.currentFloor + 1, updatedAt: timestamp(nowIso)};
    const nextState = result.state;
    const fileOps = differences(before, nextFiles, moved);
    const floorRecord = {floor: nextSession.currentFloor, timestamp: nextSession.updatedAt, input, narration, keepJson: parsed,
      expansions, createdFiles: fileOps.created, movedFiles: fileOps.moved, commands, applied: result.已写入, warnings, state: nextState};
    return {ok: true, files: nextFiles, fileOps, session: nextSession, state: nextState, floorRecord,
      chatLines: floorChat(nextSession, nextState, narration, input), expansions, applied: result.已写入, warnings,
      summary: summarizePlayState(nextSession, nextState, runtime.catalog)};
  } catch (error) { return fromError('worldbook', error); }
}

export function rollbackPlaySession({files, session, floors, targetFloor, chatLines = [], nowIso}) {
  if (!Number.isInteger(targetFloor) || targetFloor < 0 || targetFloor >= session.currentFloor) {
    return failure('undo', [`目标楼层须为 0 至 ${session.currentFloor - 1} 的整数`]);
  }
  try {
    const before = normalizeFiles(files), nextFiles = {...before};
    const byFloor = new Map(Object.values(floors).map(record => [record.floor, record]));
    const target = byFloor.get(targetFloor);
    if (!isMap(target?.state)) throw new Error(`缺少目标楼层快照：${targetFloor}`);
    const removedFloors = [], moved = [];
    for (let floor = session.currentFloor; floor > targetFloor; floor--) {
      const record = byFloor.get(floor);
      if (!record) throw new Error(`缺少楼层快照：${floor}`);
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
    return {ok: true, files: nextFiles, fileOps: differences(before, nextFiles, netMoves), session: nextSession,
      state: jsonClone(target.state), chatLines: chatLines.filter(line => (typeof line === 'string' ? JSON.parse(line) : line).floor <= targetFloor),
      removedFloors};
  } catch (error) { return fromError('undo', error); }
}

export async function exportPlayToCanon({files, session, state, chatLines = [], options = {}}) {
  ensureClone();
  try {
    const exportedFiles = normalizeFiles(files);
    const {catalog, decl} = await compile(exportedFiles);
    const face = readFace(exportedFiles);
    const messages = chatLines.map(line => typeof line === 'string' ? JSON.parse(line) : line);
    const bundle = {
      root: worldbookRoot,
      files: Object.fromEntries(Object.entries(exportedFiles).map(([key, value]) => [`${projectRoot}/${key}`, value])),
      planOpenings: face?.按方案, openingGreeting: face?.开场白,
    };
    const patch = await buildContinuationPatch({catalog, decl, bundle, state, messages, options: {...options,
      adoptCustomPlayer: options.adoptCustomPlayer ?? options.adoptPlayer ?? false,
      promoteDynamicEvents: options.promoteDynamicEvents ?? options.promoteEvents ?? false}});
    if (!patch.ok) return failure('export', patch.warnings);
    for (const key of patch.deletedFiles) delete exportedFiles[fileKey(key.slice(projectRoot.length + 1))];
    for (const [key, value] of Object.entries(patch.filesPatch)) exportedFiles[fileKey(key.slice(projectRoot.length + 1))] = value;
    const {planID, planOpening} = patch;
    const greeting = [planOpening.开场白, face?.开场白].find(value => isText(value) && !/<\/?命令>/u.test(value))
      ?? '故事从这里继续。';
    const opening = {...planOpening, 开场白: greeting};
    const nextFace = {
      ...(face ?? {
        卡ID: session.saveId, 卡版本: '1.0.0', 名称: session.title, 描述: '从游玩存档延续的世界书。',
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
    const check = await checkFiles(exportedFiles, true);
    return {ok: true, files: exportedFiles, faceYaml, planID, summary: {...patch.summary, check: check.summary},
      warnings: patch.warnings};
  } catch (error) { return fromError('export', error); }
}
