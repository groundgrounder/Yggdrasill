export type HostKind = 'http' | 'tauri' | 'web' | 'dsh';

export interface HostCapabilities {
  hostKind: HostKind;
  canWrite: boolean;
  canWatch: boolean;
  canSnapshot: boolean;
  canTerminal: boolean;
  canPack: boolean;
  canUnpack: boolean;
  canPickDirectory: boolean;
  canCreateProject?: boolean;
  canSyncAuthorKit?: boolean;
  canResetDemo?: boolean;
  desktopDownloadUrl?: string;
}

export type WorkspaceMode = 'directory' | 'card';

export interface CardInfo {
  名称: string;
  卡ID: string;
  卡版本: string;
  程序版本: string;
  世界书哈希: string;
  程序指纹?: string;
  主题数: number;
}

export interface WorkspaceSummary {
  files: number;
  groups: number;
  profiles: number;
  entries: number;
  events: number;
  chains: number;
  errors: number;
  hints: number;
}

export interface WorkspaceInfo {
  mode: WorkspaceMode;
  projectName: string;
  rootPath: string;
  worldbookPath: string;
  readonly: boolean;
  readonlyReason?: string | null;
  hasFace: boolean;
  hasAppearance: boolean;
  hasSettings: boolean;
  cardInfo?: CardInfo | null;
  storageKind?: 'sandbox' | 'local-directory';
  summary: WorkspaceSummary;
}

export type SemanticGroupName =
  | '设定'
  | '角色'
  | '条目'
  | '事件串'
  | '事件'
  | '开局与世界线'
  | '卡面与外观'
  | '其他'
  | '世界树文档';

export interface SemanticItem {
  id: string;
  label: string;
  path?: string | null;
  kind: 'group' | 'folder' | 'file';
  badge?: string;
  children?: SemanticItem[];
}

export interface SemanticGroup {
  name: SemanticGroupName;
  count: number;
  items: SemanticItem[];
}

export interface DirectoryNode {
  name: string;
  path: string;
  kind: 'directory' | 'file';
  children?: DirectoryNode[];
}

export interface FileEntry {
  path: string;
  name: string;
  group: SemanticGroupName;
  size: number;
  readonly: boolean;
}

export interface FileTreeResult {
  semantic: SemanticGroup[];
  tree: DirectoryNode[];
  files: FileEntry[];
}

export interface FileContent {
  path: string;
  content: string;
  sha256: string;
  readonly: boolean;
}

export interface CheckIssue {
  级别: '错误' | '提示';
  规则: string;
  文件: string;
  项目路径?: string | null;
  说明: string;
  行号?: number | null;
}

export interface CheckResult {
  passed: boolean;
  errors: number;
  hints: number;
  summary: Record<string, number> | null;
  issues: CheckIssue[];
}

export interface WriteFileResult {
  path: string;
  sha256: string;
  check: CheckResult;
}

export interface FormatYamlResult {
  text: string;
  changed: boolean;
}

export interface SearchMatch {
  path: string;
  line: number;
  column: number;
  preview: string;
}

export interface SearchResult {
  query: string;
  truncated: boolean;
  totalMatches: number;
  matches: SearchMatch[];
}

export interface ViewEventTime {
  最早: string | null;
  最晚: string | null;
  start: number | null;
  end: number | null;
  startYear: number | null;
  endYear: number | null;
}

export interface ViewEventBranch {
  分支ID: string | null;
  门槛: unknown;
  分支条件: string;
  分支结果: string;
  变化: Array<{路径?: string; 操作?: string; 值?: unknown}>;
  默认: boolean;
}

export interface ViewEventPosition {
  角色组ID: string | null;
  文件: string;
  原文: string | null;
  内容: Record<string, unknown> | null;
  revision: string;
}

export interface ViewEventItem {
  事件ID: string;
  文件: string;
  原文: string;
  revision: string;
  事件标题: string;
  事件概要: string;
  主类型: string | null;
  标签: string[];
  事件结果: string[];
  影响范围: string;
  触发时间: ViewEventTime;
  地点: string[];
  确认策略: string | null;
  核心参与者: string[];
  门槛: unknown;
  叙事条件: unknown;
  默认分支: string | null;
  分支: ViewEventBranch[];
  角色位置: ViewEventPosition[];
  关联事件: string[];
  事件串: string[];
  相关角色组: string[];
  结构: {
    状态: string;
    可达: boolean;
    分支: Array<{分支ID: string | null; 可达: boolean}>;
    异常: CheckIssue[];
  };
  分类完整: boolean;
}

