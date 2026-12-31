import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/bridge/ygg_bridge.dart';
import 'package:yggdrasill_client/features/norms/norms_preset_editor_dialog.dart';
import 'package:yggdrasill_client/features/novel/novel_page.dart';
import 'package:yggdrasill_client/features/play/play_page.dart';
import 'package:yggdrasill_client/features/play/play_preferences_sheet.dart';
import 'package:yggdrasill_client/features/play/roleplay_opening_dialog.dart';
import 'package:yggdrasill_client/features/settings/settings_page.dart';
import 'package:yggdrasill_client/l10n/app_localizations.dart';
import 'package:yggdrasill_client/models/creative_prefs_models.dart';
import 'package:yggdrasill_client/models/norms_models.dart';
import 'package:yggdrasill_client/models/novel_models.dart';
import 'package:yggdrasill_client/models/play_models.dart';
import 'package:yggdrasill_client/theme/ygg_theme.dart';

import 'ide_gateway_stub_mixin.dart';

final GlobalKey _captureKey = GlobalKey();
bool _fontsLoaded = false;

Future<void> _loadCaptureFonts(WidgetTester tester) async {
  final fontFile = Platform.environment['YGG_PREFS_CAPTURE_FONT'];
  if (_fontsLoaded || fontFile == null || fontFile.isEmpty) return;
  await tester.runAsync(() async {
    final bytes = ByteData.sublistView(await File(fontFile).readAsBytes());
    for (final name in <String>[
      'Ahem',
      'Roboto',
      'Noto Sans CJK SC',
      'YggSans',
      'Menlo',
      'monospace',
    ]) {
      final loader = FontLoader(name)..addFont(Future<ByteData>.value(bytes));
      await loader.load();
    }
    final icons = FontLoader('packages/lucide_icons_flutter/Lucide')
      ..addFont(
        rootBundle.load(
          'packages/lucide_icons_flutter/assets/build_font/LucideVariable-w400.ttf',
        ),
      );
    await icons.load();
    try {
      final matIcons = FontLoader('MaterialIcons')
        ..addFont(rootBundle.load('fonts/MaterialIcons-Regular.otf'));
      await matIcons.load();
    } catch (_) {
      // ignore if MaterialIcons font is unavailable
    }
    _fontsLoaded = true;
  });
}

Future<void> _captureScreenshot(WidgetTester tester, String fileName) async {
  final dir = Platform.environment['YGG_PREFS_CAPTURE_DIR'];
  if (dir == null || dir.isEmpty) return;
  await tester.runAsync(() async {
    final boundary = tester.renderObject<RenderRepaintBoundary>(
      find.byKey(_captureKey),
    );
    final image = await boundary.toImage(pixelRatio: 2);
    final png = await image.toByteData(format: ui.ImageByteFormat.png);
    await Directory(dir).create(recursive: true);
    await File('$dir/$fileName').writeAsBytes(png!.buffer.asUint8List());
    image.dispose();
  });
}

class _NormsTestGateway with IdeGatewayStubMixin implements YggEngineGateway {
  _NormsTestGateway();

  final List<Map<String, dynamic>> projectTextPresets = <Map<String, dynamic>>[
    <String, dynamic>{
      'id': '青简',
      'name': '青简',
      'category': '文本规范',
      'source': 'project',
      'readonly': false,
      'meta': <String, dynamic>{'标题': '青简', '简介': '短句克制，少用虚词。'},
      'body': '不用破折号；段末落在动作或器物上。',
    },
  ];
  final List<Map<String, dynamic>> globalStylePresets = <Map<String, dynamic>>[
    <String, dynamic>{
      'id': '江雨散笔',
      'name': '江雨散笔',
      'category': '文风',
      'source': 'global',
      'readonly': false,
      'meta': <String, dynamic>{
        '标题': '江雨散笔',
        '简介': '克制写意，偏冷色调。',
        '人称': '第三人称',
        '篇幅': '约 600 字',
      },
      'body': '先立雨声与空间，再落到细微动作。',
    },
  ];
  String defaultTextNorms = '青简';
  String defaultStylePreset = '冷峻简练';
  bool living = true;
  Map<String, dynamic> preferences = <String, dynamic>{
    'textNorms': 'inherit',
    'textNormsCustom': '',
    'turnOptions': true,
    'turnOptionsMode': 'text',
    'style': <String, dynamic>{
      'mode': 'inherit',
      'preset': '',
      'custom': '',
      'pov': '',
      'length': '',
    },
    'narratorPersona': <String, dynamic>{
      'enabled': false,
      'preset': '',
      'name': '',
      'role': '',
      'traits': '',
      'voice': '',
    },
  };

  String bookTextNorms = '跟随作品默认';
  String bookStylePreset = '跟随作品默认';
  String bookTitle = '长林雨记';
  String bookDefaultStyle = '清冷白描';
  String bookAuthorNote = '以雨夜码头开篇。';

  final List<Map<String, dynamic>> branches = <Map<String, dynamic>>[
    <String, dynamic>{
      'id': 'night-ferry',
      'title': '夜渡支线',
      'base_worldline_id': 'main',
      'base_anchor_time': '纪元0001年01月01日',
      'premise': '渡船提前离港。',
      'text_norms': '跟随作品默认',
      'style_preset': '跟随作品默认',
      'history_choices': <String, String>{},
      'created_at': '2026-12-22T00:00:00Z',
      'updated_at': '2026-12-22T00:00:00Z',
    },
  ];

  final List<Map<String, dynamic>> floors = <Map<String, dynamic>>[
    <String, dynamic>{
      'floor': 0,
      'timestamp': '2026-12-22T00:00:00Z',
      'input': '',
      'narration': '雾气漫过石堤，灯塔每隔七息扫过一次水面。',
      'warnings': const <String>[],
      'state': <String, dynamic>{
        '世界': <String, dynamic>{
          '当前时间': '纪元0001年01月01日',
          '当前地点': <String, dynamic>{'地标': '雾港码头', '场景': '北侧石堤'},
        },
        '开局': <String, dynamic>{
          '玩家': <String, dynamic>{
            '模式': '自建',
            '档案': <String, dynamic>{'姓名': '沈砚'},
          },
        },
      },
    },
  ];

  String? lastBookkeeperNarration;
  String? lastCommittedNarration;
  Map<String, dynamic>? lastPrefsPatch;
  bool? lastPrefsLiving;
  String? lastNovelBranchId;
  String? lastNovelTextNorms;
  String? lastNovelStylePreset;
  String? lastNormsSavedName;
  String? lastNormsSavedBody;
  String? lastNormsSavedScope;
  final List<Map<String, String>> savedPresetCalls = <Map<String, String>>[];
  final List<Map<String, String>> projectConfigCalls = <Map<String, String>>[];
  String activeSaveId = 'save-1';
  String streamReplyText =
      '渡船靠岸，缆绳在木桩上勒出细响。\n\n---\n1. 踏上跳板寻船夫问询\n2. 绕去货棚查验封箱\n3. 留在灯下观察来人';
  String? stConvertReplyText;
  bool stShouldUseUnconfiguredSettings = false;
  String stSourceName = 'synth-preset';

  String _sessionJson() => jsonEncode(<String, dynamic>{
    'meta': <String, dynamic>{
      'id': 'w1',
      'title': '雾港纪事',
      'subtitle': '潮雾与钟声',
      'source_type': 'sandbox',
      'active_save_id': activeSaveId,
      'current_floor': floors.length - 1,
      'current_time': '纪元0001年01月01日',
      'current_location': '雾港码头',
      'worldline': '主线',
      'pending_growth_count': 0,
      'updated_at': '2026-12-22T00:00:00Z',
    },
    'save': <String, dynamic>{
      'save_id': activeSaveId,
      'name': '初始档',
      'session': <String, dynamic>{
        'currentFloor': floors.length - 1,
        'living': living,
        'preferences': preferences,
      },
      'floors': floors,
      'growth_inbox': const <dynamic>[],
    },
    'saves': <Map<String, dynamic>>[
      <String, dynamic>{
        'save_id': 'save-1',
        'name': '初始档',
        'current_floor': floors.length - 1,
        'current_time': '纪元0001年01月01日',
        'updated_at': '2026-12-22T00:00:00Z',
        'is_active': activeSaveId == 'save-1',
      },
      <String, dynamic>{
        'save_id': 'save-2',
        'name': '第二档',
        'current_floor': floors.length - 1,
        'current_time': '纪元0001年01月01日',
        'updated_at': '2026-12-22T00:00:00Z',
        'is_active': activeSaveId == 'save-2',
      },
    ],
    'preferences': preferences,
    'living': living,
  });

  String _overviewJson({String? savedPath, bool configReset = false}) {
    final textList = <Map<String, dynamic>>[
      <String, dynamic>{
        'id': 'builtin',
        'name': '内置默认',
        'category': '文本规范',
        'source': 'builtin',
        'readonly': true,
        'meta': <String, dynamic>{
          '标题': '内置默认',
          '简介': '标点、套话禁区与视角收束规范。',
        },
        'i18n': <String, dynamic>{
          'en': <String, String>{
            'title': 'Built-in Default',
            'summary': 'Punctuation, anti-cliche, and closing-perspective rules.',
            'body': 'Avoid em dashes and vague hedging.',
          },
        },
        'body': '不用破折号；不用虚指模糊词与八股微表情。',
      },
      ...projectTextPresets,
    ];
    final styleList = <Map<String, dynamic>>[
      <String, dynamic>{
        'id': '冷峻简练',
        'name': '冷峻简练',
        'category': '文风',
        'source': 'builtin',
        'readonly': true,
        'meta': <String, dynamic>{'标题': '冷峻简练', '简介': '短句白描，少铺陈。'},
        'i18n': <String, dynamic>{
          'en': <String, String>{
            'title': 'Crisp & Minimal',
            'summary': 'Lean sentences driven by strong verbs.',
            'body': 'Drive prose with short sentences and strong verbs.',
          },
        },
        'body': '以短句和动词驱动叙事。',
      },
      <String, dynamic>{
        'id': '古风古典',
        'name': '古风古典',
        'category': '文风',
        'source': 'builtin',
        'readonly': true,
        'meta': <String, dynamic>{'标题': '古风古典', '简介': '半文半白，端雅节制。'},
        'i18n': <String, dynamic>{
          'en': <String, String>{
            'title': 'Classical Literary',
            'summary': 'Measured, classic register with restraint.',
            'body': 'Adopt a poised, classical literary tone.',
          },
        },
        'body': '语词取法白话古典传统。',
      },
      ...globalStylePresets,
    ];
    final narratorList = <Map<String, dynamic>>[
      <String, dynamic>{
        'id': '客观史官',
        'name': '客观史官',
        'category': '旁白',
        'source': 'builtin',
        'readonly': true,
        'meta': <String, dynamic>{
          '称呼': '史官',
          '身份': '旁观史官',
          '性格立场': '冷静克制',
          '口吻': '平实雅正',
        },
        'i18n': <String, dynamic>{
          'en': <String, String>{
            'title': 'Impartial Chronicler',
            'summary': 'An observant historian recording events in order.',
            'name': 'Chronicler',
            'role': 'An observant historian',
            'traits': 'Calm and restrained',
            'voice': 'Plain and dignified',
            'body': 'Frame background with the clarity of a chronicle.',
          },
        },
        'body': '冷静交代局势背景。',
      },
    ];
    return jsonEncode(<String, dynamic>{
      'ok': true,
      'config': <String, String>{
        '文本规范': defaultTextNorms,
        '文风': defaultStylePreset,
      },
      'projectConfig': <String, String>{
        '文本规范': defaultTextNorms,
        '文风': defaultStylePreset,
      },
      'hasConfig': true,
      'hasNormsDir': true,
      'projectScopeAvailable': true,
      'globalRoot': '/tmp/app/norms',
      'savedPath': savedPath,
      'configReset': configReset,
      'presets': <String, dynamic>{
        '文本规范': textList,
        '文风': styleList,
        '旁白': narratorList,
      },
    });
  }

