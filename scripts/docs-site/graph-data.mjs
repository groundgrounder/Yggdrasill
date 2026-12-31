/**
 * Single-source-of-truth bilingual dataset compiler for the Yggdrasill docs site.
 * Reads all 55 checked site Markdown documents (28 zh + 28 en, sharing CHANGELOG.md,
 * excluding root README.md and README.zh-CN.md), static assets, client/skills-lock.json,
 * and CLI references, producing symmetric zh/en locales, 1:1 docPairs, workspace/routing
 * inspectors, command/skill matrices, and per-locale search metadata.
 */

import * as fs from 'node:fs/promises';
import path from 'node:path';
import {renderMarkdownDoc} from './markdown.mjs';

export const REPO_URL = 'https://github.com/groundgrounder/Yggdrasill';
export const SKILLS_REPO_URL = 'https://github.com/groundgrounder/yggdrasill-skills';

const SINGLE_DOC_FILES = [
  'CHANGELOG.md',
  'presets/README.md',
  'presets/README.zh-CN.md',
  'client/README.md',
  'client/README.zh-CN.md',
  'client/DESIGN.md',
  'client/DESIGN.en.md',
];

const EXTRA_REPO_FILES = [
  'LICENSE',
  'NOTICE',
  'presets/yggdrasill.json',
  'client/lib/l10n/copy-glossary.json',
];

const DOC_PAIR_TUPLES = [
  ['docs/README.md', 'docs/en/README.md'],
  ['docs/软件介绍.md', 'docs/en/overview.md'],
  ['docs/快速上手.md', 'docs/en/quickstart.md'],
  ['docs/创作指南.md', 'docs/en/creative-guide.md'],
  ['docs/外部接入.md', 'docs/en/integrations.md'],
  ['docs/作者指南.md', 'docs/en/authoring-guide.md'],
  ['docs/写作规范.md', 'docs/en/writing-style-rules.md'],
  ['docs/00-概述.md', 'docs/en/00-architecture.md'],
  ['docs/01-世界书.md', 'docs/en/01-worldbook.md'],
  ['docs/02-角色.md', 'docs/en/02-characters.md'],
  ['docs/03-事件.md', 'docs/en/03-events.md'],
  ['docs/04-协议.md', 'docs/en/04-protocol.md'],
  ['docs/05-路由.md', 'docs/en/05-routing.md'],
  ['docs/06-酒馆适配.md', 'docs/en/06-sillytavern-adapter.md'],
  ['docs/参考/世界书.md', 'docs/en/reference/worldbook.md'],
  ['docs/参考/角色.md', 'docs/en/reference/characters.md'],
  ['docs/参考/事件.md', 'docs/en/reference/events.md'],
  ['docs/参考/协议.md', 'docs/en/reference/protocol.md'],
  ['docs/参考/路由.md', 'docs/en/reference/routing.md'],
  ['docs/参考/小说.md', 'docs/en/reference/novel.md'],
  ['docs/参考/规范与扮演.md', 'docs/en/reference/guidelines-and-play.md'],
  ['docs/参考/检查规则.md', 'docs/en/reference/checker-rules.md'],
  ['docs/参考/命令.md', 'docs/en/reference/cli.md'],
  ['docs/术语.md', 'docs/en/glossary.md'],
  ['client/README.zh-CN.md', 'client/README.md'],
  ['client/DESIGN.md', 'client/DESIGN.en.md'],
  ['presets/README.zh-CN.md', 'presets/README.md'],
  ['CHANGELOG.md', 'CHANGELOG.md'],
];

export const DOC_PAIRS = Object.fromEntries(
  DOC_PAIR_TUPLES.flatMap(([zhId, enId]) => (zhId === enId ? [[zhId, enId]] : [[zhId, enId], [enId, zhId]])),
);

export const DOC_GROUPS = [
  {
    id: 'guide',
    code: '01',
    label: '入门指南',
    shortLabel: '入门',
    description: '文档总览、软件介绍、客户端安装与日常创作工作流',
    files: [
      'docs/README.md',
      'docs/软件介绍.md',
      'docs/快速上手.md',
      'docs/创作指南.md',
      'docs/外部接入.md',
    ],
  },
  {
    id: 'build',
    code: '02',
    label: '世界书构筑',
    shortLabel: '构筑',
    description: '分层建库流程、审树门禁与文本写作规范',
    files: [
      'docs/作者指南.md',
      'docs/写作规范.md',
    ],
  },
  {
    id: 'engine',
    code: '03',
    label: '引擎机制',
    shortLabel: '引擎',
    description: '世界书结构、角色档案、事件树、状态协议、单轮路由与酒馆适配',
    files: [
      'docs/00-概述.md',
      'docs/01-世界书.md',
      'docs/02-角色.md',
      'docs/03-事件.md',
      'docs/04-协议.md',
      'docs/05-路由.md',
      'docs/06-酒馆适配.md',
    ],
  },
  {
    id: 'reference',
    code: '04',
    label: '参考手册',
    shortLabel: '参考',
    description: '字段速查表、规则错误码、命令行参数与统一术语',
    files: [
      'docs/参考/世界书.md',
      'docs/参考/角色.md',
      'docs/参考/事件.md',
      'docs/参考/协议.md',
      'docs/参考/路由.md',
      'docs/参考/小说.md',
      'docs/参考/规范与扮演.md',
      'docs/参考/检查规则.md',
      'docs/参考/命令.md',
      'docs/术语.md',
    ],
  },
  {
    id: 'engineering',
    code: '05',
    label: '工程说明',
    shortLabel: '工程',
    description: '全平台客户端架构、界面规范、可选酒馆预设与版本记录',
    files: [
      'client/README.zh-CN.md',
      'client/DESIGN.md',
      'presets/README.zh-CN.md',
      'CHANGELOG.md',
    ],
  },
];

export const DOC_GROUPS_EN = [
  {
    id: 'guide',
    code: '01',
    label: 'Onboarding',
    shortLabel: 'Guide',
    description: 'Documentation index, product overview, client setup, and daily creative workflows',
    files: [
      'docs/en/README.md',
      'docs/en/overview.md',
      'docs/en/quickstart.md',
      'docs/en/creative-guide.md',
      'docs/en/integrations.md',
    ],
  },
  {
    id: 'build',
    code: '02',
    label: 'Worldbook Authoring',
    shortLabel: 'Build',
    description: 'Layered Worldbook construction, tree gate checks, and writing rules',
    files: [
      'docs/en/authoring-guide.md',
      'docs/en/writing-style-rules.md',
    ],
  },
  {
    id: 'engine',
    code: '03',
    label: 'Engine Mechanics',
    shortLabel: 'Engine',
    description: 'Worldbook schema, character profiles, event trees, state protocol, routing, and SillyTavern export',
    files: [
      'docs/en/00-architecture.md',
      'docs/en/01-worldbook.md',
      'docs/en/02-characters.md',
      'docs/en/03-events.md',
      'docs/en/04-protocol.md',
      'docs/en/05-routing.md',
      'docs/en/06-sillytavern-adapter.md',
    ],
  },
  {
    id: 'reference',
    code: '04',
    label: 'Reference Manuals',
    shortLabel: 'Ref',
    description: 'Field tables, checker error codes, CLI arguments, and shared glossary',
    files: [
      'docs/en/reference/worldbook.md',
      'docs/en/reference/characters.md',
      'docs/en/reference/events.md',
      'docs/en/reference/protocol.md',
      'docs/en/reference/routing.md',
      'docs/en/reference/novel.md',
      'docs/en/reference/guidelines-and-play.md',
      'docs/en/reference/checker-rules.md',
      'docs/en/reference/cli.md',
      'docs/en/glossary.md',
    ],
  },
  {
    id: 'engineering',
    code: '05',
    label: 'Engineering Notes',
    shortLabel: 'Eng',
    description: 'Cross-platform client architecture, interface design guidelines, optional preset, and changelog',
    files: [
      'client/README.md',
      'client/DESIGN.en.md',
      'presets/README.md',
      'CHANGELOG.md',
    ],
  },
];

const NAV_META_ZH = {
  'docs/README.md': {code: 'INDEX', label: '文档总览'},
  'docs/软件介绍.md': {code: 'INTRO', label: '软件介绍'},
  'docs/快速上手.md': {code: 'START', label: '快速上手'},
  'docs/创作指南.md': {code: 'GUIDE', label: '创作指南'},
  'docs/外部接入.md': {code: 'EXT', label: '外部接入'},
  'docs/作者指南.md': {code: 'BUILD', label: '作者指南'},
  'docs/写作规范.md': {code: 'NORMS', label: '写作规范'},
  'docs/00-概述.md': {code: '00', label: '概述'},
  'docs/01-世界书.md': {code: '01', label: '世界书'},
  'docs/02-角色.md': {code: '02', label: '角色'},
  'docs/03-事件.md': {code: '03', label: '事件'},
  'docs/04-协议.md': {code: '04', label: '协议'},
  'docs/05-路由.md': {code: '05', label: '路由'},
  'docs/06-酒馆适配.md': {code: '06', label: '酒馆适配'},
  'docs/参考/世界书.md': {code: 'BOOK', label: '世界书参考'},
  'docs/参考/角色.md': {code: 'CHAR', label: '角色参考'},
  'docs/参考/事件.md': {code: 'EVENT', label: '事件参考'},
  'docs/参考/协议.md': {code: 'PROTO', label: '协议参考'},
  'docs/参考/路由.md': {code: 'ROUTE', label: '路由参考'},
  'docs/参考/小说.md': {code: 'NOVEL', label: '写作目录参考'},
  'docs/参考/规范与扮演.md': {code: 'PLAY', label: '规范与扮演参考'},
  'docs/参考/检查规则.md': {code: 'RULES', label: '检查规则'},
  'docs/参考/命令.md': {code: 'CLI', label: '命令参考'},
  'docs/术语.md': {code: 'TERM', label: '术语'},
  'client/README.zh-CN.md': {code: 'APP', label: '客户端文档'},
  'client/DESIGN.md': {code: 'UI', label: '设计规范'},
  'presets/README.zh-CN.md': {code: 'CARD', label: '预设说明'},
  'CHANGELOG.md': {code: 'LOG', label: '更新日志'},
};

