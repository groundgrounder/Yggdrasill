import 'dart:convert';
import 'dart:ui';

import 'package:flutter/foundation.dart';

/// 创作规范预设分类枚举（与 `core/norms.mjs` 保持严格一致）。
const String kNormsDirNameEn = 'guidelines';
const String kNormsDirName = '规范';
const List<String> kNormsDirNames = <String>[kNormsDirNameEn, kNormsDirName];
const String kNormsCategoryText = '文本规范';
const String kNormsCategoryStyle = '文风';
const String kNormsCategoryNarrator = '旁白';

const List<String> kNormsCategories = <String>[
  kNormsCategoryText,
  kNormsCategoryStyle,
  kNormsCategoryNarrator,
];

const String kNormsOff = '关闭';
const String kNormsBuiltin = '内置默认';
const String kNormsStyleUnset = '不限定';
const String kNormsFollowProject = '跟随作品默认';

const String kNormsMetaTitle = '标题';
const String kNormsMetaSummary = '简介';
const String kNormsMetaPov = '人称';
const String kNormsMetaLength = '篇幅';
const String kNormsMetaNarratorName = '称呼';
const String kNormsMetaNarratorRole = '身份';
const String kNormsMetaNarratorTraits = '性格立场';
const String kNormsMetaNarratorVoice = '口吻';

const Map<String, String> _kBuiltinPresetEnLabels = <String, String>{
  'builtin': 'Built-in Default',
  '内置默认': 'Built-in Default',
  '冷峻简练': 'Crisp & Minimal',
  '轻对话感': 'Dialogue-Driven',
  '电影感慢节奏': 'Cinematic Slow Burn',
  '古风古典': 'Classical Literary',
  '克制悬疑': 'Restrained Suspense',
  '轻松群像': 'Lively Ensemble',
  '客观史官': 'Impartial Chronicler',
  '场外吐槽役': 'Wry Commentator',
};

/// 将内置预设名称按当前界面语言映射为展示标签（自定义预设与中文 UI 原样返回）。
String localizedBuiltinPresetLabel(String rawName, Locale locale) {
  if (locale.languageCode != 'en') return rawName;
  return _kBuiltinPresetEnLabels[rawName.trim()] ?? rawName;
}

/// 在给定预设池中按语言解析预设展示标签，尊重作品级同名覆写（overridesBuiltin）。
String localizedPresetLabel(
  NormsOverviewModel? overview,
  String category,
  String rawName,
  Locale locale,
) {
  if (locale.languageCode != 'en') return rawName;
  final preset = overview?.findPreset(category, rawName);
  if (preset != null) {
    if (preset.overridesBuiltin || !preset.isBuiltin) return rawName;
    return preset.localizedTitle(locale);
  }
  return localizedBuiltinPresetLabel(rawName, locale);
}

/// 单条创作规范 / 文风 / 旁白预设模型。
@immutable
class NormPresetModel {
  const NormPresetModel({
    required this.id,
    required this.name,
    required this.category,
    required this.source,
    required this.readonly,
    required this.body,
    this.meta = const <String, dynamic>{},
    this.i18n = const <String, Map<String, String>>{},
    this.path,
    this.overridesBuiltin = false,
  });

  final String id;
  final String name;
  final String category; // 文本规范 | 文风 | 旁白
  final String source; // builtin | global | project
  final bool readonly;
  final bool overridesBuiltin;
  final String? path;
  final Map<String, dynamic> meta;
  final Map<String, Map<String, String>> i18n;
  final String body;

  bool get isBuiltin => source == 'builtin';
  bool get isGlobal => source == 'global';
  bool get isProject => source == 'project';

  String get displayTitle {
    final t = meta['标题']?.toString().trim() ?? '';
    return t.isNotEmpty ? t : name;
  }

  String get summary {
    final s = meta['简介']?.toString().trim() ?? '';
    if (s.isNotEmpty) return s;
    final role = meta['身份']?.toString().trim() ?? '';
    if (role.isNotEmpty) return role;
    return body.trim().split('\n').firstOrNull?.trim() ?? '';
  }

