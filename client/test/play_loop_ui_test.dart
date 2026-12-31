import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/app.dart';
import 'package:yggdrasill_client/bridge/ygg_bridge.dart';
import 'package:yggdrasill_client/features/play/growth_inbox_sheet.dart';
import 'package:yggdrasill_client/features/play/play_page.dart';
import 'package:yggdrasill_client/features/play/roleplay_opening_dialog.dart';
import 'package:yggdrasill_client/features/settings/settings_page.dart';
import 'package:yggdrasill_client/features/world_viewer/world_viewer_page.dart';
import 'package:yggdrasill_client/models/play_models.dart';
import 'package:yggdrasill_client/theme/ygg_icons.dart';
import 'package:yggdrasill_client/theme/ygg_tokens.dart';
import 'package:yggdrasill_client/theme/ygg_widgets.dart';

import 'ide_gateway_stub_mixin.dart';

class _InMemoryPlayGateway with IdeGatewayStubMixin implements YggEngineGateway {
  _InMemoryPlayGateway({AppSettings? settings, this.promptGuide})
    : _settings = settings ?? defaultAppSettings();

  AppSettings _settings;
  final String? promptGuide;
  final List<WorldMeta> worlds = <WorldMeta>[
    const WorldMeta(
      id: 'sanguo-bundled',
      title: '三国演义·第一至三回',
      subtitle: '中平元年四月，涿县城中，招军榜文贴在榜栏上。',
      sourceType: 'bundled',
      createdAt: '2026-12-06T00:00:00Z',
      updatedAt: '2026-12-06T00:00:00Z',
      activeSaveId: 'main',
      currentFloor: 0,
      currentTime: '中平001年04月02日',
      currentLocation: '涿县 · 招军榜文之前',
      pendingGrowthCount: 0,
      hasOriginCard: false,
      novelChapterCount: 0,
    ),
  ];

  List<Map<String, dynamic>> floors = <Map<String, dynamic>>[
    <String, dynamic>{
      'floor': 0,
      'timestamp': '2026-12-06T00:00:00Z',
      'input': '',
      'narration': '中平元年四月，涿县城中。\n\n招军的榜文贴在榜栏上，墨迹还新。',
      'warnings': const <String>[],
      'state': <String, dynamic>{
        '世界': <String, dynamic>{
          '当前时间': '中平001年04月02日',
          '当前地点': <String, dynamic>{'地标': '涿县', '场景': '招军榜文之前'},
        },
      },
    },
  ];

  List<Map<String, dynamic>> growthInbox = <Map<String, dynamic>>[
    <String, dynamic>{
      'id': 'grow-role-1',
      'floor': 1,
      'kind': 'role',
      'entity_id': '阿澄',
      'title': '守灯人阿澄',
      'summary': '世代看守潮汐灯塔的孤僻守灯人。',
      'status': 'pending',
      'file_paths': <String>['世界书/角色/阿澄/角色组.yaml'],
      'moved_files': const <Object>[],
      'editable_fields': <String, dynamic>{'性别': '女'},
      'created_at': '2026-12-06T00:05:00Z',
    },
    <String, dynamic>{
      'id': 'grow-loc-1',
      'floor': 1,
      'kind': 'location',
      'entity_id': '灯塔石阶',
      'title': '灯塔石阶',
      'summary': '通往古老灯塔顶层的螺旋石阶。',
      'status': 'pending',
      'file_paths': <String>['世界书/地点/灯塔石阶.txt'],
      'moved_files': const <Object>[],
      'editable_fields': <String, dynamic>{'类型': '场所'},
      'created_at': '2026-12-06T00:05:00Z',
    },
    <String, dynamic>{
      'id': 'grow-ev-1',
      'floor': 1,
      'kind': 'event',
      'entity_id': '初遇守灯人',
      'title': '初遇守灯人',
      'summary': '次日清晨登上石阶并结识阿澄。',
      'status': 'pending',
      'file_paths': const <String>[],
      'moved_files': const <Object>[],
      'editable_fields': const <String, dynamic>{},
      'created_at': '2026-12-06T00:05:00Z',
    },
  ];

  final List<String> recordedActions = <String>[];
  final List<Map<String, dynamic>> openingSaveCalls = <Map<String, dynamic>>[];
  String activeSaveId = 'main';
  int _saveSeq = 1;
  final List<Map<String, Object?>> saveSlots = <Map<String, Object?>>[
    <String, Object?>{
      'save_id': 'main',
      'name': '默认存档',
      'current_floor': 0,
      'current_time': '中平001年04月02日',
      'updated_at': '2026-12-06T00:05:00Z',
    },
  ];
  Object? prepareContextError;
  String? emptyStreamError;
  String? customStreamText;
  Completer<void>? streamGate;
  String Function(String narration)? extractTurnOptionsHandler;
  final List<String> openingPromptHints = <String>[];
  final List<String> committedOpenings = <String>[];
  String defaultGreeting = '中平元年四月，涿县城中。\n\n招军的榜文贴在榜栏上，墨迹还新。';
  List<Map<String, Object?>> openingPlans = const <Map<String, Object?>>[];

  String _buildSessionJson(String worldId) {
    final w = worlds.firstWhere(
      (item) => item.id == worldId,
      orElse: () => worlds.first,
    );
    final pendingCount = growthInbox
        .where((i) => i['status'] == 'pending')
        .length;
    final activeSlot = saveSlots.firstWhere(
      (s) => s['save_id'] == activeSaveId,
      orElse: () => saveSlots.first,
    );
    final activeFloor = floors.length - 1;
    activeSlot['current_floor'] = activeFloor;
    return jsonEncode(<String, Object?>{
      'meta': <String, Object?>{
        'id': w.id,
        'title': w.title,
        'subtitle': w.subtitle,
        'source_type': w.sourceType,
        'active_save_id': activeSaveId,
        'current_floor': activeFloor,
        'current_time': w.currentTime,
        'current_location': w.currentLocation,
        'worldline': '正史线',
        'pending_growth_count': pendingCount,
        'has_origin_card': w.hasOriginCard,
      },
      'save': <String, Object?>{
        'save_id': activeSaveId,
        'name': activeSlot['name'],
        'session': <String, Object?>{'currentFloor': activeFloor},
        'state': floors.last['state'],
        'floors': floors,
        'chat_lines': const <Object>[],
        'growth_inbox': growthInbox,
        'updated_at': activeSlot['updated_at'],
      },
      'saves': <Map<String, Object?>>[
        for (final slot in saveSlots)
          <String, Object?>{
            'save_id': slot['save_id'],
            'name': slot['name'],
            'current_floor': slot['save_id'] == activeSaveId
                ? activeFloor
                : slot['current_floor'],
            'current_time': slot['current_time'],
            'updated_at': slot['updated_at'],
            'is_active': slot['save_id'] == activeSaveId,
          },
      ],
    });
  }

  @override
  Future<List<WorldMeta>> storageInitWorkspace({
    required String appDataDir,
    Uint8List? bundledSanguoZip,
  }) async => List<WorldMeta>.from(worlds);

  @override
  Future<List<WorldMeta>> storageListWorlds(String appDataDir) async =>
      List<WorldMeta>.from(worlds);

  @override
  Future<AppSettings> storageLoadSettings(String appDataDir) async => _settings;

  @override
  Future<void> storageSaveSettings({
    required String appDataDir,
    required AppSettings settings,
  }) async {
    _settings = settings;
    recordedActions.add('save_settings:${settings.bookkeeperResponseMode}');
  }

  @override
  Future<WorldMeta> storageCreateSandboxWorld({
    required String appDataDir,
    required String title,
    required String premise,
    required String protagonistName,
    required String openingGreeting,
  }) async {
    final created = WorldMeta(
      id: 'sandbox-new-1',
      title: title,
      subtitle: premise,
      sourceType: 'sandbox',
      createdAt: '2026-12-06T01:00:00Z',
      updatedAt: '2026-12-06T01:00:00Z',
      activeSaveId: 'main',
      currentFloor: 0,
      currentTime: '纪元0001年01月01日',
      currentLocation: '',
      pendingGrowthCount: 0,
      hasOriginCard: false,
      novelChapterCount: 0,
    );
    worlds.insert(0, created);
    recordedActions.add('create_sandbox:$title');
    return created;
  }

  @override
  Future<String> storageLoadWorldSession({
    required String appDataDir,
    required String worldId,
  }) async => _buildSessionJson(worldId);

  @override
  Future<String> storagePrepareTurnContext({
    required String appDataDir,
    required String worldId,
    required String input,
  }) async {
    final err = prepareContextError;
    if (err != null) throw err;
    return jsonEncode(<String, String>{
      'rendered': '<协议>\n扮演准则\n</协议>\n<世界状态>\n时间\n</世界状态>',
    });
  }

  @override
  Future<String> storagePrepareBookkeeperPrompt({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
  }) async => jsonEncode(<String, Object?>{
    'system': '记账系统提示',
    'user': narration,
    'schema': <String, Object?>{'type': 'object'},
    if (promptGuide != null) 'promptGuide': promptGuide,
  });

  @override
  Future<String> storageCommitTurn({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
    required String keepJsonText,
    bool allowPartial = false,
  }) async {
    floors.add(<String, dynamic>{
      'floor': floors.length,
      'timestamp': '2026-12-06T00:10:00Z',
      'input': input,
      'narration': narration,
      'warnings': const <String>[],
      'state': <String, dynamic>{
        '世界': <String, dynamic>{
          '当前时间': '中平001年04月03日',
          '当前地点': <String, dynamic>{'地标': '涿县', '场景': '桃园'},
        },
      },
    });
    recordedActions.add('commit_turn:$input');
    return _buildSessionJson(worldId);
  }

  @override
  Future<String> storageCommitNarrationOnly({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
    required String warning,
  }) async => _buildSessionJson(worldId);

  @override
  Future<String> storageRollbackTurn({
    required String appDataDir,
    required String worldId,
    required int targetFloor,
    bool rollbackGrowth = false,
  }) async {
    if (floors.length > targetFloor + 1) {
      floors = floors.sublist(0, targetFloor + 1);
    }
    if (rollbackGrowth) {
      growthInbox.removeWhere(
        (Map<String, dynamic> item) =>
            ((item['floor'] as num?)?.toInt() ?? 0) > targetFloor,
      );
    } else {
      growthInbox.removeWhere((Map<String, dynamic> item) {
        final floor = (item['floor'] as num?)?.toInt() ?? 0;
        return floor > targetFloor &&
            (item['kind'] == 'event' || item['status'] == 'discarded');
      });
      for (final item in growthInbox) {
        final floor = (item['floor'] as num?)?.toInt() ?? 0;
        if (floor > targetFloor) item['floor'] = targetFloor;
      }
    }
    recordedActions.add('rollback:$targetFloor:$rollbackGrowth');
    return _buildSessionJson(worldId);
  }

  @override
  Future<String> storageResolveGrowthItem({
    required String appDataDir,
    required String worldId,
    required String itemId,
    required String action,
    String editsJson = '',
  }) async {
    if (action == 'accept_all') {
      for (final item in growthInbox) {
        if (item['status'] == 'pending') {
          item['status'] = 'accepted';
          item['auto_approved'] = false;
        }
      }
      recordedActions.add('growth:accept_all:$itemId');
      return _buildSessionJson(worldId);
    }
    for (final item in growthInbox) {
      if (item['id'] == itemId) {
        if (action == 'accept') {
          item['status'] = 'accepted';
          item['auto_approved'] = false;
        }
        if (action == 'discard') item['status'] = 'discarded';
        if (action == 'edit') {
          item['status'] = 'edited';
          item['auto_approved'] = false;
          final edits = jsonDecode(editsJson) as Map<String, dynamic>;
          if ((edits['title'] as String?)?.isNotEmpty == true) {
            item['title'] = edits['title'];
          }
          if ((edits['summary'] as String?)?.isNotEmpty == true) {
            item['summary'] = edits['summary'];
          }
        }
      }
    }
    recordedActions.add('growth:$action:$itemId');
    return _buildSessionJson(worldId);
  }

