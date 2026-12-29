import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/app.dart';
import 'package:yggdrasill_client/bridge/ygg_bridge.dart';
import 'package:yggdrasill_client/features/novel/novel_consistency_sheet.dart';
import 'package:yggdrasill_client/features/novel/novel_page.dart';
import 'package:yggdrasill_client/features/novel/novel_sync_sheet.dart';
import 'package:yggdrasill_client/features/novel/world_workspace_page.dart';
import 'package:yggdrasill_client/features/play/play_page.dart';
import 'package:yggdrasill_client/l10n/app_localizations.dart';
import 'package:yggdrasill_client/models/novel_models.dart';
import 'package:yggdrasill_client/theme/ygg_icons.dart';
import 'package:yggdrasill_client/theme/ygg_theme.dart';
import 'package:yggdrasill_client/utils/filename_utils.dart';

import 'ide_gateway_stub_mixin.dart';

class _InMemoryNovelGateway with IdeGatewayStubMixin implements YggEngineGateway {
  _InMemoryNovelGateway({AppSettings? settings})
    : _settings =
          settings ??
          const AppSettings(
            themeMode: 'light',
            themePreset: 'gallery',
            fontSize: 16.0,
            lineHeight: 1.75,
            primaryModel: ModelProfile(
              baseUrl: 'https://api.example.com/v1',
              apiKey: 'sk-test',
              model: 'writer-pro',
              temperature: 0.7,
              maxTokens: null,
              availableModels: <String>[],
            ),
            separateBookkeeper: true,
            bookkeeperModel: ModelProfile(
              baseUrl: 'https://api.example.com/v1',
              apiKey: 'sk-test',
              model: 'checker-lite',
              temperature: 0.0,
              maxTokens: null,
              availableModels: <String>[],
            ),
            bookkeeperResponseMode: 'prompt_json',
            recentLocalProjects: <RecentLocalProject>[],
            allowEditBuiltinSkills: false,
          );

  AppSettings _settings;
  final List<String> actions = <String>[];
  int syncLlmRequestCount = 0;
  final requests = <LlmStreamRequest>[];
  final cancelledRequests = <String>[];
  final responses = <({String output, bool truncated})>[];
  final syncPreviews = <Map<String, Object?>>[];
  List<String> syncWarnings = [];
  bool emptySyncProposal = false;
  StreamController<LlmStreamEvent>? pendingResponse;

  String bookTitle = '三国演义 · 桃园新编';
  String authorNote = '忠实世界书时间轴的长篇改写。';
  String defaultStyle = '温润古雅';
  String? lastAdaptStyle;

  @override
  Future<String> normsLoadOverview({
    required String appDataDir,
    String? worldId,
    String? localRoot,
  }) async => jsonEncode(<String, dynamic>{
    'ok': true,
    'projectConfig': <String, String>{
      '文本规范': '内置默认',
      '文风': '冷峻简练',
    },
    'hasProjectConfig': true,
    'hasProjectNormsDir': true,
    'projectScopeAvailable': true,
    'globalRoot': '/tmp/app/norms',
    'presets': <String, dynamic>{
      '文本规范': <Map<String, dynamic>>[
        <String, dynamic>{
          'id': 'builtin',
          'name': '内置默认',
          'category': '文本规范',
          'source': 'builtin',
          'readonly': true,
          'meta': <String, dynamic>{'标题': '内置默认'},
          'body': '不用破折号。',
        },
      ],
      '文风': <Map<String, dynamic>>[
        <String, dynamic>{
          'id': '冷峻简练',
          'name': '冷峻简练',
          'category': '文风',
          'source': 'builtin',
          'readonly': true,
          'meta': <String, dynamic>{'标题': '冷峻简练'},
          'body': '短句推进。',
        },
        <String, dynamic>{
          'id': '古风古典',
          'name': '古风古典',
          'category': '文风',
          'source': 'builtin',
          'readonly': true,
          'meta': <String, dynamic>{'标题': '古风古典'},
          'body': '端雅节制。',
        },
      ],
      '旁白': const <dynamic>[],
    },
  });

  final List<Map<String, dynamic>> chapters = <Map<String, dynamic>>[
    <String, dynamic>{
      'id': 'chap-1',
      'title': '第一章 · 涿县榜前',
      'branch_id': 'main',
      'volume_title': '',
      'order': 1,
      'status': 'draft',
      'anchor': <String, Object?>{
        'worldline_id': '正史线',
        'anchor_time': '中平001年04月02日',
        'anchor_event_id': '榜前长叹',
        'pov_group_id': '刘备',
        'target_event_id': null,
        'scene_outline': '刘备于涿县招军榜文前驻足长叹，偶遇燕颔虎须的张飞。',
      },
      'source_save_id': null,
      'source_from_floor': null,
      'source_to_floor': null,
      'word_count': 42,
      'updated_at': '2026-12-06T12:00:00Z',
    },
  ];

  final Map<String, String> chapterContents = <String, String>{
    'chap-1': '中平元年四月，涿县城中风尘微起。\n\n招军榜文贴在木栏之上，墨迹犹新。刘备负手立于人群之外，听闻黄巾四起，不禁长叹一声。',
  };

  final List<Map<String, dynamic>> branches = <Map<String, dynamic>>[
    <String, dynamic>{
      'id': 'whatif:br-1',
      'title': '假如玄德滞留楼桑',
      'base_worldline_id': '正史线',
      'base_anchor_time': '中平001年04月02日',
      'base_anchor_event_id': null,
      'premise': '刘备因母疾晚三日进城，与关张错过榜前初遇。',
      'history_choices': <String, String>{'桃园结义': '未发生'},
      'created_at': '2026-12-06T12:00:00Z',
      'updated_at': '2026-12-06T12:00:00Z',
    },
  ];

  List<WorldMeta> get worlds => <WorldMeta>[
    WorldMeta(
      id: 'sanguo-bundled',
      title: '三国演义·第一至三回',
      subtitle: '中平元年四月，涿县城中。',
      sourceType: 'bundled',
      createdAt: '2026-12-06T00:00:00Z',
      updatedAt: '2026-12-06T12:00:00Z',
      activeSaveId: 'main',
      currentFloor: 2,
      currentTime: '中平001年04月02日',
      currentLocation: '涿县 · 招军榜文之前',
      worldline: '正史线',
      pendingGrowthCount: 0,
      hasOriginCard: false,
      novelChapterCount: chapters.length,
    ),
  ];

  String _workspaceJson(String worldId, {String? activeId, String? createdBranch}) {
    final chosen = activeId ?? (chapters.isNotEmpty ? chapters.first['id'] as String : null);
    return jsonEncode(<String, Object?>{
      'world_id': worldId,
      'world_title': '三国演义·第一至三回',
      'manifest': <String, Object?>{
        'book_title': bookTitle,
        'author_note': authorNote,
        'default_style': defaultStyle,
        'chapters': chapters,
        'updated_at': '2026-12-06T12:00:00Z',
      },
      'branches': branches,
      'active_chapter_id': chosen,
      'active_content': chosen == null ? '' : (chapterContents[chosen] ?? ''),
      'created_branch_id': ?createdBranch,
    });
  }

  @override
  Future<List<WorldMeta>> storageInitWorkspace({
    required String appDataDir,
    Uint8List? bundledSanguoZip,
  }) async => worlds;

