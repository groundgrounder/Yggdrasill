import 'dart:convert';

import 'package:flutter/foundation.dart';

/// 单条热生长审阅卡片模型。
@immutable
class GrowthInboxItemModel {
  const GrowthInboxItemModel({
    required this.id,
    required this.floor,
    required this.kind,
    required this.entityId,
    required this.title,
    required this.summary,
    required this.status,
    required this.filePaths,
    this.statePath,
    this.editableFields = const <String, dynamic>{},
  });

  final String id;
  final int floor;
  final String kind;
  final String entityId;
  final String title;
  final String summary;
  final String status;
  final List<String> filePaths;
  final String? statePath;
  final Map<String, dynamic> editableFields;

  bool get isPending => status == 'pending';

  factory GrowthInboxItemModel.fromJson(Map<String, dynamic> json) {
    return GrowthInboxItemModel(
      id: (json['id'] as String?) ?? '',
      floor: (json['floor'] as num?)?.toInt() ?? 0,
      kind: (json['kind'] as String?) ?? 'event',
      entityId: (json['entity_id'] as String?) ?? '',
      title: (json['title'] as String?) ?? '',
      summary: (json['summary'] as String?) ?? '',
      status: (json['status'] as String?) ?? 'pending',
      filePaths: (json['file_paths'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      statePath: json['state_path'] as String?,
      editableFields: json['editable_fields'] is Map
          ? Map<String, dynamic>.from(json['editable_fields'] as Map)
          : const <String, dynamic>{},
    );
  }
}

/// 单楼层游玩记录模型。
@immutable
class FloorRecordModel {
  const FloorRecordModel({
    required this.floor,
    required this.timestamp,
    required this.input,
    required this.narration,
    required this.warnings,
    required this.stateTime,
    required this.stateLocation,
  });

  final int floor;
  final String timestamp;
  final String input;
  final String narration;
  final List<String> warnings;
  final String stateTime;
  final String stateLocation;

  factory FloorRecordModel.fromJson(Map<String, dynamic> json) {
    final state = json['state'] is Map
        ? Map<String, dynamic>.from(json['state'] as Map)
        : const <String, dynamic>{};
    final world = state['世界'] is Map
        ? Map<String, dynamic>.from(state['世界'] as Map)
        : const <String, dynamic>{};
    final loc = world['当前地点'] is Map
        ? Map<String, dynamic>.from(world['当前地点'] as Map)
        : const <String, dynamic>{};
    final landmark = (loc['地标'] as String?) ?? '';
    final scene = (loc['场景'] as String?) ?? '';
    final locText = landmark.isNotEmpty && scene.isNotEmpty && scene != landmark
        ? '$landmark · $scene'
        : (landmark.isNotEmpty ? landmark : scene);

    return FloorRecordModel(
      floor: (json['floor'] as num?)?.toInt() ?? 0,
      timestamp: (json['timestamp'] as String?) ?? '',
      input: (json['input'] as String?) ?? '',
      narration: (json['narration'] as String?) ?? '',
      warnings: (json['warnings'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      stateTime: (world['当前时间'] as String?) ?? '',
      stateLocation: locText,
    );
  }
}

/// 游玩会话完整包（Rust `storage_load_world_session` 解析结果）。
@immutable
class WorldSessionBundle {
  const WorldSessionBundle({
    required this.worldId,
    required this.title,
    required this.subtitle,
    required this.sourceType,
    required this.activeSaveId,
    required this.currentFloor,
    required this.currentTime,
    required this.currentLocation,
    required this.worldline,
    required this.pendingGrowthCount,
    required this.floors,
    required this.growthInbox,
    required this.saves,
    this.coverAbsPath,
  });

  final String worldId;
  final String title;
  final String subtitle;
  final String sourceType;
  final String activeSaveId;
  final int currentFloor;
  final String currentTime;
  final String currentLocation;
  final String? worldline;
  final int pendingGrowthCount;
  final List<FloorRecordModel> floors;
  final List<GrowthInboxItemModel> growthInbox;
  final List<SaveSlotItem> saves;
  final String? coverAbsPath;

  factory WorldSessionBundle.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final meta = Map<String, dynamic>.from(map['meta'] as Map);
    final save = Map<String, dynamic>.from(map['save'] as Map);
    final rawFloors = save['floors'] as List<dynamic>? ?? const <dynamic>[];
    final rawInbox =
        save['growth_inbox'] as List<dynamic>? ?? const <dynamic>[];
    final rawSaves = map['saves'] as List<dynamic>? ?? const <dynamic>[];

    return WorldSessionBundle(
      worldId: (meta['id'] as String?) ?? '',
      title: (meta['title'] as String?) ?? '',
      subtitle: (meta['subtitle'] as String?) ?? '',
      sourceType: (meta['source_type'] as String?) ?? 'sandbox',
      activeSaveId: (meta['active_save_id'] as String?) ?? 'main',
      currentFloor: (meta['current_floor'] as num?)?.toInt() ?? 0,
      currentTime: (meta['current_time'] as String?) ?? '',
      currentLocation: (meta['current_location'] as String?) ?? '',
      worldline: meta['worldline'] as String?,
      pendingGrowthCount: (meta['pending_growth_count'] as num?)?.toInt() ?? 0,
      floors: rawFloors
          .whereType<Map<dynamic, dynamic>>()
          .map((m) => FloorRecordModel.fromJson(Map<String, dynamic>.from(m)))
          .toList(),
      growthInbox: rawInbox
          .whereType<Map<dynamic, dynamic>>()
          .map(
            (m) => GrowthInboxItemModel.fromJson(Map<String, dynamic>.from(m)),
          )
          .toList(),
      saves: rawSaves
          .whereType<Map<dynamic, dynamic>>()
          .map((m) => SaveSlotItem.fromJson(Map<String, dynamic>.from(m)))
          .toList(),
      coverAbsPath: map['cover_abs_path'] as String?,
    );
  }
}

@immutable
class SaveSlotItem {
  const SaveSlotItem({
    required this.saveId,
    required this.name,
    required this.currentFloor,
    required this.currentTime,
    required this.updatedAt,
    required this.isActive,
  });

  final String saveId;
  final String name;
  final int currentFloor;
  final String currentTime;
  final String updatedAt;
  final bool isActive;

  factory SaveSlotItem.fromJson(Map<String, dynamic> json) {
    return SaveSlotItem(
      saveId: (json['save_id'] as String?) ?? '',
      name: (json['name'] as String?) ?? '',
      currentFloor: (json['current_floor'] as num?)?.toInt() ?? 0,
      currentTime: (json['current_time'] as String?) ?? '',
      updatedAt: (json['updated_at'] as String?) ?? '',
      isActive: json['is_active'] == true,
    );
  }
}

/// 只读世界图谱（事件树 + 角色分期档案 + 世界设定 + 当前状态快照）。
@immutable
class WorldGraphModel {
  const WorldGraphModel({
    required this.currentTime,
    required this.currentLocationChain,
    required this.currentScene,
    required this.receipt,
    required this.worldline,
    required this.worldlines,
    required this.events,
    required this.edges,
    required this.characters,
    required this.locations,
    required this.factions,
    required this.equipments,
    required this.worldTexts,
    required this.worldVariables,
    required this.storyFlags,
    required this.dynamicHooks,
    required this.recentEvents,
    required this.cast,
  });

  final String currentTime;
  final List<String> currentLocationChain;
  final String currentScene;
  final String receipt;
  final String? worldline;
  final List<WorldlineItem> worldlines;
  final List<WorldEventNode> events;
  final List<WorldEventEdge> edges;
  final List<WorldCharacterGroup> characters;
  final List<WorldLibraryEntry> locations;
  final List<WorldLibraryEntry> factions;
  final List<WorldLibraryEntry> equipments;
  final List<WorldTextEntry> worldTexts;
  final Map<String, dynamic> worldVariables;
  final Map<String, dynamic> storyFlags;
  final List<DynamicHookItem> dynamicHooks;
  final List<RecentEventItem> recentEvents;
  final List<CastRoleModel> cast;

  factory WorldGraphModel.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final snap = map['stateSnapshot'] is Map
        ? Map<String, dynamic>.from(map['stateSnapshot'] as Map)
        : const <String, dynamic>{};
    final curLoc = map['currentLocation'] is Map
        ? Map<String, dynamic>.from(map['currentLocation'] as Map)
        : const <String, dynamic>{};

    return WorldGraphModel(
      currentTime: (map['currentTime'] as String?) ?? '',
      currentLocationChain:
          (map['currentLocationChain'] as List<dynamic>? ?? const <dynamic>[])
              .map((e) => e.toString())
              .toList(),
      currentScene: (curLoc['场景'] as String?) ?? '',
      receipt: (map['receipt'] as String?) ?? '',
      worldline: map['worldline'] as String?,
      worldlines: (map['worldlines'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((m) => WorldlineItem.fromJson(Map<String, dynamic>.from(m)))
          .toList(),
      events: (map['events'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((m) => WorldEventNode.fromJson(Map<String, dynamic>.from(m)))
          .toList(),
      edges: (map['edges'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((m) => WorldEventEdge.fromJson(Map<String, dynamic>.from(m)))
          .toList(),
      characters: (map['characters'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map(
            (m) => WorldCharacterGroup.fromJson(Map<String, dynamic>.from(m)),
          )
          .toList(),
      locations: (map['locations'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((m) => WorldLibraryEntry.fromJson(Map<String, dynamic>.from(m)))
          .toList(),
      factions: (map['factions'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((m) => WorldLibraryEntry.fromJson(Map<String, dynamic>.from(m)))
          .toList(),
      equipments: (map['equipments'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((m) => WorldLibraryEntry.fromJson(Map<String, dynamic>.from(m)))
          .toList(),
      worldTexts: (map['worldTexts'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((m) => WorldTextEntry.fromJson(Map<String, dynamic>.from(m)))
          .toList(),
      worldVariables: snap['worldVariables'] is Map
          ? Map<String, dynamic>.from(snap['worldVariables'] as Map)
          : const <String, dynamic>{},
      storyFlags: snap['storyFlags'] is Map
          ? Map<String, dynamic>.from(snap['storyFlags'] as Map)
          : const <String, dynamic>{},
      dynamicHooks:
          (snap['dynamicHooks'] as List<dynamic>? ?? const <dynamic>[])
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (m) => DynamicHookItem.fromJson(Map<String, dynamic>.from(m)),
              )
              .toList(),
      recentEvents:
          (snap['recentEvents'] as List<dynamic>? ?? const <dynamic>[])
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (m) => RecentEventItem.fromJson(Map<String, dynamic>.from(m)),
              )
              .toList(),
      cast: (snap['cast'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map((m) => CastRoleModel.fromJson(Map<String, dynamic>.from(m)))
          .toList(),
    );
  }
}

@immutable
class WorldlineItem {
  const WorldlineItem({
    required this.id,
    required this.name,
    required this.description,
    required this.active,
  });

  final String id;
  final String name;
  final String description;
  final bool active;

  factory WorldlineItem.fromJson(Map<String, dynamic> json) {
    return WorldlineItem(
      id: (json['id'] as String?) ?? '',
      name: (json['name'] as String?) ?? '',
      description: (json['description'] as String?) ?? '',
      active: json['active'] == true,
    );
  }
}

@immutable
class WorldEventNode {
  const WorldEventNode({
    required this.id,
    required this.title,
    required this.summary,
    required this.earliestTime,
    required this.latestTime,
    required this.actualTime,
    required this.status,
    required this.branch,
    required this.participants,
    required this.locations,
    required this.preconditions,
    required this.worldlines,
    required this.isDynamic,
    required this.isLatestAnchor,
  });

  final String id;
  final String title;
  final String summary;
  final String earliestTime;
  final String latestTime;
  final String? actualTime;
  final String status;
  final String? branch;
  final List<String> participants;
  final List<String> locations;
  final List<String> preconditions;
  final List<String> worldlines;
  final bool isDynamic;
  final bool isLatestAnchor;

  factory WorldEventNode.fromJson(Map<String, dynamic> json) {
    return WorldEventNode(
      id: (json['id'] as String?) ?? '',
      title: (json['title'] as String?) ?? '',
      summary: (json['summary'] as String?) ?? '',
      earliestTime: (json['earliestTime'] as String?) ?? '',
      latestTime: (json['latestTime'] as String?) ?? '',
      actualTime: json['actualTime'] as String?,
      status: (json['status'] as String?) ?? 'upcoming',
      branch: json['branch'] as String?,
      participants:
          (json['participants'] as List<dynamic>? ?? const <dynamic>[])
              .map((e) => e.toString())
              .toList(),
      locations: (json['locations'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      preconditions:
          (json['preconditions'] as List<dynamic>? ?? const <dynamic>[])
              .map((e) => e.toString())
              .toList(),
      worldlines: (json['worldlines'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      isDynamic: json['isDynamic'] == true,
      isLatestAnchor: json['isLatestAnchor'] == true,
    );
  }
}

@immutable
class WorldEventEdge {
  const WorldEventEdge({
    required this.from,
    required this.to,
    required this.kind,
  });

  final String from;
  final String to;
  final String kind;

  factory WorldEventEdge.fromJson(Map<String, dynamic> json) {
    return WorldEventEdge(
      from: (json['from'] as String?) ?? '',
      to: (json['to'] as String?) ?? '',
      kind: (json['kind'] as String?) ?? 'precondition',
    );
  }
}

@immutable
class WorldCharacterProfile {
  const WorldCharacterProfile({
    required this.id,
    required this.isDefault,
    required this.isActive,
    required this.basicInfo,
    required this.impression,
  });

  final String id;
  final bool isDefault;
  final bool isActive;
  final Map<String, dynamic> basicInfo;
  final Map<String, dynamic> impression;

  factory WorldCharacterProfile.fromJson(Map<String, dynamic> json) {
    return WorldCharacterProfile(
      id: (json['id'] as String?) ?? '',
      isDefault: json['isDefault'] == true,
      isActive: json['isActive'] == true,
      basicInfo: json['basicInfo'] is Map
          ? Map<String, dynamic>.from(json['basicInfo'] as Map)
          : const <String, dynamic>{},
      impression: json['impression'] is Map
          ? Map<String, dynamic>.from(json['impression'] as Map)
          : const <String, dynamic>{},
    );
  }
}

@immutable
class WorldCharacterGroup {
  const WorldCharacterGroup({
    required this.id,
    required this.displayName,
    required this.aliases,
    required this.category,
    required this.enabled,
    required this.present,
    required this.alive,
    required this.location,
    required this.currentProfileId,
    required this.profiles,
  });

  final String id;
  final String displayName;
  final List<String> aliases;
  final String category;
  final bool enabled;
  final bool present;
  final String alive;
  final String? location;
  final String? currentProfileId;
  final List<WorldCharacterProfile> profiles;

  factory WorldCharacterGroup.fromJson(Map<String, dynamic> json) {
    return WorldCharacterGroup(
      id: (json['id'] as String?) ?? '',
      displayName: (json['displayName'] as String?) ?? '',
      aliases: (json['aliases'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      category: (json['category'] as String?) ?? '',
      enabled: json['enabled'] == true,
      present: json['present'] == true,
      alive: (json['alive'] as String?) ?? '',
      location: json['location'] as String?,
      currentProfileId: json['currentProfileId'] as String?,
      profiles: (json['profiles'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>()
          .map(
            (m) => WorldCharacterProfile.fromJson(Map<String, dynamic>.from(m)),
          )
          .toList(),
    );
  }
}

@immutable
class WorldLibraryEntry {
  const WorldLibraryEntry({
    required this.id,
    required this.name,
    required this.type,
    required this.parent,
    required this.summary,
  });

  final String id;
  final String name;
  final String type;
  final String? parent;
  final String summary;

  factory WorldLibraryEntry.fromJson(Map<String, dynamic> json) {
    return WorldLibraryEntry(
      id: (json['id'] as String?) ?? '',
      name: (json['name'] as String?) ?? '',
      type: (json['type'] as String?) ?? '',
      parent: json['parent'] as String?,
      summary: (json['summary'] as String?) ?? '',
    );
  }
}

@immutable
class WorldTextEntry {
  const WorldTextEntry({
    required this.file,
    required this.title,
    required this.summary,
  });

  final String file;
  final String title;
  final String summary;

  factory WorldTextEntry.fromJson(Map<String, dynamic> json) {
    return WorldTextEntry(
      file: (json['file'] as String?) ?? '',
      title: (json['title'] as String?) ?? '',
      summary: (json['summary'] as String?) ?? '',
    );
  }
}

@immutable
class CastRoleModel {
  const CastRoleModel({
    required this.id,
    required this.displayName,
    required this.isPlayer,
    required this.present,
    required this.alive,
    required this.profileId,
    required this.location,
    required this.variables,
  });

  final String id;
  final String displayName;
  final bool isPlayer;
  final bool present;
  final String alive;
  final String? profileId;
  final String? location;
  final Map<String, dynamic> variables;

  factory CastRoleModel.fromJson(Map<String, dynamic> json) {
    return CastRoleModel(
      id: (json['id'] as String?) ?? '',
      displayName: (json['displayName'] as String?) ?? '',
      isPlayer: json['isPlayer'] == true,
      present: json['present'] == true,
      alive: (json['alive'] as String?) ?? '',
      profileId: json['profileId'] as String?,
      location: json['location'] as String?,
      variables: json['variables'] is Map
          ? Map<String, dynamic>.from(json['variables'] as Map)
          : const <String, dynamic>{},
    );
  }
}

@immutable
class DynamicHookItem {
  const DynamicHookItem({required this.id, required this.content});

  final String id;
  final String content;

  factory DynamicHookItem.fromJson(Map<String, dynamic> json) {
    final id = (json['伏笔ID'] ?? json['id'] ?? '').toString();
    final content = (json['内容'] ?? json['摘要'] ?? json.toString()).toString();
    return DynamicHookItem(id: id, content: content);
  }
}

@immutable
class RecentEventItem {
  const RecentEventItem({
    required this.id,
    required this.time,
    required this.summary,
  });

  final String id;
  final String time;
  final String summary;

  factory RecentEventItem.fromJson(Map<String, dynamic> json) {
    return RecentEventItem(
      id: (json['id'] ?? '').toString(),
      time: (json['时间'] ?? '').toString(),
      summary: (json['摘要'] ?? '').toString(),
    );
  }
}

/// 外部 .jsonl 合流预览/应用结果。
@immutable
class CanonizeResultModel {
  const CanonizeResultModel({
    required this.ok,
    required this.applied,
    required this.isYggdrasillChat,
    required this.floorCount,
    required this.yggFloorCount,
    required this.turnCount,
    required this.planId,
    required this.patchedFiles,
    required this.warnings,
  });

  final bool ok;
  final bool applied;
  final bool isYggdrasillChat;
  final int floorCount;
  final int yggFloorCount;
  final int turnCount;
  final String? planId;
  final List<String> patchedFiles;
  final List<String> warnings;

  factory CanonizeResultModel.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    return CanonizeResultModel(
      ok: map['ok'] == true,
      applied: map['applied'] == true,
      isYggdrasillChat: map['isYggdrasillChat'] == true,
      floorCount: (map['floorCount'] as num?)?.toInt() ?? 0,
      yggFloorCount: (map['yggFloorCount'] as num?)?.toInt() ?? 0,
      turnCount: (map['turnCount'] as num?)?.toInt() ?? 0,
      planId: map['planID'] as String?,
      patchedFiles:
          (map['patchedFiles'] as List<dynamic>? ?? const <dynamic>[])
              .map((e) => e.toString())
              .toList(),
      warnings: (map['warnings'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
    );
  }
}
