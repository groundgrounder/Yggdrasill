// 权威英文磁盘协议 ↔ 内部规范表示的单一双向映射事实源（零 node:* 依赖）。
import {freeze, has, isMap, issue} from './utils.mjs';

const invert = map => freeze(Object.fromEntries(Object.entries(map).map(([k, v]) => [v, k])));
const PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function setOwn(target, key, value) {
  Object.defineProperty(target, key, {value, enumerable: true, writable: true, configurable: true});
}

// ---------------------------------------------------------------------------
// 1. 项目顶层与世界书目录 / 文件名双向映射
// ---------------------------------------------------------------------------

export const PROJECT_PATH_EN_TO_ZH = freeze({
  worldbook: '世界书',
  novel: '小说',
  guidelines: '规范',
  maps: '地图',
  appearance: '外观',
  'card.yaml': '卡面.yaml',
  author: '作者资料',
  reference: '来源资料',
});
export const PROJECT_PATH_ZH_TO_EN = invert(PROJECT_PATH_EN_TO_ZH);

export const FIXED_ROOT_EN_TO_ZH = freeze({
  characters: '角色',
  history: '历史',
  settings: '设定',
});
export const FIXED_ROOT_ZH_TO_EN = invert(FIXED_ROOT_EN_TO_ZH);

export const TEXT_CONTAINER_EN_TO_ZH = freeze({
  overview: '世界概况',
  'roleplay-rules': '扮演准则',
});
export const TEXT_CONTAINER_ZH_TO_EN = invert(TEXT_CONTAINER_EN_TO_ZH);

export const BUILTIN_LIBRARY_EN_TO_ZH = freeze({
  locations: '地点',
  equipment: '装备',
  skills: '技能',
});
export const BUILTIN_LIBRARY_ZH_TO_EN = invert(BUILTIN_LIBRARY_EN_TO_ZH);

export const DECLARATION_FILE_EN_TO_ZH = freeze({
  calendar: '纪年',
  ranks: '等级',
  abilities: '能力',
  'event-types': '事件分类',
  libraries: '条目库',
  'session-vars': '本局变量',
  'plot-flags': '剧情标记',
  'character-types': '角色分类',
  'text-rules': '文本规范',
  'time-loop': '时间回溯',
  space: '空间',
});
export const DECLARATION_FILE_ZH_TO_EN = invert(DECLARATION_FILE_EN_TO_ZH);

export const HISTORY_SUBDIR_EN_TO_ZH = freeze({
  events: '事件',
  arcs: '事件串',
  worldlines: '世界线',
  'opening-plans': '开局方案',
});
export const HISTORY_SUBDIR_ZH_TO_EN = invert(HISTORY_SUBDIR_EN_TO_ZH);

export const SPECIAL_TOKENS_EN_TO_ZH = freeze({
  player: '玩家',
  '<subject>': '<主体>',
  not_occurred: '未发生',
});
export const SPECIAL_TOKENS_ZH_TO_EN = invert(SPECIAL_TOKENS_EN_TO_ZH);

export const DEBUT_PREFIX_EN = 'first_appearance:';
export const DEBUT_PREFIX_ZH = '初次登场·';

// ---------------------------------------------------------------------------
// 2. 声明文件与内容字段映射表
// ---------------------------------------------------------------------------

export const CALENDAR_KEY_MAP = freeze({
  prefix: '前缀',
  year_digits: '年位数',
  months: '月数',
  days_per_month: '每月天数',
  format: 'format',
});

export const SPACE_KEY_MAP = freeze({
  base_unit: '基准单位',
  unit_conversions: '单位换算',
  time_unit: '时间基准',
  travel_rates: '行程速率',
  default_mode: '默认行程',
  terrain_factors: '地形系数',
});

export const LOCATION_FIELD_MAP = freeze({
  coords: '坐标',
  isolated_space: '独立空间',
  channels: '通道',
  basemap: '底图',
});

export const CHANNEL_KEY_MAP = freeze({
  target: '目标',
  terrain: '地形',
  bidirectional: '双向',
  mode: '方式',
});

export const BASEMAP_KEY_MAP = freeze({
  file: '文件',
  bounds: '范围',
});

export const EVENT_TYPES_KEY_MAP = freeze({
  main_types: '主类型',
  world_event: '世界事件',
  tags: '标签',
  outcomes: '事件结果',
});

export const OUTCOME_SUPPORT_EN_TO_ZH = freeze({
  profile_transition: '档案切期',
  plot_flags: '剧情标记',
  equipment: '装备',
  present: '在场',
  location: '所在',
  life_state: '存亡',
  appearance_changes: '体貌变化',
});
export const OUTCOME_SUPPORT_ZH_TO_EN = invert(OUTCOME_SUPPORT_EN_TO_ZH);

export const SESSION_VARS_KEY_MAP = freeze({
  vocab: '词表',
  character: '角色',
  world: '世界',
  max_step_delta: '单次增减上限',
});

export const VOCAB_NAME_EN_TO_ZH = freeze({
  equipment_state: '装备状态',
});
export const VOCAB_NAME_ZH_TO_EN = invert(VOCAB_NAME_EN_TO_ZH);

export const LIBRARY_KEY_MAP = freeze({
  organization: '分法',
  levels: '分级',
  allowed_parents: '上级类型',
  fields: '字段',
});

export const LIBRARY_ORG_EN_TO_ZH = freeze({
  category: '按种类',
  hierarchy: '按上下级',
});
export const LIBRARY_ORG_ZH_TO_EN = invert(LIBRARY_ORG_EN_TO_ZH);

export const FIELD_SCHEMA_KEY_MAP = freeze({
  shape: '形态',
  values: '取值',
  ref: '引用',
  subfields: '子字段',
  map: '映射',
  number: '数值',
  set: '集合',
  required: '必填',
  list: '列表',
  applies_to: '适用类型',
});

export const FIELD_SHAPE_EN_TO_ZH = freeze({
  text: '文本',
  text_list: '文本列表',
  phrase_list: '短语列表',
  situation_list: '情境列表',
  ban_list: '禁区列表',
});
export const FIELD_SHAPE_ZH_TO_EN = invert(FIELD_SHAPE_EN_TO_ZH);

export const FIELD_MAP_KEY_MAP = freeze({
  key: '键',
  value: '值',
});

export const FIELD_REF_EN_TO_ZH = freeze({
  character_group: '角色组',
  event: '事件',
  locations: '地点',
  equipment: '装备',
  skills: '技能',
});
export const FIELD_REF_ZH_TO_EN = invert(FIELD_REF_EN_TO_ZH);

export const DOMAIN_PREFIX_EN_TO_ZH = freeze({
  ranks: '等级',
  abilities: '能力',
  vocab: '词表',
});
export const DOMAIN_PREFIX_ZH_TO_EN = invert(DOMAIN_PREFIX_EN_TO_ZH);

export const ABILITIES_KEY_MAP = freeze({
  dimensions: '维度',
  skill_rules: '技能可用',
});

export const DIMENSION_KEY_MAP = freeze({
  type: '类型',
  rank: '等级',
  keys: '键',
  overall_power: '综合实力',
  member: '成员',
});

export const DIMENSION_TYPE_EN_TO_ZH = freeze({
  rank_map: '等级映射',
  single_rank: '单值等级',
  set: '集合',
});
export const DIMENSION_TYPE_ZH_TO_EN = invert(DIMENSION_TYPE_EN_TO_ZH);

export const DIMENSION_MEMBER_KEY_MAP = freeze({
  library: '条目库',
  where: '条件',
});

export const SKILL_RULE_KEY_MAP = freeze({
  when: '适用',
  rule: '规则',
  dimension: '维度',
  key_field: '键字段',
  rank_field: '等级字段',
  key_group: '键组',
});

export const SKILL_RULE_TYPE_EN_TO_ZH = freeze({
  rank_threshold: '等级门槛',
  set_member: '集合持有',
});
export const SKILL_RULE_TYPE_ZH_TO_EN = invert(SKILL_RULE_TYPE_EN_TO_ZH);

export const CHARACTER_TYPES_KEY_MAP = freeze({
  packs: '角色包',
  categories: '分类',
});

export const TEXT_RULES_KEY_MAP = freeze({
  banned_words: '禁用词',
  id_rules: 'ID命名',
  extra_profile_fields: '档案追加字段',
  length_budgets: '长度预算',
});

export const ID_RULE_KEY_MAP = freeze({
  chinese_only: '只用中文',
  prefix_field: '前缀字段',
});

export const ID_NAMESPACE_EN_TO_ZH = freeze({
  all: '全部',
  character_group_id: '角色组ID',
  variant_id: '版本ID',
  profile_id: '档案ID',
  plot_flag_id: '剧情标记ID',
  ability_key: '能力键',
  event_id: '事件ID',
});
export const ID_NAMESPACE_ZH_TO_EN = invert(ID_NAMESPACE_EN_TO_ZH);

export const PROFILE_KIND_EN_TO_ZH = freeze({
  basic_info: '基本信息',
  persona: '角色印象',
});
export const PROFILE_KIND_ZH_TO_EN = invert(PROFILE_KIND_EN_TO_ZH);

export const LENGTH_BUDGET_KEY_MAP = freeze({
  same_name_note: '同名说明',
  basic_info: '基本信息',
  persona: '角色印象',
  event: '事件',
});

export const TIME_LOOP_KEY_MAP = freeze({
  enabled: '启用',
  subjects: '回溯主体',
  retained_fields: '跨周目保留字段',
  checkpoint_strategy: '存档点策略',
  private_memory_limit: '私密记忆上限',
});

export const TIME_LOOP_STRATEGY_EN_TO_ZH = freeze({
  monotonic: '单向不可逆前移',
  free_anchor: '自由锚定',
});
export const TIME_LOOP_STRATEGY_ZH_TO_EN = invert(TIME_LOOP_STRATEGY_EN_TO_ZH);

export const COUNT_CHARS_KEY_MAP = freeze({
  count: '条数',
  chars: '字符',
});

export const GROUP_KEY_MAP = freeze({
  display_name: '显示名',
  aliases: '别名',
  pack: '角色包',
  category: '分类',
  enabled_by_default: '默认启用',
  default_variant: '默认版本',
  init_mode: '初始化方式',
  initial_location: '初始所在',
  variants: '版本',
  profiles: '档案',
});

export const INIT_MODE_EN_TO_ZH = freeze({
  explicit: '显式确认',
  on_appearance: '出场自动',
});
export const INIT_MODE_ZH_TO_EN = invert(INIT_MODE_EN_TO_ZH);

export const VARIANT_KEY_MAP = freeze({
  variant_id: '版本ID',
  display_name: '显示名',
  aliases: '别名',
  summary: '简介',
});

export const PROFILE_ITEM_KEY_MAP = freeze({
  profile_id: '档案ID',
  variants: '适用版本',
  default: '默认',
  parent_profile: '前置档案',
  condition: '生效条件',
  initial_abilities: '初始能力',
  initial_equipment: '初始装备',
});

export const INITIAL_EQUIPMENT_KEY_MAP = freeze({
  equipment_id: '装备ID',
  state: '状态',
  position: '位置',
});

export const EQUIPMENT_VALUE_KEY_MAP = freeze({
  state: '状态',
  position: '位置',
});

export const BASIC_INFO_KEY_MAP = freeze({
  name: '姓名',
  titles: '称号',
  gender: '性别',
  birth_year: '出生年',
  species: '种族',
  origin: '出身',
  appearance: '稳定体貌',
  attire: '穿着习惯',
  abilities: '能力特征',
});

export const APPEARANCE_KEY_MAP = freeze({
  hair: '发色发型',
  eyes: '瞳色',
  build: '体型',
  features: '特征',
});

export const BASIC_ABILITIES_KEY_MAP = freeze({
  traits: '特征',
  skill_notes: '技能补充',
});

export const SKILL_NOTE_KEY_MAP = freeze({
  skill_id: '技能ID',
  expression: '个体表现',
  limits: '个体限制',
});

export const PERSONA_KEY_MAP = freeze({
  core_identity: '核心身份',
  principles: '行为准则',
  values: '价值优先',
  speech: '表达规律',
  general_reactions: '通用反应',
  relationship_behavior: '关系表现',
  taboos: '表现禁区',
});

export const SPEECH_KEY_MAP = freeze({
  self_and_address: '自称与称呼',
  sentence_style: '句式',
  tone_shifts: '语气变化',
  situational_variance: '场合差异',
  inner_vs_outer: '内外差',
  verbal_tics: '口头特征',
});

export const EVENT_KEY_MAP = freeze({
  event_id: '事件ID',
  title: '事件标题',
  summary: '事件概要',
  main_type: '主类型',
  tags: '标签',
  outcomes: '事件结果',
  scope: '影响范围',
  trigger_time: '触发时间',
  location: '地点',
  confirmation_policy: '确认策略',
  core_participants: '核心参与者',
  prerequisites: '门槛',
  related_events: '关联事件',
  narrative_conditions: '叙事条件',
  public_info: '公开信息',
  secret_info: '隐秘信息',
  default_branch: '默认分支',
  branches: '分支',
});

export const TRIGGER_TIME_KEY_MAP = freeze({
  earliest: '最早',
  latest: '最晚',
});

export const CONFIRMATION_POLICY_EN_TO_ZH = freeze({
  auto: '自动确认',
  conditional: '条件确认',
  candidate_only: '仅作候选',
});
export const CONFIRMATION_POLICY_ZH_TO_EN = invert(CONFIRMATION_POLICY_EN_TO_ZH);

export const EVENT_BRANCH_KEY_MAP = freeze({
  branch_id: '分支ID',
  prerequisites: '门槛',
  branch_conditions: '分支条件',
  branch_outcomes: '分支结果',
  summary: '事件概要',
  scope: '影响范围',
  public_info: '公开信息',
  secret_info: '隐秘信息',
  changes: '变化',
});

export const POSITION_KEY_MAP = freeze({
  event_id: '事件ID',
  character_group_id: '角色组ID',
  character_summary: '角色概要',
  character_role: '角色定位',
  applies_to_branches: '适用分支',
  entry_conditions: '介入条件',
  knowledge: '角色知情',
  subjective_memory: '主观记忆',
  by_branch: '按分支',
  trigger_dialogue: '事件触发语料',
});

export const POSITION_BRANCH_KEY_MAP = freeze({
  character_summary: '角色概要',
  character_role: '角色定位',
  knowledge: '角色知情',
  subjective_memory: '主观记忆',
});

export const DIALOGUE_KEY_MAP = freeze({
  situation: '触发情境',
  lines: '候选台词',
  purpose: '表达目的',
  emotion: '情绪或语气',
  restrictions: '触发限制',
});

export const CHAIN_KEY_MAP = freeze({
  summary: '概述',
  events: '事件',
  endings: '结局',
});

export const CHAIN_ENDING_KEY_MAP = freeze({
  event_id: '事件ID',
  branch_id: '分支ID',
});

export const WORLDLINE_KEY_MAP = freeze({
  summary: '概述',
  default: '默认',
  character_groups: '角色组',
});

export const OPENING_GROUP_CHOICE_KEY_MAP = freeze({
  enabled: '启用',
  variant_id: '版本ID',
});

export const OPENING_OPTIONS_KEY_MAP = freeze({
  free_combination: '自由组合',
  options: '选项',
});

export const OPENING_OPTION_ITEM_KEY_MAP = freeze({
  event_id: '事件ID',
  question: '问题',
  choices: '选项',
});

export const OPENING_PLAN_KEY_MAP = freeze({
  worldline: '世界线',
  summary: '概述',
  start_time: '开局时间',
  start_location: '开局地点',
  character_groups: '角色组',
  history_choices: '历史选择',
});

export const SOURCE_RECORD_KEY_MAP = freeze({
  event_id: '事件ID',
  character_group_id: '角色组ID',
  line: '台词',
  source: '来源',
});

export const CONDITION_TYPE_EN_TO_ZH = freeze({
  character_enabled: '角色启用',
  character_variant: '角色版本',
  event_confirmed: '事件确认',
  arc_state: '事件串状态',
  current_time: '当前时间',
  plot_flag: '剧情标记',
  character_state: '角色状态',
  co_located: '同处',
  character_appeared: '角色已出场',
  current_scene: '当前场景',
  present_power_count: '在场实力人数',
  worldline: '世界线',
});
export const CONDITION_TYPE_ZH_TO_EN = invert(CONDITION_TYPE_EN_TO_ZH);

