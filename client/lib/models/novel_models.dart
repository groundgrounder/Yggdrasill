import 'dart:async';
import 'dart:convert';

import '../bridge/ygg_bridge.dart';

String? extractBalancedJsonObject(String raw) {
  final text = raw
      .replaceAll(RegExp(r'<think>[\s\S]*?</think>', caseSensitive: false), '')
      .trim()
      .replaceFirstMapped(
        RegExp(
          r'^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$',
          caseSensitive: false,
        ),
        (match) => match.group(1)!,
      );
  try {
    return jsonDecode(text) is Map<String, dynamic> ? text : null;
  } on FormatException {
    // The model may have wrapped the object in prose or a Markdown block.
  }
  // Leave nested objects inside a truncated outer object unparsed.
  var depth = 0;
  var start = 0;
  var quoted = false;
  var escaped = false;
  for (var i = 0; i < text.length; i++) {
    final char = text.codeUnitAt(i);
    if (quoted) {
      if (escaped) {
        escaped = false;
      } else if (char == 0x5c) {
        escaped = true;
      } else if (char == 0x22) {
        quoted = false;
      }
    } else if (char == 0x22 && depth > 0) {
      quoted = true;
    } else if (char == 0x7b) {
      if (depth == 0) start = i;
      depth++;
    } else if (char == 0x7d && depth > 0) {
      depth--;
      if (depth == 0) {
        final candidate = text.substring(start, i + 1);
        try {
          if (jsonDecode(candidate) is Map<String, dynamic>) return candidate;
        } on FormatException {
          // Continue with the next top-level object.
        }
      }
    }
  }
  return null;
}

List<LlmMessage> buildNovelSyncRepairPrompt({
  required List<LlmMessage> baseMessages,
  required String invalidOutput,
  required String errorDetail,
  required bool truncated,
}) => _buildNovelJsonRepairPrompt(
  baseMessages,
  invalidOutput,
  errorDetail,
  truncated,
  '保留已符合规则的提案，按同步设定的 JSON Schema 修正。',
);

List<LlmMessage> buildNovelDeepCheckRepairPrompt({
  required List<LlmMessage> baseMessages,
  required String invalidOutput,
  required String errorDetail,
  required bool truncated,
}) => _buildNovelJsonRepairPrompt(
  baseMessages,
  invalidOutput,
  errorDetail,
  truncated,
  '保留已完成的校对结论，按深度校对的 JSON Schema 修正。',
);

List<LlmMessage> _buildNovelJsonRepairPrompt(
  List<LlmMessage> baseMessages,
  String invalidOutput,
  String errorDetail,
  bool truncated,
  String instruction,
) {
  final excerpt = String.fromCharCodes(invalidOutput.runes.take(2000));
  final detail = String.fromCharCodes(errorDetail.runes.take(1000));
  final reason = truncated ? '上次输出达到长度上限。请缩短描述和列表。' : detail;
  return [
    ...baseMessages,
    LlmMessage(
      role: 'user',
      content:
          '请修正上一次输出。$reason\n\n上次输出节选：\n$excerpt\n\n'
          '$instruction 只输出一个简明完整的 JSON 对象，不要输出解释或 Markdown 围栏。',
    ),
  ];
}

class NovelJsonResponseStream {
  NovelJsonResponseStream(this._gateway, LlmStreamRequest request)
    : requestId = request.requestId {
    _subscription = _gateway
        .llmStreamChat(request)
        .listen(
          (event) {
            if (_completed.isCompleted) return;
            if (event.finishReason == 'length') _truncated = true;
            switch (event.kind) {
              case LlmStreamEventKind.delta:
                _buffer.write(event.delta);
              case LlmStreamEventKind.reasoningDelta:
                break;
              case LlmStreamEventKind.error:
                _completed.completeError(
                  event.error ?? StateError('LLM Error'),
                );
              case LlmStreamEventKind.done:
              case LlmStreamEventKind.cancelled:
                _completed.complete();
            }
          },
          onError: (Object error, StackTrace stack) {
            if (!_completed.isCompleted) _completed.completeError(error, stack);
          },
          onDone: () {
            if (!_completed.isCompleted) _completed.complete();
          },
        );
  }

  final YggEngineGateway _gateway;
  final String requestId;
  final _buffer = StringBuffer();
  final _completed = Completer<void>();
  late final StreamSubscription<LlmStreamEvent> _subscription;
  bool _truncated = false;
  Future<void>? _closing;

  Future<({String raw, bool truncated})> read() async {
    try {
      await _completed.future;
      return (raw: _buffer.toString(), truncated: _truncated);
    } finally {
      await cancel();
    }
  }

  Future<void> cancel() => _closing ??= _close();