  Map<String, dynamic> creativePrefs = <String, dynamic>{
    'auto_approve_growth': false,
    'default_living': true,
    'default_turn_options': true,
  };

  @override
  Future<String> storageLoadCreativePrefs({required String appDataDir}) async =>
      jsonEncode(creativePrefs);

  @override
  Future<String> storageSaveCreativePrefs({
    required String appDataDir,
    required String prefsJson,
  }) async {
    creativePrefs = Map<String, dynamic>.from(jsonDecode(prefsJson) as Map);
    recordedActions.add(
      'creative_prefs:${creativePrefs['auto_approve_growth']}',
    );
    return jsonEncode(creativePrefs);
  }

  @override
  Future<String> storageInspectWorldGraph({
    required String appDataDir,
    required String worldId,
  }) async => jsonEncode(<String, Object?>{
    'ok': true,
    'currentTime': '中平001年04月02日',
    'currentLocation': <String, String>{'地标': '涿县', '场景': '招军榜文之前'},
    'currentLocationChain': <String>['幽州', '涿郡', '涿县'],
    'receipt': '（已保存 · 第 1 轮 · 中平001年04月02日 · 幽州·涿郡·涿县）',
    'worldline': '正史线',
    'defaultGreeting': defaultGreeting,
    'openingPlans': openingPlans,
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
        'summary': '刘备在涿县招军榜前长叹，与张飞初遇。',
        'earliestTime': '中平001年04月02日',
        'latestTime': '中平001年04月02日',
        'actualTime': '中平001年04月02日',
        'status': 'current',
        'branch': '结识张飞',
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
        'summary': '刘关张三人在张飞庄后桃园焚香结义。',
        'earliestTime': '中平001年04月03日',
        'latestTime': '中平001年04月05日',
        'actualTime': null,
        'status': 'upcoming',
        'branch': null,
        'participants': <String>['刘备', '关羽', '张飞'],
        'locations': <String>['涿县'],
        'preconditions': <String>['榜前长叹'],
        'worldlines': <String>['正史线'],
        'isDynamic': false,
        'isLatestAnchor': false,
      },
    ],
    'edges': <Map<String, String>>[
      <String, String>{
        'from': '榜前长叹',
        'to': '桃园结义',
        'kind': 'precondition',
      },
    ],
    'characters': <Map<String, Object?>>[
      <String, Object?>{
        'id': '刘备',
        'displayName': '刘备',
        'aliases': <String>['玄德'],
        'category': '核心人物',
        'enabled': true,
        'present': true,
        'alive': '存续',
        'location': '涿县',
        'currentProfileId': '涿县起家',
        'profiles': <Map<String, Object?>>[
          <String, Object?>{
            'id': '涿县起家',
            'isDefault': true,
            'isActive': true,
            'basicInfo': <String, Object?>{'姓名': '刘备', '出身': '中山靖王之后'},
            'impression': <String, Object?>{
              '核心身份': <String>['织席贩履的汉室宗亲'],
            },
          },
        ],
      },
    ],
    'locations': <Map<String, Object?>>[
      <String, Object?>{
        'id': '涿县',
        'name': '涿县',
        'type': '城镇',
        'parent': '涿郡',
        'summary': '幽州南部门户，城门榜栏贴有招军文书。',
      },
    ],
    'factions': const <Object>[],
    'equipments': const <Object>[],
    'worldTexts': <Map<String, String>>[
      <String, String>{
        'file': '世界概况/乱世大势.txt',
        'title': '乱世大势',
        'summary': '汉室倾颓，黄巾蜂起。',
      },
    ],
    'stateSnapshot': <String, Object?>{
      'floor': 1,
      'worldVariables': <String, Object?>{'民心': 62},
      'storyFlags': <String, Object?>{'榜前相识': true},
      'dynamicHooks': <Map<String, String>>[
        <String, String>{'伏笔ID': '桃园之约', '内容': '张飞邀众人往庄后桃园一叙。'},
      ],
      'recentEvents': <Map<String, String>>[
        <String, String>{
          'id': '榜前长叹',
          '时间': '中平001年04月02日',
          '摘要': '刘备与张飞于榜前相识。',
        },
      ],
      'cast': <Map<String, Object?>>[
        <String, Object?>{
          'id': '刘备',
          'displayName': '刘备',
          'isPlayer': false,
          'present': true,
          'alive': '存续',
          'profileId': '涿县起家',
          'location': '涿县',
          'variables': const <String, Object?>{},
        },
      ],
    },
  });

  @override
  Stream<LlmStreamEvent> llmStreamChat(LlmStreamRequest request) async* {
    if (request.responseMode == LlmResponseMode.text) {
      final err = emptyStreamError;
      if (err != null) {
        yield LlmStreamEvent(
          requestId: request.requestId,
          kind: LlmStreamEventKind.error,
          delta: '',
          error: err,
        );
        return;
      }
      final gate = streamGate;
      final text = customStreamText;
      if (text != null) {
        yield LlmStreamEvent(
          requestId: request.requestId,
          kind: LlmStreamEventKind.delta,
          delta: text,
        );
      } else {
        yield LlmStreamEvent(
          requestId: request.requestId,
          kind: LlmStreamEventKind.delta,
          delta: '张飞拍了拍腰间酒囊，朗声笑道：',
        );
        yield LlmStreamEvent(
          requestId: request.requestId,
          kind: LlmStreamEventKind.delta,
          delta: '「既怀报国之志，不如同往村店共饮一杯！」',
        );
      }
      if (gate != null) {
        await gate.future;
      }
      yield LlmStreamEvent(
        requestId: request.requestId,
        kind: LlmStreamEventKind.done,
        delta: '',
        finishReason: 'stop',
      );
    } else {
      yield LlmStreamEvent(
        requestId: request.requestId,
        kind: LlmStreamEventKind.delta,
        delta: '{"ok":true}',
      );
      yield LlmStreamEvent(
        requestId: request.requestId,
        kind: LlmStreamEventKind.done,
        delta: '',
        finishReason: 'stop',
      );
    }
  }

  @override
  Future<LlmConnectionTestResult> llmTestConnection({
    required String endpointUrl,
    required String apiKey,
    required String model,
  }) async => LlmConnectionTestResult(
    ok: true,
    elapsedMs: BigInt.from(38),
    preview: 'OK',
  );

  int listModelsCalls = 0;
  List<String> stubModels = <String>[
    'claude-3-7-sonnet',
    'deepseek-reasoner',
    'gpt-4o',
  ];

  @override
  Future<List<String>> llmListModels({
    required String endpointUrl,
    required String apiKey,
  }) async {
    listModelsCalls++;
    return List<String>.from(stubModels);
  }

  @override
  Future<bool> llmCancelStream(String requestId) async => true;

  @override
  Future<EngineInfo> getEngineInfo() async => EngineInfo(
    engineVersion: '1.4.1',
    bundleSha256: '0' * 64,
    bundleBytes: BigInt.from(880000),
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
  Future<void> storageDeleteWorld({
    required String appDataDir,
    required String worldId,
  }) async {
    worlds.removeWhere((w) => w.id == worldId);
  }

  @override
  Future<List<SaveSlotSummary>> storageListSaves({
    required String appDataDir,
    required String worldId,
  }) async => <SaveSlotSummary>[
    for (final s in saveSlots)
      SaveSlotSummary(
        saveId: s['save_id']! as String,
        name: s['name']! as String,
        currentFloor: s['current_floor']! as int,
        currentTime: s['current_time']! as String,
        updatedAt: s['updated_at']! as String,
        isActive: s['save_id'] == activeSaveId,
      ),
  ];

  @override
  Future<String> storageCreateSave({
    required String appDataDir,
    required String worldId,
    required String saveName,
  }) async {
    final newId = 'save-${++_saveSeq}';
    final resolved = saveName.trim().isEmpty ? '新存档' : saveName.trim();
    saveSlots.insert(0, <String, Object?>{
      'save_id': newId,
      'name': resolved,
      'current_floor': 0,
      'current_time': '中平001年04月02日',
      'updated_at': '2026-12-06T00:${10 + _saveSeq}:00Z',
    });
    activeSaveId = newId;
    floors = <Map<String, dynamic>>[floors.first];
    return _buildSessionJson(worldId);
  }

  @override
  Future<String> storageCreateSaveWithOpening({
    required String appDataDir,
    required String worldId,
    required String saveName,
    required String openingOptionsJson,
  }) async {
    final opts = jsonDecode(openingOptionsJson) as Map<String, dynamic>;
    openingSaveCalls.add(<String, dynamic>{
      'saveName': saveName,
      'options': opts,
    });
    final openingMode = (opts['openingMode'] as String?) ?? 'preset';
    final customGreeting = ((opts['openingGreeting'] as String?) ?? '').trim();
    final replace = opts['replaceActiveIfUnused'] == true;
    Map<String, dynamic> nextFloor0() => <String, dynamic>{
      ...floors.first,
      if (openingMode == 'ai')
        'narration': ''
      else if (openingMode == 'custom' && customGreeting.isNotEmpty)
        'narration': customGreeting,
    };
    if (replace && floors.length - 1 == 0) {
      if (saveName.trim().isNotEmpty) {
        final activeSlot = saveSlots.firstWhere(
          (s) => s['save_id'] == activeSaveId,
          orElse: () => saveSlots.first,
        );
        activeSlot['name'] = saveName.trim();
      }
      floors = <Map<String, dynamic>>[nextFloor0()];
      return _buildSessionJson(worldId);
    }
    final newId = 'save-${++_saveSeq}';
    final resolved = saveName.trim().isEmpty
        ? (opts['playerMode'] == 'roleplay'
              ? '扮演：${opts['roleId'] ?? '新角色'}'
              : '新存档')
        : saveName.trim();
    saveSlots.insert(0, <String, Object?>{
      'save_id': newId,
      'name': resolved,
      'current_floor': 0,
      'current_time': '中平001年04月02日',
      'updated_at': '2026-12-06T00:${10 + _saveSeq}:00Z',
    });
    activeSaveId = newId;
    floors = <Map<String, dynamic>>[nextFloor0()];
    return _buildSessionJson(worldId);
  }

  @override
  Future<String> storagePrepareOpeningPrompt({
    required String appDataDir,
    required String worldId,
    required String hint,
  }) async {
    openingPromptHints.add(hint);
    return jsonEncode(<String, String>{
      'system': '<协议>\n开场白系统提示\n</协议>',
      'user': '请直接描写第一幕开场场景正文。$hint',
    });
  }

  @override
  Future<String> storageCommitOpeningNarration({
    required String appDataDir,
    required String worldId,
    required String narration,
  }) async {
    committedOpenings.add(narration);
    floors = <Map<String, dynamic>>[
      <String, dynamic>{...floors.first, 'narration': narration.trim()},
    ];
    return _buildSessionJson(worldId);
  }

  @override
  Future<String> playExtractTurnOptions({required String narration}) async {
    final handler = extractTurnOptionsHandler;
    if (handler != null) return handler(narration);
    return jsonEncode(<String, dynamic>{
      'cleanNarration': narration,
      'options': const <String>[],
      'extracted': false,
    });
  }

  @override
  Future<String> storageSwitchSave({
    required String appDataDir,
    required String worldId,
    required String saveId,
  }) async {
    activeSaveId = saveId;
    final slot = saveSlots.firstWhere(
      (s) => s['save_id'] == saveId,
      orElse: () => saveSlots.first,
    );
    final floorCount = (slot['current_floor'] as int? ?? 0) + 1;
    while (floors.length < floorCount) {
      floors.add(<String, dynamic>{
        'floor': floors.length,
        'timestamp': '2026-12-06T00:08:00Z',
        'input': '推进一轮',
        'narration': '局势演进。',
        'warnings': const <String>[],
        'state': floors.first['state'],
      });
    }
    if (floors.length > floorCount) {
      floors = floors.sublist(0, floorCount);
    }
    return _buildSessionJson(worldId);
  }

  @override
  Future<String> storageRenameSave({
    required String appDataDir,
    required String worldId,
    required String saveId,
    required String saveName,
  }) async {
    final trimmed = saveName.trim();
    if (trimmed.isEmpty) throw StateError('存档名称不能为空');
    final slot = saveSlots.firstWhere((s) => s['save_id'] == saveId);
    slot['name'] = trimmed;
    return _buildSessionJson(worldId);
  }

  @override
  Future<String> storageDeleteSave({
    required String appDataDir,
    required String worldId,
    required String saveId,
  }) async {
    saveSlots.removeWhere((s) => s['save_id'] == saveId);
    if (saveSlots.isEmpty) {
      final resetId = 'save-${++_saveSeq}';
      saveSlots.add(<String, Object?>{
        'save_id': resetId,
        'name': '默认存档',
        'current_floor': 0,
        'current_time': '中平001年04月02日',
        'updated_at': '2026-12-06T00:${10 + _saveSeq}:00Z',
      });
      activeSaveId = resetId;
      floors = <Map<String, dynamic>>[floors.first];
      return _buildSessionJson(worldId);
    }
    if (activeSaveId == saveId) {
      activeSaveId = saveSlots.first['save_id']! as String;
      floors = <Map<String, dynamic>>[floors.first];
    }
    return _buildSessionJson(worldId);
  }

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
    bytes: BigInt.from(2048),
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
    bytes: BigInt.from(4096),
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

  @override
  Future<String> novelLoadWorkspace({
    required String appDataDir,
    required String worldId,
  }) async => jsonEncode(<String, Object?>{
    'world_id': worldId,
    'world_title': worlds.first.title,
    'manifest': <String, Object?>{
      'book_title': worlds.first.title,
      'author_note': '',
      'default_style': '',
      'chapters': const <Object>[],
      'updated_at': '2026-12-06T00:00:00Z',
    },
    'branches': const <Object>[],
    'active_chapter_id': null,
    'active_content': '',
  });

  @override
  Future<String> novelUpdateBookMeta({
    required String appDataDir,
    required String worldId,
    required String bookTitle,
    required String authorNote,
    required String defaultStyle,
  }) async => novelLoadWorkspace(appDataDir: appDataDir, worldId: worldId);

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
  }) async => novelLoadWorkspace(appDataDir: appDataDir, worldId: worldId);

  @override
  Future<String> novelReadChapter({
    required String appDataDir,
    required String worldId,
    required String chapterId,
  }) async => '{}';

  @override
  Future<String> novelSaveChapter({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    String? title,
    String? status,
    String? anchorJson,
    String? content,
  }) async => novelLoadWorkspace(appDataDir: appDataDir, worldId: worldId);

  @override
  Future<String> novelReorderChapters({
    required String appDataDir,
    required String worldId,
    required String branchId,
    required List<String> orderedChapterIds,
  }) async => novelLoadWorkspace(appDataDir: appDataDir, worldId: worldId);

  @override
  Future<String> novelDeleteChapter({
    required String appDataDir,
    required String worldId,
    required String chapterId,
  }) async => novelLoadWorkspace(appDataDir: appDataDir, worldId: worldId);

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
  }) async => novelLoadWorkspace(appDataDir: appDataDir, worldId: worldId);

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
  }) async => novelLoadWorkspace(appDataDir: appDataDir, worldId: worldId);

  @override
  Future<String> novelDeleteBranch({
    required String appDataDir,
    required String worldId,
    required String branchId,
  }) async => novelLoadWorkspace(appDataDir: appDataDir, worldId: worldId);

  @override
  Future<String> novelPreparePovContext({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    required String instruction,
  }) async => '{}';

  @override
  Future<String> novelCheckChapterConsistency({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    required String chapterText,
  }) async => '{}';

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
  }) async => '{}';

  @override
  Future<NovelExportResult> novelExportBook({
    required String appDataDir,
    required String worldId,
    required String format,
    required String scope,
    required String outputPath,
  }) async => NovelExportResult(
    outputPath: outputPath,
    format: format,
    scope: scope,
    chapterCount: 0,
    bytes: BigInt.zero,
  );
}