export const CONDITION_PARAM_KEY_MAPS = freeze({
  角色启用: freeze({character_group_id: '角色组ID'}),
  角色版本: freeze({character_group_id: '角色组ID', variant_id: '版本ID'}),
  事件确认: freeze({event_id: '事件ID', branch_id: '分支ID'}),
  事件串状态: freeze({arc_id: '事件串ID', state: '状态'}),
  当前时间: freeze({op: '比较', value: '值'}),
  剧情标记: freeze({flag: '标记ID', op: '比较', value: '值'}),
  角色状态: freeze({character_group_id: '角色组ID', path: '字段', in: '属于'}),
  同处: freeze({character_group_id: '角色组ID'}),
  角色已出场: freeze({character_group_id: '角色组ID'}),
  当前场景: freeze({location: '地标', scene: '场景'}),
  在场实力人数: freeze({rank: '最低实力', min_count: '最少人数', exclude_groups: '排除角色组'}),
  世界线: freeze({worldline_id: '世界线ID'}),
});

export const ARC_STATE_EN_TO_ZH = freeze({
  unstarted: '未开始',
  in_progress: '进行中',
  ended: '已结束',
});
export const ARC_STATE_ZH_TO_EN = invert(ARC_STATE_EN_TO_ZH);

export const TIME_OP_EN_TO_ZH = freeze({
  lt: '小于',
  '<': '小于',
  gte: '大于等于',
  '>=': '大于等于',
});
export const TIME_OP_ZH_TO_EN = freeze({
  小于: 'lt',
  大于等于: 'gte',
});

export const FLAG_OP_EN_TO_ZH = freeze({
  eq: '等于',
  '==': '等于',
  '=': '等于',
  neq: '不等于',
  '!=': '不等于',
});
export const FLAG_OP_ZH_TO_EN = freeze({
  等于: 'eq',
  不等于: 'neq',
});

export const CHANGE_KEY_MAP = freeze({
  path: '路径',
  op: '操作',
  value: '值',
});

export const CHANGE_OP_EN_TO_ZH = freeze({
  set: '设定',
  add: '新增',
  remove: '移除',
  increase: '增加',
  decrease: '减少',
  delta: '增减',
});
export const CHANGE_OP_ZH_TO_EN = invert(CHANGE_OP_EN_TO_ZH);

export const LIFE_STATE_EN_TO_ZH = freeze({
  alive: '存续',
  deceased: '已故',
  departed: '退场',
});
export const LIFE_STATE_ZH_TO_EN = invert(LIFE_STATE_EN_TO_ZH);

export const ROLE_SKELETON_EN_TO_ZH = freeze({
  present: '在场',
  location: '所在',
  equipment: '装备',
  life_state: '存亡',
  appearance_changes: '体貌变化',
});
export const ROLE_SKELETON_ZH_TO_EN = invert(ROLE_SKELETON_EN_TO_ZH);

export const SETTINGS_ROOT_KEY_MAP = freeze({
  settings: '运行参数',
});

export const SETTINGS_KEY_MAP = freeze({
  experiences: '经历',
  candidates: '候选',
  foreshadowing: '动态伏笔',
  present_characters: '在场角色',
  entry_chars: '条目字符',
  mention_window: '提及窗口',
});

export const PRESENT_CHARS_KEY_MAP = freeze({
  full_count: '完整人数',
  chars: '字符',
});

export const ENTRY_CHARS_DEFAULT_KEY_MAP = freeze({
  default: '默认',
});

export const COMMAND_NAME_EN_TO_ZH = freeze({
  confirm_event: '确认事件',
  dynamic_event: '动态事件',
  confirm_init: '确认初始化',
  write_scene: '写场景',
  pending_item: '待定项',
  foreshadowing: '动态伏笔',
  set_checkpoint: '设立存档点',
  trigger_rollback: '触发回溯',
});
export const COMMAND_NAME_ZH_TO_EN = invert(COMMAND_NAME_EN_TO_ZH);

export const COMMAND_PARAM_MAPS = freeze({
  确认事件: freeze({
    event_id: '事件ID',
    branch_id: '分支ID',
    participants: '实际参与者',
    display_title: '显示标题',
  }),
  动态事件: freeze({
    event_id: '事件ID',
    summary: '摘要',
    participants: '实际参与者',
    changes: '变化',
    end_arc: '结束事件串',
    location: '地点',
    keywords: '关键词',
  }),
  确认初始化: freeze({
    character_group_id: '角色组ID',
  }),
  写场景: freeze({
    current_time: '当前时间',
    current_location: '当前地点',
    present: '在场',
    location: '所在',
  }),
  待定项: freeze({
    op: '操作',
    path: '字段路径',
    candidates: '候选值',
    event_id: '事件ID',
    note: '说明',
  }),
  动态伏笔: freeze({
    op: '操作',
    id: '伏笔ID',
    foreshadow_id: '伏笔ID',
    content: '内容',
    characters: '相关角色',
    locations: '相关地点',
    due_time: '预计时间',
    result: '结果',
  }),
  设立存档点: freeze({
    name: '名称',
    note: '说明',
  }),
  触发回溯: freeze({
    summary: '摘要',
    subject: '主体',
    retained_changes: '保留变化',
  }),
});

export const CURRENT_LOCATION_KEY_MAP = freeze({
  landmark: '地标',
  scene: '场景',
});

export const FORESHADOW_OP_EN_TO_ZH = freeze({
  add: '新增',
  update: '更新',
  resolve: '完结',
  close: '完结',
});

export const PENDING_OP_EN_TO_ZH = freeze({
  add: '新增',
  remove: '移除',
});

// ---------------------------------------------------------------------------
// 3. 英文格式化键序表（供 format-text.mjs 与 migrate --to-english 复用）
// ---------------------------------------------------------------------------

export const ENGLISH_KEY_ORDER = freeze({
  space: freeze(['base_unit', 'unit_conversions', 'time_unit', 'travel_rates', 'default_mode', 'terrain_factors']),
  calendar: freeze(['prefix', 'year_digits', 'months', 'days_per_month', 'format']),
  timeLoop: freeze(['enabled', 'subjects', 'retained_fields', 'checkpoint_strategy', 'private_memory_limit']),
  countChars: freeze(['count', 'chars']),
  basemap: freeze(['file', 'bounds']),
  channel: freeze(['target', 'terrain', 'bidirectional', 'mode']),
  locationSpatial: freeze(['coords', 'isolated_space', 'channels', 'basemap']),
  group: freeze(['display_name', 'aliases', 'pack', 'category', 'enabled_by_default', 'default_variant', 'init_mode', 'initial_location', 'variants', 'profiles']),
  variant: freeze(['variant_id', 'display_name', 'aliases', 'summary']),
  profileItem: freeze(['profile_id', 'variants', 'default', 'parent_profile', 'condition', 'initial_abilities', 'initial_equipment']),
  initialEquipment: freeze(['equipment_id', 'state', 'position']),
  basicInfo: freeze(['name', 'titles', 'gender', 'birth_year', 'species', 'origin', 'appearance', 'attire', 'abilities']),
  appearance: freeze(['hair', 'eyes', 'build', 'features']),
  basicAbilities: freeze(['traits', 'skill_notes']),
  skillNote: freeze(['skill_id', 'expression', 'limits']),
  persona: freeze(['core_identity', 'principles', 'values', 'speech', 'general_reactions', 'relationship_behavior', 'taboos']),
  speech: freeze(['self_and_address', 'sentence_style', 'tone_shifts', 'situational_variance', 'inner_vs_outer', 'verbal_tics']),
  event: freeze(['event_id', 'title', 'summary', 'main_type', 'tags', 'outcomes', 'scope', 'trigger_time', 'location', 'confirmation_policy', 'core_participants', 'prerequisites', 'related_events', 'narrative_conditions', 'public_info', 'secret_info', 'default_branch', 'branches']),
  triggerTime: freeze(['earliest', 'latest']),
  eventBranch: freeze(['branch_id', 'prerequisites', 'branch_conditions', 'branch_outcomes', 'summary', 'scope', 'public_info', 'secret_info', 'changes']),
  change: freeze(['path', 'op', 'value']),
  position: freeze(['event_id', 'character_group_id', 'character_summary', 'character_role', 'applies_to_branches', 'entry_conditions', 'knowledge', 'subjective_memory', 'by_branch', 'trigger_dialogue']),
  positionBranch: freeze(['character_summary', 'character_role', 'knowledge', 'subjective_memory']),
  dialogue: freeze(['situation', 'lines', 'purpose', 'emotion', 'restrictions']),
  chain: freeze(['summary', 'events', 'endings']),
  chainEnding: freeze(['event_id', 'branch_id']),
  worldline: freeze(['summary', 'default', 'character_groups']),
  openingGroupChoice: freeze(['enabled', 'variant_id']),
  openingOptions: freeze(['free_combination', 'options']),
  openingOptionItem: freeze(['event_id', 'question', 'choices']),
  openingPlan: freeze(['worldline', 'summary', 'start_time', 'start_location', 'character_groups', 'history_choices']),
  card: freeze(['card_id', 'card_version', 'name', 'description', 'opening', 'greeting', 'opening_commands', 'optional_present', 'required_groups', 'player', 'plan_openings']),
  cardOpening: freeze(['worldline', 'start_time', 'plan', 'character_groups', 'history_choices', 'player']),
  cardPlanOpening: freeze(['greeting', 'opening_commands', 'optional_present', 'required_groups', 'player']),
  theme: freeze(['id', 'name', 'description', 'default', 'base', 'css_file', 'css', 'tokens', 'layout']),
  themeLayout: freeze(['floor_variant', 'prose_enhance', 'dialogue_highlight', 'first_line_indent']),
  guidelinesConfig: freeze(['writing_rules', 'style', 'narrator']),
  novelFrontmatter: freeze(['title', 'status', 'synopsis', 'time', 'worldline', 'location', 'scene', 'pov', 'cast', 'anchor_event', 'target_event', 'narrative_order', 'source_save', 'synced']),
  settingsRoot: freeze(['settings']),
  settings: freeze(['experiences', 'candidates', 'foreshadowing', 'present_characters', 'entry_chars', 'mention_window']),
  presentChars: freeze(['full_count', 'chars']),
  conditionParams: freeze({
    character_enabled: freeze(['character_group_id']),
    character_variant: freeze(['character_group_id', 'variant_id']),
    event_confirmed: freeze(['event_id', 'branch_id']),
    arc_state: freeze(['arc_id', 'state']),
    current_time: freeze(['op', 'value']),
    plot_flag: freeze(['flag', 'op', 'value']),
    character_state: freeze(['character_group_id', 'path', 'in']),
    co_located: freeze(['character_group_id']),
    character_appeared: freeze(['character_group_id']),
    current_scene: freeze(['location', 'scene']),
    present_power_count: freeze(['rank', 'min_count', 'exclude_groups']),
    worldline: freeze(['worldline_id']),
  }),
});

// ---------------------------------------------------------------------------
// 4. 通用归一化辅助（含双语键冲突快速失败）
// ---------------------------------------------------------------------------

function mergeLocale(current, next) {
  if (!next || next === 'unknown') return current;
  if (!current || current === 'unknown') return next;
  return current === next ? current : 'mixed';
}

function mapKeys(obj, enToZh, file, issues, {passthrough = true, label = ''} = {}) {
  if (!isMap(obj)) return {value: obj, locale: 'unknown'};
  const zhValues = new Set(Object.values(enToZh));
  const out = {};
  const seenCanonical = new Map();
  let locale = 'unknown';
  for (const [key, val] of Object.entries(obj)) {
    if (PROTOTYPE_KEYS.has(key)) { setOwn(out, key, val); continue; }
    let canonical = key;
    let keyLocale = 'unknown';
    if (has(enToZh, key)) {
      canonical = enToZh[key];
      if (canonical !== key) keyLocale = 'en';
    } else if (zhValues.has(key)) {
      keyLocale = 'zh';
    } else if (!passthrough) {
      setOwn(out, key, val);
      continue;
    }
    locale = mergeLocale(locale, keyLocale);
    if (seenCanonical.has(canonical) && seenCanonical.get(canonical) !== key) {
      const prefix = label ? `${label}：` : '';
      issues.push(issue('字段.双语冲突', '错误', file,
        `${prefix}同一对象内同时出现中英同义键“${seenCanonical.get(canonical)}”与“${key}”`));
      continue;
    }
    seenCanonical.set(canonical, key);
    setOwn(out, canonical, val);
  }
  return {value: out, locale};
}

function mapEnum(val, enToZh) {
  if (typeof val === 'string' && has(enToZh, val)) return {value: enToZh[val], locale: 'en'};
  if (typeof val === 'string' && Object.values(enToZh).includes(val)) return {value: val, locale: 'zh'};
  return {value: val, locale: 'unknown'};
}

function normalizePlayerId(val) {
  return val === 'player' ? '玩家' : val;
}

function normalizeSubjectId(val) {
  if (val === '<subject>') return '<主体>';
  if (val === 'player') return '玩家';
  return val;
}

function normalizeLibName(name) {
  return has(BUILTIN_LIBRARY_EN_TO_ZH, name) ? BUILTIN_LIBRARY_EN_TO_ZH[name] : name;
}

export function normalizeDebutId(id) {
  if (typeof id === 'string' && id.startsWith(DEBUT_PREFIX_EN)) {
    return `${DEBUT_PREFIX_ZH}${id.slice(DEBUT_PREFIX_EN.length)}`;
  }
  return id;
}

export function normalizeDotPath(rawPath, {allowSubject = false} = {}) {
  if (typeof rawPath !== 'string' || !rawPath.length) return rawPath;
  const parts = rawPath.split('.');
  if (parts.length === 0) return rawPath;
  if (parts[0] === 'world' || parts[0] === '世界') {
    parts[0] = '世界';
    if (parts[1] === 'plot_flags') parts[1] = '剧情标记';
    return parts.join('.');
  }
  if (parts[0] === 'character' || parts[0] === '角色') {
    parts[0] = '角色';
    if (parts.length >= 2) {
      if (allowSubject && parts[1] === '<subject>') parts[1] = '<主体>';
      else if (parts[1] === 'player') parts[1] = '玩家';
    }
    if (parts.length >= 3 && has(ROLE_SKELETON_EN_TO_ZH, parts[2])) {
      parts[2] = ROLE_SKELETON_EN_TO_ZH[parts[2]];
    }
    return parts.join('.');
  }
  return rawPath;
}

function normalizeDomainRef(value) {
  if (value === 'calendar') return '纪年';
  if (typeof value !== 'string') return value;
  const dot = value.indexOf('.');
  if (dot < 0) return value;
  const prefix = value.slice(0, dot), rest = value.slice(dot + 1);
  if (prefix === 'vocab' && rest === 'equipment_state') return '词表.装备状态';
  if (has(DOMAIN_PREFIX_EN_TO_ZH, prefix)) return `${DOMAIN_PREFIX_EN_TO_ZH[prefix]}.${rest}`;
  return value;
}

function normalizeRefTarget(value) {
  return has(FIELD_REF_EN_TO_ZH, value) ? FIELD_REF_EN_TO_ZH[value] : value;
}

function normalizeIdNamespace(ns) {
  if (has(ID_NAMESPACE_EN_TO_ZH, ns)) return ID_NAMESPACE_EN_TO_ZH[ns];
  if (typeof ns === 'string' && ns.endsWith('_id') && ns.length > 3) {
    const rawLib = ns.slice(0, -3);
    const lib = normalizeLibName(rawLib);
    return `${lib}ID`;
  }
  return ns;
}

function normalizeEquipmentValue(val, file, issues) {
  if (!isMap(val)) return val;
  const {value} = mapKeys(val, EQUIPMENT_VALUE_KEY_MAP, file, issues, {label: '装备值'});
  return value;
}

// ---------------------------------------------------------------------------
// 5. 各文件种类与结构归一化函数（统一返回 {value, locale, issues}）
// ---------------------------------------------------------------------------

export function normalizeCalendar(raw, file = 'settings/calendar.yaml') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale} = mapKeys(raw, CALENDAR_KEY_MAP, file, issues);
  // 若未显式指定 format：英文键显式写入 iso（以保留经过边界归一化后的默认输出风格），旧中文键保持省略以兼容既有声明结构
  if (!has(value, 'format') && locale === 'en') {
    setOwn(value, 'format', 'iso');
  }
  return {value, locale, issues};
}

export function normalizeSpace(raw, file = 'settings/space.yaml') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale} = mapKeys(raw, SPACE_KEY_MAP, file, issues);
  return {value, locale, issues};
}

export function normalizeEventTypes(raw, file = 'settings/event-types.yaml') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale} = mapKeys(raw, EVENT_TYPES_KEY_MAP, file, issues);
  if (isMap(value.事件结果)) {
    const outcomes = {};
    for (const [name, listVal] of Object.entries(value.事件结果)) {
      setOwn(outcomes, name, Array.isArray(listVal)
        ? listVal.map(token => (typeof token === 'string' && has(OUTCOME_SUPPORT_EN_TO_ZH, token)
          ? OUTCOME_SUPPORT_EN_TO_ZH[token] : token))
        : listVal);
    }
    value.事件结果 = outcomes;
  }
  return {value, locale, issues};
}

