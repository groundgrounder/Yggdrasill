import 'dart:convert';

import '../bridge/ygg_bridge.dart';

/// 规范协议键名与标准受管路径常量（收口于模型层，确保 UI 源码零非注释硬编码中文）。
abstract final class YggIdeSchema {
  static const String dirWorldbook = 'worldbook';
  static const String dirAppearance = 'appearance';
  static const String dirNovel = 'novel';
  static const String dirMaps = 'maps';
  static const String dirGuidelines = 'guidelines';
  static const String dirAuthorNotes = 'author';
  static const String dirSourceMaterials = 'reference';
  static const String fileCardFace = 'card.yaml';
  static const String fileConfig = 'yggdrasill.yaml';
  static const String fileAgentsInstructions = 'AGENTS.md';
  static const String fileLibrariesDecl = 'worldbook/settings/libraries.yaml';
  static const String fileSpatialDecl = 'worldbook/settings/space.yaml';
  static const String suffixEventFile = '/event.txt';
  static const String defaultLibraryLocation = 'locations';

  // Legacy Chinese disk schema aliases (read/display compatibility)
  static const String dirWorldbookZh = '世界书';
  static const String dirAppearanceZh = '外观';
  static const String dirNovelZh = '小说';
  static const String dirMapsZh = '地图';
  static const String dirGuidelinesZh = '规范';
  static const String dirAuthorNotesZh = '作者资料';
  static const String dirSourceMaterialsZh = '来源资料';
  static const String fileCardFaceZh = '卡面.yaml';
  static const String fileLibrariesDeclZh = '世界书/设定/条目库.yaml';
  static const String fileSpatialDeclZh = '世界书/设定/空间.yaml';
  static const String suffixEventFileZh = '/事件.txt';
  static const String defaultLibraryLocationZh = '地点';

  static const String migrateTotalGroupsKey = '总角色组';
  static const String spaceWorldId = '__world__';
  static const String spatialSliceChainKey = '当前位置链';
  static const String spatialSliceNearbyKey = '邻近与出口';
  static const String spatialSliceChildrenKey = '下级区域';
  static const String spatialSliceCharactersKey = '角色分布';

  static const Set<String> defaultExpandedDirs = <String>{
    'worldbook',
    'worldbook/settings',
    'worldbook/history',
    'worldbook/history/events',
    'worldbook/characters',
    'appearance',
    'novel',
    'maps',
    'guidelines',
    'author',
    'reference',
    '世界书',
    '世界书/设定',
    '世界书/历史',
    '世界书/历史/事件',
    '世界书/角色',
    '外观',
    '小说',
    '地图',
    '规范',
    '作者资料',
    '来源资料',
  };

  static const String typeEvent = '事件';
  static const String typeChain = '事件串';
  static const String typeGroup = '角色组';
  static const String typeProfile = '档案';
  static const String typeEntry = '条目';
  static const String typeWorldline = '世界线';
  static const String typeOpeningPlan = '开局方案';
  static const String typeMark = '剧情标记';

  static const String kindEvent = 'event';
  static const String kindChain = 'chain';
  static const String kindGroup = 'group';
  static const String kindProfile = 'profile';
  static const String kindEntry = 'entry';
  static const String kindWorldline = 'worldline';
  static const String kindOpeningPlan = 'opening_plan';
  static const String kindFace = 'face';

  static bool isCardFaceFile(String path) =>
      path == fileCardFace || path == fileCardFaceZh;

  static bool isTopConfigFile(String path) =>
      isCardFaceFile(path) ||
      path == fileConfig ||
      path == fileAgentsInstructions;

  static bool isWorldbookPath(String path) =>
      path.startsWith('$dirWorldbook/') || path.startsWith('$dirWorldbookZh/');

  static bool isAppearancePath(String path) =>
      path.startsWith('$dirAppearance/') || path.startsWith('$dirAppearanceZh/');

  static bool isNovelPath(String path) =>
      path.startsWith('$dirNovel/') || path.startsWith('$dirNovelZh/');

  static bool isGuidelinesPath(String path) =>
      path.startsWith('$dirGuidelines/') || path.startsWith('$dirGuidelinesZh/');

  static bool isMapDirPath(String path) =>
      path.startsWith('$dirMaps/') || path.startsWith('$dirMapsZh/');

  static bool isAuthorNotePath(String path) =>
      path.startsWith('$dirAuthorNotes/') ||
      path.startsWith('$dirAuthorNotesZh/');

