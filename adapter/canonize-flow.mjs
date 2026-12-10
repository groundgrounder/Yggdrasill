// 卡内合流核心流程：模式 A（极速续章固化，零 LLM）与模式 B（AI 提炼合流 + 自动补修闭环 + 勾选裁剪 + 断点暂存）。
// 纯浏览器 ESM，零宿主内置模块、零 WebCrypto 安全上下文依赖，绝不原地覆写当前角色卡或聊天记录。
import {compileWorldbook} from '../core/catalog.mjs';
import {
  buildContinuationPatch,
  compileCanonizeProposal,
  extractChatSession,
  validateCanonizedWorldbook,
} from '../core/canonize.mjs';
import {DEBUT_PREFIX, FORBIDDEN_TERMS} from '../core/contract.mjs';
import {formatCalendar} from '../core/text.mjs';
import {codepointCompare, has, isMap, isText, list, pairs} from '../core/utils.mjs';
import {locateBundleLiteralSpan, locateYggScript} from './bundle-locator.mjs';
import {createMemFs, memPath} from './memfs.mjs';
import {escapeHtml, sanitizeText} from './records.mjs';
import {repackCardInMemory} from './repack.mjs';

export const DRAFT_KEY_PREFIX = 'yggdrasill:canonize-draft';
export const MAX_REPAIR_ROUNDS = 2;
export const DEFAULT_CHUNK_CHARS = 10000;

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PROPOSAL_LIST_KEYS = ['新增角色组', '角色档案更新', '新增事件', '事件新增分支'];
const WORLDBOOK_ROOT = '/项目/世界书';
const clone = value => (value === undefined ? undefined : structuredClone(value));

export function isPngBytes(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < PNG_MAGIC.length) return false;
  for (let i = 0; i < PNG_MAGIC.length; i++) {
    if (bytes[i] !== PNG_MAGIC[i]) return false;
  }
  return true;
}