function normalizeFieldSchema(schema, file, issues) {
  if (!isMap(schema)) return schema;
  const {value} = mapKeys(schema, FIELD_SCHEMA_KEY_MAP, file, issues, {label: '字段声明'});
  if (has(value, '形态')) value.形态 = mapEnum(value.形态, FIELD_SHAPE_EN_TO_ZH).value;
  if (has(value, '取值') && typeof value.取值 === 'string') value.取值 = normalizeDomainRef(value.取值);
  if (has(value, '引用') && typeof value.引用 === 'string') value.引用 = normalizeRefTarget(value.引用);
  if (isMap(value.子字段)) {
    const subs = {};
    for (const [k, v] of Object.entries(value.子字段)) setOwn(subs, k, normalizeFieldSchema(v, file, issues));
    value.子字段 = subs;
  }
  if (isMap(value.映射)) {
    const {value: mapObj} = mapKeys(value.映射, FIELD_MAP_KEY_MAP, file, issues, {label: '映射'});
    if (has(mapObj, '键')) mapObj.键 = normalizeFieldSchema(mapObj.键, file, issues);
    if (has(mapObj, '值')) mapObj.值 = normalizeFieldSchema(mapObj.值, file, issues);
    value.映射 = mapObj;
  }
  if (has(value, '集合')) value.集合 = normalizeFieldSchema(value.集合, file, issues);
  return value;
}

function normalizeFieldSchemaMap(rawMap, file, issues) {
  if (!isMap(rawMap)) return rawMap;
  const out = {};
  for (const [k, v] of Object.entries(rawMap)) setOwn(out, k, normalizeFieldSchema(v, file, issues));
  return out;
}

export function normalizeSessionVars(raw, file = 'settings/session-vars.yaml') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale} = mapKeys(raw, SESSION_VARS_KEY_MAP, file, issues);
  if (isMap(value.词表)) {
    const {value: vocab} = mapKeys(value.词表, VOCAB_NAME_EN_TO_ZH, file, issues, {label: '词表'});
    value.词表 = vocab;
  }
  if (isMap(value.角色)) value.角色 = normalizeFieldSchemaMap(value.角色, file, issues);
  if (isMap(value.世界)) value.世界 = normalizeFieldSchemaMap(value.世界, file, issues);
  return {value, locale, issues};
}

export function normalizeLibraries(raw, file = 'settings/libraries.yaml') {
  const issues = [];
  const libraryDiskNames = {};
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues, libraryDiskNames};
  const {value: libs, locale: topLocale} = mapKeys(raw, BUILTIN_LIBRARY_EN_TO_ZH, file, issues, {label: '条目库'});
  let locale = topLocale;
  for (const [diskName] of Object.entries(raw)) {
    if (PROTOTYPE_KEYS.has(diskName)) continue;
    const internalName = normalizeLibName(diskName);
    setOwn(libraryDiskNames, internalName, diskName);
  }
  const out = {};
  for (const [libName, libRaw] of Object.entries(libs)) {
    if (!isMap(libRaw)) { setOwn(out, libName, libRaw); continue; }
    const {value: lib, locale: libLoc} = mapKeys(libRaw, LIBRARY_KEY_MAP, file, issues, {label: `条目库.${libName}`});
    locale = mergeLocale(locale, libLoc);
    if (has(lib, '分法')) lib.分法 = mapEnum(lib.分法, LIBRARY_ORG_EN_TO_ZH).value;
    if (isMap(lib.字段)) lib.字段 = normalizeFieldSchemaMap(lib.字段, file, issues);
    setOwn(out, libName, lib);
  }
  return {value: out, locale, issues, libraryDiskNames};
}

export function normalizeAbilities(raw, file = 'settings/abilities.yaml') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale: topLocale} = mapKeys(raw, ABILITIES_KEY_MAP, file, issues);
  let locale = topLocale;
  if (isMap(value.维度)) {
    const dims = {};
    for (const [name, dimRaw] of Object.entries(value.维度)) {
      if (!isMap(dimRaw)) { setOwn(dims, name, dimRaw); continue; }
      const {value: dim, locale: dimLoc} = mapKeys(dimRaw, DIMENSION_KEY_MAP, file, issues, {label: `能力.${name}`});
      locale = mergeLocale(locale, dimLoc);
      if (has(dim, '类型')) dim.类型 = mapEnum(dim.类型, DIMENSION_TYPE_EN_TO_ZH).value;
      if (has(dim, '成员')) {
        if (dim.成员 === 'text') dim.成员 = '文本';
        else if (isMap(dim.成员)) {
          const {value: member} = mapKeys(dim.成员, DIMENSION_MEMBER_KEY_MAP, file, issues, {label: `能力.${name}.成员`});
          if (typeof member.条目库 === 'string') member.条目库 = normalizeLibName(member.条目库);
          dim.成员 = member;
        }
      }
      setOwn(dims, name, dim);
    }
    value.维度 = dims;
  }
  if (Array.isArray(value.技能可用)) {
    value.技能可用 = value.技能可用.map(item => {
      if (!isMap(item)) return item;
      const {value: rule, locale: rLoc} = mapKeys(item, SKILL_RULE_KEY_MAP, file, issues, {label: '技能可用'});
      locale = mergeLocale(locale, rLoc);
      if (has(rule, '规则')) rule.规则 = mapEnum(rule.规则, SKILL_RULE_TYPE_EN_TO_ZH).value;
      return rule;
    });
  }
  return {value, locale, issues};
}

export function normalizeCharacterTypes(raw, file = 'settings/character-types.yaml') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale} = mapKeys(raw, CHARACTER_TYPES_KEY_MAP, file, issues);
  return {value, locale, issues};
}

export function normalizeTextRules(raw, file = 'settings/text-rules.yaml') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale: topLocale} = mapKeys(raw, TEXT_RULES_KEY_MAP, file, issues);
  let locale = topLocale;
  if (isMap(value.ID命名)) {
    const idRules = {};
    const seen = new Map();
    for (const [ns, ruleRaw] of Object.entries(value.ID命名)) {
      const canonicalNs = normalizeIdNamespace(ns);
      if (seen.has(canonicalNs) && seen.get(canonicalNs) !== ns) {
        issues.push(issue('字段.双语冲突', '错误', file, `ID命名同时包含“${seen.get(canonicalNs)}”与“${ns}”`));
        continue;
      }
      seen.set(canonicalNs, ns);
      if (canonicalNs !== ns) locale = mergeLocale(locale, 'en');
      if (isMap(ruleRaw)) {
        const {value: rule, locale: rLoc} = mapKeys(ruleRaw, ID_RULE_KEY_MAP, file, issues, {label: `ID命名.${ns}`});
        locale = mergeLocale(locale, rLoc);
        setOwn(idRules, canonicalNs, rule);
      } else {
        setOwn(idRules, canonicalNs, ruleRaw);
      }
    }
    value.ID命名 = idRules;
  }
  if (isMap(value.档案追加字段)) {
    const {value: extras, locale: eLoc} = mapKeys(value.档案追加字段, PROFILE_KIND_EN_TO_ZH, file, issues, {label: '档案追加字段'});
    locale = mergeLocale(locale, eLoc);
    for (const [kind, schemas] of Object.entries(extras)) {
      if (isMap(schemas)) setOwn(extras, kind, normalizeFieldSchemaMap(schemas, file, issues));
    }
    value.档案追加字段 = extras;
  }
  if (isMap(value.长度预算)) {
    const {value: budgets, locale: bLoc} = mapKeys(value.长度预算, LENGTH_BUDGET_KEY_MAP, file, issues, {label: '长度预算'});
    locale = mergeLocale(locale, bLoc);
    value.长度预算 = budgets;
  }
  return {value, locale, issues};
}

export function normalizeTimeLoop(raw, file = 'settings/time-loop.yaml') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale} = mapKeys(raw, TIME_LOOP_KEY_MAP, file, issues);
  if (has(value, '回溯主体')) {
    if (typeof value.回溯主体 === 'string') value.回溯主体 = normalizeSubjectId(value.回溯主体);
    else if (Array.isArray(value.回溯主体)) value.回溯主体 = value.回溯主体.map(normalizeSubjectId);
  }
  if (Array.isArray(value.跨周目保留字段)) {
    value.跨周目保留字段 = value.跨周目保留字段.map(p => normalizeDotPath(p, {allowSubject: true}));
  }
  if (has(value, '存档点策略')) {
    value.存档点策略 = mapEnum(value.存档点策略, TIME_LOOP_STRATEGY_EN_TO_ZH).value;
  }
  if (isMap(value.私密记忆上限)) {
    value.私密记忆上限 = mapKeys(value.私密记忆上限, COUNT_CHARS_KEY_MAP, file, issues, {label: '私密记忆上限'}).value;
  }
  return {value, locale, issues};
}

export function normalizeDeclaration(kindZh, raw, file) {
  switch (kindZh) {
    case '纪年': return normalizeCalendar(raw, file);
    case '空间': return normalizeSpace(raw, file);
    case '事件分类': return normalizeEventTypes(raw, file);
    case '本局变量': return normalizeSessionVars(raw, file);
    case '条目库': return normalizeLibraries(raw, file);
    case '能力': return normalizeAbilities(raw, file);
    case '角色分类': return normalizeCharacterTypes(raw, file);
    case '文本规范': return normalizeTextRules(raw, file);
    case '时间回溯': return normalizeTimeLoop(raw, file);
    default: return {value: raw, locale: 'unknown', issues: []};
  }
}

export function normalizeCondition(node, file = '', issues = []) {
  if (!isMap(node)) return {value: node, locale: 'unknown', issues};
  const keys = Object.keys(node);
  if (keys.length !== 1) return {value: node, locale: 'unknown', issues};
  const rawType = keys[0], rawVal = node[rawType];
  if (rawType === 'all' || rawType === 'any' || rawType === 'none') {
    let locale = 'unknown';
    const items = Array.isArray(rawVal)
      ? rawVal.map(child => {
          const res = normalizeCondition(child, file, issues);
          locale = mergeLocale(locale, res.locale);
          return res.value;
        })
      : rawVal;
    return {value: {[rawType]: items}, locale, issues};
  }
  const typeRes = mapEnum(rawType, CONDITION_TYPE_EN_TO_ZH);
  const type = typeRes.value;
  let locale = typeRes.locale;
  if (!isMap(rawVal)) return {value: {[type]: rawVal}, locale, issues};
  const paramMap = CONDITION_PARAM_KEY_MAPS[type];
  const mapped = paramMap
    ? mapKeys(rawVal, paramMap, file, issues, {label: `条件.${rawType}`})
    : {value: {...rawVal}, locale: 'unknown'};
  locale = mergeLocale(locale, mapped.locale);
  const val = mapped.value;
  if (type === '事件串状态' && has(val, '状态')) {
    val.状态 = mapEnum(val.状态, ARC_STATE_EN_TO_ZH).value;
  } else if (type === '当前时间' && has(val, '比较')) {
    val.比较 = mapEnum(val.比较, TIME_OP_EN_TO_ZH).value;
  } else if (type === '剧情标记' && has(val, '比较')) {
    val.比较 = mapEnum(val.比较, FLAG_OP_EN_TO_ZH).value;
  } else if (type === '角色状态') {
    if (typeof val.字段 === 'string' && has(ROLE_SKELETON_EN_TO_ZH, val.字段)) {
      val.字段 = ROLE_SKELETON_EN_TO_ZH[val.字段];
    }
    if (val.字段 === '存亡' && Array.isArray(val.属于)) {
      val.属于 = val.属于.map(item => mapEnum(item, LIFE_STATE_EN_TO_ZH).value);
    }
  }
  return {value: {[type]: val}, locale, issues};
}

export function normalizeChange(change, file = '', issues = []) {
  if (!isMap(change)) return {value: change, locale: 'unknown', issues};
  const {value, locale} = mapKeys(change, CHANGE_KEY_MAP, file, issues, {label: '变化'});
  if (typeof value.路径 === 'string') {
    value.路径 = normalizeDotPath(value.路径);
  }
  if (has(value, '操作')) {
    const rawOp = value.操作;
    if (rawOp === 'delta' && typeof value.值 === 'number' && Number.isFinite(value.值) && value.值 !== 0) {
      value.操作 = value.值 > 0 ? '增加' : '减少';
      value.值 = Math.abs(value.值);
    } else {
      value.操作 = mapEnum(rawOp, CHANGE_OP_EN_TO_ZH).value;
    }
  }
  if (has(value, '值') && typeof value.路径 === 'string') {
    const parts = value.路径.split('.');
    if (parts[0] === '角色' && parts[2] === '存亡') {
      value.值 = mapEnum(value.值, LIFE_STATE_EN_TO_ZH).value;
    } else if (parts[0] === '角色' && parts[2] === '装备' && isMap(value.值)) {
      value.值 = normalizeEquipmentValue(value.值, file, issues);
    }
  }
  return {value, locale, issues};
}

export function normalizeGroup(raw, file = '') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale: topLoc} = mapKeys(raw, GROUP_KEY_MAP, file, issues);
  let locale = topLoc;
  if (has(value, '初始化方式')) {
    value.初始化方式 = mapEnum(value.初始化方式, INIT_MODE_EN_TO_ZH).value;
  }
  if (Array.isArray(value.版本)) {
    value.版本 = value.版本.map(item => {
      if (!isMap(item)) return item;
      const res = mapKeys(item, VARIANT_KEY_MAP, file, issues, {label: '版本'});
      locale = mergeLocale(locale, res.locale);
      return res.value;
    });
  }
  if (Array.isArray(value.档案)) {
    value.档案 = value.档案.map(item => {
      if (!isMap(item)) return item;
      const res = mapKeys(item, PROFILE_ITEM_KEY_MAP, file, issues, {label: '档案项'});
      locale = mergeLocale(locale, res.locale);
      const p = res.value;
      if (has(p, '生效条件') && p.生效条件 !== null) {
        const condRes = normalizeCondition(p.生效条件, file, issues);
        p.生效条件 = condRes.value;
        locale = mergeLocale(locale, condRes.locale);
      }
      if (Array.isArray(p.初始装备)) {
        p.初始装备 = p.初始装备.map(eq => {
          if (!isMap(eq)) return eq;
          const eqRes = mapKeys(eq, INITIAL_EQUIPMENT_KEY_MAP, file, issues, {label: '初始装备'});
          locale = mergeLocale(locale, eqRes.locale);
          return eqRes.value;
        });
      }
      return p;
    });
  }
  return {value, locale, issues};
}

export function normalizeBasicInfo(raw, file = '') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale: topLoc} = mapKeys(raw, BASIC_INFO_KEY_MAP, file, issues);
  let locale = topLoc;
  if (isMap(value.稳定体貌)) {
    const res = mapKeys(value.稳定体貌, APPEARANCE_KEY_MAP, file, issues, {label: '稳定体貌'});
    locale = mergeLocale(locale, res.locale);
    value.稳定体貌 = res.value;
  }
  if (isMap(value.能力特征)) {
    const res = mapKeys(value.能力特征, BASIC_ABILITIES_KEY_MAP, file, issues, {label: '能力特征'});
    locale = mergeLocale(locale, res.locale);
    const ab = res.value;
    if (Array.isArray(ab.技能补充)) {
      ab.技能补充 = ab.技能补充.map(note => {
        if (!isMap(note)) return note;
        const nRes = mapKeys(note, SKILL_NOTE_KEY_MAP, file, issues, {label: '技能补充'});
        locale = mergeLocale(locale, nRes.locale);
        return nRes.value;
      });
    }
    value.能力特征 = ab;
  }
  return {value, locale, issues};
}

export function normalizePersona(raw, file = '') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale: topLoc} = mapKeys(raw, PERSONA_KEY_MAP, file, issues);
  let locale = topLoc;
  if (isMap(value.表达规律)) {
    const res = mapKeys(value.表达规律, SPEECH_KEY_MAP, file, issues, {label: '表达规律'});
    locale = mergeLocale(locale, res.locale);
    value.表达规律 = res.value;
  }
  return {value, locale, issues};
}