  String _novelWorkspaceJson() => jsonEncode(<String, dynamic>{
    'world_id': 'w1',
    'world_title': '雾港纪事',
    'manifest': <String, dynamic>{
      'book_title': bookTitle,
      'author_note': bookAuthorNote,
      'default_style': bookDefaultStyle,
      'text_norms': bookTextNorms,
      'style_preset': bookStylePreset,
      'effective_norms': <String, dynamic>{
        'textNorms': <String, dynamic>{
          'active': bookTextNorms == '跟随作品默认'
              ? defaultTextNorms
              : bookTextNorms,
        },
        'style': <String, dynamic>{
          'active': bookStylePreset == '跟随作品默认'
              ? defaultStylePreset
              : bookStylePreset,
        },
      },
      'chapters': <Map<String, dynamic>>[
        <String, dynamic>{
          'id': '正文/001-初抵.md',
          'file_path': '小说/正文/001-初抵.md',
          'title': '第一章 初抵',
          'branch_id': 'main',
          'volume_title': '第一卷',
          'order': 1,
          'status': 'draft',
          'word_count': 42,
          'updated_at': '2026-12-22T00:00:00Z',
          'anchor': <String, dynamic>{},
        },
      ],
    },
    'branches': branches,
    'active_chapter_id': '正文/001-初抵.md',
    'active_content': '暮色落在石堤上，潮声一遍遍退去。',
  });

  @override
  Future<String> storageLoadWorldSession({
    required String appDataDir,
    required String worldId,
  }) async => _sessionJson();

  @override
  Future<String> storageUpdateSavePreferences({
    required String appDataDir,
    required String worldId,
    required String patchJson,
    bool? living,
  }) async {
    final patch = jsonDecode(patchJson) as Map<String, dynamic>;
    lastPrefsPatch = patch;
    lastPrefsLiving = living;
    if (living != null) this.living = living;
    if (patch.containsKey('textNorms')) {
      preferences['textNorms'] = patch['textNorms'];
    }
    if (patch.containsKey('textNormsCustom')) {
      preferences['textNormsCustom'] = patch['textNormsCustom'];
    }
    if (patch.containsKey('turnOptions')) {
      preferences['turnOptions'] = patch['turnOptions'];
    }
    if (patch['style'] is Map) {
      preferences['style'] = <String, dynamic>{
        ...Map<String, dynamic>.from(preferences['style'] as Map),
        ...Map<String, dynamic>.from(patch['style'] as Map),
      };
    }
    if (patch['narratorPersona'] is Map) {
      preferences['narratorPersona'] = <String, dynamic>{
        ...Map<String, dynamic>.from(preferences['narratorPersona'] as Map),
        ...Map<String, dynamic>.from(patch['narratorPersona'] as Map),
      };
    }
    return _sessionJson();
  }

  @override
  Future<String> storagePrepareTurnContext({
    required String appDataDir,
    required String worldId,
    required String input,
  }) async => '{"rendered":"<协议></协议>"}';

  @override
  Future<String> storagePrepareBookkeeperPrompt({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
  }) async {
    lastBookkeeperNarration = narration;
    return '{"system":"s","user":"u","schema":{}}';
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
    lastCommittedNarration = narration;
    floors.add(<String, dynamic>{
      'floor': floors.length,
      'timestamp': '2026-12-22T00:01:00Z',
      'input': input,
      'narration': narration,
      'warnings': const <String>[],
      'state': floors.first['state'],
    });
    return _sessionJson();
  }

  @override
  Future<String> storageRollbackTurn({
    required String appDataDir,
    required String worldId,
    required int targetFloor,
    bool rollbackGrowth = false,
  }) async {
    while (floors.length - 1 > targetFloor && floors.length > 1) {
      floors.removeLast();
    }
    return _sessionJson();
  }

  @override
  Future<String> storageSwitchSave({
    required String appDataDir,
    required String worldId,
    required String saveId,
  }) async {
    activeSaveId = saveId;
    return _sessionJson();
  }

  @override
  Future<String> playExtractTurnOptions({required String narration}) async {
    final idx = narration.indexOf('\n\n---\n');
    if (idx < 0) {
      return jsonEncode(<String, dynamic>{
        'cleanNarration': narration,
        'options': const <String>[],
        'extracted': false,
      });
    }
    final clean = narration.substring(0, idx).trim();
    final opts = narration
        .substring(idx + 6)
        .split('\n')
        .map((l) => l.replaceFirst(RegExp(r'^\d+\.\s*'), '').trim())
        .where((l) => l.isNotEmpty)
        .toList();
    return jsonEncode(<String, dynamic>{
      'cleanNarration': clean,
      'options': opts,
      'extracted': opts.length >= 2 && opts.length <= 4,
    });
  }

  @override
  Stream<LlmStreamEvent> llmStreamChat(LlmStreamRequest request) async* {
    if (request.requestId.startsWith('st-import-')) {
      final reply = stConvertReplyText ?? '{}';
      final mid = (reply.length / 2).floor();
      yield LlmStreamEvent(
        requestId: request.requestId,
        kind: LlmStreamEventKind.delta,
        delta: reply.substring(0, mid),
        finishReason: null,
        error: null,
      );
      yield LlmStreamEvent(
        requestId: request.requestId,
        kind: LlmStreamEventKind.delta,
        delta: reply.substring(mid),
        finishReason: null,
        error: null,
      );
      yield LlmStreamEvent(
        requestId: request.requestId,
        kind: LlmStreamEventKind.done,
        delta: '',
        finishReason: 'stop',
        error: null,
      );
      return;
    }
    if (request.requestId.startsWith('keep-')) {
      yield const LlmStreamEvent(
        requestId: 'keep',
        kind: LlmStreamEventKind.delta,
        delta: '{}',
        finishReason: null,
        error: null,
      );
      yield const LlmStreamEvent(
        requestId: 'keep',
        kind: LlmStreamEventKind.done,
        delta: '',
        finishReason: 'stop',
        error: null,
      );
      return;
    }
    yield LlmStreamEvent(
      requestId: request.requestId,
      kind: LlmStreamEventKind.delta,
      delta: streamReplyText,
      finishReason: null,
      error: null,
    );
    yield LlmStreamEvent(
      requestId: request.requestId,
      kind: LlmStreamEventKind.done,
      delta: '',
      finishReason: 'stop',
      error: null,
    );
  }

  @override
  Future<String> normsLoadOverview({
    required String appDataDir,
    String? worldId,
    String? localRoot,
  }) async => _overviewJson();

  @override
  Future<String> normsSavePreset({
    required String appDataDir,
    required String scope,
    String? worldId,
    String? localRoot,
    required String category,
    required String name,
    required String metaJson,
    required String body,
  }) async {
    final meta = jsonDecode(metaJson) as Map<String, dynamic>;
    lastNormsSavedName = name;
    lastNormsSavedBody = body;
    lastNormsSavedScope = scope;
    savedPresetCalls.add(<String, String>{
      'scope': scope,
      'category': category,
      'name': name,
      'body': body,
    });
    final targetList = category == kNormsCategoryStyle
        ? globalStylePresets
        : projectTextPresets;
    targetList.removeWhere((p) => p['name'] == name);
    targetList.add(<String, dynamic>{
      'id': name,
      'name': name,
      'category': category,
      'source': scope,
      'readonly': false,
      'meta': meta,
      'body': body,
    });
    return _overviewJson(savedPath: '规范/$category/$name.md');
  }

  @override
  Future<String> normsDeletePreset({
    required String appDataDir,
    required String scope,
    String? worldId,
    String? localRoot,
    required String category,
    required String name,
  }) async {
    projectTextPresets.removeWhere((p) => p['name'] == name);
    var reset = false;
    if (defaultTextNorms == name) {
      defaultTextNorms = '关闭';
      reset = true;
    }
    return _overviewJson(configReset: reset);
  }

  @override
  Future<String> normsUpdateProjectConfig({
    required String appDataDir,
    String? worldId,
    String? localRoot,
    required String textNorms,
    required String stylePreset,
  }) async {
    defaultTextNorms = textNorms;
    defaultStylePreset = stylePreset;
    projectConfigCalls.add(<String, String>{
      'textNorms': textNorms,
      'stylePreset': stylePreset,
    });
    return _overviewJson();
  }

  @override
  Future<AppSettings> storageLoadSettings(String appDataDir) async =>
      stShouldUseUnconfiguredSettings
          ? const AppSettings(
              themeMode: 'light',
              themePreset: 'gallery',
              fontSize: 16,
              lineHeight: 1.75,
              primaryModel: ModelProfile(
                baseUrl: '',
                apiKey: '',
                model: '',
                temperature: 0.7,
                maxTokens: 1024,
                reasoningEffort: 'none',
                availableModels: <String>[],
              ),
              bookkeeperModel: ModelProfile(
                baseUrl: '',
                apiKey: '',
                model: '',
                temperature: 0,
                maxTokens: 512,
                reasoningEffort: 'none',
                availableModels: <String>[],
              ),
              separateBookkeeper: false,
              bookkeeperResponseMode: 'prompt_json',
              recentLocalProjects: <RecentLocalProject>[],
              allowEditBuiltinSkills: false,
            )
          : _configuredSettings();