export function sanitizeFilename(name, ext = 'json') {
  const clean = String(name ?? '')
    .replace(/[\\/:*?"<>|\r\n\t]+/gu, '_')
    .replace(/^\.+|\.+$/gu, '')
    .trim();
  const base = clean || '世界树衍生卡';
  const normalizedExt = ext === 'png' ? 'png' : 'json';
  const stripped = base.replace(/\.(?:png|json)$/iu, '') || '世界树衍生卡';
  return `${stripped}.${normalizedExt}`;
}

// 桥接酒馆助手 getChatMessages() 的 message.data.世界树 结构与 extractChatSession() 的 variables/extra 结构。
export function normalizeChatMessages(rawMessages) {
  if (!Array.isArray(rawMessages)) return [];
  return rawMessages.map(message => {
    if (!isMap(message)) return message;
    if (isMap(message.data?.世界树) && !message.variables?.世界树 && !message.extra?.世界树) {
      return {
        ...message,
        extra: {...(isMap(message.extra) ? message.extra : {}), 世界树: message.data.世界树},
      };
    }
    return message;
  });
}

export function defaultReadCurrentCard() {
  try {
    const ctx = typeof globalThis.SillyTavern?.getContext === 'function'
      ? globalThis.SillyTavern.getContext()
      : null;
    if (!ctx || typeof ctx !== 'object') {
      return {
        ok: false,
        code: '合流.宿主',
        message: '当前酒馆上下文不可用，无法读取正在游玩的角色卡。',
      };
    }
    const chid = ctx.characterId ?? globalThis.this_chid;
    const card = (Array.isArray(ctx.characters) && chid !== undefined && chid !== null ? ctx.characters[chid] : null)
      ?? (isMap(ctx.characters) && chid !== undefined && chid !== null ? ctx.characters[chid] : null)
      ?? (isMap(ctx.character) ? ctx.character : null);
    if (!isMap(card)) {
      return {
        ok: false,
        code: '合流.宿主',
        message: '未能从酒馆上下文定位当前角色卡，请确认已在单卡聊天中打开世界树角色卡。',
      };
    }
    const script = locateYggScript(card);
    const {value: cardBundle} = locateBundleLiteralSpan(script.content);
    return {
      ok: true,
      card,
      bundle: cardBundle,
      avatar: typeof card.avatar === 'string' ? card.avatar : '',
    };
  } catch (error) {
    return {
      ok: false,
      code: error?.code ?? '合流.读卡失败',
      message: sanitizeText(error?.message ?? '读取当前角色卡脚本失败'),
    };
  }
}

export async function defaultFetchAvatarPng(card) {
  const avatar = typeof card?.avatar === 'string' ? card.avatar.trim() : '';
  if (!avatar || typeof globalThis.fetch !== 'function') return null;
  try {
    const response = await globalThis.fetch('/characters/' + encodeURIComponent(avatar));
    if (!response?.ok) return null;
    const buffer = await response.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    return isPngBytes(bytes) ? bytes : null;
  } catch {
    return null;
  }
}

function resolveDownloadDocument() {
  try {
    if (typeof globalThis.$ === 'function') {
      const doc = globalThis.$('body')?.[0]?.ownerDocument;
      if (doc && typeof doc.createElement === 'function') return doc;
    }
  } catch {}
  try {
    if (globalThis.parent && globalThis.parent !== globalThis && typeof globalThis.parent.document?.createElement === 'function') {
      return globalThis.parent.document;
    }
  } catch {}
  return typeof globalThis.document?.createElement === 'function' ? globalThis.document : null;
}

export function defaultDownloadFile(filename, bytesOrText, mimeType = 'application/octet-stream') {
  if (typeof globalThis.Blob !== 'function' || typeof globalThis.URL?.createObjectURL !== 'function') {
    throw new Error('当前环境不支持浏览器 Blob 文件下载');
  }
  const doc = resolveDownloadDocument();
  if (!doc) throw new Error('当前环境缺少可用的文档对象，无法触发下载');
  const blob = new globalThis.Blob([bytesOrText], {type: mimeType});
  const url = globalThis.URL.createObjectURL(blob);
  const link = doc.createElement('a');
  link.href = url;
  link.download = filename;
  if (link.style) link.style.display = 'none';
  doc.body?.appendChild?.(link);
  link.click();
  link.remove?.();
  if (typeof globalThis.setTimeout === 'function') {
    globalThis.setTimeout(() => {
      try { globalThis.URL.revokeObjectURL(url); } catch {}
    }, 10_000);
  }
}

export function createDefaultSelection(proposal = {}, {includeContinuation = true} = {}) {
  const selection = {};
  for (const key of PROPOSAL_LIST_KEYS) {
    selection[key] = Array.isArray(proposal?.[key]) ? proposal[key].map(() => true) : [];
  }
  selection.新增开局方案 = isMap(proposal?.新增开局方案);
  selection.附加续章方案 = Boolean(includeContinuation);
  return selection;
}

function isItemSelected(sel, index) {
  if (sel === undefined || sel === null) return true;
  if (Array.isArray(sel)) return sel[index] !== false;
  if (sel instanceof Set) return sel.has(index);
  if (typeof sel === 'object') return sel[index] !== false;
  return Boolean(sel);
}

export function filterProposal(proposal, selection = {}) {
  if (!isMap(proposal)) return {};
  const filtered = {};
  for (const key of PROPOSAL_LIST_KEYS) {
    if (!Array.isArray(proposal[key])) continue;
    const kept = proposal[key].filter((_, index) => isItemSelected(selection?.[key], index));
    if (kept.length) filtered[key] = clone(kept);
  }
  if (isMap(proposal.新增开局方案) && selection?.新增开局方案 !== false) {
    filtered.新增开局方案 = clone(proposal.新增开局方案);
  }
  return filtered;
}

export function hasProposalContent(proposal) {
  if (!isMap(proposal)) return false;
  if (PROPOSAL_LIST_KEYS.some(key => Array.isArray(proposal[key]) && proposal[key].length > 0)) return true;
  return isMap(proposal.新增开局方案);
}

export function chunkTurns(turns, {maxChars = DEFAULT_CHUNK_CHARS} = {}) {
  const budget = Math.max(1000, Math.round(Number(maxChars) || DEFAULT_CHUNK_CHARS));
  const roleLabel = role => (role === 'user' ? '玩家' : role === 'assistant' ? '叙事' : '系统');
  const lines = (Array.isArray(turns) ? turns : []).map(turn => {
    const prefix = `[第 ${turn.floor} 楼 · ${roleLabel(turn.role)}] `;
    const summaryNote = isText(turn.summary) ? `（记账摘要：${turn.summary}）` : '';
    return `${prefix}${turn.text}${summaryNote}`;
  });
  if (!lines.length) return [];
  const chunks = [];
  let current = [], currentLen = 0;
  for (const line of lines) {
    if (current.length && currentLen + line.length + 1 > budget) {
      chunks.push(current.join('\n'));
      current = [];
      currentLen = 0;
    }
    if (line.length > budget) {
      // 超长单楼截断分片，确保不超出上下文预算。
      for (let offset = 0; offset < line.length; offset += budget) {
        chunks.push(line.slice(offset, offset + budget));
      }
      continue;
    }
    current.push(line);
    currentLen += line.length + 1;
  }
  if (current.length) chunks.push(current.join('\n'));
  return chunks;
}

export function buildCanonizeSchema() {
  const text = {type: 'string'};
  const textArray = {type: 'array', items: text};
  return {
    name: '世界树合流提案',
    strict: false,
    value: {
      type: 'object',
      properties: {
        新增角色组: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              角色组ID: text,
              显示名: text,
              别名: textArray,
              分类: text,
              初始所在: text,
              基本信息: {type: 'object'},
              角色印象: {type: 'object'},
            },
            required: ['角色组ID', '显示名'],
          },
        },
        角色档案更新: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              角色组ID: text,
              档案ID: text,
              前置档案: text,
              事件ID: text,
              分支ID: text,
              基本信息: {type: 'object'},
              角色印象: {type: 'object'},
            },
            required: ['角色组ID', '档案ID'],
          },
        },
        新增事件: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              事件ID: text,
              事件标题: text,
              事件概要: text,
              主类型: text,
              标签: textArray,
              影响范围: text,
              公开信息: textArray,
              触发时间: {
                type: 'object',
                properties: {最早: text, 最晚: text},
                required: ['最早', '最晚'],
              },
              地点: textArray,
              核心参与者: textArray,
              关联事件: textArray,
              分支: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    分支ID: text,
                    分支条件: text,
                    分支结果: text,
                    变化: {type: 'array', items: {type: 'object'}},
                  },
                  required: ['分支ID', '分支条件', '分支结果'],
                },
              },
              角色位置: {type: 'array', items: {type: 'object'}},
            },
            required: ['事件ID', '事件概要', '触发时间', '分支'],
          },
        },
        事件新增分支: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              事件ID: text,
              分支: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    分支ID: text,
                    分支条件: text,
                    分支结果: text,
                    变化: {type: 'array', items: {type: 'object'}},
                  },
                  required: ['分支ID', '分支条件', '分支结果'],
                },
              },
              角色位置: {type: 'array', items: {type: 'object'}},
            },
            required: ['事件ID', '分支'],
          },
        },
        新增开局方案: {
          type: 'object',
          properties: {
            方案ID: text,
            概述: text,
            世界线: text,
            开局时间: text,
            开局地点: text,
            开场白: text,
          },
        },
      },
      required: ['新增角色组', '角色档案更新', '新增事件', '事件新增分支'],
    },
  };
}

