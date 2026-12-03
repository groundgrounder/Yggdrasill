#!/usr/bin/env node
// 世界树·合流 零依赖聊天记录去噪抽取与世界书冲突扫描脚本。
// 仅依赖 Node.js 内置模块（node:*），脱离仓库独立复制到任意目录仍可运行。
import * as fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const DEBUT_PREFIX = '初次登场·';
const CLEAN_TAGS_RE = /<(\/?)(think|thinking|thought|reasoning|comment|命令|style|script)(?=[\s>])[^>]*>/giu;
const HEX64_RE = /^[0-9a-f]{64}$/u;

const USAGE = `用法：node extract-chat.mjs <chat.jsonl> [选项]

选项：
  --worldbook <世界书目录>    扫描已有世界书索引，检查撞 ID / 别名冲突并输出旧存档兼容预告
  --from <N>                 起始楼层号（含，默认 0）
  --to <N>                   结束楼层号（含，默认至末楼）
  --allow-plain              经作者明确确认后，允许将非世界树普通聊天记录降级为纯文本抽取
  --json                     以结构化脱敏 JSON 输出结果（不含宿主机绝对路径）
  --out <文件路径>            将输出结果写入指定文件（缺省输出到标准输出）
  -h, --help                 显示本帮助信息

示例：
  node extract-chat.mjs ./chat.jsonl --worldbook ./世界书 --json
  node extract-chat.mjs ./chat.jsonl --from 1 --to 20 --json
  node extract-chat.mjs ./plain-chat.jsonl --allow-plain --json --out ./extracted.json
`;

const isMap = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = value => typeof value === 'string' && value.trim().length > 0;
const list = value => (Array.isArray(value) ? value : []);
const compareCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function swipeOf(message) {
  return Number.isSafeInteger(message?.swipe_id) && message.swipe_id >= 0 ? message.swipe_id : 0;
}

function isRecordManifest(value) {
  return isMap(value)
    && ['卡ID', '卡版本', '程序版本'].every(key => isText(value[key]))
    && typeof value.程序指纹 === 'string'
    && HEX64_RE.test(value.程序指纹)
    && Array.isArray(value.兼容程序);
}

function isYggRecord(value) {
  return isMap(value)
    && isRecordManifest(value.运行清单)
    && isMap(value.本局?.世界)
    && isMap(value.本局.开局)
    && isMap(value.本局.角色)
    && isMap(value.本局.事件)
    && (value.本局.待定项 === undefined || Array.isArray(value.本局.待定项));
}

export function cleanText(text) {
  if (typeof text !== 'string') return '';
  const hidden = [];
  const visible = [];
  let cursor = 0;
  for (const match of text.matchAll(CLEAN_TAGS_RE)) {
    const [, closing, name] = match;
    const tag = name.toLowerCase();
    if (!hidden.length) visible.push(text.slice(cursor, match.index));
    if (!closing) hidden.push(tag);
    else if (hidden.at(-1) === tag) hidden.pop();
    cursor = match.index + match[0].length;
  }
  if (!hidden.length) visible.push(text.slice(cursor));
  return visible.join('').replace(/\s+/gu, ' ').trim();
}