  static bool isSourceMaterialPath(String path) =>
      path.startsWith('$dirSourceMaterials/') ||
      path.startsWith('$dirSourceMaterialsZh/');

  static bool isEventFilePath(String path) =>
      path.endsWith(suffixEventFile) || path.endsWith(suffixEventFileZh);

  static bool hasSpatialDecl(Map<String, String> files) =>
      files.containsKey(fileSpatialDecl) ||
      files.containsKey(fileSpatialDeclZh);

  static String activeSpatialDeclPath(Map<String, String> files) =>
      files.containsKey(fileSpatialDeclZh) && !files.containsKey(fileSpatialDecl)
          ? fileSpatialDeclZh
          : fileSpatialDecl;

  static String? activeLibrariesDeclPath(Map<String, String> files) {
    if (files.containsKey(fileLibrariesDecl)) return fileLibrariesDecl;
    if (files.containsKey(fileLibrariesDeclZh)) return fileLibrariesDeclZh;
    return null;
  }

  static bool isLegacyZhProjectPaths(Iterable<String> paths) {
    bool hasEn = false;
    bool hasZh = false;
    for (final p in paths) {
      if (isWorldbookPath(p)) {
        if (p.startsWith('$dirWorldbook/')) hasEn = true;
        if (p.startsWith('$dirWorldbookZh/')) hasZh = true;
      } else if (isCardFaceFile(p)) {
        if (p == fileCardFace) hasEn = true;
        if (p == fileCardFaceZh) hasZh = true;
      } else if (isNovelPath(p)) {
        if (p.startsWith('$dirNovel/')) hasEn = true;
        if (p.startsWith('$dirNovelZh/')) hasZh = true;
      } else if (isGuidelinesPath(p)) {
        if (p.startsWith('$dirGuidelines/')) hasEn = true;
        if (p.startsWith('$dirGuidelinesZh/')) hasZh = true;
      } else if (isMapDirPath(p)) {
        if (p.startsWith('$dirMaps/')) hasEn = true;
        if (p.startsWith('$dirMapsZh/')) hasZh = true;
      }
    }
    return hasZh && !hasEn;
  }

  static String activeTopDirForWrite(
    Iterable<String> paths,
    String enDir,
    String zhDir,
  ) {
    final hasEn = paths.any((p) => p == enDir || p.startsWith('$enDir/'));
    final hasZh = paths.any((p) => p == zhDir || p.startsWith('$zhDir/'));
    if (hasEn && !hasZh) return enDir;
    if (hasZh && !hasEn) return zhDir;
    return isLegacyZhProjectPaths(paths) ? zhDir : enDir;
  }

  static String activeMapsDirForWrite(Iterable<String> paths) =>
      activeTopDirForWrite(paths, dirMaps, dirMapsZh);

  static String activeSourceMaterialsDirForWrite(Iterable<String> paths) =>
      activeTopDirForWrite(paths, dirSourceMaterials, dirSourceMaterialsZh);

  static bool isSvgPath(String path) => path.toLowerCase().endsWith('.svg');

  static bool isBasemapBitmapPath(String path) {
    final lower = path.toLowerCase();
    return lower.endsWith('.png') ||
        lower.endsWith('.jpg') ||
        lower.endsWith('.jpeg') ||
        lower.endsWith('.webp');
  }

  static bool isBasemapAssetPath(String path) =>
      isSvgPath(path) || isBasemapBitmapPath(path);

  static String mapRelToProjectPath(String mapFile, {String? mapsDir}) {
    final clean = mapFile.trim();
    if (clean.startsWith('$dirMaps/') || clean.startsWith('$dirMapsZh/')) {
      return clean;
    }
    final dir = (mapsDir != null && mapsDir.isNotEmpty) ? mapsDir : dirMaps;
    return '$dir/$clean';
  }

  static String projectPathToMapRel(String projectPath) {
    final clean = projectPath.trim();
    const prefixEn = '$dirMaps/';
    const prefixZh = '$dirMapsZh/';
    if (clean.startsWith(prefixEn)) return clean.substring(prefixEn.length);
    if (clean.startsWith(prefixZh)) return clean.substring(prefixZh.length);
    return clean;
  }

  static List<IdeSymbol> filterSymbolsByRefType(
    List<IdeSymbol> symbols,
    String? refType,
  ) {
    if (refType == null || refType.isEmpty) return symbols;
    const entryPrefix = '$typeEntry:';
    if (refType.startsWith(entryPrefix)) {
      final lib = refType.substring(entryPrefix.length);
      return symbols
          .where(
            (s) =>
                s.type == typeEntry &&
                (s.library == lib || s.id.startsWith('$lib:')),
          )
          .toList();
    }
    return symbols.where((s) => s.type == refType).toList();
  }

