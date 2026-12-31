import {validateCanonizedWorldbook} from '../core/canonize.mjs';
import {digestWorldbookEntries, embedCardInPng, sha256Hex} from '../core/sha256.mjs';
import {codepointCompare, has, isMap, isText, issue, pairs} from '../core/utils.mjs';
import {locateBundleLiteralSpan, locateYggScript} from './bundle-locator.mjs';
import {parseYaml} from '../core/yaml.mjs';
import {validateManifest} from './records.mjs';
import {validateThemeEntry} from './themes.mjs';

const root = '/项目/世界书';
const enRoot = '/项目/worldbook';
const isWorldbookRoot = value => value === root || value === enRoot;
const settingsPath = '/项目/yggdrasill.yaml';
const authorDirectory = ['/', '作者', '资料', '/'].join('');
const enAuthorDirectory = ['/', 'author', '/'].join('');
const encoder = new TextEncoder();
const cardV2TopFields = ['spec', 'spec_version', 'name', 'description', 'personality', 'scenario', 'first_mes', 'mes_example', 'data'];
const textFields = new Map([
  ['名称', 'name'], ['卡版本', 'character_version'], ['描述', 'description'], ['开场白', 'first_mes'],
]);
const overrideFields = [...textFields.keys(), '默认方案', '玩家'];

const failure = (code, message, errors = [], dryRunErrors = []) => ({ok: false, code, message, errors, dryRunErrors});
const reject = (code, message) => { throw Object.assign(new Error(message), {code}); };

function fileEntries(files, wbRoot = root) {
  if (!isMap(files)) reject('repack.文件', '世界书文件须为路径到文本的映射');
  const entries = pairs(files).sort(([left], [right]) => codepointCompare(left, right)).map(([path, text]) => {
    const allowed = path === settingsPath || path.startsWith(`${wbRoot}/`);
    if (!allowed || path.includes(authorDirectory) || path.includes(enAuthorDirectory) || /[\\\0]/u.test(path)
      || path.slice(1).split('/').some(part => ['', '.', '..'].includes(part)))
      reject('repack.路径', '世界书文件表含越界路径、作者资料或非规范路径');
    if (typeof text !== 'string') reject('repack.文件', `文件须为 UTF-8 文本：${path}`);
    const bytes = encoder.encode(text);
    return {路径: path, 长度: bytes.byteLength, SHA256: sha256Hex(bytes)};
  });
  if (!entries.some(entry => entry.路径.startsWith(`${wbRoot}/`)))
    reject('repack.文件', '文件表须包含世界书文件');
  return entries;
}

export function assertBundleWorldbookHash(bundle) {
  validateManifest(bundle.manifest, bundle.files);
  const wbRoot = isWorldbookRoot(bundle.root) ? bundle.root : root;
  if (digestWorldbookEntries(fileEntries(bundle.files, wbRoot)) !== bundle.manifest.世界书哈希)
    reject('repack.卡', '原卡的世界书哈希校验失败');
}

function staticJSON(value) {
  return JSON.stringify(value)
    .replace(/<\/script/giu, text => `<\\${text.slice(1)}`)
    .replace(/\u2028/gu, '\\u2028').replace(/\u2029/gu, '\\u2029');
}

// 酒馆内存角色对象会挂载 json_data、avatar、chat 等宿主运行时字段；只导出标准 chara_card_v2 顶层。
export function sanitizeCardV2(card) {
  const next = {};
  for (const field of cardV2TopFields) if (has(card, field)) next[field] = field === 'data' ? structuredClone(card[field]) : card[field];
  if (isMap(next.data)) delete next.data.json_data;
  return next;
}

function updateOverrides(card, bundle, overrides) {
  if (!isMap(overrides)) reject('repack.卡面', '卡面覆写须为映射');
  const data = isMap(card.data) ? card.data : card;
  for (const [field, value] of pairs(overrides)) {
    if (!overrideFields.includes(field)) reject('repack.卡面', `未知卡面覆写字段：${field}`);
    if (field !== '玩家' && !isText(value)) reject('repack.卡面', `${field}须为非空文本`);
    if (textFields.has(field)) {
      const key = textFields.get(field);
      data[key] = value;
      if (has(card, key)) card[key] = value;
    }
  }
  if (has(overrides, '卡版本')) bundle.manifest.卡版本 = overrides.卡版本;
  if (has(overrides, '默认方案')) {
    bundle.opening.方案 = overrides.默认方案;
    const wbRoot = isWorldbookRoot(bundle.root) ? bundle.root : root;
    const planFile = wbRoot === enRoot
      ? `${wbRoot}/history/opening-plans/${overrides.默认方案}.yaml`
      : `${wbRoot}/历史/开局方案/${overrides.默认方案}.yaml`;
    if (!has(bundle.files, planFile)) reject('repack.卡面', '默认方案不存在');
    const plan = parseYaml(bundle.files[planFile]);
    for (const key of ['世界线', '开局时间', '角色组', '历史选择']) {
      if (has(plan, key)) bundle.opening[key] = plan[key];
      else delete bundle.opening[key];
    }
    const spec = bundle.planOpenings[overrides.默认方案];
    if (has(spec, '玩家')) bundle.opening.玩家 = structuredClone(spec.玩家);
    else delete bundle.opening.玩家;
    bundle.openingCommands = structuredClone(spec?.开场命令 ?? []);
    bundle.openingOptionalPresent = [...(spec?.可选在场 ?? [])];
    bundle.openingRequiredGroups = [...(spec?.必需角色组 ?? [])];
    const greeting = spec?.开场白;
    if (isText(greeting)) bundle.openingGreeting = greeting;
  }
  if (has(overrides, '玩家')) bundle.opening.玩家 = overrides.玩家;
  if (has(overrides, '开场白')) {
    bundle.openingGreeting = overrides.开场白;
    const id = bundle.opening.方案;
    if (has(bundle.planOpenings, id)) bundle.planOpenings[id] = {...bundle.planOpenings[id], 开场白: overrides.开场白};
  }
  if (isText(bundle.openingGreeting)) {
    data.first_mes = bundle.openingGreeting;
    if (has(card, 'first_mes')) card.first_mes = bundle.openingGreeting;
  }
  data.alternate_greetings = [...new Set(pairs(bundle.planOpenings)
    .sort(([left], [right]) => codepointCompare(left, right)).map(([, entry]) => entry?.开场白)
    .filter(value => isText(value) && value !== bundle.openingGreeting))];
  if (has(card, 'alternate_greetings')) card.alternate_greetings = data.alternate_greetings;
}

