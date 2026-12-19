import 'dart:convert';

import 'ide_models.dart';

/// 桌面端第 4B 波可视化画布、What-If 推演与动态上下文路由预览的数据模型。
class IdeWorldlineItem {
  const IdeWorldlineItem({
    required this.id,
    required this.name,
    required this.isDefault,
    required this.summary,
    required this.file,
  });

  factory IdeWorldlineItem.fromJson(Map<String, dynamic> map) {
    return IdeWorldlineItem(
      id: (map['id'] ?? '').toString(),
      name: (map['name'] ?? map['id'] ?? '').toString(),
      isDefault: map['isDefault'] == true,
      summary: (map['summary'] ?? '').toString(),
      file: (map['file'] ?? '').toString(),
    );
  }

  final String id;
  final String name;
  final bool isDefault;
  final String summary;
  final String file;
}

class IdeOpeningPlanItem {
  const IdeOpeningPlanItem({
    required this.id,
    required this.worldline,
    required this.startTime,
    required this.summary,
    required this.file,
  });

  factory IdeOpeningPlanItem.fromJson(Map<String, dynamic> map) {
    return IdeOpeningPlanItem(
      id: (map['id'] ?? '').toString(),
      worldline: (map['worldline'] ?? '').toString(),
      startTime: (map['startTime'] ?? '').toString(),
      summary: (map['summary'] ?? '').toString(),
      file: (map['file'] ?? '').toString(),
    );
  }

  final String id;
  final String worldline;
  final String startTime;
  final String summary;
  final String file;
}

class IdeLocationOption {
  const IdeLocationOption({required this.id, required this.name});

  factory IdeLocationOption.fromJson(Map<String, dynamic> map) {
    return IdeLocationOption(
      id: (map['id'] ?? '').toString(),
      name: (map['name'] ?? map['id'] ?? '').toString(),
    );
  }

  final String id;
  final String name;
}

class IdeWorldTreeBranch {
  const IdeWorldTreeBranch({
    required this.id,
    required this.result,
    required this.condition,
  });

  factory IdeWorldTreeBranch.fromJson(Map<String, dynamic> map) {
    return IdeWorldTreeBranch(
      id: (map['id'] ?? '').toString(),
      result: (map['result'] ?? '').toString(),
      condition: (map['condition'] ?? '').toString(),
    );
  }

  final String id;
  final String result;
  final String condition;
}

class IdeWorldTreeNode {
  const IdeWorldTreeNode({
    required this.id,
    required this.title,
    required this.summary,
    required this.chainId,
    required this.worldlines,
    required this.earliest,
    required this.latest,
    required this.mainType,
    required this.confirmationPolicy,
    required this.isDynamic,
    required this.reachable,
    required this.defaultBranch,
    required this.branches,
    required this.participants,
    required this.locations,
    required this.tags,
    required this.file,
    required this.line,
    required this.column,
    required this.row,
  });

