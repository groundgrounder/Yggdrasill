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
import 'package:yggdrasill_client/l10n/app_localizations.dart';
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
  String streamReplyText =
      '渡船靠岸，缆绳在木桩上勒出细响。\n\n---\n1. 踏上跳板寻船夫问询\n2. 绕去货棚查验封箱\n3. 留在灯下观察来人';

  String _sessionJson() => jsonEncode(<String, dynamic>{
    'meta': <String, dynamic>{
      'id': 'w1',
      'title': '雾港纪事',
      'subtitle': '潮雾与钟声',
      'source_type': 'sandbox',
      'active_save_id': 'save-1',
      'current_floor': floors.length - 1,
      'current_time': '纪元0001年01月01日',
      'current_location': '雾港码头',
      'worldline': '主线',
      'pending_growth_count': 0,
      'updated_at': '2026-12-22T00:00:00Z',
    },
    'save': <String, dynamic>{
      'save_id': 'save-1',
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
        'is_active': true,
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
        'body': '以短句和动词驱动叙事。',
      },
      <String, dynamic>{
        'id': '古风古典',
        'name': '古风古典',
        'category': '文风',
        'source': 'builtin',
        'readonly': true,
        'meta': <String, dynamic>{'标题': '古风古典', '简介': '半文半白，端雅节制。'},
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
  }) async => _sessionJson();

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
    projectTextPresets.removeWhere((p) => p['name'] == name);
    projectTextPresets.add(<String, dynamic>{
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
    return _overviewJson();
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
}) {
  return RepaintBoundary(
    key: _captureKey,
    child: MaterialApp(
      debugShowCheckedModeBanner: false,
      locale: const Locale('zh'),
      supportedLocales: const <Locale>[Locale('zh')],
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

AppSettings _configuredSettings() => const AppSettings(
  themeMode: 'light',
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
  testWidgets('扮演偏好面板收拢全部 5 类开关并可即时保存与截暗色 2× 图', (WidgetTester tester) async {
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
          body: Center(
            child: PlayPreferencesSheet(
              gateway: gw,
              appDataDir: '/tmp/app',
              worldId: 'w1',
              initialSession: initial,
              onSessionUpdated: (WorldSessionBundle b) => updated = b,
              asDialog: true,
            ),
          ),
        ),
        brightness: Brightness.dark,
      ),
    );
    await tester.pumpAndSettle();

    // 切换文风至自定义、启用旁白、切换动态设定
    await tester.tap(find.byKey(const Key('play-prefs-style-custom')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('play-prefs-narrator-switch')));
    await tester.pumpAndSettle();
    await tester.ensureVisible(
      find.byKey(const Key('play-prefs-living-switch')),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('play-prefs-living-switch')));
    await tester.pumpAndSettle();

    expect(gw.lastPrefsLiving, isFalse);
    expect(updated?.living, isFalse);
    expect(updated?.preferences.style.mode, 'custom');
    expect(updated?.preferences.narratorPersona.enabled, isTrue);

    await _captureScreenshot(tester, '01-play-prefs-sheet-dark-2x.png');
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
    // 展开后可见并修改
    await tester.tap(find.byKey(const Key('roleplay-opening-prefs-expansion')));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.byKey(const Key('opening-prefs-living')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('opening-prefs-living')));
    await tester.pumpAndSettle();
    await tester.ensureVisible(
      find.byKey(const Key('opening-prefs-turn-options')),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('opening-prefs-turn-options')));
    await tester.pumpAndSettle();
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

    // 再次发送后芯片自动清除（测试关闭开关也可清除）
    await tester.tap(find.byKey(const Key('play-tool-prefs')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('play-prefs-turn-options-switch')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('play-prefs-close-btn')));
    await tester.pumpAndSettle();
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
    await tester.tap(find.byKey(const Key('norms-copy-内置默认')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const Key('norms-field-name')), '白描修订');
    await tester.tap(find.byKey(const Key('norms-save-preset-btn')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('norms-item-project-白描修订')), findsOneWidget);

    // 删除作品默认引用的预设 -> 自动重置
    await tester.tap(find.byKey(const Key('norms-delete-project-青简')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('norms-confirm-delete-btn')));
    await tester.pumpAndSettle();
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

    await tester.tap(find.byKey(const Key('book-meta-text-norms-dropdown')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('内置默认').last);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('book-meta-save-button')));
    await tester.pumpAndSettle();
    expect(gw.lastNovelTextNorms, '内置默认');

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
    await tester.tap(find.byKey(const Key('branch-text-norms-dropdown')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('关闭').last);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('branch-save-button')));
    await tester.pumpAndSettle();
    expect(gw.lastNovelBranchId, 'night-ferry');
    expect(gw.lastNovelTextNorms, '关闭');
  });
}