export function buildCanonizeContextSummary({catalog, decl, state}) {
  const groups = list(catalog?.groups).map(group => ({
    角色组ID: group.id,
    显示名: group.内容?.显示名 ?? group.id,
    已有档案: list(group.内容?.档案).map(item => item.档案ID),
  }));
  const events = list(catalog?.events).map(event => ({
    事件ID: event.id,
    标题: event.内容?.事件标题 ?? event.id,
    时间: `${event.内容?.触发时间?.最早 ?? ''} — ${event.内容?.触发时间?.最晚 ?? ''}`,
    分支: list(event.内容?.分支).map(branch => branch.分支ID),
  }));
  const locations = list(catalog?.entries?.地点).map(entry => entry.id).sort(codepointCompare);
  const worldlines = list(catalog?.worldlines).map(item => item.id).sort(codepointCompare);
  const roleClasses = list(decl?.roleClasses?.分类);
  const eventTypes = list(decl?.classification?.主类型);
  const eventTags = list(decl?.classification?.标签);
  const forbidden = [...new Set([...FORBIDDEN_TERMS, ...list(decl?.textRules?.禁用词).filter(isText)])];
  const dynamicEvents = pairs(state?.事件)
    .filter(([id, rec]) => rec?.状态 === 1 && !id.startsWith(DEBUT_PREFIX) && !catalog?.eventIds?.includes(id))
    .map(([id, rec]) => ({事件ID: id, 时间: rec.实际时间, 摘要: rec.摘要, 地点: rec.地点 ?? ''}));
  const foreshadows = list(state?.动态伏笔).map(item => ({伏笔ID: item.伏笔ID, 内容: item.内容}));

  return {
    纪年格式: formatCalendar(decl?.calendar),
    当前时间: state?.世界?.当前时间 ?? '',
    当前地点: state?.世界?.当前地点 ?? null,
    世界线: worldlines,
    已有角色组: groups,
    已有预设事件: events,
    已声明地点: locations,
    角色分类: roleClasses,
    事件主类型: eventTypes,
    事件标签: eventTags,
    严禁禁忌词: forbidden,
    本局动态事件: dynamicEvents,
    本局活跃伏笔: foreshadows,
  };
}

function buildProposalSystemPrompt(summary) {
  return [
    '你是世界树（Yggdrasill）世界书合流编辑助手。',
    '任务：阅读一段已游玩的对话正文，从中提炼值得永久合流进世界书的结构化 JSON 提案。',
    '只提炼正文明确建立的新角色、角色成长/分期变化、重要新事件、已有预设事件的新分支，日常寒暄与琐碎动作一律忽略，宁缺毋滥。',
    '',
    '严格约束：',
    '1. 只输出一个合法 JSON 对象，顶层允许字段：新增角色组、角色档案更新、新增事件、事件新增分支、新增开局方案（若不需新建开局方案可省略该字段）。',
    '2. 角色组ID、事件ID、分支ID、档案ID 须为简洁可读短语，不得含 / \\ . 空格或特殊符号；严禁使用任何禁忌词。',
    `3. 严禁出现以下系统禁忌词（包括正文、概要、台词、档案与ID）：${summary.严禁禁忌词.join('、')}。`,
    '4. 新增事件的「触发时间」必须使用当前世界书纪年格式写出合法的 {最早, 最晚}；「地点」只可填「已声明地点」中存在的 ID（不在库内则填空数组 []）；「核心参与者」只可填「已有角色组」或本次「新增角色组」中的角色组ID。',
    '5. 角色档案更新必须指向「已有角色组」中的角色组ID，且必须提供「事件ID」（可指向已有预设事件或本次新增事件）作为生效条件，以及新的「档案ID」。',
    '6. 事件新增分支必须指向「已有预设事件」中的事件ID，分支ID不得与该事件已有分支重复。',
    '7. 角色位置（若写）须含 角色组ID、角色概要、角色定位（字符串数组），事件触发语料为可选数组 [{触发情境, 候选台词}]。',
    '8. 所有数组无内容时返回空数组 []，严禁编造未在库中声明的地点、角色组或变量路径。',
    '',
    '当前世界书与本局摘要（JSON）：',
    JSON.stringify(summary),
  ].join('\n');
}

export function buildProposalPrompts({summary, dialogueText, focusNotes = ''}) {
  const system = buildProposalSystemPrompt(summary);
  const userParts = [
    '## 待提炼的对话内容',
    dialogueText,
  ];
  if (isText(focusNotes)) {
    userParts.push('', '## 玩家补充关注点', focusNotes.trim());
  }
  userParts.push('', '请按系统要求输出合流提案 JSON 对象。');
  return [
    {role: 'system', content: system},
    {role: 'user', content: userParts.join('\n')},
  ];
}

export function buildRepairPrompts({summary, previousProposalText, repairPromptSummary, focusNotes = ''}) {
  const system = buildProposalSystemPrompt(summary);
  const userParts = [
    '## 上一次生成的合流提案',
    previousProposalText,
    '',
    '## 世界书检查器与干跑校验报告的错误（必须全部修正）',
    repairPromptSummary,
  ];
  if (isText(focusNotes)) {
    userParts.push('', '## 玩家补充关注点', focusNotes.trim());
  }
  userParts.push(
    '',
    '请保留上一次提案中合法合理的条目，仅修正上述全部校验错误（如修正日期格式、移除未声明地点/角色引用、替换禁忌词、补齐缺失必填项），输出修正后的完整合流提案 JSON 对象。',
  );
  return [
    {role: 'system', content: system},
    {role: 'user', content: userParts.join('\n')},
  ];
}

function buildDigestPrompts({summary, chunkText, index, total, focusNotes = ''}) {
  const system = [
    '你是世界树对话整理助手。当前对话较长，请把这一段整理成紧凑事实摘要，保留：新出场的重要人物（姓名、外貌、身份、性格）、已有角色的重要变化、关键事件（含发生时间、地点、参与者与结果）、已有事件的新走向。',
    '只记录正文明确写出的事实，不编造、不写点评，输出简洁纯文本要点即可。',
    `当前纪年：${summary.纪年格式}；已声明地点：${summary.已声明地点.join('、') || '无'}；已有角色组：${summary.已有角色组.map(g => g.角色组ID).join('、')}`,
  ].join('\n');
  const user = [
    `## 对话分段 ${index + 1}/${total}`,
    chunkText,
    ...(isText(focusNotes) ? ['', `## 关注点：${focusNotes.trim()}`] : []),
  ].join('\n');
  return [
    {role: 'system', content: system},
    {role: 'user', content: user},
  ];
}

function normalizeProposalObject(raw) {
  if (!isMap(raw)) throw new Error('模型输出不是合法的 JSON 映射对象');
  const out = {};
  for (const key of PROPOSAL_LIST_KEYS) {
    if (Array.isArray(raw[key])) out[key] = raw[key];
    else if (raw[key] === undefined || raw[key] === null) out[key] = [];
    else throw new Error(`提案字段「${key}」须为数组`);
  }
  if (isMap(raw.新增开局方案) && Object.keys(raw.新增开局方案).length > 0) {
    out.新增开局方案 = raw.新增开局方案;
  }
  return out;
}

