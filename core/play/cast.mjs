import {createCalendar} from '../calendar.mjs';
import {DEBUT_PREFIX} from '../contract.mjs';
import {groupDisplayName, resolveEffectiveProfile} from '../profiles.mjs';
import {createProtocol, playerID} from '../protocol.mjs';
import {codepointCompare, has, isMap, isText, list} from '../utils.mjs';
import {compilePlayFiles, ensureClone, failure, fromError, jsonClone, normalizeFiles} from './helpers.mjs';
import {normalizePlayPreferences} from './preferences.mjs';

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
    const {catalog, decl} = await compilePlayFiles(normalizeFiles(files));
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