  String get pov => meta['人称']?.toString().trim() ?? '';
  String get length => meta['篇幅']?.toString().trim() ?? '';
  String get narratorName => meta['称呼']?.toString().trim() ?? '';
  String get narratorRole => meta['身份']?.toString().trim() ?? '';
  String get narratorTraits => meta['性格立场']?.toString().trim() ?? '';
  String get narratorVoice => meta['口吻']?.toString().trim() ?? '';

  String? _i18nField(Locale locale, String key) {
    if (overridesBuiltin || locale.languageCode != 'en') return null;
    final val = i18n['en']?[key]?.trim();
    return (val != null && val.isNotEmpty) ? val : null;
  }

  String localizedTitle(Locale locale) {
    final en = _i18nField(locale, 'title');
    if (en != null) return en;
    if (isBuiltin && !overridesBuiltin && locale.languageCode == 'en') {
      final mapped =
          _kBuiltinPresetEnLabels[name.trim()] ??
          _kBuiltinPresetEnLabels[id.trim()];
      if (mapped != null) return mapped;
    }
    return displayTitle;
  }

  String localizedSummary(Locale locale) =>
      _i18nField(locale, 'summary') ?? summary;

  String localizedBody(Locale locale) => _i18nField(locale, 'body') ?? body;

  String localizedNarratorName(Locale locale) =>
      _i18nField(locale, 'name') ?? narratorName;

  String localizedNarratorRole(Locale locale) =>
      _i18nField(locale, 'role') ?? narratorRole;

  String localizedNarratorTraits(Locale locale) =>
      _i18nField(locale, 'traits') ?? narratorTraits;

  String localizedNarratorVoice(Locale locale) =>
      _i18nField(locale, 'voice') ?? narratorVoice;

  static Map<String, Map<String, String>> _parseI18n(Object? raw) {
    if (raw is! Map) return const <String, Map<String, String>>{};
    final out = <String, Map<String, String>>{};
    for (final entry in raw.entries) {
      if (entry.value is! Map) continue;
      final fields = <String, String>{};
      for (final f in (entry.value as Map).entries) {
        final v = f.value?.toString();
        if (v != null && v.isNotEmpty) {
          fields[f.key.toString()] = v;
        }
      }
      if (fields.isNotEmpty) {
        out[entry.key.toString()] = fields;
      }
    }
    return out;
  }

  factory NormPresetModel.fromJson(Map<String, dynamic> json) {
    return NormPresetModel(
      id: (json['id'] ?? json['name'] ?? '').toString(),
      name: (json['name'] ?? json['id'] ?? '').toString(),
      category: (json['category'] ?? '').toString(),
      source: (json['source'] ?? 'project').toString(),
      readonly: json['readonly'] == true,
      overridesBuiltin: json['overridesBuiltin'] == true,
      path: json['path'] as String?,
      meta: json['meta'] is Map
          ? Map<String, dynamic>.from(json['meta'] as Map)
          : const <String, dynamic>{},
      i18n: _parseI18n(json['i18n']),
      body: (json['body'] ?? '').toString(),
    );
  }
}

/// 作品级 `规范/配置.yaml` 共用默认绑定。
@immutable
class NormsProjectConfigModel {
  const NormsProjectConfigModel({
    this.textNorms = kNormsOff,
    this.stylePreset = kNormsStyleUnset,
  });

  final String textNorms;
  final String stylePreset;

  factory NormsProjectConfigModel.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const NormsProjectConfigModel();
    final tn = (json['文本规范'] ?? json['writing_rules'] ?? kNormsOff)
        .toString()
        .trim();
    final sp = (json['文风'] ?? json['style'] ?? kNormsStyleUnset)
        .toString()
        .trim();
    return NormsProjectConfigModel(
      textNorms: tn.isEmpty ? kNormsOff : tn,
      stylePreset: sp.isEmpty ? kNormsStyleUnset : sp,
    );
  }

  Map<String, String> toJson() => <String, String>{
    '文本规范': textNorms,
    '文风': stylePreset,
  };
}