  @override
  Future<List<WorldMeta>> storageListWorlds(String appDataDir) async => worlds;

  @override
  Future<AppSettings> storageLoadSettings(String appDataDir) async => _settings;

  @override
  Future<void> storageSaveSettings({
    required String appDataDir,
    required AppSettings settings,
  }) async {
    _settings = settings;
  }

  @override
  Future<String> storageLoadWorldSession({
    required String appDataDir,
    required String worldId,
  }) async => jsonEncode(<String, Object?>{
    'meta': <String, Object?>{
      'id': worldId,
      'title': '三国演义·第一至三回',
      'subtitle': '中平元年四月，涿县城中。',
      'source_type': 'bundled',
      'active_save_id': 'main',
      'current_floor': 2,
      'current_time': '中平001年04月02日',
      'current_location': '涿县 · 招军榜文之前',
      'worldline': '正史线',
      'pending_growth_count': 0,
      'has_origin_card': false,
      'novel_chapter_count': chapters.length,
    },
    'save': <String, Object?>{
      'save_id': 'main',
      'name': '默认存档',
      'session': <String, Object?>{'currentFloor': 2},
      'state': <String, Object?>{
        '世界': <String, Object?>{
          '当前时间': '中平001年04月02日',
          '当前地点': <String, Object?>{'地标': '涿县', '场景': '招军榜文之前'},
        },
      },
      'floors': <Map<String, Object?>>[
        <String, Object?>{
          'floor': 0,
          'timestamp': '2026-12-06T00:00:00Z',
          'input': '',
          'narration': '中平元年四月，涿县城中，招军榜文贴在榜栏上。',
          'warnings': const <String>[],
        },
      ],
      'chat_lines': const <Object>[],
      'growth_inbox': const <Object>[],
      'updated_at': '2026-12-06T12:00:00Z',
    },
    'saves': <Map<String, Object?>>[
      <String, Object?>{
        'save_id': 'main',
        'name': '默认存档',
        'current_floor': 2,
        'current_time': '中平001年04月02日',
        'updated_at': '2026-12-06T12:00:00Z',
        'is_active': true,
      },
    ],
  });

  @override
  Future<List<SaveSlotSummary>> storageListSaves({
    required String appDataDir,
    required String worldId,
  }) async => const <SaveSlotSummary>[
    SaveSlotSummary(
      saveId: 'main',
      name: '默认存档',
      currentFloor: 2,
      currentTime: '中平001年04月02日',
      updatedAt: '2026-12-06T12:00:00Z',
      isActive: true,
    ),
  ];

  @override
  Future<String> storageInspectWorldGraph({
    required String appDataDir,
    required String worldId,
  }) async => jsonEncode(<String, Object?>{
    'ok': true,
    'currentTime': '中平001年04月02日',
    'currentLocationChain': <String>['幽州', '涿郡', '涿县'],
    'receipt': '',
    'worldline': '正史线',
    'worldlines': <Map<String, Object?>>[
      <String, Object?>{
        'id': '正史线',
        'name': '正史线',
        'description': '桃园结义至虎牢关。',
        'active': true,
      },
    ],
    'events': <Map<String, Object?>>[
      <String, Object?>{
        'id': '榜前长叹',
        'title': '榜前长叹',
        'summary': '刘备在涿县招军榜前长叹。',
        'earliestTime': '中平001年04月02日',
        'latestTime': '中平001年04月02日',
        'actualTime': '中平001年04月02日',
        'status': 'current',
        'participants': <String>['刘备', '张飞'],
        'locations': <String>['涿县'],
        'preconditions': const <String>[],
        'worldlines': <String>['正史线'],
        'isDynamic': false,
        'isLatestAnchor': true,
      },
      <String, Object?>{
        'id': '桃园结义',
        'title': '桃园结义',
        'summary': '刘关张三人桃园焚香结义。',
        'earliestTime': '中平001年04月03日',
        'latestTime': '中平001年04月05日',
        'actualTime': null,
        'status': 'upcoming',
        'participants': <String>['刘备', '关羽', '张飞'],
        'locations': <String>['涿县'],
        'preconditions': <String>['榜前长叹'],
        'worldlines': <String>['正史线'],
        'isDynamic': false,
        'isLatestAnchor': false,
      },
    ],
    'edges': const <Object>[],
    'characters': <Map<String, Object?>>[
      <String, Object?>{
        'id': '刘备',
        'displayName': '刘备',
        'aliases': <String>['玄德'],
        'enabled': true,
        'present': true,
        'alive': '存续',
        'location': '涿县',
        'profiles': const <Object>[],
      },
      <String, Object?>{
        'id': '张飞',
        'displayName': '张飞',
        'aliases': <String>['翼德'],
        'enabled': true,
        'present': true,
        'alive': '存续',
        'location': '涿县',
        'profiles': const <Object>[],
      },
    ],
    'locations': const <Object>[],
    'factions': const <Object>[],
    'equipments': const <Object>[],
    'worldTexts': const <Object>[],
    'stateSnapshot': const <String, Object?>{},
  });

  @override
  Future<String> novelLoadWorkspace({
    required String appDataDir,
    required String worldId,
  }) async => _workspaceJson(worldId);

  @override
  Future<String> novelUpdateBookMeta({
    required String appDataDir,
    required String worldId,
    required String bookTitle,
    required String authorNote,
    required String defaultStyle,
  }) async {
    this.bookTitle = bookTitle;
    this.authorNote = authorNote;
    this.defaultStyle = defaultStyle;
    return _workspaceJson(worldId);
  }

  @override
  Future<String> novelCreateChapter({
    required String appDataDir,
    required String worldId,
    required String branchId,
    required String title,
    required String anchorJson,
    required String initialContent,
    String? sourceSaveId,
    int? sourceFromFloor,
    int? sourceToFloor,
  }) async {
    final id = 'chap-${chapters.length + 1}';
    final parsedAnchor = anchorJson.isEmpty
        ? const <String, Object?>{}
        : (jsonDecode(anchorJson) as Map<String, dynamic>);
    chapters.add(<String, dynamic>{
      'id': id,
      'title': title.isEmpty ? '第 ${chapters.length + 1} 章' : title,
      'branch_id': branchId,
      'volume_title': '',
      'order': chapters.length + 1,
      'status': 'draft',
      'anchor': <String, Object?>{
        'worldline_id': parsedAnchor['worldline_id'] ?? '正史线',
        'anchor_time': parsedAnchor['anchor_time'] ?? '中平001年04月02日',
        'anchor_event_id': parsedAnchor['anchor_event_id'],
        'pov_group_id': parsedAnchor['pov_group_id'],
        'target_event_id': parsedAnchor['target_event_id'],
        'scene_outline': parsedAnchor['scene_outline'] ?? '',
      },
      'source_save_id': sourceSaveId,
      'source_from_floor': sourceFromFloor,
      'source_to_floor': sourceToFloor,
      'word_count': initialContent.length,
      'updated_at': '2026-12-06T12:10:00Z',
    });
    chapterContents[id] = initialContent;
    actions.add('create_chapter:$branchId:$title');
    return _workspaceJson(worldId, activeId: id);
  }