function stripYamlScalar(raw) {
  const trimmed = raw.trim().replace(/\s+#.*$/u, '').trim();
  if (!trimmed) return '';
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith('\'') && trimmed.endsWith('\''))) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function parseGroupYamlMeta(yamlText) {
  const lines = yamlText.split(/\r?\n/u);
  let displayName = '';
  const aliases = [];
  let inAliasBlock = false;
  let aliasIndent = 0;

  for (const line of lines) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const indent = line.match(/^\s*/u)[0].length;
    if (inAliasBlock) {
      const itemMatch = line.match(/^\s*-\s*(.+)$/u);
      if (indent > aliasIndent && itemMatch) {
        const val = stripYamlScalar(itemMatch[1]);
        if (val) aliases.push(val);
        continue;
      }
      if (indent <= aliasIndent) inAliasBlock = false;
    }

    const displayMatch = line.match(/^\s*显示名\s*:\s*(.*)$/u);
    if (displayMatch && indent === 0) {
      const val = stripYamlScalar(displayMatch[1]);
      if (val) displayName = val;
      continue;
    }

    const aliasMatch = line.match(/^(\s*)别名\s*:\s*(.*)$/u);
    if (aliasMatch) {
      const rest = aliasMatch[2].trim();
      if (rest.startsWith('[') && rest.endsWith(']')) {
        const inner = rest.slice(1, -1);
        for (const part of inner.split(/[,，]/u)) {
          const val = stripYamlScalar(part);
          if (val) aliases.push(val);
        }
      } else if (!rest) {
        inAliasBlock = true;
        aliasIndent = aliasMatch[1].length;
      }
    }
  }
  return {
    显示名: displayName,
    别名: [...new Set(aliases)].sort(compareCodePoint),
  };
}

async function safeReaddir(dirPath) {
  try {
    const entries = await fs.readdir(dirPath, {withFileTypes: true});
    return entries.filter(entry => !entry.name.startsWith('.'));
  } catch {
    return [];
  }
}

async function resolveWorldbookRoot(dirPath) {
  const abs = path.resolve(dirPath);
  const stat = await fs.stat(abs);
  if (!stat.isDirectory()) throw new Error('世界书路径不是有效目录');
  const direct = await safeReaddir(abs);
  const names = new Set(direct.map(entry => entry.name));
  if (names.has('角色') || names.has('历史') || names.has('设定')) return abs;
  const nested = path.join(abs, '世界书');
  try {
    if ((await fs.stat(nested)).isDirectory()) return nested;
  } catch {}
  return abs;
}

export async function scanWorldbookIndex(worldbookDir) {
  const root = await resolveWorldbookRoot(worldbookDir);
  const groupEntries = (await safeReaddir(path.join(root, '角色')))
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort(compareCodePoint);

  const groupDetails = [];
  const nameOwners = new Map();
  const addOwner = (name, owner) => {
    if (!isText(name)) return;
    if (!nameOwners.has(name)) nameOwners.set(name, []);
    const owners = nameOwners.get(name);
    if (!owners.includes(owner)) owners.push(owner);
  };

  for (const id of groupEntries) {
    addOwner(id, id);
    let meta = {显示名: id, 别名: []};
    try {
      const raw = await fs.readFile(path.join(root, '角色', id, '角色组.yaml'), 'utf8');
      const parsed = parseGroupYamlMeta(raw);
      meta = {
        显示名: parsed.显示名 || id,
        别名: parsed.别名,
      };
    } catch {}
    addOwner(meta.显示名, id);
    for (const alias of meta.别名) addOwner(alias, id);
    const profiles = (await safeReaddir(path.join(root, '角色', id, '档案')))
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name)
      .sort(compareCodePoint);
    groupDetails.push({
      角色组ID: id,
      显示名: meta.显示名,
      别名: meta.别名,
      已有档案: profiles,
    });
  }

  const events = (await safeReaddir(path.join(root, '历史', '事件')))
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort(compareCodePoint);

  const openingPlans = (await safeReaddir(path.join(root, '历史', '开局方案')))
    .filter(entry => entry.isFile() && entry.name.endsWith('.yaml'))
    .map(entry => entry.name.slice(0, -'.yaml'.length))
    .sort(compareCodePoint);

  const worldlines = (await safeReaddir(path.join(root, '历史', '世界线')))
    .filter(entry => entry.isFile() && entry.name.endsWith('.yaml'))
    .map(entry => entry.name.slice(0, -'.yaml'.length))
    .sort(compareCodePoint);

  return {
    groups: groupEntries,
    groupDetails,
    events,
    openingPlans,
    worldlines,
    nameOwners: Object.fromEntries([...nameOwners.entries()].sort(([a], [b]) => compareCodePoint(a, b))),
  };
}