  Future<void> _close() async {
    if (!_completed.isCompleted) _completed.complete();
    await Future.wait<void>([
      _subscription.cancel().catchError((Object _) {}),
      _gateway
          .llmCancelStream(requestId)
          .then<void>((_) {})
          .catchError((Object _) {}),
    ]);
  }
}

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
    this.filePath = '',
    required this.title,
    required this.branchId,
    required this.volumeTitle,
    required this.order,
    required this.status,
    this.accounted = false,
    this.isMultiScene = false,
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
    final id = (map['id'] ?? '').toString();
    return NovelChapterMetaModel(
      id: id,
      filePath: (map['file_path'] ?? (id.isEmpty ? '' : 'novel/$id')).toString(),
      title: (map['title'] ?? '').toString(),
      branchId: (map['branch_id'] ?? 'main').toString(),
      volumeTitle: (map['volume_title'] ?? '').toString(),
      order: (map['order'] as num?)?.toInt() ?? 1,
      status: (map['status'] ?? 'draft').toString(),
      accounted: map['accounted'] == true,
      isMultiScene: map['is_multi_scene'] == true,
      anchor: NovelAnchorModel.fromJson(rawAnchor),
      sourceSaveId: _optStr(map['source_save_id']),
      sourceFromFloor: (map['source_from_floor'] as num?)?.toInt(),
      sourceToFloor: (map['source_to_floor'] as num?)?.toInt(),
      wordCount: (map['word_count'] as num?)?.toInt() ?? 0,
      updatedAt: (map['updated_at'] ?? '').toString(),
    );
  }

  final String id;
  final String filePath;
  final String title;
  final String branchId;
  final String volumeTitle;
  final int order;
  final String status;
  final bool accounted;
  final bool isMultiScene;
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
    this.textNorms = '跟随作品默认',
    this.stylePreset = '跟随作品默认',
    this.effectiveNorms,
    required this.historyChoices,
    required this.createdAt,
    required this.updatedAt,
  });

  factory NovelWhatIfBranchModel.fromJson(Map<String, dynamic> map) {
    final rawChoices = map['history_choices'] is Map
        ? Map<String, dynamic>.from(map['history_choices'] as Map)
        : const <String, dynamic>{};
    final tn = (map['text_norms'] ?? '跟随作品默认').toString().trim();
    final sp = (map['style_preset'] ?? '跟随作品默认').toString().trim();
    return NovelWhatIfBranchModel(
      id: (map['id'] ?? '').toString(),
      title: (map['title'] ?? '').toString(),
      baseWorldlineId: _optStr(map['base_worldline_id']),
      baseAnchorTime: _optStr(map['base_anchor_time']),
      baseAnchorEventId: _optStr(map['base_anchor_event_id']),
      premise: (map['premise'] ?? '').toString(),
      textNorms: tn.isEmpty ? '跟随作品默认' : tn,
      stylePreset: sp.isEmpty ? '跟随作品默认' : sp,
      effectiveNorms: map['effective_norms'] is Map
          ? Map<String, dynamic>.from(map['effective_norms'] as Map)
          : null,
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
  final String textNorms;
  final String stylePreset;
  final Map<String, dynamic>? effectiveNorms;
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
    this.textNorms = '跟随作品默认',
    this.stylePreset = '跟随作品默认',
    this.effectiveNorms,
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
    final tn = (manifest['text_norms'] ?? '跟随作品默认').toString().trim();
    final sp = (manifest['style_preset'] ?? '跟随作品默认').toString().trim();

    return NovelWorkspaceModel(
      worldId: (map['world_id'] ?? '').toString(),
      worldTitle: (map['world_title'] ?? '').toString(),
      bookTitle: (manifest['book_title'] ?? map['world_title'] ?? '').toString(),
      authorNote: (manifest['author_note'] ?? '').toString(),
      defaultStyle: (manifest['default_style'] ?? '').toString(),
      textNorms: tn.isEmpty ? '跟随作品默认' : tn,
      stylePreset: sp.isEmpty ? '跟随作品默认' : sp,
      effectiveNorms: manifest['effective_norms'] is Map
          ? Map<String, dynamic>.from(manifest['effective_norms'] as Map)
          : null,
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
  final String textNorms;
  final String stylePreset;
  final Map<String, dynamic>? effectiveNorms;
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
      anchorTime:
          (facts['currentTime'] ?? anchor['anchorTime'] ?? anchor['time'] ?? '')
              .toString(),
      povMode: (facts['povMode'] ?? 'omniscient').toString(),
      povDisplayName: (facts['povDisplayName'] ?? anchor['povDisplayName'] ?? '')
          .toString(),
      povGroupId: _optStr(anchor['povGroupId'] ?? anchor['pov']),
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

class NovelSyncPromptModel {
  const NovelSyncPromptModel({
    required this.chapterPath,
    required this.messages,
    required this.schemaJson,
  });

  factory NovelSyncPromptModel.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final msgs = (map['messages'] as List<dynamic>? ?? const <dynamic>[])
        .whereType<Map<dynamic, dynamic>>()
        .map(
          (m) => LlmMessage(
            role: (m['role'] ?? 'user').toString(),
            content: (m['content'] ?? '').toString(),
          ),
        )
        .toList();
    final schema = map['schema'];
    return NovelSyncPromptModel(
      chapterPath: (map['chapterPath'] ?? '').toString(),
      messages: msgs,
      schemaJson: schema == null ? '' : jsonEncode(schema),
    );
  }

  final String chapterPath;
  final List<LlmMessage> messages;
  final String schemaJson;
}

class NovelSyncProposalResultModel {
  const NovelSyncProposalResultModel({
    required this.ok,
    required this.dryRun,
    required this.stage,
    required this.errors,
    this.warnings = const <String>[],
    required this.newRoles,
    required this.newEntries,
    required this.dynamicEvents,
    required this.confirmEvents,
    required this.writtenFiles,
    required this.deletedFiles,
    required this.checkErrorCount,
  });

  factory NovelSyncProposalResultModel.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final applied = map['applied'] is Map
        ? Map<String, dynamic>.from(map['applied'] as Map)
        : const <String, dynamic>{};
    final writtenRaw = map['writtenFiles'] is Map
        ? Map<String, dynamic>.from(map['writtenFiles'] as Map)
        : const <String, dynamic>{};
    final checkSummary = map['checkSummary'] is Map
        ? Map<String, dynamic>.from(map['checkSummary'] as Map)
        : const <String, dynamic>{};

    String normalizeColon(String raw) {
      return raw.replaceFirstMapped(
        RegExp(r'^([\u4e00-\u9fff]+):\s*'),
        (Match m) => '${m.group(1)}：',
      );
    }

    List<String> extractIds(dynamic raw) {
      if (raw is! List) return const <String>[];
      return raw
          .map((item) {
            if (item is String) return normalizeColon(item);
            if (item is Map) {
              final id = item['id'] ?? item['事件ID'] ?? '';
              final lib = item['library'] ?? item['库名'] ?? '';
              final branch = item['分支ID'] ?? '';
              if (lib.toString().isNotEmpty) return '$lib：$id';
              if (branch.toString().isNotEmpty) return '$id（$branch）';
              return normalizeColon(id.toString());
            }
            return normalizeColon(item.toString());
          })
          .where((s) => s.trim().isNotEmpty)
          .toList();
    }

    return NovelSyncProposalResultModel(
      ok: map['ok'] == true,
      dryRun: map['dryRun'] == true,
      stage: (map['stage'] ?? '').toString(),
      errors: (map['errors'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      warnings:
          (map['warnings'] as List?)?.whereType<String>().toList() ??
          const <String>[],
      newRoles: extractIds(applied['newRoles']),
      newEntries: extractIds(applied['newEntries']),
      dynamicEvents: extractIds(applied['dynamicEvents']),
      confirmEvents: extractIds(applied['confirmEvents']),
      writtenFiles: writtenRaw.keys.toList()..sort(),
      deletedFiles: (map['deletedFiles'] as List<dynamic>? ?? const <dynamic>[])
          .map((e) => e.toString())
          .toList(),
      checkErrorCount: (checkSummary['错误'] as num?)?.toInt() ?? 0,
    );
  }

  final bool ok;
  final bool dryRun;
  final String stage;
  final List<String> errors;
  final List<String> warnings;
  final List<String> newRoles;
  final List<String> newEntries;
  final List<String> dynamicEvents;
  final List<String> confirmEvents;
  final List<String> writtenFiles;
  final List<String> deletedFiles;
  final int checkErrorCount;

  bool get isEmptyProposal =>
      newRoles.isEmpty &&
      newEntries.isEmpty &&
      dynamicEvents.isEmpty &&
      confirmEvents.isEmpty &&
      writtenFiles.isEmpty;
}

class NovelStartPlayResultModel {
  const NovelStartPlayResultModel({
    required this.saveId,
    required this.saveName,
    required this.chapterPath,
    required this.time,
    required this.worldline,
    required this.roleplay,
  });

  factory NovelStartPlayResultModel.parse(String rawJson) {
    final map = jsonDecode(rawJson) as Map<String, dynamic>;
    final seed = map['seed'] is Map
        ? Map<String, dynamic>.from(map['seed'] as Map)
        : const <String, dynamic>{};
    return NovelStartPlayResultModel(
      saveId: (map['save_id'] ?? '').toString(),
      saveName: (map['save_name'] ?? '').toString(),
      chapterPath: (map['chapter_path'] ?? '').toString(),
      time: (seed['time'] ?? '').toString(),
      worldline: _optStr(seed['worldline']) ?? '',
      roleplay: _optStr(seed['roleplay']) ?? '',
    );
  }

  final String saveId;
  final String saveName;
  final String chapterPath;
  final String time;
  final String worldline;
  final String roleplay;
}

String? _optStr(dynamic raw) {
  if (raw == null) return null;
  final s = raw.toString().trim();
  return s.isEmpty ? null : s;
}