const NAV_META_EN = {
  'docs/en/README.md': {code: 'INDEX', label: 'Documentation'},
  'docs/en/overview.md': {code: 'INTRO', label: 'Product Overview'},
  'docs/en/quickstart.md': {code: 'START', label: 'Quickstart'},
  'docs/en/creative-guide.md': {code: 'GUIDE', label: 'Creative Guide'},
  'docs/en/integrations.md': {code: 'EXT', label: 'External Integrations'},
  'docs/en/authoring-guide.md': {code: 'BUILD', label: 'Author Guide'},
  'docs/en/writing-style-rules.md': {code: 'RULES', label: 'Writing Rules'},
  'docs/en/00-architecture.md': {code: '00', label: 'Architecture'},
  'docs/en/01-worldbook.md': {code: '01', label: 'Worldbook'},
  'docs/en/02-characters.md': {code: '02', label: 'Characters'},
  'docs/en/03-events.md': {code: '03', label: 'Events'},
  'docs/en/04-protocol.md': {code: '04', label: 'Protocol'},
  'docs/en/05-routing.md': {code: '05', label: 'Routing'},
  'docs/en/06-sillytavern-adapter.md': {code: '06', label: 'SillyTavern Adapter'},
  'docs/en/reference/worldbook.md': {code: 'BOOK', label: 'Worldbook Reference'},
  'docs/en/reference/characters.md': {code: 'CHAR', label: 'Character Reference'},
  'docs/en/reference/events.md': {code: 'EVENT', label: 'Event Reference'},
  'docs/en/reference/protocol.md': {code: 'PROTO', label: 'Protocol Reference'},
  'docs/en/reference/routing.md': {code: 'ROUTE', label: 'Routing Reference'},
  'docs/en/reference/novel.md': {code: 'NOVEL', label: 'Writing Directory'},
  'docs/en/reference/guidelines-and-play.md': {code: 'PLAY', label: 'Guidelines & Roleplay'},
  'docs/en/reference/checker-rules.md': {code: 'CHECK', label: 'Check Rules'},
  'docs/en/reference/cli.md': {code: 'CLI', label: 'CLI Reference'},
  'docs/en/glossary.md': {code: 'TERM', label: 'Glossary'},
  'client/README.md': {code: 'APP', label: 'Client README'},
  'client/DESIGN.en.md': {code: 'UI', label: 'Design Guidelines'},
  'presets/README.md': {code: 'CARD', label: 'Preset Notes'},
  'CHANGELOG.md': {code: 'LOG', label: 'Changelog'},
};

export const READING_ROUTES = [
  {
    id: 'quickstart',
    label: '初次上手',
    description: '快速了解产品定位，完成客户端安装与模型连接并掌握日常写作扮演流程',
    docs: [
      'docs/README.md',
      'docs/软件介绍.md',
      'docs/快速上手.md',
      'docs/创作指南.md',
      'docs/参考/小说.md',
      'docs/参考/规范与扮演.md',
    ],
  },
  {
    id: 'worldbuild',
    label: '世界书构筑',
    description: '按第 0 至 5 层构建结构化世界书、核对写作规范与检查规则',
    docs: [
      'docs/作者指南.md',
      'docs/写作规范.md',
      'docs/01-世界书.md',
      'docs/02-角色.md',
      'docs/03-事件.md',
      'docs/参考/世界书.md',
      'docs/参考/角色.md',
      'docs/参考/事件.md',
      'docs/参考/检查规则.md',
    ],
  },
  {
    id: 'engine',
    label: '引擎开发',
    description: '贯通状态协议、路由预算、酒馆适配出口、命令行参考与客户端规范',
    docs: [
      'docs/00-概述.md',
      'docs/04-协议.md',
      'docs/05-路由.md',
      'docs/06-酒馆适配.md',
      'docs/参考/协议.md',
      'docs/参考/路由.md',
      'docs/外部接入.md',
      'docs/参考/命令.md',
      'client/README.zh-CN.md',
      'client/DESIGN.md',
    ],
  },
];

export const READING_ROUTES_EN = [
  {
    id: 'quickstart',
    label: 'Getting Started',
    description: 'Learn product positioning, install the client, connect a model, and follow daily writing and roleplay workflows',
    docs: [
      'docs/en/README.md',
      'docs/en/overview.md',
      'docs/en/quickstart.md',
      'docs/en/creative-guide.md',
      'docs/en/reference/novel.md',
      'docs/en/reference/guidelines-and-play.md',
    ],
  },
  {
    id: 'worldbuild',
    label: 'Worldbook Authoring',
    description: 'Build structured Worldbooks across layers 0 to 5 and verify writing and checker rules',
    docs: [
      'docs/en/authoring-guide.md',
      'docs/en/writing-style-rules.md',
      'docs/en/01-worldbook.md',
      'docs/en/02-characters.md',
      'docs/en/03-events.md',
      'docs/en/reference/worldbook.md',
      'docs/en/reference/characters.md',
      'docs/en/reference/events.md',
      'docs/en/reference/checker-rules.md',
    ],
  },
  {
    id: 'engine',
    label: 'Engine Internals',
    description: 'Trace the state protocol, routing budgets, optional SillyTavern export, CLI reference, and client guidelines',
    docs: [
      'docs/en/00-architecture.md',
      'docs/en/04-protocol.md',
      'docs/en/05-routing.md',
      'docs/en/06-sillytavern-adapter.md',
      'docs/en/reference/protocol.md',
      'docs/en/reference/routing.md',
      'docs/en/integrations.md',
      'docs/en/reference/cli.md',
      'client/README.md',
      'client/DESIGN.en.md',
    ],
  },
];

export const SKILL_BOARDS = [
  {id: 'worldbuild', label: '世界构筑', description: '从立项通读、声明建模到骨架正文与空间地图'},
  {id: 'play', label: '扮演', description: '多存档互动扮演、后台状态维护与续章导出'},
  {id: 'novel', label: '写作', description: '故事线卷章管理、防吃书校验、同步设定与成书导出'},
  {id: 'adapter', label: 'SillyTavern 适配', description: '旧卡拆解迁移、主题定制、打包校验与聊天导入'},
];

export const SKILL_BOARDS_EN = [
  {id: 'worldbuild', label: 'Worldbuilding', description: 'From source intake and declarations to skeletons, prose, and spatial maps'},
  {id: 'play', label: 'Roleplay', description: 'Multi-save interactive roleplay, background state updates, and chapter export'},
  {id: 'novel', label: 'Writing', description: 'Storyline chapters, Continuity Check, Sync to Worldbook, and manuscript export'},
  {id: 'adapter', label: 'SillyTavern Adapter', description: 'Card unpacking, theme customization, packing checks, and chat-history import'},
];