function summarizeRecord(record, worldbookIndex) {
  const state = record.本局;
  const manifest = record.运行清单;
  const eventSet = worldbookIndex ? new Set(worldbookIndex.events) : null;
  let presetConfirmedCount = 0;
  const dynamicEvents = [];

  for (const [id, item] of Object.entries(state.事件 ?? {})) {
    if (!isMap(item) || item.状态 !== 1 || id.startsWith(DEBUT_PREFIX)) continue;
    const isDynamic = isText(item.摘要) || (eventSet !== null && !eventSet.has(id));
    if (isDynamic) {
      dynamicEvents.push({
        事件ID: id,
        实际时间: item.实际时间 ?? '',
        摘要: isText(item.摘要) ? cleanText(item.摘要) : '',
        地点: isText(item.地点) ? item.地点 : '',
        实际参与者: list(item.实际参与者).filter(isText),
        关键词: list(item.关键词).filter(isText),
      });
    } else {
      presetConfirmedCount += 1;
    }
  }

  const unresolvedForeshadows = list(state.动态伏笔)
    .filter(isMap)
    .map(item => ({
      伏笔ID: item.伏笔ID ?? '',
      内容: isText(item.内容) ? cleanText(item.内容) : '',
      ...(Array.isArray(item.相关角色) ? {相关角色: item.相关角色.filter(isText)} : {}),
      ...(isText(item.相关地点) ? {相关地点: item.相关地点} : {}),
      ...(isText(item.预计时间) ? {预计时间: item.预计时间} : {}),
    }));

  const rawPlayer = isMap(state.开局?.玩家) ? state.开局.玩家 : {};
  const playerMode = isText(rawPlayer.模式) ? rawPlayer.模式 : '自建';
  const playerProfile = isMap(rawPlayer.档案) ? rawPlayer.档案 : null;
  const playerSummary = {
    模式: playerMode,
    ...(isText(rawPlayer.扮演角色组) ? {扮演角色组: rawPlayer.扮演角色组} : {}),
    ...(playerProfile && isText(playerProfile.姓名) ? {姓名: playerProfile.姓名.trim()} : {}),
    ...(playerProfile ? {档案: playerProfile} : {}),
    ...(isMap(rawPlayer.初始能力) ? {初始能力: rawPlayer.初始能力} : {}),
    ...(Array.isArray(rawPlayer.初始装备) ? {初始装备: rawPlayer.初始装备} : {}),
  };

  return {
    运行清单: {
      卡ID: manifest.卡ID,
      卡版本: manifest.卡版本,
      程序版本: manifest.程序版本,
      程序指纹: manifest.程序指纹,
      ...(isText(manifest.世界书哈希) ? {世界书哈希: manifest.世界书哈希} : {}),
    },
    世界线: isText(state.开局?.世界线) ? state.开局.世界线 : null,
    当前时间: isText(state.世界?.当前时间) ? state.世界.当前时间 : '',
    当前地点: isMap(state.世界?.当前地点) ? state.世界.当前地点 : null,
    已确认预设事件数: presetConfirmedCount,
    动态事件列表: dynamicEvents,
    未完结动态伏笔列表: unresolvedForeshadows,
    玩家: playerSummary,
  };
}

