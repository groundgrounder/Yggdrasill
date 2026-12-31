/**
 * Single-source-of-truth dataset compiler for the Yggdrasill docs site.
 * Reads the 28 checked Markdown documents (excluding root README.md), static assets,
 * client/skills-lock.json, and docs/参考/命令.md, producing structured workspace,
 * routing, matrix, and full-text search metadata.
 */

import * as fs from 'node:fs/promises';
import path from 'node:path';
import {renderMarkdownDoc} from './markdown.mjs';

export const REPO_URL = 'https://github.com/groundgrounder/Yggdrasill';
export const SKILLS_REPO_URL = 'https://github.com/groundgrounder/yggdrasill-skills';

const SINGLE_DOC_FILES = [
  'CHANGELOG.md',
  'presets/README.md',
  'client/README.md',
  'client/DESIGN.md',
];

const EXTRA_REPO_FILES = [
  'LICENSE',
  'NOTICE',
  'presets/yggdrasill.json',
  'client/lib/l10n/copy-glossary.json',
];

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
      'client/README.md',
      'client/DESIGN.md',
      'presets/README.md',
      'CHANGELOG.md',
    ],
  },
];

const NAV_META = {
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
  'client/README.md': {code: 'APP', label: '客户端文档'},
  'client/DESIGN.md': {code: 'UI', label: '设计规范'},
  'presets/README.md': {code: 'CARD', label: '预设说明'},
  'CHANGELOG.md': {code: 'LOG', label: '更新日志'},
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
      'client/README.md',
      'client/DESIGN.md',
    ],
  },
];

export const SKILL_BOARDS = [
  {id: 'worldbuild', label: '世界构筑', description: '从立项通读、声明建模到骨架正文与空间地图'},
  {id: 'play', label: '扮演', description: '多存档互动扮演、后台状态维护与续章导出'},
  {id: 'novel', label: '写作', description: '故事线卷章管理、防吃书校验、同步设定与成书导出'},
  {id: 'adapter', label: 'SillyTavern 适配', description: '旧卡拆解迁移、主题定制、打包校验与聊天导入'},
];