export async function repackCardInMemory({
  card, files, planOpenings = {}, opening, faceOverrides = {}, avatarPngBytes, skipSampling = false,
}) {
  try {
    const nextCard = sanitizeCardV2(card);
    const script = locateYggScript(nextCard);
    const {start, end, value: prevBundle} = locateBundleLiteralSpan(script.content);
    if (!isWorldbookRoot(prevBundle.root) || !isMap(prevBundle.files) || !isMap(prevBundle.opening))
      reject('repack.卡', '角色卡缺少有效的世界书或默认开局');
    const wbRoot = prevBundle.root;
    assertBundleWorldbookHash(prevBundle);
    if (has(prevBundle, 'themes')) {
      if (!Array.isArray(prevBundle.themes)) reject('repack.卡', '外观主题须为列表');
      const existingIds = new Set();
      for (const theme of prevBundle.themes) existingIds.add(validateThemeEntry(theme, {existingIds}).id);
    }
    if (!isMap(planOpenings) || (opening !== undefined && !isMap(opening)))
      reject('repack.卡面', '方案开场和默认开局须为映射');
    const overrides = structuredClone(faceOverrides), entries = fileEntries(files, wbRoot);
    const nextBundle = {
      ...prevBundle,
      files: {...files},
      planOpenings: {...prevBundle.planOpenings},
      opening: {...prevBundle.opening, ...opening},
      manifest: {...prevBundle.manifest, 世界书文件: entries, 世界书哈希: digestWorldbookEntries(entries)},
    };
    for (const [id, entry] of pairs(planOpenings)) {
      if (['__proto__', 'constructor', 'prototype'].includes(id) || !isMap(entry)) reject('repack.卡面', '方案开场映射含非法项');
      nextBundle.planOpenings[id] = {...prevBundle.planOpenings?.[id], ...entry};
    }
    if (has(prevBundle.opening, '玩家')) nextBundle.opening.玩家 = prevBundle.opening.玩家;
    else delete nextBundle.opening.玩家;
    updateOverrides(nextCard, nextBundle, overrides);

    const {ok, errors, dryRunErrors, summary} = await validateCanonizedWorldbook({
      files: nextBundle.files, root: wbRoot, planOpenings: nextBundle.planOpenings, openingSpec: nextBundle.opening,
      defaults: {
        开场命令: nextBundle.openingCommands ?? [],
        开场白: nextBundle.openingGreeting,
        可选在场: nextBundle.openingOptionalPresent ?? [],
        必需角色组: nextBundle.openingRequiredGroups ?? [],
      },
      skipSampling,
    });
    if (!ok) return failure('repack.校验', '世界书或开场校验失败', errors, dryRunErrors);

    const serialized = staticJSON(nextBundle);
    script.content = script.content.slice(0, start) + serialized + script.content.slice(end);
    const cardJsonText = JSON.stringify(nextCard, null, 2) + '\n';
    if (cardJsonText.includes(authorDirectory) || cardJsonText.includes(enAuthorDirectory)) reject('repack.路径', '角色卡含作者资料路径');
    const {value: readback} = locateBundleLiteralSpan(script.content);
    if (readback.manifest.世界书哈希 !== nextBundle.manifest.世界书哈希
      || readback.manifest.程序指纹 !== prevBundle.manifest.程序指纹)
      reject('repack.回读', '输出卡的清单回读失败');
    const pngBytes = avatarPngBytes === undefined || avatarPngBytes === null
      ? null : embedCardInPng(avatarPngBytes, nextCard);
    return {ok: true, card: nextCard, cardJsonText, pngBytes, manifest: readback.manifest, summary};
  } catch (error) {
    const code = error.code ?? 'repack.失败';
    return failure(code, error.message, [issue(code, '错误', '.', error.message)]);
  }
}