function analyzeWorldbookCompat(stateSummary, worldbookIndex) {
  if (!worldbookIndex) return {conflicts: [], compatHint: null};
  const conflicts = [];
  const eventSet = new Set(worldbookIndex.events);
  const worldlineSet = new Set(worldbookIndex.worldlines);
  const nameOwners = worldbookIndex.nameOwners ?? {};

  if (stateSummary?.玩家?.模式 === '自建' && isText(stateSummary.玩家.姓名)) {
    const name = stateSummary.玩家.姓名;
    if (Object.hasOwn(nameOwners, name)) {
      conflicts.push({
        类型: 'custom_player_conflict',
        名称: name,
        冲突角色组: nameOwners[name],
        说明: `自建玩家姓名「${name}」与既有角色组 ID、显示名或别名冲突（归属：${nameOwners[name].join('、')}），收编前须改名或改 ID 消歧`,
      });
    }
  }

  for (const dyn of list(stateSummary?.动态事件列表)) {
    if (eventSet.has(dyn.事件ID)) {
      conflicts.push({
        类型: 'dynamic_event_id_conflict',
        事件ID: dyn.事件ID,
        说明: `动态事件 ID「${dyn.事件ID}」与已有预设事件重名，合流前须重命名或合并为该事件的新分支`,
      });
    }
  }

  if (isText(stateSummary?.世界线) && worldlineSet.size > 0 && !worldlineSet.has(stateSummary.世界线)) {
    conflicts.push({
      类型: 'missing_worldline',
      世界线: stateSummary.世界线,
      说明: `聊天记录的世界线「${stateSummary.世界线}」未在当前世界书 历史/世界线/ 中找到`,
    });
  }

  const hasCustomPlayer = stateSummary?.玩家?.模式 === '自建';
  const compatHint = hasCustomPlayer
    ? {
        初步级别: 'B',
        摘要: '若将自建玩家收编为新角色组（新增 开局.角色组 键），面向已发布卡的旧存档预计触发 B 级（纯增补待升级，一键无损升级）；若仅新增开局方案与未来事件则为 A 级自动兼容；修改既有事件结果、改 ID 或删角色组则触发 C 级只读保护。',
        分级参考: {
          A: '仅新增开局方案、未到期未来事件、既有角色纯文本或条目补充（旧存档零差异自动兼容）',
          B: '新增角色组或剧情标记默认键（旧存档一键无损升级）',
          C: '修改既有过去事件结果、改写已有 ID 或删除角色组/剧情标记（旧存档锁定只读）',
        },
      }
    : {
        初步级别: 'A',
        摘要: '若仅新增开局方案、未到期未来事件或纯文本/条目增补，面向已发布卡的旧存档通常为 A 级自动兼容；若新增角色组或剧情标记则为 B 级待升级；若修改既有事件结果、改 ID 或删角色组则为 C 级只读破坏。',
        分级参考: {
          A: '仅新增开局方案、未到期未来事件、既有角色纯文本或条目补充（旧存档零差异自动兼容）',
          B: '新增角色组或剧情标记默认键（旧存档一键无损升级）',
          C: '修改既有过去事件结果、改写已有 ID 或删除角色组/剧情标记（旧存档锁定只读）',
        },
      };

  return {conflicts, compatHint};
}