  @override
  Future<String> novelReadChapter({
    required String appDataDir,
    required String worldId,
    required String chapterId,
  }) async {
    final ch = chapters.firstWhere((c) => c['id'] == chapterId);
    return jsonEncode(<String, Object?>{
      'chapter': ch,
      'content': chapterContents[chapterId] ?? '',
    });
  }

  @override
  Future<String> novelSaveChapter({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    String? title,
    String? status,
    String? anchorJson,
    String? content,
  }) async {
    final ch = chapters.firstWhere((c) => c['id'] == chapterId);
    if (title != null && title.isNotEmpty) ch['title'] = title;
    if (status != null) ch['status'] = status;
    if (anchorJson != null && anchorJson.isNotEmpty) {
      ch['anchor'] = jsonDecode(anchorJson);
    }
    if (content != null) {
      chapterContents[chapterId] = content;
      ch['word_count'] = content.length;
    }
    actions.add('save_chapter:$chapterId');
    return _workspaceJson(worldId, activeId: chapterId);
  }

  @override
  Future<String> novelReorderChapters({
    required String appDataDir,
    required String worldId,
    required String branchId,
    required List<String> orderedChapterIds,
  }) async => _workspaceJson(worldId);

  @override
  Future<String> novelDeleteChapter({
    required String appDataDir,
    required String worldId,
    required String chapterId,
  }) async {
    chapters.removeWhere((c) => c['id'] == chapterId);
    chapterContents.remove(chapterId);
    return _workspaceJson(worldId);
  }

  @override
  Future<String> novelCreateBranch({
    required String appDataDir,
    required String worldId,
    required String title,
    String? baseWorldlineId,
    String? baseAnchorTime,
    String? baseAnchorEventId,
    required String premise,
    required String historyChoicesJson,
  }) async {
    final id = 'whatif:br-${branches.length + 1}';
    branches.add(<String, dynamic>{
      'id': id,
      'title': title,
      'base_worldline_id': baseWorldlineId,
      'base_anchor_time': baseAnchorTime,
      'base_anchor_event_id': baseAnchorEventId,
      'premise': premise,
      'history_choices': jsonDecode(historyChoicesJson),
      'created_at': '2026-12-06T12:10:00Z',
      'updated_at': '2026-12-06T12:10:00Z',
    });
    actions.add('create_branch:$title');
    return _workspaceJson(worldId, createdBranch: id);
  }

  @override
  Future<String> novelUpdateBranch({
    required String appDataDir,
    required String worldId,
    required String branchId,
    required String title,
    String? baseWorldlineId,
    String? baseAnchorTime,
    String? baseAnchorEventId,
    required String premise,
    required String historyChoicesJson,
  }) async => _workspaceJson(worldId);

  @override
  Future<String> novelDeleteBranch({
    required String appDataDir,
    required String worldId,
    required String branchId,
  }) async {
    branches.removeWhere((b) => b['id'] == branchId);
    return _workspaceJson(worldId);
  }

  @override
  Future<String> novelPreparePovContext({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    required String instruction,
  }) async {
    actions.add('prepare_pov:$chapterId');
    return jsonEncode(<String, Object?>{
      'ok': true,
      'anchor': <String, Object?>{
        'worldlineId': '正史线',
        'anchorTime': '中平001年04月02日',
        'povGroupId': '刘备',
        'povDisplayName': '刘备',
      },
      'excludedFutureEventCount': 14,
      'visibleFacts': <String, Object?>{
        'worldline': '正史线',
        'currentTime': '中平001年04月02日',
        'povMode': 'pov',
        'povDisplayName': '刘备',
        'whatIfPremise': '',
        'characters': <Map<String, Object?>>[
          <String, Object?>{
            'id': '刘备',
            'displayName': '刘备',
            'location': '涿县',
            'alive': '存续',
            'isPov': true,
            'summary': '中山靖王之后，素怀大志。',
          },
          <String, Object?>{
            'id': '张飞',
            'displayName': '张飞',
            'location': '涿县',
            'alive': '存续',
            'isPov': false,
            'summary': '涿郡豪爽壮士，声若巨雷。',
          },
        ],
        'occurredEvents': <Map<String, Object?>>[
          <String, Object?>{
            'id': '榜前长叹',
            'title': '榜前长叹',
            'time': '中平001年04月02日',
            'summary': '涿县招军榜前与张飞初遇。',
            'participants': <String>['刘备', '张飞'],
            'povParticipated': true,
          },
        ],
      },
      'messages': <Map<String, String>>[
        <String, String>{'role': 'system', 'content': '零剧透系统提示'},
        <String, String>{'role': 'user', 'content': '请续写'},
      ],
    });
  }

  @override
  Future<String> novelCheckChapterConsistency({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    required String chapterText,
  }) async {
    actions.add('check_consistency:$chapterId');
    return jsonEncode(<String, Object?>{
      'ok': true,
      'anchorTime': '中平001年04月02日',
      'worldlineId': '正史线',
      'povGroupId': '刘备',
      'deterministicIssues': <Map<String, Object?>>[
        <String, Object?>{
          'id': 'rule-1',
          'source': 'deterministic',
          'severity': 'error',
          'category': 'future_event',
          'title': '提及尚未发生的未来事件「桃园结义」',
          'excerpt': '…想起桃园结义之誓…',
          'evidence': '事件「桃园结义」最早触发时间为 中平001年04月03日，晚于当前锚点。',
          'suggestion': '请移除未来事件提及或调整时间锚点。',
        },
      ],
      'stats': <String, int>{
        'errorCount': 1,
        'warningCount': 0,
        'checkedFutureEvents': 14,
        'checkedCharacters': 12,
      },
      'deepCheckMessages': <Map<String, String>>[
        <String, String>{'role': 'system', 'content': '校对提示'},
        <String, String>{'role': 'user', 'content': chapterText},
      ],
      'deepCheckSchema': <String, Object?>{'type': 'object'},
    });
  }

  @override
  Future<String> novelPreparePlayAdaptation({
    required String appDataDir,
    required String worldId,
    String? saveId,
    int? fromFloor,
    int? toFloor,
    required String style,
    String? povGroupId,
    int? targetSectionIndex,
  }) async {
    actions.add('prepare_adapt:${fromFloor ?? 0}-${toFloor ?? 2}');
    lastAdaptStyle = style;
    return jsonEncode(<String, Object?>{
      'ok': true,
      'totalFloors': 3,
      'availableRange': <String, int>{'minFloor': 0, 'maxFloor': 2},
      'plan': <Map<String, Object?>>[
        <String, Object?>{
          'index': 0,
          'title': '第 1 章 · 涿县初会',
          'fromFloor': 0,
          'toFloor': 2,
          'floorCount': 3,
          'anchorTime': '中平001年04月02日',
          'anchorLocation': '涿县 · 招军榜文之前',
          'summary': '中平元年四月，涿县城中榜前初会。',
          'charCount': 180,
        },
      ],
      'selectedSection': <String, Object?>{
        'index': 0,
        'title': '第 1 章 · 涿县初会',
        'fromFloor': 0,
        'toFloor': 2,
        'floorCount': 3,
        'anchorTime': '中平001年04月02日',
        'anchorLocation': '涿县 · 招军榜文之前',
        'summary': '中平元年四月，涿县城中榜前初会。',
        'charCount': 180,
      },
      'messages': <Map<String, String>>[
        <String, String>{'role': 'system', 'content': '改编系统提示'},
        <String, String>{'role': 'user', 'content': '请润色改编'},
      ],
    });
  }