  @override
  Future<String> normsParseStPreset({
    String? sourcePath,
    String? fileName,
    Uint8List? rawBytes,
  }) async => jsonEncode(<String, dynamic>{
    'ok': true,
    'enabledEntries': <Map<String, dynamic>>[
      <String, dynamic>{
        'id': 'p-anti-cliche',
        'name': '去八股核心',
        'role': 'system',
        'enabled': true,
        'orderIndex': 0,
        'unwrappedVars': <String>['anti_cliche'],
        'dedupedVars': const <String>[],
        'rawCharCount': 48,
        'cleanedContent': '不用破折号与翻案句式，段末落在动作或器物上。',
        'charCount': 22,
        'preview': '不用破折号与翻案句式，段末落在动作或器物上。',
        'categoryHint': '文本规范',
        'flags': <String, bool>{
          'hasMacros': false,
          'hasEjs': false,
          'hasHtml': false,
          'hasCoT': false,
          'hasJailbreak': false,
        },
      },
      <String, dynamic>{
        'id': 'p-style',
        'name': '冷峻白描',
        'role': 'system',
        'enabled': true,
        'orderIndex': 1,
        'unwrappedVars': <String>['prose_style'],
        'dedupedVars': const <String>[],
        'rawCharCount': 40,
        'cleanedContent': '以短句与具体动词推进叙事，写景疏朗克制。',
        'charCount': 20,
        'preview': '以短句与具体动词推进叙事，写景疏朗克制。',
        'categoryHint': '文风',
        'flags': <String, bool>{
          'hasMacros': false,
          'hasEjs': false,
          'hasHtml': false,
          'hasCoT': false,
          'hasJailbreak': false,
        },
      },
    ],
    'disabledEntries': <Map<String, dynamic>>[
      <String, dynamic>{
        'id': 'p-opt-dialogue',
        'name': '对白增密',
        'role': 'system',
        'enabled': false,
        'orderIndex': 2,
        'unwrappedVars': const <String>[],
        'dedupedVars': const <String>[],
        'rawCharCount': 18,
        'cleanedContent': '适当增加角色来回交锋对白，保持口语弹性。',
        'charCount': 20,
        'preview': '适当增加角色来回交锋对白，保持口语弹性。',
        'categoryHint': '文风',
        'flags': <String, bool>{
          'hasMacros': false,
          'hasEjs': false,
          'hasHtml': false,
          'hasCoT': false,
          'hasJailbreak': false,
        },
      },
    ],
    'filteredEntries': <Map<String, dynamic>>[
      <String, dynamic>{
        'id': 'p-marker',
        'name': 'Chat History',
        'role': 'system',
        'enabled': true,
        'orderIndex': 3,
        'unwrappedVars': const <String>[],
        'dedupedVars': const <String>[],
        'rawCharCount': 0,
        'cleanedContent': '',
        'charCount': 0,
        'preview': '',
        'categoryHint': '酒馆外壳',
        'noiseReason': 'marker',
        'flags': <String, bool>{
          'hasMacros': false,
          'hasEjs': false,
          'hasHtml': false,
          'hasCoT': false,
          'hasJailbreak': false,
        },
      },
      <String, dynamic>{
        'id': 'p-random',
        'name': '随机扰动壳',
        'role': 'system',
        'enabled': true,
        'orderIndex': 4,
        'unwrappedVars': const <String>[],
        'dedupedVars': const <String>[],
        'rawCharCount': 50,
        'cleanedContent': '{{random::a::b}}',
        'charCount': 15,
        'preview': '{{random::a::b}}',
        'categoryHint': '酒馆外壳',
        'noiseReason': 'random_noise',
        'flags': <String, bool>{
          'hasMacros': true,
          'hasEjs': false,
          'hasHtml': false,
          'hasCoT': false,
          'hasJailbreak': false,
        },
      },
    ],
    'filteredBreakdown': <String, int>{'marker': 1, 'random_noise': 1},
    'sampling': <String, dynamic>{
      'temperature': 0.85,
      'maxTokens': 4096,
      'topP': 0.92,
      'topK': 40,
    },
    'summary': <String, dynamic>{
      'sourceName': stSourceName,
      'totalPrompts': 5,
      'enabledCount': 2,
      'disabledCount': 1,
      'filteredCount': 2,
      'enabledTotalChars': 42,
      'unwrappedVarCount': 2,
      'hasExtensions': true,
      'regexScriptCount': 3,
      'strippedExtensionsBytes': 2457600,
      'warnings': const <String>[],
    },
  });

  @override
  Future<String> normsMergeStPresetMarkdown({
    required String payloadJson,
  }) async {
    final payload = jsonDecode(payloadJson) as Map<String, dynamic>;
    final opts = payload['options'] as Map<String, dynamic>? ?? const {};
    if (opts['splitByCategory'] == true) {
      final parsed = payload['parsed'] as Map<String, dynamic>? ?? const {};
      final pool = <Map<String, dynamic>>[
        for (final k in const ['enabledEntries', 'disabledEntries', 'filteredEntries'])
          if (parsed[k] is List)
            for (final item in parsed[k] as List)
              if (item is Map) Map<String, dynamic>.from(item),
      ];
      final selectedIds = (opts['selectedIds'] as List?)
              ?.map((e) => e.toString())
              .toSet() ??
          const <String>{};
      final chosen = pool
          .where((e) => selectedIds.contains(e['id']?.toString()))
          .toList();
      final styles = chosen
          .where(
            (e) =>
                e['switchGroup'] == 'style' || e['categoryHint'] == '文风',
          )
          .toList();
      final styleIds = styles.map((e) => e['id']?.toString()).toSet();
      final bases = chosen
          .where((e) => !styleIds.contains(e['id']?.toString()))
          .toList();
      final drafts = <Map<String, dynamic>>[];
      if (bases.isNotEmpty) {
        drafts.add(<String, dynamic>{
          'slot': 'textNorms',
          'enabled': true,
          'category': kNormsCategoryText,
          'name': stSourceName,
          'title': stSourceName,
          'summary': '拆分底座',
          'body': bases.map((e) => e['cleanedContent']).join('\n\n'),
        });
      }
      for (var i = 0; i < styles.length; i++) {
        final s = styles[i];
        final meta = s['extractedMeta'] is Map
            ? Map<String, dynamic>.from(s['extractedMeta'] as Map)
            : const <String, dynamic>{};
        final name = (meta['cleanName']?.toString().isNotEmpty == true
                ? meta['cleanName']
                : s['name'])
            .toString();
        drafts.add(<String, dynamic>{
          'slot': styles.length == 1 ? 'style' : 'style-${i + 1}',
          'enabled': true,
          'category': kNormsCategoryStyle,
          'name': name,
          'title': name,
          'summary': '拆分文风',
          'pov': meta['pov']?.toString() ?? '',
          'length': meta['length']?.toString() ?? '',
          'body': s['cleanedContent']?.toString() ?? '',
        });
      }
      return jsonEncode(<String, dynamic>{
        'ok': true,
        'mode': 'split',
        'drafts': drafts,
        'conflicts': const <dynamic>[],
        'selectedCount': chosen.length,
        'warnings': const <String>[],
      });
    }
    final cat = (opts['category'] ?? kNormsCategoryText).toString();
    final providedName = opts['name']?.toString();
    if (providedName != null &&
        (providedName.contains(':') || providedName.contains('..'))) {
      throw FormatException('非法预设名: $providedName');
    }
    final name = providedName ??
        (stSourceName.contains(':') || stSourceName.contains('..')
            ? stSourceName.replaceAll(':', '').replaceAll('..', '.')
            : '离线合集');
    const body = '## 去八股核心\n\n不用破折号与翻案句式。\n\n## 冷峻白描\n\n以短句推进叙事。';
    return jsonEncode(<String, dynamic>{
      'ok': true,
      'category': cat,
      'name': name,
      'meta': <String, String>{'标题': name, '简介': '离线合并预览'},
      'body': body,
      'markdown': '---\n标题: $name\n---\n\n$body\n',
      'selectedCount': (opts['selectedIds'] as List?)?.length ?? 2,
      'selectedIds': opts['selectedIds'] ?? const <String>[],
      'charCount': body.length,
      'warnings': const <String>[],
    });
  }

  @override
  Future<String> normsBuildStConvertPrompt({
    required String payloadJson,
  }) async => jsonEncode(<String, dynamic>{
    'ok': true,
    'messages': <Map<String, String>>[
      <String, String>{'role': 'system', 'content': 'sys'},
      <String, String>{'role': 'user', 'content': 'usr'},
    ],
    'schema': <String, dynamic>{},
    'selectedCount': 2,
    'inputChars': 42,
    'warnings': const <String>[],
  });

  @override
  Future<String> normsParseStConvertResponse({
    required String rawText,
    String optionsJson = '{}',
  }) async {
    final decoded = jsonDecode(rawText) as Map<String, dynamic>;
    final tn = decoded['textNorms'] as Map<String, dynamic>;
    final st = decoded['style'] as Map<String, dynamic>;
    final nr = decoded['narrator'] as Map<String, dynamic>? ?? const {};
    return jsonEncode(<String, dynamic>{
      'ok': true,
      'drafts': <String, dynamic>{
        'textNorms': <String, dynamic>{
          ...tn,
          'markdown': '---\n标题: ${tn['title']}\n---\n\n${tn['body']}\n',
        },
        'style': <String, dynamic>{
          ...st,
          'markdown': '---\n标题: ${st['title']}\n---\n\n${st['body']}\n',
        },
        'narrator': <String, dynamic>{
          'enabled': nr['enabled'] == true,
          'name': (nr['name'] ?? '').toString(),
          'title': (nr['title'] ?? '').toString(),
          'role': (nr['role'] ?? '').toString(),
          'traits': (nr['traits'] ?? '').toString(),
          'voice': (nr['voice'] ?? '').toString(),
          'body': (nr['body'] ?? '').toString(),
          'markdown': '',
        },
      },
      'droppedNotes': decoded['droppedNotes'] ?? const <String>[],
      'warnings': const <String>[],
    });
  }

  @override
  Future<String> novelLoadWorkspace({
    required String appDataDir,
    required String worldId,
  }) async => _novelWorkspaceJson();

  @override
  Future<String> novelUpdateBookMeta({
    required String appDataDir,
    required String worldId,
    required String bookTitle,
    required String authorNote,
    required String defaultStyle,
  }) async {
    this.bookTitle = bookTitle;
    bookAuthorNote = authorNote;
    bookDefaultStyle = defaultStyle;
    return _novelWorkspaceJson();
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
  }) async => _novelWorkspaceJson();

  @override
  Future<String> novelUpdateNormsBinding({
    required String appDataDir,
    required String worldId,
    String? branchId,
    String? textNorms,
    String? stylePreset,
  }) async {
    lastNovelBranchId = branchId;
    lastNovelTextNorms = textNorms;
    lastNovelStylePreset = stylePreset;
    if (branchId == null || branchId.isEmpty || branchId == 'main') {
      if (textNorms != null) bookTextNorms = textNorms;
      if (stylePreset != null) bookStylePreset = stylePreset;
    } else {
      for (final b in branches) {
        if (b['id'] == branchId) {
          if (textNorms != null) b['text_norms'] = textNorms;
          if (stylePreset != null) b['style_preset'] = stylePreset;
        }
      }
    }
    return _novelWorkspaceJson();
  }

  @override
  Future<String> storageInspectWorldGraph({
    required String appDataDir,
    required String worldId,
  }) async => jsonEncode(<String, dynamic>{
    'worldline': 'main',
    'currentTime': '纪元0001年01月01日',
    'openingPlans': const <dynamic>[],
    'worldlines': <Map<String, dynamic>>[
      <String, dynamic>{'id': 'main', 'name': '主线', 'description': ''},
    ],
    'events': const <dynamic>[],
    'edges': const <dynamic>[],
    'characters': const <dynamic>[],
  });

  @override
  dynamic noSuchMethod(Invocation invocation) =>
      throw UnimplementedError('Unexpected gateway call: ${invocation.memberName}');
}