class _RetryingPlayGateway extends _InMemoryPlayGateway {
  _RetryingPlayGateway({
    required this.failureCount,
    this.pauseSecondAttempt = false,
    super.promptGuide,
  });

  final int failureCount;
  final bool pauseSecondAttempt;
  final requests = <LlmStreamRequest>[];
  final fallbackWarnings = <String>[];
  int prepareCount = 0;
  StreamController<LlmStreamEvent>? _paused;

  @override
  Future<String> storagePrepareBookkeeperPrompt({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
  }) {
    prepareCount++;
    return super.storagePrepareBookkeeperPrompt(
      appDataDir: appDataDir,
      worldId: worldId,
      input: input,
      narration: narration,
    );
  }

  @override
  Stream<LlmStreamEvent> llmStreamChat(LlmStreamRequest request) {
    if (request.responseMode == LlmResponseMode.text) {
      return super.llmStreamChat(request);
    }
    requests.add(request);
    if (pauseSecondAttempt && requests.length == 2) {
      _paused = StreamController<LlmStreamEvent>();
      return _paused!.stream;
    }
    if (failureCount == 3) {
      if (requests.length == 1) {
        return Stream<LlmStreamEvent>.error(StateError('Stream interrupted sk-stub'));
      }
      if (requests.length == 2) return const Stream<LlmStreamEvent>.empty();
    }
    return Stream<LlmStreamEvent>.value(
      LlmStreamEvent(
        requestId: request.requestId,
        kind: LlmStreamEventKind.delta,
        delta: requests.length <= failureCount
            ? 'bad JSON sk-demo output token=private-output'
            : '{"ok":true}',
      ),
    );
  }

  @override
  Future<bool> llmCancelStream(String requestId) async {
    if (_paused == null || requestId != requests.last.requestId) return false;
    _paused!.add(
      LlmStreamEvent(
        requestId: requestId,
        kind: LlmStreamEventKind.cancelled,
        delta: '',
      ),
    );
    unawaited(_paused!.close());
    return true;
  }

  @override
  Future<String> storageCommitTurn({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
    required String keepJsonText,
    bool allowPartial = false,
  }) async {
    if (keepJsonText != '{"ok":true}') {
      throw const FormatException('invalid JSON Bearer private-error');
    }
    return super.storageCommitTurn(
      appDataDir: appDataDir,
      worldId: worldId,
      input: input,
      narration: narration,
      keepJsonText: keepJsonText,
      allowPartial: allowPartial,
    );
  }

  @override
  Future<String> storageCommitNarrationOnly({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
    required String warning,
  }) async {
    fallbackWarnings.add(warning);
    floors.add(<String, dynamic>{
      ...floors.last,
      'floor': floors.length,
      'input': input,
      'narration': narration,
      'warnings': <String>[if (warning.isNotEmpty) warning],
    });
    return _buildSessionJson(worldId);
  }
}

Future<void> _sendTurnWithRetry(
  WidgetTester tester,
  _RetryingPlayGateway gateway, {
  String responseMode = 'prompt_json',
}) async {
  await tester.binding.setSurfaceSize(const Size(430, 900));
  addTearDown(() => tester.binding.setSurfaceSize(null));
  final defaults = defaultAppSettings();
  final settings = AppSettings(
    themeMode: defaults.themeMode,
    themePreset: defaults.themePreset,
    fontSize: defaults.fontSize,
    lineHeight: defaults.lineHeight,
    separateBookkeeper: false,
    bookkeeperModel: defaults.bookkeeperModel,
    bookkeeperResponseMode: responseMode,
    recentLocalProjects: defaults.recentLocalProjects,
    allowEditBuiltinSkills: false,
    primaryModel: const ModelProfile(
      baseUrl: 'http://127.0.0.1:9999/v1',
      apiKey: 'sk-test',
      model: 'retry-test',
      availableModels: <String>[],
    ),
  );
  await tester.pumpWidget(
    YggdrasillApp(
      gateway: gateway,
      appDataDir: '/tmp/ygg-ui-play',
      initialSettings: settings,
      homeOverride: PlayPage(
        gateway: gateway,
        appDataDir: '/tmp/ygg-ui-play',
        worldId: 'sanguo-bundled',
        settings: settings,
        onSettingsUpdated: (_) {},
        themeMode: ThemeMode.light,
        onToggleTheme: () {},
      ),
    ),
  );
  await tester.pumpAndSettle();
  await tester.enterText(find.byKey(const Key('play-input-field')), '向张飞致意');
  await tester.tap(find.byKey(const Key('play-send-button')));
}