/// `norms_load_overview` 完整返回模型（含内置、全局、作品预设与全局/作品配置）。
@immutable
class NormsOverviewModel {
  const NormsOverviewModel({
    this.config = const NormsProjectConfigModel(),
    this.hasConfig = false,
    this.globalConfig = const NormsProjectConfigModel(),
    this.hasGlobalConfig = false,
    this.hasNormsDir = false,
    this.projectScopeAvailable = false,
    this.globalRoot = '',
    this.presets = const <String, List<NormPresetModel>>{},
    this.savedPath,
    this.deletedPath,
    this.configReset = false,
  });

  final NormsProjectConfigModel config;
  final bool hasConfig;
  final NormsProjectConfigModel globalConfig;
  final bool hasGlobalConfig;
  final bool hasNormsDir;
  final bool projectScopeAvailable;
  final String globalRoot;
  final Map<String, List<NormPresetModel>> presets;
  final String? savedPath;
  final String? deletedPath;
  final bool configReset;

  List<NormPresetModel> forCategory(String category) =>
      presets[category] ?? const <NormPresetModel>[];

  List<NormPresetModel> get textNormsPresets => forCategory('文本规范');
  List<NormPresetModel> get stylePresets => forCategory('文风');
  List<NormPresetModel> get narratorPresets => forCategory('旁白');

  NormPresetModel? findPreset(String category, String name) {
    for (final item in forCategory(category)) {
      if (item.name == name || item.id == name) return item;
    }
    return null;
  }

  factory NormsOverviewModel.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    return NormsOverviewModel.fromJson(map);
  }

  factory NormsOverviewModel.fromJson(Map<String, dynamic> map) {
    final cfgRaw = map['projectConfig'] ?? map['config'];
    final cfg = cfgRaw is Map
        ? NormsProjectConfigModel.fromJson(Map<String, dynamic>.from(cfgRaw))
        : const NormsProjectConfigModel();
    final globalCfgRaw = map['globalConfig'];
    final globalCfg = globalCfgRaw is Map
        ? NormsProjectConfigModel.fromJson(
            Map<String, dynamic>.from(globalCfgRaw),
          )
        : const NormsProjectConfigModel();
    final parsedPresets = <String, List<NormPresetModel>>{};
    final rawPresets = map['presets'];
    if (rawPresets is Map) {
      for (final entry in rawPresets.entries) {
        final key = entry.key.toString();
        final list = entry.value is List
            ? (entry.value as List<dynamic>)
                  .whereType<Map<dynamic, dynamic>>()
                  .map(
                    (m) => NormPresetModel.fromJson(
                      Map<String, dynamic>.from(m),
                    ),
                  )
                  .toList()
            : <NormPresetModel>[];
        parsedPresets[key] = list;
      }
    }
    return NormsOverviewModel(
      config: cfg,
      hasConfig: (map['hasProjectConfig'] ?? map['hasConfig']) == true,
      globalConfig: globalCfg,
      hasGlobalConfig: map['hasGlobalConfig'] == true,
      hasNormsDir: (map['hasProjectNormsDir'] ?? map['hasNormsDir']) == true,
      projectScopeAvailable: map['projectScopeAvailable'] == true,
      globalRoot: (map['globalRoot'] ?? '').toString(),
      presets: parsedPresets,
      savedPath: map['savedPath'] as String?,
      deletedPath: map['deletedPath'] as String?,
      configReset: map['configReset'] == true,
    );
  }
}

/// `play_extract_turn_options` 确定性剥离结果。
@immutable
class PlayExtractedTurnOptions {
  const PlayExtractedTurnOptions({
    required this.cleanNarration,
    this.options = const <String>[],
    this.extracted = false,
  });

  final String cleanNarration;
  final List<String> options;
  final bool extracted;

  factory PlayExtractedTurnOptions.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final rawOpts = map['options'] as List<dynamic>? ?? const <dynamic>[];
    return PlayExtractedTurnOptions(
      cleanNarration: (map['cleanNarration'] ?? '').toString(),
      options: rawOpts
          .map((e) => e.toString().trim())
          .where((s) => s.isNotEmpty)
          .toList(growable: false),
      extracted: map['extracted'] == true,
    );
  }
}