Widget _wrapApp(
  Widget child, {
  Brightness brightness = Brightness.light,
  Locale locale = const Locale('zh'),
}) {
  return RepaintBoundary(
    key: _captureKey,
    child: MaterialApp(
      debugShowCheckedModeBanner: false,
      locale: locale,
      supportedLocales: const <Locale>[Locale('zh'), Locale('en')],
      localizationsDelegates: const <LocalizationsDelegate<dynamic>>[
        AppLocalizations.delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      theme: brightness == Brightness.dark
          ? YggTheme.dark()
          : YggTheme.light(),
      home: child,
    ),
  );
}

Future<void> _tapVisible(WidgetTester tester, Key key) async {
  final finder = find.byKey(key);
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

Future<void> _enterVisible(WidgetTester tester, Key key, String text) async {
  final finder = find.byKey(key);
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
  await tester.enterText(finder, text);
  await tester.pumpAndSettle();
}

Future<void> _selectDropdown(
  WidgetTester tester,
  Key key,
  String optionText,
) async {
  await _tapVisible(tester, key);
  await tester.tap(find.text(optionText).last);
  await tester.pumpAndSettle();
}

AppSettings _configuredSettings() => const AppSettings(
  themeMode: 'light',
  themePreset: 'gallery',
  fontSize: 16,
  lineHeight: 1.75,
  primaryModel: ModelProfile(
    baseUrl: 'http://127.0.0.1:9999/v1',
    apiKey: 'k',
    model: 'mock-model',
    temperature: 0.7,
    maxTokens: 1024,
    reasoningEffort: 'none',
    availableModels: <String>['mock-model'],
  ),
  bookkeeperModel: ModelProfile(
    baseUrl: '',
    apiKey: '',
    model: '',
    temperature: 0,
    maxTokens: 512,
    reasoningEffort: 'none',
    availableModels: <String>[],
  ),
  separateBookkeeper: false,
  bookkeeperResponseMode: 'prompt_json',
  recentLocalProjects: <RecentLocalProject>[],
  allowEditBuiltinSkills: false,
);

void main() {
  testWidgets('扮演偏好面板聚焦本局特例、事务化确认关窗并可直达全局创作偏好设置', (WidgetTester tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(900, 860);
    addTearDown(tester.view.reset);
    await _loadCaptureFonts(tester);

    final gw = _NormsTestGateway();
    final initial = WorldSessionBundle.parse(gw._sessionJson());
    WorldSessionBundle? updated;

    await tester.pumpWidget(
      _wrapApp(
        Scaffold(
          body: Builder(
            builder: (BuildContext ctx) => ElevatedButton(
              onPressed: () => showDialog<void>(
                context: ctx,
                builder: (_) => PlayPreferencesSheet(
                  gateway: gw,
                  appDataDir: '/tmp/app',
                  worldId: 'w1',
                  initialSession: updated ?? initial,
                  onSessionUpdated: (WorldSessionBundle b) => updated = b,
                  onOpenGlobalSettings: () => openYggSettings(
                    ctx,
                    gateway: gw,
                    appDataDir: '/tmp/app',
                    initialSettings: _configuredSettings(),
                    onSettingsUpdated: (_) {},
                    themeMode: ThemeMode.dark,
                    onToggleTheme: () {},
                    initialSection: YggSettingsSection.creative,
                  ),
                  asDialog: true,
                ),
              ),
              child: const Text('open-prefs'),
            ),
          ),
        ),
        brightness: Brightness.dark,
      ),
    );
    await tester.tap(find.text('open-prefs'));
    await tester.pumpAndSettle();

    // 未滚动首屏截图：完整呈现「文本规范」、带当前值的跟随默认标签与单一下拉文风区。
    expect(
      find.byKey(const Key('play-prefs-text-norms-dropdown')),
      findsOneWidget,
    );
    expect(
      find.byKey(const Key('play-prefs-style-mode-segmented')),
      findsNothing,
    );
    expect(
      find.byKey(const Key('play-prefs-style-preset-dropdown')),
      findsOneWidget,
    );
    expect(find.text('跟随作品默认（当前：青简）'), findsOneWidget);
    expect(find.text('跟随作品默认（当前：冷峻简练）'), findsOneWidget);
    await _captureScreenshot(tester, '01-play-prefs-sheet-dark-2x.png');

    // 1. 文本规范下拉切换（未点确认不写盘）与「管理预设」直达编辑器。
    await _selectDropdown(
      tester,
      const Key('play-prefs-text-norms-dropdown'),
      '青简',
    );
    expect(gw.lastPrefsPatch, isNull);

    await _tapVisible(tester, const Key('play-prefs-manage-presets-btn'));
    expect(find.byKey(const Key('norms-preset-editor-dialog')), findsOneWidget);
    expect(find.byKey(const Key('norms-item-project-青简')), findsOneWidget);
    await _tapVisible(tester, const Key('norms-dialog-close-btn'));
    expect(find.byKey(const Key('play-prefs-sheet')), findsOneWidget);

    // 2. 单一下拉直接选文风预设并填写人称与篇幅。
    await _selectDropdown(
      tester,
      const Key('play-prefs-style-preset-dropdown'),
      '江雨散笔',
    );
    await _enterVisible(
      tester,
      const Key('play-prefs-style-pov-field'),
      '第一人称',
    );
    await _enterVisible(
      tester,
      const Key('play-prefs-style-length-field'),
      '约 800 字',
    );

    // 3. 旁白预设与称呼、身份、性格立场、口吻四字段。
    await _tapVisible(tester, const Key('play-prefs-narrator-switch'));
    await _selectDropdown(
      tester,
      const Key('play-prefs-narrator-preset-dropdown'),
      '客观史官',
    );
    await _enterVisible(tester, const Key('play-prefs-narrator-name'), '阿史');
    await _enterVisible(tester, const Key('play-prefs-narrator-role'), '史官');
    await _enterVisible(
      tester,
      const Key('play-prefs-narrator-traits'),
      '冷静克制',
    );
    await _enterVisible(
      tester,
      const Key('play-prefs-narrator-voice'),
      '平实雅正',
    );

    // 4. 重复的动态设定与结尾行动选项开关已移至全局「设置 → 创作偏好」。
    expect(find.byKey(const Key('play-prefs-living-switch')), findsNothing);
    expect(
      find.byKey(const Key('play-prefs-turn-options-switch')),
      findsNothing,
    );
    expect(gw.lastPrefsPatch, isNull);

    // 5. 点击「确认」一次性落盘并自动关闭弹窗。
    await _tapVisible(tester, const Key('play-prefs-save-btn'));
    expect(find.byKey(const Key('play-prefs-sheet')), findsNothing);
    expect(gw.lastPrefsPatch?['textNorms'], '青简');
    expect(gw.lastPrefsPatch?['style']?['mode'], 'custom');
    expect(gw.lastPrefsPatch?['style']?['preset'], '江雨散笔');
    expect(gw.lastPrefsPatch?['narratorPersona']?['preset'], '客观史官');
    expect(gw.lastPrefsLiving, isNull);
    expect(gw.lastPrefsPatch?.containsKey('turnOptions'), isFalse);
    expect(updated?.preferences.textNorms, '青简');
    expect(updated?.preferences.style.pov, '第一人称');
    expect(updated?.preferences.style.length, '约 800 字');
    expect(updated?.preferences.narratorPersona.name, '阿史');
    expect(updated?.preferences.narratorPersona.role, '史官');
    expect(updated?.preferences.narratorPersona.traits, '冷静克制');
    expect(updated?.preferences.narratorPersona.voice, '平实雅正');

    // 6. 回归：再打开切为「不启用」确认后 mode 稳定为 off 不回跳，且「取消」不落盘。
    await tester.tap(find.text('open-prefs'));
    await tester.pumpAndSettle();
    await _selectDropdown(
      tester,
      const Key('play-prefs-style-preset-dropdown'),
      '不启用',
    );
    expect(find.byKey(const Key('play-prefs-style-pov-field')), findsNothing);
    await _tapVisible(tester, const Key('play-prefs-save-btn'));
    expect(updated?.preferences.style.mode, 'off');
    expect(updated?.preferences.style.preset, '');
    expect(updated?.preferences.style.pov, '');
    expect(updated?.preferences.style.length, '');
    expect(updated?.preferences.style.custom, '');

    await tester.tap(find.text('open-prefs'));
    await tester.pumpAndSettle();
    await _enterVisible(
      tester,
      const Key('play-prefs-custom-norms-field'),
      '不应保存的改动',
    );
    await _tapVisible(tester, const Key('play-prefs-cancel-btn'));
    expect(find.byKey(const Key('play-prefs-sheet')), findsNothing);
    expect(updated?.preferences.textNormsCustom, isEmpty);

    // 7. 点击「全局设置」先关当前弹窗再打开「设置 → 创作偏好」（保持单层 Dialog）。
    await tester.tap(find.text('open-prefs'));
    await tester.pumpAndSettle();
    await _tapVisible(tester, const Key('play-prefs-open-global-settings-btn'));
    expect(find.byKey(const Key('play-prefs-sheet')), findsNothing);
    expect(find.byKey(const Key('settings-desktop-dialog')), findsOneWidget);
    expect(
      find.byKey(const Key('settings-creative-interaction-card')),
      findsOneWidget,
    );
    expect(find.byType(Dialog), findsOneWidget);
    await _tapVisible(tester, const Key('settings-dialog-close-button'));
  }, variant: TargetPlatformVariant.only(TargetPlatform.macOS));

  testWidgets('开局弹窗保留仅补充说明文风且切不启用/跟随默认清空残留字段', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(900, 860);
    addTearDown(tester.view.reset);

    final gw = _NormsTestGateway();
    final overview = NormsOverviewModel.parse(gw._overviewJson());
    RoleplayOpeningResult? res;
    const customOnlyPrefs = PlayPreferencesModel(
      style: PlayStylePrefsModel(
        mode: 'custom',
        preset: '',
        pov: '第一人称',
        length: '约 700 字',
        custom: '多写细节',
      ),
    );

    await tester.pumpWidget(
      _wrapApp(
        Scaffold(
          body: Builder(
            builder: (BuildContext ctx) => ElevatedButton(
              onPressed: () async {
                res = await showDialog<RoleplayOpeningResult>(
                  context: ctx,
                  builder: (_) => RoleplayOpeningDialog(
                    openingPlans: const <OpeningPlanItem>[],
                    characters: const <WorldCharacterGroup>[],
                    initialPreferences: customOnlyPrefs,
                    normsOverview: overview,
                    asDialog: true,
                  ),
                );
              },
              child: const Text('open-opening'),
            ),
          ),
        ),
      ),
    );

    // 1) 未修改偏好直接确认，完整保留 mode=custom, preset='', pov='第一人称'
    await tester.tap(find.text('open-opening'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('roleplay-opening-prefs-expansion')));
    await tester.pumpAndSettle();
    expect(find.text('仅使用补充说明'), findsOneWidget);
    expect(find.text('跟随作品默认（当前：青简）'), findsOneWidget);
    await _tapVisible(tester, const Key('roleplay-opening-submit-btn'));
    expect(res?.preferences?.style.mode, 'custom');
    expect(res?.preferences?.style.preset, '');
    expect(res?.preferences?.style.pov, '第一人称');
    expect(res?.preferences?.style.length, '约 700 字');
    expect(res?.preferences?.style.custom, '多写细节');

    // 2) 切为「不启用」清空旧 pov / length / custom
    await tester.tap(find.text('open-opening'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('roleplay-opening-prefs-expansion')));
    await tester.pumpAndSettle();
    await _selectDropdown(
      tester,
      const Key('opening-prefs-style-preset'),
      '不启用',
    );
    await _tapVisible(tester, const Key('roleplay-opening-submit-btn'));
    expect(res?.preferences?.style.mode, 'off');
    expect(res?.preferences?.style.pov, '');
    expect(res?.preferences?.style.length, '');
    expect(res?.preferences?.style.custom, '');
  });

  testWidgets('开局弹窗「扮演偏好」默认折叠并输出 preferences 与 living', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(900, 860);
    addTearDown(tester.view.reset);

    final gw = _NormsTestGateway();
    final overview = NormsOverviewModel.parse(gw._overviewJson());
    RoleplayOpeningResult? res;

    await tester.pumpWidget(
      _wrapApp(
        Scaffold(
          body: Builder(
            builder: (BuildContext ctx) => ElevatedButton(
              onPressed: () async {
                res = await showDialog<RoleplayOpeningResult>(
                  context: ctx,
                  builder: (_) => RoleplayOpeningDialog(
                    openingPlans: const <OpeningPlanItem>[],
                    characters: const <WorldCharacterGroup>[],
                    normsOverview: overview,
                    asDialog: true,
                  ),
                );
              },
              child: const Text('open'),
            ),
          ),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();

    // 默认折叠，不显示开关
    expect(find.byKey(const Key('opening-prefs-living')), findsNothing);
    // 展开后选择初始文本规范与文风预设，并修改动态设定与行动选项
    await tester.tap(find.byKey(const Key('roleplay-opening-prefs-expansion')));
    await tester.pumpAndSettle();
    await _selectDropdown(
      tester,
      const Key('opening-prefs-text-norms'),
      '青简',
    );
    await _selectDropdown(
      tester,
      const Key('opening-prefs-style-preset'),
      '江雨散笔',
    );
    await _tapVisible(tester, const Key('opening-prefs-living'));
    await _tapVisible(tester, const Key('opening-prefs-turn-options'));
    await tester.ensureVisible(
      find.byKey(const Key('roleplay-opening-submit-btn')),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('roleplay-opening-submit-btn')));
    await tester.pumpAndSettle();

    expect(res, isNotNull);
    final payload = jsonDecode(res!.toOpeningOptionsJson()) as Map<String, dynamic>;
    expect(payload['living'], isFalse);
    expect(payload['preferences']['turnOptions'], isFalse);
    expect(payload['preferences']['textNorms'], '青简');
    expect(payload['preferences']['style']['mode'], 'custom');
    expect(payload['preferences']['style']['preset'], '江雨散笔');
  });

  testWidgets('扮演行动选项剥离后仅纯净正文入后台与存档，芯片可点选填入并截亮色 2× 图', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(980, 760);
    addTearDown(tester.view.reset);
    await _loadCaptureFonts(tester);

    final gw = _NormsTestGateway();
    final session = WorldSessionBundle.parse(gw._sessionJson());
    final controller = PlayPageController();
    addTearDown(controller.dispose);

    await tester.pumpWidget(
      _wrapApp(
        PlayPage(
          gateway: gw,
          appDataDir: '/tmp/app',
          worldId: 'w1',
          settings: _configuredSettings(),
          onSettingsUpdated: (_) {},
          themeMode: ThemeMode.light,
          onToggleTheme: () {},
          initialSession: session,
          embeddedInIde: true,
          controller: controller,
        ),
        brightness: Brightness.light,
      ),
    );
    await tester.pumpAndSettle();

    await tester.enterText(find.byKey(const Key('play-input-field')), '走向栈桥');
    await tester.tap(find.byKey(const Key('play-send-button')));
    await tester.pumpAndSettle();

    // 验证送交后台与存档的均不含选项分隔线和编号
    expect(gw.lastBookkeeperNarration, '渡船靠岸，缆绳在木桩上勒出细响。');
    expect(gw.lastCommittedNarration, '渡船靠岸，缆绳在木桩上勒出细响。');
    expect(find.byKey(const Key('play-turn-options-strip')), findsOneWidget);
    expect(find.byKey(const Key('play-turn-option-0')), findsOneWidget);
    expect(find.byKey(const Key('play-turn-option-2')), findsOneWidget);

    await _captureScreenshot(tester, '02-play-turn-options-chips-light-2x.png');

    // 点击芯片填入输入框但不自动发送
    await tester.tap(find.byKey(const Key('play-turn-option-1')));
    await tester.pumpAndSettle();
    final field = tester.widget<TextField>(
      find.byKey(const Key('play-input-field')),
    );
    expect(field.controller?.text, '绕去货棚查验封箱');
    expect(gw.floors.length, 2);

    // 清除路径 1：发送消息。本回合回复无行动选项，发送即清空芯片。
    gw.streamReplyText = '渡船离岸，水面只剩灯影。';
    await tester.tap(find.byKey(const Key('play-send-button')));
    await tester.pumpAndSettle();
    expect(gw.floors.length, 3);
    expect(find.byKey(const Key('play-turn-options-strip')), findsNothing);

    // 清除路径 2：切换存档。
    gw.streamReplyText =
        '渡船靠岸，缆绳在木桩上勒出细响。\n\n---\n1. 踏上跳板寻船夫问询\n2. 绕去货棚查验封箱\n3. 留在灯下观察来人';
    await tester.enterText(find.byKey(const Key('play-input-field')), '回望灯塔');
    await tester.tap(find.byKey(const Key('play-send-button')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('play-turn-options-strip')), findsOneWidget);
    expect(gw.floors.length, 4);
    controller.switchSave('save-2');
    await tester.pumpAndSettle();
    expect(gw.activeSaveId, 'save-2');
    expect(find.byKey(const Key('play-turn-options-strip')), findsNothing);

    // 清除路径 3：回退上一楼层。
    await tester.enterText(find.byKey(const Key('play-input-field')), '拾级而上');
    await tester.tap(find.byKey(const Key('play-send-button')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('play-turn-options-strip')), findsOneWidget);
    expect(gw.floors.length, 5);
    await _tapVisible(tester, const Key('play-rollback-button'));
    expect(find.byKey(const Key('play-confirm-rollback-button')), findsOneWidget);
    await _tapVisible(tester, const Key('play-confirm-rollback-button'));
    expect(find.byKey(const Key('play-turn-options-strip')), findsNothing);
    expect(gw.floors.length, 4);

    // 清除路径 4：重生成上一楼层。重写回复无选项，重生成后芯片不再出现。
    await tester.enterText(find.byKey(const Key('play-input-field')), '再问船夫');
    await tester.tap(find.byKey(const Key('play-send-button')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('play-turn-options-strip')), findsOneWidget);
    gw.streamReplyText = '重写后的雨声。';
    await _tapVisible(tester, const Key('play-regenerate-button'));
    expect(gw.lastCommittedNarration, '重写后的雨声。');
    expect(find.byKey(const Key('play-turn-options-strip')), findsNothing);

    // 清除路径 5：全局创作偏好关闭结尾行动选项开关实时同步收起选项条。
    gw.streamReplyText =
        '渡船靠岸，缆绳在木桩上勒出细响。\n\n---\n1. 踏上跳板寻船夫问询\n2. 绕去货棚查验封箱\n3. 留在灯下观察来人';
    await tester.enterText(find.byKey(const Key('play-input-field')), '推开木门');
    await tester.tap(find.byKey(const Key('play-send-button')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('play-turn-options-strip')), findsOneWidget);
    await CreativePrefsStore.save(
      gw,
      '/tmp/app',
      const CreativePrefsModel(
        autoApproveGrowth: false,
        defaultLiving: true,
        defaultTurnOptions: false,
      ),
    );
    await tester.pumpAndSettle();
    expect(gw.preferences['turnOptions'], isFalse);
    expect(find.byKey(const Key('play-turn-options-strip')), findsNothing);
  });

  testWidgets('纯文本预设编辑器支持查看内置、复制底稿新建、编辑与删除，并截暗色 2× 图', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(920, 780);
    addTearDown(tester.view.reset);
    await _loadCaptureFonts(tester);

    final gw = _NormsTestGateway();

    await tester.pumpWidget(
      _wrapApp(
        Scaffold(
          body: Center(
            child: NormsPresetEditorDialog(
              gateway: gw,
              appDataDir: '/tmp/app',
              worldId: 'w1',
              asDialog: true,
            ),
          ),
        ),
        brightness: Brightness.dark,
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('norms-item-builtin-内置默认')), findsOneWidget);
    expect(find.byKey(const Key('norms-item-project-青简')), findsOneWidget);
    await _captureScreenshot(tester, '03-norms-preset-editor-dark-2x.png');

    // 复制内置底稿新建自定义预设
    await _tapVisible(tester, const Key('norms-copy-内置默认'));
    await tester.enterText(find.byKey(const Key('norms-field-name')), '白描修订');
    await _tapVisible(tester, const Key('norms-save-preset-btn'));
    expect(find.byKey(const Key('norms-item-project-白描修订')), findsOneWidget);

    // 编辑既有自定义预设，修改 Markdown 正文并覆盖保存。
    await _tapVisible(tester, const Key('norms-edit-project-青简'));
    expect(find.byKey(const Key('norms-preset-editor-form')), findsOneWidget);
    await tester.enterText(
      find.byKey(const Key('norms-field-body')),
      '改稿正文：句末落到器物，少用虚词。',
    );
    await _tapVisible(tester, const Key('norms-save-preset-btn'));
    expect(gw.lastNormsSavedName, '青简');
    expect(gw.lastNormsSavedBody, '改稿正文：句末落到器物，少用虚词。');
    final edited = gw.projectTextPresets
        .where((Map<String, dynamic> p) => p['name'] == '青简')
        .toList();
    expect(edited.length, 1);
    expect(edited.single['body'], '改稿正文：句末落到器物，少用虚词。');
    expect(find.byKey(const Key('norms-item-project-青简')), findsOneWidget);

    // 删除作品默认引用的预设 -> 自动重置
    await _tapVisible(tester, const Key('norms-delete-project-青简'));
    await _tapVisible(tester, const Key('norms-confirm-delete-btn'));
    expect(find.byKey(const Key('norms-item-project-青简')), findsNothing);
    expect(gw.defaultTextNorms, '关闭');
  });

  testWidgets('写作书目设置弹窗展示文本规范与文风预设选择器并截亮色 2× 图', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1180, 820);
    addTearDown(tester.view.reset);
    await _loadCaptureFonts(tester);

    final gw = _NormsTestGateway();
    final controller = NovelPageController();

    await tester.pumpWidget(
      _wrapApp(
        NovelPage(
          gateway: gw,
          appDataDir: '/tmp/app',
          worldId: 'w1',
          settings: _configuredSettings(),
          onSettingsUpdated: (_) {},
          themeMode: ThemeMode.light,
          onToggleTheme: () {},
          embeddedInIde: true,
          controller: controller,
        ),
        brightness: Brightness.light,
      ),
    );
    await tester.pumpAndSettle();

    controller.openBookMeta();
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('novel-book-meta-dialog')), findsOneWidget);
    expect(
      find.byKey(const Key('book-meta-text-norms-dropdown')),
      findsOneWidget,
    );
    expect(
      find.byKey(const Key('book-meta-style-preset-dropdown')),
      findsOneWidget,
    );
    await _captureScreenshot(tester, '04-novel-book-meta-norms-light-2x.png');

    await _selectDropdown(
      tester,
      const Key('book-meta-text-norms-dropdown'),
      '内置默认',
    );
    await _selectDropdown(
      tester,
      const Key('book-meta-style-preset-dropdown'),
      '江雨散笔',
    );
    await _tapVisible(tester, const Key('book-meta-save-button'));
    expect(gw.lastNovelTextNorms, '内置默认');
    expect(gw.lastNovelStylePreset, '江雨散笔');

    // 验证桌面写作顶栏「写作偏好」按钮打开弹窗、显示跟随作品默认当前值、实时更新「当前生效」摘要并保存
    await _tapVisible(tester, const Key('novel-tool-prefs'));
    expect(find.byKey(const Key('novel-prefs-sheet')), findsOneWidget);
    await _tapVisible(tester, const Key('novel-prefs-book-text-norms-dropdown'));
    expect(find.text('跟随作品默认（当前：青简）'), findsOneWidget);
    await tester.tap(find.text('内置默认').last);
    await tester.pumpAndSettle();
    await _tapVisible(tester, const Key('novel-prefs-book-style-preset-dropdown'));
    expect(find.text('跟随作品默认（当前：冷峻简练）'), findsOneWidget);
    await tester.tap(find.text('江雨散笔').last);
    await tester.pumpAndSettle();
    expect(find.text('当前生效：内置默认 · 江雨散笔'), findsOneWidget);
    await _selectDropdown(
      tester,
      const Key('novel-prefs-book-text-norms-dropdown'),
      '关闭',
    );
    expect(find.text('当前生效：关闭 · 江雨散笔'), findsOneWidget);
    await _tapVisible(tester, const Key('novel-prefs-save-btn'));
    expect(find.byKey(const Key('novel-prefs-sheet')), findsNothing);
    expect(gw.lastNovelTextNorms, '关闭');

    // 验证故事线编辑弹窗也含规范与文风覆写选择器
    controller.editBranch(
      NovelWhatIfBranchModel.fromJson(gw.branches.first),
    );
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('novel-branch-dialog')), findsOneWidget);
    expect(find.byKey(const Key('branch-text-norms-dropdown')), findsOneWidget);
    expect(
      find.byKey(const Key('branch-style-preset-dropdown')),
      findsOneWidget,
    );
    await _selectDropdown(
      tester,
      const Key('branch-text-norms-dropdown'),
      '关闭',
    );
    await _selectDropdown(
      tester,
      const Key('branch-style-preset-dropdown'),
      '江雨散笔',
    );
    await _tapVisible(tester, const Key('branch-save-button'));
    expect(gw.lastNovelBranchId, 'night-ferry');
    expect(gw.lastNovelTextNorms, '关闭');
    expect(gw.lastNovelStylePreset, '江雨散笔');
  });

  testWidgets('导入酒馆预设暗色挑条目与 2× 截图', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(980, 900);
    addTearDown(tester.view.reset);
    await _loadCaptureFonts(tester);

    final gw = _NormsTestGateway();
    gw.stConvertReplyText = jsonEncode(<String, dynamic>{
      'textNorms': <String, dynamic>{
        'enabled': true,
        'name': '去八股净笔',
        'title': '去八股净笔',
        'summary': '剔除破折号与套话',
        'body': '不用破折号与翻案句式，段末落于当下动作或器物。',
      },
      'style': <String, dynamic>{
        'enabled': true,
        'name': '冷峻白描风',
        'title': '冷峻白描风',
        'summary': '短句疏朗',
        'pov': '第三人称',
        'length': '约 600 字',
        'body': '以短句与具体动词推进叙事，写景疏朗克制。',
      },
      'narrator': <String, dynamic>{'enabled': false},
      'droppedNotes': <String>['剔除随机噪声宏', '跳过 3 条酒馆正则脚本'],
    });

    Future<StPresetPickedFile?> pickSynth() async => StPresetPickedFile(
      name: 'synth-preset.json',
      bytes: Uint8List.fromList(utf8.encode('{}')),
    );

    // 1) 暗色模式：从 NormsPresetEditorDialog 点「导入酒馆预设」→ 选文件 → 验证摘要/采样/折叠区 → 截图 01
    await tester.pumpWidget(
      _wrapApp(
        Scaffold(
          body: Center(
            child: NormsPresetEditorDialog(
              gateway: gw,
              appDataDir: '/tmp/app',
              worldId: 'w1',
              initialSettings: _configuredSettings(),
              pickStPresetFile: pickSynth,
              asDialog: true,
            ),
          ),
        ),
        brightness: Brightness.dark,
      ),
    );
    await tester.pumpAndSettle();

    await _tapVisible(tester, const Key('norms-import-st-btn'));
    expect(find.byType(Dialog), findsOneWidget);
    expect(find.byKey(const Key('st-preset-import-dialog')), findsOneWidget);

    expect(find.textContaining('2.3 MB'), findsOneWidget);
    expect(find.byKey(const Key('st-sampling-strip')), findsOneWidget);
    expect(find.byKey(const Key('st-entry-card-p-anti-cliche')), findsOneWidget);
    expect(find.byKey(const Key('st-entry-card-p-style')), findsOneWidget);
    expect(find.byKey(const Key('st-entry-card-p-opt-dialogue')), findsNothing);
    await _captureScreenshot(tester, '01-st-preset-import-dark-2x.png');

    // 展开未启用可选条目并补勾，展开已过滤噪声区核对
    await _tapVisible(tester, const Key('st-disabled-section-toggle'));
    expect(
      find.byKey(const Key('st-entry-card-p-opt-dialogue')),
      findsOneWidget,
    );
    await _tapVisible(tester, const Key('st-entry-check-p-opt-dialogue'));
    expect(find.text('已选 3 条'), findsOneWidget);

    await _tapVisible(tester, const Key('st-filtered-section-toggle'));
    expect(find.byKey(const Key('st-entry-card-p-marker')), findsOneWidget);
    expect(find.byKey(const Key('st-entry-card-p-random')), findsOneWidget);

    // 2) 亮色模式：AI 智能整理流式生成可编辑草稿卡 → 截图 02 → 改名保存并设为作品默认
    await _tapVisible(tester, const Key('st-import-close-btn'));
  });

  testWidgets('导入酒馆预设亮色 AI 智能整理草稿保存及 2× 截图', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(980, 900);
    addTearDown(tester.view.reset);
    await _loadCaptureFonts(tester);

    final gw = _NormsTestGateway();
    gw.stConvertReplyText = jsonEncode(<String, dynamic>{
      'textNorms': <String, dynamic>{
        'enabled': true,
        'name': '去八股净笔',
        'title': '去八股净笔',
        'summary': '剔除破折号与套话',
        'body': '不用破折号与翻案句式，段末落于当下动作或器物。',
      },
      'style': <String, dynamic>{
        'enabled': true,
        'name': '冷峻白描风',
        'title': '冷峻白描风',
        'summary': '短句疏朗',
        'pov': '第三人称',
        'length': '约 600 字',
        'body': '以短句与具体动词推进叙事，写景疏朗克制。',
      },
      'narrator': <String, dynamic>{'enabled': false},
      'droppedNotes': <String>['剔除随机噪声宏', '跳过 3 条酒馆正则脚本'],
    });

    Future<StPresetPickedFile?> pickSynth() async => StPresetPickedFile(
      name: 'synth-preset.json',
      bytes: Uint8List.fromList(utf8.encode('{}')),
    );

    await tester.pumpWidget(
      _wrapApp(
        Scaffold(
          body: Center(
            child: NormsPresetEditorDialog(
              key: const ValueKey<String>('st-light-editor'),
              gateway: gw,
              appDataDir: '/tmp/app',
              worldId: 'w1',
              initialSettings: _configuredSettings(),
              pickStPresetFile: pickSynth,
              asDialog: true,
            ),
          ),
        ),
        brightness: Brightness.light,
      ),
    );
    await tester.pumpAndSettle();

    await _tapVisible(tester, const Key('norms-import-st-btn'));
    expect(find.byType(Dialog), findsOneWidget);
    await _tapVisible(tester, const Key('st-import-next-btn'));
    await _tapVisible(tester, const Key('st-ai-convert-btn'));

    expect(find.byKey(const Key('st-draft-card-textNorms')), findsOneWidget);
    expect(find.byKey(const Key('st-draft-card-style')), findsOneWidget);
    expect(find.byKey(const Key('st-dropped-notes')), findsOneWidget);
    await _captureScreenshot(tester, '02-st-preset-convert-light-2x.png');

    await _enterVisible(
      tester,
      const Key('st-draft-name-textNorms'),
      '酒馆净笔',
    );
    await _selectDropdown(
      tester,
      const Key('st-draft-scope-style'),
      '全局',
    );
    final defaultCb = tester.widget<CheckboxListTile>(
      find.byKey(const Key('st-set-default-checkbox')),
    );
    expect(defaultCb.value, isFalse);
    await _tapVisible(tester, const Key('st-set-default-checkbox'));
    await _tapVisible(tester, const Key('st-save-drafts-btn'));

    expect(
      gw.savedPresetCalls.any(
        (c) => c['category'] == '文本规范' && c['name'] == '酒馆净笔',
      ),
      isTrue,
    );
    expect(
      gw.savedPresetCalls.any(
        (c) =>
            c['category'] == '文风' &&
            c['name'] == '冷峻白描风' &&
            c['scope'] == 'global',
      ),
      isTrue,
    );
    expect(gw.projectConfigCalls, isNotEmpty);
    expect(gw.defaultTextNorms, '酒馆净笔');
    expect(gw.defaultStylePreset, '冷峻白描风');
    expect(find.byKey(const Key('norms-item-project-酒馆净笔')), findsOneWidget);
  });

  testWidgets('导入酒馆预设异常提示与无模型离线直接合并流程', (WidgetTester tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(980, 900);
    addTearDown(tester.view.reset);

    final gw = _NormsTestGateway();
    gw.stShouldUseUnconfiguredSettings = true;

    Future<StPresetPickedFile?> pickSynth() async => StPresetPickedFile(
      name: 'synth-preset.json',
      bytes: Uint8List.fromList(utf8.encode('{}')),
    );

    // 1) 无主力模型：提示引导 + 切至离线合并并保存回刷列表
    await tester.pumpWidget(
      _wrapApp(
        Scaffold(
          body: Center(
            child: NormsPresetEditorDialog(
              gateway: gw,
              appDataDir: '/tmp/app',
              worldId: 'w1',
              pickStPresetFile: pickSynth,
              asDialog: true,
            ),
          ),
        ),
        brightness: Brightness.light,
      ),
    );
    await tester.pumpAndSettle();

    await _tapVisible(tester, const Key('norms-import-st-btn'));
    expect(find.byType(Dialog), findsOneWidget);
    await _tapVisible(tester, const Key('st-import-next-btn'));
    expect(find.byKey(const Key('st-ai-unconfigured-banner')), findsOneWidget);

    await _tapVisible(tester, const Key('st-switch-offline-btn'));
    expect(find.byKey(const Key('st-offline-submode-segmented')), findsOneWidget);
    await _tapVisible(tester, const Key('st-offline-submode-single'));
    expect(find.byKey(const Key('st-offline-body-field')), findsOneWidget);
    final offlineDefaultCb = tester.widget<CheckboxListTile>(
      find.byKey(const Key('st-offline-set-default-checkbox')),
    );
    expect(offlineDefaultCb.value, isFalse);
    await _enterVisible(
      tester,
      const Key('st-offline-body-field'),
      '用户手改后的合并正文。',
    );
    await _selectDropdown(
      tester,
      const Key('st-offline-category-dropdown'),
      '文风',
    );
    expect(
      tester
          .widget<TextField>(find.byKey(const Key('st-offline-body-field')))
          .controller
          ?.text,
      '用户手改后的合并正文。',
    );
    await _tapVisible(tester, const Key('st-offline-preview-btn'));
    expect(
      tester
          .widget<TextField>(find.byKey(const Key('st-offline-body-field')))
          .controller
          ?.text,
      contains('不用破折号与翻案句式。'),
    );
    await _enterVisible(
      tester,
      const Key('st-offline-name-field'),
      '离线直合预设',
    );
    await _tapVisible(tester, const Key('st-offline-save-btn'));

    expect(
      gw.savedPresetCalls.any(
        (c) => c['category'] == '文风' && c['name'] == '离线直合预设',
      ),
      isTrue,
    );
    expect(gw.projectConfigCalls, isEmpty);
    await _tapVisible(tester, const Key('norms-cat-文风'));
    expect(find.byKey(const Key('norms-item-project-离线直合预设')), findsOneWidget);

    // 2) 模型响应解析失败时展示明确错误横幅
    gw.stShouldUseUnconfiguredSettings = false;
    gw.stConvertReplyText = 'not-json-at-all';
    await _tapVisible(tester, const Key('norms-import-st-btn'));
    expect(find.byType(Dialog), findsOneWidget);
    await _tapVisible(tester, const Key('st-import-next-btn'));
    await _tapVisible(tester, const Key('st-ai-convert-btn'));
    expect(find.byKey(const Key('st-ai-error-banner')), findsOneWidget);
  });

  testWidgets('含保留词/特殊字符文件名的酒馆预设切至离线合并预览零报错自动回填合法名', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(980, 900);
    addTearDown(tester.view.reset);

    final gw = _NormsTestGateway();
    gw.stShouldUseUnconfiguredSettings = true;
    gw.stSourceName = 'builtin:v1..2';

    Future<StPresetPickedFile?> pickTricky() async => StPresetPickedFile(
      name: 'builtin:v1..2.json',
      bytes: Uint8List.fromList(utf8.encode('{}')),
    );

    await tester.pumpWidget(
      _wrapApp(
        Scaffold(
          body: Center(
            child: NormsPresetEditorDialog(
              gateway: gw,
              appDataDir: '/tmp/app',
              worldId: 'w1',
              pickStPresetFile: pickTricky,
              asDialog: true,
            ),
          ),
        ),
        brightness: Brightness.light,
      ),
    );
    await tester.pumpAndSettle();

    await _tapVisible(tester, const Key('norms-import-st-btn'));
    expect(find.byType(Dialog), findsOneWidget);
    await _tapVisible(tester, const Key('st-import-next-btn'));
    await _tapVisible(tester, const Key('st-switch-offline-btn'));
    await _tapVisible(tester, const Key('st-offline-submode-single'));

    final nameField = tester.widget<TextField>(
      find.byKey(const Key('st-offline-name-field')),
    );
    expect(nameField.controller?.text, 'builtinv1.2');
    expect(find.textContaining('非法预设名'), findsNothing);
    expect(find.byKey(const Key('st-offline-body-field')), findsOneWidget);
  });

  testWidgets('酒馆外壳默认不勾选与实时互斥提醒及离线按分类拆分保存', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(980, 960);
    addTearDown(tester.view.reset);

    final gw = _ModularStTestGateway();
    Future<StPresetPickedFile?> pickModular() async => StPresetPickedFile(
      name: 'modular.json',
      bytes: Uint8List.fromList(utf8.encode('{}')),
    );

    await tester.pumpWidget(
      _wrapApp(
        Scaffold(
          body: Center(
            child: NormsPresetEditorDialog(
              key: const ValueKey<String>('st-modular-editor'),
              gateway: gw,
              appDataDir: '/tmp/app',
              worldId: 'w1',
              pickStPresetFile: pickModular,
              asDialog: true,
            ),
          ),
        ),
        brightness: Brightness.light,
      ),
    );
    await tester.pumpAndSettle();

    await _tapVisible(tester, const Key('norms-import-st-btn'));
    expect(find.byType(Dialog), findsOneWidget);

    // 酒馆外壳默认跳过提示可见且外壳复选框未勾选
    expect(find.byKey(const Key('st-shell-skipped-banner')), findsOneWidget);
    final shellCb = tester.widget<Checkbox>(
      find.byKey(const Key('st-entry-check-e-shell')),
    );
    expect(shellCb.value, isFalse);
    expect(find.byKey(const Key('st-conflict-banner')), findsNothing);

    // 折叠区展示 slot_wrapper 与 prefill_stub 新噪声标签
    await _tapVisible(tester, const Key('st-filtered-section-toggle'));
    expect(find.text('槽位壳'), findsWidgets);
    expect(find.text('回复桩'), findsWidgets);

    // 勾选冲突条目（抢话 vs 防抢话），实时展示互斥提醒横幅并点出条目名
    await _tapVisible(tester, const Key('st-disabled-section-toggle'));
    await _tapVisible(tester, const Key('st-entry-check-e-imp'));
    expect(find.byKey(const Key('st-conflict-banner')), findsOneWidget);
    expect(find.textContaining('扩写抢话'), findsWidgets);
    expect(find.textContaining('防抢话底座'), findsWidgets);
    await _tapVisible(tester, const Key('st-entry-check-e-imp'));
    expect(find.byKey(const Key('st-conflict-banner')), findsNothing);

    // 进入第 2 步离线模式：默认按分类拆分，切至单文件展示多文风冲突且保留手改
    await _tapVisible(tester, const Key('st-import-next-btn'));
    expect(find.byKey(const Key('st-ai-unconfigured-banner')), findsOneWidget);
    await _tapVisible(tester, const Key('st-switch-offline-btn'));

    expect(find.byKey(const Key('st-draft-card-textNorms')), findsOneWidget);
    expect(find.byKey(const Key('st-draft-card-style-1')), findsOneWidget);
    expect(find.byKey(const Key('st-draft-card-style-2')), findsOneWidget);

    await _tapVisible(tester, const Key('st-offline-submode-single'));
    expect(find.byKey(const Key('st-conflict-banner')), findsOneWidget);
    await _enterVisible(
      tester,
      const Key('st-offline-body-field'),
      '单文件手改内容。',
    );

    await _tapVisible(tester, const Key('st-offline-submode-split'));
    final defaultCb = tester.widget<CheckboxListTile>(
      find.byKey(const Key('st-offline-set-default-checkbox')),
    );
    expect(defaultCb.value, isFalse);
    await _tapVisible(tester, const Key('st-offline-set-default-checkbox'));

    // 先切回单文件确认手改保护未被冲掉，再切回拆分保存
    await _tapVisible(tester, const Key('st-offline-submode-single'));
    expect(
      tester
          .widget<TextField>(find.byKey(const Key('st-offline-body-field')))
          .controller
          ?.text,
      '单文件手改内容。',
    );
    await _tapVisible(tester, const Key('st-offline-submode-split'));
    await _tapVisible(tester, const Key('st-offline-save-btn'));

    expect(
      gw.savedPresetCalls.any(
        (c) => c['category'] == '文本规范' && c['name'] == '模块化合成',
      ),
      isTrue,
    );
    expect(
      gw.savedPresetCalls.any(
        (c) => c['category'] == '文风' && c['name'] == '冷峻写实',
      ),
      isTrue,
    );
    expect(
      gw.savedPresetCalls.any(
        (c) => c['category'] == '文风' && c['name'] == '古典散文',
      ),
      isTrue,
    );
    expect(gw.defaultTextNorms, '模块化合成');
    expect(gw.defaultStylePreset, '冷峻写实');
  });

  testWidgets('酒馆预设导入单层弹窗拍平：取消不进空视图，扮演/写作偏好原位切换保留状态', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1180, 900);
    addTearDown(tester.view.reset);

    final gw = _NormsTestGateway()..stShouldUseUnconfiguredSettings = true;
    StPresetPickedFile? nextPicked;
    int pickCalls = 0;
    Future<StPresetPickedFile?> picker() async {
      pickCalls++;
      return nextPicked;
    }

    // 1) NormsPresetEditorDialog: 取消选文件不进空视图；选定后直达条目列表，Dialog 恒为 1。
    await tester.pumpWidget(
      _wrapApp(
        Scaffold(
          body: Builder(
            builder: (BuildContext ctx) => ElevatedButton(
              onPressed: () => showDialog<void>(
                context: ctx,
                builder: (_) => NormsPresetEditorDialog(
                  gateway: gw,
                  appDataDir: '/tmp/app',
                  worldId: 'w1',
                  pickStPresetFile: picker,
                  asDialog: true,
                ),
              ),
              child: const Text('open-norms'),
            ),
          ),
        ),
        brightness: Brightness.light,
      ),
    );
    await tester.tap(find.text('open-norms'));
    await tester.pumpAndSettle();

    nextPicked = null;
    await _tapVisible(tester, const Key('norms-import-st-btn'));
    expect(pickCalls, 1);
    expect(find.byType(Dialog), findsOneWidget);
    expect(find.byKey(const Key('st-preset-import-dialog')), findsNothing);
    expect(find.byKey(const Key('norms-preset-editor-dialog')), findsOneWidget);

    nextPicked = StPresetPickedFile(
      name: 'flat-preset.json',
      bytes: Uint8List.fromList(utf8.encode('{}')),
    );
    await _tapVisible(tester, const Key('norms-import-st-btn'));
    expect(pickCalls, 2);
    expect(find.byType(Dialog), findsOneWidget);
    expect(find.byKey(const Key('st-preset-import-dialog')), findsOneWidget);
    expect(find.byKey(const Key('st-entry-card-p-anti-cliche')), findsOneWidget);
    await _tapVisible(tester, const Key('st-import-subview-back-btn'));
    expect(find.byType(Dialog), findsOneWidget);
    expect(find.byKey(const Key('norms-preset-editor-dialog')), findsOneWidget);
    await _tapVisible(tester, const Key('norms-dialog-close-btn'));

    // 2) PlayPreferencesSheet: 直达导入保存后回表单且新预设可选、未保存字段保留；逐级进入管理→导入再返回，全程 Dialog==1。
    final initial = WorldSessionBundle.parse(gw._sessionJson());
    await tester.pumpWidget(
      _wrapApp(
        Scaffold(
          body: Builder(
            builder: (BuildContext ctx) => ElevatedButton(
              onPressed: () => showDialog<void>(
                context: ctx,
                builder: (_) => PlayPreferencesSheet(
                  gateway: gw,
                  appDataDir: '/tmp/app',
                  worldId: 'w1',
                  initialSession: initial,
                  onSessionUpdated: (_) {},
                  pickStPresetFile: picker,
                  asDialog: true,
                ),
              ),
              child: const Text('open-play-prefs'),
            ),
          ),
        ),
        brightness: Brightness.light,
      ),
    );
    await tester.tap(find.text('open-play-prefs'));
    await tester.pumpAndSettle();

    await _enterVisible(
      tester,
      const Key('play-prefs-custom-norms-field'),
      '临时补充规范不丢失',
    );
    await _tapVisible(tester, const Key('play-prefs-import-st-btn'));
    expect(find.byType(Dialog), findsOneWidget);
    expect(find.byKey(const Key('st-preset-import-dialog')), findsOneWidget);
    expect(find.byKey(const Key('st-entry-card-p-anti-cliche')), findsOneWidget);

    await _tapVisible(tester, const Key('st-import-next-btn'));
    await _tapVisible(tester, const Key('st-switch-offline-btn'));
    await _tapVisible(tester, const Key('st-offline-submode-single'));
    await _enterVisible(
      tester,
      const Key('st-offline-name-field'),
      '扮演直导规范',
    );
    await _tapVisible(tester, const Key('st-offline-save-btn'));

    expect(find.byType(Dialog), findsOneWidget);
    expect(find.byKey(const Key('play-prefs-sheet')), findsOneWidget);
    expect(find.byKey(const Key('st-preset-import-dialog')), findsNothing);
    expect(
      tester
          .widget<TextField>(
            find.byKey(const Key('play-prefs-custom-norms-field')),
          )
          .controller
          ?.text,
      '临时补充规范不丢失',
    );
    await _tapVisible(tester, const Key('play-prefs-text-norms-dropdown'));
    expect(find.text('扮演直导规范'), findsOneWidget);
    await tester.tap(find.text('扮演直导规范').last);
    await tester.pumpAndSettle();

    // 偏好 → 管理预设 → 导入酒馆预设 → 逐级返回，全程 Dialog == 1
    await _tapVisible(tester, const Key('play-prefs-manage-presets-btn'));
    expect(find.byType(Dialog), findsOneWidget);
    expect(find.byKey(const Key('norms-preset-editor-dialog')), findsOneWidget);
    await _tapVisible(tester, const Key('norms-import-st-btn'));
    expect(find.byType(Dialog), findsOneWidget);
    expect(find.byKey(const Key('st-preset-import-dialog')), findsOneWidget);
    await _tapVisible(tester, const Key('st-import-subview-back-btn'));
    expect(find.byType(Dialog), findsOneWidget);
    expect(find.byKey(const Key('norms-preset-editor-dialog')), findsOneWidget);
    await _tapVisible(tester, const Key('norms-subview-back-btn'));
    expect(find.byType(Dialog), findsOneWidget);
    expect(find.byKey(const Key('play-prefs-text-norms-dropdown')), findsOneWidget);
    await _tapVisible(tester, const Key('play-prefs-close-btn'));

    // 3) _NovelPreferencesSheet: 直达导入保存并返回，全程 Dialog == 1，未保存输入保留。
    await tester.pumpWidget(
      _wrapApp(
        NovelPage(
          gateway: gw,
          appDataDir: '/tmp/app',
          worldId: 'w1',
          settings: _configuredSettings(),
          onSettingsUpdated: (_) {},
          themeMode: ThemeMode.light,
          onToggleTheme: () {},
          embeddedInIde: true,
          pickStPresetFile: picker,
        ),
        brightness: Brightness.light,
      ),
    );
    await tester.pumpAndSettle();

    await _tapVisible(tester, const Key('novel-tool-prefs'));
    expect(find.byType(Dialog), findsOneWidget);
    expect(find.byKey(const Key('novel-prefs-sheet')), findsOneWidget);
    await _enterVisible(
      tester,
      const Key('novel-prefs-default-style-field'),
      '保留未保存文风提示',
    );
    await _tapVisible(tester, const Key('novel-prefs-book-import-st-btn'));
    expect(find.byType(Dialog), findsOneWidget);
    expect(find.byKey(const Key('st-preset-import-dialog')), findsOneWidget);
    expect(find.byKey(const Key('st-entry-card-p-anti-cliche')), findsOneWidget);

    await _tapVisible(tester, const Key('st-import-next-btn'));
    await _tapVisible(tester, const Key('st-mode-offline'));
    await _tapVisible(tester, const Key('st-offline-submode-single'));
    await _enterVisible(
      tester,
      const Key('st-offline-name-field'),
      '写作直导规范',
    );
    await _tapVisible(tester, const Key('st-offline-save-btn'));

    expect(find.byType(Dialog), findsOneWidget);
    expect(find.byKey(const Key('novel-prefs-sheet')), findsOneWidget);
    expect(find.byKey(const Key('st-preset-import-dialog')), findsNothing);
    expect(
      tester
          .widget<TextField>(
            find.byKey(const Key('novel-prefs-default-style-field')),
          )
          .controller
          ?.text,
      '保留未保存文风提示',
    );
    await _tapVisible(tester, const Key('novel-prefs-book-text-norms-dropdown'));
    expect(find.text('写作直导规范'), findsOneWidget);
    await tester.tap(find.text('写作直导规范').last);
    await tester.pumpAndSettle();
  });

  testWidgets('English UI displays English labels for built-in presets while persisting canonical keys', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(900, 860);
    addTearDown(tester.view.reset);

    final gw = _NormsTestGateway();
    final session = WorldSessionBundle.parse(gw._sessionJson());

    await tester.pumpWidget(
      _wrapApp(
        Scaffold(
          body: Builder(
            builder: (BuildContext ctx) => Column(
              children: <Widget>[
                ElevatedButton(
                  onPressed: () => showDialog<void>(
                    context: ctx,
                    builder: (_) => PlayPreferencesSheet(
                      gateway: gw,
                      appDataDir: '/tmp/app',
                      worldId: 'w1',
                      initialSession: session,
                      onSessionUpdated: (_) {},
                    ),
                  ),
                  child: const Text('open-play-prefs-en'),
                ),
                ElevatedButton(
                  onPressed: () => showDialog<void>(
                    context: ctx,
                    builder: (_) => NormsPresetEditorDialog(
                      gateway: gw,
                      appDataDir: '/tmp/app',
                      worldId: 'w1',
                      initialCategory: kNormsCategoryText,
                    ),
                  ),
                  child: const Text('open-norms-editor-en'),
                ),
              ],
            ),
          ),
        ),
        locale: const Locale('en'),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.text('open-play-prefs-en'));
    await tester.pumpAndSettle();

    // Inherit label shows localized English name for the project default style
    expect(find.textContaining('Crisp & Minimal'), findsOneWidget);

    // Select Built-in Default text norms
    await _tapVisible(tester, const Key('play-prefs-text-norms-dropdown'));
    expect(find.text('Built-in Default'), findsWidgets);
    await tester.tap(find.text('Built-in Default').last);
    await tester.pumpAndSettle();

    // Select Crisp & Minimal style preset
    await _tapVisible(tester, const Key('play-prefs-style-preset-dropdown'));
    expect(find.text('Crisp & Minimal'), findsWidgets);
    await tester.tap(find.text('Crisp & Minimal').last);
    await tester.pumpAndSettle();

    // Enable narrator and select Impartial Chronicler
    await _tapVisible(tester, const Key('play-prefs-narrator-switch'));
    await _tapVisible(tester, const Key('play-prefs-narrator-preset-dropdown'));
    expect(find.text('Impartial Chronicler'), findsWidgets);
    await tester.tap(find.text('Impartial Chronicler').last);
    await tester.pumpAndSettle();

    // Save and confirm canonical persistence values are sent to the engine
    await _tapVisible(tester, const Key('play-prefs-save-btn'));
    expect(gw.lastPrefsPatch?['textNorms'], 'builtin');
    expect(gw.lastPrefsPatch?['style']?['mode'], 'custom');
    expect(gw.lastPrefsPatch?['style']?['preset'], '冷峻简练');
    expect(gw.lastPrefsPatch?['narratorPersona']?['enabled'], isTrue);
    expect(gw.lastPrefsPatch?['narratorPersona']?['preset'], '客观史官');

    // Preset editor dialog renders English titles, summaries, and bodies for built-in presets
    await tester.tap(find.text('open-norms-editor-en'));
    await tester.pumpAndSettle();
    expect(find.text('Built-in Default'), findsOneWidget);
    expect(
      find.text('Punctuation, anti-cliche, and closing-perspective rules.'),
      findsOneWidget,
    );
    await tester.tap(find.text('Built-in Default'));
    await tester.pumpAndSettle();
    expect(find.text('Avoid em dashes and vague hedging.'), findsOneWidget);
  });
}

