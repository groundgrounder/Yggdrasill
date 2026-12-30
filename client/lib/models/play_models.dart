import 'dart:convert';

import 'package:flutter/foundation.dart';

/// 构造后台模型的重试输入，避免把诊断中的凭据送回模型。
String buildBookkeeperRepairPrompt(
  String baseUserPrompt, {
  required String lastOutput,
  required String errorMessage,
}) {
  const outputLimit = 2000;
  final output = _redactBookkeeperCredentials(lastOutput);
  final excerpt = output.length > outputLimit
      ? output.substring(0, outputLimit)
      : output;
  final error = _redactBookkeeperCredentials(errorMessage);
  return '''$baseUserPrompt

## 上一次填写的问题，请改正
上一次输出（节选）：
$excerpt

提交报错：
$error

请严格按系统提示的 JSON Schema 修正上述问题，保留已经合理的变化，仅输出一个合法的完整 JSON 对象。''';
}

String _redactBookkeeperCredentials(String value) {
  final credentials = RegExp(
    r'''(\bBearer\s+|\b(?:api[-_ ]?key|(?:access[-_])?token)["']?\s*[=:]\s*["']?)[^\s"',;&}\]]+|\bsk-[\w-]+''',
    caseSensitive: false,
  );
  return value.replaceAllMapped(
    credentials,
    (match) => '${match.group(1) ?? ''}[REDACTED]',
  );
}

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
    this.autoApproved = false,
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
  final bool autoApproved;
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
      autoApproved: json['auto_approved'] == true,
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

/// 当前扮演玩家身份摘要（扮演世界书角色 / 自建角色）。
@immutable
class PlayerIdentityModel {
  const PlayerIdentityModel({
    this.mode = 'custom',
    this.roleId,
    this.displayName = '',
    this.bio,
    this.appearance,
    this.configured = false,
  });

  final String mode; // 'roleplay' | 'custom'
  final String? roleId;
  final String displayName;
  final String? bio;
  final String? appearance;
  final bool configured;

  bool get isRoleplay => mode == 'roleplay';

  factory PlayerIdentityModel.fromJson(Map<String, dynamic> json) {
    return PlayerIdentityModel(
      mode: (json['mode'] as String?) ?? 'custom',
      roleId: json['role_id'] as String?,
      displayName: (json['display_name'] as String?) ?? '',
      bio: json['bio'] as String?,
      appearance: json['appearance'] as String?,
      configured: json['configured'] == true,
    );
  }

  factory PlayerIdentityModel.fromState(Map<String, dynamic> state) {
    final opening = state['开局'] is Map
        ? Map<String, dynamic>.from(state['开局'] as Map)
        : const <String, dynamic>{};
    final player = opening['玩家'] is Map
        ? Map<String, dynamic>.from(opening['玩家'] as Map)
        : const <String, dynamic>{};
    final rawMode = (player['模式'] as String?) ?? '自建';
    if (rawMode == '扮演') {
      final rid = (player['扮演角色组'] as String?)?.trim() ?? '';
      return PlayerIdentityModel(
        mode: 'roleplay',
        roleId: rid.isEmpty ? null : rid,
        displayName: rid,
        configured: rid.isNotEmpty,
      );
    }
    final archive = player['档案'] is Map
        ? Map<String, dynamic>.from(player['档案'] as Map)
        : const <String, dynamic>{};
    final name = (archive['姓名'] as String?)?.trim() ?? '';
    final bio = (archive['出身'] as String?)?.trim();
    final body = archive['稳定体貌'] is Map
        ? Map<String, dynamic>.from(archive['稳定体貌'] as Map)
        : const <String, dynamic>{};
    final appearance = (body['体型'] as String?)?.trim();
    return PlayerIdentityModel(
      mode: 'custom',
      displayName: name,
      bio: (bio != null && bio.isNotEmpty) ? bio : null,
      appearance: (appearance != null && appearance.isNotEmpty)
          ? appearance
          : null,
      configured:
          name.isNotEmpty ||
          (bio != null && bio.isNotEmpty) ||
          (appearance != null && appearance.isNotEmpty),
    );
  }
}