void main() {
  test(
    'Bookkeeper repair prompt redacts credential forms and limits excerpt length',
    () {
      final prompt = buildBookkeeperRepairPrompt(
        'base',
        lastOutput: 'sk-example token=private-token ${'字' * 2500}',
        errorMessage: 'Bearer private-bearer {"api_key":"private-key"}',
      );
      final excerpt = prompt.split('上一次输出（节选）：\n')[1].split('\n\n提交报错')[0];
      expect(excerpt.length, lessThanOrEqualTo(2000));
      expect(prompt, startsWith('base\n\n## 上一次填写的问题，请改正'));
      for (final secret in [
        'sk-example',
        'private-token',
        'private-bearer',
        'private-key',
      ]) {
        expect(prompt, isNot(contains(secret)));
      }
      expect('[REDACTED]'.allMatches(prompt), hasLength(4));
    },
  );

  for (final (mode, guide, attachesGuide) in [
    (LlmResponseMode.promptJson, '  ## 输出 JSON 格式  ', true),
    (LlmResponseMode.jsonSchema, '## 输出 JSON 格式', false),
    (LlmResponseMode.promptJson, null, false),
  ]) {
    testWidgets('Bookkeeper uses ${mode.name} with guide present: ${guide != null}', (
      tester,
    ) async {
      final gateway = _RetryingPlayGateway(failureCount: 0, promptGuide: guide);
      await _sendTurnWithRetry(
        tester,
        gateway,
        responseMode: mode == LlmResponseMode.jsonSchema
            ? 'json_schema'
            : 'prompt_json',
      );
      await tester.pumpAndSettle();

      final request = gateway.requests.single;
      expect(request.responseMode, mode);
      expect(request.maxTokens, isNull);
      expect(
        request.messages.first.content,
        attachesGuide ? '记账系统提示\n\n## 输出 JSON 格式' : '记账系统提示',
      );
      expect(
        request.jsonSchemaJson,
        attachesGuide ? isNull : '{"type":"object"}',
      );
      expect(gateway.floors, hasLength(2));
    });
  }

  testWidgets(
    'Bookkeeper repairs the first failed submission and commits on attempt two',
    (tester) async {
      final gateway = _RetryingPlayGateway(failureCount: 1);
      await _sendTurnWithRetry(tester, gateway);
      await tester.pumpAndSettle();
      expect(gateway.prepareCount, 1);
      expect(gateway.requests, hasLength(2));
      expect(gateway.requests[0].requestId, startsWith('keep-1-'));
      expect(gateway.requests[1].requestId, startsWith('keep-2-'));
      final firstPrompt = gateway.requests.first.messages.last.content;
      final repair = gateway.requests.last.messages.last.content;
      expect(repair, startsWith(firstPrompt));
      expect(repair, contains('## 上一次填写的问题，请改正'));
      expect(repair, contains('invalid JSON'));
      for (final secret in ['sk-demo', 'private-output', 'private-error']) {
        expect(repair, isNot(contains(secret)));
      }
      expect(gateway.recordedActions, contains('commit_turn:向张飞致意'));
      expect(gateway.fallbackWarnings, isEmpty);
      expect(find.textContaining('正文已保留'), findsNothing);
      expect(gateway.floors, hasLength(2));
    },
  );

  testWidgets(
    'Bookkeeper preserves narration with a warning after three failures',
    (tester) async {
      final gateway = _RetryingPlayGateway(failureCount: 3);
      await _sendTurnWithRetry(tester, gateway);
      await tester.pumpAndSettle();
      expect(gateway.prepareCount, 1);
      expect(gateway.requests, hasLength(3));
      final streamRepair = gateway.requests[1].messages.last.content;
      expect(streamRepair, contains('Stream interrupted'));
      expect(streamRepair, isNot(contains('sk-stub')));
      expect(gateway.requests[2].messages.last.content, contains('Empty bookkeeper response'));
      expect(gateway.fallbackWarnings.single, contains('invalid JSON'));
      expect(find.textContaining('正文已保留'), findsOneWidget);
      expect(
        gateway.recordedActions.where(
          (action) => action.startsWith('commit_turn:'),
        ),
        isEmpty,
      );
      expect(gateway.floors.last['narration'], contains('不如同往村店共饮一杯'));
    },
  );

  testWidgets(
    'Cancelling the second bookkeeper request stops retrying without a warning',
    (tester) async {
      final gateway = _RetryingPlayGateway(
        failureCount: 1,
        pauseSecondAttempt: true,
      );
      await _sendTurnWithRetry(tester, gateway);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      expect(gateway.requests, hasLength(2));
      expect(gateway.fallbackWarnings, isEmpty);
      await tester.tap(find.byKey(const Key('play-stop-generation-button')));
      await tester.pumpAndSettle();
      expect(gateway.requests, hasLength(2));
      expect(gateway.fallbackWarnings, ['']);
      expect(find.textContaining('正文已保留'), findsNothing);
      expect(gateway.floors.last['narration'], contains('不如同往村店共饮一杯'));
    },
  );

  testWidgets('Library initializes Sanguo, toggles theme, and creates hot-growth world', (
    WidgetTester tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(412, 892));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    final gw = _InMemoryPlayGateway();
    await tester.pumpWidget(
      YggdrasillApp(
        gateway: gw,
        appDataDir: '/tmp/ygg-ui-lib',
        initialSettings: defaultAppSettings(),
        forceDesktopShell: false,
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('library-brand-mark')), findsNothing);
    expect(find.text('我的作品'), findsOneWidget);
    expect(find.text('三国演义·第一至三回'), findsWidgets);
    expect(find.text('示例作品'), findsNothing);
    expect(find.text('快速开局'), findsNothing);
    expect(find.text('角色卡'), findsNothing);
    expect(find.text('世界包'), findsNothing);
    expect(find.byType(YggPill), findsNothing);
    expect(find.text('第 0 轮'), findsNothing);
    expect(find.text('第 0 楼'), findsNothing);

    // 切换暗色主题（默认素白暗色）
    await tester.tap(find.byKey(const Key('theme-toggle-button')));
    await tester.pumpAndSettle();
    final darkScaffold = tester.widget<Scaffold>(find.byType(Scaffold).first);
    expect(darkScaffold.backgroundColor, YggThemeTokens.galleryDark.canvas);

    // 点击「一句开世界」创建零预设热生长世界
    await tester.tap(find.byKey(const Key('library-new-world-button')));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const Key('new-world-title-field')),
      '潮汐灯塔镇',
    );
    await tester.enterText(
      find.byKey(const Key('new-world-premise-field')),
      '群岛边缘常年被海雾笼罩的古老灯塔镇。',
    );
    await tester.tap(find.byKey(const Key('new-world-submit-button')));
    await tester.pumpAndSettle();

    expect(gw.recordedActions, contains('create_sandbox:潮汐灯塔镇'));
    expect(find.byType(PlayPage), findsOneWidget);
  });

  testWidgets('Mobile library cards omit source pills, show plain counts, and keep pending warning pill', (
    WidgetTester tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(412, 892));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    final gw = _InMemoryPlayGateway();
    gw.worlds.add(
      const WorldMeta(
        id: 'imported-card-1',
        title: '雾港旧事',
        subtitle: '',
        sourceType: 'imported_card',
        createdAt: '2026-12-08T00:00:00Z',
        updatedAt: '2026-12-09T00:00:00Z',
        activeSaveId: 'main',
        currentFloor: 3,
        currentTime: '雾历002年03月12日',
        currentLocation: '旧码头',
        pendingGrowthCount: 1,
        hasOriginCard: true,
        novelChapterCount: 2,
      ),
    );

    await tester.pumpWidget(
      YggdrasillApp(
        gateway: gw,
        appDataDir: '/tmp/ygg-ui-lib-v6',
        initialSettings: defaultAppSettings(),
        forceDesktopShell: false,
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('示例作品'), findsNothing);
    expect(find.text('快速开局'), findsNothing);
    expect(find.text('角色卡'), findsNothing);
    expect(find.text('世界包'), findsNothing);
    expect(find.text('本地目录'), findsNothing);
    expect(find.text('第 3 轮'), findsOneWidget);
    expect(find.text('2 章'), findsOneWidget);
    expect(find.text('1 项待审'), findsOneWidget);
    // 仅保留 pendingGrowthCount > 0 的语义待审提醒胶囊，无多余灰胶囊
    expect(find.byType(YggPill), findsOneWidget);
  });

  testWidgets(
    'Settings removes save button, autosaves with dispose flush, fetches models and selects reasoning effort',
    (WidgetTester tester) async {
      await tester.binding.setSurfaceSize(const Size(430, 900));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final gw = _InMemoryPlayGateway();
      AppSettings? updated;
      await tester.pumpWidget(
        YggdrasillApp(
          gateway: gw,
          appDataDir: '/tmp/ygg-ui-settings',
          homeOverride: SettingsPage(
            gateway: gw,
            appDataDir: '/tmp/ygg-ui-settings',
            initialSettings: defaultAppSettings(),
            onSettingsUpdated: (AppSettings s) => updated = s,
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 无右上角保存按钮
      expect(find.byKey(const Key('settings-save-button')), findsNothing);

      await tester.enterText(
        find.byKey(const Key('settings-primary-url')),
        'https://api.example.com/v1',
      );
      await tester.enterText(
        find.byKey(const Key('settings-primary-key')),
        'sk-demo',
      );
      // 等待防抖自动保存与自动拉取模型列表
      await tester.pump(const Duration(milliseconds: 650));
      await tester.pumpAndSettle();

      expect(gw.listModelsCalls, greaterThanOrEqualTo(1));
      expect(
        find.byKey(const Key('settings-primary-model-dropdown')),
        findsOneWidget,
      );
      expect(find.byKey(const Key('settings-autosave-status')), findsOneWidget);
      expect(find.text('已自动保存'), findsOneWidget);
      expect(find.textContaining('已读模型'), findsNothing);
      expect(find.textContaining('兼容普通模型'), findsNothing);

      // 从模型框内嵌下拉选择模型，立即自动保存
      await tester.tap(
        find.byKey(const Key('settings-primary-model-dropdown')),
      );
      await tester.pumpAndSettle();
      await tester.tap(
        find.byKey(const Key('settings-model-opt-deepseek-reasoner')),
      );
      await tester.pumpAndSettle();
      expect(updated?.primaryModel.model, 'deepseek-reasoner');
      expect(updated?.primaryModel.availableModels, contains('gpt-4o'));

      // 切换思考档位下拉为「高」，立即自动保存
      await tester.tap(
        find.byKey(const Key('settings-reasoning-effort-control')),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('settings-effort-high')));
      await tester.pumpAndSettle();
      expect(updated?.primaryModel.reasoningEffort, 'high');

      // 宽屏下模型输入框与思考档位合并成单行（Row）
      await tester.binding.setSurfaceSize(const Size(960, 900));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('settings-primary-model-effort-row')),
        findsOneWidget,
      );
      await tester.binding.setSurfaceSize(const Size(430, 900));
      await tester.pumpAndSettle();

      await tester.tap(
        find.byKey(const Key('settings-test-connection-button')),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('连接成功'), findsOneWidget);

      // 展开进阶设置并开启独立后台模型，采用同款内嵌下拉+刷新单行模型框
      final advTile = find.byKey(const Key('settings-advanced-tile'));
      await tester.ensureVisible(advTile);
      await tester.tap(advTile);
      await tester.pumpAndSettle();
      final keeperSwitch = find.byKey(
        const Key('settings-separate-bookkeeper-switch'),
      );
      await tester.ensureVisible(keeperSwitch);
      await tester.tap(keeperSwitch);
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('settings-keeper-model')), findsOneWidget);
      expect(
        find.byKey(const Key('settings-keeper-models-refresh')),
        findsOneWidget,
      );
      expect(updated?.separateBookkeeper, isTrue);

      // 未过防抖周期时直接销毁页面（dispose），立即 flush 落盘不丢数据
      await tester.ensureVisible(
        find.byKey(const Key('settings-primary-model')),
      );
      await tester.enterText(
        find.byKey(const Key('settings-primary-model')),
        'custom-flushed-model',
      );
      await tester.pump(const Duration(milliseconds: 50));
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pump();
      expect(updated?.primaryModel.model, 'custom-flushed-model');
      expect(gw._settings.primaryModel.model, 'custom-flushed-model');
    },
  );

  testWidgets(
    'PlayPage handles unconfigured banner, streaming turn, growth inbox accept/edit/discard, state drawer & world viewer',
    (WidgetTester tester) async {
      await tester.binding.setSurfaceSize(const Size(430, 900));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final gw = _InMemoryPlayGateway();

      // 1. 未配置模型时，可流畅浏览开场白，发送时给出温和引导条
      await tester.pumpWidget(
        YggdrasillApp(
          gateway: gw,
          appDataDir: '/tmp/ygg-ui-play',
          homeOverride: PlayPage(
            gateway: gw,
            appDataDir: '/tmp/ygg-ui-play',
            worldId: 'sanguo-bundled',
            settings: defaultAppSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('中平元年四月'), findsOneWidget);

      await tester.enterText(
        find.byKey(const Key('play-input-field')),
        '拱手向刘备致意',
      );
      await tester.tap(find.byKey(const Key('play-send-button')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('play-unconfigured-banner')), findsOneWidget);
      expect(find.text('去配置模型'), findsOneWidget);

      // 2. 配置主力模型后完成一轮流式叙事 + 后台记账
      final configured = const AppSettings(
        themeMode: 'light',
        themePreset: 'gallery',
        fontSize: 16.0,
        lineHeight: 1.75,
        primaryModel: ModelProfile(
          baseUrl: 'http://127.0.0.1:9999/v1',
          apiKey: 'sk-test',
          model: 'mock-narrator',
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
        YggdrasillApp(
          gateway: gw,
          appDataDir: '/tmp/ygg-ui-play',
          initialSettings: configured,
          homeOverride: PlayPage(
            gateway: gw,
            appDataDir: '/tmp/ygg-ui-play',
            worldId: 'sanguo-bundled',
            settings: configured,
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.enterText(
        find.byKey(const Key('play-input-field')),
        '上前向二人拱手问礼',
      );
      await tester.tap(find.byKey(const Key('play-send-button')));
      await tester.pumpAndSettle();
      expect(find.textContaining('不如同往村店共饮一杯'), findsOneWidget);
      expect(gw.recordedActions, contains('commit_turn:上前向二人拱手问礼'));

      // 3. 打开设定变更面板，依次执行 接受 / 编辑 / 丢弃
      await tester.tap(find.byKey(const Key('play-growth-inbox-button')));
      await tester.pumpAndSettle();
      expect(
        find.descendant(
          of: find.byType(GrowthInboxSheet),
          matching: find.text('设定变更'),
        ),
        findsOneWidget,
      );
      expect(
        find.descendant(
          of: find.byType(GrowthInboxSheet),
          matching: find.text('守灯人阿澄'),
        ),
        findsOneWidget,
      );
      expect(
        find.descendant(
          of: find.byType(GrowthInboxSheet),
          matching: find.text('灯塔石阶'),
        ),
        findsOneWidget,
      );

      final sheetScroll = find
          .descendant(
            of: find.byType(GrowthInboxSheet),
            matching: find.byType(Scrollable),
          )
          .first;
      final acceptBtn = find.byKey(const Key('growth-accept-grow-ev-1'));
      await tester.scrollUntilVisible(
        acceptBtn,
        120,
        scrollable: sheetScroll,
      );
      await tester.pumpAndSettle();
      await tester.tap(acceptBtn);
      await tester.pumpAndSettle();
      expect(gw.recordedActions, contains('growth:accept:grow-ev-1'));

      final editBtn = find.byKey(const Key('growth-edit-grow-loc-1'));
      await tester.scrollUntilVisible(editBtn, -120, scrollable: sheetScroll);
      await tester.pumpAndSettle();
      await tester.tap(editBtn);
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byKey(const Key('growth-edit-title-field')),
        '海雾灯塔石阶',
      );
      await tester.tap(find.byKey(const Key('growth-edit-save-button')));
      await tester.pumpAndSettle();
      expect(gw.recordedActions, contains('growth:edit:grow-loc-1'));
      expect(
        find.descendant(
          of: find.byType(GrowthInboxSheet),
          matching: find.text('海雾灯塔石阶'),
        ),
        findsOneWidget,
      );

      final discardBtn = find.byKey(const Key('growth-discard-grow-role-1'));
      await tester.scrollUntilVisible(
        discardBtn,
        -120,
        scrollable: sheetScroll,
      );
      await tester.pumpAndSettle();
      await tester.tap(discardBtn);
      await tester.pumpAndSettle();
      expect(gw.recordedActions, contains('growth:discard:grow-role-1'));

      // 关闭收件箱
      await tester.tap(find.byIcon(YggIcons.close));
      await tester.pumpAndSettle();

      // 4. 打开只读状态面板
      await tester.tap(find.byKey(const Key('play-state-drawer-button')));
      await tester.pumpAndSettle();
      expect(find.text('当前状态'), findsOneWidget);
      expect(find.textContaining('幽州 · 涿郡 · 涿县'), findsOneWidget);
      await tester.tap(find.byIcon(YggIcons.close));
      await tester.pumpAndSettle();

      // 5. 打开只读世界树与档案浏览页
      await tester.tap(find.byKey(const Key('play-world-viewer-button')));
      await tester.pumpAndSettle();
      expect(find.byType(WorldViewerPage), findsOneWidget);
      expect(find.byKey(const Key('world-tree-interactive-viewer')), findsOneWidget);
      expect(find.text('桃园结义'), findsOneWidget);

      // 点击事件节点查看只读详情
      await tester.tap(find.byKey(const Key('event-node-桃园结义')));
      await tester.pumpAndSettle();
      expect(find.textContaining('焚香结义'), findsOneWidget);
      await tester.tap(find.byIcon(YggIcons.close));
      await tester.pumpAndSettle();

      // 切至角色档案 & 世界设定标签
      await tester.tap(find.text('角色档案'));
      await tester.pumpAndSettle();
      expect(find.text('刘备'), findsWidgets);

      await tester.tap(find.text('世界设定'));
      await tester.pumpAndSettle();
      expect(find.text('涿县'), findsWidgets);
    },
  );

  test('UI widget sources contain zero hardcoded non-comment Chinese literals', () {
    final cjk = RegExp(r'[\u4e00-\u9fff]');
    final dirs = <Directory>[
      Directory('lib/features'),
      Directory('lib/theme'),
    ];
    final violations = <String>[];

    for (final dir in dirs) {
      for (final entity in dir.listSync(recursive: true)) {
        if (entity is! File || !entity.path.endsWith('.dart')) continue;
        final lines = entity.readAsLinesSync();
        for (var i = 0; i < lines.length; i++) {
          final line = lines[i];
          // 剥离单行注释后再检查字符串字面量
          final codePart = line.replaceFirst(RegExp(r'//.*$'), '');
          if (cjk.hasMatch(codePart)) {
            violations.add('${entity.path}:${i + 1}: $codePart');
          }
        }
      }
    }

    expect(
      violations,
      isEmpty,
      reason: 'UI widgets must load Chinese copy via AppLocalizations:\n${violations.join('\n')}',
    );
  });

  test('WorldSessionBundle and WorldGraphModel parse cleanly', () {
    final gw = _InMemoryPlayGateway();
    final session = WorldSessionBundle.parse(gw._buildSessionJson('sanguo-bundled'));
    expect(session.title, '三国演义·第一至三回');
    expect(session.pendingGrowthCount, 3);
  });

  testWidgets(
    'PlayPage preserves input draft when prepareTurnContext fails or stream errors before narration',
    (WidgetTester tester) async {
      await tester.binding.setSurfaceSize(const Size(430, 900));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final gw = _InMemoryPlayGateway();
      const configured = AppSettings(
        themeMode: 'light',
        themePreset: 'gallery',
        fontSize: 16.0,
        lineHeight: 1.75,
        primaryModel: ModelProfile(
          baseUrl: 'http://127.0.0.1:9999/v1',
          apiKey: 'sk-test',
          model: 'mock-narrator',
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
        YggdrasillApp(
          gateway: gw,
          appDataDir: '/tmp/ygg-ui-play-draft',
          initialSettings: configured,
          homeOverride: PlayPage(
            gateway: gw,
            appDataDir: '/tmp/ygg-ui-play-draft',
            worldId: 'sanguo-bundled',
            settings: configured,
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 1) storagePrepareTurnContext 抛错：展示警告且恢复输入草稿
      gw.prepareContextError = StateError('模拟上下文构建失败');
      await tester.enterText(
        find.byKey(const Key('play-input-field')),
        '推开木门探查',
      );
      await tester.tap(find.byKey(const Key('play-send-button')));
      await tester.pumpAndSettle();
      expect(find.textContaining('模拟上下文构建失败'), findsOneWidget);
      final field1 = tester.widget<TextField>(
        find.byKey(const Key('play-input-field')),
      );
      expect(field1.controller?.text, '推开木门探查');
      expect(field1.controller?.selection.baseOffset, '推开木门探查'.length);

      // 2) 流式在空正文前报错：展示警告且恢复输入草稿
      gw.prepareContextError = null;
      gw.emptyStreamError = '模拟流式空正文异常';
      await tester.enterText(
        find.byKey(const Key('play-input-field')),
        '压低脚步声靠近',
      );
      await tester.tap(find.byKey(const Key('play-send-button')));
      await tester.pumpAndSettle();
      expect(find.textContaining('模拟流式空正文异常'), findsOneWidget);
      final field2 = tester.widget<TextField>(
        find.byKey(const Key('play-input-field')),
      );
      expect(field2.controller?.text, '压低脚步声靠近');
      expect(field2.controller?.selection.baseOffset, '压低脚步声靠近'.length);
    },
  );

  WorldCharacterGroup makeRole(
    String id, {
    String? displayName,
    String category = '配角',
  }) {
    return WorldCharacterGroup(
      id: id,
      displayName: displayName ?? id,
      aliases: const <String>[],
      category: category,
      enabled: true,
      present: false,
      alive: '存续',
      location: null,
      currentProfileId: null,
      profiles: const <WorldCharacterProfile>[],
    );
  }

  testWidgets(
    'RoleplayOpeningDialog switches from legacy custom player to same-name role group',
    (WidgetTester tester) async {
      await tester.binding.setSurfaceSize(const Size(900, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      RoleplayOpeningResult? submitted;
      await tester.pumpWidget(
        YggdrasillApp(
          gateway: _InMemoryPlayGateway(),
          appDataDir: '/tmp/ygg-ui-opening-role-1',
          initialSettings: defaultAppSettings(),
          homeOverride: Scaffold(
            body: Builder(
              builder: (BuildContext ctx) => ElevatedButton(
                onPressed: () async {
                  submitted = await showDialog<RoleplayOpeningResult>(
                    context: ctx,
                    builder: (_) => RoleplayOpeningDialog(
                      openingPlans: const <OpeningPlanItem>[],
                      characters: <WorldCharacterGroup>[
                        makeRole('卡吉特', category: '同伴'),
                        makeRole('洛克', category: '主角'),
                      ],
                      initialIdentity: const PlayerIdentityModel(
                        mode: 'custom',
                        displayName: '洛克',
                        bio: '旧沙盒自建简介',
                        configured: true,
                      ),
                      asDialog: true,
                    ),
                  );
                },
                child: const Text('open-legacy-match'),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('open-legacy-match'));
      await tester.pumpAndSettle();

      // 默认切入「扮演角色」并预选排在后面的同名角色组「洛克」
      expect(find.byKey(const Key('roleplay-opening-role-list')), findsOneWidget);
      expect(find.byKey(const Key('roleplay-opening-custom-name')), findsNothing);
      await tester.tap(find.byKey(const Key('roleplay-opening-submit-btn')));
      await tester.pumpAndSettle();
      expect(submitted?.playerMode, 'roleplay');
      expect(submitted?.roleId, '洛克');
    },
  );

  testWidgets(
    'RoleplayOpeningDialog prefers plan/defaultRoleId and protagonist category over first item',
    (WidgetTester tester) async {
      await tester.binding.setSurfaceSize(const Size(900, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final roles = <WorldCharacterGroup>[
        makeRole('卡吉特', category: '同伴'),
        makeRole('艾拉', category: '主角'),
        makeRole('洛克', category: '游侠'),
      ];

      // 1) 无旧档且无 defaultRoleId 时优先选中 分类: 主角（「艾拉」）
      RoleplayOpeningResult? resProtag;
      await tester.pumpWidget(
        YggdrasillApp(
          gateway: _InMemoryPlayGateway(),
          appDataDir: '/tmp/ygg-ui-opening-role-2a',
          initialSettings: defaultAppSettings(),
          homeOverride: Scaffold(
            body: Builder(
              builder: (BuildContext ctx) => ElevatedButton(
                onPressed: () async {
                  resProtag = await showDialog<RoleplayOpeningResult>(
                    context: ctx,
                    builder: (_) => RoleplayOpeningDialog(
                      openingPlans: const <OpeningPlanItem>[],
                      characters: roles,
                      asDialog: true,
                    ),
                  );
                },
                child: const Text('open-protag'),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('open-protag'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('roleplay-opening-submit-btn')));
      await tester.pumpAndSettle();
      expect(resProtag?.playerMode, 'roleplay');
      expect(resProtag?.roleId, '艾拉');

      // 2) 有方案 defaultRoleId 时优先方案，切换方案同步更新预选角色
      RoleplayOpeningResult? resPlan;
      await tester.pumpWidget(
        YggdrasillApp(
          key: const ValueKey('plan-case'),
          gateway: _InMemoryPlayGateway(),
          appDataDir: '/tmp/ygg-ui-opening-role-2b',
          initialSettings: defaultAppSettings(),
          homeOverride: Scaffold(
            body: Builder(
              builder: (BuildContext ctx) => ElevatedButton(
                onPressed: () async {
                  resPlan = await showDialog<RoleplayOpeningResult>(
                    context: ctx,
                    builder: (_) => RoleplayOpeningDialog(
                      openingPlans: const <OpeningPlanItem>[
                        OpeningPlanItem(
                          id: 'p1',
                          title: '方案一',
                          summary: '',
                          isDefault: true,
                          defaultRoleId: '洛克',
                        ),
                        OpeningPlanItem(
                          id: 'p2',
                          title: '方案二',
                          summary: '',
                          defaultRoleId: '卡吉特',
                        ),
                      ],
                      characters: roles,
                      defaultRoleId: '艾拉',
                      asDialog: true,
                    ),
                  );
                },
                child: const Text('open-plan'),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('open-plan'));
      await tester.pumpAndSettle();
      expect(
        find.descendant(
          of: find.byKey(const Key('roleplay-opening-preview')),
          matching: find.textContaining('洛克'),
        ),
        findsOneWidget,
      );
      await tester.tap(find.byKey(const Key('roleplay-opening-plan-p2')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('roleplay-opening-submit-btn')));
      await tester.pumpAndSettle();
      expect(resPlan?.playerMode, 'roleplay');
      expect(resPlan?.planId, 'p2');
      expect(resPlan?.roleId, '卡吉特');
    },
  );

  testWidgets(
    'RoleplayOpeningDialog keeps custom mode when no matching role or defaultRoleId exists',
    (WidgetTester tester) async {
      await tester.binding.setSurfaceSize(const Size(900, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      RoleplayOpeningResult? res;
      await tester.pumpWidget(
        YggdrasillApp(
          gateway: _InMemoryPlayGateway(),
          appDataDir: '/tmp/ygg-ui-opening-role-3',
          initialSettings: defaultAppSettings(),
          homeOverride: Scaffold(
            body: Builder(
              builder: (BuildContext ctx) => ElevatedButton(
                onPressed: () async {
                  res = await showDialog<RoleplayOpeningResult>(
                    context: ctx,
                    builder: (_) => RoleplayOpeningDialog(
                      openingPlans: const <OpeningPlanItem>[],
                      characters: <WorldCharacterGroup>[
                        makeRole('卡吉特', category: '同伴'),
                        makeRole('洛克', category: '主角'),
                      ],
                      initialIdentity: const PlayerIdentityModel(
                        mode: 'custom',
                        displayName: '无名旅人',
                        bio: '漂泊海岸的记录者',
                        appearance: '灰斗篷',
                        configured: true,
                      ),
                      asDialog: true,
                    ),
                  );
                },
                child: const Text('open-custom'),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('open-custom'));
      await tester.pumpAndSettle();

      final nameField = tester.widget<TextField>(
        find.byKey(const Key('roleplay-opening-custom-name')),
      );
      final bioField = tester.widget<TextField>(
        find.byKey(const Key('roleplay-opening-custom-bio')),
      );
      final appField = tester.widget<TextField>(
        find.byKey(const Key('roleplay-opening-custom-appearance')),
      );
      expect(nameField.controller?.text, '无名旅人');
      expect(bioField.controller?.text, '漂泊海岸的记录者');
      expect(appField.controller?.text, '灰斗篷');
      await tester.tap(find.byKey(const Key('roleplay-opening-submit-btn')));
      await tester.pumpAndSettle();
      expect(res?.playerMode, 'custom');
      expect(res?.customName, '无名旅人');
      expect(res?.customBio, '漂泊海岸的记录者');
      expect(res?.customAppearance, '灰斗篷');
    },
  );

  testWidgets(
    'Desktop play header separates adjust-opening vs new-save and manages saves with rename/delete/reset',
    (WidgetTester tester) async {
      await tester.binding.setSurfaceSize(const Size(1280, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final gw = _InMemoryPlayGateway();
      var focusSidebarCalls = 0;

      await tester.pumpWidget(
        YggdrasillApp(
          gateway: gw,
          appDataDir: '/tmp/ygg-play-ux-01-a',
          initialSettings: defaultAppSettings(),
          homeOverride: PlayPage(
            gateway: gw,
            appDataDir: '/tmp/ygg-play-ux-01-a',
            worldId: 'sanguo-bundled',
            settings: defaultAppSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            embeddedInIde: true,
            onFocusPlaySidebar: () => focusSidebarCalls++,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // (a) 第 0 轮：身份签打开「调整开局」（replaceActiveIfUnused: true，无存档名框，提交钮「确认开局」）
      await tester.tap(find.byKey(const Key('play-header-identity-pill')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('roleplay-opening-dialog')), findsOneWidget);
      expect(
        find.descendant(
          of: find.byKey(const Key('roleplay-opening-dialog')),
          matching: find.text('调整开局'),
        ),
        findsOneWidget,
      );
      expect(find.byKey(const Key('roleplay-opening-save-name')), findsNothing);
      expect(
        find.descendant(
          of: find.byKey(const Key('roleplay-opening-submit-btn')),
          matching: find.text('确认开局'),
        ),
        findsOneWidget,
      );
      await tester.tap(find.byKey(const Key('roleplay-opening-close-btn')));
      await tester.pumpAndSettle();

      // 顶栏 `+` 打开「新建存档」（replaceActiveIfUnused: false，含存档名框，提交钮「创建存档」）
      await tester.tap(find.byKey(const Key('play-header-new-save-btn')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('roleplay-opening-dialog')), findsOneWidget);
      expect(
        find.descendant(
          of: find.byKey(const Key('roleplay-opening-dialog')),
          matching: find.text('新建存档'),
        ),
        findsOneWidget,
      );
      expect(find.byKey(const Key('roleplay-opening-save-name')), findsOneWidget);
      expect(
        find.descendant(
          of: find.byKey(const Key('roleplay-opening-submit-btn')),
          matching: find.text('创建存档'),
        ),
        findsOneWidget,
      );
      await tester.enterText(
        find.byKey(const Key('roleplay-opening-save-name')),
        '支线档案',
      );
      await tester.tap(find.byKey(const Key('roleplay-opening-submit-btn')));
      await tester.pumpAndSettle();

      expect(gw.openingSaveCalls, hasLength(1));
      expect(gw.openingSaveCalls.last['options']['replaceActiveIfUnused'], isFalse);
      expect(gw.openingSaveCalls.last['saveName'], '支线档案');
      expect(gw.saveSlots, hasLength(2));

      // (b) 桌面顶栏 play-header-save-trigger 切换存档至 main
      await tester.tap(find.byKey(const Key('play-header-save-trigger')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('play-save-menu-item-main')), findsOneWidget);
      expect(find.byKey(const Key('play-save-menu-new')), findsOneWidget);
      expect(find.byKey(const Key('play-save-menu-manage')), findsOneWidget);
      await tester.tap(find.byKey(const Key('play-save-menu-item-main')));
      await tester.pumpAndSettle();
      expect(gw.activeSaveId, 'main');

      // 从下拉进入「存档管理」弹窗：无文本输入框陷阱，支持新建、重命名（含空校验）与删除
      await tester.tap(find.byKey(const Key('play-header-save-trigger')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('play-save-menu-manage')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('play-saves-dialog')), findsOneWidget);
      expect(find.byKey(const Key('play-saves-create-btn')), findsOneWidget);
      expect(
        find.descendant(
          of: find.byKey(const Key('play-saves-dialog')),
          matching: find.byType(TextField),
        ),
        findsNothing,
      );

      // 重命名「支线档案」（save-2）并校验空名称提示
      await tester.tap(find.byKey(const Key('play-saves-rename-save-2')));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byKey(const Key('play-save-rename-input')),
        '   ',
      );
      await tester.tap(find.byKey(const Key('play-save-rename-confirm')));
      await tester.pumpAndSettle();
      expect(find.text('请输入存档名称'), findsOneWidget);

      await tester.enterText(
        find.byKey(const Key('play-save-rename-input')),
        '改名支线',
      );
      await tester.tap(find.byKey(const Key('play-save-rename-confirm')));
      await tester.pumpAndSettle();
      expect(find.text('改名支线'), findsOneWidget);

      // 删除非当前存档 save-2
      await tester.tap(find.byKey(const Key('play-saves-delete-save-2')));
      await tester.pumpAndSettle();
      expect(find.textContaining('确认删除存档「改名支线」'), findsOneWidget);
      await tester.tap(find.byKey(const Key('play-save-delete-confirm')));
      await tester.pumpAndSettle();
      expect(find.text('改名支线'), findsNothing);
      expect(gw.saveSlots, hasLength(1));

      // 删除仅存末档 main -> 提示重置为新的默认存档
      await tester.tap(find.byKey(const Key('play-saves-delete-main')));
      await tester.pumpAndSettle();
      expect(find.textContaining('是当前仅有的存档'), findsOneWidget);
      await tester.tap(find.byKey(const Key('play-save-delete-confirm')));
      await tester.pumpAndSettle();
      expect(gw.saveSlots, hasLength(1));
      expect(gw.saveSlots.first['name'], '默认存档');
      expect(gw.activeSaveId, isNot('main'));

      // 关闭「存档管理」弹窗后，模拟推进到第 1 轮，再点身份签应聚焦左栏而非弹开局窗
      Navigator.of(
        tester.element(find.byKey(const Key('play-saves-dialog'))),
      ).pop();
      await tester.pumpAndSettle();

      gw.saveSlots.first['current_floor'] = 1;
      gw.floors.add(<String, dynamic>{
        'floor': 1,
        'timestamp': '2026-12-06T00:10:00Z',
        'input': '上前查看榜文',
        'narration': '人群低声议论。',
        'warnings': const <String>[],
        'state': gw.floors.first['state'],
      });
      await tester.pumpWidget(
        YggdrasillApp(
          key: const ValueKey('floor1-play'),
          gateway: gw,
          appDataDir: '/tmp/ygg-play-ux-01-b',
          initialSettings: defaultAppSettings(),
          homeOverride: PlayPage(
            gateway: gw,
            appDataDir: '/tmp/ygg-play-ux-01-b',
            worldId: 'sanguo-bundled',
            settings: defaultAppSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            embeddedInIde: true,
            onFocusPlaySidebar: () => focusSidebarCalls++,
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('play-header-identity-pill')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('roleplay-opening-dialog')), findsNothing);
      expect(focusSidebarCalls, 1);
    },
  );

  testWidgets(
    'Opening dialog supports preset/AI/custom greeting, regenerates floor 0 in place, and creates save from saves dialog',
    (WidgetTester tester) async {
      await tester.binding.setSurfaceSize(const Size(1280, 900));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      const configured = AppSettings(
        themeMode: 'light',
        themePreset: 'gallery',
        fontSize: 16.0,
        lineHeight: 1.75,
        primaryModel: ModelProfile(
          baseUrl: 'http://127.0.0.1:9999/v1',
          apiKey: 'sk-test',
          model: 'mock-narrator',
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

      final gw = _InMemoryPlayGateway(settings: configured);
      gw.extractTurnOptionsHandler = (String narration) {
        if (narration.contains('叩门入城')) {
          return jsonEncode(<String, Object?>{
            'cleanNarration': '雨夜湿冷，城楼鼓声低沉。',
            'options': <String>['叩门入城', '绕道南门'],
            'extracted': true,
          });
        }
        return jsonEncode(<String, Object?>{
          'cleanNarration': narration,
          'options': const <String>[],
          'extracted': false,
        });
      };

      await tester.pumpWidget(
        YggdrasillApp(
          gateway: gw,
          appDataDir: '/tmp/ygg-opening-modes',
          initialSettings: configured,
          homeOverride: PlayPage(
            gateway: gw,
            appDataDir: '/tmp/ygg-opening-modes',
            worldId: 'sanguo-bundled',
            settings: configured,
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            embeddedInIde: true,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 1) 从「存档管理」弹窗直接点击新建存档：应关闭存档管理并打开标题为「新建存档」的开局窗
      await tester.tap(find.byKey(const Key('play-header-save-trigger')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('play-save-menu-manage')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('play-saves-dialog')), findsOneWidget);

      await tester.tap(find.byKey(const Key('play-saves-create-btn')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('play-saves-dialog')), findsNothing);
      expect(find.byKey(const Key('roleplay-opening-dialog')), findsOneWidget);
      expect(
        find.descendant(
          of: find.byKey(const Key('roleplay-opening-dialog')),
          matching: find.text('新建存档'),
        ),
        findsOneWidget,
      );

      // 2) 切换「自定」校验空文本，随后提交自定义开场白
      expect(
        find.byKey(const Key('roleplay-opening-greeting-segmented')),
        findsOneWidget,
      );
      await tester.ensureVisible(
        find.byKey(const Key('roleplay-opening-greeting-custom')),
      );
      await tester.tap(
        find.byKey(const Key('roleplay-opening-greeting-custom')),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('roleplay-opening-submit-btn')));
      await tester.pumpAndSettle();
      expect(find.text('请输入开场白正文'), findsOneWidget);

      await tester.enterText(
        find.byKey(const Key('roleplay-opening-custom-greeting')),
        '雪夜城门半掩，火把映红青砖。',
      );
      await tester.tap(find.byKey(const Key('roleplay-opening-submit-btn')));
      await tester.pumpAndSettle();

      expect(gw.openingSaveCalls.last['options']['openingMode'], 'custom');
      expect(
        gw.openingSaveCalls.last['options']['openingGreeting'],
        '雪夜城门半掩，火把映红青砖。',
      );
      expect(find.text('雪夜城门半掩，火把映红青砖。'), findsOneWidget);

      // 3) 再次新建存档，切换「AI 生成」并填提示：创建后自动流式生成并剥离行动选项，保持第 0 轮
      gw.customStreamText = '雨夜湿冷，城楼鼓声低沉。\n\n---\n1. 叩门入城\n2. 绕道南门';
      await tester.tap(find.byKey(const Key('play-header-new-save-btn')));
      await tester.pumpAndSettle();
      await tester.ensureVisible(
        find.byKey(const Key('roleplay-opening-greeting-ai')),
      );
      await tester.tap(find.byKey(const Key('roleplay-opening-greeting-ai')));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byKey(const Key('roleplay-opening-ai-hint')),
        '从雨夜入城写起',
      );
      await tester.tap(find.byKey(const Key('roleplay-opening-submit-btn')));
      await tester.pumpAndSettle();

      expect(gw.openingSaveCalls.last['options']['openingMode'], 'ai');
      expect(gw.openingPromptHints, <String>['从雨夜入城写起']);
      expect(gw.committedOpenings.last, '雨夜湿冷，城楼鼓声低沉。');
      expect(find.text('雨夜湿冷，城楼鼓声低沉。'), findsOneWidget);
      expect(find.text('叩门入城'), findsOneWidget);
      expect(find.text('绕道南门'), findsOneWidget);
      expect(gw.floors, hasLength(1));

      // 4) 第 0 轮点击「重新生成」按钮原位重绘开场白，不增加轮次
      gw.customStreamText = '晨钟破雾，城门缓缓启开。';
      await tester.tap(find.byKey(const Key('play-generate-opening-btn')));
      await tester.pumpAndSettle();
      expect(gw.committedOpenings.last, '晨钟破雾，城门缓缓启开。');
      expect(find.text('晨钟破雾，城门缓缓启开。'), findsOneWidget);
      expect(gw.floors, hasLength(1));
    },
  );

  testWidgets(
    'Desktop embedded play renders only one stop button and one streaming status while streaming',
    (WidgetTester tester) async {
      await tester.binding.setSurfaceSize(const Size(1280, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      const configured = AppSettings(
        themeMode: 'light',
        themePreset: 'gallery',
        fontSize: 16.0,
        lineHeight: 1.75,
        primaryModel: ModelProfile(
          baseUrl: 'http://127.0.0.1:9999/v1',
          apiKey: 'sk-test',
          model: 'mock-narrator',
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

      final gw = _InMemoryPlayGateway(settings: configured);
      final gate = Completer<void>();
      gw.customStreamText = '风卷旗角，人群议论纷纷。';
      gw.streamGate = gate;

      await tester.pumpWidget(
        YggdrasillApp(
          gateway: gw,
          appDataDir: '/tmp/ygg-desktop-single-spinner',
          initialSettings: configured,
          homeOverride: PlayPage(
            gateway: gw,
            appDataDir: '/tmp/ygg-desktop-single-spinner',
            worldId: 'sanguo-bundled',
            settings: configured,
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            embeddedInIde: true,
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.enterText(
        find.byKey(const Key('play-input-field')),
        '查看榜文',
      );
      await tester.tap(find.byKey(const Key('play-send-button')));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));

      expect(
        find.byKey(const Key('play-stop-generation-button')),
        findsOneWidget,
      );
      expect(find.text('正在生成…'), findsOneWidget);
      expect(
        find.textContaining('风卷旗角，人群议论纷纷。', findRichText: true),
        findsOneWidget,
      );

      gate.complete();
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('play-stop-generation-button')),
        findsNothing,
      );
      expect(find.text('正在生成…'), findsNothing);
    },
  );

  testWidgets(
    'PlayPage rollback dialog defaults to keeping growth, supports opt-in rollback, and cancels cleanly',
    (WidgetTester tester) async {
      await tester.binding.setSurfaceSize(const Size(1280, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final gw = _InMemoryPlayGateway();
      gw.floors = <Map<String, dynamic>>[
        ...gw.floors,
        <String, dynamic>{
          'floor': 1,
          'timestamp': '2026-12-06T00:05:00Z',
          'input': '登上灯塔石阶',
          'narration': '海雾散开，守灯人阿澄提灯迎出。',
          'warnings': const <String>[],
          'state': gw.floors.first['state'],
        },
      ];

      await tester.pumpWidget(
        YggdrasillApp(
          gateway: gw,
          appDataDir: '/tmp/ygg-ui-rollback',
          homeOverride: PlayPage(
            gateway: gw,
            appDataDir: '/tmp/ygg-ui-rollback',
            worldId: 'sanguo-bundled',
            settings: defaultAppSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 1) 点击取消不触发回退
      await tester.tap(find.byKey(const Key('play-rollback-button')));
      await tester.pumpAndSettle();
      final checkboxFinder = find.byKey(
        const Key('play-rollback-growth-checkbox'),
      );
      expect(checkboxFinder, findsOneWidget);
      expect(tester.widget<CheckboxListTile>(checkboxFinder).value, isFalse);
      expect(find.text('同时撤回本轮新增的设定变更（2 项）'), findsOneWidget);
      expect(find.text('将撤回第 1 轮的正文内容与本轮状态更新。'), findsOneWidget);

      await tester.tap(find.text('取消'));
      await tester.pumpAndSettle();
      expect(gw.floors, hasLength(2));
      expect(
        gw.recordedActions.where((String a) => a.startsWith('rollback:')),
        isEmpty,
      );

      // 2) 默认不勾选直接确认：传入 rollbackGrowth=false，保留文件类设定变更（移除纯 event）
      await tester.tap(find.byKey(const Key('play-rollback-button')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('play-confirm-rollback-button')));
      await tester.pumpAndSettle();

      expect(gw.recordedActions.last, 'rollback:0:false');
      expect(gw.floors, hasLength(1));
      expect(gw.growthInbox.map((Map<String, dynamic> e) => e['id']), <String>[
        'grow-role-1',
        'grow-loc-1',
      ]);
      expect(
        gw.growthInbox.every((Map<String, dynamic> e) => e['floor'] == 0),
        isTrue,
      );

      // 3) 恢复第 1 轮并勾选复选框后确认：传入 rollbackGrowth=true，撤回本轮设定变更
      gw.floors = <Map<String, dynamic>>[
        ...gw.floors,
        <String, dynamic>{
          'floor': 1,
          'timestamp': '2026-12-06T00:06:00Z',
          'input': '再登灯塔石阶',
          'narration': '海雾再次涌上石阶。',
          'warnings': const <String>[],
          'state': gw.floors.first['state'],
        },
      ];
      gw.growthInbox = <Map<String, dynamic>>[
        <String, dynamic>{
          'id': 'grow-loc-2',
          'floor': 1,
          'kind': 'location',
          'entity_id': '灯塔平台',
          'title': '灯塔平台',
          'summary': '观海平台。',
          'status': 'pending',
          'file_paths': <String>['世界书/地点/灯塔平台.txt'],
          'moved_files': const <Object>[],
          'editable_fields': const <String, dynamic>{},
          'created_at': '2026-12-06T00:06:00Z',
        },
      ];
      await tester.pumpWidget(
        YggdrasillApp(
          gateway: gw,
          appDataDir: '/tmp/ygg-ui-rollback-optin',
          homeOverride: PlayPage(
            key: const ValueKey<String>('rollback-optin'),
            gateway: gw,
            appDataDir: '/tmp/ygg-ui-rollback-optin',
            worldId: 'sanguo-bundled',
            settings: defaultAppSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const Key('play-rollback-button')));
      await tester.pumpAndSettle();
      expect(find.text('同时撤回本轮新增的设定变更（1 项）'), findsOneWidget);
      await tester.tap(checkboxFinder);
      await tester.pumpAndSettle();
      expect(tester.widget<CheckboxListTile>(checkboxFinder).value, isTrue);
      await tester.tap(find.byKey(const Key('play-confirm-rollback-button')));
      await tester.pumpAndSettle();

      expect(gw.recordedActions.last, 'rollback:0:true');
      expect(gw.floors, hasLength(1));
      expect(gw.growthInbox, isEmpty);
    },
  );

  testWidgets(
    '对话流原位设定变更卡片支持不弹窗单条接受/丢弃与全部接受，收件箱支持自动通过与已接受项事后编辑/丢弃',
    (WidgetTester tester) async {
      await tester.binding.setSurfaceSize(const Size(1100, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final gw = _InMemoryPlayGateway();
      await tester.pumpWidget(
        YggdrasillApp(
          gateway: gw,
          appDataDir: '/tmp/ygg-ui-inline-growth',
          homeOverride: PlayPage(
            gateway: gw,
            appDataDir: '/tmp/ygg-ui-inline-growth',
            worldId: 'sanguo-bundled',
            settings: defaultAppSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 1) 不打开弹窗，直接在对话流底部卡片点击单条接受与丢弃
      expect(find.byKey(const Key('play-inline-growth-pill')), findsOneWidget);
      final inlineAccept = find.byKey(
        const Key('play-inline-growth-accept-grow-ev-1'),
      );
      await tester.ensureVisible(inlineAccept);
      await tester.tap(inlineAccept);
      await tester.pumpAndSettle();
      expect(gw.recordedActions, contains('growth:accept:grow-ev-1'));
      expect(find.byKey(const Key('growth-inbox-dialog')), findsNothing);

      final inlineDiscard = find.byKey(
        const Key('play-inline-growth-discard-grow-role-1'),
      );
      await tester.ensureVisible(inlineDiscard);
      await tester.tap(inlineDiscard);
      await tester.pumpAndSettle();
      expect(gw.recordedActions, contains('growth:discard:grow-role-1'));
      expect(find.byKey(const Key('growth-inbox-dialog')), findsNothing);

      // 2) 原位一键「全部接受」清空剩余待审项并收起卡片
      final acceptAllInline = find.byKey(
        const Key('play-inline-growth-accept-all'),
      );
      await tester.ensureVisible(acceptAllInline);
      await tester.tap(acceptAllInline);
      await tester.pumpAndSettle();
      expect(gw.recordedActions, contains('growth:accept_all:*'));
      expect(find.byKey(const Key('play-inline-growth-pill')), findsNothing);

      // 3) 恢复待审项，打开收件箱验证顶部「全部接受」、自动通过开关以及已接受条目仍可编辑/丢弃
      gw.growthInbox = <Map<String, dynamic>>[
        <String, dynamic>{
          'id': 'grow-a',
          'floor': 1,
          'kind': 'location',
          'entity_id': '旧灯塔',
          'title': '旧灯塔',
          'summary': '港口尽头。',
          'status': 'pending',
          'file_paths': <String>['世界书/地点/旧灯塔.txt'],
          'moved_files': const <Object>[],
          'editable_fields': const <String, dynamic>{},
          'created_at': '2026-12-06T00:05:00Z',
        },
        <String, dynamic>{
          'id': 'grow-b',
          'floor': 1,
          'kind': 'event',
          'entity_id': '夜航',
          'title': '夜航',
          'summary': '启锚离港。',
          'status': 'pending',
          'file_paths': const <String>[],
          'moved_files': const <Object>[],
          'editable_fields': const <String, dynamic>{},
          'created_at': '2026-12-06T00:05:00Z',
        },
      ];
      await tester.pumpWidget(
        YggdrasillApp(
          gateway: gw,
          appDataDir: '/tmp/ygg-ui-inline-growth-2',
          homeOverride: PlayPage(
            key: const ValueKey<String>('inline-growth-2'),
            gateway: gw,
            appDataDir: '/tmp/ygg-ui-inline-growth-2',
            worldId: 'sanguo-bundled',
            settings: defaultAppSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const Key('play-growth-inbox-button')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('growth-accept-all-button')), findsOneWidget);
      await tester.tap(find.byKey(const Key('growth-accept-all-button')));
      await tester.pumpAndSettle();
      expect(
        gw.growthInbox.every((Map<String, dynamic> e) => e['status'] == 'accepted'),
        isTrue,
      );

      // 已接受条目仍开放编辑与丢弃按钮
      expect(find.byKey(const Key('growth-edit-grow-a')), findsOneWidget);
      expect(find.byKey(const Key('growth-discard-grow-a')), findsOneWidget);
      expect(find.byKey(const Key('growth-accept-grow-a')), findsNothing);

      // 切换自动通过开关同时保存全局偏好并触发 accept_all（若仍有待审）
      gw.growthInbox[0]['status'] = 'pending';
      await tester.tap(find.byKey(const Key('growth-auto-approve-switch')));
      await tester.pumpAndSettle();
      expect(gw.creativePrefs['auto_approve_growth'], isTrue);
      expect(gw.recordedActions, contains('creative_prefs:true'));
    },
  );

  testWidgets(
    '扮演流式思考块在正文到达前可折叠展示，正文出现后自动收起且不污染存档与记账',
    (WidgetTester tester) async {
      await tester.binding.setSurfaceSize(const Size(430, 900));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final gw = _ReasoningStreamPlayGateway();
      final defaults = defaultAppSettings();
      final settings = AppSettings(
        themeMode: defaults.themeMode,
        themePreset: defaults.themePreset,
        fontSize: defaults.fontSize,
        lineHeight: defaults.lineHeight,
        primaryModel: const ModelProfile(
          baseUrl: 'https://api.example.com/v1',
          apiKey: 'sk-play-thought',
          model: 'deepseek-reasoner',
          availableModels: <String>[],
        ),
        separateBookkeeper: false,
        bookkeeperModel: defaults.bookkeeperModel,
        bookkeeperResponseMode: defaults.bookkeeperResponseMode,
        recentLocalProjects: defaults.recentLocalProjects,
        allowEditBuiltinSkills: false,
      );

      await tester.pumpWidget(
        YggdrasillApp(
          gateway: gw,
          appDataDir: '/tmp/ygg-ui-play-thought',
          initialSettings: settings,
          homeOverride: PlayPage(
            gateway: gw,
            appDataDir: '/tmp/ygg-ui-play-thought',
            worldId: 'sanguo-bundled',
            settings: settings,
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.enterText(
        find.byKey(const Key('play-input-field')),
        '试探张飞态度',
      );
      await tester.tap(find.byKey(const Key('play-send-button')));
      await tester.pump();
      await tester.pump();

      // 仅收到 reasoningDelta 时：显示可折叠思考块，默认收起，点击可展开
      gw.releaseReasoning();
      await tester.pump();

      expect(
        find.byKey(const Key('play-streaming-thought-block')),
        findsOneWidget,
      );
      expect(
        find.byKey(const Key('play-streaming-thought-text')),
        findsNothing,
      );
      await tester.tap(find.byKey(const Key('play-streaming-thought-toggle')));
      await tester.pump();
      expect(find.text('分析张飞性格与桃园前情'), findsOneWidget);

      // 一旦正文开始输出，思考块自动隐藏
      gw.releaseDelta();
      await tester.pump();
      expect(
        find.byKey(const Key('play-streaming-thought-block')),
        findsNothing,
      );
      expect(find.textContaining('张飞瞪眼笑道：「且随我来！」'), findsOneWidget);

      gw.releaseDone();
      await tester.pumpAndSettle();

      expect(
        find.byKey(const Key('play-streaming-thought-block')),
        findsNothing,
      );
      expect(gw.lastCommittedNarration, '张飞瞪眼笑道：「且随我来！」');
      expect(
        gw.lastCommittedNarration,
        isNot(contains('分析张飞性格与桃园前情')),
      );
      expect(gw.lastBookkeeperNarration, '张飞瞪眼笑道：「且随我来！」');
      expect(
        gw.lastBookkeeperNarration,
        isNot(contains('分析张飞性格与桃园前情')),
      );
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    '扮演首包直接返回错误事件时停止加载、提示错误并恢复输入草稿',
    (WidgetTester tester) async {
      await tester.binding.setSurfaceSize(const Size(430, 900));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final gw = _InMemoryPlayGateway()
        ..emptyStreamError = '首包响应失败，请检查接口地址';
      final defaults = defaultAppSettings();
      final settings = AppSettings(
        themeMode: defaults.themeMode,
        themePreset: defaults.themePreset,
        fontSize: defaults.fontSize,
        lineHeight: defaults.lineHeight,
        primaryModel: const ModelProfile(
          baseUrl: 'https://api.example.com/v1',
          apiKey: 'sk-play-err',
          model: 'gpt-4o',
          availableModels: <String>[],
        ),
        separateBookkeeper: false,
        bookkeeperModel: defaults.bookkeeperModel,
        bookkeeperResponseMode: defaults.bookkeeperResponseMode,
        recentLocalProjects: defaults.recentLocalProjects,
        allowEditBuiltinSkills: false,
      );

      await tester.pumpWidget(
        YggdrasillApp(
          gateway: gw,
          appDataDir: '/tmp/ygg-ui-play-first-error',
          initialSettings: settings,
          homeOverride: PlayPage(
            gateway: gw,
            appDataDir: '/tmp/ygg-ui-play-first-error',
            worldId: 'sanguo-bundled',
            settings: settings,
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.enterText(
        find.byKey(const Key('play-input-field')),
        '推门查看街巷动静',
      );
      await tester.tap(find.byKey(const Key('play-send-button')));
      await tester.pumpAndSettle();

      expect(
        find.byKey(const Key('play-stop-generation-button')),
        findsNothing,
      );
      expect(find.byKey(const Key('play-send-button')), findsOneWidget);
      expect(find.textContaining('首包响应失败，请检查接口地址'), findsOneWidget);
      final inputField = tester.widget<TextField>(
        find.byKey(const Key('play-input-field')),
      );
      expect(inputField.controller?.text, '推门查看街巷动静');
      expect(
        inputField.controller?.selection.baseOffset,
        '推门查看街巷动静'.length,
      );
      expect(tester.takeException(), isNull);
    },
  );
}

class _ReasoningStreamPlayGateway extends _InMemoryPlayGateway {
  final Completer<void> _reasoningGate = Completer<void>();
  final Completer<void> _deltaGate = Completer<void>();
  final Completer<void> _doneGate = Completer<void>();
  String? lastCommittedNarration;
  String? lastBookkeeperNarration;

  void releaseReasoning() {
    if (!_reasoningGate.isCompleted) _reasoningGate.complete();
  }

  void releaseDelta() {
    if (!_deltaGate.isCompleted) _deltaGate.complete();
  }

  void releaseDone() {
    if (!_doneGate.isCompleted) _doneGate.complete();
  }

  @override
  Stream<LlmStreamEvent> llmStreamChat(LlmStreamRequest request) async* {
    if (request.responseMode == LlmResponseMode.text) {
      await _reasoningGate.future;
      yield LlmStreamEvent(
        requestId: request.requestId,
        kind: LlmStreamEventKind.reasoningDelta,
        delta: '分析张飞性格与桃园前情',
      );
      await _deltaGate.future;
      yield LlmStreamEvent(
        requestId: request.requestId,
        kind: LlmStreamEventKind.delta,
        delta: '张飞瞪眼笑道：「且随我来！」',
      );
      await _doneGate.future;
      yield LlmStreamEvent(
        requestId: request.requestId,
        kind: LlmStreamEventKind.done,
        delta: '',
        finishReason: 'stop',
      );
      return;
    }
    yield* super.llmStreamChat(request);
  }

  @override
  Future<String> storagePrepareBookkeeperPrompt({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
  }) {
    lastBookkeeperNarration = narration;
    return super.storagePrepareBookkeeperPrompt(
      appDataDir: appDataDir,
      worldId: worldId,
      input: input,
      narration: narration,
    );
  }

  @override
  Future<String> storageCommitTurn({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
    required String keepJsonText,
    bool allowPartial = false,
  }) {
    lastCommittedNarration = narration;
    return super.storageCommitTurn(
      appDataDir: appDataDir,
      worldId: worldId,
      input: input,
      narration: narration,
      keepJsonText: keepJsonText,
      allowPartial: allowPartial,
    );
  }
}