export const SANDBOX_MODULES = [
  {
    id: 'worldbook',
    name: 'worldbook/',
    kind: 'dir',
    tag: '核心底座',
    zone: 'engine',
    boundary: '计入世界书哈希',
    brief: '五层设定、多期档案、事件树与空间声明',
    summary: '结构化设定、多期角色档案、事件树、开局方案与空间坐标声明的单一事实源（兼容旧中文世界书目录）。',
    structure: [
      'worldbook/',
      '├── settings/        # calendar、ranks、abilities、plot-flags、libraries、space',
      '├── characters/      # group.yaml、basic-info.txt、profiles/',
      '├── history/         # events/、arcs/、worldlines/、opening-plans/',
      '├── locations/       # 上下级树、coords、channels 与 isolated_space',
      '└── overview/        # 全局文本容器与 roleplay-rules/',
    ].join('\n'),
    clientEntry: '左侧「世界」面板（事件树、关系图、角色档案、分支推演、上下文预览、地图）与「文件」面板',
    cliEntry: 'ygg check / trace / if / preview / context / tree / map / format / migrate --to-english',
    docLinks: [
      {doc: 'docs/01-世界书.md', anchor: '目录', label: '世界书目录约定'},
      {doc: 'docs/参考/世界书.md', anchor: '', label: '世界书字段参考'},
    ],
  },
  {
    id: 'novel',
    name: 'novel/',
    kind: 'dir',
    tag: '写作稿件',
    zone: 'creative',
    boundary: '独立于世界书哈希',
    brief: '平权故事线、自然序章节与创作笔记目录',
    summary: '平级存放的纯文本写作目录，按自然数字序维护初始故事线、分支故事线与大纲笔记（兼容旧中文目录）。',
    structure: [
      'novel/',
      '├── book.yaml        # 书名、作者、排序覆写、默认规范绑定',
      '├── chapters/        # 初始故事线（卷目录、单文件章、多场景）',
      '├── branches/        # 分支故事线（各含 branch.yaml 历史选择）',
      '└── notes/           # 大纲备忘（导出成书自动排除）',
    ].join('\n'),
    clientEntry: '左侧「写作」面板（故事线目录、续写、防吃书、同步设定、从本章扮演、导出书稿）',
    cliEntry: 'ygg novel init / list / new / branch / context / check / sync-apply / export',
    docLinks: [
      {doc: 'docs/参考/小说.md', anchor: '目录布局', label: '写作目录布局'},
      {doc: 'docs/创作指南.md', anchor: '写作工作流', label: '写作工作流'},
    ],
  },
  {
    id: 'norms',
    name: 'guidelines/',
    kind: 'dir',
    tag: '预设池',
    zone: 'creative',
    boundary: '独立于世界书哈希',
    brief: '作品级文本规范、文风与旁白纯文本预设池',
    summary: '作品级创作规范多预设池，供写作与扮演共同继承；内置 9 套只读基线，按「作品 > 全局 > 内置」解析。',
    structure: [
      'guidelines/',
      '├── config.yaml      # 作品默认文本规范与文风绑定',
      '├── rules/           # 自定义文本规范预设（.md）',
      '├── styles/          # 自定义文风预设（.md）',
      '└── narrators/       # 自定义旁白预设（.md）',
    ].join('\n'),
    clientEntry: '写作与扮演中的「管理预设」与「导入酒馆预设」（支持最高 16 MB JSON）',
    cliEntry: 'ygg norms list / show / save / delete / use / import-st',
    docLinks: [
      {doc: 'docs/参考/规范与扮演.md', anchor: '规范目录布局', label: '规范目录布局'},
      {doc: 'docs/参考/规范与扮演.md', anchor: '三级继承顺序', label: '三级继承顺序'},
    ],
  },
  {
    id: 'saves',
    name: 'saves/',
    kind: 'dir',
    tag: '扮演存档',
    zone: 'creative',
    boundary: '独立于世界书哈希',
    brief: '每局独立状态、对话记录与按轮快照',
    summary: '扮演存档目录。每局独立保存会话偏好、最新状态、对话记录与按轮次编号的快照文件。',
    structure: [
      'saves/<saveId>/',
      '├── session.json     # 标题、模式、living 开关、扮演偏好',
      '├── state.json       # 当前有效本局状态',
      '├── chat.jsonl       # 对话记录（JSON Lines）',
      '├── floors/          # 0000.json 起逐轮完整快照',
      '└── worldbook/       # 本局隔离副本（可按需启用）',
    ].join('\n'),
    clientEntry: '左侧「扮演」面板（当前身份、当前时空、出场角色、本局变量、活跃伏笔、存档列表）',
    cliEntry: 'ygg play inspect / sandbox-init / card-init / context / commit / undo / cast',
    docLinks: [
      {doc: 'docs/参考/规范与扮演.md', anchor: '扮演存档结构', label: '扮演存档结构'},
      {doc: 'docs/创作指南.md', anchor: '扮演工作流', label: '扮演工作流'},
    ],
  },
  {
    id: 'maps',
    name: 'maps/',
    kind: 'dir',
    tag: '空间底图',
    zone: 'creative',
    boundary: '独立于世界书哈希',
    brief: '离线静态安全 SVG 或本地位图空间底图',
    summary: '存放静态安全 SVG 或本地位图底图；物理边界、坐标与通道仍以世界书空间声明为准（兼容旧中文目录）。',
    structure: [
      'maps/',
      '├── world.svg        # 经 validate-svg 校验的静态安全矢量图',
      '├── region.svg       # 按父地点层级绑定的区域底图',
      '└── detail.png       # 可选本地位图底图',
    ].join('\n'),
    clientEntry: '左侧「世界 → 地图」视图顶栏底图管理（两点校准、标尺校准、边界范围调节）',
    cliEntry: 'ygg map tree / distance / slice / canvas / validate-svg',
    docLinks: [
      {doc: 'docs/创作指南.md', anchor: '空间地图', label: '空间地图指南'},
      {doc: 'docs/参考/命令.md', anchor: 'map', label: 'ygg map 参考'},
    ],
  },
  {
    id: 'themes',
    name: 'appearance/',
    kind: 'dir',
    tag: '可选扩展',
    zone: 'export',
    boundary: '可选打包资产',
    brief: '导出 SillyTavern 角色卡专属声明式主题包',
    summary: '可选的 SillyTavern 导出专属外观主题包（声明式变量与限定作用域 CSS，不进入世界书哈希）。',
    structure: [
      'appearance/',
      '├── theme.yaml       # 单套主题元数据与语义令牌',
      '└── theme.css        # 限定作用域样式（禁用脚本与外链）',
      '# 多套主题时按 <theme.id>/ 子目录存放',
    ].join('\n'),
    clientEntry: '通过内置 AI 助手加载「外观定制」技能维护与校验',
    cliEntry: 'ygg pack（随卡写入 bundle.themes） / ygg unpack（还原目录）',
    docLinks: [
      {doc: 'docs/作者指南.md', anchor: '外观定制', label: '外观定制流程'},
      {doc: 'docs/06-酒馆适配.md', anchor: '打包机制', label: '酒馆打包机制'},
    ],
  },
  {
    id: 'cardface',
    name: 'card.yaml',
    kind: 'file',
    tag: '可选文件',
    zone: 'export',
    boundary: '可选打包资产',
    brief: 'SillyTavern 角色卡元数据与开场配置',
    summary: 'SillyTavern 导出角色卡的稳定元数据清单，包含 `card_id`、`card_version`、描述、纯正文开场白与默认开局。',
    structure: [
      'card_id: sample-card',
      'card_version: 1.0.0',
      'name: Sample Project',
      'description: Card description',
      'greeting: 纯正文开场白（不含命令标签）',
      'opening:',
      '  start_time: AR001-04-02',
      '  plan: default',
    ].join('\n'),
    clientEntry: '左侧「工具」面板（导入角色卡、导出 .png/.zip）与「文件」面板编辑',
    cliEntry: 'ygg pack [项目目录] [--face <card.yaml>] / ygg unpack',
    docLinks: [
      {doc: 'docs/参考/命令.md', anchor: '打包ygg-pack', label: 'ygg pack 参考'},
      {doc: 'docs/参考/命令.md', anchor: '解包ygg-unpack', label: 'ygg unpack 参考'},
    ],
  },
  {
    id: 'runtime-config',
    name: 'yggdrasill.yaml',
    kind: 'file',
    tag: '可选配置',
    zone: 'engine',
    boundary: '计入打包配置',
    brief: '作品级路由字符预算与候选条数覆写参数',
    summary: '可选的路由运行参数覆写文件，控制经历、候选、动态伏笔、在场角色与各条目库字符预算。',
    structure: [
      'settings:',
      '  experiences: {count: 6, chars: 3000}',
      '  candidates: {count: 4, chars: 4000}',
      '  foreshadowing: {count: 4, chars: 1500}',
      '  present_characters: {full_count: 6, chars: 12000}',
      '  entry_chars: 1500',
      '  mention_window: 2',
    ].join('\n'),
    clientEntry: '左侧「世界 → 上下文预览」查看各区块用量并在「文件」面板微调',
    cliEntry: 'ygg context <世界书目录> --plan <方案ID> --json',
    docLinks: [
      {doc: 'docs/05-路由.md', anchor: '上下文', label: '路由预算机制'},
      {doc: 'docs/参考/路由.md', anchor: '', label: '路由运行参数参考'},
    ],
  },
];

export const SANDBOX_MODULES_EN = [
  {
    id: 'worldbook',
    name: 'worldbook/',
    kind: 'dir',
    tag: 'Core Base',
    zone: 'engine',
    boundary: 'Included in Worldbook hash',
    brief: 'Five-layer settings, staged profiles, event trees, and spatial declarations',
    summary: 'Single source of truth for structured declarations, multi-stage character profiles, event trees, opening plans, and spatial coordinates. Legacy Chinese layouts remain supported for reading and migration.',
    structure: [
      'worldbook/',
      '├── settings/        # calendar, ranks, abilities, plot-flags, libraries, space',
      '├── characters/      # group.yaml, basic-info.txt, profiles/',
      '├── history/         # events/, arcs/, worldlines/, opening-plans/',
      '├── locations/       # Hierarchy tree, coords, channels, isolated_space',
      '└── overview/        # Global prose containers and roleplay-rules/',
    ].join('\n'),
    clientEntry: 'Left World panel (Event Tree, Relationship Graph, Character Profiles, What-If, Context Preview, Map) and Files panel',
    cliEntry: 'ygg check / trace / if / preview / context / tree / map / format / migrate --to-english',
    docLinks: [
      {doc: 'docs/en/01-worldbook.md', anchor: 'directories', label: 'Worldbook directories'},
      {doc: 'docs/en/reference/worldbook.md', anchor: '', label: 'Worldbook Reference'},
    ],
  },
  {
    id: 'novel',
    name: 'novel/',
    kind: 'dir',
    tag: 'Manuscript',
    zone: 'creative',
    boundary: 'Excluded from Worldbook hash',
    brief: 'Equal-footed storylines, naturally sorted chapters, and author notes',
    summary: 'Plain-text writing directory sibling to the Worldbook, organizing the Initial Storyline, branch storylines, and notes in natural numeric order.',
    structure: [
      'novel/',
      '├── book.yaml        # Title, author, ordering overrides, default guideline bindings',
      '├── chapters/        # Initial Storyline (volumes, chapter files, multi-scene dirs)',
      '├── branches/        # Branch storylines (each with branch.yaml history choices)',
      '└── notes/           # Outlines and memos (excluded from manuscript exports)',
    ].join('\n'),
    clientEntry: 'Left Writing panel (storylines, Continue, Continuity Check, Sync Lore, Roleplay from Chapter, Export Manuscript)',
    cliEntry: 'ygg novel init / list / new / branch / context / check / sync-apply / export',
    docLinks: [
      {doc: 'docs/en/reference/novel.md', anchor: 'directory-layout', label: 'Writing directory layout'},
      {doc: 'docs/en/creative-guide.md', anchor: 'writing-workflow', label: 'Writing workflow'},
    ],
  },
  {
    id: 'norms',
    name: 'guidelines/',
    kind: 'dir',
    tag: 'Presets',
    zone: 'creative',
    boundary: 'Excluded from Worldbook hash',
    brief: 'Project-level Writing Rules, prose style, and narration preset pool',
    summary: 'Project-level creative guideline presets shared by Writing and Roleplay; ships 9 read-only built-ins resolved as Project > Global > Built-in.',
    structure: [
      'guidelines/',
      '├── config.yaml      # Default project bindings for rules and prose styles',
      '├── rules/           # Custom Writing Rules presets (.md)',
      '├── styles/          # Custom prose style presets (.md)',
      '└── narrators/       # Custom narration presets (.md)',
    ].join('\n'),
    clientEntry: 'Manage Presets and Import SillyTavern Preset inside Writing and Roleplay (up to 16 MB JSON)',
    cliEntry: 'ygg norms list / show / save / delete / use / import-st',
    docLinks: [
      {doc: 'docs/en/reference/guidelines-and-play.md', anchor: 'directory-layout', label: 'Guidelines layout'},
      {doc: 'docs/en/reference/guidelines-and-play.md', anchor: 'three-level-inheritance-order', label: 'Three-level inheritance'},
    ],
  },
  {
    id: 'saves',
    name: 'saves/',
    kind: 'dir',
    tag: 'Saves',
    zone: 'creative',
    boundary: 'Excluded from Worldbook hash',
    brief: 'Per-session state, chat log, and turn-by-turn snapshots',
    summary: 'Roleplay saves directory storing session preferences, latest effective state, chat transcripts, and per-turn snapshot files.',
    structure: [
      'saves/<saveId>/',
      '├── session.json     # Title, mode, living flag, roleplay preferences',
      '├── state.json       # Current effective session state',
      '├── chat.jsonl       # Chat transcript (JSON Lines)',
      '├── floors/          # Complete snapshots starting at 0000.json',
      '└── worldbook/       # Optional isolated per-save Worldbook copy',
    ].join('\n'),
    clientEntry: 'Left Roleplay panel (Current Identity, Scene Anchor, Characters, Session Variables, Active Hooks, Saves)',
    cliEntry: 'ygg play inspect / sandbox-init / card-init / context / commit / undo / cast',
    docLinks: [
      {doc: 'docs/en/reference/guidelines-and-play.md', anchor: 'roleplay-save-layout', label: 'Save layout'},
      {doc: 'docs/en/creative-guide.md', anchor: 'roleplay-workflow', label: 'Roleplay workflow'},
    ],
  },
  {
    id: 'maps',
    name: 'maps/',
    kind: 'dir',
    tag: 'Base Maps',
    zone: 'creative',
    boundary: 'Excluded from Worldbook hash',
    brief: 'Offline static safe SVG and local raster spatial base maps',
    summary: 'Stores static safe SVG or local bitmap base maps; physical bounds, coordinates, and channels remain declared inside the Worldbook.',
    structure: [
      'maps/',
      '├── world.svg        # Static safe vector map validated by validate-svg',
      '├── region.svg       # Regional layer bound to a parent location',
      '└── detail.png       # Optional local raster base map',
    ].join('\n'),
    clientEntry: 'Left World → Map toolbar base-map menu (two-point, ruler, and manual bounds calibration)',
    cliEntry: 'ygg map tree / distance / slice / canvas / validate-svg',
    docLinks: [
      {doc: 'docs/en/creative-guide.md', anchor: 'spatial-maps', label: 'Spatial maps guide'},
      {doc: 'docs/en/reference/cli.md', anchor: 'map', label: 'ygg map reference'},
    ],
  },
  {
    id: 'themes',
    name: 'appearance/',
    kind: 'dir',
    tag: 'Optional',
    zone: 'export',
    boundary: 'Optional pack asset',
    brief: 'Declarative theme packages for exported SillyTavern Character Cards',
    summary: 'Optional theme packs used only when exporting SillyTavern cards (declarative tokens and scoped CSS; excluded from the Worldbook hash).',
    structure: [
      'appearance/',
      '├── theme.yaml       # Theme metadata and semantic tokens',
      '└── theme.css        # Scoped CSS (scripts and external URLs forbidden)',
      '# Store multiple themes under <theme.id>/ subdirectories',
    ].join('\n'),
    clientEntry: 'Maintained and validated via the built-in AI assistant using ygg-theme',
    cliEntry: 'ygg pack (embeds into bundle.themes) / ygg unpack (restores folder)',
    docLinks: [
      {doc: 'docs/en/authoring-guide.md', anchor: 'theme-customization', label: 'Theme customization'},
      {doc: 'docs/en/06-sillytavern-adapter.md', anchor: 'packing-mechanism', label: 'Packing mechanism'},
    ],
  },
  {
    id: 'cardface',
    name: 'card.yaml',
    kind: 'file',
    tag: 'Optional',
    zone: 'export',
    boundary: 'Optional pack asset',
    brief: 'SillyTavern Character Card metadata and opening configuration',
    summary: 'Stable manifest for SillyTavern card exports specifying card ID, version, description, prose-only opening message, and default start.',
    structure: [
      'card_id: sample-card',
      'card_version: 1.0.0',
      'name: Sample Project',
      'description: Card description',
      'greeting: Pure-prose opening (no command tags)',
      'opening:',
      '  start_time: AR001-04-02',
      '  plan: default',
    ].join('\n'),
    clientEntry: 'Left Tools panel (Import Character Card, export .png/.zip) and Files editor',
    cliEntry: 'ygg pack [project-dir] [--face <card.yaml>] / ygg unpack',
    docLinks: [
      {doc: 'docs/en/reference/cli.md', anchor: 'pack', label: 'ygg pack reference'},
      {doc: 'docs/en/reference/cli.md', anchor: 'unpack', label: 'ygg unpack reference'},
    ],
  },
  {
    id: 'runtime-config',
    name: 'yggdrasill.yaml',
    kind: 'file',
    tag: 'Config',
    zone: 'engine',
    boundary: 'Included in pack config',
    brief: 'Project-level routing character budgets and candidate count overrides',
    summary: 'Optional override file tuning budgets for confirmed experiences, candidates, dynamic foreshadowing, present cast, and entry libraries.',
    structure: [
      'settings:',
      '  experiences: {count: 6, chars: 3000}',
      '  candidates: {count: 4, chars: 4000}',
      '  foreshadowing: {count: 4, chars: 1500}',
      '  present_characters: {full_count: 6, chars: 12000}',
      '  entry_chars: 1500',
      '  mention_window: 2',
    ].join('\n'),
    clientEntry: 'Inspect section usage in World → Context Preview and adjust in Files',
    cliEntry: 'ygg context <worldbook-dir> --plan <plan-id> --json',
    docLinks: [
      {doc: 'docs/en/05-routing.md', anchor: 'context-layout', label: 'Routing budgets'},
      {doc: 'docs/en/reference/routing.md', anchor: '', label: 'Routing Reference'},
    ],
  },
];