  @override
  Future<NovelExportResult> novelExportBook({
    required String appDataDir,
    required String worldId,
    required String format,
    required String scope,
    required String outputPath,
  }) async {
    actions.add('export:$format:$scope');
    return NovelExportResult(
      outputPath: outputPath,
      format: format,
      scope: scope,
      chapterCount: chapters.length,
      bytes: BigInt.from(4096),
    );
  }

  @override
  Future<String> novelPrepareSyncPrompt({
    required String appDataDir,
    required String worldId,
    required String chapterId,
  }) async {
    actions.add('sync_prompt:$chapterId');
    return jsonEncode(<String, Object?>{
      'ok': true,
      'chapterPath': chapterId,
      'messages': <Map<String, String>>[
        <String, String>{'role': 'system', 'content': '章末记账系统提示'},
        <String, String>{'role': 'user', 'content': '请提炼世界书变更'},
      ],
      'schema': <String, Object?>{'type': 'object'},
    });
  }

  @override
  Future<String> novelApplySyncProposal({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    required String proposalJson,
    required bool dryRun,
  }) async {
    actions.add('sync_apply:$chapterId:${dryRun ? "dry" : "write"}');
    if (!dryRun) {
      for (final ch in chapters) {
        if (ch['id'] == chapterId) {
          ch['accounted'] = true;
        }
      }
    }
    if (dryRun && syncPreviews.isNotEmpty) {
      return jsonEncode(syncPreviews.removeAt(0));
    }
    if (emptySyncProposal) {
      return jsonEncode({
        'ok': true,
        'dryRun': dryRun,
        'warnings': syncWarnings,
      });
    }
    return jsonEncode(<String, Object?>{
      'ok': true,
      'dryRun': dryRun,
      'warnings': syncWarnings,
      'applied': <String, Object?>{
        'newRoles': <String>['张飞'],
        'newEntries': <Map<String, String>>[
          <String, String>{'library': '地点', 'id': '望柳茶肆'},
        ],
        'dynamicEvents': const <Object>[],
        'confirmEvents': const <Object>[],
      },
      'writtenFiles': <String, String>{'世界书/地点/涿县/望柳茶肆.txt': '地点ID: 望柳茶肆\n'},
      'deletedFiles': const <String>[],
      'movedFiles': const <Object>[],
      'checkSummary': <String, int>{'错误': 0},
    });
  }

  @override
  Future<String> novelStartPlayFromChapter({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    String? saveName,
  }) async {
    actions.add('start_play:$chapterId:${saveName ?? ""}');
    return jsonEncode(<String, Object?>{
      'ok': true,
      'save_id': 'save-from-$chapterId',
      'save_name': (saveName != null && saveName.isNotEmpty)
          ? saveName
          : '扮演 · 第一章',
      'chapter_path': chapterId,
      'seed': <String, Object?>{
        'time': '中平001年04月02日',
        'worldline': '正史线',
        'roleplay': '刘备',
      },
    });
  }

  @override
  Stream<LlmStreamEvent> llmStreamChat(LlmStreamRequest request) async* {
    requests.add(request);
    if (request.requestId.startsWith('novel-sync-')) syncLlmRequestCount++;
    final pending = pendingResponse;
    if (pending != null) {
      yield* pending.stream;
      return;
    }
    if (responses.isNotEmpty) {
      final response = responses.removeAt(0);
      yield LlmStreamEvent(
        requestId: request.requestId,
        kind: LlmStreamEventKind.delta,
        delta: response.output,
        finishReason: response.truncated ? 'length' : null,
      );
    } else if (request.requestId.startsWith('novel-sync-')) {
      yield LlmStreamEvent(
        requestId: request.requestId,
        kind: LlmStreamEventKind.delta,
        delta: jsonEncode(<String, Object?>{
          'newRoles': const <Object>[],
          'newEntries': <Map<String, Object?>>[
            <String, Object?>{'库名': '地点', 'id': '望柳茶肆'},
          ],
          'dynamicEvents': const <Object>[],
          'confirmEvents': const <Object>[],
        }),
      );
    } else if (request.requestId.startsWith('novel-check-')) {
      yield LlmStreamEvent(
        requestId: request.requestId,
        kind: LlmStreamEventKind.delta,
        delta: jsonEncode(<String, Object?>{
          'summary': '整体文风克制，仅发现一处视点提示。',
          'issues': <Map<String, String>>[
            <String, String>{
              'severity': 'warning',
              'category': 'pov',
              'title': '张飞心理活动略显越界',
              'excerpt': '张飞暗想此人非凡',
              'explanation': '当前为刘备单视点，不宜直接描写张飞内心想法。',
              'suggestion': '改为通过张飞的神色与语气侧面呈现。',
            },
          ],
        }),
      );
    } else if (request.requestId.startsWith('novel-adapt-')) {
      yield LlmStreamEvent(
        requestId: request.requestId,
        kind: LlmStreamEventKind.delta,
        delta: '涿县长街春风拂面，招军榜文在日光下格外醒目。刘备驻足凝望，身旁壮汉朗声开口，一段乱世佳话由此启幕。',
      );
    } else {
      yield LlmStreamEvent(
        requestId: request.requestId,
        kind: LlmStreamEventKind.delta,
        delta: '身后忽然传来一声如雷般的喝问，刘备回首望去，只见一名豹头环眼的壮汉正大步走近。',
      );
    }
    yield LlmStreamEvent(
      requestId: request.requestId,
      kind: LlmStreamEventKind.done,
      delta: '',
      finishReason: 'stop',
    );
  }

  @override
  Future<bool> llmCancelStream(String requestId) async {
    cancelledRequests.add(requestId);
    return true;
  }

  @override
  Future<LlmConnectionTestResult> llmTestConnection({
    required String endpointUrl,
    required String apiKey,
    required String model,
  }) async => LlmConnectionTestResult(
    ok: true,
    elapsedMs: BigInt.from(30),
    preview: 'OK',
  );

  @override
  Future<EngineInfo> getEngineInfo() async => EngineInfo(
    engineVersion: '1.3.6',
    bundleSha256: 'abc',
    bundleBytes: BigInt.from(100),
    quickjsReady: true,
  );

  @override
  Future<String> checkWorldbook(String filesJson) async => '{}';

  @override
  Future<String> compileAndRoute({
    required String filesJson,
    required String stateJson,
    required String inputText,
    required String optionsJson,
  }) async => '{}';

  @override
  Future<String> playInitSandbox(String optionsJson) async => '{}';

  @override
  Future<String> playInitCard({
    required String filesJson,
    required String optionsJson,
  }) async => '{}';

  @override
  Future<String> playBuildContext(String payloadJson) async => '{}';

  @override
  Future<String> playBuildBookkeeperPrompt(String payloadJson) async => '{}';

  @override
  Future<String> playCommitTurn(String payloadJson) async => '{}';

  @override
  Future<String> playRollback(String payloadJson) async => '{}';

  @override
  Future<String> playExportToCanon(String payloadJson) async => '{}';