export interface ViewChainItem {
  事件串ID: string;
  文件: string;
  概述: string;
  事件: string[];
  结局: Array<{事件ID: string | null; 分支ID: string | null}>;
  结构: {
    起点: string[];
    结局可达: string[];
    孤立成员: string[];
  };
}

export interface ViewGroupVersion {
  版本ID: string;
  显示名: string;
  别名: string[];
  简介: string | null;
}

export interface ViewGroupProfile {
  档案ID: string;
  目录: string;
  文件: string;
  适用版本: string[];
  默认: boolean;
  前置档案: string | null;
  生效条件: unknown;
  初始能力: Record<string, unknown> | null;
  有效初始能力?: Record<string, unknown> | null;
  继承初始能力?: boolean;
  初始装备: Array<Record<string, unknown>> | null;
  基本信息增量?: boolean;
  有效基本信息?: Record<string, unknown> | null;
  有效基本信息文本?: string | null;
  文档: Record<string, {原文: string; 文件: string}>;
}

export interface ViewGroupChange {
  事件ID: string;
  事件标题: string;
  文件: string;
  分支ID: string;
  默认分支: string | null;
  序号: number;
  路径: string;
  操作: string | null;
  值: unknown;
}

export interface ViewGroupItem {
  角色组ID: string;
  文件: string;
  显示名: string;
  别名: string[];
  角色包: string | null;
  分类: string | null;
  默认启用: boolean;
  默认版本: string;
  初始化方式: string | null;
  初始所在: string | null;
  组级模式?: boolean;
  组级基本信息?: {原文: string; 文件: string} | null;
  版本: ViewGroupVersion[];
  档案: ViewGroupProfile[];
  事件变化: ViewGroupChange[];
  暂存: unknown[];
  档案文件: number;
}

export interface ViewRelationItem {
  from: string;
  to: string;
  来源: string;
  目标: string;
  种类: string;
  极性: string | null;
  字段: string;
  文件: string;
}

export interface QuoteStats {
  总计: {
    事件总数: number;
    有角色位置事件数: number;
    角色位置总数: number;
    有台词角色位置数: number;
    缺台词角色位置数: number;
    候选台词总数: number;
    原台词数: number;
    作者台词数: number;
    原台词占比: number;
    有事件级出处事件数: number;
    台词记录总数: number;
  };
  按角色组: Array<{
    角色组ID: string;
    显示名: string;
    角色位置数: number;
    有台词角色位置数: number;
    候选台词总数: number;
    原台词数: number;
    作者台词数: number;
    原台词占比: number;
  }>;
  按事件: Array<{
    事件ID: string;
    事件标题: string;
    有事件级出处: boolean;
    角色位置数: number;
    有台词角色位置数: number;
    候选台词总数: number;
    原台词数: number;
    作者台词数: number;
  }>;
}

export interface ViewOpeningPlan {
  方案ID: string;
  文件: string;
  概述: string;
  开局时间: string | null;
  角色组: Record<string, unknown> | null;
  历史选择: Record<string, unknown> | null;
}

export interface ViewSnapshot {
  元数据: {
    世界书: string;
    项目根: string;
    日历: Record<string, unknown> | null;
    日历错误: string | null;
    运行参数: {来源: string; 值: Record<string, unknown>; 错误: string | null};
    检查: {
      模式: string;
      通过: boolean;
      错误: number;
      提示: number;
      摘要: Record<string, number> | null;
      错误列表: CheckIssue[];
      提示列表: CheckIssue[];
    };
    计数: {
      事件: number;
      事件串: number;
      角色组: number;
      档案: number;
      条目: number;
      文件: number;
    };
    数据异常: CheckIssue[];
    引用异常: CheckIssue[];
    暂存: {文件: string | null; 数量: number; 异常: CheckIssue[]};
  };
  事件: ViewEventItem[];
  事件串: ViewChainItem[];
  角色组: ViewGroupItem[];
  关系: ViewRelationItem[];
  台词统计: QuoteStats;
  声明: Record<string, unknown>;
  开局: {
    选项: {文件: string; 内容: unknown} | null;
    方案: ViewOpeningPlan[];
  };
  分类: {
    主类型: string[];
    世界事件: string | null;
    标签: string[];
    事件结果: string[];
  };
  条目库: Record<string, {数量: number; 标识: string[]}>;
  暂存: unknown[];
}

export type RelationCategory = 'upstream' | 'downstream' | 'exclusion' | 'association';

