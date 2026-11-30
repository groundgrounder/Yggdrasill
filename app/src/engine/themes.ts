// 纯内存外观主题采集与校验，零 node:fs 依赖，复用 adapter/themes.mjs 的 validateThemeEntry。
import {Buffer} from '../shims/buffer';
import {parseYaml} from '../../../core/yaml.mjs';
import {codepointCompare, isMap} from '../../../core/utils.mjs';
import {validateThemeEntry} from '../../../adapter/themes.mjs';
import type {InspectedTheme, ThemeInspectionResult} from '../../../studio-ui/src/bridge/types';

const KNOWN_THEME_KEYS = new Set([
  'id',
  'ID',
  'name',
  '名称',
  'description',
  '说明',
  '简介',
  'default',
  '默认',
  'base',
  '基座',
  '继承',
  'tokens',
  '令牌',
  'layout',
  '布局',
  '样式文件',
  'cssFile',
  'css',
  '样式',
]);

export interface MemoryThemeEntry {
  id: string;
  name: string;
  description: string;
  default: boolean;
  base: string;
  tokens: Record<string, string>;
  layout: Record<string, unknown>;
  css: string;
  cssBytes: number;
  yamlFile: string;
  cssFile: string | null;
}

export interface CollectThemesResult {
  hasAppearance: boolean;
  ok: boolean;
  themes: MemoryThemeEntry[];
  errors: string[];
  warnings: string[];
}

function loadThemeDirFromMap(
  dirPrefix: string,
  filesMap: ReadonlyMap<string, string>,
  existingIds: Set<string>,
  errors: string[],
  warnings: string[],
): MemoryThemeEntry | null {
  const yamlPath = `${dirPrefix}/主题.yaml`;
  const yamlText = filesMap.get(yamlPath);
  if (yamlText === undefined) return null;

  let raw: unknown;
  try {
    raw = parseYaml(yamlText);
  } catch (error) {
    errors.push(`解析主题配置失败（${yamlPath}）：${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
  if (!isMap(raw)) {
    errors.push(`主题配置须为 YAML 映射：${yamlPath}`);
    return null;
  }

  for (const key of Object.keys(raw)) {
    if (!KNOWN_THEME_KEYS.has(key)) {
      warnings.push(`主题配置 ${yamlPath} 含未知顶层键“${key}”（将被忽略）`);
    }
  }

  const cssFileName =
    typeof raw.样式文件 === 'string' && raw.样式文件.trim()
      ? raw.样式文件.trim()
      : typeof raw.cssFile === 'string' && raw.cssFile.trim()
        ? raw.cssFile.trim()
        : null;

  let fileCss = '';
  let cssFileUsed: string | null = null;
  if (cssFileName) {
    if (
      cssFileName.includes('/') ||
      cssFileName.includes('\\') ||
      cssFileName === '.' ||
      cssFileName === '..'
    ) {
      errors.push(`主题样式文件须位于同目录内（${yamlPath}）：${cssFileName}`);
      return null;
    }
    const candidatePath = `${dirPrefix}/${cssFileName}`;
    const cssText = filesMap.get(candidatePath);
    if (cssText === undefined) {
      errors.push(`主题指定的样式文件缺失：${candidatePath}`);
      return null;
    }
    fileCss = cssText;
    cssFileUsed = candidatePath;
  } else {
    for (const candidate of ['样式.css', 'theme.css']) {
      const candidatePath = `${dirPrefix}/${candidate}`;
      const cssText = filesMap.get(candidatePath);
      if (cssText !== undefined) {
        fileCss = cssText;
        cssFileUsed = candidatePath;
        break;
      }
    }
  }

  const inlineCss =
    typeof raw.css === 'string' ? raw.css : typeof raw.样式 === 'string' ? raw.样式 : '';
  const mergedCss = [fileCss, inlineCss].filter(Boolean).join('\n');
  const payload: Record<string, unknown> = {...raw};
  if (mergedCss) {
    payload.css = mergedCss;
    delete payload.样式;
  }

  try {
    const validated = validateThemeEntry(payload, {existingIds});
    existingIds.add(validated.id);
    return {
      id: validated.id,
      name: validated.name,
      description: validated.description ?? '',
      default: validated.default === true,
      base: validated.base ?? 'modern',
      tokens: validated.tokens ?? {},
      layout: validated.layout ?? {},
      css: validated.css ?? '',
      cssBytes: Buffer.byteLength(validated.css ?? '', 'utf8'),
      yamlFile: yamlPath,
      cssFile: cssFileUsed,
    };
  } catch (error) {
    errors.push(
      `外观主题校验失败（${yamlPath}）：${error instanceof Error ? error.message : String(error)}`,
    );
    return null;
  }
}

export function collectThemesFromFilesMap(
  filesMap: ReadonlyMap<string, string>,
  hasAppearanceHint = false,
): CollectThemesResult {
  const appearanceFiles = [...filesMap.keys()]
    .filter(p => p.startsWith('外观/'))
    .sort(codepointCompare);

  const hasAppearance = hasAppearanceHint || appearanceFiles.length > 0;
  if (!hasAppearance) {
    return {hasAppearance: false, ok: true, themes: [], errors: [], warnings: []};
  }

  const existingIds = new Set<string>();
  const themes: MemoryThemeEntry[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];

  const rootTheme = loadThemeDirFromMap('外观', filesMap, existingIds, errors, warnings);
  if (rootTheme) themes.push(rootTheme);

  const subDirs = new Set<string>();
  for (const rel of appearanceFiles) {
    const rest = rel.slice('外观/'.length);
    const slash = rest.indexOf('/');
    if (slash > 0) {
      subDirs.add(rest.slice(0, slash));
    }
  }
  const sortedSubDirs = [...subDirs].sort(codepointCompare);
  for (const sub of sortedSubDirs) {
    const subTheme = loadThemeDirFromMap(`外观/${sub}`, filesMap, existingIds, errors, warnings);
    if (subTheme) themes.push(subTheme);
  }

  if (themes.length === 0 && errors.length === 0) {
    warnings.push('外观/ 目录存在但未检测到任何 主题.yaml 配置');
  }

  const defaultThemes = themes.filter(t => t.default);
  if (defaultThemes.length > 1) {
    warnings.push(
      `存在多个默认主题（${defaultThemes.map(t => t.id).join('、')}），运行时将以首个默认主题为准`,
    );
  }

  return {
    hasAppearance,
    ok: errors.length === 0,
    themes,
    errors,
    warnings,
  };
}

export function toThemeInspectionResult(result: CollectThemesResult): ThemeInspectionResult {
  const inspected: InspectedTheme[] = result.themes.map(theme => ({
    id: theme.id,
    name: theme.name,
    description: theme.description,
    source: 'card',
    default: theme.default,
    base: theme.base,
    tokens: theme.tokens,
    layout: theme.layout,
    css: theme.css,
    cssBytes: theme.cssBytes,
    yamlFile: theme.yamlFile,
    cssFile: theme.cssFile,
  }));
  return {
    hasAppearance: result.hasAppearance,
    ok: result.ok,
    themes: inspected,
    errors: result.errors,
    warnings: result.warnings,
  };
}
