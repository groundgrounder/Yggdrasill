import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/bridge/ygg_bridge.dart';
import 'package:yggdrasill_client/features/agent/agent_assistant_panel.dart';
import 'package:yggdrasill_client/features/norms/st_preset_import_dialog.dart';
import 'package:yggdrasill_client/features/novel/novel_adapt_dialog.dart';
import 'package:yggdrasill_client/features/novel/novel_consistency_sheet.dart';
import 'package:yggdrasill_client/features/novel/novel_page.dart';
import 'package:yggdrasill_client/features/novel/novel_sync_sheet.dart';
import 'package:yggdrasill_client/features/play/play_page.dart';
import 'package:yggdrasill_client/features/settings/settings_page.dart';
import 'package:yggdrasill_client/l10n/app_localizations.dart';
import 'package:yggdrasill_client/models/cli_agent_models.dart';
import 'package:yggdrasill_client/models/norms_models.dart';
import 'package:yggdrasill_client/models/novel_models.dart';
import 'package:yggdrasill_client/models/play_models.dart';
import 'package:yggdrasill_client/theme/ygg_controls.dart';
import 'package:yggdrasill_client/theme/ygg_theme.dart';
import 'package:yggdrasill_client/theme/ygg_tokens.dart';
import 'package:yggdrasill_client/widgets/model_effort_controls.dart';

import 'ide_gateway_stub_mixin.dart';

class _FullChainCliGateway with IdeGatewayStubMixin implements YggEngineGateway {
  _FullChainCliGateway({
    CliAgentsConfigModel? initialCliConfig,
    List<AgentSessionSummaryModel>? initialSessions,
    Map<String, AgentSessionTranscriptModel>? initialTranscripts,
  }) : cliConfig = initialCliConfig ?? CliAgentsConfigModel.defaults(),
       sessions = initialSessions ?? <AgentSessionSummaryModel>[],
       transcripts =
           initialTranscripts ?? <String, AgentSessionTranscriptModel>{};

  CliAgentsConfigModel cliConfig;
  final List<CliAgentsConfigModel> savedCliConfigs = <CliAgentsConfigModel>[];
  final List<LlmStreamRequest> llmRequests = <LlmStreamRequest>[];
  final List<AgentRunRequest> agentRequests = <AgentRunRequest>[];
  final List<({String runId, String approvalId, String optionId})>
  approvalResponses =
      <({String runId, String approvalId, String optionId})>[];
  final List<({String runId, String requestId, String responseJson})>
  userInputResponses =
      <({String runId, String requestId, String responseJson})>[];
  final List<String> cancelledAgentRunIds = <String>[];
  final List<bool> mcpReadOnlyQueries = <bool>[];
  final List<({String? query, String? backendFilter})> sessionListQueries =
      <({String? query, String? backendFilter})>[];
  final List<({String sessionId, String title})> renamedSessions =
      <({String sessionId, String title})>[];
  final List<({String sessionId, bool deleteSnapshots})> deletedSessions =
      <({String sessionId, bool deleteSnapshots})>[];
  final List<bool> clearedFinishedDeleteSnapshots = <bool>[];
  int createSessionCalls = 0;
  int testCliCalls = 0;

  List<AgentSessionSummaryModel> sessions;
  Map<String, AgentSessionTranscriptModel> transcripts;
  List<AgentStreamEvent>? nextAgentEvents;
  bool holdAgentStream = false;
  StreamController<AgentStreamEvent>? activeAgentController;

  String nextLlmText = '生成正文';
  String nextLlmJson = '{"summary":"无冲突","issues":[]}';

  @override
  Future<String> cliAgentLoadConfig({required String appDataDir}) async =>
      cliConfig.toJsonString();

  @override
  Future<void> cliAgentSaveConfig({
    required String appDataDir,
    required String configJson,
  }) async {
    cliConfig = CliAgentsConfigModel.fromJsonString(configJson);
    savedCliConfigs.add(cliConfig);
  }

  @override
  Future<String> cliAgentDiscoverPresets() async => jsonEncode(<dynamic>[
    <String, dynamic>{
      'id': 'agy',
      'display_name': 'Antigravity CLI',
      'binary_name': 'agy',
      'executable': '/usr/local/bin/agy',
      'adapter': 'acp',
      'suggested_args': <String>['acp', '--stdio'],
    },
    <String, dynamic>{
      'id': 'codex',
      'display_name': 'Codex',
      'binary_name': 'codex',
      'executable': '/usr/local/bin/codex',
      'adapter': 'codex',
      'suggested_args': <String>['app-server', '--stdio'],
    },
  ]);

  @override
  Future<String> cliAgentTestConnection({
    required String profileJson,
    String? cwd,
  }) async {
    testCliCalls++;
    return jsonEncode(<String, dynamic>{
      'ok': true,
      'elapsed_ms': 42,
      'adapter': 'acp',
      'server_name': 'agy-mock',
      'server_version': '1.0.0',
      'models': <dynamic>[
        <String, dynamic>{
          'id': 'gemini-2.5-pro',
          'name': 'Gemini 2.5 Pro',
          'thought_levels': <dynamic>[
            <String, dynamic>{'id': 'low', 'name': '低'},
            <String, dynamic>{'id': 'high', 'name': '高'},
          ],
        },
        <String, dynamic>{
          'id': 'claude-sonnet-4',
          'name': 'Claude Sonnet 4',
          'thought_levels': <dynamic>[],
        },
      ],
      'current_model_id': 'gemini-2.5-pro',
      'thought_levels': <dynamic>[
        <String, dynamic>{'id': 'low', 'name': '低'},
        <String, dynamic>{'id': 'high', 'name': '高'},
      ],
      'current_thought_level_id': 'high',
      'error': null,
    });
  }

  @override
  Future<String> mcpBuildClientConfig({
    required String appDataDir,
    String? projectDir,
    required bool readOnly,
  }) async {
    mcpReadOnlyQueries.add(readOnly);
    final args = <String>[
      '--app-data-dir',
      appDataDir,
      if (readOnly) '--read-only',
    ];
    final configObj = <String, dynamic>{
      'mcpServers': <String, dynamic>{
        'yggdrasill': <String, dynamic>{
          'command': '/Applications/Yggdrasill.app/Contents/Helpers/yggdrasill-mcp',
          'args': args,
        },
      },
    };
    return jsonEncode(<String, dynamic>{
      'ok': true,
      'source': 'bundled',
      'command': '/Applications/Yggdrasill.app/Contents/Helpers/yggdrasill-mcp',
      'args': args,
      'config_json': const JsonEncoder.withIndent('  ').convert(configObj),
      'mcpServers': configObj['mcpServers'],
    });
  }

  @override
  Stream<LlmStreamEvent> llmStreamChat(LlmStreamRequest request) async* {
    llmRequests.add(request);
    final isJson = request.responseMode != LlmResponseMode.text;
    final body = isJson ? nextLlmJson : nextLlmText;
    yield LlmStreamEvent(
      requestId: request.requestId,
      kind: LlmStreamEventKind.delta,
      delta: body,
    );
    yield LlmStreamEvent(
      requestId: request.requestId,
      kind: LlmStreamEventKind.done,
      delta: '',
      finishReason: 'stop',
    );
  }

  @override
  Future<bool> llmCancelStream(String requestId) async => true;

  @override
  Future<void> storageSaveSettings({
    required String appDataDir,
    required AppSettings settings,
  }) async {}

  @override
  Future<String> storagePrepareTurnContext({
    required String appDataDir,
    required String worldId,
    required String input,
  }) async => '{"rendered":"system prompt"}';

  @override
  Future<String> storagePrepareBookkeeperPrompt({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
  }) async => jsonEncode(<String, dynamic>{
    'system': 'keeper system',
    'user': 'keeper user',
    'schema': <String, dynamic>{'type': 'object'},
    'promptGuide': '',
  });

  @override
  Future<String> storageLoadWorldSession({
    required String appDataDir,
    required String worldId,
  }) async =>
      '{"meta":{"id":"$worldId","title":"雾港","subtitle":"","source_type":"sandbox","created_at":"2026-12-26T00:00:00Z","updated_at":"2026-12-26T00:00:00Z","active_save_id":"main","current_floor":1,"current_time":"0001","current_location":"灯塔","pending_growth_count":0,"has_origin_card":false,"novel_chapter_count":0},"save":{"save_id":"main","name":"默认存档","session":{"currentFloor":1},"state":{},"floors":[{"floor":0,"timestamp":"2026-12-26T00:00:00Z","input":"","narration":"海雾弥漫。"},{"floor":1,"timestamp":"2026-12-26T00:01:00Z","input":"走向灯塔","narration":"雾港钟声响起。"}],"chat_lines":[],"growth_inbox":[],"updated_at":"2026-12-26T00:01:00Z"},"saves":[]}';

