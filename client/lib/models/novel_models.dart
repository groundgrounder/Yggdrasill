import 'dart:convert';

import '../bridge/ygg_bridge.dart';

class NovelAnchorModel {
  const NovelAnchorModel({
    this.worldlineId,
    this.anchorTime,
    this.anchorEventId,
    this.povGroupId,
    this.targetEventId,
    this.sceneOutline = '',
  });

  factory NovelAnchorModel.fromJson(Map<String, dynamic> map) {
    return NovelAnchorModel(
      worldlineId: _optStr(map['worldline_id'] ?? map['worldlineId']),
      anchorTime: _optStr(map['anchor_time'] ?? map['anchorTime']),
      anchorEventId: _optStr(map['anchor_event_id'] ?? map['anchorEventId']),
      povGroupId: _optStr(map['pov_group_id'] ?? map['povGroupId']),
      targetEventId: _optStr(map['target_event_id'] ?? map['targetEventId']),
      sceneOutline: (map['scene_outline'] ?? map['sceneOutline'] ?? '')
          .toString(),
    );
  }

  final String? worldlineId;
  final String? anchorTime;
  final String? anchorEventId;
  final String? povGroupId;
  final String? targetEventId;
  final String sceneOutline;

  Map<String, dynamic> toJson() => <String, dynamic>{
    'worldline_id': worldlineId,
    'anchor_time': anchorTime,
    'anchor_event_id': anchorEventId,
    'pov_group_id': povGroupId,
    'target_event_id': targetEventId,
    'scene_outline': sceneOutline,
  };

  NovelAnchorModel copyWith({
    String? worldlineId,
    bool clearWorldline = false,
    String? anchorTime,
    bool clearAnchorTime = false,
    String? anchorEventId,
    bool clearAnchorEvent = false,
    String? povGroupId,
    bool clearPov = false,
    String? targetEventId,
    bool clearTargetEvent = false,
    String? sceneOutline,
  }) {
    return NovelAnchorModel(
      worldlineId: clearWorldline ? null : (worldlineId ?? this.worldlineId),
      anchorTime: clearAnchorTime ? null : (anchorTime ?? this.anchorTime),
      anchorEventId: clearAnchorEvent
          ? null
          : (anchorEventId ?? this.anchorEventId),
      povGroupId: clearPov ? null : (povGroupId ?? this.povGroupId),
      targetEventId: clearTargetEvent
          ? null
          : (targetEventId ?? this.targetEventId),
      sceneOutline: sceneOutline ?? this.sceneOutline,
    );
  }
}

class NovelChapterMetaModel {
  const NovelChapterMetaModel({
    required this.id,
    required this.title,
    required this.branchId,
    required this.volumeTitle,
    required this.order,
    required this.status,
    required this.anchor,
    this.sourceSaveId,
    this.sourceFromFloor,
    this.sourceToFloor,
    required this.wordCount,
    required this.updatedAt,
  });

  factory NovelChapterMetaModel.fromJson(Map<String, dynamic> map) {
    final rawAnchor = map['anchor'] is Map
        ? Map<String, dynamic>.from(map['anchor'] as Map)
        : const <String, dynamic>{};
    return NovelChapterMetaModel(
      id: (map['id'] ?? '').toString(),
      title: (map['title'] ?? '').toString(),
      branchId: (map['branch_id'] ?? 'main').toString(),
      volumeTitle: (map['volume_title'] ?? '').toString(),
      order: (map['order'] as num?)?.toInt() ?? 1,
      status: (map['status'] ?? 'draft').toString(),
      anchor: NovelAnchorModel.fromJson(rawAnchor),
      sourceSaveId: _optStr(map['source_save_id']),
      sourceFromFloor: (map['source_from_floor'] as num?)?.toInt(),
      sourceToFloor: (map['source_to_floor'] as num?)?.toInt(),
      wordCount: (map['word_count'] as num?)?.toInt() ?? 0,
      updatedAt: (map['updated_at'] ?? '').toString(),
    );
  }

  final String id;
  final String title;
  final String branchId;
  final String volumeTitle;
  final int order;
  final String status;
  final NovelAnchorModel anchor;
  final String? sourceSaveId;
  final int? sourceFromFloor;
  final int? sourceToFloor;
  final int wordCount;
  final String updatedAt;
}

class NovelWhatIfBranchModel {
  static const String excludedEventValue = '未发生';

  const NovelWhatIfBranchModel({
    required this.id,
    required this.title,
    this.baseWorldlineId,
    this.baseAnchorTime,
    this.baseAnchorEventId,
    required this.premise,
    required this.historyChoices,
    required this.createdAt,
    required this.updatedAt,
  });