  /// 根据当前光标所在 YAML 键推断最匹配的实体符号类型与条目库。
  static ({String? type, String? library}) inferCompletionPreference(
    String keyName,
  ) {
    final lower = keyName.toLowerCase();
    if (keyName.contains('角色') ||
        keyName.contains('参与者') ||
        lower.contains('character') ||
        lower.contains('participant') ||
        lower == 'pov' ||
        lower == 'cast') {
      return (type: typeGroup, library: null);
    }
    if (keyName.contains('地点') ||
        keyName.contains('所在') ||
        keyName.contains('地标') ||
        lower.contains('location') ||
        lower.contains('landmark')) {
      return (type: typeEntry, library: '地点');
    }
    if (keyName.contains('事件串') || lower.contains('arc')) {
      return (type: typeChain, library: null);
    }
    if (keyName.contains('事件') || lower.contains('event')) {
      return (type: typeEvent, library: null);
    }
    if (keyName.contains('世界线') || lower.contains('worldline')) {
      return (type: typeWorldline, library: null);
    }
    if (keyName.contains('档案') || lower.contains('profile')) {
      return (type: typeProfile, library: null);
    }
    if (keyName.contains('装备') || lower.contains('equipment')) {
      return (type: typeEntry, library: '装备');
    }
    return (type: null, library: null);
  }
}

/// 本地受管项目文件树节点。
class IdeFileNode {
  const IdeFileNode({
    required this.path,
    required this.name,
    required this.section,
    required this.isDir,
    required this.size,
    required this.fingerprint,
  });

  factory IdeFileNode.fromJson(Map<String, dynamic> map) {
    return IdeFileNode(
      path: (map['path'] ?? '').toString(),
      name: (map['name'] ?? '').toString(),
      section: (map['section'] ?? '').toString(),
      isDir: map['is_dir'] == true || map['isDir'] == true,
      size: (map['size'] as num?)?.toInt() ?? 0,
      fingerprint: (map['fingerprint'] ?? '').toString(),
    );
  }

  final String path;
  final String name;
  final String section;
  final bool isDir;
  final int size;
  final String fingerprint;
}

/// 打开本地项目目录后返回的工作区快照。
class IdeWorkspaceSnapshot {
  const IdeWorkspaceSnapshot({
    required this.rootPath,
    required this.title,
    required this.fileCount,
    required this.nodes,
    required this.files,
    required this.fingerprints,
    required this.recentProjects,
  });

  factory IdeWorkspaceSnapshot.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final rawNodes = (map['nodes'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map<dynamic, dynamic>>()
        .map((m) => IdeFileNode.fromJson(Map<String, dynamic>.from(m)))
        .toList();
    final files = <String, String>{};
    if (map['files'] is Map) {
      for (final entry in (map['files'] as Map).entries) {
        if (entry.value is String) {
          files[entry.key.toString()] = entry.value as String;
        }
      }
    }
    final fingerprints = <String, String>{};
    if (map['fingerprints'] is Map) {
      for (final entry in (map['fingerprints'] as Map).entries) {
        fingerprints[entry.key.toString()] = entry.value.toString();
      }
    }
    final recents =
        (map['recentProjects'] as List<dynamic>? ?? const <dynamic>[])
            .whereType<Map<dynamic, dynamic>>()
            .map((m) {
              final mm = Map<String, dynamic>.from(m);
              return RecentLocalProject(
                rootPath: (mm['root_path'] ?? mm['rootPath'] ?? '').toString(),
                title: (mm['title'] ?? '').toString(),
                lastOpenedAt: (mm['last_opened_at'] ?? mm['lastOpenedAt'] ?? '')
                    .toString(),
                fileCount: (mm['file_count'] ?? mm['fileCount'] as num? ?? 0)
                    .toInt(),
              );
            })
            .toList();

    return IdeWorkspaceSnapshot(
      rootPath: (map['rootPath'] ?? '').toString(),
      title: (map['title'] ?? '').toString(),
      fileCount: (map['fileCount'] as num?)?.toInt() ?? files.length,
      nodes: rawNodes,
      files: files,
      fingerprints: fingerprints,
      recentProjects: recents,
    );
  }

  final String rootPath;
  final String title;
  final int fileCount;
  final List<IdeFileNode> nodes;
  final Map<String, String> files;
  final Map<String, String> fingerprints;
  final List<RecentLocalProject> recentProjects;
}

/// 单条世界书诊断记录。
class IdeDiagnostic {
  const IdeDiagnostic({
    required this.id,
    required this.severity,
    required this.levelLabel,
    required this.file,
    required this.line,
    required this.rule,
    required this.message,
    required this.snippet,
  });