export function extractChatJsonl(jsonlText, options = {}) {
  if (typeof jsonlText !== 'string') throw new TypeError('聊天输入须为 JSONL 字符串');
  const fromFloor = options.fromFloor ?? 0;
  const toFloor = options.toFloor;
  const allowPlain = options.allowPlain === true;
  const worldbookIndex = options.worldbookIndex ?? null;

  if (!Number.isSafeInteger(fromFloor) || fromFloor < 0
    || (toFloor !== undefined && (!Number.isSafeInteger(toFloor) || toFloor < fromFloor))) {
    throw new RangeError('聊天楼层范围不合法：--from 与 --to 须为非负整数且 --to >= --from');
  }

  const lines = jsonlText.split(/\r?\n/u);
  const headerIdx = lines.findIndex(isText);
  let messages = [];
  if (headerIdx !== -1) {
    try {
      JSON.parse(lines[headerIdx]);
    } catch {
      throw new Error(`聊天 JSONL 第 ${headerIdx + 1} 行（聊天头）格式不合法`);
    }
    messages = lines.slice(headerIdx + 1).flatMap((line, idx) => {
      if (!isText(line)) return [];
      const lineNo = headerIdx + idx + 2;
      try {
        return [JSON.parse(line)];
      } catch {
        throw new Error(`聊天 JSONL 第 ${lineNo} 行格式不合法`);
      }
    });
  }

  const floors = messages.map((message, index) => ({
    message,
    floor: Number.isSafeInteger(message?.message_id) && message.message_id >= 0 ? message.message_id : index,
  })).sort((left, right) => left.floor - right.floor);

  let latestRecord = null;
  let floorCount = 0;
  let yggFloorCount = 0;
  const turns = [];

  for (const {message, floor} of floors) {
    if (toFloor !== undefined && floor > toFloor) break;
    const swipe = swipeOf(message);
    const role = message?.role ?? (message?.is_system === true ? 'system' : message?.is_user === true ? 'user' : 'assistant');
    const raw = [message?.swipes?.[swipe], message?.message, message?.mes].find(value => typeof value === 'string') ?? '';
    const record = [
      message?.variables?.[swipe]?.世界树,
      message?.variables?.世界树,
      message?.extra?.世界树,
      message?.data?.世界树,
    ].find(isYggRecord) ?? null;

    if (record) latestRecord = record;
    if (floor < fromFloor) continue;
    floorCount += 1;
    if (record) yggFloorCount += 1;

    const text = cleanText(raw);
    const summary = Object.entries(record?.本局.事件 ?? {}).reverse()
      .find(([id, event]) => !id.startsWith(DEBUT_PREFIX) && isText(event?.摘要))?.[1].摘要 ?? '';
    if (text) {
      turns.push({
        floor,
        role,
        text,
        hasRecord: Boolean(record),
        summary: summary ? cleanText(summary) : '',
      });
    }
  }

  const isYggdrasillChat = latestRecord !== null;
  if (!isYggdrasillChat && !allowPlain) {
    return {
      ok: false,
      code: 'canonize.plain_blocked',
      mode: 'blocked',
      message: '未检测到世界树楼层记录（普通聊天记录默认拦截）。请先征得作者明确同意按纯文本降级，再传入 --allow-plain 重试。',
      isYggdrasillChat: false,
      floorCount,
      yggFloorCount: 0,
      stateSummary: null,
      turns: [],
      worldbook: worldbookIndex
        ? {
            groupCount: worldbookIndex.groups.length,
            eventCount: worldbookIndex.events.length,
            openingPlanCount: worldbookIndex.openingPlans.length,
            worldlineCount: worldbookIndex.worldlines.length,
          }
        : null,
      conflicts: [],
      compatHint: null,
    };
  }

  const stateSummary = isYggdrasillChat ? summarizeRecord(latestRecord, worldbookIndex) : null;
  const {conflicts, compatHint} = analyzeWorldbookCompat(stateSummary, worldbookIndex);

  return {
    ok: true,
    mode: isYggdrasillChat ? 'yggdrasill' : 'plain',
    isYggdrasillChat,
    floorCount,
    yggFloorCount,
    stateSummary,
    turns,
    worldbook: worldbookIndex
      ? {
          groups: worldbookIndex.groups,
          events: worldbookIndex.events,
          openingPlans: worldbookIndex.openingPlans,
          worldlines: worldbookIndex.worldlines,
        }
      : null,
    conflicts,
    compatHint,
  };
}

function parseIntArg(flag, raw) {
  if (raw === undefined || !/^\d+$/u.test(raw)) {
    throw new Error(`参数 ${flag} 须为非负整数`);
  }
  const value = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`参数 ${flag} 超出安全整数范围`);
  }
  return value;
}

function parseArgs(argv) {
  const parsed = {
    help: false,
    json: false,
    allowPlain: false,
    chatFile: null,
    worldbookDir: null,
    fromFloor: 0,
    toFloor: undefined,
    outFile: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      parsed.help = true;
    } else if (arg === '--json') {
      parsed.json = true;
    } else if (arg === '--allow-plain') {
      parsed.allowPlain = true;
    } else if (arg === '--worldbook') {
      if (i + 1 >= argv.length) throw new Error('参数 --worldbook 缺少目录值');
      parsed.worldbookDir = argv[++i];
    } else if (arg === '--from') {
      parsed.fromFloor = parseIntArg('--from', argv[++i]);
    } else if (arg === '--to') {
      parsed.toFloor = parseIntArg('--to', argv[++i]);
    } else if (arg === '--out') {
      if (i + 1 >= argv.length) throw new Error('参数 --out 缺少输出路径');
      parsed.outFile = argv[++i];
    } else if (arg.startsWith('-')) {
      throw new Error(`未知参数：${arg}`);
    } else if (!parsed.chatFile) {
      parsed.chatFile = arg;
    } else {
      throw new Error(`多余的位置参数：${arg}`);
    }
  }
  return parsed;
}