  factory NovelWhatIfBranchModel.fromJson(Map<String, dynamic> map) {
    final rawChoices = map['history_choices'] is Map
        ? Map<String, dynamic>.from(map['history_choices'] as Map)
        : const <String, dynamic>{};
    return NovelWhatIfBranchModel(
      id: (map['id'] ?? '').toString(),
      title: (map['title'] ?? '').toString(),
      baseWorldlineId: _optStr(map['base_worldline_id']),
      baseAnchorTime: _optStr(map['base_anchor_time']),
      baseAnchorEventId: _optStr(map['base_anchor_event_id']),
      premise: (map['premise'] ?? '').toString(),
      historyChoices: rawChoices.map(
        (String k, dynamic v) => MapEntry<String, String>(k, v.toString()),
      ),
      createdAt: (map['created_at'] ?? '').toString(),
      updatedAt: (map['updated_at'] ?? '').toString(),
    );
  }

  final String id;
  final String title;
  final String? baseWorldlineId;
  final String? baseAnchorTime;
  final String? baseAnchorEventId;
  final String premise;
  final Map<String, String> historyChoices;
  final String createdAt;
  final String updatedAt;
}

class NovelWorkspaceModel {
  const NovelWorkspaceModel({
    required this.worldId,
    required this.worldTitle,
    required this.bookTitle,
    required this.authorNote,
    required this.defaultStyle,
    required this.chapters,
    required this.branches,
    this.activeChapterId,
    required this.activeContent,
    this.createdBranchId,
  });