export function normalizeEvent(raw, file = '') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale: topLoc} = mapKeys(raw, EVENT_KEY_MAP, file, issues);
  let locale = topLoc;
  if (isMap(value.触发时间)) {
    const tRes = mapKeys(value.触发时间, TRIGGER_TIME_KEY_MAP, file, issues, {label: '触发时间'});
    locale = mergeLocale(locale, tRes.locale);
    value.触发时间 = tRes.value;
  }
  if (has(value, '确认策略')) {
    value.确认策略 = mapEnum(value.确认策略, CONFIRMATION_POLICY_EN_TO_ZH).value;
  }
  if (Array.isArray(value.核心参与者)) {
    value.核心参与者 = value.核心参与者.map(normalizePlayerId);
  }
  if (has(value, '门槛') && value.门槛 !== null) {
    const cRes = normalizeCondition(value.门槛, file, issues);
    value.门槛 = cRes.value;
    locale = mergeLocale(locale, cRes.locale);
  }
  if (Array.isArray(value.分支)) {
    value.分支 = value.分支.map(bRaw => {
      if (!isMap(bRaw)) return bRaw;
      const bRes = mapKeys(bRaw, EVENT_BRANCH_KEY_MAP, file, issues, {label: '分支'});
      locale = mergeLocale(locale, bRes.locale);
      const branch = bRes.value;
      if (has(branch, '门槛') && branch.门槛 !== null) {
        const cRes = normalizeCondition(branch.门槛, file, issues);
        branch.门槛 = cRes.value;
        locale = mergeLocale(locale, cRes.locale);
      }
      if (Array.isArray(branch.变化)) {
        branch.变化 = branch.变化.map(ch => {
          const chRes = normalizeChange(ch, file, issues);
          locale = mergeLocale(locale, chRes.locale);
          return chRes.value;
        });
      }
      return branch;
    });
  }
  return {value, locale, issues};
}

export function normalizePosition(raw, file = '') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale: topLoc} = mapKeys(raw, POSITION_KEY_MAP, file, issues);
  let locale = topLoc;
  if (isMap(value.按分支)) {
    const byBranch = {};
    for (const [bId, detailRaw] of Object.entries(value.按分支)) {
      if (!isMap(detailRaw)) { setOwn(byBranch, bId, detailRaw); continue; }
      const dRes = mapKeys(detailRaw, POSITION_BRANCH_KEY_MAP, file, issues, {label: `按分支.${bId}`});
      locale = mergeLocale(locale, dRes.locale);
      setOwn(byBranch, bId, dRes.value);
    }
    value.按分支 = byBranch;
  }
  if (Array.isArray(value.事件触发语料)) {
    value.事件触发语料 = value.事件触发语料.map(dRaw => {
      if (!isMap(dRaw)) return dRaw;
      const dRes = mapKeys(dRaw, DIALOGUE_KEY_MAP, file, issues, {label: '事件触发语料'});
      locale = mergeLocale(locale, dRes.locale);
      return dRes.value;
    });
  }
  return {value, locale, issues};
}

export function normalizeChain(raw, file = '') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale: topLoc} = mapKeys(raw, CHAIN_KEY_MAP, file, issues);
  let locale = topLoc;
  if (Array.isArray(value.结局)) {
    value.结局 = value.结局.map(endRaw => {
      if (!isMap(endRaw)) return endRaw;
      const eRes = mapKeys(endRaw, CHAIN_ENDING_KEY_MAP, file, issues, {label: '结局'});
      locale = mergeLocale(locale, eRes.locale);
      return eRes.value;
    });
  }
  return {value, locale, issues};
}

function normalizeGroupChoices(rawChoices, file, issues) {
  if (!isMap(rawChoices)) return {value: rawChoices, locale: 'unknown'};
  const out = {};
  let locale = 'unknown';
  for (const [gid, choiceRaw] of Object.entries(rawChoices)) {
    if (!isMap(choiceRaw)) { setOwn(out, gid, choiceRaw); continue; }
    const res = mapKeys(choiceRaw, OPENING_GROUP_CHOICE_KEY_MAP, file, issues, {label: `角色组.${gid}`});
    locale = mergeLocale(locale, res.locale);
    setOwn(out, gid, res.value);
  }
  return {value: out, locale};
}

export function normalizeWorldline(raw, file = '') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale: topLoc} = mapKeys(raw, WORLDLINE_KEY_MAP, file, issues);
  let locale = topLoc;
  if (has(value, '角色组')) {
    const gRes = normalizeGroupChoices(value.角色组, file, issues);
    value.角色组 = gRes.value;
    locale = mergeLocale(locale, gRes.locale);
  }
  return {value, locale, issues};
}

export function normalizeOpeningOptions(raw, file = '') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale: topLoc} = mapKeys(raw, OPENING_OPTIONS_KEY_MAP, file, issues);
  let locale = topLoc;
  if (Array.isArray(value.选项)) {
    value.选项 = value.选项.map(itemRaw => {
      if (!isMap(itemRaw)) return itemRaw;
      const iRes = mapKeys(itemRaw, OPENING_OPTION_ITEM_KEY_MAP, file, issues, {label: '开局选项'});
      locale = mergeLocale(locale, iRes.locale);
      const item = iRes.value;
      if (isMap(item.选项)) {
        const choices = {};
        const seen = new Map();
        for (const [k, v] of Object.entries(item.选项)) {
          const canonical = k === 'not_occurred' ? '未发生' : k;
          if (canonical !== k) locale = mergeLocale(locale, 'en');
          if (seen.has(canonical) && seen.get(canonical) !== k) {
            issues.push(issue('字段.双语冲突', '错误', file,
              `开局选项 choices 同时包含“${seen.get(canonical)}”与“${k}”`));
            continue;
          }
          seen.set(canonical, k);
          setOwn(choices, canonical, v);
        }
        item.选项 = choices;
      }
      return item;
    });
  }
  return {value, locale, issues};
}

export function normalizeOpeningPlan(raw, file = '') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale: topLoc} = mapKeys(raw, OPENING_PLAN_KEY_MAP, file, issues);
  let locale = topLoc;
  if (has(value, '角色组')) {
    const gRes = normalizeGroupChoices(value.角色组, file, issues);
    value.角色组 = gRes.value;
    locale = mergeLocale(locale, gRes.locale);
  }
  if (isMap(value.历史选择)) {
    const choices = {};
    for (const [eid, choice] of Object.entries(value.历史选择)) {
      if (choice === 'not_occurred') {
        locale = mergeLocale(locale, 'en');
        setOwn(choices, eid, '未发生');
      } else {
        setOwn(choices, eid, choice);
      }
    }
    value.历史选择 = choices;
  }
  return {value, locale, issues};
}

export function normalizeEntry(raw, internalLib, diskLib = internalLib, file = '') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const targetIdKey = `${internalLib}ID`;
  const idAliases = new Set(['id', `${diskLib}_id`, `${internalLib}_id`, targetIdKey]);
  if (internalLib === '地点') idAliases.add('location_id');
  if (internalLib === '装备') idAliases.add('equipment_id');
  if (internalLib === '技能') idAliases.add('skill_id');
  const enToZh = {name: '名称'};
  for (const alias of idAliases) {
    if (alias !== targetIdKey) enToZh[alias] = targetIdKey;
  }
  if (internalLib === '装备') enToZh.unique = '唯一';
  if (internalLib === '地点') Object.assign(enToZh, LOCATION_FIELD_MAP);
  const {value, locale: topLoc} = mapKeys(raw, enToZh, file, issues, {label: `条目.${internalLib}`});
  let locale = topLoc;
  if (internalLib === '地点') {
    if (Array.isArray(value.通道)) {
      value.通道 = value.通道.map(ch => {
        if (!isMap(ch)) return ch;
        const cRes = mapKeys(ch, CHANNEL_KEY_MAP, file, issues, {label: '通道'});
        locale = mergeLocale(locale, cRes.locale);
        return cRes.value;
      });
    }
    if (isMap(value.底图)) {
      const bRes = mapKeys(value.底图, BASEMAP_KEY_MAP, file, issues, {label: '底图'});
      locale = mergeLocale(locale, bRes.locale);
      value.底图 = bRes.value;
    }
  }
  return {value, locale, issues};
}

export function normalizeSourceRecord(raw, file = '') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale} = mapKeys(raw, SOURCE_RECORD_KEY_MAP, file, issues, {label: '出处'});
  return {value, locale, issues};
}

export function normalizeSettingsInput(raw, file = 'yggdrasill.yaml') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value: root, locale: rootLoc} = mapKeys(raw, SETTINGS_ROOT_KEY_MAP, file, issues);
  let locale = rootLoc;
  if (!isMap(root.运行参数)) return {value: root, locale, issues};
  const {value: s, locale: sLoc} = mapKeys(root.运行参数, SETTINGS_KEY_MAP, file, issues, {label: '运行参数'});
  locale = mergeLocale(locale, sLoc);
  for (const key of ['经历', '候选', '动态伏笔']) {
    if (isMap(s[key])) {
      const res = mapKeys(s[key], COUNT_CHARS_KEY_MAP, file, issues, {label: key});
      locale = mergeLocale(locale, res.locale);
      s[key] = res.value;
    }
  }
  if (isMap(s.在场角色)) {
    const res = mapKeys(s.在场角色, PRESENT_CHARS_KEY_MAP, file, issues, {label: '在场角色'});
    locale = mergeLocale(locale, res.locale);
    s.在场角色 = res.value;
  }
  if (isMap(s.条目字符)) {
    const ecMap = {...ENTRY_CHARS_DEFAULT_KEY_MAP, ...BUILTIN_LIBRARY_EN_TO_ZH};
    const res = mapKeys(s.条目字符, ecMap, file, issues, {label: '条目字符'});
    locale = mergeLocale(locale, res.locale);
    s.条目字符 = res.value;
  }
  root.运行参数 = s;
  return {value: root, locale, issues};
}

export function normalizeCommand(command, file = '') {
  const issues = [];
  if (!isMap(command) || Object.keys(command).length !== 1) {
    return {value: command, name: null, locale: 'unknown', issues};
  }
  const rawName = Object.keys(command)[0];
  const rawParams = command[rawName];
  const nameRes = mapEnum(rawName, COMMAND_NAME_EN_TO_ZH);
  const name = nameRes.value;
  let locale = nameRes.locale;
  if (!isMap(rawParams)) return {value: {[name]: rawParams}, name, locale, issues};
  const paramMap = COMMAND_PARAM_MAPS[name];
  if (!paramMap) return {value: {[name]: rawParams}, name, locale, issues};
  const pRes = mapKeys(rawParams, paramMap, file, issues, {label: `命令.${rawName}`});
  locale = mergeLocale(locale, pRes.locale);
  const params = pRes.value;
  if (name === '确认事件') {
    if (Array.isArray(params.实际参与者)) params.实际参与者 = params.实际参与者.map(normalizePlayerId);
  } else if (name === '动态事件') {
    if (Array.isArray(params.实际参与者)) params.实际参与者 = params.实际参与者.map(normalizePlayerId);
    if (Array.isArray(params.变化)) {
      params.变化 = params.变化.map(ch => normalizeChange(ch, file, issues).value);
    }
  } else if (name === '写场景') {
    if (isMap(params.当前地点)) {
      params.当前地点 = mapKeys(params.当前地点, CURRENT_LOCATION_KEY_MAP, file, issues, {label: '当前地点'}).value;
    }
    if (isMap(params.在场)) {
      const next = {};
      for (const [k, v] of Object.entries(params.在场)) setOwn(next, normalizePlayerId(k), v);
      params.在场 = next;
    }
  } else if (name === '待定项') {
    if (has(params, '操作')) params.操作 = mapEnum(params.操作, PENDING_OP_EN_TO_ZH).value;
    if (typeof params.字段路径 === 'string') params.字段路径 = normalizeDotPath(params.字段路径);
  } else if (name === '动态伏笔') {
    if (has(params, '操作')) params.操作 = mapEnum(params.操作, FORESHADOW_OP_EN_TO_ZH).value;
    if (Array.isArray(params.相关角色)) params.相关角色 = params.相关角色.map(normalizePlayerId);
  } else if (name === '触发回溯') {
    if (typeof params.主体 === 'string') params.主体 = normalizePlayerId(params.主体);
    if (Array.isArray(params.保留变化)) {
      params.保留变化 = params.保留变化.map(ch => normalizeChange(ch, file, issues).value);
    }
  }
  return {value: {[name]: params}, name, locale, issues};
}

// ---------------------------------------------------------------------------
// 6. 世界书路径归一化与错误定位映射
// ---------------------------------------------------------------------------

export function normalizeWorldbookPath(relPath, libraryDiskToInternal = {}) {
  const parts = String(relPath).split('/');
  if (!parts.length) return {internalPath: relPath, locale: 'unknown'};
  const top = parts[0];
  let locale = 'unknown';
  const out = [...parts];
  if (has(FIXED_ROOT_EN_TO_ZH, top)) {
    out[0] = FIXED_ROOT_EN_TO_ZH[top];
    locale = 'en';
    if (out[0] === '设定' && parts.length === 2) {
      const m = parts[1].match(/^([^.]+)(\..+)$/u);
      if (m && has(DECLARATION_FILE_EN_TO_ZH, m[1])) {
        out[1] = `${DECLARATION_FILE_EN_TO_ZH[m[1]]}${m[2]}`;
      }
    } else if (out[0] === '角色') {
      if (parts.length === 3) {
        if (parts[2] === 'group.yaml') out[2] = '角色组.yaml';
        else if (parts[2] === 'basic-info.txt') out[2] = '基本信息.txt';
        else if (parts[2] === 'profiles') out[2] = '档案';
      } else if (parts.length >= 4 && parts[2] === 'profiles') {
        out[2] = '档案';
        if (parts.length === 5) {
          if (parts[4] === 'basic-info.txt') out[4] = '基本信息.txt';
          else if (parts[4] === 'persona.txt') out[4] = '角色印象.txt';
        }
      }
    } else if (out[0] === '历史') {
      if (parts.length === 2) {
        const m = parts[1].match(/^opening-options(\..+)$/u);
        if (m) out[1] = `开局选项${m[1]}`;
      }
      if (parts.length >= 2 && has(HISTORY_SUBDIR_EN_TO_ZH, parts[1])) {
        out[1] = HISTORY_SUBDIR_EN_TO_ZH[parts[1]];
        if (out[1] === '事件') {
          if (parts.length === 4) {
            const m = parts[3].match(/^event(\..+)$/u);
            if (m) out[3] = `事件${m[1]}`;
            else if (parts[3] === 'characters') out[3] = '角色';
          } else if (parts.length >= 5 && parts[3] === 'characters') {
            out[3] = '角色';
          }
        }
      }
    }
  } else if (has(FIXED_ROOT_ZH_TO_EN, top)) {
    locale = 'zh';
  } else if (has(TEXT_CONTAINER_EN_TO_ZH, top)) {
    out[0] = TEXT_CONTAINER_EN_TO_ZH[top];
    locale = 'en';
    if (out[0] === '世界概况' && parts.length >= 2 && parts[1] === 'worldlines') {
      out[1] = '世界线';
    }
  } else if (has(TEXT_CONTAINER_ZH_TO_EN, top)) {
    locale = 'zh';
  } else if (has(BUILTIN_LIBRARY_EN_TO_ZH, top)) {
    out[0] = BUILTIN_LIBRARY_EN_TO_ZH[top];
    locale = 'en';
    if (parts.length === 2) {
      const m = parts[1].match(/^([^.]+)(\..+)$/u);
      if (m && m[1] === top) out[1] = `${out[0]}${m[2]}`;
    }
  } else if (has(BUILTIN_LIBRARY_ZH_TO_EN, top)) {
    locale = 'zh';
  } else if (has(libraryDiskToInternal, top)) {
    out[0] = libraryDiskToInternal[top];
  }
  return {internalPath: out.join('/'), locale};
}

export function remapIssueFile(file, diskPathMap) {
  if (typeof file !== 'string' || !diskPathMap) return file;
  const lookup = key => (diskPathMap instanceof Map ? diskPathMap.get(key) : (has(diskPathMap, key) ? diskPathMap[key] : undefined));
  const exact = lookup(file);
  if (exact) return exact;
  const hashIndex = file.indexOf('#');
  if (hashIndex > 0) {
    const base = file.slice(0, hashIndex), suffix = file.slice(hashIndex);
    const mapped = lookup(base);
    if (mapped) return `${mapped}${suffix}`;
  }
  return file;
}

// ---------------------------------------------------------------------------
// 7. 反归一化（内部规范 → 英文键），供 Wave 2 migrate --to-english 等复用
// ---------------------------------------------------------------------------

function reverseKeys(obj, zhToEn) {
  if (!isMap(obj)) return obj;
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    setOwn(out, has(zhToEn, k) ? zhToEn[k] : k, v);
  }
  return out;
}