/// SillyTavern 预设条目分类提示常量（供 UI 零硬编码中文比对）。
const String kStHintPlayRule = '扮演规则';
const String kStHintShell = '酒馆外壳';
const int kStPresetMaxBytes = 16 * 1024 * 1024;

/// 选中的 SillyTavern 预设文件载荷（支持桌面 `path` 或移动 `bytes` 及测试注入）。
@immutable
class StPresetPickedFile {
  const StPresetPickedFile({required this.name, this.path, this.bytes});

  final String name;
  final String? path;
  final Uint8List? bytes;
}

/// 单条 ST 预设条目的语义与风险标记。
@immutable
class StPresetEntryFlags {
  const StPresetEntryFlags({
    this.hasMacros = false,
    this.hasEjs = false,
    this.hasHtml = false,
    this.hasCoT = false,
    this.hasJailbreak = false,
  });

  final bool hasMacros;
  final bool hasEjs;
  final bool hasHtml;
  final bool hasCoT;
  final bool hasJailbreak;

  factory StPresetEntryFlags.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const StPresetEntryFlags();
    return StPresetEntryFlags(
      hasMacros: json['hasMacros'] == true,
      hasEjs: json['hasEjs'] == true,
      hasHtml: json['hasHtml'] == true,
      hasCoT: json['hasCoT'] == true,
      hasJailbreak: json['hasJailbreak'] == true,
    );
  }

  Map<String, bool> toJson() => <String, bool>{
    'hasMacros': hasMacros,
    'hasEjs': hasEjs,
    'hasHtml': hasHtml,
    'hasCoT': hasCoT,
    'hasJailbreak': hasJailbreak,
  };
}

/// 条目提取出的清洗名称与人称/篇幅元数据。
@immutable
class StPresetExtractedMeta {
  const StPresetExtractedMeta({
    this.cleanName = '',
    this.pov = '',
    this.length = '',
  });

  final String cleanName;
  final String pov;
  final String length;

  factory StPresetExtractedMeta.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const StPresetExtractedMeta();
    return StPresetExtractedMeta(
      cleanName: (json['cleanName'] ?? '').toString(),
      pov: (json['pov'] ?? '').toString(),
      length: (json['length'] ?? '').toString(),
    );
  }

  Map<String, String> toJson() => <String, String>{
    'cleanName': cleanName,
    'pov': pov,
    'length': length,
  };
}

/// 选中条目间的互斥开关或元数据冲突说明。
@immutable
class StPresetConflictModel {
  const StPresetConflictModel({
    required this.type,
    this.label = '',
    this.values = const <String>[],
    this.entryIds = const <String>[],
    this.entryNames = const <String>[],
    this.message = '',
  });

  final String type; // agency | pov | length | multi_style_single
  final String label;
  final List<String> values;
  final List<String> entryIds;
  final List<String> entryNames;
  final String message;

  factory StPresetConflictModel.fromJson(Map<String, dynamic> json) {
    List<String> strList(Object? raw) => raw is List
        ? raw.map((e) => e.toString()).where((s) => s.isNotEmpty).toList()
        : const <String>[];
    return StPresetConflictModel(
      type: (json['type'] ?? '').toString(),
      label: (json['label'] ?? '').toString(),
      values: strList(json['values']),
      entryIds: strList(json['entryIds']),
      entryNames: strList(json['entryNames']),
      message: (json['message'] ?? '').toString(),
    );
  }

  Map<String, dynamic> toJson() => <String, dynamic>{
    'type': type,
    'label': label,
    'values': values,
    'entryIds': entryIds,
    'entryNames': entryNames,
    'message': message,
  };
}

/// 解析清洗后的单条 SillyTavern 预设条目。
@immutable
class StPresetEntryModel {
  const StPresetEntryModel({
    required this.id,
    required this.name,
    required this.role,
    required this.enabled,
    required this.orderIndex,
    required this.cleanedContent,
    required this.charCount,
    required this.preview,
    required this.categoryHint,
    this.defaultSelected = true,
    this.switchGroup,
    this.extractedMeta,
    this.rawCharCount = 0,
    this.unwrappedVars = const <String>[],
    this.dedupedVars = const <String>[],
    this.flags = const StPresetEntryFlags(),
    this.noiseReason,
  });

