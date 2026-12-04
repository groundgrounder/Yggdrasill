import type {ViewSnapshot} from '../bridge/types';
import type {StudioTab} from '../types/studio';

export type EntityTemplateKind = 'event' | 'group' | 'entry' | 'chain' | 'blank';

export interface EntityTemplateFile {
  path: string;
  content: string;
}

export interface BuiltEntityTemplate {
  files: EntityTemplateFile[];
  primaryFile: string;
}

export interface BuildEventTemplateParams {
  kind: 'event';
  id: string;
  title?: string;
  summary?: string;
  mainType?: string;
  confirmationPolicy?: string;
  earliest?: string;
  latest?: string;
  tags?: string[];
  results?: string[];
}

export interface BuildGroupTemplateParams {
  kind: 'group';
  id: string;
  displayName?: string;
  rolePack?: string;
  roleCategory?: string;
  stageName?: string;
  initialLocation?: string;
}

export interface BuildEntryTemplateParams {
  kind: 'entry';
  id: string;
  library: string;
  fieldValues?: Record<string, string>;
}

export interface BuildChainTemplateParams {
  kind: 'chain';
  id: string;
  summary?: string;
  eventIds?: string[];
}

export interface BuildBlankFileTemplateParams {
  kind: 'blank';
  relPath: string;
  content?: string;
}

export type EntityTemplateParams =
  | BuildEventTemplateParams
  | BuildGroupTemplateParams
  | BuildEntryTemplateParams
  | BuildChainTemplateParams
  | BuildBlankFileTemplateParams;

const RESERVED_IDS = new Set(['玩家', '__proto__', 'constructor', 'prototype']);
const DANGEROUS_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

export const PROTECTED_MANAGED_ROOTS = new Set([
  '',
  '.',
  '世界书',
  '外观',
  '世界树文档',
  '作者资料',
  '世界书/设定',
  '世界书/角色',
  '世界书/历史',
  '世界书/历史/事件',
  '世界书/历史/事件串',
  '世界书/历史/开局方案',
  '世界书/历史/世界线',
]);

export function isProtectedManagedPath(relPath: string): boolean {
  const trimmed = String(relPath ?? '').trim().replace(/\/+$/, '');
  if (PROTECTED_MANAGED_ROOTS.has(trimmed)) return true;
  if (trimmed.startsWith('世界树文档/') || trimmed.startsWith('作者资料/')) return true;
  return trimmed.split('/').some(seg => seg === '.git' || seg === 'node_modules' || seg === '作者资料');
}

export function validateEntityId(
  rawId: string,
  existingIds: ReadonlySet<string> | ReadonlyArray<string>,
  kindLabel = '实体',
): {ok: true; id: string} | {ok: false; error: string} {
  if (typeof rawId !== 'string' || rawId.length === 0) {
    return {ok: false, error: `${kindLabel} ID 不能为空`};
  }
  if (rawId !== rawId.trim() || /\s/u.test(rawId)) {
    return {ok: false, error: `${kindLabel} ID 不能包含空白字符`};
  }
  if (/[./\\]/u.test(rawId)) {
    return {ok: false, error: `${kindLabel} ID 不能包含点号（.）或斜杠（/、\\）`};
  }
  if (/[\0<>:"|?*\x00-\x1f]/u.test(rawId)) {
    return {ok: false, error: `${kindLabel} ID 包含非法控制或路径字符`};
  }
  if (RESERVED_IDS.has(rawId)) {
    return {ok: false, error: `${kindLabel} ID 不能使用保留字「${rawId}」`};
  }
  const existingSet = existingIds instanceof Set ? existingIds : new Set(existingIds);
  if (existingSet.has(rawId)) {
    return {ok: false, error: `${kindLabel} ID「${rawId}」已存在，请换用其他名称`};
  }
  return {ok: true, id: rawId};
}

export function validateManagedTargetPath(
  rawPath: string,
  existingPaths: ReadonlySet<string> | ReadonlyArray<string> = [],
): {ok: true; path: string} | {ok: false; error: string} {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    return {ok: false, error: '相对路径不能为空'};
  }
  if (rawPath.includes('\0') || rawPath.includes('\\')) {
    return {ok: false, error: '路径不能包含反斜杠或空字节'};
  }
  const trimmed = rawPath.trim().replace(/\/+$/, '');
  if (trimmed.startsWith('/') || /^[a-zA-Z]:/.test(trimmed)) {
    return {ok: false, error: '禁止使用绝对路径，请输入工作区内相对路径'};
  }
  for (const seg of trimmed.split('/')) {
    if (!seg || seg === '.' || seg === '..' || seg.startsWith('.') || DANGEROUS_SEGMENTS.has(seg)) {
      return {ok: false, error: `路径包含非法段：${trimmed}`};
    }
  }
  if (isProtectedManagedPath(trimmed)) {
    return {ok: false, error: `不能操作受保护目录或路径：${trimmed}`};
  }
  const normalized =
    trimmed === '卡面.yaml' ||
    trimmed === 'yggdrasill.yaml' ||
    trimmed.startsWith('外观/') ||
    trimmed.startsWith('世界书/')
      ? trimmed
      : `世界书/${trimmed}`;
  if (isProtectedManagedPath(normalized)) {
    return {ok: false, error: `不能操作受保护目录或路径：${normalized}`};
  }
  const existingSet = existingPaths instanceof Set ? existingPaths : new Set(existingPaths);
  if (existingSet.has(normalized)) {
    return {ok: false, error: `目标路径已存在：${normalized}`};
  }
  return {ok: true, path: normalized};
}

