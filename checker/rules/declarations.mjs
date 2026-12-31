import {validateDeclarations, validateRetainedPath} from '../../core/declarations.mjs';
import {isMap, isText, list, texts, issue} from '../../core/utils.mjs';

export function checkDeclarations(raw, catalog, compiled = validateDeclarations(raw)) {
  const {decl, issues: originalIssues} = compiled;
  const issues = [...originalIssues];
  const declared = new Set(Object.keys(raw ?? {}));
  const add = (rule, name, message) => issues.push(issue(rule, '错误', raw?.__diskFiles?.[name] ?? `设定/${name}.yaml`, message));
  if (catalog.groups.length && !declared.has('角色分类')) add('设定.缺少文件', '角色分类', '存在角色组时必须提供角色分类.yaml');
  const timeLoop = raw?.时间回溯;
  if (isMap(timeLoop)) {
    const groupIDs = new Set(list(catalog?.groups).map(group => group.id));
    const subjects = isText(timeLoop.回溯主体) ? [timeLoop.回溯主体]
      : texts(timeLoop.回溯主体) ? timeLoop.回溯主体 : [];
    for (const id of subjects) {
      if (id !== '玩家' && id !== '<主体>' && !groupIDs.has(id)) {
        add('设定.时间回溯', '时间回溯', `回溯主体角色组“${id}”不存在`);
      }
    }
    if (texts(timeLoop.跨周目保留字段, true)) {
      for (const retained of timeLoop.跨周目保留字段) {
        if (validateRetainedPath(retained, decl, null).length === 0) {
          for (const message of validateRetainedPath(retained, decl, catalog)) {
            add('设定.时间回溯', '时间回溯', message);
          }
        }
      }
    }
  }
  return {decl, issues};
}