  factory IdeDiagnostic.fromJson(Map<String, dynamic> map) {
    return IdeDiagnostic(
      id: (map['id'] ?? '').toString(),
      severity: (map['severity'] ?? 'hint').toString(),
      levelLabel: (map['levelLabel'] ?? '').toString(),
      file: (map['file'] ?? '').toString(),
      line: (map['line'] as num?)?.toInt() ?? 1,
      rule: (map['rule'] ?? '').toString(),
      message: (map['message'] ?? '').toString(),
      snippet: (map['snippet'] ?? '').toString(),
    );
  }

  final String id;
  final String severity; // 'error' | 'warning' | 'hint'
  final String levelLabel;
  final String file;
  final int line;
  final String rule;
  final String message;
  final String snippet;
}

/// 世界书实体符号表条目（供 Ctrl/Cmd+P、自动补全与定义跳转）。
class IdeSymbol {
  const IdeSymbol({
    required this.key,
    required this.type,
    required this.id,
    required this.shortId,
    required this.name,
    required this.file,
    required this.line,
    required this.summary,
    this.library,
    this.groupId,
  });

  factory IdeSymbol.fromJson(Map<String, dynamic> map) {
    return IdeSymbol(
      key: (map['key'] ?? '').toString(),
      type: (map['type'] ?? '').toString(),
      id: (map['id'] ?? '').toString(),
      shortId: (map['shortId'] ?? map['id'] ?? '').toString(),
      name: (map['name'] ?? map['id'] ?? '').toString(),
      file: (map['file'] ?? '').toString(),
      line: (map['line'] as num?)?.toInt() ?? 1,
      summary: (map['summary'] ?? '').toString(),
      library: map['library']?.toString(),
      groupId: map['groupId']?.toString(),
    );
  }

  final String key;
  final String type;
  final String id;
  final String shortId;
  final String name;
  final String file;
  final int line;
  final String summary;
  final String? library;
  final String? groupId;
}

/// 实体引用关系记录。
class IdeReference {
  const IdeReference({
    required this.sourceKey,
    required this.sourceType,
    required this.sourceFile,
    required this.targetKey,
    required this.targetType,
    required this.targetId,
    required this.targetShortId,
    required this.targetFile,
    required this.targetLine,
    required this.field,
    required this.kind,
    this.polarity,
  });

  factory IdeReference.fromJson(Map<String, dynamic> map) {
    return IdeReference(
      sourceKey: (map['sourceKey'] ?? '').toString(),
      sourceType: (map['sourceType'] ?? '').toString(),
      sourceFile: (map['sourceFile'] ?? '').toString(),
      targetKey: (map['targetKey'] ?? '').toString(),
      targetType: (map['targetType'] ?? '').toString(),
      targetId: (map['targetId'] ?? '').toString(),
      targetShortId: (map['targetShortId'] ?? map['targetId'] ?? '').toString(),
      targetFile: (map['targetFile'] ?? '').toString(),
      targetLine: (map['targetLine'] as num?)?.toInt() ?? 1,
      field: (map['field'] ?? '').toString(),
      kind: (map['kind'] ?? '').toString(),
      polarity: map['polarity']?.toString(),
    );
  }

  final String sourceKey;
  final String sourceType;
  final String sourceFile;
  final String targetKey;
  final String targetType;
  final String targetId;
  final String targetShortId;
  final String targetFile;
  final int targetLine;
  final String field;
  final String kind;
  final String? polarity;
}

/// 项目全量语义巡检结果。
class IdeInspectionResult {
  const IdeInspectionResult({
    required this.diagnostics,
    required this.symbols,
    required this.references,
    required this.fileCount,
    required this.errorCount,
    required this.warningCount,
    required this.hintCount,
    required this.worldbookHash,
  });

  factory IdeInspectionResult.empty() => const IdeInspectionResult(
    diagnostics: <IdeDiagnostic>[],
    symbols: <IdeSymbol>[],
    references: <IdeReference>[],
    fileCount: 0,
    errorCount: 0,
    warningCount: 0,
    hintCount: 0,
    worldbookHash: '',
  );