const INV_CALENDAR = invert(CALENDAR_KEY_MAP);
const INV_SPACE = invert(SPACE_KEY_MAP);
const INV_EVENT_TYPES = invert(EVENT_TYPES_KEY_MAP);
const INV_SESSION_VARS = invert(SESSION_VARS_KEY_MAP);
const INV_ABILITIES = invert(ABILITIES_KEY_MAP);
const INV_CHARACTER_TYPES = invert(CHARACTER_TYPES_KEY_MAP);
const INV_TEXT_RULES = invert(TEXT_RULES_KEY_MAP);
const INV_TIME_LOOP = invert(TIME_LOOP_KEY_MAP);
const INV_GROUP = invert(GROUP_KEY_MAP);
const INV_BASIC_INFO = invert(BASIC_INFO_KEY_MAP);
const INV_PERSONA = invert(PERSONA_KEY_MAP);
const INV_EVENT = invert(EVENT_KEY_MAP);
const INV_POSITION = invert(POSITION_KEY_MAP);
const INV_CHAIN = invert(CHAIN_KEY_MAP);
const INV_WORLDLINE = invert(WORLDLINE_KEY_MAP);
const INV_OPENING_OPTIONS = invert(OPENING_OPTIONS_KEY_MAP);
const INV_OPENING_PLAN = invert(OPENING_PLAN_KEY_MAP);
const INV_CHANGE = invert(CHANGE_KEY_MAP);

export function denormalizeToEnglish(value, kind) {
  if (!isMap(value)) return value;
  switch (kind) {
    case 'calendar': case '纪年': return reverseKeys(value, INV_CALENDAR);
    case 'space': case '空间': return reverseKeys(value, INV_SPACE);
    case 'event-types': case '事件分类': return reverseKeys(value, INV_EVENT_TYPES);
    case 'session-vars': case '本局变量': return reverseKeys(value, INV_SESSION_VARS);
    case 'abilities': case '能力': return reverseKeys(value, INV_ABILITIES);
    case 'character-types': case '角色分类': return reverseKeys(value, INV_CHARACTER_TYPES);
    case 'text-rules': case '文本规范': return reverseKeys(value, INV_TEXT_RULES);
    case 'time-loop': case '时间回溯': return reverseKeys(value, INV_TIME_LOOP);
    case 'group': case '角色组': return reverseKeys(value, INV_GROUP);
    case 'basic-info': case '基本信息': return reverseKeys(value, INV_BASIC_INFO);
    case 'persona': case '角色印象': return reverseKeys(value, INV_PERSONA);
    case 'event': case '事件': return reverseKeys(value, INV_EVENT);
    case 'position': case '角色位置': return reverseKeys(value, INV_POSITION);
    case 'chain': case '事件串': return reverseKeys(value, INV_CHAIN);
    case 'worldline': case '世界线': return reverseKeys(value, INV_WORLDLINE);
    case 'opening-options': case '开局选项': return reverseKeys(value, INV_OPENING_OPTIONS);
    case 'opening-plan': case '开局方案': return reverseKeys(value, INV_OPENING_PLAN);
    case 'change': case '变化': return reverseKeys(value, INV_CHANGE);
    case 'card': case '卡面': return denormalizeCardToEnglish(value);
    case 'theme': case '主题': return denormalizeThemeToEnglish(value);
    case 'guidelines-config': case '规范配置': return denormalizeGuidelinesConfigToEnglish(value);
    case 'guidelines-meta': case '规范元数据': return denormalizeGuidelinesMetaToEnglish(value);
    case 'novel-frontmatter': case '小说frontmatter': return denormalizeNovelFrontmatterToEnglish(value);
    case 'settings': case '运行参数': return denormalizeSettingsToEnglish(value);
    default: return value;
  }
}

// ---------------------------------------------------------------------------
// 8. 项目级槽位解析与冲突检测（零 node:*）
// ---------------------------------------------------------------------------

export function detectSlotConflictsInMap(names, enToZh) {
  const set = names instanceof Set ? names : new Set(names ?? []);
  const conflicts = [];
  for (const [en, zh] of Object.entries(enToZh)) {
    if (en !== zh && set.has(en) && set.has(zh)) conflicts.push({en, zh});
  }
  return conflicts;
}

export function resolveNamedSlot(names, enName, zhName) {
  const set = names instanceof Set ? names : new Set(names ?? []);
  const hasEn = set.has(enName);
  const hasZh = zhName !== enName && set.has(zhName);
  if (hasEn && hasZh) {
    return {en: enName, zh: zhName, found: null, locale: 'conflict', conflict: true};
  }
  if (hasEn) return {en: enName, zh: zhName, found: enName, locale: 'en', conflict: false};
  if (hasZh) return {en: enName, zh: zhName, found: zhName, locale: 'zh', conflict: false};
  return {en: enName, zh: zhName, found: null, locale: 'none', conflict: false};
}

export function detectProjectSlotConflicts(names) {
  return detectSlotConflictsInMap(names, PROJECT_PATH_EN_TO_ZH);
}

export function resolveProjectSlot(names, slotKey) {
  const en = has(PROJECT_PATH_EN_TO_ZH, slotKey)
    ? slotKey
    : (has(PROJECT_PATH_ZH_TO_EN, slotKey) ? PROJECT_PATH_ZH_TO_EN[slotKey] : null);
  if (!en) {
    const set = names instanceof Set ? names : new Set(names ?? []);
    return {en: slotKey, zh: slotKey, found: set.has(slotKey) ? slotKey : null, locale: 'unknown', conflict: false};
  }
  return resolveNamedSlot(names, en, PROJECT_PATH_EN_TO_ZH[en]);
}

// ---------------------------------------------------------------------------
// 9. card.yaml / appearance / guidelines / novel 映射表与双向转换
// ---------------------------------------------------------------------------

export const CARD_KEY_MAP = freeze({
  card_id: '卡ID',
  card_version: '卡版本',
  name: '名称',
  description: '描述',
  opening: '开局',
  greeting: '开场白',
  opening_commands: '开场命令',
  optional_present: '可选在场',
  required_groups: '必需角色组',
  player: '玩家',
  plan_openings: '按方案',
});
const INV_CARD = invert(CARD_KEY_MAP);

export const CARD_OPENING_KEY_MAP = freeze({
  worldline: '世界线',
  start_time: '开局时间',
  plan: '方案',
  character_groups: '角色组',
  history_choices: '历史选择',
  player: '玩家',
});
const INV_CARD_OPENING = invert(CARD_OPENING_KEY_MAP);

export const CARD_PLAN_OPENING_KEY_MAP = freeze({
  greeting: '开场白',
  opening_commands: '开场命令',
  optional_present: '可选在场',
  required_groups: '必需角色组',
  player: '玩家',
});
const INV_CARD_PLAN_OPENING = invert(CARD_PLAN_OPENING_KEY_MAP);

export const CARD_PLAYER_KEY_MAP = freeze({
  mode: '模式',
  roleplay_group: '扮演角色组',
  profile: '档案',
});
const INV_CARD_PLAYER = invert(CARD_PLAYER_KEY_MAP);

export const CARD_PLAYER_MODE_EN_TO_ZH = freeze({
  custom: '自建',
  roleplay: '扮演',
});
export const CARD_PLAYER_MODE_ZH_TO_EN = invert(CARD_PLAYER_MODE_EN_TO_ZH);

export const THEME_KEY_MAP = freeze({
  id: 'id',
  name: '名称',
  description: '说明',
  default: '默认',
  base: '基座',
  css_file: '样式文件',
  css: '样式',
  tokens: '令牌',
  layout: '布局',
});
const INV_THEME = invert(THEME_KEY_MAP);

export const THEME_LAYOUT_KEY_MAP = freeze({
  floor_variant: '每楼形态',
  prose_enhance: '正文美化',
  dialogue_highlight: '对白高亮',
  first_line_indent: '首行缩进',
});
export const THEME_LAYOUT_ZH_TO_EN = invert(THEME_LAYOUT_KEY_MAP);

export const GUIDELINES_SUBDIR_EN_TO_ZH = freeze({
  rules: '文本规范',
  styles: '文风',
  narrators: '旁白',
});
export const GUIDELINES_SUBDIR_ZH_TO_EN = invert(GUIDELINES_SUBDIR_EN_TO_ZH);

export const GUIDELINES_CONFIG_KEY_MAP = freeze({
  writing_rules: '文本规范',
  style: '文风',
  narrator: '旁白',
});
const INV_GUIDELINES_CONFIG = invert(GUIDELINES_CONFIG_KEY_MAP);

export const GUIDELINES_VALUE_EN_TO_ZH = freeze({
  off: '关闭',
  builtin: '内置默认',
  unrestricted: '不限定',
  inherit: '跟随作品默认',
  follow: '跟随作品默认',
});
export const GUIDELINES_VALUE_ZH_TO_EN = freeze({
  关闭: 'off',
  内置默认: 'builtin',
  不限定: 'unrestricted',
  跟随作品默认: 'inherit',
});

export const GUIDELINES_META_KEY_MAP = freeze({
  title: '标题',
  summary: '简介',
  pov: '人称',
  length: '篇幅',
  name: '称呼',
  identity: '身份',
  personality: '性格立场',
  tone: '口吻',
});
export const GUIDELINES_META_ZH_TO_EN = invert(GUIDELINES_META_KEY_MAP);

export const NOVEL_SUBDIR_EN_TO_ZH = freeze({
  chapters: '正文',
  storylines: '剧情线',
  branches: '番外',
  notes: '笔记',
});
export const NOVEL_SUBDIR_ZH_TO_EN = invert(NOVEL_SUBDIR_EN_TO_ZH);

export const NOVEL_FILE_EN_TO_ZH = freeze({
  'book.yaml': '书目.yaml',
  'outline.md': '总纲.md',
  'volume.yaml': '卷.yaml',
  'chapter.yaml': '章节.yaml',
  'branch.yaml': '支线.yaml',
  'storyline.yaml': '支线.yaml',
});
export const NOVEL_FILE_ZH_TO_EN = freeze({
  '书目.yaml': 'book.yaml',
  '总纲.md': 'outline.md',
  '卷.yaml': 'volume.yaml',
  '章节.yaml': 'chapter.yaml',
  '支线.yaml': 'branch.yaml',
});

export const NOVEL_FRONTMATTER_KEY_MAP = freeze({
  title: '标题',
  status: '状态',
  synopsis: '梗概',
  time: '时间',
  worldline: '世界线',
  location: '地点',
  scene: '场景',
  pov: '视角',
  cast: '出场',
  anchor_event: '锚点事件',
  target_event: '目标事件',
  narrative_order: '叙事顺序',
  source_save: '来源存档',
  synced: '已记账',
});
export const NOVEL_FRONTMATTER_ZH_TO_EN = invert(NOVEL_FRONTMATTER_KEY_MAP);

export const NOVEL_STATUS_EN_TO_ZH = freeze({
  draft: '草稿',
  polishing: '润色',
  final: '定稿',
});
export const NOVEL_STATUS_ZH_TO_EN = invert(NOVEL_STATUS_EN_TO_ZH);

export const NOVEL_NARRATIVE_ORDER_EN_TO_ZH = freeze({
  chronological: '顺叙',
  flashback: '倒叙',
  intercut: '插叙',
});
export const NOVEL_NARRATIVE_ORDER_ZH_TO_EN = invert(NOVEL_NARRATIVE_ORDER_EN_TO_ZH);

export const NOVEL_BOOK_KEY_MAP = freeze({
  title: '书名',
  author: '作者',
  description: '简介',
  order: '排序',
  export: '导出',
  writing_rules: '文本规范',
  style_preset: '文风预设',
  default_style: '默认文风',
});
const INV_NOVEL_BOOK = invert(NOVEL_BOOK_KEY_MAP);

export const NOVEL_EXPORT_KEY_MAP = freeze({
  language: '语言',
});
const INV_NOVEL_EXPORT = invert(NOVEL_EXPORT_KEY_MAP);

export const NOVEL_VOLUME_KEY_MAP = freeze({
  title: '标题',
  description: '简介',
  order: '排序',
});
const INV_NOVEL_VOLUME = invert(NOVEL_VOLUME_KEY_MAP);

export const NOVEL_BRANCH_KEY_MAP = freeze({
  title: '标题',
  description: '简介',
  order: '排序',
  base_worldline: '基准世界线',
  base_time: '基准时间',
  anchor_event: '锚点事件',
  history_choices: '历史选择',
  premise: '前提',
  writing_rules: '文本规范',
  style_preset: '文风预设',
  default_style: '默认文风',
});
const INV_NOVEL_BRANCH = invert(NOVEL_BRANCH_KEY_MAP);

export const NOVEL_SOURCE_SAVE_KEY_MAP = freeze({
  save_id: '存档ID',
  floors: '楼层',
});
const INV_NOVEL_SOURCE_SAVE = invert(NOVEL_SOURCE_SAVE_KEY_MAP);

function normalizePlayerObject(raw, file, issues) {
  if (!isMap(raw)) return {value: raw, locale: 'unknown'};
  const res = mapKeys(raw, CARD_PLAYER_KEY_MAP, file, issues, {label: '玩家'});
  const p = res.value;
  if (has(p, '模式')) p.模式 = mapEnum(p.模式, CARD_PLAYER_MODE_EN_TO_ZH).value;
  return {value: p, locale: res.locale};
}

function normalizeCardOpening(raw, file, issues) {
  if (!isMap(raw)) return {value: raw, locale: 'unknown'};
  const res = mapKeys(raw, CARD_OPENING_KEY_MAP, file, issues, {label: '开局'});
  let locale = res.locale;
  const o = res.value;
  if (has(o, '角色组')) {
    const gRes = normalizeGroupChoices(o.角色组, file, issues);
    o.角色组 = gRes.value;
    locale = mergeLocale(locale, gRes.locale);
  }
  if (isMap(o.历史选择)) {
    const choices = {};
    for (const [eid, ch] of Object.entries(o.历史选择)) {
      if (ch === 'not_occurred') { locale = mergeLocale(locale, 'en'); setOwn(choices, eid, '未发生'); }
      else setOwn(choices, eid, ch);
    }
    o.历史选择 = choices;
  }
  if (has(o, '玩家')) {
    const pRes = normalizePlayerObject(o.玩家, file, issues);
    o.玩家 = pRes.value;
    locale = mergeLocale(locale, pRes.locale);
  }
  return {value: o, locale};
}

export function normalizeCard(raw, file = 'card.yaml') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale: topLoc} = mapKeys(raw, CARD_KEY_MAP, file, issues, {label: '卡面'});
  let locale = topLoc;
  if (has(value, '开局')) {
    const oRes = normalizeCardOpening(value.开局, file, issues);
    value.开局 = oRes.value;
    locale = mergeLocale(locale, oRes.locale);
  }
  if (Array.isArray(value.开场命令)) {
    value.开场命令 = value.开场命令.map(cmd => {
      const cRes = normalizeCommand(cmd, file);
      issues.push(...cRes.issues);
      locale = mergeLocale(locale, cRes.locale);
      return cRes.value;
    });
  }
  if (has(value, '可选在场') && Array.isArray(value.可选在场)) {
    value.可选在场 = value.可选在场.map(normalizePlayerId);
  }
  if (has(value, '必需角色组') && Array.isArray(value.必需角色组)) {
    value.必需角色组 = value.必需角色组.map(normalizePlayerId);
  }
  if (has(value, '玩家')) {
    const pRes = normalizePlayerObject(value.玩家, file, issues);
    value.玩家 = pRes.value;
    locale = mergeLocale(locale, pRes.locale);
  }
  if (isMap(value.按方案)) {
    const plans = {};
    for (const [planId, entryRaw] of Object.entries(value.按方案)) {
      if (!isMap(entryRaw)) { setOwn(plans, planId, entryRaw); continue; }
      const eRes = mapKeys(entryRaw, CARD_PLAN_OPENING_KEY_MAP, file, issues, {label: `按方案.${planId}`});
      locale = mergeLocale(locale, eRes.locale);
      const entry = eRes.value;
      if (Array.isArray(entry.开场命令)) {
        entry.开场命令 = entry.开场命令.map(cmd => {
          const cRes = normalizeCommand(cmd, file);
          issues.push(...cRes.issues);
          locale = mergeLocale(locale, cRes.locale);
          return cRes.value;
        });
      }
      if (Array.isArray(entry.可选在场)) entry.可选在场 = entry.可选在场.map(normalizePlayerId);
      if (Array.isArray(entry.必需角色组)) entry.必需角色组 = entry.必需角色组.map(normalizePlayerId);
      if (has(entry, '玩家')) {
        const pRes = normalizePlayerObject(entry.玩家, file, issues);
        entry.玩家 = pRes.value;
        locale = mergeLocale(locale, pRes.locale);
      }
      setOwn(plans, planId, entry);
    }
    value.按方案 = plans;
  }
  return {value, locale, issues};
}

