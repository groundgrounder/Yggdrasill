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
    default: return value;
  }
}