  final String id;
  final String name;
  final String role;
  final bool enabled;
  final int orderIndex;
  final List<String> unwrappedVars;
  final List<String> dedupedVars;
  final int rawCharCount;
  final String cleanedContent;
  final int charCount;
  final String preview;
  final String categoryHint;
  final bool defaultSelected;
  final String? switchGroup;
  final StPresetExtractedMeta? extractedMeta;
  final StPresetEntryFlags flags;
  final String? noiseReason;

  factory StPresetEntryModel.fromJson(Map<String, dynamic> json) {
    List<String> strList(Object? raw) => raw is List
        ? raw.map((e) => e.toString()).where((s) => s.isNotEmpty).toList()
        : const <String>[];
    final categoryHint = (json['categoryHint'] ?? kStHintPlayRule).toString();
    final enabled = json['enabled'] == true;
    final noiseReason = json['noiseReason'] as String?;
    final defaultSelected = json['defaultSelected'] is bool
        ? json['defaultSelected'] as bool
        : (enabled && noiseReason == null && categoryHint != kStHintShell);
    final rawGroup = json['switchGroup'];
    return StPresetEntryModel(
      id: (json['id'] ?? '').toString(),
      name: (json['name'] ?? json['id'] ?? '').toString(),
      role: (json['role'] ?? 'system').toString(),
      enabled: enabled,
      orderIndex: (json['orderIndex'] as num?)?.toInt() ?? 0,
      unwrappedVars: strList(json['unwrappedVars']),
      dedupedVars: strList(json['dedupedVars']),
      rawCharCount: (json['rawCharCount'] as num?)?.toInt() ?? 0,
      cleanedContent: (json['cleanedContent'] ?? '').toString(),
      charCount: (json['charCount'] as num?)?.toInt() ?? 0,
      preview: (json['preview'] ?? '').toString(),
      categoryHint: categoryHint,
      defaultSelected: defaultSelected,
      switchGroup: rawGroup is String && rawGroup.isNotEmpty ? rawGroup : null,
      extractedMeta: json['extractedMeta'] is Map
          ? StPresetExtractedMeta.fromJson(
              Map<String, dynamic>.from(json['extractedMeta'] as Map),
            )
          : null,
      flags: json['flags'] is Map
          ? StPresetEntryFlags.fromJson(
              Map<String, dynamic>.from(json['flags'] as Map),
            )
          : const StPresetEntryFlags(),
      noiseReason: noiseReason,
    );
  }

  Map<String, dynamic> toJson() => <String, dynamic>{
    'id': id,
    'name': name,
    'role': role,
    'enabled': enabled,
    'orderIndex': orderIndex,
    'unwrappedVars': unwrappedVars,
    'dedupedVars': dedupedVars,
    'rawCharCount': rawCharCount,
    'cleanedContent': cleanedContent,
    'charCount': charCount,
    'preview': preview,
    'categoryHint': categoryHint,
    'defaultSelected': defaultSelected,
    'switchGroup': switchGroup,
    if (extractedMeta != null) 'extractedMeta': extractedMeta!.toJson(),
    'flags': flags.toJson(),
    if (noiseReason != null) 'noiseReason': noiseReason,
  };
}

/// 只读采样参数参考（不强行覆写 Yggdrasill 模型设置）。
@immutable
class StPresetSamplingModel {
  const StPresetSamplingModel({
    this.temperature,
    this.maxTokens,
    this.topP,
    this.topK,
    this.frequencyPenalty,
    this.presencePenalty,
  });

  final double? temperature;
  final int? maxTokens;
  final double? topP;
  final int? topK;
  final double? frequencyPenalty;
  final double? presencePenalty;

  bool get hasAny =>
      temperature != null ||
      maxTokens != null ||
      topP != null ||
      topK != null ||
      frequencyPenalty != null ||
      presencePenalty != null;