export function normalizeThemeConfig(raw, file = 'appearance/theme.yaml') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const extendedMap = {...THEME_KEY_MAP, cssFile: '样式文件', ID: 'id', 简介: '说明', 继承: '基座'};
  const {value, locale: topLoc} = mapKeys(raw, extendedMap, file, issues, {label: '主题'});
  let locale = topLoc;
  if (isMap(value.布局)) {
    const lRes = mapKeys(value.布局, THEME_LAYOUT_KEY_MAP, file, issues, {label: '主题.layout'});
    value.布局 = lRes.value;
    locale = mergeLocale(locale, lRes.locale);
  }
  return {value, locale, issues};
}

export function normalizeGuidelinesConfig(raw, file = 'guidelines/config.yaml') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale: topLoc} = mapKeys(raw, GUIDELINES_CONFIG_KEY_MAP, file, issues, {label: '规范配置'});
  let locale = topLoc;
  for (const key of ['文本规范', '文风', '旁白']) {
    if (typeof value[key] === 'string') {
      const m = mapEnum(value[key].trim(), GUIDELINES_VALUE_EN_TO_ZH);
      value[key] = m.value;
      locale = mergeLocale(locale, m.locale);
    }
  }
  return {value, locale, issues};
}

export function normalizeGuidelinesMeta(raw, file = '') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale} = mapKeys(raw, GUIDELINES_META_KEY_MAP, file, issues, {label: '规范元数据'});
  return {value, locale, issues};
}

export function normalizeGuidelinesPath(relPath) {
  const clean = String(relPath ?? '').replace(/\\/gu, '/').replace(/^\.\//u, '').replace(/^\/+/u, '');
  const parts = clean.split('/');
  if (!parts.length || !parts[0]) return {internalPath: clean, locale: 'unknown'};
  let locale = 'unknown';
  let rest = parts;
  if (parts[0] === 'guidelines') {
    locale = 'en';
    rest = parts.slice(1);
  } else if (parts[0] === '规范') {
    locale = 'zh';
    rest = parts.slice(1);
  }
  if (!rest.length) return {internalPath: '规范', locale};
  const out = [...rest];
  if (out[0] === 'config.yaml') {
    out[0] = '配置.yaml';
    locale = mergeLocale(locale, 'en');
  } else if (out[0] === '配置.yaml') {
    locale = mergeLocale(locale, 'zh');
  } else if (has(GUIDELINES_SUBDIR_EN_TO_ZH, out[0])) {
    out[0] = GUIDELINES_SUBDIR_EN_TO_ZH[out[0]];
    locale = mergeLocale(locale, 'en');
  } else if (has(GUIDELINES_SUBDIR_ZH_TO_EN, out[0])) {
    locale = mergeLocale(locale, 'zh');
  }
  return {internalPath: `规范/${out.join('/')}`, locale};
}

export function normalizeNovelFrontmatter(raw, file = '') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale: topLoc} = mapKeys(raw, NOVEL_FRONTMATTER_KEY_MAP, file, issues, {label: '小说章节'});
  let locale = topLoc;
  if (typeof value.状态 === 'string') {
    const sRes = mapEnum(value.状态.trim(), NOVEL_STATUS_EN_TO_ZH);
    value.状态 = sRes.value;
    locale = mergeLocale(locale, sRes.locale);
  }
  if (typeof value.叙事顺序 === 'string') {
    const oRes = mapEnum(value.叙事顺序.trim(), NOVEL_NARRATIVE_ORDER_EN_TO_ZH);
    value.叙事顺序 = oRes.value;
    locale = mergeLocale(locale, oRes.locale);
  }
  if (isMap(value.来源存档)) {
    const ssRes = mapKeys(value.来源存档, NOVEL_SOURCE_SAVE_KEY_MAP, file, issues, {label: '来源存档'});
    value.来源存档 = ssRes.value;
    locale = mergeLocale(locale, ssRes.locale);
  }
  return {value, locale, issues};
}

export function normalizeNovelBook(raw, file = 'novel/book.yaml') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale: topLoc} = mapKeys(raw, NOVEL_BOOK_KEY_MAP, file, issues, {label: '书目'});
  let locale = topLoc;
  if (isMap(value.导出)) {
    const eRes = mapKeys(value.导出, NOVEL_EXPORT_KEY_MAP, file, issues, {label: '书目.导出'});
    value.导出 = eRes.value;
    locale = mergeLocale(locale, eRes.locale);
  }
  return {value, locale, issues};
}

export function normalizeNovelVolumeMeta(raw, file = '') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale} = mapKeys(raw, NOVEL_VOLUME_KEY_MAP, file, issues, {label: '卷'});
  return {value, locale, issues};
}

export function normalizeNovelBranchMeta(raw, file = '') {
  const issues = [];
  if (!isMap(raw)) return {value: raw, locale: 'unknown', issues};
  const {value, locale: topLoc} = mapKeys(raw, NOVEL_BRANCH_KEY_MAP, file, issues, {label: '支线'});
  let locale = topLoc;
  if (isMap(value.历史选择)) {
    const choices = {};
    for (const [eid, ch] of Object.entries(value.历史选择)) {
      if (ch === 'not_occurred') { locale = mergeLocale(locale, 'en'); setOwn(choices, eid, '未发生'); }
      else setOwn(choices, eid, ch);
    }
    value.历史选择 = choices;
  }
  return {value, locale, issues};
}

