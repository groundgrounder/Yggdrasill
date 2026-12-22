import 'dart:convert';

import 'package:flutter/foundation.dart';

/// 创作规范预设分类枚举（与 `core/norms.mjs` 保持严格一致）。
const String kNormsDirName = '规范';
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
    final tn = (json['文本规范'] ?? kNormsOff).toString().trim();
    final sp = (json['文风'] ?? kNormsStyleUnset).toString().trim();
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

/// `norms_load_overview` 完整返回模型（含内置、全局、作品预设与作品配置）。
@immutable
class NormsOverviewModel {
  const NormsOverviewModel({
    this.config = const NormsProjectConfigModel(),
    this.hasConfig = false,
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
