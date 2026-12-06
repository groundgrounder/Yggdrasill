import 'dart:convert';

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
          .map(
            (e) => IdeWorldTreeBranch.fromJson(Map<String, dynamic>.from(e)),
          )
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
  final String relationType; // character_relation | co_occurrence | event_participation | affiliation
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
                (e) => IdeInheritedAbility.fromJson(
                  Map<String, dynamic>.from(e),
                ),
              )
              .toList(),
      deltaFromPrevious:
          (map['deltaFromPrevious'] as List<dynamic>? ?? const <dynamic>[])
              .whereType<Map<dynamic, dynamic>>()
              .map((e) => IdeProfileDelta.fromJson(Map<String, dynamic>.from(e)))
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
  });

  factory IdeWorldVisualsModel.empty() => IdeWorldVisualsModel(
    defaultWorldlineId: '',
    worldlines: const <IdeWorldlineItem>[],
    openingPlans: const <IdeOpeningPlanItem>[],
    locations: const <IdeLocationOption>[],
    worldTree: IdeWorldTreeModel.empty(),
    relationGraph: IdeRelationGraphModel.empty(),
    characterProfiles: const <IdeCharacterProfileGroup>[],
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
    );
  }

  final String defaultWorldlineId;
  final List<IdeWorldlineItem> worldlines;
  final List<IdeOpeningPlanItem> openingPlans;
  final List<IdeLocationOption> locations;
  final IdeWorldTreeModel worldTree;
  final IdeRelationGraphModel relationGraph;
  final List<IdeCharacterProfileGroup> characterProfiles;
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
