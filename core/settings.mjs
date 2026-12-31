import {parseYaml} from './yaml.mjs';
import {ProtocolError} from './protocol.mjs';
import {normalizeLibraries, normalizeSettingsInput} from './schema-i18n.mjs';
import {freeze, has, isMap} from './utils.mjs';

export const DEFAULT_SETTINGS = freeze({经历: {条数: 6, 字符: 3000}, 候选: {条数: 4, 字符: 4000},
  动态伏笔: {条数: 4, 字符: 1500}, 在场角色: {完整人数: 6, 字符: 12000}, 条目字符: {默认: 1500}, 提及窗口: 2});

export function normalizeSettings(rawInput = {}, libraries = {}) {
  const fail = message => { throw new ProtocolError('运行参数.格式', message); };
  const integer = (value, label) => {
    if (!Number.isSafeInteger(value) || value < 0) fail(`${label}须为非负安全整数`);
  };
  if (!isMap(rawInput)) fail('运行参数须为映射');
  const norm = normalizeSettingsInput({运行参数: rawInput}, 'yggdrasill.yaml');
  if (norm.issues.length) throw new ProtocolError(norm.issues[0].规则, norm.issues[0].说明);
  const input = norm.value.运行参数;
  for (const key of Object.keys(input)) if (!has(DEFAULT_SETTINGS, key)) fail(`运行参数含未知键“${key}”`);
  const result = structuredClone(DEFAULT_SETTINGS);
  for (const key of ['经历', '候选', '动态伏笔']) if (has(input, key)) {
    if (!isMap(input[key])) fail(`${key}须为映射`);
    for (const [name, value] of Object.entries(input[key])) {
      if (!['条数', '字符'].includes(name)) fail(`${key}含未知键“${name}”`);
      integer(value, `${key}.${name}`);
      result[key][name] = value;
    }
  }
  if (has(input, '在场角色')) {
    if (!isMap(input.在场角色)) fail('在场角色须为映射');
    for (const [name, value] of Object.entries(input.在场角色)) {
      if (!['完整人数', '字符'].includes(name)) fail(`在场角色含未知键“${name}”`);
      integer(value, `在场角色.${name}`);
      result.在场角色[name] = value;
    }
  }
  if (has(input, '提及窗口')) { integer(input.提及窗口, '提及窗口'); result.提及窗口 = input.提及窗口; }
  if (has(input, '条目字符')) {
    if (!isMap(input.条目字符)) fail('条目字符须为映射');
    for (const [key, value] of Object.entries(input.条目字符)) {
      if (key !== '默认' && !has(libraries, key)) fail(`条目字符含未声明的库名“${key}”`);
      integer(value, `条目字符.${key}`);
      Object.defineProperty(result.条目字符, key, {value, enumerable: true, writable: true, configurable: true});
    }
  }
  return result;
}

export async function readSettings(projectRoot, {fs, path, decl} = {}) {
  let source;
  try { source = await fs.readFile(path.join(projectRoot, 'yggdrasill.yaml'), 'utf8'); }
  catch (error) { if (error?.code === 'ENOENT') return structuredClone(DEFAULT_SETTINGS); throw error; }
  let rawInput;
  try { rawInput = parseYaml(source); }
  catch { throw new ProtocolError('运行参数.格式', '运行参数文件的 YAML 不合法'); }
  const norm = normalizeSettingsInput(rawInput, 'yggdrasill.yaml');
  if (norm.issues.length) throw new ProtocolError(norm.issues[0].规则, norm.issues[0].说明);
  const input = norm.value;
  if (!isMap(input) || Object.keys(input).length !== 1 || !has(input, '运行参数'))
    throw new ProtocolError('运行参数.格式', '运行参数文件只能含“运行参数”或“settings”映射');
  let libraries = decl?.libraries;
  if (!libraries && isMap(input.运行参数?.条目字符) && Object.keys(input.运行参数.条目字符).some(key => key !== '默认')) {
    const candidates = [
      [path.join(projectRoot, 'settings', 'libraries.yaml'), path.join(projectRoot, '设定', '条目库.yaml')],
      [path.join(projectRoot, 'worldbook', 'settings', 'libraries.yaml'), path.join(projectRoot, '世界书', '设定', '条目库.yaml')],
    ];
    for (const [enFile, zhFile] of candidates) {
      let enText = null, zhText = null;
      try { enText = await fs.readFile(enFile, 'utf8'); }
      catch (error) { if (error?.code !== 'ENOENT') throw error; }
      try { zhText = await fs.readFile(zhFile, 'utf8'); }
      catch (error) { if (error?.code !== 'ENOENT') throw error; }
      if (enText !== null && zhText !== null) {
        throw new ProtocolError('目录.双语冲突', `同时存在 ${enFile} 与 ${zhFile}`);
      }
      const chosenText = enText ?? zhText;
      if (chosenText !== null) {
        const chosenFile = enText !== null ? enFile : zhFile;
        const libNorm = normalizeLibraries(parseYaml(chosenText), chosenFile);
        if (libNorm.issues.length) throw new ProtocolError(libNorm.issues[0].规则, libNorm.issues[0].说明);
        libraries = libNorm.value;
        break;
      }
    }
  }
  return normalizeSettings(input.运行参数, libraries);
}
