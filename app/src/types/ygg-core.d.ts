// 根仓只读 ESM 核心模块的类型声明，仅用于 app/ TypeScript 类型检查，不修改根仓源码。
declare module '*/checker/index.mjs' {
  export function checkWorldbook(
    worldbookRoot: string,
    options?: {sampling?: boolean; fs?: unknown; path?: unknown},
  ): Promise<{
    errors: Array<{级别: '错误'; 规则: string; 文件: string; 说明: string}>;
    hints: Array<{级别: '提示'; 规则: string; 文件: string; 说明: string}>;
    summary?: Record<string, number> | null;
  }>;
}

declare module '*/core/what-if.mjs' {
  export function whatIf(catalog: unknown, decl: unknown, options?: Record<string, unknown>): any;
}

declare module '*/core/context-preview.mjs' {
  export class ContextError extends Error {
    code: string;
  }
  export function previewContext(worldbookRoot: string, options?: Record<string, unknown>): Promise<any>;
}

declare module '*/core/tree-export.mjs' {
  export function exportEventTreeMarkdown(
    catalog: unknown,
    decl: unknown,
    options?: Record<string, unknown>,
  ): string;
}

declare module '*/core/format.mjs' {
  export function formatYamlText(
    content: string,
    options?: {kind?: unknown; libraries?: Record<string, unknown>},
  ): {text: string; changed: boolean};
  export function recognizeWorldbookFile(relative: string, libraries?: Record<string, unknown>): unknown;
}

declare module '*/core/yaml.mjs' {
  export function parseYaml(text: string): any;
  export function stringifyYaml(value: unknown, options?: Record<string, unknown>): string;
}

declare module '*/core/utils.mjs' {
  export function codepointCompare(left: string, right: string): number;
  export function isMap(value: unknown): value is Record<string, any>;
  export function isText(value: unknown): value is string;
  export function list<T = any>(value: unknown): T[];
}

declare module '*/core/catalog.mjs' {
  export function compileWorldbook(
    root: string,
    options?: {fs?: unknown; path?: unknown},
  ): Promise<{raw: any; decl: any; catalog: any; issues: any[]}>;
}

declare module '*/core/protocol.mjs' {
  export function createProtocol(input: {catalog: any; decl: any}): any;
  export function seal(protocol: any, config: any): any;
}

declare module '*/core/commands.mjs' {
  export function applyCommands(protocol: any, state: any, commands: any[]): {state: any; 失败: any[]};
}

declare module '*/view/data.mjs' {
  export function digest(text: string): string;
  export function impactOf(catalog: any, eventId: string): string[];
  export function loadProject(root: string, options?: {fs?: unknown; path?: unknown}): Promise<any>;
  export function loadViewData(root: string, options?: {fs?: unknown; path?: unknown}): Promise<any>;
}

declare module '*/adapter/manifest.mjs' {
  export const HASH_ALGORITHM: string;
  export const RECORD_FORMAT: number;
  export const RUNTIME_ROOT: string;
  export const PROGRAM_TEMPLATES: string[];
  export function sha256(bytes: Uint8Array | string): string;
  export function normalizeSourcePath(value: string, label?: string): string;
  export function virtualPath(value: string): string;
  export function normalizeVirtualPath(value: string, label?: string): string;
  export function digestEntries(entries: Array<{路径: string; SHA256: string}>): string;
  export function createManifest(input: {
    cardId: string;
    cardVersion: string;
    programVersion: string;
    worldbook: Array<{路径: string; 长度: number; SHA256: string; text?: string}>;
    program: Array<{路径: string; 长度: number; SHA256: string; text?: string}>;
    compatible?: string[];
  }): any;
}

declare module '*/adapter/opening.mjs' {
  export function adaptOpeningCommands(
    commands: any[],
    player: any,
    options?: {enabledGroups?: Record<string, boolean>; optionalPresent?: string[]},
  ): any[];
}

declare module '*/adapter/themes.mjs' {
  export const MAX_THEME_CSS_BYTES: number;
  export const BUILTIN_THEME_IDS: readonly string[];
  export function validateThemeEntry(
    raw: Record<string, unknown>,
    options?: {existingIds?: Set<string>},
  ): {
    id: string;
    name: string;
    description: string;
    default?: boolean;
    base: string;
    tokens: Record<string, string>;
    layout: Record<string, unknown>;
    css: string;
  };
}

declare module '*/adapter/unpack.mjs' {
  export class UnpackError extends Error {
    code: string;
  }
  export function inspectCard(
    cardPath: string,
    options?: {fs?: unknown},
  ): Promise<{
    source: string;
    format: string;
    chunk: string | null;
    chunkType: string | null;
    chunksFound: string[];
    pngBuffer: Uint8Array | null;
    card: any;
    bundle: any;
    manifest: any;
    cardInfo: {
      名称: string;
      卡ID: string;
      卡版本: string;
      程序版本: string;
      世界书哈希: string;
      程序指纹?: string;
      主题数: number;
    };
  }>;
  export function createCardMemFs(files: Record<string, string>): {fs: any; path: any};
  export function buildFaceYaml(card: any, bundle: any): string;
}

declare module 'esbuild-wasm/esm/browser.js' {
  export * from 'esbuild-wasm';
}