  factory StPresetSamplingModel.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const StPresetSamplingModel();
    return StPresetSamplingModel(
      temperature: (json['temperature'] as num?)?.toDouble(),
      maxTokens: (json['maxTokens'] as num?)?.toInt(),
      topP: (json['topP'] as num?)?.toDouble(),
      topK: (json['topK'] as num?)?.toInt(),
      frequencyPenalty: (json['frequencyPenalty'] as num?)?.toDouble(),
      presencePenalty: (json['presencePenalty'] as num?)?.toDouble(),
    );
  }
}

/// ST 预设解析汇总统计。
@immutable
class StPresetSummaryModel {
  const StPresetSummaryModel({
    required this.sourceName,
    this.totalPrompts = 0,
    this.enabledCount = 0,
    this.disabledCount = 0,
    this.filteredCount = 0,
    this.enabledTotalChars = 0,
    this.unwrappedVarCount = 0,
    this.hasExtensions = false,
    this.regexScriptCount = 0,
    this.strippedExtensionsBytes = 0,
    this.warnings = const <String>[],
  });

  final String sourceName;
  final int totalPrompts;
  final int enabledCount;
  final int disabledCount;
  final int filteredCount;
  final int enabledTotalChars;
  final int unwrappedVarCount;
  final bool hasExtensions;
  final int regexScriptCount;
  final int strippedExtensionsBytes;
  final List<String> warnings;

  factory StPresetSummaryModel.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const StPresetSummaryModel(sourceName: '');
    final rawWarn = json['warnings'];
    return StPresetSummaryModel(
      sourceName: (json['sourceName'] ?? '').toString(),
      totalPrompts: (json['totalPrompts'] as num?)?.toInt() ?? 0,
      enabledCount: (json['enabledCount'] as num?)?.toInt() ?? 0,
      disabledCount: (json['disabledCount'] as num?)?.toInt() ?? 0,
      filteredCount: (json['filteredCount'] as num?)?.toInt() ?? 0,
      enabledTotalChars: (json['enabledTotalChars'] as num?)?.toInt() ?? 0,
      unwrappedVarCount: (json['unwrappedVarCount'] as num?)?.toInt() ?? 0,
      hasExtensions: json['hasExtensions'] == true,
      regexScriptCount: (json['regexScriptCount'] as num?)?.toInt() ?? 0,
      strippedExtensionsBytes:
          (json['strippedExtensionsBytes'] as num?)?.toInt() ?? 0,
      warnings: rawWarn is List
          ? rawWarn.map((e) => e.toString()).where((s) => s.isNotEmpty).toList()
          : const <String>[],
    );
  }

  Map<String, dynamic> toJson() => <String, dynamic>{
    'sourceName': sourceName,
    'totalPrompts': totalPrompts,
    'enabledCount': enabledCount,
    'disabledCount': disabledCount,
    'filteredCount': filteredCount,
    'enabledTotalChars': enabledTotalChars,
    'unwrappedVarCount': unwrappedVarCount,
    'hasExtensions': hasExtensions,
    'regexScriptCount': regexScriptCount,
    'strippedExtensionsBytes': strippedExtensionsBytes,
    'warnings': warnings,
  };
}

/// `norms_parse_st_preset` 完整结果模型。
@immutable
class StPresetParsedModel {
  const StPresetParsedModel({
    required this.summary,
    this.sampling = const StPresetSamplingModel(),
    this.enabledEntries = const <StPresetEntryModel>[],
    this.disabledEntries = const <StPresetEntryModel>[],
    this.filteredEntries = const <StPresetEntryModel>[],
    this.filteredBreakdown = const <String, int>{},
    this.conflicts = const <StPresetConflictModel>[],
  });

  final StPresetSummaryModel summary;
  final StPresetSamplingModel sampling;
  final List<StPresetEntryModel> enabledEntries;
  final List<StPresetEntryModel> disabledEntries;
  final List<StPresetEntryModel> filteredEntries;
  final Map<String, int> filteredBreakdown;
  final List<StPresetConflictModel> conflicts;

  List<StPresetEntryModel> get allEntries => <StPresetEntryModel>[
    ...enabledEntries,
    ...disabledEntries,
    ...filteredEntries,
  ];