export const ROUTING_STEPS = [
  {
    id: 'seal',
    step: '01',
    name: '时空封卷',
    modules: ['worldbook', 'novel', 'saves'],
    brief: '锁定纪年与锚点，剥离未来事件与他方私密字段',
    summary: '按当前世界线、锚点时间与历史选择执行确定性封卷，剥离锚点之后的未来事件并按视角过滤私密字段。',
    io: '输入：世界书、世界线、纪年、历史选择、视角角色 → 输出：有效本局快照（excludedFutureEventIds）',
    clientEntry: '写作章节设定（时间、视角、锚点事件）与扮演开局面板',
    cliEntry: 'ygg preview / ygg novel context / ygg play context',
    docLinks: [
      {doc: 'docs/04-协议.md', anchor: '', label: '协议与封卷'},
      {doc: 'docs/参考/小说.md', anchor: '章节-yaml-frontmatter', label: '章节锚点字段'},
    ],
  },
  {
    id: 'slice',
    step: '02',
    name: '现场裁剪',
    modules: ['worldbook', 'maps', 'runtime-config'],
    brief: '装配在场当期档案、空间方位切片并按预算挑经历',
    summary: '识别在场者、被提及对象与当前地点链，按优先级与预算对在场角色执行完整/精简/最小阶梯降级，并生成空间切片。',
    io: '输入：在场角色、当前地标、最近消息 → 输出：协议文本、世界状态、在场角色、条目、事件、空间切片',
    clientEntry: '左侧「世界 → 上下文预览」与「地图」视图',
    cliEntry: 'ygg context --location <地标> --present <角色>',
    docLinks: [
      {doc: 'docs/05-路由.md', anchor: '在场者', label: '在场角色预算'},
      {doc: 'docs/05-路由.md', anchor: '空间切片', label: '空间切片规则'},
    ],
  },
  {
    id: 'norms',
    step: '03',
    name: '规范继承',
    modules: ['norms', 'novel', 'saves'],
    brief: '按故事线或存档 → 书目 → 作品默认三级合并预设池',
    summary: '合并创作规范预设池：写作侧依次按支线、书目、作品默认回退；扮演侧按存档偏好回退至作品默认并保留旁白隔离。',
    io: '输入：guidelines/config.yaml、book.yaml / branch.yaml 绑定或 session.json → 输出：文本规范、文风预设、自由补充与旁白规则',
    clientEntry: '写作与扮演顶栏的「管理预设」及「扮演偏好」',
    cliEntry: 'ygg norms use / ygg novel config / ygg play config',
    docLinks: [
      {doc: 'docs/参考/规范与扮演.md', anchor: '三级继承顺序', label: '三级继承顺序'},
      {doc: 'docs/创作指南.md', anchor: '创作规范', label: '创作规范指南'},
    ],
  },
  {
    id: 'generate',
    step: '04',
    name: '叙事生成',
    modules: ['novel', 'saves', 'cardface', 'themes'],
    brief: '模型专注纯正文创作，扮演结尾可剥离行动选项按钮',
    summary: '将包裹标签组装后的上下文交由叙事模型生成纯剧情正文；作者节拍注释仅供生成参考，展示前按规则剥离可选行动按钮。',
    io: '输入：渲染后的 <协议> / <世界状态> / <在场角色> / <条目> / <事件> → 输出：纯剧情正文',
    clientEntry: '桌面与移动端「写作」续写区、「扮演」对话区及右侧 AI 助手',
    cliEntry: 'ygg play context --json / ygg play stage',
    docLinks: [
      {doc: 'docs/05-路由.md', anchor: '渲染', label: '上下文渲染标签'},
      {doc: 'docs/参考/规范与扮演.md', anchor: '结尾行动选项剥离', label: '结尾行动选项剥离'},
    ],
  },
  {
    id: 'verify',
    step: '05',
    name: '校验回写',
    modules: ['saves', 'novel', 'worldbook'],
    brief: '后台模型提取状态或同步设定预演回写世界书',
    summary: '独立后台模型提取结构化变化，经协议校验后原子写入存档新楼层；写作侧经 sync-apply 预演校验 0 新增错误后写回世界书。',
    io: '输入：本轮正文 + 状态 Schema → 输出：新楼层快照（支持回退一轮）或世界书增量提案',
    clientEntry: '扮演后台状态更新与「回退一轮」；写作「同步设定」审阅卡片',
    cliEntry: 'ygg play keep-prompt / commit / undo；ygg novel sync-prompt / sync-apply',
    docLinks: [
      {doc: 'docs/06-酒馆适配.md', anchor: '后台状态更新规则', label: '后台状态更新规则'},
      {doc: 'docs/创作指南.md', anchor: '同步设定', label: '写作同步设定'},
    ],
  },
];

export const ROUTING_STEPS_EN = [
  {
    id: 'seal',
    step: '01',
    name: 'Timeline Sealing',
    modules: ['worldbook', 'novel', 'saves'],
    brief: 'Lock date and anchor, stripping future events and private fields',
    summary: 'Deterministically seals the timeline for the active storyline, anchor date, and history choices, hiding future events and filtering private perspective fields.',
    io: 'Input: Worldbook, storyline, date, history choices, perspective → Output: effective snapshot (excludedFutureEventIds)',
    clientEntry: 'Writing chapter anchors (time, perspective, event) and Roleplay opening panel',
    cliEntry: 'ygg preview / ygg novel context / ygg play context',
    docLinks: [
      {doc: 'docs/en/04-protocol.md', anchor: '', label: 'Protocol and sealing'},
      {doc: 'docs/en/reference/novel.md', anchor: 'chapter-yaml-frontmatter', label: 'Chapter anchor fields'},
    ],
  },
  {
    id: 'slice',
    step: '02',
    name: 'Scene Slicing',
    modules: ['worldbook', 'maps', 'runtime-config'],
    brief: 'Assemble active profiles, spatial slices, and budgeted experiences',
    summary: 'Identifies present characters, mentioned objects, and the current location chain, degrading profiles across full/compact/minimal tiers with spatial slicing.',
    io: 'Input: present cast, active location, recent messages → Output: protocol text, state, cast, entries, events, spatial slice',
    clientEntry: 'Left World → Context Preview and Map views',
    cliEntry: 'ygg context --location <place> --present <character>',
    docLinks: [
      {doc: 'docs/en/05-routing.md', anchor: 'present-cast', label: 'Present cast budgets'},
      {doc: 'docs/en/05-routing.md', anchor: 'spatial-slice', label: 'Spatial slice rules'},
    ],
  },
  {
    id: 'norms',
    step: '03',
    name: 'Guideline Merge',
    modules: ['norms', 'novel', 'saves'],
    brief: 'Inherit presets across storyline or save → book → project default',
    summary: 'Merges creative guidelines: Writing falls back through branch, book, and project default; Roleplay falls back from save preferences while isolating narration.',
    io: 'Input: guidelines/config.yaml, book.yaml/branch.yaml binding or session.json → Output: rules, style preset, notes, and narration guidance',
    clientEntry: 'Manage Presets and Roleplay Preferences in Writing and Roleplay toolbars',
    cliEntry: 'ygg norms use / ygg novel config / ygg play config',
    docLinks: [
      {doc: 'docs/en/reference/guidelines-and-play.md', anchor: 'three-level-inheritance-order', label: 'Three-level inheritance'},
      {doc: 'docs/en/creative-guide.md', anchor: 'creative-guidelines', label: 'Creative guidelines'},
    ],
  },
  {
    id: 'generate',
    step: '04',
    name: 'Narrative Turn',
    modules: ['novel', 'saves', 'cardface', 'themes'],
    brief: 'Generate prose only, stripping optional action choices before display',
    summary: 'Passes wrapped context sections to the Narrative Model for pure-prose output; author beat comments guide drafting and optional trailing choices strip before display.',
    io: 'Input: rendered <协议> / <世界状态> / <在场角色> / <条目> / <事件> → Output: story prose',
    clientEntry: 'Desktop and mobile Writing continuation, Roleplay transcript, and AI assistant',
    cliEntry: 'ygg play context --json / ygg play stage',
    docLinks: [
      {doc: 'docs/en/05-routing.md', anchor: 'rendering', label: 'Context wrapper tags'},
      {doc: 'docs/en/reference/guidelines-and-play.md', anchor: 'trailing-action-choice-stripping', label: 'Action-choice stripping'},
    ],
  },
  {
    id: 'verify',
    step: '05',
    name: 'Verify & Commit',
    modules: ['saves', 'novel', 'worldbook'],
    brief: 'Extract state via Background Model or preview lore sync back to Worldbook',
    summary: 'A separate Background Model extracts structured updates validated by the protocol before committing a new save floor; Writing dry-runs sync-apply with zero new errors before writing back.',
    io: 'Input: turn prose + state schema → Output: new floor snapshot (supports undo) or Worldbook update proposal',
    clientEntry: 'Roleplay background updates and Undo Turn; Writing Sync to Worldbook review cards',
    cliEntry: 'ygg play keep-prompt / commit / undo; ygg novel sync-prompt / sync-apply',
    docLinks: [
      {doc: 'docs/en/06-sillytavern-adapter.md', anchor: 'background-state-update-rules', label: 'Background update rules'},
      {doc: 'docs/en/creative-guide.md', anchor: 'sync-to-worldbook', label: 'Sync to Worldbook'},
    ],
  },
];