function isPlainRecord(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function quoteYamlScalar(value: string): string {
  if (value.length === 0) return '""';
  const needsQuote =
    /^[\s"'#&*!|>%@`?,[\]{}-]/.test(value) ||
    /\s$/.test(value) ||
    /[:#]\s/.test(value) ||
    /[\r\n\t]/.test(value) ||
    /^(?:true|false|null|yes|no|on|off|~)$/i.test(value) ||
    /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value);
  if (!needsQuote) return value;
  return JSON.stringify(value);
}

export function emitSimpleYaml(value: unknown, indent = 0): string {
  const pad = ' '.repeat(indent);
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  if (typeof value === 'string') return quoteYamlScalar(value);

  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    const lines: string[] = [];
    for (const item of value) {
      if (isPlainRecord(item)) {
        const entries = Object.entries(item);
        if (entries.length === 0) {
          lines.push(`${pad}- {}`);
          continue;
        }
        entries.forEach(([k, v], idx) => {
          const prefix = idx === 0 ? `${pad}- ` : `${pad}  `;
          if (isPlainRecord(v) && Object.keys(v).length > 0) {
            lines.push(`${prefix}${quoteYamlScalar(k)}:`);
            lines.push(emitSimpleYaml(v, indent + 4));
          } else if (Array.isArray(v) && v.length > 0) {
            lines.push(`${prefix}${quoteYamlScalar(k)}:`);
            lines.push(emitSimpleYaml(v, indent + 4));
          } else {
            lines.push(`${prefix}${quoteYamlScalar(k)}: ${emitSimpleYaml(v, indent + 4)}`);
          }
        });
      } else if (Array.isArray(item) && item.length > 0) {
        lines.push(`${pad}-`);
        lines.push(emitSimpleYaml(item, indent + 2));
      } else {
        lines.push(`${pad}- ${emitSimpleYaml(item, indent + 2)}`);
      }
    }
    return lines.join('\n');
  }

  if (isPlainRecord(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0) return '{}';
    const lines: string[] = [];
    for (const [k, v] of entries) {
      if (isPlainRecord(v) && Object.keys(v).length > 0) {
        lines.push(`${pad}${quoteYamlScalar(k)}:`);
        lines.push(emitSimpleYaml(v, indent + 2));
      } else if (Array.isArray(v) && v.length > 0) {
        lines.push(`${pad}${quoteYamlScalar(k)}:`);
        lines.push(emitSimpleYaml(v, indent + 2));
      } else {
        lines.push(`${pad}${quoteYamlScalar(k)}: ${emitSimpleYaml(v, indent + 2)}`);
      }
    }
    return lines.join('\n');
  }

  return quoteYamlScalar(String(value));
}

function toYamlDocument(obj: Record<string, unknown>): string {
  return `${emitSimpleYaml(obj, 0)}\n`;
}

export function deriveCalendarDefaultWindow(snapshot: ViewSnapshot | null | undefined): {
  earliest: string;
  latest: string;
  pattern: string;
} {
  const cal = snapshot?.元数据?.日历;
  const prefix = typeof cal?.前缀 === 'string' && cal.前缀 ? cal.前缀 : '纪元';
  const digits =
    typeof cal?.年位数 === 'number' && Number.isInteger(cal.年位数) && cal.年位数 >= 1
      ? cal.年位数
      : 4;
  const monthCount =
    typeof cal?.月数 === 'number' && Number.isInteger(cal.月数) && cal.月数 >= 1 ? cal.月数 : 12;
  const monthDaysArr = Array.isArray(cal?.每月天数)
    ? cal.每月天数.filter((d): d is number => typeof d === 'number' && d >= 1)
    : [];
  const firstMonthDays = monthDaysArr[0] ?? 30;
  const pattern =
    typeof cal?.表达式 === 'string' && cal.表达式
      ? cal.表达式
      : `${prefix}${'Y'.repeat(digits)}年[MM月DD日]`;

  // 若已有事件带有效触发时间，默认沿用其起始年
  let yearNum = 1;
  const existingStartYear = snapshot?.事件?.find(
    ev => typeof ev.触发时间?.startYear === 'number' && Number.isFinite(ev.触发时间.startYear),
  )?.触发时间?.startYear;
  if (typeof existingStartYear === 'number' && existingStartYear >= 0) {
    yearNum = existingStartYear;
  }

  const yearStr = String(yearNum).padStart(digits, '0');
  const earliest = `${prefix}${yearStr}年01月01日`;
  let latest: string;
  if (firstMonthDays >= 2) {
    latest = `${prefix}${yearStr}年01月02日`;
  } else if (monthCount >= 2) {
    latest = `${prefix}${yearStr}年02月01日`;
  } else {
    const nextYearStr = String(yearNum + 1).padStart(digits, '0');
    latest = `${prefix}${nextYearStr}年01月01日`;
  }

  return {earliest, latest, pattern};
}

function getDeclarations(snapshot: ViewSnapshot | null | undefined): Record<string, any> {
  return isPlainRecord(snapshot?.声明) ? snapshot!.声明 : {};
}

function resolveDimensionKeys(dimension: unknown): string[] {
  if (!isPlainRecord(dimension)) return [];
  if (Array.isArray(dimension.键)) {
    return dimension.键.filter((x): x is string => typeof x === 'string' && x.length > 0);
  }
  if (isPlainRecord(dimension.键)) {
    const out: string[] = [];
    for (const group of Object.values(dimension.键)) {
      if (Array.isArray(group)) {
        for (const item of group) {
          if (typeof item === 'string' && item.length > 0) out.push(item);
        }
      }
    }
    return out;
  }
  return [];
}

export function resolveFieldDomain(
  domain: unknown,
  snapshot: ViewSnapshot | null | undefined,
): string[] {
  if (Array.isArray(domain)) {
    return domain.filter((item): item is string => typeof item === 'string' && item.length > 0);
  }
  if (typeof domain !== 'string' || !domain) return [];
  const decl = getDeclarations(snapshot);
  const dotIdx = domain.indexOf('.');
  if (dotIdx < 0) return [];
  const kind = domain.slice(0, dotIdx);
  const name = domain.slice(dotIdx + 1);
  if (kind === '等级' && isPlainRecord(decl.等级) && Array.isArray(decl.等级[name])) {
    return decl.等级[name].filter((x: unknown): x is string => typeof x === 'string' && x.length > 0);
  }
  if (kind === '词表' && isPlainRecord(decl.词表) && Array.isArray(decl.词表[name])) {
    return decl.词表[name].filter((x: unknown): x is string => typeof x === 'string' && x.length > 0);
  }
  if (kind === '能力' && isPlainRecord(decl.能力?.维度)) {
    return resolveDimensionKeys(decl.能力.维度[name]);
  }
  return [];
}

function buildSampleValueForSchema(
  schema: Record<string, any>,
  snapshot: ViewSnapshot | null | undefined,
): unknown {
  if (typeof schema.形态 === 'string') {
    switch (schema.形态) {
      case '文本':
        return '待补充说明。';
      case '文本列表':
        return ['待补充说明。'];
      case '短语列表':
        return ['待补充特征'];
      case '情境列表':
        return [{常规情形: '待补充表现。'}];
      case '禁区列表':
        return ['不作违背设定的举动。'];
      default:
        return '待补充说明。';
    }
  }
  if (schema.取值 !== undefined) {
    if (schema.取值 === '纪年') {
      return deriveCalendarDefaultWindow(snapshot).earliest;
    }
    const domain = resolveFieldDomain(schema.取值, snapshot);
    const first = domain[0] ?? '默认';
    return schema.列表 ? [first] : first;
  }
  if (typeof schema.引用 === 'string') {
    const target = schema.引用;
    let firstRef: string | undefined;
    if (target === '角色组') {
      firstRef = snapshot?.角色组?.[0]?.角色组ID;
    } else if (target === '事件') {
      firstRef = snapshot?.事件?.[0]?.事件ID;
    } else {
      firstRef = snapshot?.条目库?.[target]?.标识?.[0];
    }
    if (!firstRef) return undefined;
    return schema.列表 ? [firstRef] : firstRef;
  }
  if (isPlainRecord(schema.子字段)) {
    const obj: Record<string, unknown> = {};
    for (const [subKey, subSchema] of Object.entries(schema.子字段)) {
      if (isPlainRecord(subSchema) && subSchema.必填) {
        obj[subKey] = buildSampleValueForSchema(subSchema, snapshot);
      }
    }
    if (Object.keys(obj).length === 0) {
      const firstEntry = Object.entries(schema.子字段)[0];
      if (firstEntry && isPlainRecord(firstEntry[1])) {
        obj[firstEntry[0]] = buildSampleValueForSchema(firstEntry[1], snapshot);
      }
    }
    return obj;
  }
  if (Array.isArray(schema.数值) && schema.数值.length >= 2) {
    return Number(schema.数值[0]) || 0;
  }
  return '待补充说明。';
}

export interface LibraryTemplateMeta {
  name: string;
  splitMode: '按种类' | '按上下级';
  hierarchyFields: Array<{
    field: string;
    options: string[];
  }>;
  typeFieldOptions: string[];
  rootAllowedTypes: string[];
  prefixField: string | null;
}

export interface EntityTemplateContext {
  mainTypes: string[];
  tags: string[];
  eventResults: string[];
  preferredEventResult: string;
  confirmationPolicies: string[];
  defaultTime: {earliest: string; latest: string; pattern: string};
  rolePacks: string[];
  roleCategories: string[];
  locations: string[];
  libraries: LibraryTemplateMeta[];
  unassignedEvents: Array<{id: string; title: string}>;
  existingEventIds: Set<string>;
  existingGroupIds: Set<string>;
  existingChainIds: Set<string>;
  existingEntryIdsByLibrary: Record<string, Set<string>>;
}

export function deriveEntityTemplateContext(
  snapshot: ViewSnapshot | null | undefined,
): EntityTemplateContext {
  const decl = getDeclarations(snapshot);
  const mainTypes =
    Array.isArray(snapshot?.分类?.主类型) && snapshot!.分类.主类型.length > 0
      ? [...snapshot!.分类.主类型]
      : ['个人事件'];
  const tags =
    Array.isArray(snapshot?.分类?.标签) && snapshot!.分类.标签.length > 0
      ? [...snapshot!.分类.标签]
      : ['日常'];
  const eventResults =
    Array.isArray(snapshot?.分类?.事件结果) && snapshot!.分类.事件结果.length > 0
      ? [...snapshot!.分类.事件结果]
      : ['无变化'];

  let preferredEventResult = eventResults[0];
  if (isPlainRecord(decl.事件结果定义)) {
    const emptySupport = eventResults.find(
      name => Array.isArray(decl.事件结果定义[name]) && decl.事件结果定义[name].length === 0,
    );
    if (emptySupport) preferredEventResult = emptySupport;
  }

  const confirmationPolicies =
    Array.isArray(decl.确认策略) && decl.确认策略.length > 0
      ? (decl.确认策略 as string[])
      : ['自动确认', '条件确认', '仅作候选'];

  const rolePacks: string[] = [];
  const roleCategories: string[] = [];
  if (isPlainRecord(decl.角色分类)) {
    if (Array.isArray(decl.角色分类.角色包)) {
      for (const item of decl.角色分类.角色包) {
        if (typeof item === 'string' && item && !rolePacks.includes(item)) rolePacks.push(item);
      }
    }
    if (Array.isArray(decl.角色分类.分类)) {
      for (const item of decl.角色分类.分类) {
        if (typeof item === 'string' && item && !roleCategories.includes(item)) {
          roleCategories.push(item);
        }
      }
    }
  }
  for (const g of snapshot?.角色组 ?? []) {
    if (g.角色包 && !rolePacks.includes(g.角色包)) rolePacks.push(g.角色包);
    if (g.分类 && !roleCategories.includes(g.分类)) roleCategories.push(g.分类);
  }
  if (rolePacks.length === 0) rolePacks.push('默认');
  if (roleCategories.length === 0) roleCategories.push('主要人物');

  const locations = [...(snapshot?.条目库?.地点?.标识 ?? [])];

  const declaredLibs = isPlainRecord(decl.条目库) ? decl.条目库 : {};
  const libNames = new Set<string>([
    ...Object.keys(declaredLibs),
    ...Object.keys(snapshot?.条目库 ?? {}),
  ]);
  const textRules = isPlainRecord(decl.文本规范) ? decl.文本规范 : {};
  const idNaming = isPlainRecord(textRules.ID命名) ? textRules.ID命名 : {};

  const libraries: LibraryTemplateMeta[] = [...libNames]
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map(name => {
      const schema = isPlainRecord(declaredLibs[name]) ? declaredLibs[name] : {};
      const splitMode: '按种类' | '按上下级' = schema.分法 === '按种类' ? '按种类' : '按上下级';
      const fields = isPlainRecord(schema.字段) ? schema.字段 : {};
      const levels = Array.isArray(schema.分级)
        ? schema.分级.filter((f: unknown): f is string => typeof f === 'string' && f.length > 0)
        : [];
      const hierarchyFields = levels.map((field: string) => ({
        field,
        options: resolveFieldDomain(fields[field]?.取值, snapshot),
      }));
      const typeFieldOptions = resolveFieldDomain(fields.类型?.取值, snapshot);
      const rootAllowedTypes: string[] = [];
      if (isPlainRecord(schema.上级类型)) {
        for (const [typeName, parents] of Object.entries(schema.上级类型)) {
          if (Array.isArray(parents) && parents.length === 0) {
            rootAllowedTypes.push(typeName);
          }
        }
      }
      const prefixRule = idNaming[`${name}ID`]?.前缀字段 ?? idNaming.全部?.前缀字段 ?? null;
      return {
        name,
        splitMode,
        hierarchyFields,
        typeFieldOptions,
        rootAllowedTypes,
        prefixField: typeof prefixRule === 'string' && prefixRule ? prefixRule : null,
      };
    });

  const assignedEventIds = new Set<string>();
  for (const chain of snapshot?.事件串 ?? []) {
    for (const eid of chain.事件 ?? []) assignedEventIds.add(eid);
  }
  const unassignedEvents = (snapshot?.事件 ?? [])
    .filter(ev => !assignedEventIds.has(ev.事件ID))
    .map(ev => ({id: ev.事件ID, title: ev.事件标题 || ev.事件ID}));

  const existingEntryIdsByLibrary: Record<string, Set<string>> = {};
  for (const [lib, info] of Object.entries(snapshot?.条目库 ?? {})) {
    existingEntryIdsByLibrary[lib] = new Set(info.标识 ?? []);
  }

  return {
    mainTypes,
    tags,
    eventResults,
    preferredEventResult,
    confirmationPolicies,
    defaultTime: deriveCalendarDefaultWindow(snapshot),
    rolePacks,
    roleCategories,
    locations,
    libraries,
    unassignedEvents,
    existingEventIds: new Set((snapshot?.事件 ?? []).map(e => e.事件ID)),
    existingGroupIds: new Set((snapshot?.角色组 ?? []).map(g => g.角色组ID)),
    existingChainIds: new Set((snapshot?.事件串 ?? []).map(c => c.事件串ID)),
    existingEntryIdsByLibrary,
  };
}

/**
 * 纯函数实体规范模板生成器：依据当前项目的 ViewSnapshot（含日历、分类、角色分类与条目库声明），
 * 生成可直接落盘并通过 `ygg check` 0 错误校验的最小合规 YAML 文件集。
 */
export function buildEntityTemplateFiles(
  params: EntityTemplateParams,
  snapshot: ViewSnapshot | null | undefined,
  existingPaths: ReadonlySet<string> | ReadonlyArray<string> = [],
): BuiltEntityTemplate {
  const ctx = deriveEntityTemplateContext(snapshot);
  const decl = getDeclarations(snapshot);

  if (params.kind === 'blank') {
    const check = validateManagedTargetPath(params.relPath, existingPaths);
    if (!check.ok) throw new Error(check.error);
    return {
      files: [{path: check.path, content: params.content ?? ''}],
      primaryFile: check.path,
    };
  }

  if (params.kind === 'event') {
    const idCheck = validateEntityId(params.id, ctx.existingEventIds, '事件');
    if (!idCheck.ok) throw new Error(idCheck.error);
    const id = idCheck.id;
    const mainType = params.mainType && ctx.mainTypes.includes(params.mainType)
      ? params.mainType
      : ctx.mainTypes[0];
    const policy = params.confirmationPolicy && ctx.confirmationPolicies.includes(params.confirmationPolicy)
      ? params.confirmationPolicy
      : (ctx.confirmationPolicies.includes('条件确认') ? '条件确认' : ctx.confirmationPolicies[0]);
    const tags = params.tags && params.tags.length > 0 ? params.tags : [ctx.tags[0]];
    const results =
      params.results && params.results.length > 0 ? params.results : [ctx.preferredEventResult];
    const earliest = params.earliest?.trim() || ctx.defaultTime.earliest;
    const latest = params.latest?.trim() || ctx.defaultTime.latest;

    const eventObj: Record<string, unknown> = {
      事件ID: id,
      事件标题: params.title?.trim() || id,
      事件概要: params.summary?.trim() || '事件梗概待补充。',
      主类型: mainType,
      标签: tags,
      事件结果: results,
      触发时间: {
        最早: earliest,
        最晚: latest,
      },
      确认策略: policy,
      核心参与者: [],
      默认分支: '默认',
      分支: [
        {
          分支ID: '默认',
          分支条件: '按常规情形推进。',
          分支结果: '事件按常规结果落定。',
        },
      ],
    };

    const filePath = `世界书/历史/事件/${id}/事件.txt`;
    return {
      files: [{path: filePath, content: toYamlDocument(eventObj)}],
      primaryFile: filePath,
    };
  }

  if (params.kind === 'group') {
    const idCheck = validateEntityId(params.id, ctx.existingGroupIds, '角色组');
    if (!idCheck.ok) throw new Error(idCheck.error);
    const id = idCheck.id;
    const displayName = params.displayName?.trim() || id;
    const rolePack = params.rolePack?.trim() || ctx.rolePacks[0];
    const roleCategory = params.roleCategory?.trim() || ctx.roleCategories[0];
    const stageName = (params.stageName?.trim() || '初期').replace(/[./\\\s]/gu, '') || '初期';
    const profileId = `${id}·${stageName}`;

    const groupObj: Record<string, unknown> = {
      显示名: displayName,
      角色包: rolePack,
      分类: roleCategory,
      默认启用: true,
      初始化方式: '出场自动',
      ...(params.initialLocation?.trim() ? {初始所在: params.initialLocation.trim()} : {}),
      档案: [
        {
          档案ID: profileId,
          默认: true,
        },
      ],
    };

    const basicObj: Record<string, unknown> = {
      姓名: displayName,
      性别: '待补充',
      种族: '凡人',
      出身: '出身来历待补充。',
      稳定体貌: {
        体型: '身形匀称。',
        特征: ['眉目清朗'],
      },
      能力特征: {
        特征: [],
        技能补充: [],
      },
    };

    const impressionObj: Record<string, unknown> = {
      核心身份: ['初登场人物'],
      行为准则: [
        '遇事先观局势再作决断。',
        '言行有度，不轻许诺。',
      ],
      价值优先: ['守信重诺', '护持所重之人'],
      表达规律: {
        自称与称呼: '自称「我」。',
        句式: ['言简意赅，直陈其意。'],
      },
      通用反应: [
        {遇陌生人询问: '先礼后兵，观察来意再作回应。'},
        {遇突发变故: '稳住心神，先查明现场情势。'},
      ],
      表现禁区: ['不作前后矛盾的失态之举。'],
    };

    // 补充项目 设定/文本规范.yaml 中声明的必填档案追加字段
    const extraBasic = decl.文本规范?.档案追加字段?.基本信息;
    if (isPlainRecord(extraBasic)) {
      for (const [k, s] of Object.entries(extraBasic)) {
        if (isPlainRecord(s) && s.必填 && !(k in basicObj)) {
          basicObj[k] = buildSampleValueForSchema(s, snapshot);
        }
      }
    }
    const extraImpression = decl.文本规范?.档案追加字段?.角色印象;
    if (isPlainRecord(extraImpression)) {
      for (const [k, s] of Object.entries(extraImpression)) {
        if (isPlainRecord(s) && s.必填 && !(k in impressionObj)) {
          impressionObj[k] = buildSampleValueForSchema(s, snapshot);
        }
      }
    }

    const groupPath = `世界书/角色/${id}/角色组.yaml`;
    const basicPath = `世界书/角色/${id}/基本信息.txt`;
    const impressionPath = `世界书/角色/${id}/档案/${profileId}/角色印象.txt`;

    return {
      files: [
        {path: groupPath, content: toYamlDocument(groupObj)},
        {path: basicPath, content: toYamlDocument(basicObj)},
        {path: impressionPath, content: toYamlDocument(impressionObj)},
      ],
      primaryFile: groupPath,
    };
  }

  if (params.kind === 'entry') {
    const library = params.library?.trim();
    if (!library) throw new Error('请选择条目库');
    const existingIds = ctx.existingEntryIdsByLibrary[library] ?? new Set<string>();
    const declaredLibs = isPlainRecord(decl.条目库) ? decl.条目库 : {};
    const schema = isPlainRecord(declaredLibs[library]) ? declaredLibs[library] : {};
    const fields = isPlainRecord(schema.字段) ? schema.字段 : {};
    const libMeta = ctx.libraries.find(item => item.name === library);

    const overrides = params.fieldValues ?? {};
    const entryObj: Record<string, unknown> = {};

    // 1. 先确定类型（若是按上下级且声明了上级类型，根路径必须使用上级类型为 [] 的根类型）
    if (isPlainRecord(fields.类型)) {
      const domain = resolveFieldDomain(fields.类型.取值, snapshot);
      const rootAllowed = libMeta?.rootAllowedTypes ?? [];
      let chosenType = overrides.类型?.trim() || '';
      if (!chosenType) {
        if (schema.分法 !== '按种类' && rootAllowed.length > 0) {
          chosenType = rootAllowed[0];
        } else {
          chosenType = domain[0] ?? '默认';
        }
      }
      entryObj.类型 = chosenType;
    }

    // 2. 技能库：优先匹配第一条 技能可用 规则，确保通过 技能.可用规则 校验
    if (library === '技能' && Array.isArray(decl.能力?.技能可用) && decl.能力.技能可用.length > 0) {
      const firstRule = decl.能力.技能可用.find(isPlainRecord);
      if (firstRule) {
        if (isPlainRecord(firstRule.适用)) {
          for (const [k, v] of Object.entries(firstRule.适用)) {
            if (!(k in entryObj) && !overrides[k]) {
              entryObj[k] = v;
            }
          }
        }
        const dim = isPlainRecord(decl.能力?.维度) ? decl.能力.维度[firstRule.维度] : null;
        if (firstRule.规则 === '等级门槛' && isPlainRecord(dim)) {
          if (typeof firstRule.键字段 === 'string' && !overrides[firstRule.键字段]) {
            const keys = firstRule.键组 && isPlainRecord(dim.键) && Array.isArray(dim.键[firstRule.键组])
              ? dim.键[firstRule.键组]
              : resolveDimensionKeys(dim);
            if (keys.length > 0) entryObj[firstRule.键字段] = keys[0];
          }
          if (typeof firstRule.等级字段 === 'string' && !overrides[firstRule.等级字段]) {
            const ranks = isPlainRecord(decl.等级) && Array.isArray(decl.等级[dim.等级])
              ? decl.等级[dim.等级]
              : [];
            if (ranks.length > 0) entryObj[firstRule.等级字段] = ranks[0];
          }
        }
      }
    }

    // 3. 写入分级字段与用户指定字段
    const levels = Array.isArray(schema.分级)
      ? schema.分级.filter((f: unknown): f is string => typeof f === 'string' && f.length > 0)
      : [];
    for (const fieldName of levels) {
      const override = overrides[fieldName]?.trim();
      if (override) {
        entryObj[fieldName] = override;
      } else if (!(fieldName in entryObj)) {
        const domain = resolveFieldDomain(fields[fieldName]?.取值, snapshot);
        if (domain.length > 0) entryObj[fieldName] = domain[0];
      }
    }
    for (const [fieldName, val] of Object.entries(overrides)) {
      if (val && val.trim() && fieldName in fields) {
        entryObj[fieldName] = val.trim();
      }
    }

    // 4. 补齐所有必填字段（遵守 适用类型 约束）
    const entryType = typeof entryObj.类型 === 'string' ? entryObj.类型 : undefined;
    for (const [fieldName, rawFieldSchema] of Object.entries(fields)) {
      if (!isPlainRecord(rawFieldSchema)) continue;
      if (fieldName in entryObj) continue;
      if (!rawFieldSchema.必填) continue;
      if (
        Array.isArray(rawFieldSchema.适用类型) &&
        (!entryType || !rawFieldSchema.适用类型.includes(entryType))
      ) {
        continue;
      }
      const sample = buildSampleValueForSchema(rawFieldSchema, snapshot);
      if (sample !== undefined) entryObj[fieldName] = sample;
    }

    // 5. ID 校验与前缀字段规则适配
    let effectiveId = params.id;
    const prefixField = libMeta?.prefixField;
    if (prefixField && typeof entryObj[prefixField] === 'string' && entryObj[prefixField]) {
      const prefix = `${entryObj[prefixField]}·`;
      if (!effectiveId.startsWith(prefix)) {
        effectiveId = `${prefix}${effectiveId}`;
      }
    }
    const idCheck = validateEntityId(effectiveId, existingIds, library);
    if (!idCheck.ok) throw new Error(idCheck.error);
    effectiveId = idCheck.id;

    // 6. 组装有序字段：`<库名>ID` 置顶
    const finalObj: Record<string, unknown> = {
      [`${library}ID`]: effectiveId,
      ...entryObj,
    };

    const dirSegments: string[] = ['世界书', library];
    if (schema.分法 === '按种类') {
      for (const fieldName of levels) {
        const seg = finalObj[fieldName];
        if (typeof seg === 'string' && seg) dirSegments.push(seg);
      }
    }
    const filePath = `${dirSegments.join('/')}/${effectiveId}.txt`;
    return {
      files: [{path: filePath, content: toYamlDocument(finalObj)}],
      primaryFile: filePath,
    };
  }

  // kind === 'chain'
  const idCheck = validateEntityId(params.id, ctx.existingChainIds, '事件串');
  if (!idCheck.ok) throw new Error(idCheck.error);
  const id = idCheck.id;
  const eventIds =
    params.eventIds && params.eventIds.length > 0
      ? [...new Set(params.eventIds)]
      : ctx.unassignedEvents.length > 0
        ? [ctx.unassignedEvents[0].id]
        : [];
  if (eventIds.length === 0) {
    throw new Error('事件串至少需要包含 1 个尚未归属其他事件串的事件，请先新建事件或选择可用事件');
  }
  const chainObj: Record<string, unknown> = {
    概述: params.summary?.trim() || '事件串主线梗概待补充。',
    事件: eventIds,
    结局: [{事件ID: eventIds[eventIds.length - 1]}],
  };
  const filePath = `世界书/历史/事件串/${id}.yaml`;
  return {
    files: [{path: filePath, content: toYamlDocument(chainObj)}],
    primaryFile: filePath,
  };
}

/**
 * 路径重命名后同步中区已打开标签路径、标题与活动标签 ID，返回需清理的旧缓存路径。
 */
export function computeTabsAfterPathRename(
  currentTabs: ReadonlyArray<StudioTab>,
  activeTabId: string,
  fromPath: string,
  toPath: string,
): {
  nextTabs: StudioTab[];
  nextActiveTabId: string;
  removedCachePaths: string[];
} {
  const fromPrefix = `${fromPath}/`;
  const removedCachePaths: string[] = [];
  let nextActiveTabId = activeTabId;

  const nextTabs = currentTabs.map(tab => {
    if (tab.kind !== 'file') return tab;
    let nextPath: string | null = null;
    if (tab.path === fromPath) {
      nextPath = toPath;
    } else if (tab.path.startsWith(fromPrefix)) {
      nextPath = `${toPath}${tab.path.slice(fromPath.length)}`;
    }
    if (!nextPath) return tab;
    removedCachePaths.push(tab.path);
    const nextId = `file:${nextPath}`;
    if (activeTabId === tab.id) {
      nextActiveTabId = nextId;
    }
    return {
      ...tab,
      id: nextId,
      path: nextPath,
      title: nextPath.split('/').at(-1) ?? nextPath,
    };
  });

  return {nextTabs, nextActiveTabId, removedCachePaths};
}

/**
 * 路径删除后关闭中区受影响的已打开标签并计算回退活动标签 ID。
 */
export function computeTabsAfterPathDelete(
  currentTabs: ReadonlyArray<StudioTab>,
  activeTabId: string,
  deletedPaths: ReadonlyArray<string>,
): {
  nextTabs: StudioTab[];
  nextActiveTabId: string;
  removedPaths: string[];
} {
  const deletedSet = new Set(deletedPaths);
  const removedPaths: string[] = [];
  const activeIdx = currentTabs.findIndex(t => t.id === activeTabId);

  const nextTabs = currentTabs.filter(tab => {
    if (tab.kind !== 'file') return true;
    if (deletedSet.has(tab.path)) {
      removedPaths.push(tab.path);
      return false;
    }
    return true;
  });

  let nextActiveTabId = activeTabId;
  if (activeTabId && !nextTabs.some(t => t.id === activeTabId)) {
    const fallbackIdx =
      activeIdx >= 0 ? Math.max(0, Math.min(activeIdx - 1, nextTabs.length - 1)) : 0;
    nextActiveTabId = nextTabs[fallbackIdx]?.id ?? nextTabs[0]?.id ?? '';
  }

  return {nextTabs, nextActiveTabId, removedPaths};
}