  Map<String, dynamic> toPayloadJson() => <String, dynamic>{
    'summary': summary.toJson(),
    'enabledEntries': enabledEntries.map((e) => e.toJson()).toList(),
    'disabledEntries': disabledEntries.map((e) => e.toJson()).toList(),
    'filteredEntries': filteredEntries.map((e) => e.toJson()).toList(),
    'filteredBreakdown': filteredBreakdown,
    'conflicts': conflicts.map((c) => c.toJson()).toList(),
  };

  factory StPresetParsedModel.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    List<StPresetEntryModel> parseList(Object? raw) => raw is List
        ? raw
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (m) =>
                    StPresetEntryModel.fromJson(Map<String, dynamic>.from(m)),
              )
              .toList(growable: false)
        : const <StPresetEntryModel>[];
    final breakdown = <String, int>{};
    if (map['filteredBreakdown'] is Map) {
      for (final entry in (map['filteredBreakdown'] as Map).entries) {
        breakdown[entry.key.toString()] = (entry.value as num?)?.toInt() ?? 0;
      }
    }
    final conflicts = map['conflicts'] is List
        ? (map['conflicts'] as List<dynamic>)
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (m) => StPresetConflictModel.fromJson(
                  Map<String, dynamic>.from(m),
                ),
              )
              .toList(growable: false)
        : const <StPresetConflictModel>[];
    return StPresetParsedModel(
      summary: map['summary'] is Map
          ? StPresetSummaryModel.fromJson(
              Map<String, dynamic>.from(map['summary'] as Map),
            )
          : const StPresetSummaryModel(sourceName: ''),
      sampling: map['sampling'] is Map
          ? StPresetSamplingModel.fromJson(
              Map<String, dynamic>.from(map['sampling'] as Map),
            )
          : const StPresetSamplingModel(),
      enabledEntries: parseList(map['enabledEntries']),
      disabledEntries: parseList(map['disabledEntries']),
      filteredEntries: parseList(map['filteredEntries']),
      filteredBreakdown: breakdown,
      conflicts: conflicts,
    );
  }
}

/// 离线按分类拆分结果（`splitByCategory: true`）。
@immutable
class StPresetSplitResultModel {
  const StPresetSplitResultModel({
    this.drafts = const <StPresetDraftModel>[],
    this.conflicts = const <StPresetConflictModel>[],
    this.selectedCount = 0,
    this.warnings = const <String>[],
  });

  final List<StPresetDraftModel> drafts;
  final List<StPresetConflictModel> conflicts;
  final int selectedCount;
  final List<String> warnings;

  factory StPresetSplitResultModel.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final drafts = map['drafts'] is List
        ? (map['drafts'] as List<dynamic>)
              .whereType<Map<dynamic, dynamic>>()
              .map((raw) {
                final m = Map<String, dynamic>.from(raw);
                final slot = (m['slot'] ?? m['name'] ?? '').toString();
                final cat = (m['category'] ?? kNormsCategoryText).toString();
                return StPresetDraftModel.fromJson(slot, cat, m);
              })
              .toList(growable: false)
        : const <StPresetDraftModel>[];
    final conflicts = map['conflicts'] is List
        ? (map['conflicts'] as List<dynamic>)
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (m) => StPresetConflictModel.fromJson(
                  Map<String, dynamic>.from(m),
                ),
              )
              .toList(growable: false)
        : const <StPresetConflictModel>[];
    return StPresetSplitResultModel(
      drafts: drafts,
      conflicts: conflicts,
      selectedCount: (map['selectedCount'] as num?)?.toInt() ?? 0,
      warnings: map['warnings'] is List
          ? (map['warnings'] as List).map((e) => e.toString()).toList()
          : const <String>[],
    );
  }
}

/// `norms_merge_st_preset_markdown` 离线合并结果模型。
@immutable
class StPresetMergeResultModel {
  const StPresetMergeResultModel({
    required this.category,
    required this.name,
    required this.body,
    required this.markdown,
    required this.selectedCount,
    required this.charCount,
    this.meta = const <String, dynamic>{},
    this.warnings = const <String>[],
  });