const COMMAND_DEFS = [
  {id: 'check', name: 'ygg check', board: 'worldbuild', mode: '只读', anchor: 'check', summary: '静态检查声明、引用、档案、事件与文本，并通过封卷与分支抽样校验结构', syntax: 'ygg check <世界书目录> [--static-only] [--json]', skills: ['ygg-foundation', 'ygg-entries', 'ygg-skeleton', 'ygg-profile', 'ygg-scenes', 'ygg-edit']},
  {id: 'trace', name: 'ygg trace', board: 'worldbuild', mode: '只读', anchor: 'trace', summary: '查询九类对象键的双向引用关系、出处记录与异常，是结构级改动前置工具', syntax: 'ygg trace <世界书目录> <对象键> [--json]', skills: ['ygg-edit', 'ygg-skeleton']},
  {id: 'if', name: 'ygg if', board: 'worldbuild', mode: '只读', anchor: 'if', summary: '按时间轴末尾对比默认路径与指定分支、方案或停用角色组后的事件差异与影响面', syntax: 'ygg if <世界书目录> [--worldline <ID>] [--plan <ID>] [--branch <事件>:<分支>]', skills: ['ygg-skeleton', 'ygg-edit', 'ygg-playtest']},
  {id: 'preview', name: 'ygg preview', board: 'worldbuild', mode: '只读', anchor: 'preview', summary: '只读封卷并预览指定角色组首次登场将写入的档案、能力、装备及完整状态', syntax: 'ygg preview <世界书目录> <角色组ID> [--plan <ID>] [--show-state] [--json]', skills: ['ygg-skeleton', 'ygg-profile']},
  {id: 'context', name: 'ygg context', board: 'worldbuild', mode: '只读', anchor: 'context', summary: '推演指定场景并输出路由渲染正文、各分块字符数与预算审计明细', syntax: 'ygg context <世界书目录> [--plan <ID>] [--location <ID>] [--present <ID>]', skills: ['ygg-scenes', 'ygg-edit']},
  {id: 'tree', name: 'ygg tree', board: 'worldbuild', mode: '只读/导出', anchor: 'tree', summary: '导出确定性 Markdown 事件树并汇总候选台词与缺台词角色位置统计', syntax: 'ygg tree <世界书目录> [--out <文件>] [--stats-only] [--json]', skills: ['ygg-skeleton', 'ygg-scenes']},
  {id: 'map', name: 'ygg map', board: 'worldbuild', mode: '只读', anchor: 'map', summary: '查看地点树、计算坐标距离与行程耗时、提取空间切片并校验静态安全 SVG', syntax: 'ygg map <tree|distance|slice|canvas|validate-svg> ...', skills: ['ygg-map']},
  {id: 'status', name: 'ygg status', board: 'worldbuild', mode: '只读', anchor: 'status', summary: '只读盘点项目第 0 至 5 层构建进度、缺口清单、静态检查摘要与推荐技能', syntax: 'ygg status [项目目录或世界书目录] [--json]', skills: ['ygg-guide']},
  {id: 'init', name: 'ygg init', board: 'worldbuild', mode: '写入', anchor: 'init', summary: '创建新作品标准英文分层骨架与四份基础声明（加 --legacy-zh 生成旧中文骨架），生成后即通过静态检查', syntax: 'ygg init <项目目录> [--era-prefix <前缀>] [--legacy-zh] [--force] [--json]', skills: ['ygg-foundation']},
  {id: 'format', name: 'ygg format', board: 'worldbuild', mode: '检查/写入', anchor: 'format', summary: '统一世界书 YAML 缩进、集合风格与字段顺序，缺省只检查不改文件', syntax: 'ygg format <世界书目录> [--check | --write] [--json]', skills: ['ygg-edit', 'ygg-scenes']},
  {id: 'migrate', name: 'ygg migrate', board: 'worldbuild', mode: '预演/写入', anchor: 'migrate', summary: '使用 --to-english 将旧中文项目迁移至权威英文协议，或执行组级档案上提与初始能力去重', syntax: 'ygg migrate <项目目录或世界书目录> [--to-english [--iso-dates] [--clean-en-ban-prefix]] [--dry-run] [--multi-only] [--json]', skills: ['ygg-profile', 'ygg-edit']},
  {id: 'play', name: 'ygg play', board: 'play', mode: '读写', anchor: 'play', summary: '管理多存档互动扮演、后台状态更新、回退一轮、角色状态查询与续章导出', syntax: 'ygg play <inspect|sandbox-init|card-init|context|stage|keep-prompt|commit|undo|cast|config|export> ...', skills: ['ygg-play']},
  {id: 'novel', name: 'ygg novel', board: 'novel', mode: '读写', anchor: 'novel', summary: '管理故事线卷章、防吃书检查、同步设定回写、扮演联动与多格式导出', syntax: 'ygg novel <init|list|new|branch|context|check|sync-prompt|sync-apply|play|adapt|export|config> ...', skills: ['ygg-novel']},
  {id: 'norms', name: 'ygg norms', board: 'novel', mode: '读写', anchor: 'norms', summary: '管理文本规范、文风、旁白多预设池、作品默认绑定及导入 SillyTavern 预设', syntax: 'ygg norms <list|show|save|delete|use|import-st> ...', skills: ['ygg-novel', 'ygg-play']},
  {id: 'pack', name: 'ygg pack', board: 'adapter', mode: '写入', anchor: '打包ygg-pack', summary: '校验卡面、外观与开场命令，将世界书与纯 JS 内核打包为增强角色卡 JSON', syntax: 'ygg pack [项目目录] [--face <卡面>] [--prepare-only] [--compatible <指纹>]', skills: ['ygg-pack', 'ygg-theme', 'ygg-playtest']},
  {id: 'unpack', name: 'ygg unpack', board: 'adapter', mode: '写入', anchor: '解包ygg-unpack', summary: '纯静态解析成品角色卡 JSON 或 PNG 并核验世界书哈希，还原可编辑本地作品目录', syntax: 'ygg unpack <角色卡文件> -o <输出目录> [--force] [--json]', skills: ['ygg-migrate', 'ygg-canonize']},
  {id: 'mcp', name: 'ygg mcp', board: 'worldbuild', mode: '读写/只读', anchor: 'mcp', summary: '通过标准输入输出启动零第三方依赖 MCP 服务，支持延迟绑定、只读模式与技能读取', syntax: 'ygg mcp [--project <项目目录>] [--skills-dir <技能目录>] [--read-only] [--help]', skills: ['ygg-guide']},
];