export function normalizeNovelPathSchema(relPath) {
  const clean = String(relPath ?? '').replace(/\\/gu, '/').replace(/^\.\//u, '').replace(/^\/+/u, '');
  const parts = clean.split('/');
  if (!parts.length || !parts[0]) return {internalPath: clean, locale: 'unknown'};
  let locale = 'unknown';
  let rest = parts;
  if (parts[0] === 'novel') {
    locale = 'en';
    rest = parts.slice(1);
  } else if (parts[0] === '小说') {
    locale = 'zh';
    rest = parts.slice(1);
  }
  if (!rest.length) return {internalPath: '', locale};
  const out = [...rest];
  if (has(NOVEL_FILE_EN_TO_ZH, out[0])) {
    out[0] = NOVEL_FILE_EN_TO_ZH[out[0]];
    locale = mergeLocale(locale, 'en');
  } else if (has(NOVEL_FILE_ZH_TO_EN, out[0])) {
    locale = mergeLocale(locale, 'zh');
  } else if (has(NOVEL_SUBDIR_EN_TO_ZH, out[0])) {
    out[0] = NOVEL_SUBDIR_EN_TO_ZH[out[0]];
    locale = mergeLocale(locale, 'en');
  } else if (has(NOVEL_SUBDIR_ZH_TO_EN, out[0])) {
    locale = mergeLocale(locale, 'zh');
  }
  const lastIdx = out.length - 1;
  if (lastIdx > 0 && has(NOVEL_FILE_EN_TO_ZH, out[lastIdx])) {
    out[lastIdx] = NOVEL_FILE_EN_TO_ZH[out[lastIdx]];
    locale = mergeLocale(locale, 'en');
  } else if (lastIdx > 0 && has(NOVEL_FILE_ZH_TO_EN, out[lastIdx])) {
    locale = mergeLocale(locale, 'zh');
  }
  return {internalPath: out.join('/'), locale};
}

// ---------------------------------------------------------------------------
// 10. ISO 纪年转换纯函数
// ---------------------------------------------------------------------------

export function convertDateToIso(value, calendarDecl) {
  if (typeof value !== 'string' || !value || !isMap(calendarDecl)) return value;
  const cal = normalizeCalendar(calendarDecl).value;
  if (!isMap(cal) || typeof cal.前缀 !== 'string' || !Number.isSafeInteger(cal.年位数)) return value;
  const prefix = cal.前缀;
  const digits = cal.年位数;
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const cjkRe = new RegExp(`^${escaped}(前)?(\\d{1,11})年(?:(\\d{1,2})月(\\d{1,2})日)?$`, 'u');
  const match = cjkRe.exec(value);
  if (!match) return value;
  const pre = Boolean(match[1]);
  const rawYear = Number(match[2]);
  if (pre && rawYear === 0) return value;
  const yearText = String(rawYear).padStart(digits, '0');
  const hasMd = match[3] !== undefined && match[4] !== undefined;
  if (!hasMd) return `${prefix}${pre ? '-' : ''}${yearText}`;
  const mm = String(Number(match[3])).padStart(2, '0');
  const dd = String(Number(match[4])).padStart(2, '0');
  return `${prefix}${pre ? '-' : ''}${yearText}-${mm}-${dd}`;
}

// ---------------------------------------------------------------------------
// 11. 递归英文反归一化（供 migrateProjectToEnglish 单一事实源复用）
// ---------------------------------------------------------------------------

const INV_LOCATION_FIELD = invert(LOCATION_FIELD_MAP);
const INV_CHANNEL = invert(CHANNEL_KEY_MAP);
const INV_BASEMAP = invert(BASEMAP_KEY_MAP);
const INV_LIBRARY = invert(LIBRARY_KEY_MAP);
const INV_FIELD_SCHEMA = invert(FIELD_SCHEMA_KEY_MAP);
const INV_FIELD_MAP = invert(FIELD_MAP_KEY_MAP);
const INV_DIMENSION = invert(DIMENSION_KEY_MAP);
const INV_DIMENSION_MEMBER = invert(DIMENSION_MEMBER_KEY_MAP);
const INV_SKILL_RULE = invert(SKILL_RULE_KEY_MAP);
const INV_ID_RULE = invert(ID_RULE_KEY_MAP);
const INV_LENGTH_BUDGET = invert(LENGTH_BUDGET_KEY_MAP);
const INV_COUNT_CHARS = invert(COUNT_CHARS_KEY_MAP);
const INV_VARIANT = invert(VARIANT_KEY_MAP);
const INV_PROFILE_ITEM = invert(PROFILE_ITEM_KEY_MAP);
const INV_INITIAL_EQUIPMENT = invert(INITIAL_EQUIPMENT_KEY_MAP);
const INV_EQUIPMENT_VALUE = invert(EQUIPMENT_VALUE_KEY_MAP);
const INV_APPEARANCE = invert(APPEARANCE_KEY_MAP);
const INV_BASIC_ABILITIES = invert(BASIC_ABILITIES_KEY_MAP);
const INV_SKILL_NOTE = invert(SKILL_NOTE_KEY_MAP);
const INV_SPEECH = invert(SPEECH_KEY_MAP);
const INV_TRIGGER_TIME = invert(TRIGGER_TIME_KEY_MAP);
const INV_EVENT_BRANCH = invert(EVENT_BRANCH_KEY_MAP);
const INV_POSITION_BRANCH = invert(POSITION_BRANCH_KEY_MAP);
const INV_DIALOGUE = invert(DIALOGUE_KEY_MAP);
const INV_CHAIN_ENDING = invert(CHAIN_ENDING_KEY_MAP);
const INV_OPENING_GROUP_CHOICE = invert(OPENING_GROUP_CHOICE_KEY_MAP);
const INV_OPENING_OPTION_ITEM = invert(OPENING_OPTION_ITEM_KEY_MAP);
const INV_SOURCE_RECORD = invert(SOURCE_RECORD_KEY_MAP);
const INV_SETTINGS_ROOT = invert(SETTINGS_ROOT_KEY_MAP);
const INV_SETTINGS = invert(SETTINGS_KEY_MAP);
const INV_PRESENT_CHARS = invert(PRESENT_CHARS_KEY_MAP);
const INV_ENTRY_CHARS_DEFAULT = invert(ENTRY_CHARS_DEFAULT_KEY_MAP);
const INV_CURRENT_LOCATION = invert(CURRENT_LOCATION_KEY_MAP);

const INV_CONDITION_PARAM_KEY_MAPS = freeze(
  Object.fromEntries(Object.entries(CONDITION_PARAM_KEY_MAPS).map(([type, m]) => [type, invert(m)])),
);
const INV_COMMAND_PARAM_MAPS = freeze(
  Object.fromEntries(Object.entries(COMMAND_PARAM_MAPS).map(([name, m]) => [name, invert(m)])),
);

function orderObjectKeys(obj, keyOrder) {
  if (!isMap(obj) || !Array.isArray(keyOrder) || !keyOrder.length) return obj;
  const out = {};
  for (const key of keyOrder) {
    if (has(obj, key)) setOwn(out, key, obj[key]);
  }
  for (const [k, v] of Object.entries(obj)) {
    if (!has(out, k)) setOwn(out, k, v);
  }
  return out;
}

function reverseEnum(val, zhToEn) {
  return typeof val === 'string' && has(zhToEn, val) ? zhToEn[val] : val;
}

function denormalizePlayerId(val) {
  return val === '玩家' ? 'player' : val;
}

function denormalizeSubjectId(val) {
  if (val === '<主体>') return '<subject>';
  if (val === '玩家') return 'player';
  return val;
}

function denormalizeLibName(name) {
  return has(BUILTIN_LIBRARY_ZH_TO_EN, name) ? BUILTIN_LIBRARY_ZH_TO_EN[name] : name;
}

export function denormalizeDotPathToEnglish(rawPath, {allowSubject = false} = {}) {
  if (typeof rawPath !== 'string' || !rawPath.length) return rawPath;
  const parts = rawPath.split('.');
  if (parts[0] === '世界' || parts[0] === 'world') {
    parts[0] = 'world';
    if (parts[1] === '剧情标记') parts[1] = 'plot_flags';
    return parts.join('.');
  }
  if (parts[0] === '角色' || parts[0] === 'character') {
    parts[0] = 'character';
    if (parts.length >= 2) {
      if (allowSubject && parts[1] === '<主体>') parts[1] = '<subject>';
      else if (parts[1] === '玩家') parts[1] = 'player';
    }
    if (parts.length >= 3 && has(ROLE_SKELETON_ZH_TO_EN, parts[2])) {
      parts[2] = ROLE_SKELETON_ZH_TO_EN[parts[2]];
    }
    return parts.join('.');
  }
  return rawPath;
}

export function denormalizeDomainRefToEnglish(value) {
  if (value === '纪年') return 'calendar';
  if (typeof value !== 'string') return value;
  const dot = value.indexOf('.');
  if (dot < 0) return value;
  const prefix = value.slice(0, dot), rest = value.slice(dot + 1);
  if (prefix === '词表' && rest === '装备状态') return 'vocab.equipment_state';
  if (has(DOMAIN_PREFIX_ZH_TO_EN, prefix)) return `${DOMAIN_PREFIX_ZH_TO_EN[prefix]}.${rest}`;
  return value;
}

function denormalizeRefTargetToEnglish(value) {
  return has(FIELD_REF_ZH_TO_EN, value) ? FIELD_REF_ZH_TO_EN[value] : value;
}

function denormalizeIdNamespaceToEnglish(ns) {
  if (has(ID_NAMESPACE_ZH_TO_EN, ns)) return ID_NAMESPACE_ZH_TO_EN[ns];
  if (typeof ns === 'string' && ns.endsWith('ID') && ns.length > 2) {
    const rawLib = ns.slice(0, -2);
    return `${denormalizeLibName(rawLib)}_id`;
  }
  return ns;
}

function denormalizeFieldSchemaToEnglish(schema) {
  if (!isMap(schema)) return schema;
  const out = reverseKeys(schema, INV_FIELD_SCHEMA);
  if (has(out, 'shape')) out.shape = reverseEnum(out.shape, FIELD_SHAPE_ZH_TO_EN);
  if (typeof out.values === 'string') out.values = denormalizeDomainRefToEnglish(out.values);
  if (typeof out.ref === 'string') out.ref = denormalizeRefTargetToEnglish(out.ref);
  if (isMap(out.subfields)) {
    const subs = {};
    for (const [k, v] of Object.entries(out.subfields)) setOwn(subs, k, denormalizeFieldSchemaToEnglish(v));
    out.subfields = subs;
  }
  if (isMap(out.map)) {
    const m = reverseKeys(out.map, INV_FIELD_MAP);
    if (has(m, 'key')) m.key = denormalizeFieldSchemaToEnglish(m.key);
    if (has(m, 'value')) m.value = denormalizeFieldSchemaToEnglish(m.value);
    out.map = m;
  }
  if (isMap(out.set)) out.set = denormalizeFieldSchemaToEnglish(out.set);
  return out;
}

function denormalizeFieldSchemaMapToEnglish(rawMap) {
  if (!isMap(rawMap)) return rawMap;
  const out = {};
  for (const [k, v] of Object.entries(rawMap)) setOwn(out, k, denormalizeFieldSchemaToEnglish(v));
  return out;
}

export function denormalizeConditionToEnglish(node, {isoDates = false, calendarDecl = null} = {}) {
  if (!isMap(node)) return node;
  const keys = Object.keys(node);
  if (keys.length !== 1) return node;
  const rawType = keys[0], rawVal = node[rawType];
  if (rawType === 'all' || rawType === 'any' || rawType === 'none') {
    return {
      [rawType]: Array.isArray(rawVal)
        ? rawVal.map(child => denormalizeConditionToEnglish(child, {isoDates, calendarDecl}))
        : rawVal,
    };
  }
  const internalType = has(CONDITION_TYPE_EN_TO_ZH, rawType) ? CONDITION_TYPE_EN_TO_ZH[rawType] : rawType;
  const enType = has(CONDITION_TYPE_ZH_TO_EN, internalType) ? CONDITION_TYPE_ZH_TO_EN[internalType] : rawType;
  if (!isMap(rawVal)) return {[enType]: rawVal};
  const invParams = INV_CONDITION_PARAM_KEY_MAPS[internalType];
  const val = invParams ? reverseKeys(rawVal, invParams) : {...rawVal};
  if (internalType === '事件串状态' && has(val, 'state')) {
    val.state = reverseEnum(val.state, ARC_STATE_ZH_TO_EN);
  } else if (internalType === '当前时间') {
    if (has(val, 'op')) val.op = reverseEnum(val.op, TIME_OP_ZH_TO_EN);
    if (isoDates && calendarDecl && typeof val.value === 'string') {
      val.value = convertDateToIso(val.value, calendarDecl);
    }
  } else if (internalType === '剧情标记' && has(val, 'op')) {
    val.op = reverseEnum(val.op, FLAG_OP_ZH_TO_EN);
  } else if (internalType === '角色状态') {
    if (typeof val.path === 'string' && has(ROLE_SKELETON_ZH_TO_EN, val.path)) {
      val.path = ROLE_SKELETON_ZH_TO_EN[val.path];
    }
    if (val.path === 'life_state' && Array.isArray(val.in)) {
      val.in = val.in.map(item => reverseEnum(item, LIFE_STATE_ZH_TO_EN));
    }
  }
  return {[enType]: orderObjectKeys(val, ENGLISH_KEY_ORDER.conditionParams[enType])};
}

export function denormalizeChangeToEnglish(change) {
  if (!isMap(change)) return change;
  const out = reverseKeys(change, INV_CHANGE);
  if (typeof out.path === 'string') out.path = denormalizeDotPathToEnglish(out.path);
  if (has(out, 'op')) out.op = reverseEnum(out.op, CHANGE_OP_ZH_TO_EN);
  if (has(out, 'value') && typeof out.path === 'string') {
    const parts = out.path.split('.');
    if (parts[0] === 'character' && parts[2] === 'life_state') {
      out.value = reverseEnum(out.value, LIFE_STATE_ZH_TO_EN);
    } else if (parts[0] === 'character' && parts[2] === 'equipment' && isMap(out.value)) {
      out.value = reverseKeys(out.value, INV_EQUIPMENT_VALUE);
    }
  }
  return orderObjectKeys(out, ENGLISH_KEY_ORDER.change);
}

const INV_FORESHADOW_OP = freeze({新增: 'add', 更新: 'update', 完结: 'resolve'});
const INV_PENDING_OP = freeze({新增: 'add', 移除: 'remove'});

export function denormalizeCommandToEnglish(command) {
  if (!isMap(command) || Object.keys(command).length !== 1) return command;
  const rawName = Object.keys(command)[0];
  const rawParams = command[rawName];
  const internalName = has(COMMAND_NAME_EN_TO_ZH, rawName) ? COMMAND_NAME_EN_TO_ZH[rawName] : rawName;
  const enName = has(COMMAND_NAME_ZH_TO_EN, internalName) ? COMMAND_NAME_ZH_TO_EN[internalName] : rawName;
  if (!isMap(rawParams)) return {[enName]: rawParams};
  const invParams = INV_COMMAND_PARAM_MAPS[internalName];
  const params = invParams ? reverseKeys(rawParams, invParams) : {...rawParams};
  if (internalName === '确认事件') {
    if (Array.isArray(params.participants)) params.participants = params.participants.map(denormalizePlayerId);
  } else if (internalName === '动态事件') {
    if (Array.isArray(params.participants)) params.participants = params.participants.map(denormalizePlayerId);
    if (Array.isArray(params.changes)) params.changes = params.changes.map(denormalizeChangeToEnglish);
  } else if (internalName === '写场景') {
    if (isMap(params.current_location)) params.current_location = reverseKeys(params.current_location, INV_CURRENT_LOCATION);
    if (isMap(params.present)) {
      const next = {};
      for (const [k, v] of Object.entries(params.present)) setOwn(next, denormalizePlayerId(k), v);
      params.present = next;
    }
  } else if (internalName === '待定项') {
    if (has(params, 'op')) params.op = reverseEnum(params.op, INV_PENDING_OP);
    if (typeof params.path === 'string') params.path = denormalizeDotPathToEnglish(params.path);
  } else if (internalName === '动态伏笔') {
    if (has(params, 'op')) params.op = reverseEnum(params.op, INV_FORESHADOW_OP);
    if (Array.isArray(params.characters)) params.characters = params.characters.map(denormalizePlayerId);
  } else if (internalName === '触发回溯') {
    if (typeof params.subject === 'string') params.subject = denormalizePlayerId(params.subject);
    if (Array.isArray(params.retained_changes)) params.retained_changes = params.retained_changes.map(denormalizeChangeToEnglish);
  }
  return {[enName]: params};
}

function cleanEnglishTabooItem(item) {
  if (typeof item !== 'string') return item;
  const trimmed = item.trim();
  const match = /^不\s+([A-Za-z][\s\S]*)$/u.exec(trimmed);
  if (!match) return item;
  const rest = match[1].trim();
  if (!rest) return item;
  const enBanRe = /^(?:never|do\s+not|don['’]t|must\s+not|mustn['’]t|cannot|can['’]t|will\s+not|won['’]t|should\s+not|shouldn['’]t|no|not|avoid|refrain)\b/iu;
  if (enBanRe.test(rest)) return rest;
  return `Never ${rest[0].toLowerCase()}${rest.slice(1)}`;
}

function denormalizeGroupChoicesToEnglish(rawChoices) {
  if (!isMap(rawChoices)) return rawChoices;
  const out = {};
  for (const [gid, choice] of Object.entries(rawChoices)) {
    setOwn(out, gid, isMap(choice) ? orderObjectKeys(reverseKeys(choice, INV_OPENING_GROUP_CHOICE), ENGLISH_KEY_ORDER.openingGroupChoice) : choice);
  }
  return out;
}

function denormalizePlayerToEnglish(raw) {
  if (!isMap(raw)) return raw;
  const p = reverseKeys(raw, INV_CARD_PLAYER);
  if (has(p, 'mode')) p.mode = reverseEnum(p.mode, CARD_PLAYER_MODE_ZH_TO_EN);
  return p;
}

export function denormalizeCardToEnglish(raw, {isoDates = false, calendarDecl = null} = {}) {
  const norm = normalizeCard(raw).value;
  if (!isMap(norm)) return norm;
  const out = reverseKeys(norm, INV_CARD);
  if (isMap(out.opening)) {
    const o = reverseKeys(out.opening, INV_CARD_OPENING);
    if (isoDates && calendarDecl && typeof o.start_time === 'string') {
      o.start_time = convertDateToIso(o.start_time, calendarDecl);
    }
    if (has(o, 'character_groups')) o.character_groups = denormalizeGroupChoicesToEnglish(o.character_groups);
    if (isMap(o.history_choices)) {
      const ch = {};
      for (const [eid, val] of Object.entries(o.history_choices)) setOwn(ch, eid, val === '未发生' ? 'not_occurred' : val);
      o.history_choices = ch;
    }
    if (has(o, 'player')) o.player = denormalizePlayerToEnglish(o.player);
    out.opening = orderObjectKeys(o, ENGLISH_KEY_ORDER.cardOpening);
  }
  if (Array.isArray(out.opening_commands)) out.opening_commands = out.opening_commands.map(denormalizeCommandToEnglish);
  if (Array.isArray(out.optional_present)) out.optional_present = out.optional_present.map(denormalizePlayerId);
  if (Array.isArray(out.required_groups)) out.required_groups = out.required_groups.map(denormalizePlayerId);
  if (has(out, 'player')) out.player = denormalizePlayerToEnglish(out.player);
  if (isMap(out.plan_openings)) {
    const plans = {};
    for (const [pid, entry] of Object.entries(out.plan_openings)) {
      if (!isMap(entry)) { setOwn(plans, pid, entry); continue; }
      const e = reverseKeys(entry, INV_CARD_PLAN_OPENING);
      if (Array.isArray(e.opening_commands)) e.opening_commands = e.opening_commands.map(denormalizeCommandToEnglish);
      if (Array.isArray(e.optional_present)) e.optional_present = e.optional_present.map(denormalizePlayerId);
      if (Array.isArray(e.required_groups)) e.required_groups = e.required_groups.map(denormalizePlayerId);
      if (has(e, 'player')) e.player = denormalizePlayerToEnglish(e.player);
      setOwn(plans, pid, orderObjectKeys(e, ENGLISH_KEY_ORDER.cardPlanOpening));
    }
    out.plan_openings = plans;
  }
  return orderObjectKeys(out, ENGLISH_KEY_ORDER.card);
}

export function denormalizeThemeToEnglish(raw) {
  const norm = normalizeThemeConfig(raw).value;
  if (!isMap(norm)) return norm;
  const out = reverseKeys(norm, INV_THEME);
  if (isMap(out.layout)) {
    out.layout = orderObjectKeys(reverseKeys(out.layout, THEME_LAYOUT_ZH_TO_EN), ENGLISH_KEY_ORDER.themeLayout);
  }
  return orderObjectKeys(out, ENGLISH_KEY_ORDER.theme);
}

export function denormalizeGuidelinesConfigToEnglish(raw) {
  const norm = normalizeGuidelinesConfig(raw).value;
  if (!isMap(norm)) return norm;
  const out = reverseKeys(norm, INV_GUIDELINES_CONFIG);
  for (const key of ['writing_rules', 'style', 'narrator']) {
    if (typeof out[key] === 'string') out[key] = reverseEnum(out[key], GUIDELINES_VALUE_ZH_TO_EN);
  }
  return orderObjectKeys(out, ENGLISH_KEY_ORDER.guidelinesConfig);
}

export function denormalizeGuidelinesMetaToEnglish(raw) {
  const norm = normalizeGuidelinesMeta(raw).value;
  if (!isMap(norm)) return norm;
  return reverseKeys(norm, GUIDELINES_META_ZH_TO_EN);
}

export function denormalizeNovelFrontmatterToEnglish(raw, {isoDates = false, calendarDecl = null} = {}) {
  const norm = normalizeNovelFrontmatter(raw).value;
  if (!isMap(norm)) return norm;
  const out = reverseKeys(norm, NOVEL_FRONTMATTER_ZH_TO_EN);
  if (typeof out.status === 'string') out.status = reverseEnum(out.status, NOVEL_STATUS_ZH_TO_EN);
  if (typeof out.narrative_order === 'string') out.narrative_order = reverseEnum(out.narrative_order, NOVEL_NARRATIVE_ORDER_ZH_TO_EN);
  if (isoDates && calendarDecl && typeof out.time === 'string') {
    out.time = convertDateToIso(out.time, calendarDecl);
  }
  if (isMap(out.source_save)) out.source_save = reverseKeys(out.source_save, INV_NOVEL_SOURCE_SAVE);
  return orderObjectKeys(out, ENGLISH_KEY_ORDER.novelFrontmatter);
}

export function denormalizeNovelBookToEnglish(raw) {
  const norm = normalizeNovelBook(raw).value;
  if (!isMap(norm)) return norm;
  const out = reverseKeys(norm, INV_NOVEL_BOOK);
  if (isMap(out.export)) out.export = reverseKeys(out.export, INV_NOVEL_EXPORT);
  for (const k of ['writing_rules', 'style_preset']) {
    if (typeof out[k] === 'string') out[k] = reverseEnum(out[k], GUIDELINES_VALUE_ZH_TO_EN);
  }
  return out;
}

export function denormalizeNovelVolumeMetaToEnglish(raw) {
  const norm = normalizeNovelVolumeMeta(raw).value;
  if (!isMap(norm)) return norm;
  return reverseKeys(norm, INV_NOVEL_VOLUME);
}

export function denormalizeNovelBranchMetaToEnglish(raw, {isoDates = false, calendarDecl = null} = {}) {
  const norm = normalizeNovelBranchMeta(raw).value;
  if (!isMap(norm)) return norm;
  const out = reverseKeys(norm, INV_NOVEL_BRANCH);
  if (isoDates && calendarDecl && typeof out.base_time === 'string') {
    out.base_time = convertDateToIso(out.base_time, calendarDecl);
  }
  if (isMap(out.history_choices)) {
    const ch = {};
    for (const [eid, val] of Object.entries(out.history_choices)) setOwn(ch, eid, val === '未发生' ? 'not_occurred' : val);
    out.history_choices = ch;
  }
  for (const k of ['writing_rules', 'style_preset']) {
    if (typeof out[k] === 'string') out[k] = reverseEnum(out[k], GUIDELINES_VALUE_ZH_TO_EN);
  }
  return out;
}

export function denormalizeSettingsToEnglish(raw) {
  const norm = normalizeSettingsInput(raw).value;
  if (!isMap(norm)) return norm;
  const out = reverseKeys(norm, INV_SETTINGS_ROOT);
  if (!isMap(out.settings)) return out;
  const s = reverseKeys(out.settings, INV_SETTINGS);
  for (const key of ['experiences', 'candidates', 'foreshadowing']) {
    if (isMap(s[key])) s[key] = orderObjectKeys(reverseKeys(s[key], INV_COUNT_CHARS), ENGLISH_KEY_ORDER.countChars);
  }
  if (isMap(s.present_characters)) {
    s.present_characters = orderObjectKeys(reverseKeys(s.present_characters, INV_PRESENT_CHARS), ENGLISH_KEY_ORDER.presentChars);
  }
  if (isMap(s.entry_chars)) {
    const ecMap = {...INV_ENTRY_CHARS_DEFAULT, ...BUILTIN_LIBRARY_ZH_TO_EN};
    s.entry_chars = reverseKeys(s.entry_chars, ecMap);
  }
  out.settings = orderObjectKeys(s, ENGLISH_KEY_ORDER.settings);
  return orderObjectKeys(out, ENGLISH_KEY_ORDER.settingsRoot);
}

export function denormalizeSourceRecordToEnglish(raw) {
  const norm = normalizeSourceRecord(raw).value;
  if (!isMap(norm)) return norm;
  return reverseKeys(norm, INV_SOURCE_RECORD);
}

export function denormalizeDeclarationToEnglish(kindZh, raw, {isoDates = false} = {}) {
  const norm = normalizeDeclaration(kindZh, raw).value;
  if (!isMap(norm)) return norm;
  switch (kindZh) {
    case '纪年': {
      const out = reverseKeys(norm, INV_CALENDAR);
      if (isoDates) setOwn(out, 'format', 'iso');
      return orderObjectKeys(out, ENGLISH_KEY_ORDER.calendar);
    }
    case '空间': {
      const out = reverseKeys(norm, INV_SPACE);
      return orderObjectKeys(out, ENGLISH_KEY_ORDER.space);
    }
    case '事件分类': {
      const out = reverseKeys(norm, INV_EVENT_TYPES);
      if (isMap(out.outcomes)) {
        const outcomes = {};
        for (const [k, v] of Object.entries(out.outcomes)) {
          setOwn(outcomes, k, Array.isArray(v) ? v.map(t => reverseEnum(t, OUTCOME_SUPPORT_ZH_TO_EN)) : v);
        }
        out.outcomes = outcomes;
      }
      return out;
    }
    case '本局变量': {
      const out = reverseKeys(norm, INV_SESSION_VARS);
      if (isMap(out.vocab)) out.vocab = reverseKeys(out.vocab, VOCAB_NAME_ZH_TO_EN);
      if (isMap(out.character)) out.character = denormalizeFieldSchemaMapToEnglish(out.character);
      if (isMap(out.world)) out.world = denormalizeFieldSchemaMapToEnglish(out.world);
      return out;
    }
    case '条目库': {
      const out = {};
      for (const [libName, libVal] of Object.entries(norm)) {
        const enLib = denormalizeLibName(libName);
        if (!isMap(libVal)) { setOwn(out, enLib, libVal); continue; }
        const lib = reverseKeys(libVal, INV_LIBRARY);
        if (has(lib, 'organization')) lib.organization = reverseEnum(lib.organization, LIBRARY_ORG_ZH_TO_EN);
        if (isMap(lib.fields)) lib.fields = denormalizeFieldSchemaMapToEnglish(lib.fields);
        setOwn(out, enLib, lib);
      }
      return out;
    }
    case '能力': {
      const out = reverseKeys(norm, INV_ABILITIES);
      if (isMap(out.dimensions)) {
        const dims = {};
        for (const [name, dimVal] of Object.entries(out.dimensions)) {
          if (!isMap(dimVal)) { setOwn(dims, name, dimVal); continue; }
          const dim = reverseKeys(dimVal, INV_DIMENSION);
          if (has(dim, 'type')) dim.type = reverseEnum(dim.type, DIMENSION_TYPE_ZH_TO_EN);
          if (dim.member === '文本') dim.member = 'text';
          else if (isMap(dim.member)) {
            const m = reverseKeys(dim.member, INV_DIMENSION_MEMBER);
            if (typeof m.library === 'string') m.library = denormalizeLibName(m.library);
            dim.member = m;
          }
          setOwn(dims, name, dim);
        }
        out.dimensions = dims;
      }
      if (Array.isArray(out.skill_rules)) {
        out.skill_rules = out.skill_rules.map(item => {
          if (!isMap(item)) return item;
          const r = reverseKeys(item, INV_SKILL_RULE);
          if (has(r, 'rule')) r.rule = reverseEnum(r.rule, SKILL_RULE_TYPE_ZH_TO_EN);
          return r;
        });
      }
      return out;
    }
    case '角色分类': return reverseKeys(norm, INV_CHARACTER_TYPES);
    case '文本规范': {
      const out = reverseKeys(norm, INV_TEXT_RULES);
      if (isMap(out.id_rules)) {
        const idRules = {};
        for (const [ns, r] of Object.entries(out.id_rules)) {
          setOwn(idRules, denormalizeIdNamespaceToEnglish(ns), isMap(r) ? reverseKeys(r, INV_ID_RULE) : r);
        }
        out.id_rules = idRules;
      }
      if (isMap(out.extra_profile_fields)) {
        const extras = reverseKeys(out.extra_profile_fields, PROFILE_KIND_ZH_TO_EN);
        for (const [k, v] of Object.entries(extras)) {
          if (isMap(v)) setOwn(extras, k, denormalizeFieldSchemaMapToEnglish(v));
        }
        out.extra_profile_fields = extras;
      }
      if (isMap(out.length_budgets)) out.length_budgets = reverseKeys(out.length_budgets, INV_LENGTH_BUDGET);
      return out;
    }
    case '时间回溯': {
      const out = reverseKeys(norm, INV_TIME_LOOP);
      if (typeof out.subjects === 'string') out.subjects = denormalizeSubjectId(out.subjects);
      else if (Array.isArray(out.subjects)) out.subjects = out.subjects.map(denormalizeSubjectId);
      if (Array.isArray(out.retained_fields)) out.retained_fields = out.retained_fields.map(p => denormalizeDotPathToEnglish(p, {allowSubject: true}));
      if (has(out, 'checkpoint_strategy')) out.checkpoint_strategy = reverseEnum(out.checkpoint_strategy, TIME_LOOP_STRATEGY_ZH_TO_EN);
      if (isMap(out.private_memory_limit)) out.private_memory_limit = orderObjectKeys(reverseKeys(out.private_memory_limit, INV_COUNT_CHARS), ENGLISH_KEY_ORDER.countChars);
      return orderObjectKeys(out, ENGLISH_KEY_ORDER.timeLoop);
    }
    default: return norm;
  }
}

export function denormalizeWorldbookRecordToEnglish(kind, internalParts, diskTop, raw, options = {}) {
  const {isoDates = false, calendarDecl = null, cleanEnglishBanPrefix = false} = options;
  if (raw === null || raw === undefined || !isMap(raw)) return raw;
  if (kind === '设定') {
    return denormalizeDeclarationToEnglish(internalParts[1].slice(0, -5), raw, {isoDates});
  }
  if (kind === '角色组文件') {
    const norm = normalizeGroup(raw).value;
    const out = reverseKeys(norm, INV_GROUP);
    if (has(out, 'init_mode')) out.init_mode = reverseEnum(out.init_mode, INIT_MODE_ZH_TO_EN);
    if (Array.isArray(out.variants)) {
      out.variants = out.variants.map(v => isMap(v) ? orderObjectKeys(reverseKeys(v, INV_VARIANT), ENGLISH_KEY_ORDER.variant) : v);
    }
    if (Array.isArray(out.profiles)) {
      out.profiles = out.profiles.map(p => {
        if (!isMap(p)) return p;
        const item = reverseKeys(p, INV_PROFILE_ITEM);
        if (has(item, 'condition') && item.condition !== null) {
          item.condition = denormalizeConditionToEnglish(item.condition, {isoDates, calendarDecl});
        }
        if (Array.isArray(item.initial_equipment)) {
          item.initial_equipment = item.initial_equipment.map(eq =>
            isMap(eq) ? orderObjectKeys(reverseKeys(eq, INV_INITIAL_EQUIPMENT), ENGLISH_KEY_ORDER.initialEquipment) : eq);
        }
        return orderObjectKeys(item, ENGLISH_KEY_ORDER.profileItem);
      });
    }
    return orderObjectKeys(out, ENGLISH_KEY_ORDER.group);
  }
  if (kind === '档案文件') {
    const stem = internalParts.at(-1).slice(0, -4);
    if (stem === '基本信息') {
      const norm = normalizeBasicInfo(raw).value;
      const out = reverseKeys(norm, INV_BASIC_INFO);
      if (isoDates && calendarDecl && typeof out.birth_year === 'string') {
        out.birth_year = convertDateToIso(out.birth_year, calendarDecl);
      }
      if (isMap(out.appearance)) out.appearance = orderObjectKeys(reverseKeys(out.appearance, INV_APPEARANCE), ENGLISH_KEY_ORDER.appearance);
      if (isMap(out.abilities)) {
        const ab = reverseKeys(out.abilities, INV_BASIC_ABILITIES);
        if (Array.isArray(ab.skill_notes)) {
          ab.skill_notes = ab.skill_notes.map(n => isMap(n) ? orderObjectKeys(reverseKeys(n, INV_SKILL_NOTE), ENGLISH_KEY_ORDER.skillNote) : n);
        }
        out.abilities = orderObjectKeys(ab, ENGLISH_KEY_ORDER.basicAbilities);
      }
      return orderObjectKeys(out, ENGLISH_KEY_ORDER.basicInfo);
    }
    const norm = normalizePersona(raw).value;
    const out = reverseKeys(norm, INV_PERSONA);
    if (isMap(out.speech)) out.speech = orderObjectKeys(reverseKeys(out.speech, INV_SPEECH), ENGLISH_KEY_ORDER.speech);
    if (cleanEnglishBanPrefix && Array.isArray(out.taboos)) {
      out.taboos = out.taboos.map(cleanEnglishTabooItem);
    }
    return orderObjectKeys(out, ENGLISH_KEY_ORDER.persona);
  }
  if (kind === '历史') {
    if (internalParts.length === 2 && internalParts[1] === '开局选项.yaml') {
      const norm = normalizeOpeningOptions(raw).value;
      const out = reverseKeys(norm, INV_OPENING_OPTIONS);
      if (Array.isArray(out.options)) {
        out.options = out.options.map(itemRaw => {
          if (!isMap(itemRaw)) return itemRaw;
          const item = reverseKeys(itemRaw, INV_OPENING_OPTION_ITEM);
          if (isMap(item.choices)) {
            const choices = {};
            for (const [k, v] of Object.entries(item.choices)) setOwn(choices, k === '未发生' ? 'not_occurred' : k, v);
            item.choices = choices;
          }
          return orderObjectKeys(item, ENGLISH_KEY_ORDER.openingOptionItem);
        });
      }
      return orderObjectKeys(out, ENGLISH_KEY_ORDER.openingOptions);
    }
    if (internalParts.length === 3 && internalParts[1] === '事件串') {
      const norm = normalizeChain(raw).value;
      const out = reverseKeys(norm, INV_CHAIN);
      if (Array.isArray(out.endings)) {
        out.endings = out.endings.map(e => isMap(e) ? orderObjectKeys(reverseKeys(e, INV_CHAIN_ENDING), ENGLISH_KEY_ORDER.chainEnding) : e);
      }
      return orderObjectKeys(out, ENGLISH_KEY_ORDER.chain);
    }
    if (internalParts.length === 3 && internalParts[1] === '世界线') {
      const norm = normalizeWorldline(raw).value;
      const out = reverseKeys(norm, INV_WORLDLINE);
      if (has(out, 'character_groups')) out.character_groups = denormalizeGroupChoicesToEnglish(out.character_groups);
      return orderObjectKeys(out, ENGLISH_KEY_ORDER.worldline);
    }
    if (internalParts.length === 3 && internalParts[1] === '开局方案') {
      const norm = normalizeOpeningPlan(raw).value;
      const out = reverseKeys(norm, INV_OPENING_PLAN);
      if (isoDates && calendarDecl && typeof out.start_time === 'string') {
        out.start_time = convertDateToIso(out.start_time, calendarDecl);
      }
      if (has(out, 'character_groups')) out.character_groups = denormalizeGroupChoicesToEnglish(out.character_groups);
      if (isMap(out.history_choices)) {
        const ch = {};
        for (const [eid, val] of Object.entries(out.history_choices)) setOwn(ch, eid, val === '未发生' ? 'not_occurred' : val);
        out.history_choices = ch;
      }
      return orderObjectKeys(out, ENGLISH_KEY_ORDER.openingPlan);
    }
    if (internalParts.length === 4 && internalParts[1] === '事件' && internalParts[3] === '事件.txt') {
      const norm = normalizeEvent(raw).value;
      const out = reverseKeys(norm, INV_EVENT);
      if (isMap(out.trigger_time)) {
        const tt = reverseKeys(out.trigger_time, INV_TRIGGER_TIME);
        if (isoDates && calendarDecl) {
          if (typeof tt.earliest === 'string') tt.earliest = convertDateToIso(tt.earliest, calendarDecl);
          if (typeof tt.latest === 'string') tt.latest = convertDateToIso(tt.latest, calendarDecl);
        }
        out.trigger_time = orderObjectKeys(tt, ENGLISH_KEY_ORDER.triggerTime);
      }
      if (has(out, 'confirmation_policy')) out.confirmation_policy = reverseEnum(out.confirmation_policy, CONFIRMATION_POLICY_ZH_TO_EN);
      if (Array.isArray(out.core_participants)) out.core_participants = out.core_participants.map(denormalizePlayerId);
      if (has(out, 'prerequisites') && out.prerequisites !== null) {
        out.prerequisites = denormalizeConditionToEnglish(out.prerequisites, {isoDates, calendarDecl});
      }
      if (Array.isArray(out.branches)) {
        out.branches = out.branches.map(bRaw => {
          if (!isMap(bRaw)) return bRaw;
          const b = reverseKeys(bRaw, INV_EVENT_BRANCH);
          if (has(b, 'prerequisites') && b.prerequisites !== null) {
            b.prerequisites = denormalizeConditionToEnglish(b.prerequisites, {isoDates, calendarDecl});
          }
          if (Array.isArray(b.changes)) b.changes = b.changes.map(denormalizeChangeToEnglish);
          return orderObjectKeys(b, ENGLISH_KEY_ORDER.eventBranch);
        });
      }
      return orderObjectKeys(out, ENGLISH_KEY_ORDER.event);
    }
    if (internalParts.length === 5 && internalParts[1] === '事件' && internalParts[3] === '角色') {
      const norm = normalizePosition(raw).value;
      const out = reverseKeys(norm, INV_POSITION);
      if (isMap(out.by_branch)) {
        const byBranch = {};
        for (const [bId, detail] of Object.entries(out.by_branch)) {
          setOwn(byBranch, bId, isMap(detail) ? orderObjectKeys(reverseKeys(detail, INV_POSITION_BRANCH), ENGLISH_KEY_ORDER.positionBranch) : detail);
        }
        out.by_branch = byBranch;
      }
      if (Array.isArray(out.trigger_dialogue)) {
        out.trigger_dialogue = out.trigger_dialogue.map(d => isMap(d) ? orderObjectKeys(reverseKeys(d, INV_DIALOGUE), ENGLISH_KEY_ORDER.dialogue) : d);
      }
      return orderObjectKeys(out, ENGLISH_KEY_ORDER.position);
    }
    return raw;
  }
  if (kind === '条目库实例' || (kind === '条目库说明' && internalParts[0] === '地点')) {
    const internalLib = internalParts[0];
    const norm = normalizeEntry(raw, internalLib, diskTop).value;
    const idKey = `${internalLib}ID`;
    const zhToEn = {名称: 'name'};
    if (kind === '条目库实例') zhToEn[idKey] = 'id';
    if (internalLib === '装备') zhToEn.唯一 = 'unique';
    if (internalLib === '地点') Object.assign(zhToEn, INV_LOCATION_FIELD);
    const out = reverseKeys(norm, zhToEn);
    if (internalLib === '地点') {
      if (Array.isArray(out.channels)) {
        out.channels = out.channels.map(ch => isMap(ch) ? orderObjectKeys(reverseKeys(ch, INV_CHANNEL), ENGLISH_KEY_ORDER.channel) : ch);
      }
      if (isMap(out.basemap)) {
        out.basemap = orderObjectKeys(reverseKeys(out.basemap, INV_BASEMAP), ENGLISH_KEY_ORDER.basemap);
      }
    }
    if (has(out, 'id')) {
      const ordered = {id: out.id};
      for (const [k, v] of Object.entries(out)) {
        if (k !== 'id') setOwn(ordered, k, v);
      }
      return ordered;
    }
    return out;
  }
  return raw;
}

export function denormalizeWorldbookPathToEnglish(relPath) {
  const parts = String(relPath).split('/');
  if (!parts.length) return relPath;
  const out = [...parts];
  const top = out[0];
  if (has(FIXED_ROOT_ZH_TO_EN, top)) {
    out[0] = FIXED_ROOT_ZH_TO_EN[top];
    if (out[0] === 'settings' && parts.length === 2) {
      const m = parts[1].match(/^([^.]+)(\..+)$/u);
      if (m && has(DECLARATION_FILE_ZH_TO_EN, m[1])) {
        out[1] = `${DECLARATION_FILE_ZH_TO_EN[m[1]]}${m[2]}`;
      }
    } else if (out[0] === 'characters') {
      if (parts.length === 3) {
        if (parts[2] === '角色组.yaml') out[2] = 'group.yaml';
        else if (parts[2] === '基本信息.txt') out[2] = 'basic-info.txt';
        else if (parts[2] === '档案') out[2] = 'profiles';
      } else if (parts.length >= 4 && parts[2] === '档案') {
        out[2] = 'profiles';
        if (parts.length === 5) {
          if (parts[4] === '基本信息.txt') out[4] = 'basic-info.txt';
          else if (parts[4] === '角色印象.txt') out[4] = 'persona.txt';
        }
      }
    } else if (out[0] === 'history') {
      if (parts.length === 2) {
        const m = parts[1].match(/^开局选项(\..+)$/u);
        if (m) out[1] = `opening-options${m[1]}`;
      }
      if (parts.length >= 2 && has(HISTORY_SUBDIR_ZH_TO_EN, parts[1])) {
        out[1] = HISTORY_SUBDIR_ZH_TO_EN[parts[1]];
        if (out[1] === 'events') {
          if (parts.length === 4) {
            const m = parts[3].match(/^事件(\..+)$/u);
            if (m) out[3] = `event${m[1]}`;
            else if (parts[3] === '角色') out[3] = 'characters';
          } else if (parts.length >= 5 && parts[3] === '角色') {
            out[3] = 'characters';
          }
        }
      }
    }
  } else if (has(TEXT_CONTAINER_ZH_TO_EN, top)) {
    out[0] = TEXT_CONTAINER_ZH_TO_EN[top];
    if (out[0] === 'overview' && parts.length >= 2 && parts[1] === '世界线') {
      out[1] = 'worldlines';
    }
  } else if (has(BUILTIN_LIBRARY_ZH_TO_EN, top)) {
    out[0] = BUILTIN_LIBRARY_ZH_TO_EN[top];
    if (parts.length === 2) {
      const m = parts[1].match(/^([^.]+)(\..+)$/u);
      if (m && m[1] === top) out[1] = `${out[0]}${m[2]}`;
    }
  }
  return out.join('/');
}