/// 扮演文风、人称与单轮篇幅偏好。
@immutable
class PlayStylePrefsModel {
  const PlayStylePrefsModel({
    this.mode = 'inherit',
    this.preset = '',
    this.custom = '',
    this.pov = '',
    this.length = '',
  });

  final String mode; // inherit | off | custom
  final String preset;
  final String custom;
  final String pov;
  final String length;

  factory PlayStylePrefsModel.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const PlayStylePrefsModel();
    return PlayStylePrefsModel(
      mode: ((json['mode'] as String?) ?? 'inherit').trim(),
      preset: ((json['preset'] as String?) ?? '').trim(),
      custom: ((json['custom'] as String?) ?? '').trim(),
      pov: ((json['pov'] as String?) ?? '').trim(),
      length: ((json['length'] as String?) ?? '').trim(),
    );
  }

  Map<String, dynamic> toJson() => <String, dynamic>{
    'mode': mode,
    'preset': preset,
    'custom': custom,
    'pov': pov,
    'length': length,
  };

  PlayStylePrefsModel copyWith({
    String? mode,
    String? preset,
    String? custom,
    String? pov,
    String? length,
  }) {
    return PlayStylePrefsModel(
      mode: mode ?? this.mode,
      preset: preset ?? this.preset,
      custom: custom ?? this.custom,
      pov: pov ?? this.pov,
      length: length ?? this.length,
    );
  }
}

/// 扮演旁白角色偏好（预设或内联四字段）。
@immutable
class PlayNarratorPersonaModel {
  const PlayNarratorPersonaModel({
    this.enabled = false,
    this.preset = '',
    this.name = '',
    this.role = '',
    this.traits = '',
    this.voice = '',
  });

  final bool enabled;
  final String preset;
  final String name;
  final String role;
  final String traits;
  final String voice;

  factory PlayNarratorPersonaModel.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const PlayNarratorPersonaModel();
    return PlayNarratorPersonaModel(
      enabled: json['enabled'] == true,
      preset: ((json['preset'] as String?) ?? '').trim(),
      name: ((json['name'] as String?) ?? '').trim(),
      role: ((json['role'] as String?) ?? '').trim(),
      traits: ((json['traits'] as String?) ?? '').trim(),
      voice: ((json['voice'] as String?) ?? '').trim(),
    );
  }

  Map<String, dynamic> toJson() => <String, dynamic>{
    'enabled': enabled,
    'preset': preset,
    'name': name,
    'role': role,
    'traits': traits,
    'voice': voice,
  };

  PlayNarratorPersonaModel copyWith({
    bool? enabled,
    String? preset,
    String? name,
    String? role,
    String? traits,
    String? voice,
  }) {
    return PlayNarratorPersonaModel(
      enabled: enabled ?? this.enabled,
      preset: preset ?? this.preset,
      name: name ?? this.name,
      role: role ?? this.role,
      traits: traits ?? this.traits,
      voice: voice ?? this.voice,
    );
  }
}

/// 存档级扮演偏好完整结构（与 `core/play/preferences.mjs` 保持严格一致）。
@immutable
class PlayPreferencesModel {
  const PlayPreferencesModel({
    this.textNorms = 'inherit',
    this.textNormsCustom = '',
    this.turnOptions = true,
    this.turnOptionsMode = 'text',
    this.style = const PlayStylePrefsModel(),
    this.narratorPersona = const PlayNarratorPersonaModel(),
  });

  final String textNorms; // inherit | off | builtin | <preset>
  final String textNormsCustom;
  final bool turnOptions;
  final String turnOptionsMode; // text | native
  final PlayStylePrefsModel style;
  final PlayNarratorPersonaModel narratorPersona;