export interface LocalRelationNode {
  id: string;
  title: string;
  file: string;
  mainType: string | null;
  reachable: boolean;
  timeStart: string | null;
  timeEnd: string | null;
  distance: number;
  role: 'center' | RelationCategory;
}

export interface LocalRelationEdge {
  from: string;
  to: string;
  kind: string;
  polarity: string | null;
  field: string;
  category: RelationCategory;
}

export interface LocalRelationsResult {
  eventId: string;
  depth: number;
  center: LocalRelationNode;
  nodes: LocalRelationNode[];
  edges: LocalRelationEdge[];
  upstream: LocalRelationNode[];
  downstream: LocalRelationNode[];
  exclusions: LocalRelationNode[];
  associations: LocalRelationNode[];
  impactDownstream: string[];
}

export interface WhatIfParams {
  方案?: string | null;
  世界线?: string | null;
  排除?: string[];
  分支?: Array<{事件ID: string; 分支ID: string}>;
  停用角色组?: string[];
}

export interface WhatIfResult {
  输入: {
    世界书: string | null;
    世界线?: string;
    时间轴末尾: string | null;
    方案: string | null;
    排除: string[];
    分支: Array<{事件ID: string; 分支ID: string}>;
    停用角色组: string[];
  };
  没发生: string[];
  新发生: string[];
  分支不同: Array<{事件ID: string; 默认分支: string; if分支: string}>;
  停住的事件串: string[];
  影响面: Array<{事件ID: string; 下游: string[]; 引用位置: unknown[]}>;
  异常: CheckIssue[];
}

export interface ContextPreviewParams {
  开局?: string;
  方案?: string | null;
  世界线?: string | null;
  地点?: string;
  场景?: string;
  在场?: string[];
  消息?: string[];
  自动初始化?: boolean;
  raw?: boolean;
}

export interface ContextPreviewResult {
  输入: {
    世界书: string;
    世界线?: string;
    开局: string | null;
    方案: string | null;
    地点: string | null;
    场景: string | null;
    在场: string[];
    模拟初始化: string[];
    消息: string[];
    运行参数来源: string;
  };
  汇总: {
    总字符: number;
    分块字符: Record<string, number>;
  };
  预算: {
    经历: {已用条数: number; 条数上限: number; 已用字符: number; 字符上限: number};
    候选: {已用条数: number; 条数上限: number; 已用字符: number; 字符上限: number};
    条目: Record<string, {已用字符: number; 预算上限: number}>;
    在场角色: {
      已用人数: number;
      完整人数: number;
      完整人数上限: number;
      已用字符: number;
      字符上限: number;
    };
  };
  审计: {
    经历: {选入: unknown[]; 略过: unknown[]; 字符: number; 预算: unknown};
    候选: {选入: unknown[]; 略过: unknown[]; 字符: number; 预算: unknown};
    条目: Record<string, {选入: unknown[]; 略过: unknown[]; 字符: number; 预算: number}>;
    提及: unknown;
    在场角色: {选入: unknown[]; 略过: unknown[]; 字符: number; 预算: unknown};
    异常: unknown[];
  };
  正文: string | null;
}

export interface InspectedTheme {
  id: string;
  name: string;
  description: string;
  source: 'card' | 'builtin';
  default: boolean;
  base: string;
  tokens: Record<string, string>;
  layout: Record<string, unknown>;
  css: string;
  cssBytes: number;
  yamlFile?: string | null;
  cssFile?: string | null;
}

export interface ThemeInspectionResult {
  hasAppearance: boolean;
  ok: boolean;
  themes: InspectedTheme[];
  errors: string[];
  warnings: string[];
}

export interface PackCardOptions {
  compatible?: string[];
  outputPath?: string;
  coverPngBase64?: string;
  coverPngBytes?: Uint8Array;
  useLoadedCardCover?: boolean;
}

export interface CardFingerprintInspection {
  cardName: string;
  cardId: string;
  cardVersion: string;
  programVersion: string;
  programFingerprint: string;
  compatible: string[];
  sourceName?: string;
}

export interface LoadedCardCoverInfo {
  name: string;
  base64: string;
  bytes: number;
}

export interface BatchCreateFilesResult {
  written: string[];
  check: CheckResult;
}

export interface RenamePathResult {
  ok: boolean;
  from: string;
  to: string;
  check: CheckResult;
}

export interface DeletePathResult {
  ok: boolean;
  deletedPaths: string[];
  check: CheckResult;
}

export interface FormatWorldbookSummary {
  mode: 'check' | 'write';
  totalFiles: number;
  changedFiles: string[];
  writtenFiles: string[];
  errors: Array<{file: string; message: string}>;
  snapshotId?: string | null;
  check?: CheckResult;
}