const COMMAND_DEFS_EN = [
  {id: 'check', name: 'ygg check', board: 'worldbuild', mode: 'Read-only', anchor: 'check', summary: 'Statically validates declarations, references, profiles, events, and prose, then samples sealed timelines and branches', syntax: 'ygg check <worldbook-dir> [--static-only] [--json]', skills: ['ygg-foundation', 'ygg-entries', 'ygg-skeleton', 'ygg-profile', 'ygg-scenes', 'ygg-edit']},
  {id: 'trace', name: 'ygg trace', board: 'worldbuild', mode: 'Read-only', anchor: 'trace', summary: 'Traces two-way references, provenance entries, and anomalies for nine object types before structural edits', syntax: 'ygg trace <worldbook-dir> <object-key> [--json]', skills: ['ygg-edit', 'ygg-skeleton']},
  {id: 'if', name: 'ygg if', board: 'worldbuild', mode: 'Read-only', anchor: 'if', summary: 'Compares default timeline outcomes against alternate branches, plans, or disabled character groups', syntax: 'ygg if <worldbook-dir> [--worldline <id>] [--plan <id>] [--branch <event>:<branch>]', skills: ['ygg-skeleton', 'ygg-edit', 'ygg-playtest']},
  {id: 'preview', name: 'ygg preview', board: 'worldbuild', mode: 'Read-only', anchor: 'preview', summary: 'Seals the timeline read-only and previews the profile, abilities, equipment, and state written on first appearance', syntax: 'ygg preview <worldbook-dir> <group-id> [--plan <id>] [--show-state] [--json]', skills: ['ygg-skeleton', 'ygg-profile']},
  {id: 'context', name: 'ygg context', board: 'worldbuild', mode: 'Read-only', anchor: 'context', summary: 'Simulates a scene and outputs rendered routed context, per-section character counts, and budget audits', syntax: 'ygg context <worldbook-dir> [--plan <id>] [--location <id>] [--present <id>]', skills: ['ygg-scenes', 'ygg-edit']},
  {id: 'tree', name: 'ygg tree', board: 'worldbuild', mode: 'Read-only/Export', anchor: 'tree', summary: 'Exports a deterministic Markdown event tree with dialogue candidates and missing-line perspective statistics', syntax: 'ygg tree <worldbook-dir> [--out <file>] [--stats-only] [--json]', skills: ['ygg-skeleton', 'ygg-scenes']},
  {id: 'map', name: 'ygg map', board: 'worldbuild', mode: 'Read-only', anchor: 'map', summary: 'Inspects location trees, computes distances and travel durations, slices space, and validates static safe SVGs', syntax: 'ygg map <tree|distance|slice|canvas|validate-svg> ...', skills: ['ygg-map']},
  {id: 'status', name: 'ygg status', board: 'worldbuild', mode: 'Read-only', anchor: 'status', summary: 'Reports read-only progress across layers 0 to 5, remaining gaps, static check summary, and next skill', syntax: 'ygg status [project-or-worldbook-dir] [--json]', skills: ['ygg-guide']},
  {id: 'init', name: 'ygg init', board: 'worldbuild', mode: 'Write', anchor: 'init', summary: 'Scaffolds a new English-schema project skeleton with four baseline declarations (--legacy-zh for legacy Chinese), passing static checks immediately', syntax: 'ygg init <project-dir> [--era-prefix <prefix>] [--legacy-zh] [--force] [--json]', skills: ['ygg-foundation']},
  {id: 'format', name: 'ygg format', board: 'worldbuild', mode: 'Check/Write', anchor: 'format', summary: 'Normalizes Worldbook YAML indentation, collection style, and key ordering; check-only by default', syntax: 'ygg format <worldbook-dir> [--check | --write] [--json]', skills: ['ygg-edit', 'ygg-scenes']},
  {id: 'migrate', name: 'ygg migrate', board: 'worldbuild', mode: 'Dry-run/Write', anchor: 'migrate', summary: 'Migrates legacy Chinese projects to the canonical English schema with --to-english, or hoists shared basic info and deduplicates inherited initial abilities', syntax: 'ygg migrate <project-or-worldbook-dir> [--to-english [--iso-dates] [--clean-en-ban-prefix]] [--dry-run] [--multi-only] [--json]', skills: ['ygg-profile', 'ygg-edit']},
  {id: 'play', name: 'ygg play', board: 'play', mode: 'Read/Write', anchor: 'play', summary: 'Manages multi-save interactive roleplay, background state updates, undo turn, cast queries, and chapter export', syntax: 'ygg play <inspect|sandbox-init|card-init|context|stage|keep-prompt|commit|undo|cast|config|export> ...', skills: ['ygg-play']},
  {id: 'novel', name: 'ygg novel', board: 'novel', mode: 'Read/Write', anchor: 'novel', summary: 'Manages storyline chapters, Continuity Check, Sync to Worldbook, roleplay links, and multi-format export', syntax: 'ygg novel <init|list|new|branch|context|check|sync-prompt|sync-apply|play|adapt|export|config> ...', skills: ['ygg-novel']},
  {id: 'norms', name: 'ygg norms', board: 'novel', mode: 'Read/Write', anchor: 'norms', summary: 'Manages Writing Rules, prose style, and narration preset pools, defaults, and SillyTavern preset imports', syntax: 'ygg norms <list|show|save|delete|use|import-st> ...', skills: ['ygg-novel', 'ygg-play']},
  {id: 'pack', name: 'ygg pack', board: 'adapter', mode: 'Write', anchor: 'pack', summary: 'Validates card manifest, themes, and opening commands, packing the Worldbook and pure JS engine into a Character Card JSON', syntax: 'ygg pack [project-dir] [--face <manifest>] [--prepare-only] [--compatible <fingerprint>]', skills: ['ygg-pack', 'ygg-theme', 'ygg-playtest']},
  {id: 'unpack', name: 'ygg unpack', board: 'adapter', mode: 'Write', anchor: 'unpack', summary: 'Statically parses a Character Card JSON or PNG, verifies the Worldbook hash, and restores an editable project folder', syntax: 'ygg unpack <card-file> -o <output-dir> [--force] [--json]', skills: ['ygg-migrate', 'ygg-canonize']},
  {id: 'mcp', name: 'ygg mcp', board: 'worldbuild', mode: 'Read/Write', anchor: 'mcp', summary: 'Runs the zero-dependency stdio MCP server with deferred binding, read-only mode, and skills resources', syntax: 'ygg mcp [--project <project-dir>] [--skills-dir <skills-dir>] [--read-only] [--help]', skills: ['ygg-guide']},
];

const SKILL_DEFS = [
  {id: 'ygg-guide', name: '创作引导', board: 'worldbuild', summary: '进场诊断项目第 0 至 5 层进度并按顺序调度其余分层技能，支持原创轻起步', commands: ['status'], doc: {doc: 'docs/作者指南.md', anchor: '协作方式', label: '协作方式'}},
  {id: 'ygg-read', name: '资料通读', board: 'worldbuild', summary: '通读原作文本或访谈梳理原创设定，产出分卷坐标、活词表与五份全局总账', commands: [], doc: {doc: 'docs/作者指南.md', anchor: '第-0-层全局总账', label: '第 0 层全局总账'}},
  {id: 'ygg-foundation', name: '基础设定', board: 'worldbuild', summary: '编写世界书声明（纪年、等级、能力、标记、变量）与世界概况、扮演准则', commands: ['init', 'check'], doc: {doc: 'docs/作者指南.md', anchor: '第-1-层基础设定', label: '第 1 层基础设定'}},
  {id: 'ygg-entries', name: '公共条目', board: 'worldbuild', summary: '按一物一地一技粒度构建地点、势力、技能、装备条目库与分类说明文件', commands: ['check'], doc: {doc: 'docs/作者指南.md', anchor: '第-2-层公共条目', label: '第 2 层公共条目'}},
  {id: 'ygg-skeleton', name: '故事骨架', board: 'worldbuild', summary: '搭建角色组、最小档案壳、事件树、事件串、分支与开局方案并执行审树检查', commands: ['check', 'trace', 'if', 'preview', 'tree'], doc: {doc: 'docs/作者指南.md', anchor: '第-3-层故事骨架', label: '第 3 层故事骨架'}},
  {id: 'ygg-profile', name: '角色档案', board: 'worldbuild', summary: '补实组级基线、分期基本信息与角色印象，严格把守不串期与不写死状态红线', commands: ['check', 'preview', 'migrate'], doc: {doc: 'docs/作者指南.md', anchor: '第-4-层角色档案', label: '第 4 层角色档案'}},
  {id: 'ygg-scenes', name: '事件正文', board: 'worldbuild', summary: '回查原文补实事件正文与角色位置，收入说话角色原台词并核对路由预算', commands: ['tree', 'context', 'format', 'check'], doc: {doc: 'docs/作者指南.md', anchor: '第-4-层事件正文', label: '第 4 层事件正文'}},
  {id: 'ygg-edit', name: '局部修订', board: 'worldbuild', summary: '按设定级、结构级、文本级执行最小修订，先跑引用排查再同步受影响文件', commands: ['trace', 'if', 'context', 'format', 'migrate', 'check'], doc: {doc: 'docs/作者指南.md', anchor: '局部修订', label: '局部修订'}},
  {id: 'ygg-map', name: '空间地图', board: 'worldbuild', summary: '可选技能：配置物理尺度、地点三维坐标、通道网络与静态安全 SVG 底图', commands: ['map'], doc: {doc: 'docs/创作指南.md', anchor: '空间地图', label: '空间地图'}},
  {id: 'ygg-play', name: '扮演', board: 'play', summary: '驱动从零设定或载入世界书的互动扮演、后台状态更新、偏好调整与续章导出', commands: ['play', 'norms'], doc: {doc: 'docs/创作指南.md', anchor: '扮演工作流', label: '扮演工作流'}},
  {id: 'ygg-novel', name: '写作', board: 'novel', summary: '管理卷章与分支故事线、无剧透视角续写、防吃书校验、同步设定与成书导出', commands: ['novel', 'norms'], doc: {doc: 'docs/创作指南.md', anchor: '写作工作流', label: '写作工作流'}},
  {id: 'ygg-migrate', name: '角色卡迁移', board: 'adapter', summary: '纯静态拆解普通酒馆角色卡或独立世界书 JSON，产出映射对账表与同构总账', commands: ['unpack'], doc: {doc: 'docs/作者指南.md', anchor: '迁移旧卡sillytavern-可选扩展', label: '迁移旧卡'}},
  {id: 'ygg-theme', name: '外观定制', board: 'adapter', summary: '编写与校验 SillyTavern 导出专属外观主题（声明式变量与限定作用域 CSS）', commands: ['pack'], doc: {doc: 'docs/作者指南.md', anchor: '外观定制', label: '外观定制'}},
  {id: 'ygg-pack', name: '角色卡打包', board: 'adapter', summary: '定稿 card.yaml 并执行打包校验，确认开场演练通过且不含作者资料路径', commands: ['pack'], doc: {doc: 'docs/作者指南.md', anchor: '第-5-层角色卡打包', label: '第 5 层角色卡打包'}},
  {id: 'ygg-playtest', name: '角色卡检查', board: 'adapter', summary: '只读挂载成品卡执行五维推演检查，排查剧透、分支覆盖与预算淘汰曲线', commands: ['if', 'pack'], doc: {doc: 'docs/作者指南.md', anchor: '大卡检查可选', label: '大卡检查'}},
  {id: 'ygg-canonize', name: '导入聊天记录', board: 'adapter', summary: '将外部酒馆聊天记录去噪提炼、做冲突消歧与兼容评估后写入世界书', commands: ['unpack'], doc: {doc: 'docs/作者指南.md', anchor: '局部修订', label: '导入聊天记录说明'}},
];

