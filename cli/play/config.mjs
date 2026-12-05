import {normalizePlayPreferences, updatePlayPreferences} from '../../core/play.mjs';
import {json} from './storage.mjs';

const CONFIG_MOD_FLAGS = [
  'options', 'options-mode', 'style', 'style-preset', 'pov', 'length', 'clear-style',
  'narrator', 'narrator-name', 'narrator-role', 'narrator-traits', 'narrator-voice', 'clear-narrator', 'prefs',
];

function parseToggle(flagName, raw) {
  const value = String(raw ?? '').trim().toLowerCase();
  if (value === 'on' || value === 'true') return true;
  if (value === 'off' || value === 'false') return false;
  throw Object.assign(new Error(`参数 --${flagName} 仅接受 on / off / true / false`), {
    result: {ok: false, stage: 'preferences', errors: [`参数 --${flagName} 仅接受 on / off / true / false`]},
  });
}

function parseOptionsMode(raw) {
  const value = String(raw ?? '').trim().toLowerCase();
  if (value === 'text' || value === 'native') return value;
  throw Object.assign(new Error('参数 --options-mode 仅接受 text / native'), {
    result: {ok: false, stage: 'preferences', errors: ['参数 --options-mode 仅接受 text / native']},
  });
}

export async function readPrefsArg(raw, readJson) {
  const value = raw.trim();
  try {
    return value.startsWith('{') ? JSON.parse(value) : await readJson(value);
  } catch (error) {
    throw Object.assign(new Error(`无法解析 --prefs：${error.message}`), {
      result: {ok: false, stage: 'preferences', errors: [`无法解析 --prefs：${error.message}`]},
    });
  }
}

export async function handleConfigAction({saveId, saveDir, flags, session, store, path, readJson, emit, reject}) {
  const hasModification = CONFIG_MOD_FLAGS.some(key => Object.hasOwn(flags, key));
  if (!hasModification) {
    return emit({ok: true, saveId, updated: false, preferences: normalizePlayPreferences(session.preferences)});
  }
  const hasStyleFlag = ['style', 'style-preset', 'pov', 'length'].some(key => Object.hasOwn(flags, key));
  const hasNarratorFieldFlag = ['narrator-name', 'narrator-role', 'narrator-traits', 'narrator-voice'].some(key => Object.hasOwn(flags, key));
  const hasNarratorFlag = Object.hasOwn(flags, 'narrator') || hasNarratorFieldFlag;
  if (flags['clear-style'] && hasStyleFlag) {
    return reject({ok: false, stage: 'preferences', errors: ['--clear-style 不能与 --style、--style-preset、--pov 或 --length 同时使用']});
  }
  if (flags['clear-narrator'] && hasNarratorFlag) {
    return reject({ok: false, stage: 'preferences', errors: ['--clear-narrator 不能与 --narrator 或 --narrator-* 参数同时使用']});
  }
  let basePatch = {};
  if (flags.prefs) {
    const parsedPrefs = await readPrefsArg(flags.prefs, readJson);
    if (!parsedPrefs || typeof parsedPrefs !== 'object' || Array.isArray(parsedPrefs)) {
      return reject({ok: false, stage: 'preferences', errors: ['--prefs 须为 JSON 对象']});
    }
    basePatch = {...parsedPrefs};
  }
  if (flags['clear-style'] && Object.hasOwn(basePatch, 'style') && basePatch.style !== undefined && basePatch.style !== null) {
    return reject({ok: false, stage: 'preferences', errors: ['--clear-style 不能与 --prefs 中的 style 同时使用']});
  }
  if (flags['clear-narrator'] && Object.hasOwn(basePatch, 'narratorPersona') && basePatch.narratorPersona !== undefined && basePatch.narratorPersona !== null) {
    return reject({ok: false, stage: 'preferences', errors: ['--clear-narrator 不能与 --prefs 中的 narratorPersona 同时使用']});
  }
  if (Object.hasOwn(flags, 'options')) basePatch.turnOptions = parseToggle('options', flags.options);
  if (Object.hasOwn(flags, 'options-mode')) basePatch.turnOptionsMode = parseOptionsMode(flags['options-mode']);
  if (flags['clear-style']) {
    basePatch.clearStyle = true;
    delete basePatch.style;
  } else if (hasStyleFlag) {
    let stylePatch = {};
    if (Object.hasOwn(basePatch, 'style') && basePatch.style !== undefined) {
      if (basePatch.style === null) {
        return reject({ok: false, stage: 'preferences', errors: ['--prefs 中的 style: null 不能与 --style 相关参数同时使用']});
      }
      if (typeof basePatch.style === 'string') stylePatch = {custom: basePatch.style};
      else if (typeof basePatch.style === 'object' && !Array.isArray(basePatch.style)) stylePatch = {...basePatch.style};
      else return reject({ok: false, stage: 'preferences', errors: ['游玩偏好 style 须为对象或字符串']});
    }
    if (Object.hasOwn(flags, 'style-preset')) stylePatch.preset = flags['style-preset'];
    if (Object.hasOwn(flags, 'style')) stylePatch.custom = flags.style;
    if (Object.hasOwn(flags, 'pov')) stylePatch.pov = flags.pov;
    if (Object.hasOwn(flags, 'length')) stylePatch.length = flags.length;
    basePatch.style = stylePatch;
  }
  if (flags['clear-narrator']) {
    basePatch.clearNarrator = true;
    delete basePatch.narratorPersona;
  } else if (hasNarratorFlag) {
    let narratorPatch = {};
    if (Object.hasOwn(basePatch, 'narratorPersona') && basePatch.narratorPersona !== undefined) {
      if (basePatch.narratorPersona === null) {
        return reject({ok: false, stage: 'preferences', errors: ['--prefs 中的 narratorPersona: null 不能与 --narrator 相关参数同时使用']});
      }
      if (typeof basePatch.narratorPersona !== 'object' || Array.isArray(basePatch.narratorPersona)) {
        return reject({ok: false, stage: 'preferences', errors: ['游玩偏好 narratorPersona 须为对象']});
      }
      narratorPatch = {...basePatch.narratorPersona};
    }
    if (Object.hasOwn(flags, 'narrator-name')) narratorPatch.name = flags['narrator-name'];
    if (Object.hasOwn(flags, 'narrator-role')) narratorPatch.role = flags['narrator-role'];
    if (Object.hasOwn(flags, 'narrator-traits')) narratorPatch.traits = flags['narrator-traits'];
    if (Object.hasOwn(flags, 'narrator-voice')) narratorPatch.voice = flags['narrator-voice'];
    if (Object.hasOwn(flags, 'narrator')) narratorPatch.enabled = parseToggle('narrator', flags.narrator);
    else if (hasNarratorFieldFlag) narratorPatch.enabled = true;
    basePatch.narratorPersona = narratorPatch;
  }
  const updated = updatePlayPreferences(session, basePatch);
  if (!updated.ok) return reject(updated);
  await store.writeAtomic(path.join(saveDir, 'session.json'), json(updated.session));
  return emit({ok: true, saveId, updated: true, preferences: updated.preferences});
}