  factory IdeInspectionResult.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final diagnostics =
        (map['diagnostics'] as List<dynamic>? ?? const <dynamic>[])
            .whereType<Map<dynamic, dynamic>>()
            .map((m) => IdeDiagnostic.fromJson(Map<String, dynamic>.from(m)))
            .toList();
    final symbols = (map['symbols'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map<dynamic, dynamic>>()
        .map((m) => IdeSymbol.fromJson(Map<String, dynamic>.from(m)))
        .toList();
    final references =
        (map['references'] as List<dynamic>? ?? const <dynamic>[])
            .whereType<Map<dynamic, dynamic>>()
            .map((m) => IdeReference.fromJson(Map<String, dynamic>.from(m)))
            .toList();
    final summary = map['summary'] is Map
        ? Map<String, dynamic>.from(map['summary'] as Map)
        : const <String, dynamic>{};

    return IdeInspectionResult(
      diagnostics: diagnostics,
      symbols: symbols,
      references: references,
      fileCount: (summary['fileCount'] as num?)?.toInt() ?? 0,
      errorCount: (summary['errorCount'] as num?)?.toInt() ?? 0,
      warningCount: (summary['warningCount'] as num?)?.toInt() ?? 0,
      hintCount: (summary['hintCount'] as num?)?.toInt() ?? 0,
      worldbookHash: (summary['worldbookHash'] ?? '').toString(),
    );
  }

  final List<IdeDiagnostic> diagnostics;
  final List<IdeSymbol> symbols;
  final List<IdeReference> references;
  final int fileCount;
  final int errorCount;
  final int warningCount;
  final int hintCount;
  final String worldbookHash;

  List<IdeDiagnostic> diagnosticsForFile(String path) =>
      diagnostics.where((d) => d.file == path).toList();

  String? worstSeverityForFile(String path) {
    String? worst;
    for (final d in diagnostics) {
      if (d.file != path) continue;
      if (d.severity == 'error') return 'error';
      if (d.severity == 'warning') worst = 'warning';
      worst ??= 'hint';
    }
    return worst;
  }

  IdeSymbol? resolveDefinition(String token, {String? currentFile}) {
    final clean = token.trim();
    if (clean.isEmpty) return null;
    if (currentFile != null) {
      for (final ref in references) {
        if (ref.sourceFile == currentFile &&
            (ref.targetId == clean ||
                ref.targetShortId == clean ||
                ref.targetKey == clean) &&
            ref.targetFile.isNotEmpty) {
          return IdeSymbol(
            key: ref.targetKey,
            type: ref.targetType,
            id: ref.targetId,
            shortId: ref.targetShortId,
            name: ref.targetShortId,
            file: ref.targetFile,
            line: ref.targetLine,
            summary: ref.field,
          );
        }
      }
    }
    for (final sym in symbols) {
      if (sym.id == clean ||
          sym.shortId == clean ||
          sym.key == clean ||
          sym.name == clean) {
        return sym;
      }
    }
    return null;
  }
}

/// 结构化表单单字段模型。
class IdeFormFieldModel {
  IdeFormFieldModel({
    required this.key,
    required this.label,
    required this.section,
    required this.fieldType,
    required this.required,
    required this.present,
    this.options,
    this.refType,
    this.value,
    this.yamlText,
  });

  factory IdeFormFieldModel.fromJson(Map<String, dynamic> map) {
    return IdeFormFieldModel(
      key: (map['key'] ?? '').toString(),
      label: (map['label'] ?? map['key'] ?? '').toString(),
      section: (map['section'] ?? '').toString(),
      fieldType: (map['fieldType'] ?? 'text').toString(),
      required: map['required'] == true,
      present: map['present'] == true,
      options: (map['options'] as List<dynamic>?)
          ?.map((e) => e.toString())
          .toList(),
      refType: map['refType']?.toString(),
      value: map['value'],
      yamlText: map['yamlText']?.toString(),
    );
  }

  final String key;
  final String label;
  final String section;
  final String fieldType;
  final bool required;
  bool present;
  final List<String>? options;
  final String? refType;
  Object? value;
  String? yamlText;