const SKILL_DEFS_EN = [
  {id: 'ygg-guide', name: 'Authoring Guide', board: 'worldbuild', summary: 'Diagnoses project progress across layers 0 to 5 and orchestrates the layered skills', commands: ['status'], doc: {doc: 'docs/en/authoring-guide.md', anchor: 'collaboration-mode', label: 'Collaboration mode'}},
  {id: 'ygg-read', name: 'Source Intake', board: 'worldbuild', summary: 'Reads source texts or interviews to produce chapter maps, glossaries, and five global ledgers', commands: [], doc: {doc: 'docs/en/authoring-guide.md', anchor: 'layer-0-global-ledgers', label: 'Layer 0 global ledgers'}},
  {id: 'ygg-foundation', name: 'Foundation', board: 'worldbuild', summary: 'Authors Worldbook declarations (calendar, ranks, abilities, flags, variables) and world overview', commands: ['init', 'check'], doc: {doc: 'docs/en/authoring-guide.md', anchor: 'layer-1-foundation', label: 'Layer 1 foundation'}},
  {id: 'ygg-entries', name: 'Shared Entries', board: 'worldbuild', summary: 'Builds one-concept-per-file entry libraries for locations, factions, skills, and equipment', commands: ['check'], doc: {doc: 'docs/en/authoring-guide.md', anchor: 'layer-2-shared-entries', label: 'Layer 2 shared entries'}},
  {id: 'ygg-skeleton', name: 'Story Skeleton', board: 'worldbuild', summary: 'Sets up character groups, profile shells, event trees, arcs, branches, and opening plans', commands: ['check', 'trace', 'if', 'preview', 'tree'], doc: {doc: 'docs/en/authoring-guide.md', anchor: 'layer-3-story-skeleton', label: 'Layer 3 story skeleton'}},
  {id: 'ygg-profile', name: 'Character Profiles', board: 'worldbuild', summary: 'Completes group baselines, staged basic info, and Character Voice & Persona without era leakage', commands: ['check', 'preview', 'migrate'], doc: {doc: 'docs/en/authoring-guide.md', anchor: 'layer-4-character-profiles', label: 'Layer 4 character profiles'}},
  {id: 'ygg-scenes', name: 'Event Prose', board: 'worldbuild', summary: 'Fills in event prose and Character Perspectives with verbatim quotes and checks routing budgets', commands: ['tree', 'context', 'format', 'check'], doc: {doc: 'docs/en/authoring-guide.md', anchor: 'layer-4-event-prose', label: 'Layer 4 event prose'}},
  {id: 'ygg-edit', name: 'Scoped Edit', board: 'worldbuild', summary: 'Performs minimal schema, structural, or prose revisions after running reference traces', commands: ['trace', 'if', 'context', 'format', 'migrate', 'check'], doc: {doc: 'docs/en/authoring-guide.md', anchor: 'scoped-revisions', label: 'Scoped revisions'}},
  {id: 'ygg-map', name: 'Spatial Maps', board: 'worldbuild', summary: 'Optional skill for physical scales, 3D location coordinates, channels, and static safe SVG maps', commands: ['map'], doc: {doc: 'docs/en/creative-guide.md', anchor: 'spatial-maps', label: 'Spatial maps'}},
  {id: 'ygg-play', name: 'Roleplay', board: 'play', summary: 'Drives sandbox or Worldbook roleplay, background state updates, preferences, and chapter export', commands: ['play', 'norms'], doc: {doc: 'docs/en/creative-guide.md', anchor: 'roleplay-workflow', label: 'Roleplay workflow'}},
  {id: 'ygg-novel', name: 'Writing', board: 'novel', summary: 'Manages storylines, spoiler-free continuation, Continuity Check, Sync to Worldbook, and export', commands: ['novel', 'norms'], doc: {doc: 'docs/en/creative-guide.md', anchor: 'writing-workflow', label: 'Writing workflow'}},
  {id: 'ygg-migrate', name: 'Card Migration', board: 'adapter', summary: 'Statically unpacks legacy SillyTavern cards or lorebook JSON into mapping tables and ledgers', commands: ['unpack'], doc: {doc: 'docs/en/authoring-guide.md', anchor: 'migrating-an-existing-card-optional-sillytavern-extension', label: 'Migrating existing cards'}},
  {id: 'ygg-theme', name: 'Theme Customization', board: 'adapter', summary: 'Authors and checks declarative token themes and scoped CSS for SillyTavern card exports', commands: ['pack'], doc: {doc: 'docs/en/authoring-guide.md', anchor: 'theme-customization', label: 'Theme customization'}},
  {id: 'ygg-pack', name: 'Card Packing', board: 'adapter', summary: 'Finalizes card manifests, validates dry-run openings, and ensures no author-note paths leak', commands: ['pack'], doc: {doc: 'docs/en/authoring-guide.md', anchor: 'layer-5-character-card-packing', label: 'Layer 5 card packing'}},
  {id: 'ygg-playtest', name: 'Card Audit', board: 'adapter', summary: 'Mounts packed cards read-only to test spoilers, branch coverage, and budget eviction curves', commands: ['if', 'pack'], doc: {doc: 'docs/en/authoring-guide.md', anchor: 'large-card-audit-optional', label: 'Large card audit'}},
  {id: 'ygg-canonize', name: 'Import Chat History', board: 'adapter', summary: 'Denoises, disambiguates, and commits external SillyTavern chat logs back into the Worldbook', commands: ['unpack'], doc: {doc: 'docs/en/authoring-guide.md', anchor: 'scoped-revisions', label: 'Chat-history import notes'}},
];

const compareCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const toPosix = p => p.split(path.sep).join('/');

async function isRegularFile(filePath) {
  try {
    return (await fs.stat(filePath)).isFile();
  } catch {
    return false;
  }
}

async function walkMarkdown(absRoot, relDir) {
  const start = path.join(absRoot, relDir);
  try {
    if (!(await fs.stat(start)).isDirectory()) return [];
  } catch {
    return [];
  }
  const out = [];
  async function visit(currentAbs, currentRel) {
    const entries = await fs.readdir(currentAbs, {withFileTypes: true});
    entries.sort((a, b) => compareCodePoint(a.name, b.name));
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const nextRel = toPosix(path.join(currentRel, entry.name));
      const nextAbs = path.join(currentAbs, entry.name);
      if (entry.isDirectory()) {
        if (nextRel === 'docs/归档') continue;
        await visit(nextAbs, nextRel);
      } else if (entry.isFile() && entry.name.endsWith('.md')) {
        out.push(nextRel);
      }
    }
  }
  await visit(start, toPosix(relDir));
  return out;
}