export interface MigrateWorldbookSummary {
  mode: 'dry-run' | 'write';
  multiOnly: boolean;
  totalGroups: number;
  migratedGroups: number;
  skippedGroups: number;
  changes: Array<{op: '新增' | '改写' | '删除'; file: string}>;
  groups: Array<{
    groupId: string;
    status: string;
    reason: string;
    profileCount: number;
  }>;
  snapshotId?: string | null;
  check?: CheckResult;
}

export interface PackManifest {
  卡ID: string;
  卡版本: string;
  程序版本: string;
  世界书哈希: string;
  程序指纹: string;
  兼容程序: string[];
  [key: string]: unknown;
}

export interface PackCardResult {
  ok: boolean;
  outputPath: string;
  bytes?: number;
  manifest: PackManifest;
  scriptChars: number;
  worldbookFiles: number;
  programFiles: number;
}

export interface UnpackCardParams {
  cardPath: string;
  outputDir: string;
  force?: boolean;
}

export interface UnpackCardResult {
  ok: boolean;
  outputDir: string;
  format: string;
  cardInfo: CardInfo;
  worldbookFiles: number;
  hasSettings: boolean;
  themeCount: number;
  hasCover: boolean;
  worldbookHash: string;
  writtenFiles: string[];
}

export interface SnapshotMeta {
  id: string;
  label: string;
  createdAt: string;
  fileCount: number;
}

export interface DiffLine {
  type: ' ' | '+' | '-';
  text: string;
  oldLine?: number | null;
  newLine?: number | null;
}

export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface FileDiffChange {
  path: string;
  status: 'added' | 'modified' | 'deleted';
  before?: string;
  after?: string;
  beforeSha256?: string | null;
  afterSha256?: string | null;
  hunks: DiffHunk[];
}

export interface SessionDiffResult {
  snapshotId: string | null;
  label?: string | null;
  createdAt?: string | null;
  changes: FileDiffChange[];
}

export interface RollbackFileResult {
  ok: boolean;
  snapshotId: string;
  path: string;
  action: 'deleted' | 'restored' | 'unchanged';
  check: CheckResult;
}

export interface RollbackAllResult {
  ok: boolean;
  snapshotId: string;
  restored: string[];
  deleted: string[];
  check: CheckResult;
}

export interface TerminalSession {
  id: string;
}

export interface RecentWorkspaceItem {
  path: string;
  name: string;
  mode: WorkspaceMode;
  openedAt: string;
}

export interface TerminalProfile {
  id: string;
  name: string;
  command: string;
  args: string[];
  env?: Record<string, string>;
  cwd?: string;
  builtin?: boolean;
}

export interface PickPathOptions {
  kind: 'open-directory' | 'open-card' | 'save-card' | 'save-card-png';
  defaultPath?: string;
}

export interface CalendarConfig {
  prefix: string;
  yearDigits: number;
  months: number;
  daysPerMonth: number;
}

export interface CreateProjectParams {
  projectDir: string;
  calendar?: Partial<CalendarConfig>;
  force?: boolean;
}

export interface CreateProjectResult {
  projectDir: string;
  worldbookDir: string;
  calendar: CalendarConfig;
  createdDirs: string[];
  writtenFiles: string[];
  summary: string;
}

export type AuthorKitSyncMode = 'online' | 'bundled' | 'online_with_fallback';

export interface AuthorKitManifest {
  source: 'online' | 'bundled';
  version: string;
  syncedAt: string;
  skillCount: number;
  skillFileCount: number;
  docCount: number;
  syncClaudeSkills: boolean;
  managedSkillEntries: string[];
  managedDocFiles: string[];
}

export interface AuthorKitStatus {
  hasWorkspace: boolean;
  projectRoot: string | null;
  bundledVersion: string;
  bundledBuiltDate: string;
  bundledSkillCount: number;
  bundledSkillFileCount: number;
  bundledDocCount: number;
  installed: AuthorKitManifest | null;
}

export interface SyncAuthorKitParams {
  mode: AuthorKitSyncMode;
  syncClaudeSkills?: boolean;
}

export interface SyncAuthorKitResult {
  ok: boolean;
  source: 'online' | 'bundled';
  version: string;
  syncedAt: string;
  skillCount: number;
  skillFileCount: number;
  docCount: number;
  syncClaudeSkills: boolean;
  targetPaths: string[];
  fallbackUsed: boolean;
  onlineError?: string | null;
  manifest: AuthorKitManifest;
}