  @override
  Future<String> storageInspectWorldGraph({
    required String appDataDir,
    required String worldId,
  }) async =>
      '{"nodes":[],"edges":[],"worldlines":[],"characters":[],"locations":[],"events":[]}';

  @override
  Future<String> storageCommitTurn({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
    required String keepJsonText,
    bool allowPartial = false,
  }) async =>
      '{"meta":{"id":"$worldId","title":"雾港","subtitle":"","source_type":"sandbox","created_at":"2026-12-26T00:00:00Z","updated_at":"2026-12-26T00:00:00Z","active_save_id":"main","current_floor":1,"current_time":"0001","current_location":"灯塔","pending_growth_count":0,"has_origin_card":false,"novel_chapter_count":0},"save":{"save_id":"main","name":"默认存档","session":{"currentFloor":1},"state":{},"floors":[{"floor":0,"timestamp":"2026-12-26T00:00:00Z","input":"","narration":"海雾弥漫。"},{"floor":1,"timestamp":"2026-12-26T00:01:00Z","input":"$input","narration":"$narration"}],"chat_lines":[],"growth_inbox":[],"updated_at":"2026-12-26T00:01:00Z"},"saves":[]}';

  @override
  Future<String> storageCommitNarrationOnly({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
    required String warning,
  }) => storageCommitTurn(
    appDataDir: appDataDir,
    worldId: worldId,
    input: input,
    narration: narration,
    keepJsonText: '{}',
  );

  @override
  Future<String> novelPreparePovContext({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    required String instruction,
  }) async => jsonEncode(<String, dynamic>{
    'visibleFacts': <String, dynamic>{
      'worldline': 'main',
      'currentTime': '0001',
      'povMode': 'omniscient',
      'characters': <dynamic>[],
      'occurredEvents': <dynamic>[],
    },
    'anchor': <String, dynamic>{},
    'excludedFutureEventCount': 0,
    'messages': <dynamic>[
      <String, String>{'role': 'user', 'content': '续写'},
    ],
  });

  @override
  Future<String> novelSaveChapter({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    String? title,
    String? status,
    String? anchorJson,
    String? content,
  }) async => '{}';