  factory IdeWorldTreeNode.fromJson(Map<String, dynamic> map) {
    return IdeWorldTreeNode(
      id: (map['id'] ?? '').toString(),
      title: (map['title'] ?? map['id'] ?? '').toString(),
      summary: (map['summary'] ?? '').toString(),
      chainId: (map['chainId'] ?? '').toString(),
      worldlines: (map['worldlines'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      earliest: (map['earliest'] ?? '').toString(),
      latest: (map['latest'] ?? '').toString(),
      mainType: (map['mainType'] ?? '').toString(),
      confirmationPolicy: (map['confirmationPolicy'] ?? '').toString(),
      isDynamic: map['isDynamic'] == true,
      reachable: map['reachable'] != false,
      defaultBranch: (map['defaultBranch'] ?? '').toString(),
      branches: (map['branches'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => IdeWorldTreeBranch.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      participants: (map['participants'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      locations: (map['locations'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      tags: (map['tags'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      file: (map['file'] ?? '').toString(),
      line: (map['line'] as num?)?.toInt() ?? 1,
      column: (map['column'] as num?)?.toInt() ?? 0,
      row: (map['row'] as num?)?.toInt() ?? 0,
    );
  }

  final String id;
  final String title;
  final String summary;
  final String chainId;
  final List<String> worldlines;
  final String earliest;
  final String latest;
  final String mainType;
  final String confirmationPolicy;
  final bool isDynamic;
  final bool reachable;
  final String defaultBranch;
  final List<IdeWorldTreeBranch> branches;
  final List<String> participants;
  final List<String> locations;
  final List<String> tags;
  final String file;
  final int line;
  final int column;
  final int row;
}

class IdeWorldTreeEdge {
  const IdeWorldTreeEdge({
    required this.from,
    required this.to,
    required this.kind,
    required this.label,
    required this.negative,
    this.branchId,
  });

  factory IdeWorldTreeEdge.fromJson(Map<String, dynamic> map) {
    return IdeWorldTreeEdge(
      from: (map['from'] ?? '').toString(),
      to: (map['to'] ?? '').toString(),
      kind: (map['kind'] ?? 'prereq').toString(),
      label: (map['label'] ?? '').toString(),
      negative: map['negative'] == true,
      branchId: map['branchId']?.toString(),
    );
  }

  final String from;
  final String to;
  final String kind; // prereq | branch | mutex
  final String label;
  final bool negative;
  final String? branchId;
}

class IdeWorldTreeModel {
  const IdeWorldTreeModel({
    required this.worldlines,
    required this.nodes,
    required this.edges,
    required this.maxColumn,
    required this.maxRow,
  });

  factory IdeWorldTreeModel.empty() => const IdeWorldTreeModel(
    worldlines: <IdeWorldlineItem>[],
    nodes: <IdeWorldTreeNode>[],
    edges: <IdeWorldTreeEdge>[],
    maxColumn: 0,
    maxRow: 0,
  );

  factory IdeWorldTreeModel.fromJson(Map<String, dynamic> map) {
    return IdeWorldTreeModel(
      worldlines: (map['worldlines'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => IdeWorldlineItem.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      nodes: (map['nodes'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => IdeWorldTreeNode.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      edges: (map['edges'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => IdeWorldTreeEdge.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      maxColumn: (map['maxColumn'] as num?)?.toInt() ?? 0,
      maxRow: (map['maxRow'] as num?)?.toInt() ?? 0,
    );
  }

  final List<IdeWorldlineItem> worldlines;
  final List<IdeWorldTreeNode> nodes;
  final List<IdeWorldTreeEdge> edges;
  final int maxColumn;
  final int maxRow;
}

class IdeRelationNode {
  const IdeRelationNode({
    required this.id,
    required this.entityId,
    required this.type,
    required this.label,
    required this.subtitle,
    required this.category,
    required this.pack,
    required this.file,
    required this.line,
    required this.degree,
    required this.x,
    required this.y,
  });

  factory IdeRelationNode.fromJson(Map<String, dynamic> map) {
    return IdeRelationNode(
      id: (map['id'] ?? '').toString(),
      entityId: (map['entityId'] ?? '').toString(),
      type: (map['type'] ?? 'group').toString(),
      label: (map['label'] ?? '').toString(),
      subtitle: (map['subtitle'] ?? '').toString(),
      category: (map['category'] ?? '').toString(),
      pack: (map['pack'] ?? '').toString(),
      file: (map['file'] ?? '').toString(),
      line: (map['line'] as num?)?.toInt() ?? 1,
      degree: (map['degree'] as num?)?.toInt() ?? 0,
      x: (map['x'] as num?)?.toDouble() ?? 400.0,
      y: (map['y'] as num?)?.toDouble() ?? 300.0,
    );
  }

  final String id;
  final String entityId;
  final String type; // group | faction | event | location
  final String label;
  final String subtitle;
  final String category;
  final String pack;
  final String file;
  final int line;
  final int degree;
  final double x;
  final double y;
}

class IdeRelationEdge {
  const IdeRelationEdge({
    required this.id,
    required this.from,
    required this.to,
    required this.relationType,
    required this.label,
    required this.directed,
    required this.file,
    required this.line,
  });

  factory IdeRelationEdge.fromJson(Map<String, dynamic> map) {
    return IdeRelationEdge(
      id: (map['id'] ?? '').toString(),
      from: (map['from'] ?? '').toString(),
      to: (map['to'] ?? '').toString(),
      relationType: (map['relationType'] ?? 'co_occurrence').toString(),
      label: (map['label'] ?? '').toString(),
      directed: map['directed'] == true,
      file: (map['file'] ?? '').toString(),
      line: (map['line'] as num?)?.toInt() ?? 1,
    );
  }

  final String id;
  final String from;
  final String to;
  final String
  relationType; // character_relation | co_occurrence | event_participation | affiliation
  final String label;
  final bool directed;
  final String file;
  final int line;
}

class IdeRelationGraphModel {
  const IdeRelationGraphModel({required this.nodes, required this.edges});

  factory IdeRelationGraphModel.empty() => const IdeRelationGraphModel(
    nodes: <IdeRelationNode>[],
    edges: <IdeRelationEdge>[],
  );

  factory IdeRelationGraphModel.fromJson(Map<String, dynamic> map) {
    return IdeRelationGraphModel(
      nodes: (map['nodes'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => IdeRelationNode.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      edges: (map['edges'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => IdeRelationEdge.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
    );
  }

  final List<IdeRelationNode> nodes;
  final List<IdeRelationEdge> edges;
}

class IdeKeyValuePair {
  const IdeKeyValuePair({required this.key, required this.value});

  factory IdeKeyValuePair.fromJson(Map<String, dynamic> map) {
    return IdeKeyValuePair(
      key: (map['key'] ?? '').toString(),
      value: (map['value'] ?? '').toString(),
    );
  }

  final String key;
  final String value;
}

class IdeProfileDelta {
  const IdeProfileDelta({
    required this.field,
    required this.kind,
    required this.before,
    required this.after,
  });

  factory IdeProfileDelta.fromJson(Map<String, dynamic> map) {
    return IdeProfileDelta(
      field: (map['field'] ?? '').toString(),
      kind: (map['kind'] ?? 'changed').toString(),
      before: (map['before'] ?? '').toString(),
      after: (map['after'] ?? '').toString(),
    );
  }

  final String field;
  final String kind; // added | changed | removed
  final String before;
  final String after;
}

class IdeInheritedAbility {
  const IdeInheritedAbility({
    required this.dimension,
    required this.summary,
    required this.inheritedFrom,
  });

  factory IdeInheritedAbility.fromJson(Map<String, dynamic> map) {
    return IdeInheritedAbility(
      dimension: (map['dimension'] ?? '').toString(),
      summary: (map['summary'] ?? '').toString(),
      inheritedFrom: (map['inheritedFrom'] ?? '').toString(),
    );
  }

  final String dimension;
  final String summary;
  final String inheritedFrom;
}

class IdeCharacterVersion {
  const IdeCharacterVersion({
    required this.id,
    required this.displayName,
    required this.description,
    required this.defaultProfile,
  });

  factory IdeCharacterVersion.fromJson(Map<String, dynamic> map) {
    return IdeCharacterVersion(
      id: (map['id'] ?? '').toString(),
      displayName: (map['displayName'] ?? map['id'] ?? '').toString(),
      description: (map['description'] ?? '').toString(),
      defaultProfile: (map['defaultProfile'] ?? '').toString(),
    );
  }

  final String id;
  final String displayName;
  final String description;
  final String defaultProfile;
}

class IdeCharacterPeriodProfile {
  const IdeCharacterPeriodProfile({
    required this.profileId,
    required this.isDefault,
    required this.versionId,
    required this.applicableCondition,
    required this.predecessorId,
    required this.isOverride,
    required this.file,
    required this.line,
    required this.effectiveBasicSummary,
    required this.coreIdentity,
    required this.principles,
    required this.values,
    required this.forbidden,
    required this.inheritedAbilities,
    required this.deltaFromPrevious,
  });

  factory IdeCharacterPeriodProfile.fromJson(Map<String, dynamic> map) {
    final imp = map['impression'] is Map
        ? Map<String, dynamic>.from(map['impression'] as Map)
        : const <String, dynamic>{};
    return IdeCharacterPeriodProfile(
      profileId: (map['profileId'] ?? '').toString(),
      isDefault: map['isDefault'] == true,
      versionId: (map['versionId'] ?? '').toString(),
      applicableCondition: (map['applicableCondition'] ?? '').toString(),
      predecessorId: (map['predecessorId'] ?? '').toString(),
      isOverride: map['isOverride'] == true,
      file: (map['file'] ?? '').toString(),
      line: (map['line'] as num?)?.toInt() ?? 1,
      effectiveBasicSummary:
          (map['effectiveBasicSummary'] as List<dynamic>? ?? const <dynamic>[])
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (e) => IdeKeyValuePair.fromJson(Map<String, dynamic>.from(e)),
              )
              .toList(),
      coreIdentity: (imp['coreIdentity'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      principles: (imp['principles'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      values: (imp['values'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      forbidden: (imp['forbidden'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      inheritedAbilities:
          (map['inheritedAbilities'] as List<dynamic>? ?? const <dynamic>[])
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (e) =>
                    IdeInheritedAbility.fromJson(Map<String, dynamic>.from(e)),
              )
              .toList(),
      deltaFromPrevious:
          (map['deltaFromPrevious'] as List<dynamic>? ?? const <dynamic>[])
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (e) => IdeProfileDelta.fromJson(Map<String, dynamic>.from(e)),
              )
              .toList(),
    );
  }

  final String profileId;
  final bool isDefault;
  final String versionId;
  final String applicableCondition;
  final String predecessorId;
  final bool isOverride;
  final String file;
  final int line;
  final List<IdeKeyValuePair> effectiveBasicSummary;
  final List<String> coreIdentity;
  final List<String> principles;
  final List<String> values;
  final List<String> forbidden;
  final List<IdeInheritedAbility> inheritedAbilities;
  final List<IdeProfileDelta> deltaFromPrevious;
}

class IdeCharacterProfileGroup {
  const IdeCharacterProfileGroup({
    required this.groupId,
    required this.displayName,
    required this.aliases,
    required this.pack,
    required this.category,
    required this.defaultEnabled,
    required this.initialLocation,
    required this.hasGroupBasicInfo,
    required this.groupBasicInfoFile,
    required this.groupBasicSummary,
    required this.versions,
    required this.profiles,
    required this.file,
    required this.line,
  });

  factory IdeCharacterProfileGroup.fromJson(Map<String, dynamic> map) {
    return IdeCharacterProfileGroup(
      groupId: (map['groupId'] ?? '').toString(),
      displayName: (map['displayName'] ?? map['groupId'] ?? '').toString(),
      aliases: (map['aliases'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      pack: (map['pack'] ?? '').toString(),
      category: (map['category'] ?? '').toString(),
      defaultEnabled: map['defaultEnabled'] == true,
      initialLocation: (map['initialLocation'] ?? '').toString(),
      hasGroupBasicInfo: map['hasGroupBasicInfo'] == true,
      groupBasicInfoFile: (map['groupBasicInfoFile'] ?? '').toString(),
      groupBasicSummary:
          (map['groupBasicSummary'] as List<dynamic>? ?? const <dynamic>[])
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (e) => IdeKeyValuePair.fromJson(Map<String, dynamic>.from(e)),
              )
              .toList(),
      versions: (map['versions'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map(
            (e) => IdeCharacterVersion.fromJson(Map<String, dynamic>.from(e)),
          )
          .toList(),
      profiles: (map['profiles'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map(
            (e) => IdeCharacterPeriodProfile.fromJson(
              Map<String, dynamic>.from(e),
            ),
          )
          .toList(),
      file: (map['file'] ?? '').toString(),
      line: (map['line'] as num?)?.toInt() ?? 1,
    );
  }

  final String groupId;
  final String displayName;
  final List<String> aliases;
  final String pack;
  final String category;
  final bool defaultEnabled;
  final String initialLocation;
  final bool hasGroupBasicInfo;
  final String groupBasicInfoFile;
  final List<IdeKeyValuePair> groupBasicSummary;
  final List<IdeCharacterVersion> versions;
  final List<IdeCharacterPeriodProfile> profiles;
  final String file;
  final int line;
}

class IdeWorldVisualsModel {
  const IdeWorldVisualsModel({
    required this.defaultWorldlineId,
    required this.worldlines,
    required this.openingPlans,
    required this.locations,
    required this.worldTree,
    required this.relationGraph,
    required this.characterProfiles,
    this.worldMap = const IdeWorldMapModel.empty(),
  });

  factory IdeWorldVisualsModel.empty() => IdeWorldVisualsModel(
    defaultWorldlineId: '',
    worldlines: const <IdeWorldlineItem>[],
    openingPlans: const <IdeOpeningPlanItem>[],
    locations: const <IdeLocationOption>[],
    worldTree: IdeWorldTreeModel.empty(),
    relationGraph: IdeRelationGraphModel.empty(),
    characterProfiles: const <IdeCharacterProfileGroup>[],
    worldMap: const IdeWorldMapModel.empty(),
  );

  factory IdeWorldVisualsModel.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final meta = map['meta'] is Map
        ? Map<String, dynamic>.from(map['meta'] as Map)
        : const <String, dynamic>{};
    return IdeWorldVisualsModel(
      defaultWorldlineId: (meta['defaultWorldlineId'] ?? '').toString(),
      worldlines: (meta['worldlines'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => IdeWorldlineItem.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      openingPlans:
          (meta['openingPlans'] as List<dynamic>? ?? const <dynamic>[])
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (e) =>
                    IdeOpeningPlanItem.fromJson(Map<String, dynamic>.from(e)),
              )
              .toList(),
      locations: (meta['locations'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => IdeLocationOption.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      worldTree: map['worldTree'] is Map
          ? IdeWorldTreeModel.fromJson(
              Map<String, dynamic>.from(map['worldTree'] as Map),
            )
          : IdeWorldTreeModel.empty(),
      relationGraph: map['relationGraph'] is Map
          ? IdeRelationGraphModel.fromJson(
              Map<String, dynamic>.from(map['relationGraph'] as Map),
            )
          : IdeRelationGraphModel.empty(),
      characterProfiles:
          (map['characterProfiles'] as List<dynamic>? ?? const <dynamic>[])
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (e) => IdeCharacterProfileGroup.fromJson(
                  Map<String, dynamic>.from(e),
                ),
              )
              .toList(),
      worldMap: map['worldMap'] is Map
          ? IdeWorldMapModel.fromJson(
              Map<String, dynamic>.from(map['worldMap'] as Map),
            )
          : const IdeWorldMapModel.empty(),
    );
  }

  final String defaultWorldlineId;
  final List<IdeWorldlineItem> worldlines;
  final List<IdeOpeningPlanItem> openingPlans;
  final List<IdeLocationOption> locations;
  final IdeWorldTreeModel worldTree;
  final IdeRelationGraphModel relationGraph;
  final List<IdeCharacterProfileGroup> characterProfiles;
  final IdeWorldMapModel worldMap;
}

class IdeWhatIfEventDiff {
  const IdeWhatIfEventDiff({
    required this.id,
    required this.title,
    required this.summary,
    required this.earliest,
    required this.mainType,
    required this.chainId,
    required this.file,
    required this.line,
    this.reason = '',
    this.defaultBranch = '',
    this.ifBranch = '',
  });

  factory IdeWhatIfEventDiff.fromJson(Map<String, dynamic> map) {
    return IdeWhatIfEventDiff(
      id: (map['id'] ?? '').toString(),
      title: (map['title'] ?? map['id'] ?? '').toString(),
      summary: (map['summary'] ?? '').toString(),
      earliest: (map['earliest'] ?? '').toString(),
      mainType: (map['mainType'] ?? '').toString(),
      chainId: (map['chainId'] ?? '').toString(),
      file: (map['file'] ?? '').toString(),
      line: (map['line'] as num?)?.toInt() ?? 1,
      reason: (map['reason'] ?? '').toString(),
      defaultBranch: (map['defaultBranch'] ?? '').toString(),
      ifBranch: (map['ifBranch'] ?? '').toString(),
    );
  }

  final String id;
  final String title;
  final String summary;
  final String earliest;
  final String mainType;
  final String chainId;
  final String file;
  final int line;
  final String reason;
  final String defaultBranch;
  final String ifBranch;
}

class IdeWhatIfStoppedChain {
  const IdeWhatIfStoppedChain({
    required this.chainId,
    required this.summary,
    required this.status,
    required this.file,
    required this.line,
  });

  factory IdeWhatIfStoppedChain.fromJson(Map<String, dynamic> map) {
    return IdeWhatIfStoppedChain(
      chainId: (map['chainId'] ?? '').toString(),
      summary: (map['summary'] ?? '').toString(),
      status: (map['status'] ?? '').toString(),
      file: (map['file'] ?? '').toString(),
      line: (map['line'] as num?)?.toInt() ?? 1,
    );
  }

  final String chainId;
  final String summary;
  final String status;
  final String file;
  final int line;
}

class IdeWhatIfAffectedCharacter {
  const IdeWhatIfAffectedCharacter({
    required this.groupId,
    required this.displayName,
    required this.reasons,
    required this.events,
    required this.file,
    required this.line,
  });

  factory IdeWhatIfAffectedCharacter.fromJson(Map<String, dynamic> map) {
    return IdeWhatIfAffectedCharacter(
      groupId: (map['groupId'] ?? '').toString(),
      displayName: (map['displayName'] ?? map['groupId'] ?? '').toString(),
      reasons: (map['reasons'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      events: (map['events'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      file: (map['file'] ?? '').toString(),
      line: (map['line'] as num?)?.toInt() ?? 1,
    );
  }

  final String groupId;
  final String displayName;
  final List<String> reasons;
  final List<String> events;
  final String file;
  final int line;
}

class IdeWhatIfAnomaly {
  const IdeWhatIfAnomaly({
    required this.rule,
    required this.severity,
    required this.file,
    required this.message,
  });

  factory IdeWhatIfAnomaly.fromJson(Map<String, dynamic> map) {
    return IdeWhatIfAnomaly(
      rule: (map['rule'] ?? '').toString(),
      severity: (map['severity'] ?? 'hint').toString(),
      file: (map['file'] ?? '').toString(),
      message: (map['message'] ?? '').toString(),
    );
  }

  final String rule;
  final String severity;
  final String file;
  final String message;
}

class IdeWhatIfResultModel {
  const IdeWhatIfResultModel({
    required this.ok,
    required this.worldline,
    required this.plan,
    required this.axisEnd,
    required this.removed,
    required this.added,
    required this.branchChanged,
    required this.statusChanged,
    required this.affectedCharacters,
    required this.anomalies,
  });

  factory IdeWhatIfResultModel.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final input = map['input'] is Map
        ? Map<String, dynamic>.from(map['input'] as Map)
        : const <String, dynamic>{};
    return IdeWhatIfResultModel(
      ok: map['ok'] != false,
      worldline: (input['worldline'] ?? '').toString(),
      plan: (input['plan'] ?? '').toString(),
      axisEnd: (input['axisEnd'] ?? '').toString(),
      removed: (map['removed'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => IdeWhatIfEventDiff.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      added: (map['added'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => IdeWhatIfEventDiff.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      branchChanged:
          (map['branchChanged'] as List<dynamic>? ?? const <dynamic>[])
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (e) =>
                    IdeWhatIfEventDiff.fromJson(Map<String, dynamic>.from(e)),
              )
              .toList(),
      statusChanged:
          (map['statusChanged'] as List<dynamic>? ?? const <dynamic>[])
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (e) => IdeWhatIfStoppedChain.fromJson(
                  Map<String, dynamic>.from(e),
                ),
              )
              .toList(),
      affectedCharacters:
          (map['affectedCharacters'] as List<dynamic>? ?? const <dynamic>[])
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (e) => IdeWhatIfAffectedCharacter.fromJson(
                  Map<String, dynamic>.from(e),
                ),
              )
              .toList(),
      anomalies: (map['anomalies'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => IdeWhatIfAnomaly.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
    );
  }

  final bool ok;
  final String worldline;
  final String plan;
  final String axisEnd;
  final List<IdeWhatIfEventDiff> removed;
  final List<IdeWhatIfEventDiff> added;
  final List<IdeWhatIfEventDiff> branchChanged;
  final List<IdeWhatIfStoppedChain> statusChanged;
  final List<IdeWhatIfAffectedCharacter> affectedCharacters;
  final List<IdeWhatIfAnomaly> anomalies;

  bool get hasAnyDiff =>
      removed.isNotEmpty ||
      added.isNotEmpty ||
      branchChanged.isNotEmpty ||
      statusChanged.isNotEmpty;
}

class IdeContextSection {
  const IdeContextSection({
    required this.tag,
    required this.chars,
    required this.ratio,
  });

  factory IdeContextSection.fromJson(Map<String, dynamic> map) {
    return IdeContextSection(
      tag: (map['tag'] ?? '').toString(),
      chars: (map['chars'] as num?)?.toInt() ?? 0,
      ratio: (map['ratio'] as num?)?.toDouble() ?? 0.0,
    );
  }

  final String tag;
  final int chars;
  final double ratio;
}

class IdeContextHitItem {
  const IdeContextHitItem({
    required this.id,
    required this.title,
    required this.subtitle,
    required this.chars,
    required this.file,
    required this.line,
  });

  final String id;
  final String title;
  final String subtitle;
  final int chars;
  final String file;
  final int line;
}

class IdeContextPreviewModel {
  const IdeContextPreviewModel({
    required this.ok,
    required this.totalChars,
    required this.bookkeeping,
    required this.resolvedTime,
    required this.resolvedWorldline,
    required this.sections,
    required this.experiencedEvents,
    required this.candidateEvents,
    required this.hitCharacters,
    required this.hitEntries,
    required this.rendered,
  });

  factory IdeContextPreviewModel.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final input = map['input'] is Map
        ? Map<String, dynamic>.from(map['input'] as Map)
        : const <String, dynamic>{};
    final hitEvents = map['hitEvents'] is Map
        ? Map<String, dynamic>.from(map['hitEvents'] as Map)
        : const <String, dynamic>{};

    List<IdeContextHitItem> parseEvents(dynamic raw) {
      return (raw as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((e) {
            final m = Map<String, dynamic>.from(e);
            return IdeContextHitItem(
              id: (m['id'] ?? '').toString(),
              title: (m['title'] ?? m['id'] ?? '').toString(),
              subtitle: (m['reason'] ?? '').toString(),
              chars: (m['chars'] as num?)?.toInt() ?? 0,
              file: (m['file'] ?? '').toString(),
              line: (m['line'] as num?)?.toInt() ?? 1,
            );
          })
          .toList();
    }

    return IdeContextPreviewModel(
      ok: map['ok'] != false,
      totalChars: (map['totalChars'] as num?)?.toInt() ?? 0,
      bookkeeping: input['bookkeeping'] == true,
      resolvedTime: (input['time'] ?? '').toString(),
      resolvedWorldline: (input['worldline'] ?? '').toString(),
      sections: (map['sections'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => IdeContextSection.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      experiencedEvents: parseEvents(hitEvents['experienced']),
      candidateEvents: parseEvents(hitEvents['candidates']),
      hitCharacters:
          (map['hitCharacters'] as List<dynamic>? ?? const <dynamic>[])
              .whereType<Map<dynamic, dynamic>>()
              .map((e) {
                final m = Map<String, dynamic>.from(e);
                return IdeContextHitItem(
                  id: (m['groupId'] ?? '').toString(),
                  title: (m['displayName'] ?? m['groupId'] ?? '').toString(),
                  subtitle: (m['form'] ?? '').toString(),
                  chars: (m['chars'] as num?)?.toInt() ?? 0,
                  file: (m['file'] ?? '').toString(),
                  line: (m['line'] as num?)?.toInt() ?? 1,
                );
              })
              .toList(),
      hitEntries: (map['hitEntries'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((e) {
            final m = Map<String, dynamic>.from(e);
            final lib = (m['library'] ?? '').toString();
            final id = (m['id'] ?? '').toString();
            return IdeContextHitItem(
              id: '$lib:$id',
              title: id,
              subtitle: lib,
              chars: (m['chars'] as num?)?.toInt() ?? 0,
              file: (m['file'] ?? '').toString(),
              line: (m['line'] as num?)?.toInt() ?? 1,
            );
          })
          .toList(),
      rendered: (map['rendered'] ?? '').toString(),
    );
  }

  final bool ok;
  final int totalChars;
  final bool bookkeeping;
  final String resolvedTime;
  final String resolvedWorldline;
  final List<IdeContextSection> sections;
  final List<IdeContextHitItem> experiencedEvents;
  final List<IdeContextHitItem> candidateEvents;
  final List<IdeContextHitItem> hitCharacters;
  final List<IdeContextHitItem> hitEntries;
  final String rendered;
}

/// 第 6 世界视图「地图」空间声明、节点、通道、角色迁徙与测距/切片模型。
class IdeSpatialConfigModel {
  const IdeSpatialConfigModel({
    required this.baseUnit,
    required this.units,
    required this.timeBase,
    required this.rates,
    required this.defaultRate,
    required this.terrainFactors,
  });

  factory IdeSpatialConfigModel.fromJson(Map<String, dynamic> map) {
    Map<String, double> parseNumMap(dynamic raw) {
      if (raw is! Map) return const <String, double>{};
      final out = <String, double>{};
      for (final entry in raw.entries) {
        final v = entry.value;
        if (v is num && v.isFinite) {
          out[entry.key.toString()] = v.toDouble();
        }
      }
      return out;
    }

    return IdeSpatialConfigModel(
      baseUnit: (map['baseUnit'] ?? '').toString(),
      units: parseNumMap(map['units']),
      timeBase: (map['timeBase'] ?? '').toString(),
      rates: parseNumMap(map['rates']),
      defaultRate: (map['defaultRate'] ?? '').toString(),
      terrainFactors: parseNumMap(map['terrainFactors']),
    );
  }

  final String baseUnit;
  final Map<String, double> units;
  final String timeBase;
  final Map<String, double> rates;
  final String defaultRate;
  final Map<String, double> terrainFactors;

  /// 将基准单位物理长度转为当前世界最可读的单位文本（仅用于标尺与实时拖拽显示）。
  String formatBaseLength(double baseValue) {
    final sorted = units.entries.where((e) => e.value > 0).toList()
      ..sort((a, b) => b.value.compareTo(a.value));
    MapEntry<String, double>? chosen;
    for (final entry in sorted) {
      if (baseValue.abs() >= entry.value) {
        chosen = entry;
        break;
      }
    }
    final unitName = chosen?.key ?? baseUnit;
    final factor = chosen?.value ?? 1.0;
    final scaled = baseValue / factor;
    return '${_formatConciseNumber(scaled)} $unitName';
  }

  /// 选出与当前标尺量级匹配的单位名称与基准倍率。
  ({String unit, double factor}) pickUnitForMagnitude(double baseValue) {
    final sorted = units.entries.where((e) => e.value > 0).toList()
      ..sort((a, b) => b.value.compareTo(a.value));
    for (final entry in sorted) {
      if (baseValue.abs() >= entry.value) {
        return (unit: entry.key, factor: entry.value);
      }
    }
    return (unit: baseUnit, factor: 1.0);
  }

  static String _formatConciseNumber(double value) {
    final clean = value.abs() < 1e-9 ? 0.0 : value;
    final rounded = double.parse(clean.toStringAsPrecision(4));
    if (rounded == rounded.roundToDouble()) {
      return rounded.round().toString();
    }
    return rounded.toString();
  }
}

class IdeWorldMapSpace {
  const IdeWorldMapSpace({
    required this.id,
    required this.name,
    required this.rootNodeIds,
  });

  factory IdeWorldMapSpace.fromJson(Map<String, dynamic> map) {
    return IdeWorldMapSpace(
      id: (map['id'] ?? YggIdeSchema.spaceWorldId).toString(),
      name: (map['name'] ?? map['id'] ?? '').toString(),
      rootNodeIds: (map['rootNodeIds'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
    );
  }

  final String id;
  final String name;
  final List<String> rootNodeIds;
}

class IdeWorldMapTimelinePoint {
  const IdeWorldMapTimelinePoint({
    required this.order,
    required this.label,
    required this.eventCount,
  });

  factory IdeWorldMapTimelinePoint.fromJson(Map<String, dynamic> map) {
    return IdeWorldMapTimelinePoint(
      order: (map['order'] as num?)?.toInt() ?? 0,
      label: (map['label'] ?? '').toString(),
      eventCount: (map['eventCount'] as num?)?.toInt() ?? 0,
    );
  }

  final int order;
  final String label;
  final int eventCount;
}

class IdeWorldMapDirectEvent {
  const IdeWorldMapDirectEvent({
    required this.id,
    required this.title,
    required this.earliest,
    required this.latest,
    required this.timeOrder,
    required this.worldlines,
    required this.file,
    required this.line,
  });

  factory IdeWorldMapDirectEvent.fromJson(Map<String, dynamic> map) {
    return IdeWorldMapDirectEvent(
      id: (map['id'] ?? '').toString(),
      title: (map['title'] ?? map['id'] ?? '').toString(),
      earliest: (map['earliest'] ?? '').toString(),
      latest: (map['latest'] ?? '').toString(),
      timeOrder: (map['timeOrder'] as num?)?.toInt(),
      worldlines: (map['worldlines'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      file: (map['file'] ?? '').toString(),
      line: (map['line'] as num?)?.toInt() ?? 1,
    );
  }

  final String id;
  final String title;
  final String earliest;
  final String latest;
  final int? timeOrder;
  final List<String> worldlines;
  final String file;
  final int line;
}

class IdeWorldMapCharTimelineEntry {
  const IdeWorldMapCharTimelineEntry({
    required this.timeOrder,
    required this.timeLabel,
    required this.locationId,
    required this.eventId,
  });

  factory IdeWorldMapCharTimelineEntry.fromJson(Map<String, dynamic> map) {
    return IdeWorldMapCharTimelineEntry(
      timeOrder: (map['timeOrder'] as num?)?.toInt() ?? 0,
      timeLabel: (map['timeLabel'] ?? '').toString(),
      locationId: (map['locationId'] ?? '').toString(),
      eventId: (map['eventId'] ?? '').toString(),
    );
  }

  final int timeOrder;
  final String timeLabel;
  final String locationId;
  final String eventId;
}

class IdeWorldMapCharacter {
  const IdeWorldMapCharacter({
    required this.id,
    required this.displayName,
    required this.initialLocation,
    required this.file,
    required this.line,
    required this.locationTimeline,
  });

  factory IdeWorldMapCharacter.fromJson(Map<String, dynamic> map) {
    return IdeWorldMapCharacter(
      id: (map['id'] ?? '').toString(),
      displayName: (map['displayName'] ?? map['id'] ?? '').toString(),
      initialLocation: (map['initialLocation'] ?? '').toString(),
      file: (map['file'] ?? '').toString(),
      line: (map['line'] as num?)?.toInt() ?? 1,
      locationTimeline:
          (map['locationTimeline'] as List<dynamic>? ?? const <dynamic>[])
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (e) => IdeWorldMapCharTimelineEntry.fromJson(
                  Map<String, dynamic>.from(e),
                ),
              )
              .toList(),
    );
  }

  final String id;
  final String displayName;
  final String initialLocation;
  final String file;
  final int line;
  final List<IdeWorldMapCharTimelineEntry> locationTimeline;

  /// 计算角色在指定纪年序（`null` 表示全时期/初始态）下的所在地点 ID。
  String locationAtTime(int? maxTimeOrder) {
    if (maxTimeOrder == null || locationTimeline.isEmpty) {
      return initialLocation;
    }
    String resolved = initialLocation;
    for (final entry in locationTimeline) {
      if (entry.timeOrder <= maxTimeOrder) {
        resolved = entry.locationId;
      } else {
        break;
      }
    }
    return resolved;
  }
}

class IdeWorldMapBasemapModel {
  const IdeWorldMapBasemapModel({
    required this.file,
    required this.rawBounds,
    required this.boundsBase,
    required this.valid,
    this.error,
  });

  factory IdeWorldMapBasemapModel.fromJson(Map<String, dynamic> map) {
    List<double>? parseBounds(dynamic raw) {
      if (raw is! List || raw.length != 4) return null;
      final out = <double>[];
      for (final item in raw) {
        if (item is! num || !item.isFinite) return null;
        out.add(item.toDouble());
      }
      return out;
    }

    final rawBoundsList = map['rawBounds'] is List
        ? List<Object?>.from(map['rawBounds'] as List<dynamic>)
        : null;
    final parsedBase = parseBounds(map['boundsBase']);
    return IdeWorldMapBasemapModel(
      file: (map['file'] ?? '').toString(),
      rawBounds: rawBoundsList,
      boundsBase: parsedBase,
      valid: map['valid'] == true && parsedBase != null,
      error: map['error']?.toString(),
    );
  }

  final String file;
  final List<Object?>? rawBounds;
  final List<double>? boundsBase;
  final bool valid;
  final String? error;

  bool get isSvg => file.toLowerCase().endsWith('.svg');

  bool get isBitmap {
    final lower = file.toLowerCase();
    return lower.endsWith('.png') ||
        lower.endsWith('.jpg') ||
        lower.endsWith('.jpeg') ||
        lower.endsWith('.webp');
  }

  double? get west =>
      boundsBase != null && boundsBase!.length == 4 ? boundsBase![0] : null;
  double? get south =>
      boundsBase != null && boundsBase!.length == 4 ? boundsBase![1] : null;
  double? get east =>
      boundsBase != null && boundsBase!.length == 4 ? boundsBase![2] : null;
  double? get north =>
      boundsBase != null && boundsBase!.length == 4 ? boundsBase![3] : null;

  @override
  bool operator ==(Object other) {
    if (identical(this, other)) return true;
    if (other is! IdeWorldMapBasemapModel) return false;
    if (file != other.file || valid != other.valid || error != other.error) {
      return false;
    }
    if (boundsBase == null && other.boundsBase == null) return true;
    if (boundsBase == null ||
        other.boundsBase == null ||
        boundsBase!.length != other.boundsBase!.length) {
      return false;
    }
    for (var i = 0; i < boundsBase!.length; i++) {
      if ((boundsBase![i] - other.boundsBase![i]).abs() > 1e-9) return false;
    }
    return true;
  }

  @override
  int get hashCode =>
      Object.hash(file, valid, error, boundsBase?.join(','));
}

class IdeWorldMapNode {
  const IdeWorldMapNode({
    required this.id,
    required this.name,
    required this.type,
    required this.summary,
    required this.parentId,
    required this.childrenIds,
    required this.ancestors,
    required this.spaceId,
    required this.independent,
    required this.positioned,
    required this.offset,
    required this.rawCoord,
    required this.globalCoord,
    required this.origin,
    required this.zLevel,
    required this.missingParentCoord,
    this.basemap,
    required this.file,
    required this.line,
    required this.directCharacters,
    required this.directEvents,
  });

  factory IdeWorldMapNode.fromJson(Map<String, dynamic> map) {
    List<double>? parseVec3(dynamic raw) {
      if (raw is! List || raw.length < 2) return null;
      final out = <double>[];
      for (final item in raw) {
        if (item is! num || !item.isFinite) return null;
        out.add(item.toDouble());
      }
      if (out.length == 2) out.add(0.0);
      return out.take(3).toList();
    }

    final rawDirectChars =
        map['directCharacters'] as List<dynamic>? ?? const <dynamic>[];
    final directChars = <String>[
      for (final item in rawDirectChars)
        if (item is Map) (item['id'] ?? '').toString() else item.toString(),
    ].where((s) => s.isNotEmpty).toList();

    final globalCoord = parseVec3(map['globalCoord']);
    return IdeWorldMapNode(
      id: (map['id'] ?? '').toString(),
      name: (map['name'] ?? map['id'] ?? '').toString(),
      type: (map['type'] ?? '').toString(),
      summary: (map['summary'] ?? '').toString(),
      parentId: map['parentId']?.toString(),
      childrenIds: (map['childrenIds'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      ancestors: (map['ancestors'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      spaceId: (map['spaceId'] ?? YggIdeSchema.spaceWorldId).toString(),
      independent: map['independent'] == true,
      positioned: map['positioned'] == true,
      offset: parseVec3(map['offset']),
      rawCoord: map['rawCoord'],
      globalCoord: globalCoord,
      origin: parseVec3(map['origin']) ?? const <double>[0.0, 0.0, 0.0],
      zLevel: (map['zLevel'] as num?)?.toDouble() ?? (globalCoord?[2] ?? 0.0),
      missingParentCoord: map['missingParentCoord'] == true,
      basemap: map['basemap'] is Map
          ? IdeWorldMapBasemapModel.fromJson(
              Map<String, dynamic>.from(map['basemap'] as Map),
            )
          : null,
      file: (map['file'] ?? '').toString(),
      line: (map['line'] as num?)?.toInt() ?? 1,
      directCharacters: directChars,
      directEvents: (map['directEvents'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map(
            (e) =>
                IdeWorldMapDirectEvent.fromJson(Map<String, dynamic>.from(e)),
          )
          .toList(),
    );
  }

  final String id;
  final String name;
  final String type;
  final String summary;
  final String? parentId;
  final List<String> childrenIds;
  final List<String> ancestors;
  final String spaceId;
  final bool independent;
  final bool positioned;
  final List<double>? offset;
  final Object? rawCoord;
  final List<double>? globalCoord;
  final List<double> origin;
  final double zLevel;
  final bool missingParentCoord;
  final IdeWorldMapBasemapModel? basemap;
  final String file;
  final int line;
  final List<String> directCharacters;
  final List<IdeWorldMapDirectEvent> directEvents;
}

class IdeWorldMapEdge {
  const IdeWorldMapEdge({
    required this.from,
    required this.to,
    required this.terrain,
    required this.terrainFactor,
    required this.method,
    required this.bidirectional,
    required this.crossSpace,
    required this.measured,
    required this.physicalDistanceBase,
    required this.physicalDistanceText,
    required this.effectiveDistanceBase,
    required this.effectiveDistanceText,
    required this.durationText,
  });

  factory IdeWorldMapEdge.fromJson(Map<String, dynamic> map) {
    return IdeWorldMapEdge(
      from: (map['from'] ?? '').toString(),
      to: (map['to'] ?? '').toString(),
      terrain: map['terrain']?.toString(),
      terrainFactor: (map['terrainFactor'] as num?)?.toDouble() ?? 1.0,
      method: map['method']?.toString(),
      bidirectional: map['bidirectional'] == true,
      crossSpace: map['crossSpace'] == true,
      measured: map['measured'] == true,
      physicalDistanceBase: (map['physicalDistanceBase'] as num?)?.toDouble(),
      physicalDistanceText: map['physicalDistanceText']?.toString(),
      effectiveDistanceBase: (map['effectiveDistanceBase'] as num?)?.toDouble(),
      effectiveDistanceText: map['effectiveDistanceText']?.toString(),
      durationText: map['durationText']?.toString(),
    );
  }

  final String from;
  final String to;
  final String? terrain;
  final double terrainFactor;
  final String? method;
  final bool bidirectional;
  final bool crossSpace;
  final bool measured;
  final double? physicalDistanceBase;
  final String? physicalDistanceText;
  final double? effectiveDistanceBase;
  final String? effectiveDistanceText;
  final String? durationText;
}

class IdeWorldMapModel {
  const IdeWorldMapModel({
    required this.hasSpatialConfig,
    required this.hasAnySpatialFields,
    required this.spatial,
    this.rootBasemap,
    required this.spaces,
    required this.timelinePoints,
    required this.nodes,
    required this.edges,
    required this.characters,
  });

  const IdeWorldMapModel.empty()
    : hasSpatialConfig = false,
      hasAnySpatialFields = false,
      spatial = null,
      rootBasemap = null,
      spaces = const <IdeWorldMapSpace>[],
      timelinePoints = const <IdeWorldMapTimelinePoint>[],
      nodes = const <IdeWorldMapNode>[],
      edges = const <IdeWorldMapEdge>[],
      characters = const <IdeWorldMapCharacter>[];

  factory IdeWorldMapModel.fromJson(Map<String, dynamic> map) {
    return IdeWorldMapModel(
      hasSpatialConfig: map['hasSpatialConfig'] == true,
      hasAnySpatialFields: map['hasAnySpatialFields'] == true,
      spatial: map['spatial'] is Map
          ? IdeSpatialConfigModel.fromJson(
              Map<String, dynamic>.from(map['spatial'] as Map),
            )
          : null,
      rootBasemap: map['rootBasemap'] is Map
          ? IdeWorldMapBasemapModel.fromJson(
              Map<String, dynamic>.from(map['rootBasemap'] as Map),
            )
          : null,
      spaces: (map['spaces'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => IdeWorldMapSpace.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      timelinePoints:
          (map['timelinePoints'] as List<dynamic>? ?? const <dynamic>[])
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (e) => IdeWorldMapTimelinePoint.fromJson(
                  Map<String, dynamic>.from(e),
                ),
              )
              .toList(),
      nodes: (map['nodes'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => IdeWorldMapNode.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      edges: (map['edges'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((e) => IdeWorldMapEdge.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
      characters: (map['characters'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map(
            (e) => IdeWorldMapCharacter.fromJson(Map<String, dynamic>.from(e)),
          )
          .toList(),
    );
  }

  final bool hasSpatialConfig;
  final bool hasAnySpatialFields;
  final IdeSpatialConfigModel? spatial;
  final IdeWorldMapBasemapModel? rootBasemap;
  final List<IdeWorldMapSpace> spaces;
  final List<IdeWorldMapTimelinePoint> timelinePoints;
  final List<IdeWorldMapNode> nodes;
  final List<IdeWorldMapEdge> edges;
  final List<IdeWorldMapCharacter> characters;

  IdeWorldMapNode? nodeById(String? id) {
    if (id == null || id.isEmpty) return null;
    for (final n in nodes) {
      if (n.id == id) return n;
    }
    return null;
  }

  IdeWorldMapCharacter? characterById(String? id) {
    if (id == null || id.isEmpty) return null;
    for (final c in characters) {
      if (c.id == id) return c;
    }
    return null;
  }
}

class IdeSpatialTravelTime {
  const IdeSpatialTravelTime({
    required this.mode,
    required this.duration,
    required this.unit,
    required this.text,
  });

  factory IdeSpatialTravelTime.fromJson(Map<String, dynamic> map) {
    return IdeSpatialTravelTime(
      mode: (map['mode'] ?? '').toString(),
      duration: (map['duration'] as num?)?.toDouble() ?? 0.0,
      unit: (map['unit'] ?? '').toString(),
      text: (map['text'] ?? '').toString(),
    );
  }

  final String mode;
  final double duration;
  final String unit;
  final String text;
}

class IdeSpatialStraightInfo {
  const IdeSpatialStraightInfo({
    required this.distanceBase,
    required this.distanceText,
    required this.bearing,
    required this.dz,
    required this.vertical,
    required this.travelTimes,
    required this.summary,
  });

  factory IdeSpatialStraightInfo.fromJson(Map<String, dynamic> map) {
    return IdeSpatialStraightInfo(
      distanceBase: (map['distanceBase'] as num?)?.toDouble() ?? 0.0,
      distanceText: (map['distanceText'] ?? '').toString(),
      bearing: (map['bearing'] ?? '').toString(),
      dz: (map['dz'] as num?)?.toDouble() ?? 0.0,
      vertical: map['vertical']?.toString(),
      travelTimes: (map['travelTimes'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map(
            (e) => IdeSpatialTravelTime.fromJson(Map<String, dynamic>.from(e)),
          )
          .toList(),
      summary: (map['summary'] ?? '').toString(),
    );
  }

  final double distanceBase;
  final String distanceText;
  final String bearing;
  final double dz;
  final String? vertical;
  final List<IdeSpatialTravelTime> travelTimes;
  final String summary;
}

class IdeSpatialRouteSegment {
  const IdeSpatialRouteSegment({
    required this.from,
    required this.fromName,
    required this.to,
    required this.toName,
    required this.terrain,
    required this.terrainFactor,
    required this.method,
    required this.crossSpace,
    required this.measured,
    required this.physicalDistanceText,
    required this.effectiveDistanceText,
    required this.durationText,
  });

  factory IdeSpatialRouteSegment.fromJson(Map<String, dynamic> map) {
    return IdeSpatialRouteSegment(
      from: (map['from'] ?? '').toString(),
      fromName: (map['fromName'] ?? map['from'] ?? '').toString(),
      to: (map['to'] ?? '').toString(),
      toName: (map['toName'] ?? map['to'] ?? '').toString(),
      terrain: map['terrain']?.toString(),
      terrainFactor: (map['terrainFactor'] as num?)?.toDouble() ?? 1.0,
      method: map['method']?.toString(),
      crossSpace: map['crossSpace'] == true,
      measured: map['measured'] == true,
      physicalDistanceText: map['physicalDistanceText']?.toString(),
      effectiveDistanceText: map['effectiveDistanceText']?.toString(),
      durationText: map['durationText']?.toString(),
    );
  }

  final String from;
  final String fromName;
  final String to;
  final String toName;
  final String? terrain;
  final double terrainFactor;
  final String? method;
  final bool crossSpace;
  final bool measured;
  final String? physicalDistanceText;
  final String? effectiveDistanceText;
  final String? durationText;
}

class IdeSpatialRouteInfo {
  const IdeSpatialRouteInfo({
    required this.reachable,
    required this.path,
    required this.via,
    required this.crossSpace,
    required this.measured,
    required this.physicalDistanceText,
    required this.effectiveDistanceText,
    required this.travelTimes,
    required this.segments,
    required this.summary,
  });

  factory IdeSpatialRouteInfo.fromJson(Map<String, dynamic> map) {
    return IdeSpatialRouteInfo(
      reachable: map['reachable'] == true,
      path: (map['path'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      via: (map['via'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      crossSpace: map['crossSpace'] == true,
      measured: map['measured'] == true,
      physicalDistanceText: map['physicalDistanceText']?.toString(),
      effectiveDistanceText: map['effectiveDistanceText']?.toString(),
      travelTimes: (map['travelTimes'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map(
            (e) => IdeSpatialTravelTime.fromJson(Map<String, dynamic>.from(e)),
          )
          .toList(),
      segments: (map['segments'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map(
            (e) =>
                IdeSpatialRouteSegment.fromJson(Map<String, dynamic>.from(e)),
          )
          .toList(),
      summary: (map['summary'] ?? '').toString(),
    );
  }

  final bool reachable;
  final List<String> path;
  final List<String> via;
  final bool crossSpace;
  final bool measured;
  final String? physicalDistanceText;
  final String? effectiveDistanceText;
  final List<IdeSpatialTravelTime> travelTimes;
  final List<IdeSpatialRouteSegment> segments;
  final String summary;
}

class IdeSpatialDistanceResultModel {
  const IdeSpatialDistanceResultModel({
    required this.ok,
    required this.from,
    required this.to,
    required this.sameSpace,
    required this.straight,
    required this.route,
    required this.summary,
  });

  factory IdeSpatialDistanceResultModel.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    return IdeSpatialDistanceResultModel(
      ok: map['ok'] != false,
      from: (map['from'] ?? '').toString(),
      to: (map['to'] ?? '').toString(),
      sameSpace: map['sameSpace'] == true,
      straight: map['straight'] is Map
          ? IdeSpatialStraightInfo.fromJson(
              Map<String, dynamic>.from(map['straight'] as Map),
            )
          : null,
      route: IdeSpatialRouteInfo.fromJson(
        map['route'] is Map
            ? Map<String, dynamic>.from(map['route'] as Map)
            : const <String, dynamic>{},
      ),
      summary: (map['summary'] ?? '').toString(),
    );
  }

  final bool ok;
  final String from;
  final String to;
  final bool sameSpace;
  final IdeSpatialStraightInfo? straight;
  final IdeSpatialRouteInfo route;
  final String summary;
}

class IdeLocationSliceResultModel {
  const IdeLocationSliceResultModel({
    required this.ok,
    required this.focusId,
    required this.locationChain,
    required this.nearby,
    required this.children,
    required this.characters,
    required this.text,
  });

  factory IdeLocationSliceResultModel.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final slice = map['slice'] is Map
        ? Map<String, dynamic>.from(map['slice'] as Map)
        : const <String, dynamic>{};
    List<String> strList(dynamic raw) =>
        (raw as List<dynamic>? ?? const <dynamic>[])
            .map((e) => e.toString())
            .where((s) => s.isNotEmpty)
            .toList();
    return IdeLocationSliceResultModel(
      ok: map['ok'] != false,
      focusId: (map['focusId'] ?? '').toString(),
      locationChain: (slice[YggIdeSchema.spatialSliceChainKey] ?? '')
          .toString(),
      nearby: strList(slice[YggIdeSchema.spatialSliceNearbyKey]),
      children: strList(slice[YggIdeSchema.spatialSliceChildrenKey]),
      characters: strList(slice[YggIdeSchema.spatialSliceCharactersKey]),
      text: (map['text'] ?? '').toString(),
    );
  }

  final bool ok;
  final String focusId;
  final String locationChain;
  final List<String> nearby;
  final List<String> children;
  final List<String> characters;
  final String text;
}