  @override
  Future<String> inspectWorldGraph({
    required String filesJson,
    required String stateJson,
    required String optionsJson,
  }) async => '{}';

  @override
  Future<String> extractAndCanonizeChat({
    required String filesJson,
    required String chatJsonlText,
    required String optionsJson,
  }) async => '{}';

  @override
  Future<String> unpackCardJson(String cardJsonText) async => '{}';

  @override
  Future<String> repackCardPng(String payloadJson) async => '{}';

  @override
  Future<WorldMeta> storageInstallBundledWorld({
    required String appDataDir,
    required Uint8List bundledSanguoZip,
  }) async => worlds.first;

  @override
  Future<WorldMeta> storageCreateSandboxWorld({
    required String appDataDir,
    required String title,
    required String premise,
    required String protagonistName,
    required String openingGreeting,
  }) async => worlds.first;

  @override
  Future<void> storageDeleteWorld({
    required String appDataDir,
    required String worldId,
  }) async {}

  @override
  Future<String> storageCreateSave({
    required String appDataDir,
    required String worldId,
    required String saveName,
  }) async => '{}';

  @override
  Future<String> storageSwitchSave({
    required String appDataDir,
    required String worldId,
    required String saveId,
  }) async => '{}';

  @override
  Future<String> storagePrepareTurnContext({
    required String appDataDir,
    required String worldId,
    required String input,
  }) async => '{}';

  @override
  Future<String> storagePrepareBookkeeperPrompt({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
  }) async => '{}';

  @override
  Future<String> storageCommitTurn({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
    required String keepJsonText,
    bool allowPartial = false,
  }) async => '{}';

  @override
  Future<String> storageCommitNarrationOnly({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
    required String warning,
  }) async => '{}';

  @override
  Future<String> storageRollbackTurn({
    required String appDataDir,
    required String worldId,
    required int targetFloor,
    bool rollbackGrowth = false,
  }) async => '{}';

  @override
  Future<String> storageResolveGrowthItem({
    required String appDataDir,
    required String worldId,
    required String itemId,
    required String action,
    String editsJson = '',
  }) async => '{}';

  @override
  Future<WorldMeta> packageImportWorldZip({
    required String appDataDir,
    required String zipPath,
  }) async => worlds.first;

  @override
  Future<ExportPackageResult> packageExportWorldZip({
    required String appDataDir,
    required String worldId,
    required String outputPath,
  }) async => ExportPackageResult(
    outputPath: outputPath,
    bytes: BigInt.from(1024),
    sourceKind: 'zip',
  );

  @override
  Future<WorldMeta> packageImportCard({
    required String appDataDir,
    required String filePath,
  }) async => worlds.first;

  @override
  Future<ExportPackageResult> packageExportCardPng({
    required String appDataDir,
    required String worldId,
    required String outputPath,
  }) async => ExportPackageResult(
    outputPath: outputPath,
    bytes: BigInt.from(1024),
    sourceKind: 'template_shell',
  );

  @override
  Future<String> packageCanonizeChat({
    required String appDataDir,
    required String worldId,
    required String chatJsonlText,
    required bool apply,
    String? planId,
  }) async => '{}';
}

const _syncChapter = NovelChapterMetaModel(
  id: 'chap-1',
  title: '第一章',
  branchId: 'main',
  volumeTitle: '',
  order: 1,
  status: 'draft',
  anchor: NovelAnchorModel(),
  wordCount: 42,
  updatedAt: '',
);

Future<void> _openJsonSheet(
  WidgetTester tester,
  _InMemoryNovelGateway gateway, {
  required bool sync,
}) async {
  final settings = await gateway.storageLoadSettings('/tmp/ygg-json-sheet');
  await tester.pumpWidget(
    MaterialApp(
      theme: YggTheme.light(),
      locale: const Locale('zh'),
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      supportedLocales: AppLocalizations.supportedLocales,
      home: Scaffold(
        body: Builder(
          builder: (context) {
            return TextButton(
              onPressed: () => showDialog<void>(
                context: context,
                builder: (context) => sync
                    ? NovelSyncSheet(
                        gateway: gateway,
                        appDataDir: '/tmp/ygg-json-sheet',
                        worldId: 'sanguo-bundled',
                        chapter: _syncChapter,
                        settings: settings,
                        onOpenSettings: () {},
                        onApplied: () {},
                        asDialog: true,
                      )
                    : NovelConsistencySheet(
                        gateway: gateway,
                        settings: settings,
                        report: NovelConsistencyReportModel.parse('{}'),
                        onOpenSettings: () {},
                        asDialog: true,
                      ),
              ),
              child: const Text('Open test sheet'),
            );
          },
        ),
      ),
    ),
  );
  await tester.tap(find.text('Open test sheet'));
  await tester.pumpAndSettle();
}