function defaultsFromBundle(targetBundle) {
  return {
    开场命令: targetBundle?.openingCommands ?? [],
    开场白: targetBundle?.openingGreeting,
    可选在场: targetBundle?.openingOptionalPresent ?? [],
    必需角色组: targetBundle?.openingRequiredGroups ?? [],
  };
}

function defaultCardMeta(card, manifest) {
  const data = isMap(card?.data) ? card.data : card;
  const name = isText(data?.name) ? data.name.trim() : (isText(manifest?.卡ID) ? manifest.卡ID : '世界树角色卡');
  const version = isText(data?.character_version) ? data.character_version.trim() : (manifest?.卡版本 ?? '1.0.0');
  return {name, version};
}

function safeStorageGet(storage, key) {
  try {
    if (!storage || typeof storage.getItem !== 'function') return null;
    const raw = storage.getItem(key);
    if (!isText(raw)) return null;
    const parsed = JSON.parse(raw);
    return isMap(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function safeStorageSet(storage, key, value) {
  try {
    if (!storage || typeof storage.setItem !== 'function') return false;
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function safeStorageRemove(storage, key) {
  try {
    if (!storage || typeof storage.removeItem !== 'function') return false;
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function createCanonizeFlow({
  bundle,
  manifest,
  catalog,
  decl,
  protocol,
  messages,
  chatId,
  keeperSettings,
  callKeeper,
  parseJson,
  refresh = null,
  popup,
  dialogNode,
  toastr = globalThis.toastr,
  session = null,
  isKeeping = () => false,
  isGeneratingOrEmptyTail = () => null,
  readCurrentCard = defaultReadCurrentCard,
  fetchAvatarPng = defaultFetchAvatarPng,
  downloadFile = defaultDownloadFile,
  storage = undefined,
  maxChunkChars = DEFAULT_CHUNK_CHARS,
  maxRepairRounds = MAX_REPAIR_ROUNDS,
}) {
  let busy = false;

  const getStorage = () => {
    if (storage !== undefined) return storage;
    try { return globalThis.localStorage ?? null; }
    catch { return null; }
  };

  const resolveChatId = () => {
    try {
      const value = typeof chatId === 'function' ? chatId() : chatId;
      return isText(value) ? value.trim() : 'default';
    } catch {
      return 'default';
    }
  };

  const draftKey = (id = resolveChatId()) => `${DRAFT_KEY_PREFIX}:${manifest?.卡ID ?? bundle?.manifest?.卡ID ?? 'card'}:${id}`;

  function loadDraft(id) {
    const data = safeStorageGet(getStorage(), draftKey(id));
    if (!data || data.version !== 1) return null;
    return data;
  }

  function saveDraft(patch, id) {
    const existing = loadDraft(id) ?? {version: 1};
    const next = {
      ...existing,
      ...patch,
      version: 1,
      updatedAt: new Date().toISOString(),
    };
    safeStorageSet(getStorage(), draftKey(id), next);
    return next;
  }

  function clearDraft() {
    return safeStorageRemove(getStorage(), draftKey());
  }

  function getRawMessages() {
    const raw = typeof messages === 'function' ? messages() : messages;
    return Array.isArray(raw) ? raw : [];
  }

  function checkAvailable({requireModel = false} = {}) {
    if (session?.openingSubmitting) {
      return {ok: false, code: '合流.开局中', message: '正在开局中，请等待开局完成后再使用合流导出。'};
    }
    if (session?.openingPending) {
      return {ok: false, code: '合流.未开局', message: '当前尚未开局，请先完成开局后再使用合流导出。'};
    }
    if (session?.integrity) {
      return {ok: false, code: '合流.存档阻断', message: '当前存档处于只读阻断态，请先处理存档问题后再合流导出。'};
    }
    if (session?.upgrade) {
      return {ok: false, code: '合流.待升级', message: '当前世界书有待升级提示，请先完成本局升级后再合流导出。'};
    }
    if (requireModel) {
      if (isKeeping?.()) {
        return {ok: false, code: '合流.记账中', message: '当前正在记账或调用模型，请等待当前记账完成后再开始 AI 提炼。'};
      }
      const busyMsg = isGeneratingOrEmptyTail?.(getRawMessages());
      if (busyMsg) {
        return {ok: false, code: '合流.生成中', message: busyMsg};
      }
      if (typeof callKeeper !== 'function' || typeof parseJson !== 'function') {
        return {ok: false, code: '合流.无模型接口', message: '当前环境未提供可用的模型调用接口，请使用模式 A（极速续章）。'};
      }
    }
    return {ok: true};
  }

  function inspectFloors() {
    const normalized = normalizeChatMessages(getRawMessages());
    const extracted = extractChatSession(normalized);
    const floorOptions = [];
    let latestYggFloor = null;
    for (const msg of normalized) {
      const floor = Number.isSafeInteger(msg?.message_id) ? msg.message_id : floorOptions.length;
      const role = msg?.role ?? (msg?.is_system === true ? 'system' : msg?.is_user === true ? 'user' : 'assistant');
      const hasRec = Boolean(msg?.extra?.世界树?.本局 || msg?.variables?.世界树?.本局
        || msg?.variables?.[msg?.swipe_id ?? 0]?.世界树?.本局);
      if (hasRec) latestYggFloor = floor;
      const preview = String(msg?.message ?? msg?.mes ?? '').replace(/\s+/gu, ' ').trim().slice(0, 28);
      floorOptions.push({
        floor,
        role,
        hasRecord: hasRec,
        label: `第 ${floor} 楼（${role === 'user' ? '玩家' : role === 'assistant' ? '叙事' : '系统'}${hasRec ? ' · 已记账' : ''}）${preview ? ` ${preview}` : ''}`,
      });
    }
    const latestState = extracted.latestRecord?.本局 ?? session?.last?.state ?? null;
    const hasCustomPlayer = latestState?.开局?.玩家?.模式 === '自建';
    const presetIds = new Set(catalog?.eventIds ?? []);
    const dynamicEventCount = pairs(latestState?.事件)
      .filter(([id, rec]) => rec?.状态 === 1 && !id.startsWith(DEBUT_PREFIX) && !presetIds.has(id)).length;
    const cardCheck = readCurrentCard();
    const meta = cardCheck.ok
      ? defaultCardMeta(cardCheck.card, cardCheck.bundle?.manifest ?? manifest)
      : defaultCardMeta(null, manifest);
    return {
      isYggdrasillChat: extracted.isYggdrasillChat,
      totalFloors: floorOptions.length,
      yggFloorCount: extracted.yggFloorCount,
      latestYggFloor: latestYggFloor ?? Math.max(0, floorOptions.length - 1),
      floorOptions,
      currentTime: latestState?.世界?.当前时间 ?? '',
      hasCustomPlayer,
      dynamicEventCount,
      cardName: meta.name,
      cardVersion: meta.version,
      hasAvatar: Boolean(cardCheck.ok && isText(cardCheck.avatar)),
      cardReadable: cardCheck.ok,
      cardError: cardCheck.ok ? '' : cardCheck.message,
      state: latestState,
    };
  }

  function buildFaceOverrides({cardName, cardVersion, setAsDefaultPlan, planID}) {
    const overrides = {};
    if (isText(cardName)) overrides.名称 = cardName.trim();
    if (isText(cardVersion)) overrides.卡版本 = cardVersion.trim();
    if (setAsDefaultPlan === true && isText(planID)) overrides.默认方案 = planID;
    return overrides;
  }

  async function finalizeExport({
    card,
    cardBundle,
    files,
    planOpenings = {},
    faceOverrides = {},
    format = 'png',
    summary = {},
    warnings = [],
    conflicts = [],
    extra = {},
  }) {
    const wantPng = format !== 'json';
    let avatarPngBytes = null;
    let downgradedFromPng = false;
    if (wantPng) {
      avatarPngBytes = await fetchAvatarPng(card);
      if (!isPngBytes(avatarPngBytes)) {
        avatarPngBytes = null;
        downgradedFromPng = true;
      }
    }
    const repacked = await repackCardInMemory({
      card,
      files,
      planOpenings,
      faceOverrides,
      avatarPngBytes,
    });
    if (!repacked.ok) {
      const detail = [...(repacked.errors ?? []), ...(repacked.dryRunErrors ?? [])]
        .map(item => `${item.文件} [${item.规则}] ${item.说明}`).join('\n');
      return {
        ok: false,
        code: repacked.code ?? '合流.重打包失败',
        message: repacked.message ?? '世界书校验或重打包失败，未导出角色卡。',
        errors: repacked.errors ?? [],
        dryRunErrors: repacked.dryRunErrors ?? [],
        repairPromptSummary: detail,
      };
    }
    const actualFormat = repacked.pngBytes ? 'png' : 'json';
    const exportName = faceOverrides.名称 ?? defaultCardMeta(repacked.card, repacked.manifest).name;
    const filename = sanitizeFilename(exportName, actualFormat);
    const payload = actualFormat === 'png' ? repacked.pngBytes : repacked.cardJsonText;
    const mimeType = actualFormat === 'png' ? 'image/png' : 'application/json;charset=utf-8';
    try {
      await downloadFile(filename, payload, mimeType);
    } catch (error) {
      return {
        ok: false,
        code: '合流.下载失败',
        message: `新卡已生成，但触发浏览器下载失败：${sanitizeText(error?.message ?? error)}`,
      };
    }
    clearDraft();
    return {
      ok: true,
      filename,
      format: actualFormat,
      downgradedFromPng,
      summary,
      warnings,
      conflicts,
      manifest: repacked.manifest,
      card: repacked.card,
      cardJsonText: repacked.cardJsonText,
      pngBytes: repacked.pngBytes,
      ...extra,
    };
  }

  async function previewModeA(config = {}) {
    const avail = checkAvailable({requireModel: false});
    if (!avail.ok) return avail;
    const normalized = normalizeChatMessages(getRawMessages());
    const toFloor = Number.isSafeInteger(config.toFloor) ? config.toFloor : undefined;
    let extracted;
    try {
      extracted = extractChatSession(normalized, toFloor !== undefined ? {toFloor} : {});
    } catch (error) {
      return {ok: false, code: '合流.楼层范围', message: sanitizeText(error?.message ?? '楼层范围不合法')};
    }
    if (!extracted.isYggdrasillChat || !extracted.latestRecord?.本局) {
      return {ok: false, code: '合流.无记录', message: '所选楼层范围内未找到有效的世界树正式记录，无法生成续章。'};
    }
    const cardCheck = readCurrentCard();
    const targetBundle = cardCheck.ok ? cardCheck.bundle : bundle;
    const patch = await buildContinuationPatch({
      catalog,
      decl,
      bundle: targetBundle,
      state: extracted.latestRecord.本局,
      messages: normalized,
      options: {
        ...(toFloor !== undefined ? {toFloor} : {}),
        ...(isText(config.planID) ? {planID: config.planID.trim()} : {}),
        ...(isText(config.planSummary) ? {planSummary: config.planSummary.trim()} : {}),
        ...(isText(config.greeting) ? {greeting: config.greeting.trim()} : {}),
        adoptCustomPlayer: config.adoptCustomPlayer ?? true,
        playAdoptedPlayer: config.playAdoptedPlayer ?? true,
        promoteDynamicEvents: config.promoteDynamicEvents === true,
      },
    });
    if (!patch.ok) {
      return {
        ok: false,
        code: '合流.续章失败',
        message: patch.warnings?.join('；') || '生成续章补丁失败',
        warnings: patch.warnings ?? [],
        conflicts: patch.conflicts ?? [],
      };
    }
    const mergedFiles = {...targetBundle.files, ...patch.filesPatch};
    const nextPlanOpenings = {...targetBundle.planOpenings, [patch.planID]: patch.planOpening};
    const validation = await validateCanonizedWorldbook({
      files: mergedFiles,
      root: targetBundle.root ?? WORLDBOOK_ROOT,
      planOpenings: nextPlanOpenings,
      openingSpec: targetBundle.opening,
      defaults: defaultsFromBundle(targetBundle),
    });
    return {
      ok: validation.ok,
      patch,
      validation,
      filesAdded: Object.keys(patch.filesPatch).sort(codepointCompare),
      planID: patch.planID,
      planOpening: patch.planOpening,
      adoptedGroupID: patch.adoptedGroupID,
      promotedEventIDs: patch.promotedEventIDs,
      stateCarryoverEventID: patch.stateCarryoverEventID,
      summary: patch.summary,
      warnings: patch.warnings ?? [],
      conflicts: patch.conflicts ?? [],
      errors: validation.errors ?? [],
      dryRunErrors: validation.dryRunErrors ?? [],
      repairPromptSummary: validation.repairPromptSummary ?? '',
      message: validation.ok ? '' : '续章预览未通过世界书校验，请检查错误详情。',
    };
  }

  async function exportModeA(config = {}) {
    if (busy) return {ok: false, code: '合流.进行中', message: '已有合流操作正在执行，请稍候。'};
    const avail = checkAvailable({requireModel: false});
    if (!avail.ok) return avail;
    busy = true;
    try {
      const cardCheck = readCurrentCard();
      if (!cardCheck.ok) return cardCheck;
      const {card, bundle: cardBundle} = cardCheck;
      const normalized = normalizeChatMessages(getRawMessages());
      const toFloor = Number.isSafeInteger(config.toFloor) ? config.toFloor : undefined;
      const extracted = extractChatSession(normalized, toFloor !== undefined ? {toFloor} : {});
      if (!extracted.isYggdrasillChat || !extracted.latestRecord?.本局) {
        return {ok: false, code: '合流.无记录', message: '所选楼层范围内未找到有效的世界树正式记录，无法导出续章新卡。'};
      }
      const patch = await buildContinuationPatch({
        catalog,
        decl,
        bundle: cardBundle,
        state: extracted.latestRecord.本局,
        messages: normalized,
        options: {
          ...(toFloor !== undefined ? {toFloor} : {}),
          ...(isText(config.planID) ? {planID: config.planID.trim()} : {}),
          ...(isText(config.planSummary) ? {planSummary: config.planSummary.trim()} : {}),
          ...(isText(config.greeting) ? {greeting: config.greeting.trim()} : {}),
          adoptCustomPlayer: config.adoptCustomPlayer ?? true,
          playAdoptedPlayer: config.playAdoptedPlayer ?? true,
          promoteDynamicEvents: config.promoteDynamicEvents === true,
        },
      });
      if (!patch.ok) {
        return {
          ok: false,
          code: '合流.续章失败',
          message: patch.warnings?.join('；') || '生成续章补丁失败',
          warnings: patch.warnings ?? [],
          conflicts: patch.conflicts ?? [],
        };
      }
      const faceOverrides = buildFaceOverrides({
        cardName: config.cardName,
        cardVersion: config.cardVersion,
        setAsDefaultPlan: config.setAsDefaultPlan === true,
        planID: patch.planID,
      });
      return await finalizeExport({
        card,
        cardBundle,
        files: {...cardBundle.files, ...patch.filesPatch},
        planOpenings: {[patch.planID]: patch.planOpening},
        faceOverrides,
        format: config.format ?? 'png',
        summary: patch.summary,
        warnings: patch.warnings ?? [],
        conflicts: patch.conflicts ?? [],
        extra: {
          planID: patch.planID,
          adoptedGroupID: patch.adoptedGroupID,
          promotedEventIDs: patch.promotedEventIDs,
          stateCarryoverEventID: patch.stateCarryoverEventID,
        },
      });
    } catch (error) {
      return {ok: false, code: error?.code ?? '合流.失败', message: sanitizeText(error?.message ?? '合流导出失败')};
    } finally {
      busy = false;
    }
  }

  async function runAiExtract(config = {}, {onProgress} = {}) {
    if (busy) return {ok: false, code: '合流.进行中', message: '已有合流操作正在执行，请稍候。'};
    const avail = checkAvailable({requireModel: true});
    if (!avail.ok) return avail;
    const originChatId = resolveChatId();
    const checkOriginChat = () => {
      if (resolveChatId() !== originChatId)
        throw Object.assign(new Error('聊天已切换，已取消本次 AI 提炼。'), {code: '合流.聊天已切换'});
    };
    busy = true;
    try {
      const normalized = normalizeChatMessages(getRawMessages());
      const fromFloor = Number.isSafeInteger(config.fromFloor) ? config.fromFloor : 0;
      const toFloor = Number.isSafeInteger(config.toFloor) ? config.toFloor : undefined;
      onProgress?.({phase: 'extract-chat', message: '正在抽取对话正文并去噪分段…'});
      let extracted;
      try {
        extracted = extractChatSession(normalized, {fromFloor, ...(toFloor !== undefined ? {toFloor} : {})});
      } catch (error) {
        return {ok: false, code: '合流.楼层范围', message: sanitizeText(error?.message ?? '楼层范围不合法')};
      }
      if (!extracted.turns.length) {
        return {ok: false, code: '合流.无正文', message: '所选楼层范围内没有可供提炼的有效正文内容。'};
      }
      const cardCheck = readCurrentCard();
      const targetBundle = cardCheck.ok ? cardCheck.bundle : bundle;
      const state = extracted.latestRecord?.本局 ?? session?.last?.state ?? null;
      const summary = buildCanonizeContextSummary({catalog, decl, state});
      const focusNotes = typeof config.focusNotes === 'string' ? config.focusNotes.trim() : '';
      const chunks = chunkTurns(extracted.turns, {maxChars: maxChunkChars});
      const modelConfig = typeof keeperSettings === 'function' ? keeperSettings() : (keeperSettings ?? {});
      const proposalSchema = buildCanonizeSchema();
      let callsUsed = 0;

      // 暂存初始配置，防手机切屏中断。
      saveDraft({mode: 'B', config: {...config, fromFloor, toFloor}, stage: 'extracting'}, originChatId);

      let dialogueText = chunks[0];
      if (chunks.length > 1) {
        const digests = [];
        for (let i = 0; i < chunks.length; i++) {
          onProgress?.({
            phase: 'digest',
            current: i + 1,
            total: chunks.length,
            message: `对话较长，正在分段整理（第 ${i + 1}/${chunks.length} 段）…`,
          });
          const digestPrompts = buildDigestPrompts({summary, chunkText: chunks[i], index: i, total: chunks.length, focusNotes});
          const digestSchema = {
            name: '世界树合流分段摘要',
            strict: false,
            value: {type: 'object', properties: {摘要: {type: 'string'}}, required: ['摘要']},
          };
          const digestRaw = await callKeeper({prompts: digestPrompts, schema: digestSchema}, {...modelConfig, 应答格式: '提示词'});
          checkOriginChat();
          callsUsed += 1;
          let digestText = String(digestRaw ?? '').trim();
          try {
            const parsedDigest = parseJson(digestText);
            if (isText(parsedDigest?.摘要)) digestText = parsedDigest.摘要.trim();
          } catch {}
          digests.push(`### 分段 ${i + 1}/${chunks.length}\n${digestText}`);
        }
        dialogueText = digests.join('\n\n');
      }

      onProgress?.({phase: 'model', round: 0, maxRounds: maxRepairRounds, message: '正在调用酒馆模型提炼结构化世界书提案…'});
      let prompts = buildProposalPrompts({summary, dialogueText, focusNotes});
      let lastRawText = '';
      let proposal = null;
      let compiled = null;
      let repairRound = 0;
      const limit = Math.max(0, Math.round(Number(maxRepairRounds) || 0));

      for (let attempt = 0; attempt <= limit; attempt++) {
        if (attempt > 0) {
          repairRound = attempt;
          onProgress?.({
            phase: 'repair',
            round: repairRound,
            maxRounds: limit,
            message: `校验发现问题，正在自动补修（第 ${repairRound}/${limit} 轮）…`,
          });
          prompts = buildRepairPrompts({
            summary,
            previousProposalText: proposal ? JSON.stringify(proposal, null, 2) : (lastRawText || '{}'),
            repairPromptSummary: compiled?.repairPromptSummary || '上次输出未能通过校验',
            focusNotes,
          });
        }
        let rawText;
        try {
          rawText = await callKeeper({prompts, schema: proposalSchema}, modelConfig);
          callsUsed += 1;
          lastRawText = String(rawText ?? '');
        } catch (error) {
          checkOriginChat();
          callsUsed += 1;
          compiled = {
            ok: false,
            errors: [{规则: '合流.调用', 级别: '错误', 文件: '.', 说明: sanitizeText(error?.message ?? '模型调用失败')}],
            dryRunErrors: [],
            conflicts: [],
            repairPromptSummary: `模型调用失败：${sanitizeText(error?.message ?? '未知错误')}`,
          };
          if (attempt >= limit) break;
          continue;
        }
        checkOriginChat();
        try {
          proposal = normalizeProposalObject(parseJson(lastRawText));
        } catch (error) {
          compiled = {
            ok: false,
            errors: [{规则: '合流.JSON', 级别: '错误', 文件: '.', 说明: sanitizeText(error?.message ?? '无法解析 JSON')}],
            dryRunErrors: [],
            conflicts: [],
            repairPromptSummary: `输出不是合法的合流提案 JSON：${sanitizeText(error?.message ?? '解析失败')}`,
          };
          if (attempt >= limit) break;
          continue;
        }
        onProgress?.({phase: 'validate', round: repairRound, message: '正在运行世界书检查器与开局干跑校验…'});
        compiled = await compileCanonizeProposal({
          catalog,
          decl,
          proposal,
          baseFiles: targetBundle.files,
          options: {
            root: targetBundle.root ?? WORLDBOOK_ROOT,
            openingSpec: targetBundle.opening,
            defaults: defaultsFromBundle(targetBundle),
          },
        });
        checkOriginChat();
        if (compiled.ok) break;
      }

      const selection = createDefaultSelection(proposal ?? {}, {includeContinuation: config.includeContinuation !== false});
      const validationSummary = {
        ok: Boolean(compiled?.ok),
        errors: compiled?.errors ?? [],
        dryRunErrors: compiled?.dryRunErrors ?? [],
        conflicts: compiled?.conflicts ?? [],
        repairPromptSummary: compiled?.repairPromptSummary ?? '',
      };
      saveDraft({
        mode: 'B',
        config: {...config, fromFloor, toFloor},
        proposal: proposal ?? {},
        selection,
        validationSummary,
        repairRounds: repairRound,
        stage: compiled?.ok ? 'ready' : 'failed',
      }, originChatId);
      return {
        ok: Boolean(compiled?.ok),
        proposal: proposal ?? {},
        selection,
        compiled,
        errors: validationSummary.errors,
        dryRunErrors: validationSummary.dryRunErrors,
        conflicts: validationSummary.conflicts,
        repairPromptSummary: validationSummary.repairPromptSummary,
        repairRounds: repairRound,
        callsUsed,
        message: compiled?.ok
          ? ''
          : `经 ${repairRound} 轮自动补修后仍存在校验错误，已保留草稿但禁止出卡；可取消勾选出错条目或调整说明后重试。`,
      };
    } catch (error) {
      return {ok: false, code: error?.code ?? '合流.提炼失败', message: sanitizeText(error?.message ?? 'AI 提炼失败')};
    } finally {
      busy = false;
      refresh?.();
    }
  }

  async function compileSelection(proposal, selection, {config = null} = {}) {
    const cardCheck = readCurrentCard();
    const targetBundle = cardCheck.ok ? cardCheck.bundle : bundle;
    const filtered = filterProposal(proposal, selection);
    const compiled = await compileCanonizeProposal({
      catalog,
      decl,
      proposal: filtered,
      baseFiles: targetBundle.files,
      options: {
        root: targetBundle.root ?? WORLDBOOK_ROOT,
        openingSpec: targetBundle.opening,
        defaults: defaultsFromBundle(targetBundle),
      },
    });
    const validationSummary = {
      ok: Boolean(compiled.ok),
      errors: compiled.errors ?? [],
      dryRunErrors: compiled.dryRunErrors ?? [],
      conflicts: compiled.conflicts ?? [],
      repairPromptSummary: compiled.repairPromptSummary ?? '',
    };
    saveDraft({
      mode: 'B',
      ...(config ? {config} : {}),
      proposal: proposal ?? {},
      selection,
      validationSummary,
      stage: compiled.ok ? 'ready' : 'failed',
    });
    return {
      ok: compiled.ok,
      filteredProposal: filtered,
      compiled,
      ...validationSummary,
    };
  }

  async function exportModeB({proposal, selection, config = {}} = {}) {
    if (busy) return {ok: false, code: '合流.进行中', message: '已有合流操作正在执行，请稍候。'};
    const avail = checkAvailable({requireModel: false});
    if (!avail.ok) return avail;
    busy = true;
    try {
      if (config.validationOk === false)
        return {ok: false, code: '合流.校验失败', message: '当前提案尚未通过校验，禁止出卡。'};
      const cardCheck = readCurrentCard();
      if (!cardCheck.ok) return cardCheck;
      const {card, bundle: cardBundle} = cardCheck;
      const filtered = filterProposal(proposal, selection);
      const wantContinuation = config.includeContinuation === true && selection?.附加续章方案 !== false && !isMap(filtered.新增开局方案);
      if (!hasProposalContent(filtered)) {
        return {
          ok: false,
          code: '合流.无选中项',
          message: '模式 B 未选中任何 AI 提炼条目，已拒绝导出；若仅需固化当前进度为续章，请切换至「极速续章（模式 A）」。',
        };
      }
      const root = cardBundle.root ?? WORLDBOOK_ROOT;
      const compiled = await compileCanonizeProposal({
        catalog,
        decl,
        proposal: filtered,
        baseFiles: cardBundle.files,
        options: {
          root,
          openingSpec: cardBundle.opening,
          defaults: defaultsFromBundle(cardBundle),
        },
      });
      if (!compiled.ok) {
        return {
          ok: false,
          code: '合流.校验失败',
          message: '所选提炼提案未通过世界书校验，已拒绝导出。',
          errors: compiled.errors ?? [],
          dryRunErrors: compiled.dryRunErrors ?? [],
          repairPromptSummary: compiled.repairPromptSummary ?? '',
        };
      }
      let nextFiles = {...cardBundle.files, ...compiled.filesPatch};
      const nextPlanOpenings = {...compiled.planOpenings};
      const warnings = [];
      const conflicts = [...(compiled.conflicts ?? [])];
      let targetPlanID = compiled.planID ?? null;
      let continuationSummary = null;

      if (wantContinuation) {
        const normalized = normalizeChatMessages(getRawMessages());
        const toFloor = Number.isSafeInteger(config.toFloor) ? config.toFloor : undefined;
        const extracted = extractChatSession(normalized, toFloor !== undefined ? {toFloor} : {});
        if (extracted.isYggdrasillChat && extracted.latestRecord?.本局) {
          const mergedCompiled = await compileWorldbook(root, {fs: createMemFs(nextFiles), path: memPath});
          const contPatch = await buildContinuationPatch({
            catalog: mergedCompiled.catalog,
            decl: mergedCompiled.decl,
            bundle: {...cardBundle, files: nextFiles},
            state: extracted.latestRecord.本局,
            messages: normalized,
            options: {
              baseCatalog: catalog,
              baseDecl: decl,
              ...(toFloor !== undefined ? {toFloor} : {}),
              ...(isText(config.planID) ? {planID: config.planID.trim()} : {}),
              ...(isText(config.planSummary) ? {planSummary: config.planSummary.trim()} : {}),
              adoptCustomPlayer: config.adoptCustomPlayer ?? true,
              playAdoptedPlayer: config.playAdoptedPlayer ?? true,
              promoteDynamicEvents: config.promoteDynamicEvents === true,
            },
          });
          if (contPatch.ok) {
            nextFiles = {...nextFiles, ...contPatch.filesPatch};
            nextPlanOpenings[contPatch.planID] = contPatch.planOpening;
            targetPlanID = contPatch.planID;
            continuationSummary = contPatch.summary;
            warnings.push(...(contPatch.warnings ?? []));
            conflicts.push(...(contPatch.conflicts ?? []));
          } else {
            warnings.push(...(contPatch.warnings ?? ['附加续章方案未生成']));
          }
        }
      }

      const faceOverrides = buildFaceOverrides({
        cardName: config.cardName,
        cardVersion: config.cardVersion,
        setAsDefaultPlan: config.setAsDefaultPlan === true,
        planID: targetPlanID,
      });
      return await finalizeExport({
        card,
        cardBundle,
        files: nextFiles,
        planOpenings: nextPlanOpenings,
        faceOverrides,
        format: config.format ?? 'png',
        summary: {
          提案文件: Object.keys(compiled.filesPatch ?? {}).length,
          新增角色组: list(filtered.新增角色组).length,
          角色档案更新: list(filtered.角色档案更新).length,
          新增事件: list(filtered.新增事件).length,
          事件新增分支: list(filtered.事件新增分支).length,
          ...(continuationSummary ? {续章: continuationSummary} : {}),
        },
        warnings,
        conflicts,
        extra: {
          planID: targetPlanID,
          filteredProposal: filtered,
        },
      });
    } catch (error) {
      return {ok: false, code: error?.code ?? '合流.失败', message: sanitizeText(error?.message ?? '合流导出失败')};
    } finally {
      busy = false;
    }
  }

  const controller = {
    draftKey,
    loadDraft,
    saveDraft,
    clearDraft,
    inspectFloors,
    checkAvailable,
    previewModeA,
    exportModeA,
    runAiExtract,
    compileSelection,
    exportModeB,
    isBusy: () => busy,
    notify: (level, message, title = '世界树：合流导出') => {
      try { toastr?.[level]?.(escapeHtml(message), escapeHtml(title)); } catch {}
    },
  };

  async function open() {
    const avail = checkAvailable({requireModel: false});
    if (!avail.ok) {
      controller.notify('warning', avail.message);
      return avail;
    }
    if (typeof dialogNode !== 'function' || typeof popup !== 'function') {
      return {ok: false, code: '合流.无界面', message: '当前环境未挂载合流导出弹窗界面'};
    }
    const dialog = dialogNode(controller);
    const trackPopup = (popupInstance, old) => {
      if (!session) return;
      if (popupInstance) session.canonizePopup = popupInstance;
      else if (!old || session.canonizePopup === old) session.canonizePopup = null;
    };
    await popup(dialog.node, {wide: true, large: true, okButton: '关闭', cancelButton: false}, trackPopup);
    return {ok: true, dialog};
  }

  return {...controller, open};
}