  factory NovelWorkspaceModel.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final manifest = map['manifest'] is Map
        ? Map<String, dynamic>.from(map['manifest'] as Map)
        : const <String, dynamic>{};
    final rawChapters = (manifest['chapters'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map<dynamic, dynamic>>()
        .map((m) => NovelChapterMetaModel.fromJson(Map<String, dynamic>.from(m)))
        .toList();
    final rawBranches = (map['branches'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map<dynamic, dynamic>>()
        .map(
          (m) => NovelWhatIfBranchModel.fromJson(Map<String, dynamic>.from(m)),
        )
        .toList();

    return NovelWorkspaceModel(
      worldId: (map['world_id'] ?? '').toString(),
      worldTitle: (map['world_title'] ?? '').toString(),
      bookTitle: (manifest['book_title'] ?? map['world_title'] ?? '').toString(),
      authorNote: (manifest['author_note'] ?? '').toString(),
      defaultStyle: (manifest['default_style'] ?? '').toString(),
      chapters: rawChapters,
      branches: rawBranches,
      activeChapterId: _optStr(map['active_chapter_id']),
      activeContent: (map['active_content'] ?? '').toString(),
      createdBranchId: _optStr(map['created_branch_id']),
    );
  }

  final String worldId;
  final String worldTitle;
  final String bookTitle;
  final String authorNote;
  final String defaultStyle;
  final List<NovelChapterMetaModel> chapters;
  final List<NovelWhatIfBranchModel> branches;
  final String? activeChapterId;
  final String activeContent;
  final String? createdBranchId;

  NovelChapterMetaModel? chapterById(String? id) {
    if (id == null) return null;
    for (final c in chapters) {
      if (c.id == id) return c;
    }
    return null;
  }

  NovelWhatIfBranchModel? branchById(String id) {
    for (final b in branches) {
      if (b.id == id) return b;
    }
    return null;
  }

  List<NovelChapterMetaModel> chaptersForBranch(String branchId) {
    final list = chapters.where((c) => c.branchId == branchId).toList();
    list.sort((a, b) => a.order.compareTo(b.order));
    return list;
  }
}

class NovelVisibleCharacter {
  const NovelVisibleCharacter({
    required this.id,
    required this.displayName,
    this.location,
    required this.alive,
    required this.isPov,
    required this.summary,
  });

  factory NovelVisibleCharacter.fromJson(Map<String, dynamic> map) {
    return NovelVisibleCharacter(
      id: (map['id'] ?? '').toString(),
      displayName: (map['displayName'] ?? map['id'] ?? '').toString(),
      location: _optStr(map['location']),
      alive: (map['alive'] ?? '').toString(),
      isPov: map['isPov'] == true,
      summary: (map['summary'] ?? '').toString(),
    );
  }

  final String id;
  final String displayName;
  final String? location;
  final String alive;
  final bool isPov;
  final String summary;
}

class NovelVisibleEvent {
  const NovelVisibleEvent({
    required this.id,
    required this.title,
    required this.time,
    required this.summary,
    required this.participants,
    required this.povParticipated,
  });

  factory NovelVisibleEvent.fromJson(Map<String, dynamic> map) {
    return NovelVisibleEvent(
      id: (map['id'] ?? '').toString(),
      title: (map['title'] ?? map['id'] ?? '').toString(),
      time: (map['time'] ?? '').toString(),
      summary: (map['summary'] ?? '').toString(),
      participants: (map['participants'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      povParticipated: map['povParticipated'] == true,
    );
  }

  final String id;
  final String title;
  final String time;
  final String summary;
  final List<String> participants;
  final bool povParticipated;
}

class NovelPovContextModel {
  const NovelPovContextModel({
    required this.worldline,
    required this.anchorTime,
    required this.povMode,
    required this.povDisplayName,
    this.povGroupId,
    required this.whatIfPremise,
    required this.excludedFutureEventCount,
    required this.characters,
    required this.occurredEvents,
    required this.messages,
  });

  factory NovelPovContextModel.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final facts = map['visibleFacts'] is Map
        ? Map<String, dynamic>.from(map['visibleFacts'] as Map)
        : const <String, dynamic>{};
    final anchor = map['anchor'] is Map
        ? Map<String, dynamic>.from(map['anchor'] as Map)
        : const <String, dynamic>{};
    final chars = (facts['characters'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map<dynamic, dynamic>>()
        .map((m) => NovelVisibleCharacter.fromJson(Map<String, dynamic>.from(m)))
        .toList();
    final events = (facts['occurredEvents'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map<dynamic, dynamic>>()
        .map((m) => NovelVisibleEvent.fromJson(Map<String, dynamic>.from(m)))
        .toList();
    final msgs = (map['messages'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map<dynamic, dynamic>>()
        .map(
          (m) => LlmMessage(
            role: (m['role'] ?? 'user').toString(),
            content: (m['content'] ?? '').toString(),
          ),
        )
        .toList();

    return NovelPovContextModel(
      worldline: (facts['worldline'] ?? '').toString(),
      anchorTime: (facts['currentTime'] ?? anchor['anchorTime'] ?? '').toString(),
      povMode: (facts['povMode'] ?? 'omniscient').toString(),
      povDisplayName: (facts['povDisplayName'] ?? anchor['povDisplayName'] ?? '')
          .toString(),
      povGroupId: _optStr(anchor['povGroupId']),
      whatIfPremise: (facts['whatIfPremise'] ?? '').toString(),
      excludedFutureEventCount:
          (map['excludedFutureEventCount'] as num?)?.toInt() ?? 0,
      characters: chars,
      occurredEvents: events,
      messages: msgs,
    );
  }

  final String worldline;
  final String anchorTime;
  final String povMode;
  final String povDisplayName;
  final String? povGroupId;
  final String whatIfPremise;
  final int excludedFutureEventCount;
  final List<NovelVisibleCharacter> characters;
  final List<NovelVisibleEvent> occurredEvents;
  final List<LlmMessage> messages;
}

class NovelConsistencyIssueModel {
  const NovelConsistencyIssueModel({
    required this.id,
    required this.source,
    required this.severity,
    required this.category,
    required this.title,
    required this.excerpt,
    required this.evidence,
    required this.suggestion,
  });

  factory NovelConsistencyIssueModel.fromJson(
    Map<String, dynamic> map, {
    String defaultSource = 'deterministic',
  }) {
    return NovelConsistencyIssueModel(
      id: (map['id'] ?? '').toString(),
      source: (map['source'] ?? defaultSource).toString(),
      severity: (map['severity'] ?? 'warning').toString(),
      category: (map['category'] ?? '').toString(),
      title: (map['title'] ?? '').toString(),
      excerpt: (map['excerpt'] ?? '').toString(),
      evidence: (map['evidence'] ?? map['explanation'] ?? '').toString(),
      suggestion: (map['suggestion'] ?? '').toString(),
    );
  }

  final String id;
  final String source;
  final String severity; // error | warning | info
  final String category;
  final String title;
  final String excerpt;
  final String evidence;
  final String suggestion;
}

class NovelConsistencyReportModel {
  const NovelConsistencyReportModel({
    required this.anchorTime,
    this.worldlineId,
    this.povGroupId,
    required this.deterministicIssues,
    required this.checkedFutureEvents,
    required this.checkedCharacters,
    required this.deepCheckMessages,
    required this.deepCheckSchemaJson,
  });

  factory NovelConsistencyReportModel.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final stats = map['stats'] is Map
        ? Map<String, dynamic>.from(map['stats'] as Map)
        : const <String, dynamic>{};
    final issues =
        (map['deterministicIssues'] as List<dynamic>? ?? const <dynamic>[])
            .whereType<Map<dynamic, dynamic>>()
            .map(
              (m) => NovelConsistencyIssueModel.fromJson(
                Map<String, dynamic>.from(m),
              ),
            )
            .toList();
    final msgs = (map['deepCheckMessages'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map<dynamic, dynamic>>()
        .map(
          (m) => LlmMessage(
            role: (m['role'] ?? 'user').toString(),
            content: (m['content'] ?? '').toString(),
          ),
        )
        .toList();
    final schema = map['deepCheckSchema'];

    return NovelConsistencyReportModel(
      anchorTime: (map['anchorTime'] ?? '').toString(),
      worldlineId: _optStr(map['worldlineId']),
      povGroupId: _optStr(map['povGroupId']),
      deterministicIssues: issues,
      checkedFutureEvents:
          (stats['checkedFutureEvents'] as num?)?.toInt() ?? 0,
      checkedCharacters: (stats['checkedCharacters'] as num?)?.toInt() ?? 0,
      deepCheckMessages: msgs,
      deepCheckSchemaJson: schema == null ? '' : jsonEncode(schema),
    );
  }

  final String anchorTime;
  final String? worldlineId;
  final String? povGroupId;
  final List<NovelConsistencyIssueModel> deterministicIssues;
  final int checkedFutureEvents;
  final int checkedCharacters;
  final List<LlmMessage> deepCheckMessages;
  final String deepCheckSchemaJson;
}

class NovelAdaptSectionPlan {
  const NovelAdaptSectionPlan({
    required this.index,
    required this.title,
    required this.fromFloor,
    required this.toFloor,
    required this.floorCount,
    required this.anchorTime,
    required this.anchorLocation,
    required this.summary,
    required this.charCount,
  });

  factory NovelAdaptSectionPlan.fromJson(Map<String, dynamic> map) {
    return NovelAdaptSectionPlan(
      index: (map['index'] as num?)?.toInt() ?? 0,
      title: (map['title'] ?? '').toString(),
      fromFloor: (map['fromFloor'] as num?)?.toInt() ?? 0,
      toFloor: (map['toFloor'] as num?)?.toInt() ?? 0,
      floorCount: (map['floorCount'] as num?)?.toInt() ?? 0,
      anchorTime: (map['anchorTime'] ?? '').toString(),
      anchorLocation: (map['anchorLocation'] ?? '').toString(),
      summary: (map['summary'] ?? '').toString(),
      charCount: (map['charCount'] as num?)?.toInt() ?? 0,
    );
  }

  final int index;
  final String title;
  final int fromFloor;
  final int toFloor;
  final int floorCount;
  final String anchorTime;
  final String anchorLocation;
  final String summary;
  final int charCount;
}

class NovelPlayAdaptPlanModel {
  const NovelPlayAdaptPlanModel({
    required this.totalFloors,
    required this.minFloor,
    required this.maxFloor,
    required this.plan,
    required this.selectedSection,
    required this.messages,
  });

  factory NovelPlayAdaptPlanModel.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final avail = map['availableRange'] is Map
        ? Map<String, dynamic>.from(map['availableRange'] as Map)
        : const <String, dynamic>{};
    final plan = (map['plan'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map<dynamic, dynamic>>()
        .map(
          (m) => NovelAdaptSectionPlan.fromJson(Map<String, dynamic>.from(m)),
        )
        .toList();
    final selected = map['selectedSection'] is Map
        ? NovelAdaptSectionPlan.fromJson(
            Map<String, dynamic>.from(map['selectedSection'] as Map),
          )
        : (plan.isNotEmpty
              ? plan.first
              : const NovelAdaptSectionPlan(
                  index: 0,
                  title: '',
                  fromFloor: 0,
                  toFloor: 0,
                  floorCount: 0,
                  anchorTime: '',
                  anchorLocation: '',
                  summary: '',
                  charCount: 0,
                ));
    final msgs = (map['messages'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map<dynamic, dynamic>>()
        .map(
          (m) => LlmMessage(
            role: (m['role'] ?? 'user').toString(),
            content: (m['content'] ?? '').toString(),
          ),
        )
        .toList();

    return NovelPlayAdaptPlanModel(
      totalFloors: (map['totalFloors'] as num?)?.toInt() ?? 0,
      minFloor: (avail['minFloor'] as num?)?.toInt() ?? 0,
      maxFloor: (avail['maxFloor'] as num?)?.toInt() ?? 0,
      plan: plan,
      selectedSection: selected,
      messages: msgs,
    );
  }

  final int totalFloors;
  final int minFloor;
  final int maxFloor;
  final List<NovelAdaptSectionPlan> plan;
  final NovelAdaptSectionPlan selectedSection;
  final List<LlmMessage> messages;
}

String? _optStr(dynamic raw) {
  if (raw == null) return null;
  final s = raw.toString().trim();
  return s.isEmpty ? null : s;
}