export const SANDBOX_MODULES = [
  {
    id: 'worldbook',
    name: '世界书/',
    kind: 'dir',
    tag: '核心底座',
    zone: 'engine',
    boundary: '计入世界书哈希',
    brief: '五层设定、多期档案、事件树与空间声明',
    summary: '结构化设定、多期角色档案、事件树、开局方案与空间坐标声明的单一事实源。',
    structure: [
      '世界书/',
      '├── 设定/      # 纪年、等级、能力、剧情标记、条目库、空间',
      '├── 角色/      # 角色组.yaml、组级基本信息、分期档案',
      '├── 历史/      # 事件/、事件串/、世界线/、开局方案/',
      '├── 地点/      # 上下级树、坐标、通道与独立空间',
      '└── 世界概况/  # 全局文本容器与扮演准则/',
    ].join('\n'),
    clientEntry: '左侧「世界」面板（事件树、关系图、角色档案、分支推演、上下文预览、地图）与「文件」面板',
    cliEntry: 'ygg check / trace / if / preview / context / tree / map / format / migrate',
    docLinks: [
      {doc: 'docs/01-世界书.md', anchor: '目录', label: '世界书目录约定'},
      {doc: 'docs/参考/世界书.md', anchor: '', label: '世界书字段参考'},
    ],
  },
  {
    id: 'novel',
    name: '小说/',
    kind: 'dir',
    tag: '写作稿件',
    zone: 'creative',
    boundary: '独立于世界书哈希',
    brief: '平权故事线、自然序章节与创作笔记目录',
    summary: '平级存放的纯文本写作目录，按自然数字序维护初始故事线、分支故事线与大纲笔记。',
    structure: [
      '小说/',
      '├── 书目.yaml  # 书名、作者、排序覆写、默认规范绑定',
      '├── 正文/      # 初始故事线（卷目录、单文件章、多场景）',
      '├── 番外/      # 分支故事线（各含 支线.yaml 历史选择）',
      '└── 笔记/      # 大纲备忘（导出成书自动排除）',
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
    name: '规范/',
    kind: 'dir',
    tag: '预设池',
    zone: 'creative',
    boundary: '独立于世界书哈希',
    brief: '作品级文本规范、文风与旁白纯文本预设池',
    summary: '作品级创作规范多预设池，供写作与扮演共同继承；内置 9 套只读基线，按「作品 > 全局 > 内置」解析。',
    structure: [
      '规范/',
      '├── 配置.yaml  # 作品默认文本规范与文风绑定',
      '├── 文本规范/  # 自定义文本规范预设（.md）',
      '├── 文风/      # 自定义文风预设（.md）',
      '└── 旁白/      # 自定义旁白预设（.md）',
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
      '├── session.json  # 标题、模式、living 开关、扮演偏好',
      '├── state.json    # 当前有效本局状态',
      '├── chat.jsonl    # 对话记录（JSON Lines）',
      '├── floors/       # 0000.json 起逐轮完整快照',
      '└── 世界书/       # 本局隔离副本（可按需启用）',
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
    name: '地图/',
    kind: 'dir',
    tag: '空间底图',
    zone: 'creative',
    boundary: '独立于世界书哈希',
    brief: '离线静态安全 SVG 或本地位图空间底图',
    summary: '存放静态安全 SVG 或本地位图底图；物理边界、坐标与通道仍以世界书空间声明为准。',
    structure: [
      '地图/',
      '├── 天下.svg  # 经 validate-svg 校验的静态安全矢量图',
      '├── 区域.svg  # 按父地点层级绑定的区域底图',
      '└── 局部.png  # 可选本地位图底图',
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
    name: '外观/',
    kind: 'dir',
    tag: '可选扩展',
    zone: 'export',
    boundary: '可选打包资产',
    brief: '导出 SillyTavern 角色卡专属声明式主题包',
    summary: '可选的 SillyTavern 导出专属外观主题包（声明式变量与限定作用域 CSS，不进入世界书哈希）。',
    structure: [
      '外观/',
      '├── 主题.yaml  # 单套主题元数据与语义变量',
      '└── 样式.css   # 限定作用域样式（禁用脚本与外链）',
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
    name: '卡面.yaml',
    kind: 'file',
    tag: '可选文件',
    zone: 'export',
    boundary: '可选打包资产',
    brief: 'SillyTavern 角色卡元数据与开场配置',
    summary: 'SillyTavern 导出角色卡的稳定元数据清单，包含卡ID、卡版本、描述、纯正文开场白与默认开局。',
    structure: [
      '卡ID: 示例卡',
      '卡版本: 1.0.0',
      '名称: 示例作品',
      '描述: 角色卡简介',
      '开场白: 纯正文开场（不含命令标签）',
      '开局: 默认方案与角色组映射',
    ].join('\n'),
    clientEntry: '左侧「工具」面板（导入角色卡、导出 .png/.zip）与「文件」面板编辑',
    cliEntry: 'ygg pack [项目目录] [--face <卡面文件>] / ygg unpack',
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
      '运行参数:',
      '  经历: {条数: 6, 字符: 3000}',
      '  候选: {条数: 4, 字符: 4000}',
      '  动态伏笔: {条数: 4, 字符: 1500}',
      '  在场角色: {完整人数: 6, 字符: 12000}',
      '  条目字符: 1500',
      '  提及窗口: 2',
    ].join('\n'),
    clientEntry: '左侧「世界 → 上下文预览」查看各区块用量并在「文件」面板微调',
    cliEntry: 'ygg context <世界书目录> --plan <方案ID> --json',
    docLinks: [
      {doc: 'docs/05-路由.md', anchor: '上下文', label: '路由预算机制'},
      {doc: 'docs/参考/路由.md', anchor: '', label: '路由运行参数参考'},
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
    io: '输入：规范/配置.yaml、书目/支线绑定或 session.json → 输出：文本规范、文风预设、自由补充与旁白规则',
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

const COMMAND_DEFS = [
  {
    id: 'check',
    name: 'ygg check',
    board: 'worldbuild',
    mode: '只读',
    anchor: 'check',
    summary: '静态检查声明、引用、档案、事件与文本，并通过封卷与分支抽样校验结构',
    syntax: 'ygg check <世界书目录> [--static-only] [--json]',
    skills: ['ygg-foundation', 'ygg-entries', 'ygg-skeleton', 'ygg-profile', 'ygg-scenes', 'ygg-edit'],
  },
  {
    id: 'trace',
    name: 'ygg trace',
    board: 'worldbuild',
    mode: '只读',
    anchor: 'trace',
    summary: '查询九类对象键的双向引用关系、出处记录与异常，是结构级改动前置工具',
    syntax: 'ygg trace <世界书目录> <对象键> [--json]',
    skills: ['ygg-edit', 'ygg-skeleton'],
  },
  {
    id: 'if',
    name: 'ygg if',
    board: 'worldbuild',
    mode: '只读',
    anchor: 'if',
    summary: '按时间轴末尾对比默认路径与指定分支、方案或停用角色组后的事件差异与影响面',
    syntax: 'ygg if <世界书目录> [--worldline <ID>] [--plan <ID>] [--branch <事件>:<分支>]',
    skills: ['ygg-skeleton', 'ygg-edit', 'ygg-playtest'],
  },
  {
    id: 'preview',
    name: 'ygg preview',
    board: 'worldbuild',
    mode: '只读',
    anchor: 'preview',
    summary: '只读封卷并预览指定角色组首次登场将写入的档案、能力、装备及完整状态',
    syntax: 'ygg preview <世界书目录> <角色组ID> [--plan <ID>] [--show-state] [--json]',
    skills: ['ygg-skeleton', 'ygg-profile'],
  },
  {
    id: 'context',
    name: 'ygg context',
    board: 'worldbuild',
    mode: '只读',
    anchor: 'context',
    summary: '推演指定场景并输出路由渲染正文、各分块字符数与预算审计明细',
    syntax: 'ygg context <世界书目录> [--plan <ID>] [--location <ID>] [--present <ID>]',
    skills: ['ygg-scenes', 'ygg-edit'],
  },
  {
    id: 'tree',
    name: 'ygg tree',
    board: 'worldbuild',
    mode: '只读/导出',
    anchor: 'tree',
    summary: '导出确定性 Markdown 事件树并汇总候选台词与缺台词角色位置统计',
    syntax: 'ygg tree <世界书目录> [--out <文件>] [--stats-only] [--json]',
    skills: ['ygg-skeleton', 'ygg-scenes'],
  },
  {
    id: 'map',
    name: 'ygg map',
    board: 'worldbuild',
    mode: '只读',
    anchor: 'map',
    summary: '查看地点树、计算坐标距离与行程耗时、提取空间切片并校验静态安全 SVG',
    syntax: 'ygg map <tree|distance|slice|canvas|validate-svg> ...',
    skills: ['ygg-map'],
  },
  {
    id: 'status',
    name: 'ygg status',
    board: 'worldbuild',
    mode: '只读',
    anchor: 'status',
    summary: '只读盘点项目第 0 至 5 层构建进度、缺口清单、静态检查摘要与推荐技能',
    syntax: 'ygg status [项目目录或世界书目录] [--json]',
    skills: ['ygg-guide'],
  },
  {
    id: 'init',
    name: 'ygg init',
    board: 'worldbuild',
    mode: '写入',
    anchor: 'init',
    summary: '创建新作品标准分层骨架与四份基础声明，生成后即通过静态检查',
    syntax: 'ygg init <项目目录> [--era-prefix <前缀>] [--force] [--json]',
    skills: ['ygg-foundation'],
  },
  {
    id: 'format',
    name: 'ygg format',
    board: 'worldbuild',
    mode: '检查/写入',
    anchor: 'format',
    summary: '统一世界书 YAML 缩进、集合风格与字段顺序，缺省只检查不改文件',
    syntax: 'ygg format <世界书目录> [--check | --write] [--json]',
    skills: ['ygg-edit', 'ygg-scenes'],
  },
  {
    id: 'migrate',
    name: 'ygg migrate',
    board: 'worldbuild',
    mode: '预演/写入',
    anchor: 'migrate',
    summary: '将单层基本信息等价上提为组级基线并去重沿前置链可继承的初始能力',
    syntax: 'ygg migrate <世界书目录> [--dry-run] [--multi-only] [--json]',
    skills: ['ygg-profile', 'ygg-edit'],
  },
  {
    id: 'play',
    name: 'ygg play',
    board: 'play',
    mode: '读写',
    anchor: 'play',
    summary: '管理多存档互动扮演、后台状态更新、回退一轮、角色状态查询与续章导出',
    syntax: 'ygg play <inspect|sandbox-init|card-init|context|stage|keep-prompt|commit|undo|cast|config|export> ...',
    skills: ['ygg-play'],
  },
  {
    id: 'novel',
    name: 'ygg novel',
    board: 'novel',
    mode: '读写',
    anchor: 'novel',
    summary: '管理故事线卷章、防吃书检查、同步设定回写、扮演联动与多格式导出',
    syntax: 'ygg novel <init|list|new|branch|context|check|sync-prompt|sync-apply|play|adapt|export|config> ...',
    skills: ['ygg-novel'],
  },
  {
    id: 'norms',
    name: 'ygg norms',
    board: 'novel',
    mode: '读写',
    anchor: 'norms',
    summary: '管理文本规范、文风、旁白多预设池、作品默认绑定及导入 SillyTavern 预设',
    syntax: 'ygg norms <list|show|save|delete|use|import-st> ...',
    skills: ['ygg-novel', 'ygg-play'],
  },
  {
    id: 'pack',
    name: 'ygg pack',
    board: 'adapter',
    mode: '写入',
    anchor: '打包ygg-pack',
    summary: '校验卡面、外观与开场命令，将世界书与纯 JS 内核打包为增强角色卡 JSON',
    syntax: 'ygg pack [项目目录] [--face <卡面>] [--prepare-only] [--compatible <指纹>]',
    skills: ['ygg-pack', 'ygg-theme', 'ygg-playtest'],
  },
  {
    id: 'unpack',
    name: 'ygg unpack',
    board: 'adapter',
    mode: '写入',
    anchor: '解包ygg-unpack',
    summary: '纯静态解析成品角色卡 JSON 或 PNG 并核验世界书哈希，还原可编辑本地作品目录',
    syntax: 'ygg unpack <角色卡文件> -o <输出目录> [--force] [--json]',
    skills: ['ygg-migrate', 'ygg-canonize'],
  },
  {
    id: 'mcp',
    name: 'ygg mcp',
    board: 'worldbuild',
    mode: '读写/只读',
    anchor: 'mcp',
    summary: '通过标准输入输出启动零第三方依赖 MCP 服务，支持延迟绑定、只读模式与技能读取',
    syntax: 'ygg mcp [--project <项目目录>] [--skills-dir <技能目录>] [--read-only] [--help]',
    skills: ['ygg-guide'],
  },
];

const SKILL_DEFS = [
  {
    id: 'ygg-guide',
    name: '创作引导',
    board: 'worldbuild',
    summary: '进场诊断项目第 0 至 5 层进度并按顺序调度其余分层技能，支持原创轻起步',
    commands: ['status'],
    doc: {doc: 'docs/作者指南.md', anchor: '协作方式', label: '协作方式'},
  },
  {
    id: 'ygg-read',
    name: '资料通读',
    board: 'worldbuild',
    summary: '通读原作文本或访谈梳理原创设定，产出分卷坐标、活词表与五份全局总账',
    commands: [],
    doc: {doc: 'docs/作者指南.md', anchor: '第-0-层全局总账', label: '第 0 层全局总账'},
  },
  {
    id: 'ygg-foundation',
    name: '基础设定',
    board: 'worldbuild',
    summary: '编写世界书声明（纪年、等级、能力、标记、变量）与世界概况、扮演准则',
    commands: ['init', 'check'],
    doc: {doc: 'docs/作者指南.md', anchor: '第-1-层基础设定', label: '第 1 层基础设定'},
  },
  {
    id: 'ygg-entries',
    name: '公共条目',
    board: 'worldbuild',
    summary: '按一物一地一技粒度构建地点、势力、技能、装备条目库与分类说明文件',
    commands: ['check'],
    doc: {doc: 'docs/作者指南.md', anchor: '第-2-层公共条目', label: '第 2 层公共条目'},
  },
  {
    id: 'ygg-skeleton',
    name: '故事骨架',
    board: 'worldbuild',
    summary: '搭建角色组、最小档案壳、事件树、事件串、分支与开局方案并执行审树检查',
    commands: ['check', 'trace', 'if', 'preview', 'tree'],
    doc: {doc: 'docs/作者指南.md', anchor: '第-3-层故事骨架', label: '第 3 层故事骨架'},
  },
  {
    id: 'ygg-profile',
    name: '角色档案',
    board: 'worldbuild',
    summary: '补实组级基线、分期基本信息与角色印象，严格把守不串期与不写死状态红线',
    commands: ['check', 'preview', 'migrate'],
    doc: {doc: 'docs/作者指南.md', anchor: '第-4-层角色档案', label: '第 4 层角色档案'},
  },
  {
    id: 'ygg-scenes',
    name: '事件正文',
    board: 'worldbuild',
    summary: '回查原文补实事件正文与角色位置，收入说话角色原台词并核对路由预算',
    commands: ['tree', 'context', 'format', 'check'],
    doc: {doc: 'docs/作者指南.md', anchor: '第-4-层事件正文', label: '第 4 层事件正文'},
  },
  {
    id: 'ygg-edit',
    name: '局部修订',
    board: 'worldbuild',
    summary: '按设定级、结构级、文本级执行最小修订，先跑引用排查再同步受影响文件',
    commands: ['trace', 'if', 'context', 'format', 'migrate', 'check'],
    doc: {doc: 'docs/作者指南.md', anchor: '局部修订', label: '局部修订'},
  },
  {
    id: 'ygg-map',
    name: '空间地图',
    board: 'worldbuild',
    summary: '可选技能：配置物理尺度、地点三维坐标、通道网络与静态安全 SVG 底图',
    commands: ['map'],
    doc: {doc: 'docs/创作指南.md', anchor: '空间地图', label: '空间地图'},
  },
  {
    id: 'ygg-play',
    name: '扮演',
    board: 'play',
    summary: '驱动从零设定或载入世界书的互动扮演、后台状态更新、偏好调整与续章导出',
    commands: ['play', 'norms'],
    doc: {doc: 'docs/创作指南.md', anchor: '扮演工作流', label: '扮演工作流'},
  },
  {
    id: 'ygg-novel',
    name: '写作',
    board: 'novel',
    summary: '管理卷章与分支故事线、无剧透视角续写、防吃书校验、同步设定与成书导出',
    commands: ['novel', 'norms'],
    doc: {doc: 'docs/创作指南.md', anchor: '写作工作流', label: '写作工作流'},
  },
  {
    id: 'ygg-migrate',
    name: '角色卡迁移',
    board: 'adapter',
    summary: '纯静态拆解普通酒馆角色卡或独立世界书 JSON，产出映射对账表与同构总账',
    commands: ['unpack'],
    doc: {doc: 'docs/作者指南.md', anchor: '迁移旧卡sillytavern-可选扩展', label: '迁移旧卡'},
  },
  {
    id: 'ygg-theme',
    name: '外观定制',
    board: 'adapter',
    summary: '编写与校验 SillyTavern 导出专属外观主题（声明式变量与限定作用域 CSS）',
    commands: ['pack'],
    doc: {doc: 'docs/作者指南.md', anchor: '外观定制', label: '外观定制'},
  },
  {
    id: 'ygg-pack',
    name: '角色卡打包',
    board: 'adapter',
    summary: '定稿卡面.yaml 并执行打包校验，确认开场演练通过且不含作者资料路径',
    commands: ['pack'],
    doc: {doc: 'docs/作者指南.md', anchor: '第-5-层角色卡打包', label: '第 5 层角色卡打包'},
  },
  {
    id: 'ygg-playtest',
    name: '角色卡检查',
    board: 'adapter',
    summary: '只读挂载成品卡执行五维推演检查，排查剧透、分支覆盖与预算淘汰曲线',
    commands: ['if', 'pack'],
    doc: {doc: 'docs/作者指南.md', anchor: '大卡检查可选', label: '大卡检查'},
  },
  {
    id: 'ygg-canonize',
    name: '导入聊天记录',
    board: 'adapter',
    summary: '将外部酒馆聊天记录去噪提炼、做冲突消歧与兼容评估后写入世界书',
    commands: ['unpack'],
    doc: {doc: 'docs/作者指南.md', anchor: '局部修订', label: '导入聊天记录说明'},
  },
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
        if (nextRel === 'docs/归档' || nextRel === 'docs/en') continue;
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
  if (docId === 'client/README.md') return '客户端文档';
  if (docId === 'client/DESIGN.md') return '设计规范';
  if (docId === 'presets/README.md') return '预设说明';
  if (docId === 'CHANGELOG.md') return '更新日志';
  if (docId === 'docs/参考/小说.md') return '参考：写作目录';
  return fullTitle.replace(/`([^`]*)`/g, '$1').trim();
}

export async function collectSiteData(repoRoot) {
  const absRoot = path.resolve(repoRoot);

  // 1. Discover the 27 site Markdown files (root README.md stays on GitHub, outside the docs site)
  const discovered = [];
  for (const single of SINGLE_DOC_FILES) {
    if (await isRegularFile(path.join(absRoot, single))) discovered.push(single);
  }
  discovered.push(...await walkMarkdown(absRoot, 'docs'));
  const docIds = [...new Set(discovered)].sort(compareCodePoint);
  const docSet = new Set(docIds);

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
  let skillsMeta = {tag: 'v0.3.5', skillsCount: 16, skillIds: SKILL_DEFS.map(s => s.id)};
  if (await isRegularFile(skillsLockPath)) {
    const lock = JSON.parse(await fs.readFile(skillsLockPath, 'utf8'));
    const lockedIds = [...new Set(
      (lock.files ?? [])
        .map(f => /^skills\/([^/]+)\//.exec(f.path)?.[1])
        .filter(Boolean),
    )].sort(compareCodePoint);
    skillsMeta = {
      tag: lock.tag ?? 'v0.3.5',
      skillsCount: lock.skillsCount ?? lockedIds.length,
      skillIds: lockedIds,
    };
    const expectedIds = SKILL_DEFS.map(s => s.id).sort(compareCodePoint);
    if (JSON.stringify(lockedIds) !== JSON.stringify(expectedIds)) {
      throw new Error(`技能矩阵与 client/skills-lock.json 不一致：${lockedIds.join(', ')}`);
    }
  }

  // 5. Render every document in deterministic order
  const groupByDoc = new Map();
  const orderedDocIds = [];
  for (const group of DOC_GROUPS) {
    for (const f of group.files) {
      if (docSet.has(f)) {
        groupByDoc.set(f, group.id);
        orderedDocIds.push(f);
      }
    }
  }
  for (const f of docIds) {
    if (!groupByDoc.has(f)) {
      groupByDoc.set(f, 'reference');
      orderedDocIds.push(f);
    }
  }

  const rawRendered = new Map();
  const anchorsByDoc = new Map();
  let totalAssetRefCount = 0;

  for (const docId of orderedDocIds) {
    const text = await fs.readFile(path.join(absRoot, docId), 'utf8');
    const rendered = renderMarkdownDoc(docId, text, {docSet, assetMap, fileMap, repoUrl: REPO_URL});
    rawRendered.set(docId, rendered);
    anchorsByDoc.set(docId, new Set(rendered.anchors));
    totalAssetRefCount += rendered.assetRefs.length;
  }

  // 6. Build directed cross-doc edge list and validate every internal link & anchor
  const edgeMap = new Map();
  const validationErrors = [];

  for (const fromId of orderedDocIds) {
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
        if (link.to !== fromId) {
          const key = `${fromId}→${link.to}`;
          const existing = edgeMap.get(key) ?? {from: fromId, to: link.to, count: 0, anchors: []};
          existing.count += 1;
          if (link.anchor && !existing.anchors.includes(link.anchor)) existing.anchors.push(link.anchor);
          edgeMap.set(key, existing);
        }
      }
    }
  }

  // Validate command/skill/sandbox doc anchors when full repo docs exist
  const checkDocLink = (sourceLabel, ref) => {
    if (!docSet.has(ref.doc)) {
      if (docIds.length >= 20) validationErrors.push(`${sourceLabel} 引用文档不存在：${ref.doc}`);
      return;
    }
    if (ref.anchor && !anchorsByDoc.get(ref.doc)?.has(ref.anchor)) {
      validationErrors.push(`${sourceLabel} 引用锚点不存在：${ref.doc}#${ref.anchor}`);
    }
  };
  for (const cmd of COMMAND_DEFS) {
    checkDocLink(`命令 ${cmd.name}`, {doc: 'docs/参考/命令.md', anchor: cmd.anchor});
  }
  for (const sk of SKILL_DEFS) {
    checkDocLink(`技能 ${sk.id}`, sk.doc);
  }
  for (const mod of SANDBOX_MODULES) {
    for (const ref of mod.docLinks) checkDocLink(`沙盘 ${mod.name}`, ref);
  }
  for (const step of ROUTING_STEPS) {
    for (const ref of step.docLinks) checkDocLink(`路由工序 ${step.name}`, ref);
  }

  const edges = [...edgeMap.values()].sort((a, b) => compareCodePoint(`${a.from}→${a.to}`, `${b.from}→${b.to}`));
  const incomingMap = new Map(orderedDocIds.map(id => [id, []]));
  const outgoingMap = new Map(orderedDocIds.map(id => [id, []]));
  for (const edge of edges) {
    outgoingMap.get(edge.from).push(edge.to);
    incomingMap.get(edge.to).push(edge.from);
  }

  // 7. Assemble final serializable docs array
  const docs = orderedDocIds.map((docId, index) => {
    const r = rawRendered.get(docId);
    const shortTitle = buildShortTitle(docId, r.title);
    const navMeta = NAV_META[docId] ?? {};
    return {
      id: docId,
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

  const groups = DOC_GROUPS.map(g => ({
    id: g.id,
    code: g.code,
    label: g.label,
    shortLabel: g.shortLabel,
    description: g.description,
    docIds: orderedDocIds.filter(id => groupByDoc.get(id) === g.id),
  })).filter(g => g.docIds.length > 0);

  const routes = READING_ROUTES.map(r => ({
    ...r,
    docs: r.docs.filter(id => docSet.has(id)),
  }));

  const commands = COMMAND_DEFS.map(c => ({
    ...c,
    doc: 'docs/参考/命令.md',
  }));

  const skills = SKILL_DEFS.map(s => ({
    ...s,
    url: `${SKILLS_REPO_URL}/blob/main/skills/${s.id}/SKILL.md`,
  }));

  const data = {
    meta: {
      title: 'Yggdrasill',
      version: pkgRaw.version ?? '1.3.9',
      repoUrl: REPO_URL,
      skillsRepoUrl: SKILLS_REPO_URL,
      skillsTag: skillsMeta.tag,
      skillsCount: skillsMeta.skillsCount,
      docCount: docs.length,
      edgeCount: edges.length,
      assetFileCount: assetFiles.length,
      assetRefCount: totalAssetRefCount,
      commandCount: commands.length,
      heroTreeSvg,
    },
    groups,
    docs,
    edges,
    routes,
    sandboxModules: SANDBOX_MODULES,
    routingSteps: ROUTING_STEPS,
    skillBoards: SKILL_BOARDS,
    commands,
    skills,
  };

  return {
    data,
    assetFiles,
    fileEntries,
    validationErrors,
  };
}
