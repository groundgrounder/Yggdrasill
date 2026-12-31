import {compileWorldbook} from '../core/catalog.mjs';
import {
  DECLARATION_FILE_ZH_TO_EN, FIXED_ROOT_ZH_TO_EN, HISTORY_SUBDIR_ZH_TO_EN,
  TEXT_CONTAINER_ZH_TO_EN, remapIssueFile,
} from '../core/schema-i18n.mjs';
import {checkLayout} from './rules/layout.mjs';
import {checkDeclarations} from './rules/declarations.mjs';
import {checkSpatial} from './rules/spatial.mjs';
import {checkEntries} from './rules/entries.mjs';
import {checkGroups} from './rules/groups.mjs';
import {checkProfiles} from './rules/profiles.mjs';
import {checkText} from './rules/text.mjs';
import {checkEvents} from './rules/events.mjs';
import {checkPositions} from './rules/positions.mjs';
import {checkChains} from './rules/chains.mjs';
import {checkOpenings} from './rules/openings.mjs';
import {checkSources} from './rules/sources.mjs';
import {checkGraph} from './rules/graph.mjs';
import {checkSampling} from './rules/sampling.mjs';
import {checkSettings} from './rules/settings.mjs';
import {issue} from './issue.mjs';

export {issue} from './issue.mjs';
export {checkSampling, samplingYears} from './rules/sampling.mjs';

function fallbackEnglishPath(file) {
  if (typeof file !== 'string') return file;
  const hashIdx = file.indexOf('#');
  const base = hashIdx > 0 ? file.slice(0, hashIdx) : file;
  const suffix = hashIdx > 0 ? file.slice(hashIdx) : '';
  const parts = base.split('/');
  if (parts[0] === '设定') {
    parts[0] = 'settings';
    if (parts.length === 2) {
      const m = parts[1].match(/^([^.]+)(\..+)$/u);
      if (m && DECLARATION_FILE_ZH_TO_EN[m[1]]) parts[1] = `${DECLARATION_FILE_ZH_TO_EN[m[1]]}${m[2]}`;
    }
    return `${parts.join('/')}${suffix}`;
  }
  if (parts[0] === '历史') {
    parts[0] = 'history';
    if (parts.length >= 2 && HISTORY_SUBDIR_ZH_TO_EN[parts[1]]) {
      parts[1] = HISTORY_SUBDIR_ZH_TO_EN[parts[1]];
      if (parts[1] === 'events') {
        if (parts.length === 4 && parts[3] === '事件.txt') parts[3] = 'event.txt';
        else if (parts.length >= 4 && parts[3] === '角色') parts[3] = 'characters';
      }
    } else if (parts.length === 2 && parts[1] === '开局选项.yaml') parts[1] = 'opening-options.yaml';
    return `${parts.join('/')}${suffix}`;
  }
  if (parts[0] === '角色') {
    parts[0] = FIXED_ROOT_ZH_TO_EN.角色;
    if (parts.length === 3) {
      if (parts[2] === '角色组.yaml') parts[2] = 'group.yaml';
      else if (parts[2] === '基本信息.txt') parts[2] = 'basic-info.txt';
    } else if (parts.length >= 4 && parts[2] === '档案') {
      parts[2] = 'profiles';
      if (parts.length === 5) {
        if (parts[4] === '基本信息.txt') parts[4] = 'basic-info.txt';
        else if (parts[4] === '角色印象.txt') parts[4] = 'persona.txt';
      }
    }
    return `${parts.join('/')}${suffix}`;
  }
  if (TEXT_CONTAINER_ZH_TO_EN[parts[0]]) {
    parts[0] = TEXT_CONTAINER_ZH_TO_EN[parts[0]];
    if (parts[0] === 'overview' && parts[1] === '世界线') parts[1] = 'worldlines';
    return `${parts.join('/')}${suffix}`;
  }
  return file;
}

export async function checkWorldbookCore(root, {fs, path, sampling = true, checkBasemapFiles = true}) {
  const {raw, compiled, decl, catalog, readIssues, loadIssues} = await compileWorldbook(root, {fs, path});
  const issues = [...readIssues, ...loadIssues];
  const run = async (stage, module, callback) => {
    try {
      const value = await callback();
      return Array.isArray(value) ? value : value?.issues ?? [];
    }
    catch (error) {
      const name = error?.name ?? 'Error', message = error?.message ?? String(error);
      return [issue('检查.规则失败', '错误', '.', `${stage}（${module}）内部失败：${name}: ${message}`)];
    }
  };
  issues.push(...await run('设定核对', 'checkDeclarations', () => checkDeclarations(raw, catalog, compiled)));
  issues.push(...await run('目录与布局', 'checkLayout', () => checkLayout(catalog, decl)));
  issues.push(...await run('条目', 'checkEntries', () => checkEntries(catalog, decl)));
  issues.push(...await run('空间', 'checkSpatial', () => checkSpatial(catalog, decl, {root, fs, path, checkBasemapFiles})));
  issues.push(...await run('角色组', 'checkGroups', () => checkGroups(catalog, decl)));
  issues.push(...await run('档案', 'checkProfiles', () => checkProfiles(catalog, decl)));
  issues.push(...await run('事件', 'checkEvents', () => checkEvents(catalog, decl)));
  issues.push(...await run('角色位置', 'checkPositions', () => checkPositions(catalog)));
  let analysis = null;
  const graphIssues = await run('事件树', 'checkGraph', () => {
    const graph = checkGraph(catalog, decl);
    analysis = graph.analysis;
    return graph.issues;
  });
  issues.push(...await run('事件串', 'checkChains', () => checkChains(catalog, analysis)));
  issues.push(...await run('开局', 'checkOpenings', () => checkOpenings(catalog, decl)));
  issues.push(...await run('出处', 'checkSources', () => checkSources(catalog)));
  issues.push(...graphIssues);
  issues.push(...await run('文本', 'checkText', () => checkText(catalog, decl)));
  issues.push(...await run('运行参数', 'checkSettings', () => checkSettings(path.dirname(root), {fs, path, decl})));
  if (sampling !== false) {
    if (issues.some(value => value.级别 === '错误')) issues.push(issue('抽样.未执行', '提示', '历史', '静态检查有错误，未执行抽样'));
    else issues.push(...await run('抽样', 'checkSampling', () => checkSampling(catalog, decl)));
  }
  const diskMap = Object.assign(Object.create(null), catalog?.diskPathMap ?? {});
  if (raw?.__diskFiles) {
    for (const [zhName, diskFile] of Object.entries(raw.__diskFiles)) {
      diskMap[`设定/${zhName}.yaml`] = diskFile;
    }
  }
  const isEnglish = catalog?.schemaLocale === 'en' || decl?.schemaLocale === 'en';
  const mappedIssues = issues.map(value => {
    let file = remapIssueFile(value.文件, diskMap);
    if (file === value.文件 && isEnglish) file = fallbackEnglishPath(value.文件);
    return file === value.文件 ? value : {...value, 文件: file};
  });
  const unique = [...new Map(mappedIssues.map(value => [JSON.stringify(value), value])).values()];
  const errors = unique.filter(value => value.级别 === '错误'), hints = unique.filter(value => value.级别 === '提示');
  const summary = {错误: errors.length, 提示: hints.length, 文件: catalog.files.length, 角色组: catalog.groups.length,
    档案: catalog.groups.reduce((sum, group) => sum + group.档案.length, 0),
    条目: Object.values(catalog.entries).reduce((sum, entries) => sum + entries.length, 0), 事件: catalog.eventIds.length};
  return {errors, hints, summary};
}