  final String category;
  final String name;
  final String body;
  final String markdown;
  final int selectedCount;
  final int charCount;
  final Map<String, dynamic> meta;
  final List<String> warnings;

  factory StPresetMergeResultModel.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    return StPresetMergeResultModel(
      category: (map['category'] ?? kNormsCategoryText).toString(),
      name: (map['name'] ?? '').toString(),
      body: (map['body'] ?? '').toString(),
      markdown: (map['markdown'] ?? '').toString(),
      selectedCount: (map['selectedCount'] as num?)?.toInt() ?? 0,
      charCount: (map['charCount'] as num?)?.toInt() ?? 0,
      meta: map['meta'] is Map
          ? Map<String, dynamic>.from(map['meta'] as Map)
          : const <String, dynamic>{},
      warnings: map['warnings'] is List
          ? (map['warnings'] as List).map((e) => e.toString()).toList()
          : const <String>[],
    );
  }
}

/// AI 智能整理返回的单张可编辑规范草稿。
@immutable
class StPresetDraftModel {
  const StPresetDraftModel({
    required this.slot,
    required this.category,
    required this.enabled,
    required this.name,
    required this.title,
    required this.body,
    this.summary = '',
    this.pov = '',
    this.length = '',
    this.role = '',
    this.traits = '',
    this.voice = '',
    this.markdown = '',
  });

  final String slot; // textNorms | style | narrator
  final String category;
  final bool enabled;
  final String name;
  final String title;
  final String summary;
  final String pov;
  final String length;
  final String role;
  final String traits;
  final String voice;
  final String body;
  final String markdown;

  factory StPresetDraftModel.fromJson(
    String slot,
    String category,
    Map<String, dynamic>? json,
  ) {
    if (json == null) {
      return StPresetDraftModel(
        slot: slot,
        category: category,
        enabled: false,
        name: '',
        title: '',
        body: '',
      );
    }
    return StPresetDraftModel(
      slot: slot,
      category: category,
      enabled: json['enabled'] == true,
      name: (json['name'] ?? '').toString(),
      title: (json['title'] ?? '').toString(),
      summary: (json['summary'] ?? '').toString(),
      pov: (json['pov'] ?? '').toString(),
      length: (json['length'] ?? '').toString(),
      role: (json['role'] ?? '').toString(),
      traits: (json['traits'] ?? '').toString(),
      voice: (json['voice'] ?? '').toString(),
      body: (json['body'] ?? '').toString(),
      markdown: (json['markdown'] ?? '').toString(),
    );
  }
}

/// `norms_parse_st_convert_response` 完整结果模型。
@immutable
class StPresetConvertResultModel {
  const StPresetConvertResultModel({
    required this.textNorms,
    required this.style,
    required this.narrator,
    this.droppedNotes = const <String>[],
    this.warnings = const <String>[],
  });

  final StPresetDraftModel textNorms;
  final StPresetDraftModel style;
  final StPresetDraftModel narrator;
  final List<String> droppedNotes;
  final List<String> warnings;

  List<StPresetDraftModel> get allDrafts => <StPresetDraftModel>[
    textNorms,
    style,
    narrator,
  ];

  factory StPresetConvertResultModel.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final drafts = map['drafts'] is Map
        ? Map<String, dynamic>.from(map['drafts'] as Map)
        : const <String, dynamic>{};
    StPresetDraftModel pick(String slot, String cat) =>
        StPresetDraftModel.fromJson(
          slot,
          cat,
          drafts[slot] is Map
              ? Map<String, dynamic>.from(drafts[slot] as Map)
              : null,
        );
    return StPresetConvertResultModel(
      textNorms: pick('textNorms', kNormsCategoryText),
      style: pick('style', kNormsCategoryStyle),
      narrator: pick('narrator', kNormsCategoryNarrator),
      droppedNotes: map['droppedNotes'] is List
          ? (map['droppedNotes'] as List)
                .map((e) => e.toString().trim())
                .where((s) => s.isNotEmpty)
                .toList()
          : const <String>[],
      warnings: map['warnings'] is List
          ? (map['warnings'] as List).map((e) => e.toString()).toList()
          : const <String>[],
    );
  }
}