function formatHumanReport(result) {
  const lines = [
    `模式：${result.mode === 'yggdrasill' ? '世界树聊天记录' : '纯文本降级（--allow-plain）'}`,
    `楼层统计：总计 ${result.floorCount} 楼，世界树记录 ${result.yggFloorCount} 楼，清洗后有效对话 ${result.turns.length} 条`,
  ];
  if (result.stateSummary) {
    const s = result.stateSummary;
    lines.push(
      `最新状态：时间 ${s.当前时间 || '未知'}；地点 ${s.当前地点?.地标 ?? '未知'}${s.当前地点?.场景 ? `（${s.当前地点.场景}）` : ''}`,
      `事件与伏笔：已确认预设事件 ${s.已确认预设事件数} 件，动态事件 ${s.动态事件列表.length} 件，未完结动态伏笔 ${s.未完结动态伏笔列表.length} 条`,
      `玩家摘要：模式=${s.玩家.模式}${s.玩家.扮演角色组 ? `，扮演=${s.玩家.扮演角色组}` : ''}${s.玩家.姓名 ? `，姓名=${s.玩家.姓名}` : ''}`,
    );
  }
  if (result.worldbook) {
    lines.push(
      `世界书索引：角色组 ${result.worldbook.groups.length}、事件 ${result.worldbook.events.length}、开局方案 ${result.worldbook.openingPlans.length}、世界线 ${result.worldbook.worldlines.length}`,
    );
  }
  if (result.conflicts.length) {
    lines.push(`发现冲突（${result.conflicts.length} 项）：`);
    for (const conflict of result.conflicts) lines.push(`  - [${conflict.类型}] ${conflict.说明}`);
  } else if (result.worldbook) {
    lines.push('冲突检测：0 项直接 ID/别名冲突');
  }
  if (result.compatHint) {
    lines.push(`旧存档兼容预告：${result.compatHint.初步级别} 级 — ${result.compatHint.摘要}`);
  }
  return `${lines.join('\n')}\n`;
}

export async function runCli(argv, io = process) {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    stderr.write(`错误：${error.message}\n`);
    return 1;
  }

  if (args.help) {
    stdout.write(USAGE);
    return 0;
  }
  if (!args.chatFile) {
    stderr.write(`错误：缺少输入 <chat.jsonl> 文件路径\n\n${USAGE}`);
    return 1;
  }

  try {
    const rawJsonl = await fs.readFile(path.resolve(args.chatFile), 'utf8');
    const worldbookIndex = args.worldbookDir ? await scanWorldbookIndex(args.worldbookDir) : null;
    const result = extractChatJsonl(rawJsonl, {
      fromFloor: args.fromFloor,
      toFloor: args.toFloor,
      allowPlain: args.allowPlain,
      worldbookIndex,
    });

    if (!result.ok) {
      if (args.json) {
        const text = `${JSON.stringify(result, null, 2)}\n`;
        if (args.outFile) await fs.writeFile(path.resolve(args.outFile), text, 'utf8');
        else stdout.write(text);
      } else {
        stderr.write(`[${result.code}] ${result.message}\n`);
      }
      return 2;
    }

    const output = args.json ? `${JSON.stringify(result, null, 2)}\n` : formatHumanReport(result);
    if (args.outFile) {
      await fs.mkdir(path.dirname(path.resolve(args.outFile)), {recursive: true});
      await fs.writeFile(path.resolve(args.outFile), output, 'utf8');
    } else {
      stdout.write(output);
    }
    return 0;
  } catch (error) {
    stderr.write(`错误：${error.message}\n`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await runCli(process.argv.slice(2));
}