  @override
  Future<List<SaveSlotSummary>> storageListSaves({
    required String appDataDir,
    required String worldId,
  }) async => const <SaveSlotSummary>[
    SaveSlotSummary(
      saveId: 'main',
      name: '默认存档',
      currentFloor: 2,
      currentTime: '0001',
      updatedAt: '2026-12-26T00:00:00Z',
      isActive: true,
    ),
  ];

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
  }) async => jsonEncode(<String, dynamic>{
    'totalFloors': 2,
    'availableRange': <String, int>{'minFloor': 0, 'maxFloor': 2},
    'plan': <dynamic>[
      <String, dynamic>{
        'index': 0,
        'title': '第一章',
        'fromFloor': 0,
        'toFloor': 2,
        'floorCount': 2,
        'anchorTime': '0001',
        'anchorLocation': '灯塔',
        'summary': '开局',
        'charCount': 50,
      },
    ],
    'selectedSection': <String, dynamic>{
      'index': 0,
      'title': '第一章',
      'fromFloor': 0,
      'toFloor': 2,
      'floorCount': 2,
      'anchorTime': '0001',
      'anchorLocation': '灯塔',
      'summary': '开局',
      'charCount': 50,
    },
    'messages': <dynamic>[
      <String, String>{'role': 'user', 'content': '改编'},
    ],
  });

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
  }) async =>
      '{"world_id":"$worldId","world_title":"雾港","manifest":{"book_title":"雾港","author_note":"","default_style":"","chapters":[],"updated_at":"2026-12-26T00:00:00Z"},"branches":[],"active_chapter_id":null,"active_content":""}';

  @override
  Future<String> novelPrepareSyncPrompt({
    required String appDataDir,
    required String worldId,
    required String chapterId,
  }) async => jsonEncode(<String, dynamic>{
    'ok': true,
    'chapterPath': '小说/001.md',
    'messages': <dynamic>[
      <String, String>{'role': 'user', 'content': '提取设定'},
    ],
    'schema': <String, dynamic>{'type': 'object'},
  });

  @override
  Future<String> novelApplySyncProposal({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    required String proposalJson,
    required bool dryRun,
  }) async => jsonEncode(<String, dynamic>{
    'ok': true,
    'dryRun': dryRun,
    'applied': <String, dynamic>{
      'newRoles': <dynamic>[],
      'newEntries': <dynamic>[],
      'dynamicEvents': <dynamic>[],
      'confirmEvents': <dynamic>[],
    },
    'writtenFiles': <String, String>{},
    'deletedFiles': <String>[],
    'movedFiles': <String>[],
    'checkSummary': <String, int>{'错误': 0},
  });

  @override
  Future<String> normsBuildStConvertPrompt({
    required String payloadJson,
  }) async => jsonEncode(<String, dynamic>{
    'ok': true,
    'messages': <dynamic>[
      <String, String>{'role': 'user', 'content': '整理预设'},
    ],
    'schema': <String, dynamic>{},
  });

  @override
  Future<String> normsParseStConvertResponse({
    required String rawText,
    String optionsJson = '{}',
  }) async => jsonEncode(<String, dynamic>{
    'ok': true,
    'drafts': <String, dynamic>{
      'textNorms': <String, dynamic>{
        'enabled': true,
        'name': 'norm-1',
        'title': '规范一',
        'summary': '',
        'body': '正文规则',
        'markdown': '正文规则',
      },
      'style': <String, dynamic>{
        'enabled': false,
        'name': 'style-1',
        'title': '文风一',
        'summary': '',
        'pov': '',
        'length': '',
        'body': '',
        'markdown': '',
      },
      'narrator': <String, dynamic>{
        'enabled': false,
        'name': 'nar-1',
        'title': '旁白一',
        'role': '',
        'traits': '',
        'voice': '',
        'body': '',
        'markdown': '',
      },
    },
    'droppedNotes': <String>[],
    'warnings': <String>[],
  });

  @override
  Future<String> normsParseStPreset({
    String? sourcePath,
    String? fileName,
    Uint8List? rawBytes,
  }) async => jsonEncode(<String, dynamic>{
    'ok': true,
    'enabledEntries': <dynamic>[
      <String, dynamic>{
        'id': 'e1',
        'name': '基础规则',
        'charCount': 12,
        'cleanedContent': '保持叙事连贯。',
        'categoryHint': '文本规范',
        'enabled': true,
        'flags': <String, bool>{},
      },
    ],
    'disabledEntries': <dynamic>[],
    'filteredEntries': <dynamic>[],
    'filteredBreakdown': <String, int>{},
    'sampling': <String, dynamic>{},
    'summary': <String, dynamic>{
      'sourceName': 'test-preset',
      'totalPrompts': 1,
      'enabledCount': 1,
      'disabledCount': 0,
      'filteredCount': 0,
      'enabledTotalChars': 12,
      'unwrappedVarCount': 0,
      'hasExtensions': false,
      'regexScriptCount': 0,
      'strippedExtensionsBytes': 0,
      'warnings': <String>[],
    },
  });

  @override
  Future<String> agentListSessions({
    required String appDataDir,
    required AgentProjectTarget target,
    String? query,
    String? backendFilter,
  }) async {
    sessionListQueries.add((query: query, backendFilter: backendFilter));
    final needle = query?.trim().toLowerCase() ?? '';
    final filter = backendFilter?.trim().toLowerCase() ?? '';
    final filtered = sessions.where((AgentSessionSummaryModel s) {
      if (filter.isNotEmpty && filter != 'all' && s.backend != filter) {
        return false;
      }
      if (needle.isNotEmpty) {
        return s.title.toLowerCase().contains(needle);
      }
      return true;
    }).toList();
    return jsonEncode(
      filtered
          .map(
            (s) => <String, dynamic>{
              'session_id': s.sessionId,
              'title': s.title,
              'title_customized': s.titleCustomized,
              'backend': s.backend,
              'cli_preset_id': s.cliPresetId,
              'cli_adapter': s.cliAdapter,
              'model': s.model,
              'created_at': s.createdAt,
              'updated_at': s.updatedAt,
              'turn_count': s.turnCount,
              'snapshot_ids': s.snapshotIds,
              'is_running': s.isRunning,
            },
          )
          .toList(),
    );
  }

  @override
  Future<String> agentCreateSession({
    required String appDataDir,
    required AgentProjectTarget target,
    String? optionsJson,
  }) async {
    createSessionCalls++;
    final id = 'sess-created-$createSessionCalls';
    final opts = optionsJson != null && optionsJson.trim().isNotEmpty
        ? jsonDecode(optionsJson) as Map<String, dynamic>
        : <String, dynamic>{};
    final created = AgentSessionSummaryModel(
      sessionId: id,
      title: '新对话',
      backend: (opts['backend'] ?? 'api').toString(),
      cliPresetId: opts['cli_preset_id']?.toString(),
      cliAdapter: opts['cli_adapter']?.toString(),
      createdAt: '2026-12-26T12:00:00Z',
      updatedAt: '2026-12-26T12:00:00Z',
    );
    sessions = <AgentSessionSummaryModel>[created, ...sessions];
    return jsonEncode(<String, dynamic>{
      'session_id': created.sessionId,
      'title': created.title,
      'title_customized': false,
      'backend': created.backend,
      'cli_preset_id': created.cliPresetId,
      'cli_adapter': created.cliAdapter,
      'created_at': created.createdAt,
      'updated_at': created.updatedAt,
      'turn_count': 0,
      'snapshot_ids': <String>[],
      'is_running': false,
    });
  }

  @override
  Future<String> agentLoadSession({
    required String appDataDir,
    required AgentProjectTarget target,
    required String sessionId,
  }) async {
    final t = transcripts[sessionId];
    if (t == null) {
      return jsonEncode(<String, dynamic>{
        'session': <String, dynamic>{
          'session_id': sessionId,
          'title': '新对话',
          'backend': 'api',
          'created_at': '',
          'updated_at': '',
          'turn_count': 0,
          'snapshot_ids': <String>[],
          'is_running': false,
        },
        'turns': <dynamic>[],
        'truncated': false,
      });
    }
    return jsonEncode(<String, dynamic>{
      'session': <String, dynamic>{
        'session_id': t.session.sessionId,
        'title': t.session.title,
        'title_customized': t.session.titleCustomized,
        'backend': t.session.backend,
        'cli_preset_id': t.session.cliPresetId,
        'cli_adapter': t.session.cliAdapter,
        'created_at': t.session.createdAt,
        'updated_at': t.session.updatedAt,
        'turn_count': t.session.turnCount,
        'snapshot_ids': t.session.snapshotIds,
        'is_running': t.session.isRunning,
      },
      'turns': t.turns
          .map(
            (turn) => <String, dynamic>{
              'turn_id': turn.turnId,
              'user_prompt': turn.userPrompt,
              'assistant_text': turn.assistantText,
              'thought_text': turn.thoughtText,
              'activities': <dynamic>[],
              'steps': turn.steps,
              'step_limit_reached': turn.stepLimitReached,
              'cancelled': turn.cancelled,
              'error_message': turn.errorMessage,
              'created_at': turn.createdAt,
            },
          )
          .toList(),
      'truncated': t.truncated,
    });
  }

  @override
  Future<String> agentRenameSession({
    required String appDataDir,
    required AgentProjectTarget target,
    required String sessionId,
    required String title,
  }) async {
    renamedSessions.add((sessionId: sessionId, title: title));
    sessions = sessions
        .map(
          (s) => s.sessionId == sessionId
              ? AgentSessionSummaryModel(
                  sessionId: s.sessionId,
                  title: title,
                  titleCustomized: true,
                  backend: s.backend,
                  cliPresetId: s.cliPresetId,
                  cliAdapter: s.cliAdapter,
                  createdAt: s.createdAt,
                  updatedAt: s.updatedAt,
                  turnCount: s.turnCount,
                  snapshotIds: s.snapshotIds,
                  isRunning: s.isRunning,
                )
              : s,
        )
        .toList();
    final updated = sessions.firstWhere((s) => s.sessionId == sessionId);
    return jsonEncode(<String, dynamic>{
      'session_id': updated.sessionId,
      'title': updated.title,
      'title_customized': true,
      'backend': updated.backend,
      'cli_preset_id': updated.cliPresetId,
      'cli_adapter': updated.cliAdapter,
      'created_at': updated.createdAt,
      'updated_at': updated.updatedAt,
      'turn_count': updated.turnCount,
      'snapshot_ids': updated.snapshotIds,
      'is_running': updated.isRunning,
    });
  }

  @override
  Future<String> agentDeleteSession({
    required String appDataDir,
    required AgentProjectTarget target,
    required String sessionId,
    required bool deleteSnapshots,
  }) async {
    deletedSessions.add((sessionId: sessionId, deleteSnapshots: deleteSnapshots));
    sessions = sessions.where((s) => s.sessionId != sessionId).toList();
    return jsonEncode(<String, dynamic>{
      'deleted_session_ids': <String>[sessionId],
      'skipped_running_session_ids': <String>[],
      'deleted_snapshot_ids': deleteSnapshots ? <String>['snap-1'] : <String>[],
      'retained_shared_snapshot_ids': <String>[],
    });
  }

  @override
  Future<String> agentClearFinishedSessions({
    required String appDataDir,
    required AgentProjectTarget target,
    required bool deleteSnapshots,
  }) async {
    clearedFinishedDeleteSnapshots.add(deleteSnapshots);
    final deleted = sessions
        .where((s) => !s.isRunning)
        .map((s) => s.sessionId)
        .toList();
    final skipped = sessions
        .where((s) => s.isRunning)
        .map((s) => s.sessionId)
        .toList();
    sessions = sessions.where((s) => s.isRunning).toList();
    return jsonEncode(<String, dynamic>{
      'deleted_session_ids': deleted,
      'skipped_running_session_ids': skipped,
      'deleted_snapshot_ids': deleteSnapshots ? <String>['snap-a'] : <String>[],
      'retained_shared_snapshot_ids': <String>[],
    });
  }

  @override
  Stream<AgentStreamEvent> agentRunTurn(AgentRunRequest request) {
    agentRequests.add(request);
    if (holdAgentStream) {
      final ctrl = StreamController<AgentStreamEvent>();
      activeAgentController = ctrl;
      if (nextAgentEvents != null) {
        Future<void>.microtask(() {
          for (final ev in nextAgentEvents!) {
            if (!ctrl.isClosed) ctrl.add(ev);
          }
        });
      }
      return ctrl.stream;
    }
    final events = nextAgentEvents ??
        const <AgentStreamEvent>[
          AgentStreamEvent.done(
            summary: '完成',
            steps: 1,
            stepLimitReached: false,
          ),
        ];
    return Stream<AgentStreamEvent>.fromIterable(events);
  }

  @override
  Future<bool> agentRespondApproval({
    required String runId,
    required String approvalId,
    required String optionId,
  }) async {
    approvalResponses.add((
      runId: runId,
      approvalId: approvalId,
      optionId: optionId,
    ));
    return true;
  }

  @override
  Future<bool> agentRespondUserInput({
    required String runId,
    required String requestId,
    required String responseJson,
  }) async {
    userInputResponses.add((
      runId: runId,
      requestId: requestId,
      responseJson: responseJson,
    ));
    return true;
  }

  @override
  Future<bool> agentCancelRun(String runId) async {
    cancelledAgentRunIds.add(runId);
    final ctrl = activeAgentController;
    if (ctrl != null && !ctrl.isClosed) {
      ctrl.add(const AgentStreamEvent.cancelled());
      await ctrl.close();
    }
    return true;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

AppSettings _emptyApiSettings({
  bool separateBookkeeper = false,
  String themePreset = 'gallery',
}) => AppSettings(
  themeMode: 'light',
  themePreset: themePreset,
  fontSize: 16,
  lineHeight: 1.75,
  primaryModel: const ModelProfile(
    baseUrl: '',
    apiKey: '',
    model: '',
    availableModels: <String>[],
  ),
  separateBookkeeper: separateBookkeeper,
  bookkeeperModel: const ModelProfile(
    baseUrl: '',
    apiKey: '',
    model: '',
    availableModels: <String>[],
  ),
  bookkeeperResponseMode: 'prompt_json',
  recentLocalProjects: const <RecentLocalProject>[],
  allowEditBuiltinSkills: false,
);

Widget _wrap(
  Widget child, {
  TargetPlatform platform = TargetPlatform.macOS,
  YggThemePreset preset = YggThemePreset.gallery,
  ThemeMode themeMode = ThemeMode.light,
}) {
  return MaterialApp(
    theme: YggTheme.light(preset: preset, platform: platform),
    darkTheme: YggTheme.dark(preset: preset, platform: platform),
    themeMode: themeMode,
    locale: const Locale('zh'),
    localizationsDelegates: const <LocalizationsDelegate<dynamic>>[
      AppLocalizations.delegate,
      GlobalMaterialLocalizations.delegate,
      GlobalWidgetsLocalizations.delegate,
      GlobalCupertinoLocalizations.delegate,
    ],
    supportedLocales: const <Locale>[Locale('zh')],
    home: child,
  );
}

WorldSessionBundle _samplePlaySession() => WorldSessionBundle.parse(
  '{"meta":{"id":"w1","title":"雾港","subtitle":"","source_type":"sandbox","created_at":"2026-12-26T00:00:00Z","updated_at":"2026-12-26T00:00:00Z","active_save_id":"main","current_floor":0,"current_time":"0001","current_location":"灯塔","pending_growth_count":0,"has_origin_card":false,"novel_chapter_count":0},"save":{"save_id":"main","name":"默认存档","session":{"currentFloor":0},"state":{},"floors":[{"floor":0,"timestamp":"2026-12-26T00:00:00Z","input":"","narration":"海雾弥漫。"}],"chat_lines":[],"growth_inbox":[],"updated_at":"2026-12-26T00:00:00Z"},"saves":[]}',
);

NovelWorkspaceModel _sampleNovelWorkspace() => NovelWorkspaceModel.parse(
  '{"world_id":"w1","world_title":"雾港","manifest":{"book_title":"雾港","author_note":"","default_style":"","chapters":[{"id":"ch-1","file_path":"小说/001.md","title":"第一章","branch_id":"main","volume_title":"","order":1,"status":"draft","accounted":false,"anchor":{},"word_count":10,"updated_at":"2026-12-26T00:00:00Z"}],"updated_at":"2026-12-26T00:00:00Z"},"branches":[],"active_chapter_id":"ch-1","active_content":"雨落下来。"}',
);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('CLI dual backend settings & MCP export', () {
    testWidgets(
      '桌面端设置页切换 API/CLI 保留字段、测试连接刷新缓存模型、复制 MCP 配置',
      (WidgetTester tester) async {
        tester.view.physicalSize = const Size(1280, 900);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.reset);

        String? copiedText;
        tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
          SystemChannels.platform,
          (MethodCall call) async {
            if (call.method == 'Clipboard.setData') {
              copiedText = (call.arguments as Map)['text']?.toString();
            }
            return null;
          },
        );
        addTearDown(
          () => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
            SystemChannels.platform,
            null,
          ),
        );

        final gw = _FullChainCliGateway();
        final apiSettings = const AppSettings(
          themeMode: 'light',
          themePreset: 'gallery',
          fontSize: 16,
          lineHeight: 1.75,
          primaryModel: ModelProfile(
            baseUrl: 'https://api.example.com/v1',
            apiKey: 'sk-keep-me',
            model: 'gpt-4o',
            availableModels: <String>[],
          ),
          separateBookkeeper: false,
          bookkeeperModel: ModelProfile(
            baseUrl: '',
            apiKey: '',
            model: '',
            availableModels: <String>[],
          ),
          bookkeeperResponseMode: 'prompt_json',
          recentLocalProjects: <RecentLocalProject>[],
          allowEditBuiltinSkills: false,
        );

        await tester.pumpWidget(
          _wrap(
            SettingsPage(
              gateway: gw,
              appDataDir: '/tmp/app-data',
              initialSettings: apiSettings,
              onSettingsUpdated: (_) {},
              themeMode: ThemeMode.light,
              onToggleTheme: () {},
              cliDesktopOverride: true,
            ),
            platform: TargetPlatform.macOS,
          ),
        );
        await tester.pumpAndSettle();

        // 切换至本机 CLI
        expect(
          find.byKey(const Key('settings-primary-backend-segmented')),
          findsOneWidget,
        );
        await tester.tap(find.byKey(const Key('settings-primary-backend-cli')));
        await tester.pumpAndSettle();
        expect(gw.cliConfig.primaryBackend, kCliBackendCli);
        expect(
          find.byKey(const Key('settings-primary-cli-editor')),
          findsOneWidget,
        );

        // 打开预设下拉，确认内置预设已标明检测状态与自定义命令
        await tester.tap(
          find.byKey(const Key('settings-primary-cli-preset-dropdown')),
        );
        await tester.pumpAndSettle();
        expect(find.textContaining('已检测'), findsWidgets);
        expect(find.textContaining('未安装'), findsWidgets);
        expect(
          find.byKey(const Key('settings-primary-cli-preset-opt-custom')),
          findsOneWidget,
        );
        await tester.tap(
          find.byKey(const Key('settings-primary-cli-preset-opt-agy')),
        );
        await tester.pumpAndSettle();

        // 点击测试连接刷新缓存模型与思考档位
        await tester.tap(find.byKey(const Key('settings-test-connection-button')));
        await tester.pumpAndSettle();
        expect(gw.testCliCalls, 1);
        expect(gw.cliConfig.primaryCli.cachedModels, <String>[
          'gemini-2.5-pro',
          'claude-sonnet-4',
        ]);
        expect(gw.cliConfig.primaryCli.cachedThoughtLevels, <String>[
          'low',
          'high',
        ]);
        expect(find.textContaining('42 毫秒'), findsOneWidget);

        // 切回 API 接口，原有 URL / Key 完整保留
        await tester.tap(find.byKey(const Key('settings-primary-backend-api')));
        await tester.pumpAndSettle();
        final urlField = tester.widget<TextField>(
          find.byKey(const Key('settings-primary-url')),
        );
        final keyField = tester.widget<TextField>(
          find.byKey(const Key('settings-primary-key')),
        );
        expect(urlField.controller!.text, 'https://api.example.com/v1');
        expect(keyField.controller!.text, 'sk-keep-me');

        // 展开进阶设置并启用独立后台模型，桌面端同样展示 API/CLI 切换
        await tester.ensureVisible(find.byKey(const Key('settings-advanced-tile')));
        await tester.tap(find.byKey(const Key('settings-advanced-tile')));
        await tester.pumpAndSettle();
        await tester.ensureVisible(
          find.byKey(const Key('settings-separate-bookkeeper-switch')),
        );
        await tester.tap(
          find.byKey(const Key('settings-separate-bookkeeper-switch')),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('settings-keeper-backend-cli')));
        await tester.pumpAndSettle();
        expect(gw.cliConfig.bookkeeperBackend, kCliBackendCli);

        // MCP 配置预览、只读切换与复制
        await tester.ensureVisible(find.byKey(const Key('settings-mcp-card')));
        await tester.tap(find.byKey(const Key('settings-mcp-readonly-switch')));
        await tester.pumpAndSettle();
        expect(gw.mcpReadOnlyQueries, contains(false));
        expect(gw.mcpReadOnlyQueries.last, true);
        await tester.tap(find.byKey(const Key('settings-mcp-copy-button')));
        await tester.pumpAndSettle();
        expect(copiedText, contains('mcpServers'));
        expect(copiedText, contains('--read-only'));
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets('移动端设置页隐藏本机 CLI 分段条与外部 MCP 卡片', (
      WidgetTester tester,
    ) async {
      final gw = _FullChainCliGateway();
      await tester.pumpWidget(
        _wrap(
          SettingsPage(
            gateway: gw,
            appDataDir: '/tmp/app-data',
            initialSettings: _emptyApiSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            cliDesktopOverride: false,
          ),
          platform: TargetPlatform.android,
        ),
      );
      await tester.pumpAndSettle();

      expect(
        find.byKey(const Key('settings-primary-backend-segmented')),
        findsNothing,
      );
      expect(find.byKey(const Key('settings-mcp-card')), findsNothing);
      expect(tester.takeException(), isNull);
    });
  });

  group('Full-chain ygg-cli:// routing across generation entry points', () {
    CliAgentsConfigModel cliBothConfig() => const CliAgentsConfigModel(
      primaryBackend: kCliBackendCli,
      bookkeeperBackend: kCliBackendCli,
      permissionMode: kCliPermInteractive,
      primaryCli: CliAgentProfileModel(
        presetId: 'agy',
        adapter: kCliAdapterAcp,
        model: 'gemini-2.5-pro',
        thoughtLevel: 'high',
        cachedModels: <String>['gemini-2.5-pro', 'claude-sonnet-4'],
        cachedThoughtLevels: <String>['low', 'high'],
      ),
      bookkeeperCli: CliAgentProfileModel(
        presetId: 'omp',
        adapter: kCliAdapterAcp,
        model: 'omp-fast',
      ),
    );

    testWidgets(
      'PlayPage 主力与后台模型均走 ygg-cli:// 路由且不报未配置模型',
      (WidgetTester tester) async {
        tester.view.physicalSize = const Size(1280, 860);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.reset);

        final gw = _FullChainCliGateway(initialCliConfig: cliBothConfig())
          ..nextLlmText = '雾港钟声响起。'
          ..nextLlmJson = '{"keep":{},"growth":[]}';
        final settings = _emptyApiSettings(separateBookkeeper: true);

        await tester.pumpWidget(
          _wrap(
            PlayPage(
              gateway: gw,
              appDataDir: '/tmp/app-data',
              worldId: 'w1',
              settings: settings,
              onSettingsUpdated: (_) {},
              themeMode: ThemeMode.light,
              onToggleTheme: () {},
              initialSession: _samplePlaySession(),
            ),
            platform: TargetPlatform.macOS,
          ),
        );
        await tester.pumpAndSettle();

        await tester.enterText(
          find.byKey(const Key('play-input-field')),
          '走向灯塔',
        );
        await tester.tap(find.byKey(const Key('play-send-button')));
        await tester.pumpAndSettle();

        expect(gw.llmRequests.length, 2);
        expect(gw.llmRequests[0].endpointUrl, 'ygg-cli://primary');
        expect(gw.llmRequests[0].extraHeaders, <(String, String)>[
          ('x-ygg-app-data-dir', '/tmp/app-data'),
        ]);
        expect(gw.llmRequests[1].endpointUrl, 'ygg-cli://bookkeeper');
        expect(gw.llmRequests[1].extraHeaders, <(String, String)>[
          ('x-ygg-app-data-dir', '/tmp/app-data'),
        ]);
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'NovelPage、NovelPlayAdaptDialog、NovelConsistencySheet、NovelSyncSheet、StPresetImportDialog 均路由至 ygg-cli://',
      (WidgetTester tester) async {
        tester.view.physicalSize = const Size(1280, 860);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.reset);

        // 1. NovelPage 续写
        final gwNovel = _FullChainCliGateway(initialCliConfig: cliBothConfig());
        await tester.pumpWidget(
          _wrap(
            NovelPage(
              gateway: gwNovel,
              appDataDir: '/tmp/app-data',
              worldId: 'w1',
              settings: _emptyApiSettings(),
              onSettingsUpdated: (_) {},
              themeMode: ThemeMode.light,
              onToggleTheme: () {},
              embeddedInIde: true,
              initialWorkspace: _sampleNovelWorkspace(),
            ),
            platform: TargetPlatform.macOS,
          ),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('novel-tool-pov-continue')));
        await tester.pumpAndSettle();
        expect(gwNovel.llmRequests.length, 1);
        expect(gwNovel.llmRequests.single.endpointUrl, 'ygg-cli://primary');
        expect(gwNovel.llmRequests.single.extraHeaders, <(String, String)>[
          ('x-ygg-app-data-dir', '/tmp/app-data'),
        ]);

        // 2. NovelPlayAdaptDialog (推入 Dialog 避免 pop 清空 Navigator)
        final gwAdapt = _FullChainCliGateway(initialCliConfig: cliBothConfig());
        await tester.pumpWidget(
          _wrap(
            Builder(
              builder: (BuildContext ctx) => Scaffold(
                body: Center(
                  child: TextButton(
                    key: const Key('open-adapt-btn'),
                    onPressed: () => showDialog<void>(
                      context: ctx,
                      builder: (_) => NovelPlayAdaptDialog(
                        gateway: gwAdapt,
                        appDataDir: '/tmp/app-data',
                        worldId: 'w1',
                        settings: _emptyApiSettings(),
                        targetBranchId: 'main',
                        onOpenSettings: () {},
                      ),
                    ),
                    child: const Text('open'),
                  ),
                ),
              ),
            ),
            platform: TargetPlatform.macOS,
          ),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('open-adapt-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('adapt-generate-button')));
        await tester.pumpAndSettle();
        expect(gwAdapt.llmRequests.single.endpointUrl, 'ygg-cli://primary');
        expect(gwAdapt.llmRequests.single.extraHeaders, <(String, String)>[
          ('x-ygg-app-data-dir', '/tmp/app-data'),
        ]);

        // 3. NovelConsistencySheet (开启独立后台 CLI 模型 -> ygg-cli://bookkeeper)
        final gwCheck = _FullChainCliGateway(initialCliConfig: cliBothConfig())
          ..nextLlmJson = '{"summary":"一切正常","issues":[]}';
        final report = NovelConsistencyReportModel.parse(
          jsonEncode(<String, dynamic>{
            'anchorTime': '0001',
            'deterministicIssues': <dynamic>[],
            'stats': <String, int>{
              'checkedFutureEvents': 1,
              'checkedCharacters': 1,
            },
            'deepCheckMessages': <dynamic>[
              <String, String>{'role': 'user', 'content': '深校'},
            ],
            'deepCheckSchema': <String, dynamic>{'type': 'object'},
          }),
        );
        await tester.pumpWidget(
          _wrap(
            Scaffold(
              body: NovelConsistencySheet(
                gateway: gwCheck,
                appDataDir: '/tmp/app-data',
                settings: _emptyApiSettings(separateBookkeeper: true),
                report: report,
                asDialog: true,
                onOpenSettings: () {},
              ),
            ),
            platform: TargetPlatform.macOS,
          ),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('novel-run-deep-check-button')));
        await tester.pumpAndSettle();
        expect(gwCheck.llmRequests.single.endpointUrl, 'ygg-cli://bookkeeper');
        expect(gwCheck.llmRequests.single.extraHeaders, <(String, String)>[
          ('x-ygg-app-data-dir', '/tmp/app-data'),
        ]);

        // 4. NovelSyncSheet (未开启独立后台模型 -> 跟随主力 ygg-cli://primary)
        final gwSync = _FullChainCliGateway(initialCliConfig: cliBothConfig())
          ..nextLlmJson = '{}';
        final chapter = _sampleNovelWorkspace().chapters.first;
        await tester.pumpWidget(
          _wrap(
            Scaffold(
              body: NovelSyncSheet(
                gateway: gwSync,
                appDataDir: '/tmp/app-data',
                worldId: 'w1',
                chapter: chapter,
                settings: _emptyApiSettings(separateBookkeeper: false),
                asDialog: true,
                onOpenSettings: () {},
                onApplied: () {},
              ),
            ),
            platform: TargetPlatform.macOS,
          ),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('novel-sync-start-button')));
        await tester.pumpAndSettle();
        expect(gwSync.llmRequests.single.endpointUrl, 'ygg-cli://primary');
        expect(gwSync.llmRequests.single.extraHeaders, <(String, String)>[
          ('x-ygg-app-data-dir', '/tmp/app-data'),
        ]);

        // 5. StPresetImportDialog
        final gwSt = _FullChainCliGateway(initialCliConfig: cliBothConfig())
          ..nextLlmJson = '{"ok":true}';
        final overview = NormsOverviewModel.parse(
          '{"ok":true,"config":{"文本规范":"关闭","文风":"不限定"},"projectConfig":{"文本规范":"关闭","文风":"不限定"},"hasConfig":false,"hasNormsDir":false,"projectScopeAvailable":true,"globalRoot":"","presets":{"文本规范":[],"文风":[],"旁白":[]}}',
        );
        await tester.pumpWidget(
          _wrap(
            Scaffold(
              body: StPresetImportDialog(
                gateway: gwSt,
                appDataDir: '/tmp/app-data',
                worldId: 'w1',
                initialOverview: overview,
                initialSettings: _emptyApiSettings(),
                pickStPresetFile: () async => StPresetPickedFile(
                  name: 'preset.json',
                  bytes: Uint8List.fromList(utf8.encode('{}')),
                ),
              ),
            ),
            platform: TargetPlatform.macOS,
          ),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('st-import-pick-file-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('st-import-next-btn')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('st-ai-convert-btn')));
        await tester.pumpAndSettle();
        expect(gwSt.llmRequests.single.endpointUrl, 'ygg-cli://primary');
        expect(gwSt.llmRequests.single.extraHeaders, <(String, String)>[
          ('x-ygg-app-data-dir', '/tmp/app-data'),
        ]);

        // 6. ModelEffortControls CLI 模式切换与刷新
        final gwCtrl = _FullChainCliGateway(initialCliConfig: cliBothConfig());
        await tester.pumpWidget(
          _wrap(
            Scaffold(
              body: ModelEffortControls(
                gateway: gwCtrl,
                appDataDir: '/tmp/app-data',
                settings: _emptyApiSettings(),
                onSettingsUpdated: (_) {},
                onOpenSettings: () {},
                keyPrefix: 'test-cli',
                cliDesktopOverride: true,
              ),
            ),
            platform: TargetPlatform.macOS,
          ),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('test-cli-model-dropdown')));
        await tester.pumpAndSettle();
        await tester.tap(
          find.byKey(const Key('test-cli-model-opt-claude-sonnet-4')),
        );
        await tester.pumpAndSettle();
        expect(gwCtrl.cliConfig.primaryCli.model, 'claude-sonnet-4');
        await tester.tap(find.byKey(const Key('test-cli-model-dropdown')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('test-cli-model-opt-refresh')));
        await tester.pumpAndSettle();
        expect(gwCtrl.testCliCalls, 1);
        expect(tester.takeException(), isNull);
      },
    );
  });

  group('AgentAssistantPanel sessions, CLI controls, thought & inline approval', () {
    testWidgets(
      '桌面端 CLI 模式支持思考折叠、内联审批放行、权限切换与多会话管理',
      (WidgetTester tester) async {
        tester.view.physicalSize = const Size(480, 720);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.reset);

        const finishedSession = AgentSessionSummaryModel(
          sessionId: 'sess-old',
          title: '旧的设定整理',
          backend: kCliBackendCli,
          cliPresetId: 'agy',
          createdAt: '2026-12-26T09:00:00Z',
          updatedAt: '2026-12-26T09:30:00Z',
          turnCount: 1,
        );
        const runningSession = AgentSessionSummaryModel(
          sessionId: 'sess-run',
          title: '进行中的推演',
          backend: kCliBackendApi,
          createdAt: '2026-12-26T08:00:00Z',
          updatedAt: '2026-12-26T08:30:00Z',
          turnCount: 2,
          isRunning: true,
        );
        final gw = _FullChainCliGateway(
          initialCliConfig: const CliAgentsConfigModel(
            primaryBackend: kCliBackendCli,
            bookkeeperBackend: kCliBackendApi,
            permissionMode: kCliPermInteractive,
            primaryCli: CliAgentProfileModel(
              presetId: 'agy',
              adapter: kCliAdapterAcp,
              model: 'gemini-2.5-pro',
              cachedModels: <String>['gemini-2.5-pro'],
            ),
            bookkeeperCli: CliAgentProfileModel(
              presetId: 'omp',
              adapter: kCliAdapterAcp,
            ),
          ),
          initialSessions: const <AgentSessionSummaryModel>[
            finishedSession,
            runningSession,
          ],
          initialTranscripts: const <String, AgentSessionTranscriptModel>{
            'sess-old': AgentSessionTranscriptModel(
              session: finishedSession,
              turns: <AgentSavedTurnModel>[
                AgentSavedTurnModel(
                  turnId: 't-old',
                  userPrompt: '梳理雾港人物',
                  assistantText: '已完成梳理。',
                  thoughtText: '先检索角色目录。',
                  steps: 1,
                ),
              ],
            ),
          },
        );

        await tester.pumpWidget(
          _wrap(
            Scaffold(
              body: AgentAssistantPanel(
                gateway: gw,
                appDataDir: '/tmp/app-data',
                target: const AgentProjectTarget.managedWorld(
                  appDataDir: '/tmp/app-data',
                  worldId: 'w1',
                ),
                settings: _emptyApiSettings(),
                onOpenSettings: () {},
                cliDesktopOverride: true,
              ),
            ),
            platform: TargetPlatform.macOS,
          ),
        );
        await tester.pumpAndSettle();

        // 自动加载最近一条会话并还原思考折叠块
        expect(find.text('梳理雾港人物'), findsOneWidget);
        expect(find.text('已完成梳理。'), findsOneWidget);
        expect(find.byKey(const Key('agent-thought-block')), findsOneWidget);
        await tester.tap(find.byKey(const Key('agent-thought-toggle')));
        await tester.pumpAndSettle();
        expect(find.text('先检索角色目录。'), findsOneWidget);

        // 打开历史会话面板验证搜索、运行中禁删、行内重命名、批量清理勾选 deleteSnapshots
        await tester.tap(find.byKey(const Key('agent-sessions-button')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('agent-sessions-sheet')), findsOneWidget);

        final runningDeleteBtn = tester.widget<YggChromeIconButton>(
          find.byKey(const Key('agent-session-delete-btn-sess-run')),
        );
        expect(runningDeleteBtn.onPressed, isNull);

        await tester.tap(
          find.byKey(const Key('agent-session-rename-btn-sess-old')),
        );
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('agent-session-rename-input-sess-old')),
          '雾港角色定稿',
        );
        await tester.tap(
          find.byKey(const Key('agent-session-rename-confirm-sess-old')),
        );
        await tester.pumpAndSettle();
        expect(gw.renamedSessions.single.title, '雾港角色定稿');

        await tester.enterText(
          find.byKey(const Key('agent-sessions-search-input')),
          '定稿',
        );
        await tester.pump(const Duration(milliseconds: 250));
        await tester.pumpAndSettle();
        expect(gw.sessionListQueries.last.query, '定稿');

        await tester.tap(
          find.byKey(const Key('agent-sessions-clear-finished-btn')),
        );
        await tester.pumpAndSettle();
        await tester.tap(
          find.byKey(const Key('agent-sessions-clear-snapshots-checkbox')),
        );
        await tester.pumpAndSettle();
        await tester.tap(
          find.byKey(const Key('agent-sessions-clear-confirm-btn')),
        );
        await tester.pumpAndSettle();
        expect(gw.clearedFinishedDeleteSnapshots.single, true);

        await tester.tap(find.byKey(const Key('agent-sessions-close-btn')));
        await tester.pumpAndSettle();
        ScaffoldMessenger.of(
          tester.element(find.byKey(const Key('agent-assistant-panel'))),
        ).removeCurrentSnackBar();
        await tester.pumpAndSettle();

        // 新建会话 -> 发送 CLI 指令 -> 验证 ThoughtDelta + ApprovalRequested + agentRespondApproval + ControlsUpdated
        await tester.tap(find.byKey(const Key('agent-new-session-button')));
        await tester.pumpAndSettle();
        expect(gw.createSessionCalls, 1);

        gw.holdAgentStream = true;
        gw.nextAgentEvents = <AgentStreamEvent>[
          AgentStreamEvent.controlsUpdated(
            controlsJson: jsonEncode(<String, dynamic>{
              'controls': <String, dynamic>{
                'models': <dynamic>[
                  <String, dynamic>{'id': 'live-model-x', 'name': 'Live X'},
                ],
                'thought_levels': <dynamic>[
                  <String, dynamic>{'id': 'max', 'name': '最高'},
                ],
              },
            }),
          ),
          const AgentStreamEvent.thoughtDelta(delta: '准备调用写入工具。'),
          AgentStreamEvent.approvalRequested(
            approvalId: 'appr-1',
            title: '允许修改 世界书/角色.txt 吗？',
            optionsJson: jsonEncode(<dynamic>[
              <String, dynamic>{
                'option_id': '0',
                'kind': 'allow_once',
                'label': '允许一次',
              },
              <String, dynamic>{
                'option_id': '1',
                'kind': 'reject_once',
                'label': '拒绝',
              },
            ]),
          ),
        ];

        await tester.enterText(
          find.byKey(const Key('agent-prompt-input')),
          '更新角色设定',
        );
        await tester.tap(find.byKey(const Key('agent-send-button')));
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 50));

        expect(gw.agentRequests.single.backend, kCliBackendCli);
        expect(gw.agentRequests.single.permissionMode, kCliPermInteractive);
        expect(gw.agentRequests.single.cliProfileJson, isNotNull);
        expect(gw.cliConfig.primaryCli.cachedModels, contains('live-model-x'));
        expect(gw.cliConfig.primaryCli.cachedThoughtLevels, contains('max'));

        expect(find.text('允许修改 世界书/角色.txt 吗？'), findsOneWidget);
        await tester.ensureVisible(
          find.byKey(const Key('agent-approval-opt-appr-1-0')),
        );
        await tester.tap(find.byKey(const Key('agent-approval-opt-appr-1-0')));
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 50));
        expect(gw.approvalResponses.length, 1);
        expect(gw.approvalResponses.single.approvalId, 'appr-1');
        expect(gw.approvalResponses.single.optionId, '0');
        expect(
          find.byKey(const Key('agent-approval-resolved-appr-1')),
          findsOneWidget,
        );

        await tester.tap(find.byKey(const Key('agent-stop-button')));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets('移动端 AI 助手隐藏桌面 CLI 切换与权限档位', (WidgetTester tester) async {
      final gw = _FullChainCliGateway();
      await tester.pumpWidget(
        _wrap(
          Scaffold(
            body: AgentAssistantPanel(
              gateway: gw,
              appDataDir: '/tmp/app-data',
              target: const AgentProjectTarget.managedWorld(
                appDataDir: '/tmp/app-data',
                worldId: 'w1',
              ),
              settings: _emptyApiSettings(),
              onOpenSettings: () {},
              cliDesktopOverride: false,
            ),
          ),
          platform: TargetPlatform.android,
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('agent-backend-segmented')), findsNothing);
      expect(find.byKey(const Key('agent-permission-dropdown')), findsNothing);
      expect(tester.takeException(), isNull);
    });

    testWidgets(
      '自动允许档位下仍渲染内联提问卡片，覆盖单选其他、多选上下限、数值校验、密码掩码摘要与跳过',
      (WidgetTester tester) async {
        tester.view.physicalSize = const Size(520, 960);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.reset);

        final gw = _FullChainCliGateway(
          initialCliConfig: const CliAgentsConfigModel(
            primaryBackend: kCliBackendCli,
            bookkeeperBackend: kCliBackendApi,
            permissionMode: kCliPermAutoApprove,
            primaryCli: CliAgentProfileModel(
              presetId: 'agy',
              adapter: kCliAdapterAcp,
              model: 'gemini-2.5-pro',
              cachedModels: <String>['gemini-2.5-pro'],
            ),
            bookkeeperCli: CliAgentProfileModel(
              presetId: 'omp',
              adapter: kCliAdapterAcp,
            ),
          ),
        )..holdAgentStream = true;

        gw.nextAgentEvents = <AgentStreamEvent>[
          AgentStreamEvent.userInputRequested(
            requestId: 'ask-1',
            title: '请确认创作参数',
            fieldsJson: jsonEncode(<dynamic>[
              <String, dynamic>{
                'id': 'tone',
                'header': '风格',
                'label': '选择行文风格',
                'kind': 'single_select',
                'required': true,
                'allow_other': true,
                'is_secret': false,
                'options': <dynamic>[
                  <String, dynamic>{'value': 'terse', 'label': '冷峻'},
                  <String, dynamic>{'value': 'lyric', 'label': '抒情'},
                ],
                'default_values': <String>[],
              },
              <String, dynamic>{
                'id': 'tags',
                'header': '元素',
                'label': '选择场景元素',
                'kind': 'multi_select',
                'required': true,
                'allow_other': false,
                'is_secret': false,
                'min_items': 1,
                'max_items': 2,
                'options': <dynamic>[
                  <String, dynamic>{'value': 'rain', 'label': '雨'},
                  <String, dynamic>{'value': 'fog', 'label': '雾'},
                  <String, dynamic>{'value': 'wind', 'label': '风'},
                ],
                'default_values': <String>[],
              },
              <String, dynamic>{
                'id': 'secret_flag',
                'label': '启用伏笔',
                'kind': 'boolean',
                'required': true,
                'options': <dynamic>[],
                'default_values': <String>[],
              },
              <String, dynamic>{
                'id': 'count',
                'label': '章节数',
                'kind': 'integer',
                'required': true,
                'options': <dynamic>[],
                'default_values': <String>[],
              },
              <String, dynamic>{
                'id': 'ratio',
                'label': '节奏倍率',
                'kind': 'number',
                'required': true,
                'options': <dynamic>[],
                'default_values': <String>[],
              },
              <String, dynamic>{
                'id': 'token',
                'header': '口令',
                'label': '输入密钥',
                'kind': 'text',
                'required': true,
                'is_secret': true,
                'options': <dynamic>[],
                'default_values': <String>[],
              },
            ]),
          ),
        ];

        await tester.pumpWidget(
          _wrap(
            Scaffold(
              body: AgentAssistantPanel(
                gateway: gw,
                appDataDir: '/tmp/app-data',
                target: const AgentProjectTarget.managedWorld(
                  appDataDir: '/tmp/app-data',
                  worldId: 'w1',
                ),
                settings: _emptyApiSettings(),
                onOpenSettings: () {},
                cliDesktopOverride: true,
              ),
            ),
            platform: TargetPlatform.macOS,
          ),
        );
        await tester.pumpAndSettle();

        await tester.enterText(
          find.byKey(const Key('agent-prompt-input')),
          '帮我规划章节',
        );
        await tester.tap(find.byKey(const Key('agent-send-button')));
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 50));

        expect(find.byKey(const Key('agent-user-input-card-ask-1')), findsOneWidget);
        expect(find.text('请确认创作参数'), findsOneWidget);

        // 初始提交按钮禁用
        FilledButton submitBtn() => tester.widget<FilledButton>(
          find.byKey(const Key('agent-ui-submit-ask-1')),
        );
        expect(submitBtn().onPressed, isNull);

        // 单选 -> 其他 -> 自定义文本
        await tester.tap(find.byKey(const Key('agent-ui-other-ask-1-tone')));
        await tester.pump();
        await tester.enterText(
          find.byKey(const Key('agent-ui-other-input-ask-1-tone')),
          '史传白描',
        );
        await tester.pump();

        // 多选：选满 2 项后第 3 项禁用
        await tester.tap(find.byKey(const Key('agent-ui-multi-ask-1-tags-rain')));
        await tester.tap(find.byKey(const Key('agent-ui-multi-ask-1-tags-fog')));
        await tester.pump();
        final thirdTile = tester.widget<InkWell>(
          find.byKey(const Key('agent-ui-multi-ask-1-tags-wind')),
        );
        expect(thirdTile.onTap, isNull);

        // 布尔
        await tester.ensureVisible(
          find.byKey(const Key('agent-ui-bool-yes-ask-1-secret_flag')),
        );
        await tester.tap(
          find.byKey(const Key('agent-ui-bool-yes-ask-1-secret_flag')),
        );
        await tester.pump();

        // 整数非法值提示与合法值
        final countInput = find.byKey(const Key('agent-ui-input-ask-1-count'));
        await tester.ensureVisible(countInput);
        await tester.enterText(countInput, 'abc');
        await tester.pump();
        expect(find.text('请输入整数'), findsOneWidget);
        expect(submitBtn().onPressed, isNull);
        await tester.enterText(countInput, '8');
        await tester.pump();

        // 浮点非法值提示与合法值
        final ratioInput = find.byKey(const Key('agent-ui-input-ask-1-ratio'));
        await tester.ensureVisible(ratioInput);
        await tester.enterText(ratioInput, 'NaN');
        await tester.pump();
        expect(find.text('请输入有效数值'), findsOneWidget);
        expect(submitBtn().onPressed, isNull);
        await tester.enterText(ratioInput, '1.5');
        await tester.pump();

        // 密码字段默认遮罩，可切换显隐
        final tokenInput = find.byKey(const Key('agent-ui-input-ask-1-token'));
        await tester.ensureVisible(tokenInput);
        expect(tester.widget<TextField>(tokenInput).obscureText, isTrue);
        await tester.tap(
          find.byKey(const Key('agent-ui-secret-toggle-ask-1-token')),
        );
        await tester.pump();
        expect(tester.widget<TextField>(tokenInput).obscureText, isFalse);
        await tester.enterText(tokenInput, 'super-secret-999');
        await tester.pump();

        // 表单合法后提交
        final submitFinder = find.byKey(const Key('agent-ui-submit-ask-1'));
        await tester.ensureVisible(submitFinder);
        expect(submitBtn().onPressed, isNotNull);
        await tester.tap(submitFinder);
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 50));

        expect(gw.userInputResponses.length, 1);
        final payload =
            jsonDecode(gw.userInputResponses.single.responseJson)
                as Map<String, dynamic>;
        expect(payload['action'], 'submit');
        final answers = (payload['answers'] as List).cast<Map<String, dynamic>>();
        expect(
          answers.firstWhere((a) => a['field_id'] == 'tone')['values'],
          <String>['史传白描'],
        );
        expect(
          answers.firstWhere((a) => a['field_id'] == 'tags')['values'],
          <String>['rain', 'fog'],
        );
        expect(
          answers.firstWhere((a) => a['field_id'] == 'secret_flag')['bool_value'],
          true,
        );
        expect(
          answers.firstWhere((a) => a['field_id'] == 'token')['values'],
          <String>['super-secret-999'],
        );

        // 提交后收起为紧凑摘要且密码固定掩码，绝不回显明文
        expect(find.byKey(const Key('agent-ui-submitted-ask-1')), findsOneWidget);
        expect(find.textContaining('已隐藏'), findsOneWidget);
        expect(find.textContaining('super-secret-999'), findsNothing);

        // 第二个提问：跳过 -> decline
        gw.activeAgentController!.add(
          AgentStreamEvent.userInputRequested(
            requestId: 'ask-2',
            title: '可选补充',
            fieldsJson: jsonEncode(<dynamic>[
              <String, dynamic>{
                'id': 'note',
                'label': '补充说明',
                'kind': 'text',
                'required': false,
                'options': <dynamic>[],
                'default_values': <String>[],
              },
            ]),
          ),
        );
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 50));
        await tester.ensureVisible(find.byKey(const Key('agent-ui-skip-ask-2')));
        await tester.tap(find.byKey(const Key('agent-ui-skip-ask-2')));
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 50));

        expect(gw.userInputResponses.length, 2);
        expect(gw.userInputResponses.last.requestId, 'ask-2');
        expect(gw.userInputResponses.last.responseJson, '{"action":"decline"}');
        expect(find.byKey(const Key('agent-ui-skipped-ask-2')), findsOneWidget);

        // 第三个提问：轮次取消时自动收起为已取消状态
        gw.activeAgentController!.add(
          AgentStreamEvent.userInputRequested(
            requestId: 'ask-3',
            title: '待取消提问',
            fieldsJson: jsonEncode(<dynamic>[
              <String, dynamic>{
                'id': 'confirm',
                'label': '确认继续',
                'kind': 'boolean',
                'required': true,
                'options': <dynamic>[],
                'default_values': <String>[],
              },
            ]),
          ),
        );
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 50));
        expect(find.byKey(const Key('agent-user-input-card-ask-3')), findsOneWidget);

        await tester.tap(find.byKey(const Key('agent-stop-button')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('agent-ui-cancelled-ask-3')), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );
  });

  group('Direct API x-session-id routing', () {
    AppSettings configuredApiSettings() => const AppSettings(
      themeMode: 'light',
      themePreset: 'gallery',
      fontSize: 16,
      lineHeight: 1.75,
      primaryModel: ModelProfile(
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'sk-primary',
        model: 'primary-model',
        availableModels: <String>['primary-model'],
      ),
      separateBookkeeper: true,
      bookkeeperModel: ModelProfile(
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'sk-keeper',
        model: 'keeper-model',
        availableModels: <String>['keeper-model'],
      ),
      bookkeeperResponseMode: 'prompt_json',
      recentLocalProjects: <RecentLocalProject>[],
      allowEditBuiltinSkills: false,
    );

    test('buildRoleLlmStreamRequest sets x-session-id only for direct API mode', () {
      final settings = configuredApiSettings();
      const apiCliConfig = CliAgentsConfigModel(
        primaryBackend: kCliBackendApi,
        bookkeeperBackend: kCliBackendApi,
        primaryCli: CliAgentProfileModel(presetId: 'agy', adapter: kCliAdapterAcp),
        bookkeeperCli: CliAgentProfileModel(presetId: 'omp', adapter: kCliAdapterAcp),
      );
      const cliBothConfig = CliAgentsConfigModel(
        primaryBackend: kCliBackendCli,
        bookkeeperBackend: kCliBackendCli,
        primaryCli: CliAgentProfileModel(
          presetId: 'agy',
          adapter: kCliAdapterAcp,
          model: 'gemini-2.5-pro',
        ),
        bookkeeperCli: CliAgentProfileModel(
          presetId: 'omp',
          adapter: kCliAdapterAcp,
          model: 'omp-fast',
        ),
      );

      final withSession = buildRoleLlmStreamRequest(
        requestId: 'r1',
        settings: settings,
        cliConfig: apiCliConfig,
        appDataDir: '/tmp/app-data',
        isDesktop: true,
        messages: const <LlmMessage>[LlmMessage(role: 'user', content: 'hi')],
        sessionId: '  novel:w1:ch1  ',
      );
      expect(withSession.extraHeaders, <(String, String)>[
        ('x-session-id', 'novel:w1:ch1'),
      ]);

      final withoutSession = buildRoleLlmStreamRequest(
        requestId: 'r2',
        settings: settings,
        cliConfig: apiCliConfig,
        appDataDir: '/tmp/app-data',
        isDesktop: true,
        messages: const <LlmMessage>[LlmMessage(role: 'user', content: 'hi')],
      );
      expect(withoutSession.extraHeaders, isEmpty);

      final blankSession = buildRoleLlmStreamRequest(
        requestId: 'r3',
        settings: settings,
        cliConfig: apiCliConfig,
        appDataDir: '/tmp/app-data',
        isDesktop: true,
        messages: const <LlmMessage>[LlmMessage(role: 'user', content: 'hi')],
        sessionId: '   ',
      );
      expect(blankSession.extraHeaders, isEmpty);

      final cliRequest = buildRoleLlmStreamRequest(
        requestId: 'r4',
        settings: settings,
        cliConfig: cliBothConfig,
        appDataDir: '/tmp/app-data',
        isDesktop: true,
        messages: const <LlmMessage>[LlmMessage(role: 'user', content: 'hi')],
        sessionId: 'novel:w1:ch1',
      );
      expect(cliRequest.endpointUrl, 'ygg-cli://primary');
      expect(cliRequest.extraHeaders, <(String, String)>[
        ('x-ygg-app-data-dir', '/tmp/app-data'),
      ]);
    });

    testWidgets(
      'PlayPage sends stable and distinct x-session-id headers for primary and bookkeeper in API mode',
      (WidgetTester tester) async {
        tester.view.physicalSize = const Size(1280, 860);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.reset);

        final gw = _FullChainCliGateway()
          ..nextLlmText = '雾港钟声响起。'
          ..nextLlmJson = '{"keep":{},"growth":[]}';

        await tester.pumpWidget(
          _wrap(
            PlayPage(
              gateway: gw,
              appDataDir: '/tmp/app-data',
              worldId: 'w1',
              settings: configuredApiSettings(),
              onSettingsUpdated: (_) {},
              themeMode: ThemeMode.light,
              onToggleTheme: () {},
              initialSession: _samplePlaySession(),
            ),
            platform: TargetPlatform.macOS,
          ),
        );
        await tester.pumpAndSettle();

        await tester.enterText(
          find.byKey(const Key('play-input-field')),
          '走向灯塔',
        );
        await tester.tap(find.byKey(const Key('play-send-button')));
        await tester.pumpAndSettle();

        await tester.enterText(
          find.byKey(const Key('play-input-field')),
          '推开木门',
        );
        await tester.tap(find.byKey(const Key('play-send-button')));
        await tester.pumpAndSettle();

        expect(gw.llmRequests.length, 4);
        expect(gw.llmRequests[0].endpointUrl, 'https://api.example.com/v1');
        expect(gw.llmRequests[0].extraHeaders, <(String, String)>[
          ('x-session-id', 'play:w1:main'),
        ]);
        expect(gw.llmRequests[1].extraHeaders, <(String, String)>[
          ('x-session-id', 'play-bk:w1:main'),
        ]);
        expect(gw.llmRequests[2].extraHeaders, <(String, String)>[
          ('x-session-id', 'play:w1:main'),
        ]);
        expect(gw.llmRequests[3].extraHeaders, <(String, String)>[
          ('x-session-id', 'play-bk:w1:main'),
        ]);
        expect(tester.takeException(), isNull);
      },
    );
  });
}