function buildShortTitle(docId, fullTitle) {
  if (docId === 'docs/README.md') return '文档总览';
  if (docId === 'client/README.zh-CN.md') return '客户端文档';
  if (docId === 'client/DESIGN.md') return '设计规范';
  if (docId === 'presets/README.zh-CN.md') return '预设说明';
  if (docId === 'CHANGELOG.md') return '更新日志';
  if (docId === 'docs/参考/小说.md') return '参考：写作目录';
  if (docId === 'docs/en/README.md') return 'Documentation';
  if (docId === 'docs/en/overview.md') return 'Product Overview';
  if (docId === 'docs/en/00-architecture.md') return 'Architecture Overview';
  if (docId === 'client/README.md') return 'Client README';
  if (docId === 'client/DESIGN.en.md') return 'Design Guidelines';
  if (docId === 'presets/README.md') return 'Preset Notes';
  if (docId === 'docs/en/reference/novel.md') return 'Reference: Writing Directory';
  return fullTitle.replace(/`([^`]*)`/g, '$1').trim();
}

function buildEdgeList(docIds, rawRendered) {
  const localSet = new Set(docIds);
  const edgeMap = new Map();
  for (const fromId of docIds) {
    const rendered = rawRendered.get(fromId);
    for (const link of rendered.resolvedLinks) {
      if (link.kind !== 'doc' || link.to === fromId || !localSet.has(link.to)) continue;
      const key = `${fromId}→${link.to}`;
      const existing = edgeMap.get(key) ?? {from: fromId, to: link.to, count: 0, anchors: []};
      existing.count += 1;
      if (link.anchor && !existing.anchors.includes(link.anchor)) existing.anchors.push(link.anchor);
      edgeMap.set(key, existing);
    }
  }
  const edges = [...edgeMap.values()].sort((a, b) => compareCodePoint(`${a.from}→${a.to}`, `${b.from}→${b.to}`));
  const incomingMap = new Map(docIds.map(id => [id, []]));
  const outgoingMap = new Map(docIds.map(id => [id, []]));
  for (const edge of edges) {
    outgoingMap.get(edge.from).push(edge.to);
    incomingMap.get(edge.to).push(edge.from);
  }
  return {edges, incomingMap, outgoingMap};
}

function compileLocaleBundle({
  docGroups,
  navMetaMap,
  routesDef,
  sandboxModules,
  routingSteps,
  skillBoards,
  commandDefs,
  commandDocId,
  skillDefs,
  docSet,
  rawRendered,
  langTag,
}) {
  const groupByDoc = new Map();
  const orderedDocIds = [];
  for (const group of docGroups) {
    for (const f of group.files) {
      if (docSet.has(f)) {
        groupByDoc.set(f, group.id);
        orderedDocIds.push(f);
      }
    }
  }
  const {edges, incomingMap, outgoingMap} = buildEdgeList(orderedDocIds, rawRendered);

  const docs = orderedDocIds.map((docId, index) => {
    const r = rawRendered.get(docId);
    const shortTitle = buildShortTitle(docId, r.title);
    const navMeta = navMetaMap[docId] ?? {};
    return {
      id: docId,
      lang: langTag,
      order: index,
      group: groupByDoc.get(docId),
      title: r.title,
      shortTitle,
      navLabel: navMeta.label ?? shortTitle,
      navCode: navMeta.code ?? '',
      summary: r.summary,
      charCount: r.charCount,
      headings: r.headings,
      anchors: r.anchors,
      incoming: incomingMap.get(docId),
      outgoing: outgoingMap.get(docId),
      sections: r.sections,
      plainText: r.plainText,
      html: r.html,
    };
  });

  const groups = docGroups.map(g => ({
    id: g.id,
    code: g.code,
    label: g.label,
    shortLabel: g.shortLabel,
    description: g.description,
    docIds: orderedDocIds.filter(id => groupByDoc.get(id) === g.id),
  })).filter(g => g.docIds.length > 0);

  const routes = routesDef.map(r => ({
    ...r,
    docs: r.docs.filter(id => docSet.has(id)),
  }));

  const commands = commandDefs.map(c => ({
    ...c,
    doc: commandDocId,
  }));

  const skills = skillDefs.map(s => ({
    ...s,
    url: `${SKILLS_REPO_URL}/blob/main/skills/${s.id}/SKILL.md`,
  }));

  return {
    groups,
    docs,
    edges,
    routes,
    sandboxModules,
    routingSteps,
    skillBoards,
    commands,
    skills,
  };
}

export async function collectSiteData(repoRoot) {
  const absRoot = path.resolve(repoRoot);

  // 1. Discover all 55 site Markdown files (root README.md and README.zh-CN.md stay on GitHub)
  const discovered = [];
  for (const single of SINGLE_DOC_FILES) {
    if (await isRegularFile(path.join(absRoot, single))) discovered.push(single);
  }
  discovered.push(...await walkMarkdown(absRoot, 'docs'));
  const docIds = [...new Set(discovered)].sort(compareCodePoint);
  const docSet = new Set(docIds);

  const zhGroupIds = new Set(DOC_GROUPS.flatMap(g => g.files));
  const enGroupIds = new Set(DOC_GROUPS_EN.flatMap(g => g.files));

  // 2. Discover unique static assets under docs/assets/
  const assetDir = path.join(absRoot, 'docs', 'assets');
  const assetFiles = [];
  const assetMap = new Map();
  try {
    const entries = await fs.readdir(assetDir, {withFileTypes: true});
    entries.sort((a, b) => compareCodePoint(a.name, b.name));
    for (const entry of entries) {
      if (!entry.isFile() || entry.name.startsWith('.')) continue;
      const repoPath = `docs/assets/${entry.name}`;
      const builtPath = `media/${entry.name}`;
      assetFiles.push({repoPath, builtPath, name: entry.name});
      assetMap.set(repoPath, builtPath);
    }
  } catch {
    // Allow minimal temp test repos without docs/assets/
  }

  // 3. Optional extra non-md local files linked from README/docs
  const fileEntries = [];
  const fileMap = new Map();
  for (const rel of EXTRA_REPO_FILES) {
    if (await isRegularFile(path.join(absRoot, rel))) {
      const baseName = path.posix.basename(rel);
      const builtPath = `files/${baseName}`;
      fileEntries.push({repoPath: rel, builtPath, name: baseName});
      fileMap.set(rel, builtPath);
    }
  }

  // 4. Read package.json version, hero particle tree SVG & skills-lock.json metadata
  const pkgRaw = JSON.parse(await fs.readFile(path.join(absRoot, 'package.json'), 'utf8'));
  let heroTreeSvg = '';
  const heroSvgPath = path.join(absRoot, 'docs', 'assets', 'hero-light.svg');
  if (await isRegularFile(heroSvgPath)) {
    const heroRaw = await fs.readFile(heroSvgPath, 'utf8');
    const firstGroup = heroRaw.match(/<g>([\s\S]*?)<\/g>/);
    if (firstGroup) {
      heroTreeSvg = firstGroup[1]
        .replace(/fill="#141413"/gi, 'fill="currentColor"')
        .trim();
    }
  }
  const skillsLockPath = path.join(absRoot, 'client', 'skills-lock.json');
  let skillsMeta = {tag: 'v0.4.0', skillsCount: 16, skillIds: SKILL_DEFS.map(s => s.id)};
  if (await isRegularFile(skillsLockPath)) {
    const lock = JSON.parse(await fs.readFile(skillsLockPath, 'utf8'));
    const lockedIds = [...new Set(
      (lock.files ?? [])
        .map(f => /^skills\/([^/]+)\//.exec(f.path)?.[1])
        .filter(Boolean),
    )].sort(compareCodePoint);
    skillsMeta = {
      tag: lock.tag ?? 'v0.4.0',
      skillsCount: lock.skillsCount ?? lockedIds.length,
      skillIds: lockedIds,
    };
    const expectedIds = SKILL_DEFS.map(s => s.id).sort(compareCodePoint);
    if (JSON.stringify(lockedIds) !== JSON.stringify(expectedIds)) {
      throw new Error(`技能矩阵与 client/skills-lock.json 不一致：${lockedIds.join(', ')}`);
    }
  }

  // 5. Render every unique document in deterministic order
  const orderedAllIds = [];
  for (const g of DOC_GROUPS) {
    for (const f of g.files) {
      if (docSet.has(f) && !orderedAllIds.includes(f)) orderedAllIds.push(f);
    }
  }
  for (const g of DOC_GROUPS_EN) {
    for (const f of g.files) {
      if (docSet.has(f) && !orderedAllIds.includes(f)) orderedAllIds.push(f);
    }
  }
  for (const f of docIds) {
    if (!orderedAllIds.includes(f)) orderedAllIds.push(f);
  }

  const rawRendered = new Map();
  const anchorsByDoc = new Map();
  let totalAssetRefCount = 0;

  for (const docId of orderedAllIds) {
    const text = await fs.readFile(path.join(absRoot, docId), 'utf8');
    const docLang = (enGroupIds.has(docId) && !zhGroupIds.has(docId)) ? 'en' : 'zh';
    const rendered = renderMarkdownDoc(docId, text, {docSet, assetMap, fileMap, repoUrl: REPO_URL, docLang});
    rawRendered.set(docId, rendered);
    anchorsByDoc.set(docId, new Set(rendered.anchors));
    totalAssetRefCount += rendered.assetRefs.length;
  }

  // 6. Validate every internal link, anchor, and docPairs bijection across all 55 docs
  const validationErrors = [];
  for (const fromId of orderedAllIds) {
    const rendered = rawRendered.get(fromId);
    for (const link of rendered.resolvedLinks) {
      if (link.kind === 'unknown') {
        validationErrors.push(`失效内部链接 ${fromId} -> ${link.raw}`);
        continue;
      }
      if (link.kind === 'doc') {
        const targetAnchors = anchorsByDoc.get(link.to);
        if (link.anchor && (!targetAnchors || !targetAnchors.has(link.anchor))) {
          validationErrors.push(`失效内部锚点 ${fromId} -> ${link.raw} (#${link.anchor})`);
        }
      }
    }
  }

  const checkDocLink = (sourceLabel, ref) => {
    if (!docSet.has(ref.doc)) {
      if (docIds.length >= 20) validationErrors.push(`${sourceLabel} 引用文档不存在：${ref.doc}`);
      return;
    }
    if (ref.anchor && !anchorsByDoc.get(ref.doc)?.has(ref.anchor)) {
      validationErrors.push(`${sourceLabel} 引用锚点不存在：${ref.doc}#${ref.anchor}`);
    }
  };

  for (const cmd of COMMAND_DEFS) checkDocLink(`命令 ${cmd.name}`, {doc: 'docs/参考/命令.md', anchor: cmd.anchor});
  for (const sk of SKILL_DEFS) checkDocLink(`技能 ${sk.id}`, sk.doc);
  for (const mod of SANDBOX_MODULES) {
    for (const ref of mod.docLinks) checkDocLink(`沙盘 ${mod.name}`, ref);
  }
  for (const step of ROUTING_STEPS) {
    for (const ref of step.docLinks) checkDocLink(`路由工序 ${step.name}`, ref);
  }

  for (const cmd of COMMAND_DEFS_EN) checkDocLink(`Command ${cmd.name}`, {doc: 'docs/en/reference/cli.md', anchor: cmd.anchor});
  for (const sk of SKILL_DEFS_EN) checkDocLink(`Skill ${sk.id}`, sk.doc);
  for (const mod of SANDBOX_MODULES_EN) {
    for (const ref of mod.docLinks) checkDocLink(`Sandbox ${mod.id}`, ref);
  }
  for (const step of ROUTING_STEPS_EN) {
    for (const ref of step.docLinks) checkDocLink(`Routing step ${step.id}`, ref);
  }

  if (docIds.length >= 40) {
    for (const [zhId, enId] of DOC_PAIR_TUPLES) {
      if (!docSet.has(zhId)) validationErrors.push(`docPairs 缺少中文文档：${zhId}`);
      if (!docSet.has(enId)) validationErrors.push(`docPairs 缺少英文文档：${enId}`);
      if (DOC_PAIRS[zhId] !== enId || DOC_PAIRS[enId] !== zhId) {
        validationErrors.push(`docPairs 双向映射不一致：${zhId} <-> ${enId}`);
      }
    }
  }

  // 7. Compile symmetric zh and en locale bundles + top-level compatibility dataset
  const localeZh = compileLocaleBundle({
    docGroups: DOC_GROUPS,
    navMetaMap: NAV_META_ZH,
    routesDef: READING_ROUTES,
    sandboxModules: SANDBOX_MODULES,
    routingSteps: ROUTING_STEPS,
    skillBoards: SKILL_BOARDS,
    commandDefs: COMMAND_DEFS,
    commandDocId: 'docs/参考/命令.md',
    skillDefs: SKILL_DEFS,
    docSet,
    rawRendered,
    langTag: 'zh',
  });

  const localeEn = compileLocaleBundle({
    docGroups: DOC_GROUPS_EN,
    navMetaMap: NAV_META_EN,
    routesDef: READING_ROUTES_EN,
    sandboxModules: SANDBOX_MODULES_EN,
    routingSteps: ROUTING_STEPS_EN,
    skillBoards: SKILL_BOARDS_EN,
    commandDefs: COMMAND_DEFS_EN,
    commandDocId: 'docs/en/reference/cli.md',
    skillDefs: SKILL_DEFS_EN,
    docSet,
    rawRendered,
    langTag: 'en',
  });

  const {edges: allEdges, incomingMap: allIncoming, outgoingMap: allOutgoing} = buildEdgeList(orderedAllIds, rawRendered);
  const zhGroupMap = new Map(localeZh.docs.map(d => [d.id, d.group]));
  const enGroupMap = new Map(localeEn.docs.map(d => [d.id, d.group]));

  const allDocs = orderedAllIds.map((docId, index) => {
    const r = rawRendered.get(docId);
    const inZh = zhGroupIds.has(docId);
    const inEn = enGroupIds.has(docId);
    const shortTitle = buildShortTitle(docId, r.title);
    const navMeta = (inEn && !inZh ? NAV_META_EN[docId] : NAV_META_ZH[docId]) ?? {};
    return {
      id: docId,
      lang: inZh && inEn ? 'both' : (inEn ? 'en' : 'zh'),
      order: index,
      group: zhGroupMap.get(docId) ?? enGroupMap.get(docId) ?? 'reference',
      title: r.title,
      shortTitle,
      navLabel: navMeta.label ?? shortTitle,
      navCode: navMeta.code ?? '',
      summary: r.summary,
      charCount: r.charCount,
      headings: r.headings,
      anchors: r.anchors,
      incoming: allIncoming.get(docId),
      outgoing: allOutgoing.get(docId),
      sections: r.sections,
      plainText: r.plainText,
      html: r.html,
    };
  });

  const data = {
    meta: {
      title: 'Yggdrasill',
      version: pkgRaw.version ?? '1.4.0',
      repoUrl: REPO_URL,
      skillsRepoUrl: SKILLS_REPO_URL,
      skillsTag: skillsMeta.tag,
      skillsCount: skillsMeta.skillsCount,
      docCount: allDocs.length,
      zhDocCount: localeZh.docs.length,
      enDocCount: localeEn.docs.length,
      edgeCount: allEdges.length,
      zhEdgeCount: localeZh.edges.length,
      enEdgeCount: localeEn.edges.length,
      assetFileCount: assetFiles.length,
      assetRefCount: totalAssetRefCount,
      commandCount: localeZh.commands.length,
      heroTreeSvg,
    },
    docPairs: DOC_PAIRS,
    locales: {
      zh: localeZh,
      en: localeEn,
    },
    groups: localeZh.groups,
    docs: allDocs,
    edges: allEdges,
    routes: localeZh.routes,
    sandboxModules: localeZh.sandboxModules,
    routingSteps: localeZh.routingSteps,
    skillBoards: localeZh.skillBoards,
    commands: localeZh.commands,
    skills: localeZh.skills,
  };

  return {
    data,
    assetFiles,
    fileEntries,
    validationErrors,
  };
}