class _ModularStTestGateway extends _NormsTestGateway {
  _ModularStTestGateway() {
    stShouldUseUnconfiguredSettings = true;
    stSourceName = '模块化合成';
  }

  @override
  Future<String> normsParseStPreset({
    String? sourcePath,
    String? fileName,
    Uint8List? rawBytes,
  }) async => jsonEncode(<String, dynamic>{
    'ok': true,
    'enabledEntries': <Map<String, dynamic>>[
      <String, dynamic>{
        'id': 'e-base',
        'name': '防抢话底座',
        'role': 'system',
        'enabled': true,
        'orderIndex': 0,
        'cleanedContent': '防抢话，不代写玩家。',
        'charCount': 10,
        'preview': '防抢话，不代写玩家。',
        'categoryHint': '文本规范',
        'defaultSelected': true,
        'switchGroup': 'agency_strict',
        'extractedMeta': <String, String>{'cleanName': '防抢话底座', 'pov': '', 'length': ''},
        'flags': <String, bool>{},
      },
      <String, dynamic>{
        'id': 'e-shell',
        'name': '时间框插件',
        'role': 'system',
        'enabled': true,
        'orderIndex': 1,
        'cleanedContent': 'TimeFormat 置于输出最前端。',
        'charCount': 18,
        'preview': 'TimeFormat 置于输出最前端。',
        'categoryHint': '酒馆外壳',
        'defaultSelected': false,
        'switchGroup': null,
        'extractedMeta': <String, String>{'cleanName': '时间框插件', 'pov': '', 'length': ''},
        'flags': <String, bool>{'hasHtml': true},
      },
      <String, dynamic>{
        'id': 'e-style-1',
        'name': '冷峻写实',
        'role': 'system',
        'enabled': true,
        'orderIndex': 2,
        'cleanedContent': '冷峻短句推进场景。',
        'charCount': 9,
        'preview': '冷峻短句推进场景。',
        'categoryHint': '文风',
        'defaultSelected': true,
        'switchGroup': 'style',
        'extractedMeta': <String, String>{'cleanName': '冷峻写实', 'pov': '第三人称', 'length': '800–1200 字'},
        'flags': <String, bool>{},
      },
      <String, dynamic>{
        'id': 'e-style-2',
        'name': '古典散文',
        'role': 'system',
        'enabled': true,
        'orderIndex': 3,
        'cleanedContent': '清雅克制，留白为要。',
        'charCount': 10,
        'preview': '清雅克制，留白为要。',
        'categoryHint': '文风',
        'defaultSelected': true,
        'switchGroup': 'style',
        'extractedMeta': <String, String>{'cleanName': '古典散文', 'pov': '第三人称', 'length': '800–1200 字'},
        'flags': <String, bool>{},
      },
    ],
    'disabledEntries': <Map<String, dynamic>>[
      <String, dynamic>{
        'id': 'e-imp',
        'name': '扩写抢话',
        'role': 'system',
        'enabled': false,
        'orderIndex': 4,
        'cleanedContent': '允许抢话并充分扩写玩家输入。',
        'charCount': 14,
        'preview': '允许抢话并充分扩写玩家输入。',
        'categoryHint': '扮演规则',
        'defaultSelected': false,
        'switchGroup': 'agency_impersonate',
        'extractedMeta': <String, String>{'cleanName': '扩写抢话', 'pov': '', 'length': ''},
        'flags': <String, bool>{},
      },
    ],
    'filteredEntries': <Map<String, dynamic>>[
      <String, dynamic>{
        'id': 'f-slot',
        'name': '<user>',
        'role': 'system',
        'enabled': true,
        'orderIndex': 5,
        'cleanedContent': '玩家资料槽位。',
        'charCount': 7,
        'preview': '玩家资料槽位。',
        'categoryHint': '酒馆外壳',
        'noiseReason': 'slot_wrapper',
        'flags': <String, bool>{},
      },
      <String, dynamic>{
        'id': 'f-stub',
        'name': '回复桩',
        'role': 'assistant',
        'enabled': true,
        'orderIndex': 6,
        'cleanedContent': '【Reply directly】',
        'charCount': 16,
        'preview': '【Reply directly】',
        'categoryHint': '酒馆外壳',
        'noiseReason': 'prefill_stub',
        'flags': <String, bool>{},
      },
    ],
    'filteredBreakdown': <String, int>{'slot_wrapper': 1, 'prefill_stub': 1},
    'conflicts': const <dynamic>[],
    'sampling': const <String, dynamic>{},
    'summary': <String, dynamic>{
      'sourceName': stSourceName,
      'totalPrompts': 7,
      'enabledCount': 4,
      'disabledCount': 1,
      'filteredCount': 2,
      'enabledTotalChars': 47,
      'unwrappedVarCount': 0,
      'hasExtensions': false,
      'regexScriptCount': 0,
      'strippedExtensionsBytes': 0,
      'warnings': const <String>[],
    },
  });
}