  factory PlayPreferencesModel.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const PlayPreferencesModel();
    final tn = ((json['textNorms'] as String?) ?? 'inherit').trim();
    return PlayPreferencesModel(
      textNorms: tn.isEmpty ? 'inherit' : tn,
      textNormsCustom: ((json['textNormsCustom'] as String?) ?? '').trim(),
      turnOptions: json['turnOptions'] is bool
          ? json['turnOptions'] as bool
          : true,
      turnOptionsMode: ((json['turnOptionsMode'] as String?) ?? 'text').trim(),
      style: json['style'] is Map
          ? PlayStylePrefsModel.fromJson(
              Map<String, dynamic>.from(json['style'] as Map),
            )
          : const PlayStylePrefsModel(),
      narratorPersona: json['narratorPersona'] is Map
          ? PlayNarratorPersonaModel.fromJson(
              Map<String, dynamic>.from(json['narratorPersona'] as Map),
            )
          : const PlayNarratorPersonaModel(),
    );
  }

  Map<String, dynamic> toJson() => <String, dynamic>{
    'textNorms': textNorms,
    'textNormsCustom': textNormsCustom,
    'turnOptions': turnOptions,
    'turnOptionsMode': turnOptionsMode,
    'style': style.toJson(),
    'narratorPersona': narratorPersona.toJson(),
  };

  PlayPreferencesModel copyWith({
    String? textNorms,
    String? textNormsCustom,
    bool? turnOptions,
    String? turnOptionsMode,
    PlayStylePrefsModel? style,
    PlayNarratorPersonaModel? narratorPersona,
  }) {
    return PlayPreferencesModel(
      textNorms: textNorms ?? this.textNorms,
      textNormsCustom: textNormsCustom ?? this.textNormsCustom,
      turnOptions: turnOptions ?? this.turnOptions,
      turnOptionsMode: turnOptionsMode ?? this.turnOptionsMode,
      style: style ?? this.style,
      narratorPersona: narratorPersona ?? this.narratorPersona,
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
    this.playerIdentity = const PlayerIdentityModel(),
    this.openingPlanId,
    this.preferences = const PlayPreferencesModel(),
    this.living = true,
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
  final PlayerIdentityModel playerIdentity;
  final String? openingPlanId;
  final PlayPreferencesModel preferences;
  final bool living;

  factory WorldSessionBundle.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final meta = Map<String, dynamic>.from(map['meta'] as Map);
    final save = Map<String, dynamic>.from(map['save'] as Map);
    final rawFloors = save['floors'] as List<dynamic>? ?? const <dynamic>[];
    final rawInbox =
        save['growth_inbox'] as List<dynamic>? ?? const <dynamic>[];
    final rawSaves = map['saves'] as List<dynamic>? ?? const <dynamic>[];
    final saveState = save['state'] is Map
        ? Map<String, dynamic>.from(save['state'] as Map)
        : const <String, dynamic>{};
    final identity = map['player_identity'] is Map
        ? PlayerIdentityModel.fromJson(
            Map<String, dynamic>.from(map['player_identity'] as Map),
          )
        : PlayerIdentityModel.fromState(saveState);
    final opening = saveState['开局'] is Map
        ? Map<String, dynamic>.from(saveState['开局'] as Map)
        : const <String, dynamic>{};
    final planId =
        (map['opening_plan_id'] as String?) ?? (opening['方案'] as String?);
    final saveSession = save['session'] is Map
        ? Map<String, dynamic>.from(save['session'] as Map)
        : const <String, dynamic>{};
    final rawPrefs = map['preferences'] is Map
        ? Map<String, dynamic>.from(map['preferences'] as Map)
        : (saveSession['preferences'] is Map
              ? Map<String, dynamic>.from(saveSession['preferences'] as Map)
              : null);
    final livingVal = map['living'] is bool
        ? map['living'] as bool
        : (saveSession['living'] is bool
              ? saveSession['living'] as bool
              : true);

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
      playerIdentity: identity,
      openingPlanId: planId,
      preferences: PlayPreferencesModel.fromJson(rawPrefs),
      living: livingVal,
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

String? _extractDefaultRoleId(dynamic defaultPlayer) {
  if (defaultPlayer is Map && defaultPlayer['模式'] == '扮演') {
    final roleId = (defaultPlayer['扮演角色组'] as String?)?.trim();
    if (roleId != null && roleId.isNotEmpty) return roleId;
  }
  return null;
}

/// 世界书声明的开局方案条目。
@immutable
class OpeningPlanItem {
  const OpeningPlanItem({
    required this.id,
    required this.title,
    required this.summary,
    this.worldline,
    this.startTime = '',
    this.greeting = '',
    this.isDefault = false,
    this.defaultRoleId,
  });

  final String id;
  final String title;
  final String summary;
  final String? worldline;
  final String startTime;
  final String greeting;
  final bool isDefault;
  final String? defaultRoleId;

  factory OpeningPlanItem.fromJson(Map<String, dynamic> json) {
    return OpeningPlanItem(
      id: (json['id'] as String?) ?? '',
      title: (json['title'] as String?) ?? (json['id'] as String?) ?? '',
      summary: (json['summary'] as String?) ?? '',
      worldline: json['worldline'] as String?,
      startTime: (json['startTime'] as String?) ?? '',
      greeting: (json['greeting'] as String?) ?? '',
      isDefault: json['isDefault'] == true,
      defaultRoleId: _extractDefaultRoleId(json['defaultPlayer']),
    );
  }
}

/// 只读世界图谱（事件树 + 角色分期档案 + 世界设定 + 当前状态快照 + 开局方案）。
@immutable
class WorldGraphModel {
  const WorldGraphModel({
    required this.currentTime,
    required this.currentLocationChain,
    required this.currentScene,
    required this.receipt,
    required this.worldline,
    required this.worldlines,
    this.defaultRoleId,
    this.defaultGreeting = '',
    this.openingPlans = const <OpeningPlanItem>[],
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
  final String? defaultRoleId;
  final String defaultGreeting;
  final List<OpeningPlanItem> openingPlans;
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
      defaultRoleId: _extractDefaultRoleId(map['defaultPlayer']),
      defaultGreeting: ((map['defaultGreeting'] as String?) ?? '').trim(),
      openingPlans:
          (map['openingPlans'] as List<dynamic>? ?? const <dynamic>[])
              .whereType<Map<dynamic, dynamic>>()
              .map(
                (m) => OpeningPlanItem.fromJson(Map<String, dynamic>.from(m)),
              )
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

  /// 是否属于默认「主角」分类（数据层协议常量判断，避免 UI 层出现中文字面量）。
  bool get isProtagonistCategory => category.trim() == '主角';

  /// 提取角色简要档案摘要（优先当前/默认分期的核心身份与出身，供选角弹窗展示）。
  String get briefSummary {
    if (profiles.isEmpty) return '';
    final prof =
        profiles.where((p) => p.isActive).firstOrNull ??
        profiles.where((p) => p.isDefault).firstOrNull ??
        profiles.first;
    final parts = <String>[];
    final coreIdentity = prof.impression['核心身份'];
    if (coreIdentity is List && coreIdentity.isNotEmpty) {
      parts.add(coreIdentity.take(2).map((e) => e.toString().trim()).where((s) => s.isNotEmpty).join(' / '));
    } else if (coreIdentity is String && coreIdentity.trim().isNotEmpty) {
      parts.add(coreIdentity.trim());
    }
    final origin = prof.basicInfo['出身'];
    if (origin is String && origin.trim().isNotEmpty) {
      parts.add(origin.trim());
    }
    if (parts.isEmpty) {
      final titles = prof.basicInfo['称号'];
      if (titles is List && titles.isNotEmpty) {
        parts.add(titles.take(2).map((e) => e.toString().trim()).where((s) => s.isNotEmpty).join(' / '));
      }
    }
    return parts.join(' · ');
  }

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