void main() {
  test(
    'balanced JSON handles thinking, fences, prose, escapes and damaged output',
    () {
      const object = r'{"summary":"括号 {} 与引号 \" 保持，反斜线 \\ 保持","issues":[]}';
      expect(extractBalancedJsonObject(object), object);
      expect(
        extractBalancedJsonObject(
          '<think>{"nested":true}</think>前言\n```json\n$object\n```\n后记',
        ),
        object,
      );
      expect(extractBalancedJsonObject('```\n$object\n```'), object);
      expect(extractBalancedJsonObject('{bad} Then $object'), object);
      expect(extractBalancedJsonObject('{"issues":[{"title":"ok"},'), isNull);
      expect(extractBalancedJsonObject('[$object]'), isNull);
    },
  );

  for (final sync in [true, false]) {
    final button = find.byKey(
      Key(sync ? 'novel-sync-start-button' : 'novel-run-deep-check-button'),
    );

    testWidgets('${sync ? '同步设定' : '深度校对'}：长度标记在 Delta，重试后可预览完整结果', (
      tester,
    ) async {
      final gateway = _InMemoryNovelGateway()
        ..emptySyncProposal = true
        ..syncWarnings = ['已跳过已有地点「桃园」']
        ..responses.addAll([
          (output: '{"issues":[{"title":"partial"}', truncated: true),
          (
            output: sync
                ? '提案如下：\n```json\n{}\n```'
                : '<think>分析</think>结论如下：\n```json\n{"summary":"深度校对完成","issues":[]}\n```',
            truncated: false,
          ),
        ]);
      await _openJsonSheet(tester, gateway, sync: sync);
      expect(gateway.requests, isEmpty);
      await tester.tap(button);
      await tester.pumpAndSettle();
      expect(gateway.requests, hasLength(2));
      expect(
        gateway.requests.map((request) => request.requestId).toSet(),
        hasLength(2),
      );
      expect(
        gateway.requests.every((request) => request.maxTokens == null),
        isTrue,
      );
      expect(gateway.requests.last.messages.last.content, contains('长度上限'));
      expect(find.textContaining('FormatException'), findsNothing);
      if (sync) {
        expect(
          find.byKey(const Key('novel-sync-warnings-card')),
          findsOneWidget,
        );
        expect(find.text('同步提示（1 项）'), findsOneWidget);
        expect(find.text('已跳过已有地点「桃园」'), findsOneWidget);
        final apply = find.byKey(const Key('novel-sync-apply-button'));
        expect(tester.widget<FilledButton>(apply).onPressed, isNotNull);
        await tester.tap(apply);
        await tester.pumpAndSettle();
        expect(gateway.actions, contains('sync_apply:chap-1:write'));
        expect(gateway.chapters.first['accounted'], true);
      } else {
        expect(find.text('深度校对完成'), findsOneWidget);
      }
    });

    for (final truncated in [true, false]) {
      testWidgets(
        '${sync ? '同步设定' : '深度校对'}：三次${truncated ? '截断' : '格式异常'}后显示提示，可手动重试',
        (tester) async {
          final gateway = _InMemoryNovelGateway()
            ..responses.addAll(
              List.filled(3, (
                output: truncated
                    ? '{"broken":'
                    : (sync ? '{bad}' : '{"issues":"invalid"}'),
                truncated: truncated,
              )),
            );
          await _openJsonSheet(tester, gateway, sync: sync);
          await tester.tap(button);
          await tester.pumpAndSettle();
          expect(gateway.requests, hasLength(3));
          expect(find.textContaining('FormatException'), findsNothing);
          final l10n = AppLocalizations.of(
            tester.element(
              find.byKey(
                Key(sync ? 'novel-sync-sheet' : 'novel-consistency-sheet'),
              ),
            ),
          )!;
          final expected = sync
              ? (truncated
                    ? l10n.novelSyncTruncatedNotice
                    : l10n.novelSyncExtractFailedNotice)
              : (truncated
                    ? l10n.novelCheckDeepTruncatedNotice
                    : l10n.novelCheckDeepFailedNotice);
          expect(find.text(expected), findsOneWidget);
          await tester.tap(sync ? find.text(l10n.commonRetry) : button);
          await tester.pumpAndSettle();
          expect(gateway.requests, hasLength(4));
          expect(find.text(expected), findsNothing);
        },
      );
    }

    testWidgets('${sync ? '同步设定' : '深度校对'}：关闭时取消当前请求', (tester) async {
      final stream = StreamController<LlmStreamEvent>();
      final gateway = _InMemoryNovelGateway()..pendingResponse = stream;
      await _openJsonSheet(tester, gateway, sync: sync);
      await tester.tap(button);
      await tester.pump();
      expect(gateway.requests, hasLength(1));
      await tester.tap(find.byIcon(YggIcons.close));
      await tester.pumpAndSettle();
      expect(gateway.cancelledRequests, [gateway.requests.single.requestId]);
      expect(stream.hasListener, isFalse);
      unawaited(stream.close());
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('同步设定用校验错误修补，连续业务失败保留最终错误卡片', (tester) async {
    final gateway = _InMemoryNovelGateway()
      ..syncPreviews.addAll([
        {
          'ok': false,
          'errors': ['第一次校验未通过'],
        },
        {
          'ok': false,
          'errors': ['第二次校验未通过'],
        },
        {
          'ok': false,
          'errors': ['第三次校验未通过'],
        },
      ]);
    await _openJsonSheet(tester, gateway, sync: true);
    await tester.tap(find.byKey(const Key('novel-sync-start-button')));
    await tester.pumpAndSettle();
    expect(gateway.requests, hasLength(3));
    expect(gateway.requests[1].messages.last.content, contains('第一次校验未通过'));
    expect(gateway.requests[2].messages.last.content, contains('第二次校验未通过'));
    expect(find.text('第三次校验未通过'), findsOneWidget);
    expect(
      tester
          .widget<FilledButton>(
            find.byKey(const Key('novel-sync-apply-button')),
          )
          .onPressed,
      isNull,
    );
  });

  group('Wave 2 hardening: filename sanitization & runes-safe truncation', () {
    test('sanitizeFileName strips illegal characters, controls, and falls back safely', () {
      expect(
        sanitizeFileName('三国/演义:第一*回?<测试>|"\\a\x00b\n'),
        '三国_演义_第一_回_测试_a_b',
      );
      expect(sanitizeFileName('   ...///:::   '), 'yggdrasill_export');
      expect(
        sanitizeExportFileName('雾港:夜航*', '.EPUB'),
        '雾港_夜航.epub',
      );
    });

    test('truncateByRunes never splits UTF-16 surrogate pairs (emojis)', () {
      // 每个 emoji 占 2 个 UTF-16 码元；若按 substring(0, 16) 在边界会切出孤立代理对
      const withEmojis = '🌳世界树冒险故事之旅开启🌟🔥✨📖🎭⚔️';
      final truncated = truncateByRunes(withEmojis, 12);
      expect(truncated.runes.length, 12);
      expect(truncated, '🌳世界树冒险故事之旅开启');

      // 精确测试第 16 码元处于代理对中间的情况
      const edgeCase = '一二三四五六七八九十十一二三四🌳结尾';
      final safe = truncateByRunes(edgeCase, 16);
      expect(safe.runes.length, 16);
      expect(safe.endsWith('🌳'), isTrue);
      // 确保完整合法 UTF-16，不会产生 U+FFFD 或非法孤立代理对
      expect(utf8.decode(utf8.encode(safe)), safe);
    });
  });

  group('Mobile Dual-Mode (Play <-> NovelWriter) & full NovelWriter UI', () {
    testWidgets(
      'Bookshelf chapter badge, quick enter Novel, and seamless Play <-> Novel mode toggle',
      (WidgetTester tester) async {
        await tester.binding.setSurfaceSize(const Size(412, 892));
        addTearDown(() => tester.binding.setSurfaceSize(null));

        final gw = _InMemoryNovelGateway();
        await tester.pumpWidget(
          YggdrasillApp(
            gateway: gw,
            appDataDir: '/tmp/ygg-novel-ui-1',
            initialSettings: gw._settings,
            forceDesktopShell: false,
          ),
        );
        await tester.pumpAndSettle();

        // 书架卡片显示章节数徽章
        expect(find.text('1 章'), findsOneWidget);

        // 通过三点菜单快捷「进入写作」
        await tester.tap(find.byKey(const Key('world-card-menu-sanguo-bundled')));
        await tester.pumpAndSettle();
        await tester.tap(
          find.byKey(const Key('world-card-enter-novel-sanguo-bundled')),
        );
        await tester.pumpAndSettle();

        expect(find.byType(WorldWorkspacePage), findsOneWidget);
        expect(find.byType(NovelPage), findsOneWidget);
        expect(find.text('第一章 · 涿县榜前'), findsOneWidget);

        // 顶栏一键切换回「游玩」，再切回「写作」
        await tester.tap(find.byKey(const Key('world-mode-play-tab')));
        await tester.pumpAndSettle();
        expect(find.byType(PlayPage), findsOneWidget);

        await tester.tap(find.byKey(const Key('world-mode-novel-tab')));
        await tester.pumpAndSettle();
        expect(find.text('第一章 · 涿县榜前'), findsOneWidget);
      },
    );

    testWidgets(
      'NovelWriter drawer, What-If branch, anchor sheet, preview, POV streaming, consistency, world ref, play adapt, and export',
      (WidgetTester tester) async {
        await tester.binding.setSurfaceSize(const Size(412, 892));
        addTearDown(() => tester.binding.setSurfaceSize(null));

        final gw = _InMemoryNovelGateway();
        await tester.pumpWidget(
          YggdrasillApp(
            gateway: gw,
            appDataDir: '/tmp/ygg-novel-ui-2',
            initialSettings: gw._settings,
            homeOverride: WorldWorkspacePage(
              gateway: gw,
              appDataDir: '/tmp/ygg-novel-ui-2',
              worldId: 'sanguo-bundled',
              settings: gw._settings,
              onSettingsUpdated: (_) {},
              themeMode: ThemeMode.light,
              onToggleTheme: () {},
              initialMode: WorldWorkspaceMode.novel,
            ),
          ),
        );
        await tester.pumpAndSettle();

        // 1. 锚点胶囊条 → 配置章节设定 Sheet
        expect(find.byKey(const Key('novel-anchor-bar')), findsOneWidget);
        expect(find.text('视角：刘备'), findsOneWidget);
        await tester.tap(find.byKey(const Key('novel-anchor-bar')));
        await tester.pumpAndSettle();
        expect(find.text('章节设定'), findsOneWidget);
        await tester.enterText(
          find.byKey(const Key('anchor-outline-field')),
          '涿县招军榜前，刘备听闻张飞喝问后彼此互通姓名。',
        );
        await tester.tap(find.byKey(const Key('anchor-save-button')));
        await tester.pumpAndSettle();
        expect(gw.actions, contains('save_chapter:chap-1'));

        // 2. 编辑 / 阅读预览双切
        await tester.tap(find.byKey(const Key('novel-toggle-preview-button')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('novel-reading-preview')), findsOneWidget);
        await tester.tap(find.byKey(const Key('novel-toggle-preview-button')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('novel-body-editor')), findsOneWidget);

        // 3. POV 零剧透流式续写 → 预览草稿 → 追加到正文
        await tester.tap(find.byKey(const Key('novel-tool-pov-continue')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('novel-streaming-draft-card')), findsOneWidget);
        expect(find.textContaining('已屏蔽 14 项未来事件'), findsOneWidget);
        expect(find.textContaining('豹头环眼的壮汉'), findsOneWidget);

        await tester.tap(find.byKey(const Key('novel-accept-draft-button')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('novel-streaming-draft-card')), findsNothing);
        expect(gw.chapterContents['chap-1'], contains('豹头环眼的壮汉'));
        expect(
          gw.requests
              .singleWhere((r) => r.requestId.startsWith('novel-pov-'))
              .maxTokens,
          isNull,
        );

        // 4. 防吃书校对面板（确定性快检 + AI 深度校对）
        await tester.tap(find.byKey(const Key('novel-tool-consistency')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('novel-consistency-sheet')), findsOneWidget);
        expect(find.textContaining('提及尚未发生的未来事件'), findsOneWidget);
        await tester.tap(find.byKey(const Key('novel-run-deep-check-button')));
        await tester.pumpAndSettle();
        expect(find.textContaining('张飞心理活动略显越界'), findsOneWidget);
        expect(
          gw.requests
              .singleWhere((r) => r.requestId.startsWith('novel-check-'))
              .maxTokens,
          isNull,
        );
        await tester.tap(find.byIcon(YggIcons.close));
        await tester.pumpAndSettle();

        // 5. 只读世界参考面板
        await tester.tap(find.byKey(const Key('novel-tool-world-ref')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('novel-world-ref-sheet')), findsOneWidget);
        expect(find.text('已屏蔽 14 项未来事件'), findsOneWidget);
        expect(find.text('榜前长叹'), findsOneWidget);
        await tester.tap(find.byIcon(YggIcons.close));
        await tester.pumpAndSettle();

        // 6. 打开平权「故事线」目录抽屉 → 验证无主线/番外分层并新建故事线
        await tester.tap(find.byKey(const Key('novel-open-drawer-button')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('novel-chapter-drawer')), findsOneWidget);
        expect(find.text('故事线'), findsOneWidget);
        expect(
          find.descendant(
            of: find.byKey(const Key('novel-chapter-drawer')),
            matching: find.text('初始故事线'),
          ),
          findsOneWidget,
        );
        expect(find.text('假如玄德滞留楼桑'), findsOneWidget);
        expect(find.text('主线章节'), findsNothing);
        expect(find.text('What-If 平行番外'), findsNothing);

        await tester.tap(find.byKey(const Key('novel-new-branch-button')));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('branch-title-field')),
          '假如关羽独自投军',
        );
        await tester.enterText(
          find.byKey(const Key('branch-premise-field')),
          '关羽未遇刘备，径直南下投奔卢植。',
        );
        await tester.tap(find.byKey(const Key('branch-save-button')));
        await tester.pumpAndSettle();
        expect(gw.actions, contains('create_branch:假如关羽独自投军'));

        // 7. 抽屉内触发「从游玩记录改编成章」弹窗 → 选择文风预设 → 预览分章草案 → 流式润色并入库新章
        await tester.tap(find.byKey(const Key('novel-drawer-adapt-play-button')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('novel-adapt-dialog')), findsOneWidget);
        expect(
          find.byKey(const Key('adapt-style-preset-dropdown')),
          findsOneWidget,
        );
        await tester.tap(find.byKey(const Key('adapt-style-preset-dropdown')));
        await tester.pumpAndSettle();
        await tester.tap(find.text('古风古典').last);
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(const Key('adapt-preview-plan-button')));
        await tester.pumpAndSettle();
        expect(find.text('第 1 章 · 涿县初会'), findsOneWidget);
        final adaptPayload =
            jsonDecode(gw.lastAdaptStyle!) as Map<String, dynamic>;
        expect(adaptPayload['stylePreset'], '古风古典');
        expect(adaptPayload['branchId'], 'main');

        await tester.tap(find.byKey(const Key('adapt-generate-button')));
        await tester.pumpAndSettle();
        expect(gw.actions, contains('create_chapter:main:第 1 章 · 涿县初会'));
        expect(
          gw.requests
              .singleWhere((r) => r.requestId.startsWith('novel-adapt-'))
              .maxTokens,
          isNull,
        );
        expect(find.text('第 1 章 · 涿县初会'), findsOneWidget);

        // 8. 导出成书弹窗入口（平权故事线范围 & MD / EPUB / TXT 分段切换）
        await tester.tap(find.byKey(const Key('novel-tool-export')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('novel-export-dialog')), findsOneWidget);
        expect(find.text('当前故事线'), findsOneWidget);
        expect(find.text('主线全书'), findsNothing);
        expect(find.byKey(const Key('novel-export-format-md')), findsOneWidget);
        expect(find.byKey(const Key('novel-export-format-epub')), findsOneWidget);
        expect(find.byKey(const Key('novel-export-format-txt')), findsOneWidget);
        await tester.tap(find.text('取消'));
        await tester.pumpAndSettle();

        // 9. 同步设定：打开弹窗后不自动发起模型请求，点击「开始同步」后再预览并确认写入
        await tester.tap(find.byKey(const Key('novel-tool-sync')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('novel-sync-sheet')), findsOneWidget);
        expect(find.text('同步设定'), findsWidgets);
        expect(gw.syncLlmRequestCount, 0);
        expect(gw.actions, isNot(contains('sync_prompt:chap-2')));
        expect(find.byKey(const Key('novel-sync-ready-card')), findsOneWidget);
        expect(find.byKey(const Key('novel-sync-start-button')), findsOneWidget);
        expect(find.text('开始同步'), findsOneWidget);
        expect(find.byKey(const Key('novel-sync-apply-button')), findsNothing);

        await tester.tap(find.byKey(const Key('novel-sync-start-button')));
        await tester.pumpAndSettle();
        expect(gw.syncLlmRequestCount, 1);
        expect(
          gw.requests
              .singleWhere((r) => r.requestId.startsWith('novel-sync-'))
              .maxTokens,
          isNull,
        );
        expect(gw.actions, contains('sync_prompt:chap-2'));
        expect(find.text('世界书校验 0 错'), findsOneWidget);
        expect(find.text('地点：望柳茶肆'), findsOneWidget);
        expect(find.text('世界书/地点/涿县/望柳茶肆.txt'), findsOneWidget);

        await tester.tap(find.byKey(const Key('novel-sync-apply-button')));
        await tester.pumpAndSettle();
        expect(gw.actions, contains('sync_apply:chap-2:dry'));
        expect(gw.actions, contains('sync_apply:chap-2:write'));
        expect(find.byKey(const Key('novel-accounted-badge')), findsOneWidget);
        expect(find.text('已同步'), findsOneWidget);

        // 10. 从本章扮演 → 创建锚定存档并切入扮演态
        await tester.tap(find.byKey(const Key('novel-tool-play-from-chapter')));
        await tester.pumpAndSettle();
        expect(find.text('从本章开始扮演'), findsOneWidget);
        await tester.enterText(
          find.byKey(const Key('novel-start-play-name-field')),
          '榜前扮演线',
        );
        await tester.tap(find.byKey(const Key('novel-start-play-confirm-button')));
        await tester.pumpAndSettle();
        expect(gw.actions, contains('start_play:chap-2:榜前扮演线'));
        expect(find.byKey(const Key('play-input-field')), findsOneWidget);
      },
    );

    testWidgets(
      'NovelSyncSheet 显式传入 initialPreview 时直接进入预览态且不自动请求模型',
      (WidgetTester tester) async {
        final gw = _InMemoryNovelGateway();
        final preview = NovelSyncProposalResultModel.parse(
          await gw.novelApplySyncProposal(
            appDataDir: '/tmp/ygg-novel-sync-preview',
            worldId: 'sanguo-bundled',
            chapterId: 'chap-1',
            proposalJson: '{}',
            dryRun: true,
          ),
        );
        gw.actions.clear();

        await tester.pumpWidget(
          MaterialApp(
            theme: YggTheme.light(),
            locale: const Locale('zh'),
            localizationsDelegates: AppLocalizations.localizationsDelegates,
            supportedLocales: AppLocalizations.supportedLocales,
            home: Scaffold(
              body: NovelSyncSheet(
                gateway: gw,
                appDataDir: '/tmp/ygg-novel-sync-preview',
                worldId: 'sanguo-bundled',
                chapter: const NovelChapterMetaModel(
                  id: 'chap-1',
                  title: '第一章 · 涿县榜前',
                  branchId: 'main',
                  volumeTitle: '',
                  order: 1,
                  status: 'draft',
                  anchor: NovelAnchorModel(),
                  wordCount: 42,
                  updatedAt: '2026-12-06T12:00:00Z',
                ),
                settings: await gw.storageLoadSettings('/tmp/ygg-novel-sync-preview'),
                onOpenSettings: () {},
                onApplied: () {},
                initialPreview: preview,
                asDialog: true,
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(gw.syncLlmRequestCount, 0);
        expect(gw.actions, isEmpty);
        expect(find.byKey(const Key('novel-sync-start-button')), findsNothing);
        expect(find.byKey(const Key('novel-sync-apply-button')), findsOneWidget);
        expect(find.text('世界书校验 0 错'), findsOneWidget);
        expect(find.text('地点：望柳茶肆'), findsOneWidget);
      },
    );

    testWidgets(
      'NovelWriter 阅读预览剥离单行与跨行 HTML 注释且编辑态原文无损',
      (WidgetTester tester) async {
        await tester.binding.setSurfaceSize(const Size(412, 892));
        addTearDown(() => tester.binding.setSurfaceSize(null));

        const body =
            '刘备立在招军榜前，望着榜文长叹。\n\n'
            '<!-- 来源存档：sanguo-try，轮次 0–1；以下为扮演实录净文本骨架，请润色改编为正式章节 -->\n'
            '<!--\n作者备注：\n本章需补写张飞出场时的声势。\n-->\n\n'
            '张飞从人群后大踏步走出，声若巨雷。\n';

        final gw = _InMemoryNovelGateway();
        gw.chapterContents['chap-1'] = body;
        await tester.pumpWidget(
          YggdrasillApp(
            gateway: gw,
            appDataDir: '/tmp/ygg-novel-ui-comment',
            initialSettings: gw._settings,
            homeOverride: WorldWorkspacePage(
              gateway: gw,
              appDataDir: '/tmp/ygg-novel-ui-comment',
              worldId: 'sanguo-bundled',
              settings: gw._settings,
              onSettingsUpdated: (_) {},
              themeMode: ThemeMode.light,
              onToggleTheme: () {},
              initialMode: WorldWorkspaceMode.novel,
            ),
          ),
        );
        await tester.pumpAndSettle();

        // 编辑态：正文含单行与跨行 HTML 注释
        final editor = tester.widget<TextField>(
          find.byKey(const Key('novel-body-editor')),
        );
        expect(editor.controller!.text, body);

        // 阅读模式：注释不按字面渲染，正文段落正常保留
        await tester.tap(find.byKey(const Key('novel-toggle-preview-button')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('novel-reading-preview')), findsOneWidget);
        expect(find.textContaining('来源存档'), findsNothing);
        expect(find.textContaining('作者备注'), findsNothing);
        expect(find.textContaining('本章需补写张飞出场时的声势'), findsNothing);
        expect(find.textContaining('刘备立在招军榜前'), findsOneWidget);
        expect(find.textContaining('张飞从人群后大踏步走出'), findsOneWidget);
        expect(tester.takeException(), isNull);

        // 切回编辑模式：正文与注释 100% 无损
        await tester.tap(find.byKey(const Key('novel-toggle-preview-button')));
        await tester.pumpAndSettle();
        final restored = tester.widget<TextField>(
          find.byKey(const Key('novel-body-editor')),
        );
        expect(restored.controller!.text, body);
        expect(gw.chapterContents['chap-1'], body);

        // 纯注释章节：阅读模式渲染空视图不崩溃，切回编辑模式注释仍完整保留
        const commentOnly = '<!-- 只有注释 -->\n<!--\n跨行注释\n-->\n';
        await tester.enterText(
          find.byKey(const Key('novel-body-editor')),
          commentOnly,
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('novel-toggle-preview-button')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('novel-reading-preview')), findsOneWidget);
        expect(find.textContaining('只有注释'), findsNothing);
        expect(find.textContaining('跨行注释'), findsNothing);
        expect(tester.takeException(), isNull);
        await tester.tap(find.byKey(const Key('novel-toggle-preview-button')));
        await tester.pumpAndSettle();
        final afterComments = tester.widget<TextField>(
          find.byKey(const Key('novel-body-editor')),
        );
        expect(afterComments.controller!.text, commentOnly);
      },
    );
  });
}