export interface StudioTerminalBridge {
  spawn(options?: {
    cols?: number;
    rows?: number;
    command?: string;
    args?: string[];
    cwd?: string;
    profileId?: string;
  }): Promise<TerminalSession>;
  write(sessionId: string, data: string): Promise<void>;
  resize(sessionId: string, cols: number, rows: number): Promise<void>;
  kill(sessionId: string): Promise<void>;
  onData(sessionId: string, handler: (data: string) => void): () => void;
  onExit(sessionId: string, handler: (code: number) => void): () => void;
  listProfiles?(): Promise<TerminalProfile[]>;
  saveProfiles?(profiles: TerminalProfile[]): Promise<TerminalProfile[]>;
}

export class StudioBridgeError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status = 500, code?: string) {
    super(message);
    this.name = 'StudioBridgeError';
    this.status = status;
    this.code = code;
  }
}

export interface StudioBridge {
  // 1. 宿主能力声明
  capabilities(): Promise<HostCapabilities>;

  // 2. 工作区与文件操作
  getWorkspace(): Promise<WorkspaceInfo | null>;
  pickWorkspace?(mode: WorkspaceMode): Promise<WorkspaceInfo | null>;
  openWorkspacePath?(path: string, mode?: WorkspaceMode): Promise<WorkspaceInfo>;
  openCardFileDirect?(): Promise<WorkspaceInfo | null>;
  resetDemoWorkspace?(): Promise<WorkspaceInfo>;
  listRecentWorkspaces?(): Promise<RecentWorkspaceItem[]>;
  pickPath?(options: PickPathOptions): Promise<string | null>;
  listFiles(): Promise<FileTreeResult>;
  readFile(relPath: string): Promise<FileContent>;
  writeFile(relPath: string, content: string, expectedSha256?: string): Promise<WriteFileResult>;
  createFile?(relPath: string, content: string): Promise<WriteFileResult>;
  createFiles?(files: Array<{path: string; content: string}>): Promise<BatchCreateFilesResult>;
  renamePath?(fromRelPath: string, toRelPath: string): Promise<RenamePathResult>;
  deletePath?(relPath: string): Promise<DeletePathResult>;
  formatYaml(content: string, relPath?: string): Promise<FormatYamlResult>;
  searchFiles(query: string): Promise<SearchResult>;

  // 3. 诊断、图谱与推演视图
  runCheck(): Promise<CheckResult>;
  getViewSnapshot(): Promise<ViewSnapshot>;
  getLocalRelations(eventId: string, depth?: number): Promise<LocalRelationsResult>;
  runWhatIf(params: WhatIfParams): Promise<WhatIfResult>;
  previewContext(params: ContextPreviewParams): Promise<ContextPreviewResult>;
  exportEventTreeMarkdown(): Promise<{markdown: string}>;
  inspectThemes(): Promise<ThemeInspectionResult>;

  // 4. 打包与解包
  packCard(options?: PackCardOptions): Promise<PackCardResult>;
  unpackCard(params: UnpackCardParams): Promise<UnpackCardResult>;
  inspectCardFingerprints?(cardPath?: string): Promise<CardFingerprintInspection | null>;
  getLoadedCardCover?(): Promise<LoadedCardCoverInfo | null>;

  // 4.5 新建项目与官方 Skill / 作者指南同步
  createProject?(params: CreateProjectParams): Promise<CreateProjectResult>;
  getAuthorKitStatus?(): Promise<AuthorKitStatus>;
  syncAuthorKit?(params: SyncAuthorKitParams): Promise<SyncAuthorKitResult>;

  // 4.6 全库规范工具（ygg format / ygg migrate）
  runFormatWorldbook?(options: {write: boolean; createSnapshotFirst?: boolean}): Promise<FormatWorldbookSummary>;
  runMigrateWorldbook?(options: {write: boolean; multiOnly?: boolean; createSnapshotFirst?: boolean}): Promise<MigrateWorldbookSummary>;

  // 5. 会话快照、改动审阅与安全回滚
  createSnapshot(label?: string): Promise<SnapshotMeta>;
  listSnapshots(): Promise<SnapshotMeta[]>;
  getSessionDiff(snapshotId?: string): Promise<SessionDiffResult>;
  rollbackFile(snapshotId: string, relPath: string): Promise<RollbackFileResult>;
  rollbackAll(snapshotId: string): Promise<RollbackAllResult>;

  // 6. 文件监听与终端扩展口（面向 M2 / M4）
  onFilesChanged?(handler: (paths: string[]) => void): () => void;
  terminal?: StudioTerminalBridge;
}