  Map<String, Object?> toJson() => <String, Object?>{
    'key': key,
    'label': label,
    'section': section,
    'fieldType': fieldType,
    'required': required,
    'present': present,
    'options': options,
    'refType': refType,
    'value': value,
    'yamlText': yamlText,
  };
}

/// 结构化实体表单解析模型。
class IdeEntityFormModel {
  const IdeEntityFormModel({
    required this.ok,
    required this.supported,
    required this.filePath,
    required this.kind,
    required this.kindLabel,
    this.formatKind,
    required this.headerComment,
    required this.fields,
    required this.extraFields,
    this.error,
    this.errorLine = 1,
  });

  factory IdeEntityFormModel.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final ok = map['ok'] == true;
    if (!ok) {
      return IdeEntityFormModel(
        ok: false,
        supported: false,
        filePath: (map['filePath'] ?? '').toString(),
        kind: '',
        kindLabel: '',
        headerComment: '',
        fields: const <IdeFormFieldModel>[],
        extraFields: const <String, Object?>{},
        error: (map['error'] ?? '').toString(),
        errorLine: (map['line'] as num?)?.toInt() ?? 1,
      );
    }
    final fields = (map['fields'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map<dynamic, dynamic>>()
        .map((m) => IdeFormFieldModel.fromJson(Map<String, dynamic>.from(m)))
        .toList();
    final extra = map['extraFields'] is Map
        ? Map<String, Object?>.from(map['extraFields'] as Map)
        : const <String, Object?>{};
    return IdeEntityFormModel(
      ok: true,
      supported: map['supported'] == true,
      filePath: (map['filePath'] ?? '').toString(),
      kind: (map['kind'] ?? '').toString(),
      kindLabel: (map['kindLabel'] ?? '').toString(),
      formatKind: map['formatKind'],
      headerComment: (map['headerComment'] ?? '').toString(),
      fields: fields,
      extraFields: extra,
    );
  }

  final bool ok;
  final bool supported;
  final String filePath;
  final String kind;
  final String kindLabel;
  final Object? formatKind;
  final String headerComment;
  final List<IdeFormFieldModel> fields;
  final Map<String, Object?> extraFields;
  final String? error;
  final int errorLine;

  Map<String, Object?> toJson() => <String, Object?>{
    'filePath': filePath,
    'kind': kind,
    'formatKind': formatKind,
    'headerComment': headerComment,
    'fields': fields.map((f) => f.toJson()).toList(),
    'extraFields': extraFields,
  };
}

/// 批量规范工具（format / migrate）单文件差异项。
class IdeBatchDiffItem {
  const IdeBatchDiffItem({
    required this.path,
    required this.action,
    required this.before,
    required this.after,
  });

  final String path;
  final String action; // 'update' | 'create' | 'delete'
  final String before;
  final String after;
}

/// 批量规范工具运行结果。
class IdeToolRunResult {
  const IdeToolRunResult({
    required this.toolKind,
    required this.totalScanned,
    required this.diffs,
    required this.updatedFiles,
    required this.deletedFiles,
    required this.errorCount,
    this.applied = false,
  });

  final String toolKind; // 'format' | 'migrate'
  final int totalScanned;
  final List<IdeBatchDiffItem> diffs;
  final Map<String, String> updatedFiles;
  final List<String> deletedFiles;
  final int errorCount;
  final bool applied;

  IdeToolRunResult copyWith({bool? applied}) => IdeToolRunResult(
    toolKind: toolKind,
    totalScanned: totalScanned,
    diffs: diffs,
    updatedFiles: updatedFiles,
    deletedFiles: deletedFiles,
    errorCount: errorCount,
    applied: applied ?? this.applied,
  );
}

/// 外部磁盘轮询变更结果。
class IdePollChangesResult {
  const IdePollChangesResult({
    required this.hasChanges,
    required this.created,
    required this.modified,
    required this.deleted,
    required this.fingerprints,
    required this.nodes,
  });

  factory IdePollChangesResult.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final fp = <String, String>{};
    if (map['fingerprints'] is Map) {
      for (final e in (map['fingerprints'] as Map).entries) {
        fp[e.key.toString()] = e.value.toString();
      }
    }
    final nodes = (map['nodes'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map<dynamic, dynamic>>()
        .map((m) => IdeFileNode.fromJson(Map<String, dynamic>.from(m)))
        .toList();
    return IdePollChangesResult(
      hasChanges: map['hasChanges'] == true,
      created: (map['created'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      modified: (map['modified'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      deleted: (map['deleted'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      fingerprints: fp,
      nodes: nodes,
    );
  }

  final bool hasChanges;
  final List<String> created;
  final List<String> modified;
  final List<String> deleted;
  final Map<String, String> fingerprints;
  final List<IdeFileNode> nodes;
}
