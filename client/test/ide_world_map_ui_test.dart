import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/app.dart';
import 'package:yggdrasill_client/bridge/ygg_bridge.dart';
import 'package:yggdrasill_client/features/agent/agent_assistant_panel.dart';
import 'package:yggdrasill_client/features/ide/ide_shell_page.dart';
import 'package:yggdrasill_client/features/ide/visuals/ide_visuals_hub.dart';
import 'package:yggdrasill_client/features/ide/visuals/ide_world_map_basemap_dialog.dart';
import 'package:yggdrasill_client/features/ide/visuals/ide_world_map_layout.dart';
import 'package:yggdrasill_client/features/ide/visuals/ide_world_map_painter.dart';
import 'package:yggdrasill_client/features/ide/visuals/ide_world_map_svg.dart';
import 'package:yggdrasill_client/features/ide/visuals/ide_world_map_view.dart';
import 'package:yggdrasill_client/features/workbench/workbench_pane_tree.dart';
import 'package:yggdrasill_client/features/workbench/workbench_rail_and_drawer.dart';
import 'package:yggdrasill_client/l10n/app_localizations.dart';
import 'package:yggdrasill_client/models/ide_models.dart';
import 'package:yggdrasill_client/models/ide_visual_models.dart';
import 'package:yggdrasill_client/theme/ygg_theme.dart';

import 'ide_gateway_stub_mixin.dart';

const Key _captureKey = Key('map-capture-boundary');
bool _fontsLoaded = false;

Future<void> _loadCaptureFonts(WidgetTester tester) async {
  final fontFile = Platform.environment['YGG_MAP_CAPTURE_FONT'];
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
      // 忽略测试资产中缺失 MaterialIcons 的情况
    }
    _fontsLoaded = true;
  });
}

Future<void> _captureScreenshot(WidgetTester tester, String fileName) async {
  final dir = Platform.environment['YGG_MAP_CAPTURE_DIR'];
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

Widget _wrapMapApp({
  required Widget child,
  ThemeMode themeMode = ThemeMode.light,
}) {
  return RepaintBoundary(
    key: _captureKey,
    child: MaterialApp(
      debugShowCheckedModeBanner: false,
      locale: const Locale('zh'),
      supportedLocales: AppLocalizations.supportedLocales,
      localizationsDelegates: const <LocalizationsDelegate<dynamic>>[
        AppLocalizations.delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      theme: YggTheme.light(platform: TargetPlatform.linux),
      darkTheme: YggTheme.dark(platform: TargetPlatform.linux),
      themeMode: themeMode,
      home: child,
    ),
  );
}

Map<String, dynamic> _buildPositionedWorldMapJson({
  bool includeSpatialConfig = true,
  bool positioned = true,
  List<double>? lighthouseOffset,
  Map<String, dynamic>? rootBasemap,
}) {
  final lhOffset = lighthouseOffset ?? const <double>[1800, 600];
  return <String, dynamic>{
    'hasSpatialConfig': includeSpatialConfig,
    'hasAnySpatialFields': positioned,
    'rootBasemap': rootBasemap,
    'spatial': includeSpatialConfig
        ? <String, dynamic>{
            'baseUnit': '步',
            'units': <String, dynamic>{'步': 1, '丈': 2, '里': 300},
            'timeBase': '日',
            'defaultRate': '步行',
            'rates': <String, dynamic>{'步行': 6000, '骑行': 30000},
            'terrainFactors': <String, dynamic>{
              '官道': 0.8,
              '山路': 1.5,
              '水路': 0.7,
            },
          }
        : null,
    'spaces': <Map<String, dynamic>>[
      <String, dynamic>{
        'id': '__world__',
        'name': '世界',
        'rootNodeIds': <String>['上城', '码头区', '灯塔'],
      },
      <String, dynamic>{
        'id': '雾境裂隙',
        'name': '雾境裂隙',
        'rootNodeIds': <String>['雾境裂隙'],
      },
    ],
    'timelinePoints': <Map<String, dynamic>>[
      <String, dynamic>{'order': 0, 'label': '雾纪001年03月01日', 'eventCount': 1},
      <String, dynamic>{'order': 1, 'label': '雾纪001年03月05日', 'eventCount': 1},
      <String, dynamic>{'order': 2, 'label': '雾纪001年03月12日', 'eventCount': 1},
    ],
    'nodes': <Map<String, dynamic>>[
      <String, dynamic>{
        'id': '上城',
        'name': '上城',
        'type': '街区',
        'summary': '陡坡上的石砌街区，窄巷挡风，俯瞰港湾。',
        'parentId': null,
        'ancestors': const <String>[],
        'spaceId': '__world__',
        'independent': false,
        'positioned': positioned,
        'offset': positioned ? <double>[0, 600] : null,
        'globalCoord': positioned ? <double>[0, 600] : null,
        'zLevel': 0,
        'missingParentCoord': false,
        'childrenIds': <String>['商会馆'],
        'directCharacters': <String>['林见微'],
        'directEvents': const <Map<String, dynamic>>[],
        'file': '世界书/地点/雾港/上城/上城.txt',
        'line': 1,
      },
      <String, dynamic>{
        'id': '码头区',
        'name': '码头区',
        'type': '街区',
        'summary': '栈桥之间夹着晒网场，石阶旁留有潮痕。',
        'parentId': null,
        'ancestors': const <String>[],
        'spaceId': '__world__',
        'independent': false,
        'positioned': positioned,
        'offset': positioned ? <double>[900, 0] : null,
        'globalCoord': positioned ? <double>[900, 0] : null,
        'zLevel': 0,
        'missingParentCoord': false,
        'childrenIds': const <String>[],
        'directCharacters': const <String>[],
        'directEvents': <Map<String, dynamic>>[
          <String, dynamic>{
            'id': '码头夜雾',
            'title': '码头夜雾',
            'earliest': '雾纪001年03月01日',
            'latest': '雾纪001年03月01日',
            'timeOrder': 0,
            'worldlines': const <String>['主线'],
            'file': '世界书/事件/码头夜雾.txt',
            'line': 1,
          },
        ],
        'file': '世界书/地点/雾港/码头区/码头区.txt',
        'line': 1,
      },
      <String, dynamic>{
        'id': '灯塔',
        'name': '灯塔',
        'type': '地标',
        'summary': '灰石塔立在东岬，旋梯通向装有遮光板的灯室。',
        'parentId': null,
        'ancestors': const <String>[],
        'spaceId': '__world__',
        'independent': false,
        'positioned': positioned,
        'offset': positioned ? lhOffset : null,
        'globalCoord': positioned ? lhOffset : null,
        'zLevel': 0,
        'missingParentCoord': false,
        'childrenIds': const <String>[],
        'directCharacters': <String>['陈守灯'],
        'directEvents': <Map<String, dynamic>>[
          <String, dynamic>{
            'id': '灯塔失火',
            'title': '灯塔失火',
            'earliest': '雾纪001年03月12日',
            'latest': '雾纪001年03月12日',
            'timeOrder': 2,
            'worldlines': const <String>['主线'],
            'file': '世界书/事件/灯塔失火.txt',
            'line': 1,
          },
        ],
        'file': '世界书/地点/雾港/灯塔/灯塔.txt',
        'line': 1,
      },
      <String, dynamic>{
        'id': '商会馆',
        'name': '商会馆',
        'type': '建筑',
        'summary': '厚墙院落围着称货厅，二层设有议事木阁。',
        'parentId': '上城',
        'ancestors': const <String>['上城'],
        'spaceId': '__world__',
        'independent': false,
        'positioned': positioned,
        'offset': positioned ? <double>[40, 20, 0] : null,
        'globalCoord': positioned ? <double>[40, 620, 0] : null,
        'zLevel': 0,
        'missingParentCoord': false,
        'childrenIds': <String>['称货厅', '议事阁'],
        'directCharacters': const <String>[],
        'directEvents': const <Map<String, dynamic>>[],
        'file': '世界书/地点/雾港/上城/商会馆/商会馆.txt',
        'line': 1,
      },
      <String, dynamic>{
        'id': '称货厅',
        'name': '称货厅',
        'type': '房间',
        'summary': '一层称货大厅，铜秤终日不歇。',
        'parentId': '商会馆',
        'ancestors': const <String>['上城', '商会馆'],
        'spaceId': '__world__',
        'independent': false,
        'positioned': positioned,
        'offset': positioned ? <double>[0, 0, 0] : null,
        'globalCoord': positioned ? <double>[40, 620, 0] : null,
        'zLevel': 0,
        'missingParentCoord': false,
        'childrenIds': const <String>[],
        'directCharacters': const <String>[],
        'directEvents': const <Map<String, dynamic>>[],
        'file': '世界书/地点/雾港/上城/商会馆/称货厅.txt',
        'line': 1,
      },
      <String, dynamic>{
        'id': '议事阁',
        'name': '议事阁',
        'type': '房间',
        'summary': '二层议事木阁，港务文书藏于此室。',
        'parentId': '商会馆',
        'ancestors': const <String>['上城', '商会馆'],
        'spaceId': '__world__',
        'independent': false,
        'positioned': positioned,
        'offset': positioned ? <double>[12, 8, 4] : null,
        'globalCoord': positioned ? <double>[52, 628, 4] : null,
        'zLevel': 4,
        'missingParentCoord': false,
        'childrenIds': const <String>[],
        'directCharacters': <String>['周掌柜'],
        'directEvents': <Map<String, dynamic>>[
          <String, dynamic>{
            'id': '商会密约',
            'title': '商会密约',
            'earliest': '雾纪001年03月05日',
            'latest': '雾纪001年03月05日',
            'timeOrder': 1,
            'worldlines': const <String>['主线'],
            'file': '世界书/事件/商会密约.txt',
            'line': 1,
          },
        ],
        'file': '世界书/地点/雾港/上城/商会馆/议事阁.txt',
        'line': 1,
      },
      <String, dynamic>{
        'id': '雾境裂隙',
        'name': '雾境裂隙',
        'type': '异界',
        'summary': '隐在海雾深处的独立秘境。',
        'parentId': null,
        'ancestors': const <String>[],
        'spaceId': '雾境裂隙',
        'independent': true,
        'positioned': positioned,
        'offset': positioned ? <double>[0, 0] : null,
        'globalCoord': positioned ? <double>[0, 0] : null,
        'zLevel': 0,
        'missingParentCoord': false,
        'childrenIds': <String>['潮音回廊'],
        'directCharacters': const <String>[],
        'directEvents': const <Map<String, dynamic>>[],
        'file': '世界书/地点/雾境裂隙/雾境裂隙.txt',
        'line': 1,
      },
      <String, dynamic>{
        'id': '潮音回廊',
        'name': '潮音回廊',
        'type': '秘境',
        'summary': '海潮回声久久不散的石廊。',
        'parentId': '雾境裂隙',
        'ancestors': const <String>['雾境裂隙'],
        'spaceId': '雾境裂隙',
        'independent': false,
        'positioned': positioned,
        'offset': positioned ? <double>[120, 40] : null,
        'globalCoord': positioned ? <double>[120, 40] : null,
        'zLevel': 0,
        'missingParentCoord': false,
        'childrenIds': const <String>[],
        'directCharacters': const <String>[],
        'directEvents': const <Map<String, dynamic>>[],
        'file': '世界书/地点/雾境裂隙/潮音回廊.txt',
        'line': 1,
      },
    ],
    'edges': <Map<String, dynamic>>[
      <String, dynamic>{
        'from': '上城',
        'to': '码头区',
        'terrain': '官道',
        'terrainFactor': 0.8,
        'method': null,
        'bidirectional': true,
        'crossSpace': false,
        'measured': positioned,
        'physicalDistanceBase': positioned ? 1081.67 : null,
        'physicalDistanceText': positioned ? '3.6 里' : null,
        'effectiveDistanceBase': positioned ? 865.33 : null,
        'effectiveDistanceText': positioned ? '2.9 里' : null,
        'durationText': positioned ? '约 0.14 日' : null,
      },
      <String, dynamic>{
        'from': '码头区',
        'to': '灯塔',
        'terrain': '水路',
        'terrainFactor': 0.7,
        'method': null,
        'bidirectional': true,
        'crossSpace': false,
        'measured': positioned,
        'physicalDistanceBase': positioned ? 1081.67 : null,
        'physicalDistanceText': positioned ? '3.6 里' : null,
        'effectiveDistanceBase': positioned ? 757.17 : null,
        'effectiveDistanceText': positioned ? '2.5 里' : null,
        'durationText': positioned ? '约 0.13 日' : null,
      },
      <String, dynamic>{
        'from': '上城',
        'to': '灯塔',
        'terrain': '山路',
        'terrainFactor': 1.5,
        'method': null,
        'bidirectional': false,
        'crossSpace': false,
        'measured': positioned,
        'physicalDistanceBase': positioned ? 1800.0 : null,
        'physicalDistanceText': positioned ? '6 里' : null,
        'effectiveDistanceBase': positioned ? 2700.0 : null,
        'effectiveDistanceText': positioned ? '9 里' : null,
        'durationText': positioned ? '约 0.45 日' : null,
      },
      <String, dynamic>{
        'from': '灯塔',
        'to': '雾境裂隙',
        'terrain': null,
        'terrainFactor': 1.0,
        'method': '潮汐秘门',
        'bidirectional': true,
        'crossSpace': true,
        'measured': false,
        'physicalDistanceBase': null,
        'physicalDistanceText': null,
        'effectiveDistanceBase': null,
        'effectiveDistanceText': null,
        'durationText': null,
      },
      <String, dynamic>{
        'from': '称货厅',
        'to': '议事阁',
        'terrain': '官道',
        'terrainFactor': 1.0,
        'method': null,
        'bidirectional': true,
        'crossSpace': false,
        'measured': positioned,
        'physicalDistanceBase': positioned ? 15.0 : null,
        'physicalDistanceText': positioned ? '15 步' : null,
        'effectiveDistanceBase': positioned ? 15.0 : null,
        'effectiveDistanceText': positioned ? '15 步' : null,
        'durationText': positioned ? '片刻' : null,
      },
    ],
    'characters': <Map<String, dynamic>>[
      <String, dynamic>{
        'id': '林见微',
        'displayName': '林见微',
        'initialLocation': '上城',
        'file': '世界书/角色/林见微.txt',
        'line': 1,
        'locationTimeline': <Map<String, dynamic>>[
          <String, dynamic>{
            'timeOrder': 0,
            'timeLabel': '雾纪001年03月01日',
            'locationId': '码头区',
            'eventId': '码头夜雾',
          },
          <String, dynamic>{
            'timeOrder': 1,
            'timeLabel': '雾纪001年03月05日',
            'locationId': '上城',
            'eventId': '商会密约',
          },
        ],
      },
      <String, dynamic>{
        'id': '周掌柜',
        'displayName': '周掌柜',
        'initialLocation': '议事阁',
        'file': '世界书/角色/周掌柜.txt',
        'line': 1,
        'locationTimeline': <Map<String, dynamic>>[
          <String, dynamic>{
            'timeOrder': 0,
            'timeLabel': '雾纪001年03月01日',
            'locationId': '议事阁',
            'eventId': '码头夜雾',
          },
          <String, dynamic>{
            'timeOrder': 2,
            'timeLabel': '雾纪001年03月12日',
            'locationId': '灯塔',
            'eventId': '灯塔失火',
          },
        ],
      },
      <String, dynamic>{
        'id': '陈守灯',
        'displayName': '陈守灯',
        'initialLocation': '灯塔',
        'file': '世界书/角色/陈守灯.txt',
        'line': 1,
        'locationTimeline': <Map<String, dynamic>>[
          <String, dynamic>{
            'timeOrder': 0,
            'timeLabel': '雾纪001年03月01日',
            'locationId': '灯塔',
            'eventId': '码头夜雾',
          },
        ],
      },
    ],
  };
}

IdeWorldVisualsModel _buildVisualsModel({
  bool includeSpatialConfig = true,
  bool positioned = true,
  List<double>? lighthouseOffset,
  Map<String, dynamic>? rootBasemap,
}) {
  return IdeWorldVisualsModel.parse(
    jsonEncode(<String, dynamic>{
      'ok': true,
      'worldTree': <String, dynamic>{
        'nodes': const <dynamic>[],
        'edges': const <dynamic>[],
        'worldlines': const <dynamic>[],
      },
      'relationGraph': <String, dynamic>{
        'nodes': const <dynamic>[],
        'edges': const <dynamic>[],
      },
      'characterProfiles': const <dynamic>[],
      'meta': <String, dynamic>{
        'worldlines': const <dynamic>[],
        'openingPlans': const <dynamic>[],
        'locations': const <dynamic>[],
      },
      'worldMap': _buildPositionedWorldMapJson(
        includeSpatialConfig: includeSpatialConfig,
        positioned: positioned,
        lighthouseOffset: lighthouseOffset,
        rootBasemap: rootBasemap,
      ),
    }),
  );
}

class _WorldMapTestGateway
    with IdeGatewayStubMixin
    implements YggEngineGateway {
  _WorldMapTestGateway({
    required this.files,
    this.hasSpatialConfig = true,
    this.positioned = true,
    this.rootBasemap,
  });

  final Map<String, String> files;
  bool hasSpatialConfig;
  bool positioned;
  Map<String, dynamic>? rootBasemap;
  final Map<String, Uint8List> binaryFiles = <String, Uint8List>{};
  final List<Map<String, dynamic>> calibrateCalls = <Map<String, dynamic>>[];
  final List<String> importedBasemaps = <String>[];
  int agentRunCalls = 0;
  void Function()? onMockAgentMutate;
  List<double>? lastSavedLighthouseOffset;
  String? activeChapterLocation = '上城';
  final String activeChapterTime = '雾纪001年03月05日';
  final String playLocation = '上城';
  final List<String> playPresentIds = const <String>['林见微'];

  final List<Map<String, dynamic>> spatialUpdateCalls =
      <Map<String, dynamic>>[];
  final List<Map<String, String>> distanceCalls = <Map<String, String>>[];
  final List<String> sliceCalls = <String>[];
  final List<Map<String, String>> batchWriteCalls = <Map<String, String>>[];
  final List<Map<String, dynamic>> novelSaveAnchorCalls =
      <Map<String, dynamic>>[];
  int llmSendCount = 0;
  int turnPrepareCount = 0;

  Map<String, dynamic> _buildNovelWorkspacePayload() {
    return <String, dynamic>{
      'world_id': 'w-wugang',
      'world_title': '雾港志',
      'active_chapter_id': '正文/01-雾港夜潮.md',
      'active_content': '暮色垂落，雾港上城的石阶泛起潮光。林见微推开木门，望向港湾。',
      'branches': const <dynamic>[],
      'manifest': <String, dynamic>{
        'book_title': '雾港志',
        'author_note': '',
        'default_style': '',
        'chapters': <Map<String, dynamic>>[
          <String, dynamic>{
            'id': '正文/01-雾港夜潮.md',
            'file_path': '小说/正文/01-雾港夜潮.md',
            'title': '第一章 雾港夜潮',
            'branch_id': 'main',
            'volume_title': '第一卷',
            'order': 1,
            'status': 'draft',
            'accounted': false,
            'is_multi_scene': false,
            'anchor': <String, dynamic>{
              'worldline_id': '主线',
              'anchor_time': activeChapterTime,
              'location': activeChapterLocation,
              'pov_group_id': '林见微',
              'scene_outline': '夜雾初起，上城议事。',
            },
            'word_count': 34,
            'updated_at': '2026-12-14T00:00:00Z',
          },
        ],
      },
    };
  }

  @override
  Future<String> ideBuildWorldVisuals({
    required String filesJson,
    String optionsJson = '{}',
  }) async {
    return jsonEncode(<String, dynamic>{
      'ok': true,
      'worldTree': <String, dynamic>{
        'nodes': const <dynamic>[],
        'edges': const <dynamic>[],
        'worldlines': const <dynamic>[],
      },
      'relationGraph': <String, dynamic>{
        'nodes': const <dynamic>[],
        'edges': const <dynamic>[],
      },
      'characterProfiles': const <dynamic>[],
      'meta': <String, dynamic>{
        'worldlines': const <dynamic>[],
        'openingPlans': const <dynamic>[],
        'locations': const <dynamic>[],
      },
      'worldMap': _buildPositionedWorldMapJson(
        includeSpatialConfig: hasSpatialConfig,
        positioned: positioned,
        lighthouseOffset: lastSavedLighthouseOffset,
        rootBasemap: rootBasemap,
      ),
    });
  }

  @override
  Future<String> ideQuerySpatialDistance({
    required String filesJson,
    required String fromId,
    required String toId,
    String optionsJson = '{}',
  }) async {
    distanceCalls.add(<String, String>{'from': fromId, 'to': toId});
    final isCross = fromId == '雾境裂隙' || toId == '雾境裂隙';
    final isIndoor = fromId == '称货厅' && toId == '议事阁';
    if (isIndoor) {
      return jsonEncode(<String, dynamic>{
        'ok': true,
        'from': fromId,
        'to': toId,
        'sameSpace': true,
        'straight': <String, dynamic>{
          'distanceBase': 15.0,
          'distanceText': '15 步',
          'bearing': '东北',
          'dz': 4.0,
          'vertical': '高 2 丈',
          'travelTimes': const <Map<String, dynamic>>[
            <String, dynamic>{
              'mode': '步行',
              'duration': 0.0025,
              'unit': '日',
              'text': '步行 片刻',
            },
          ],
          'summary': '东北 15 步，高 2 丈',
        },
        'route': <String, dynamic>{
          'reachable': true,
          'path': <String>[fromId, toId],
          'via': const <String>[],
          'crossSpace': false,
          'measured': true,
          'hasUnmeasuredSegment': false,
          'physicalDistanceBase': 15.0,
          'physicalDistanceText': '15 步',
          'effectiveDistanceBase': 15.0,
          'effectiveDistanceText': '15 步',
          'travelTimes': const <Map<String, dynamic>>[
            <String, dynamic>{
              'mode': '步行',
              'duration': 0.0025,
              'unit': '日',
              'text': '步行 片刻',
            },
          ],
          'segments': <Map<String, dynamic>>[
            <String, dynamic>{
              'from': fromId,
              'fromName': fromId,
              'to': toId,
              'toName': toId,
              'terrain': '楼梯',
              'terrainFactor': 1.0,
              'method': null,
              'crossSpace': false,
              'measured': true,
              'physicalDistanceText': '15 步',
              'effectiveDistanceText': '15 步',
              'durationText': '片刻',
            },
          ],
          'summary': '称货厅 → 议事阁：路程 15 步',
        },
        'summary': '直线 15 步 / 通道 15 步',
      });
    }
    return jsonEncode(<String, dynamic>{
      'ok': true,
      'from': fromId,
      'to': toId,
      'sameSpace': !isCross,
      'straight': isCross
          ? null
          : <String, dynamic>{
              'distanceBase': 1800.0,
              'distanceText': '6 里',
              'bearing': '正东',
              'dz': 4.0,
              'vertical': '高 2 丈',
              'travelTimes': <Map<String, dynamic>>[
                <String, dynamic>{
                  'mode': '步行',
                  'duration': 0.3,
                  'unit': '日',
                  'text': '步行 0.3 日',
                },
                <String, dynamic>{
                  'mode': '骑行',
                  'duration': 0.06,
                  'unit': '日',
                  'text': '骑行 0.06 日',
                },
              ],
              'summary': '正东 6 里，步行 0.3 日',
            },
      'route': <String, dynamic>{
        'reachable': true,
        'path': <String>[fromId, '码头区', toId],
        'via': const <String>['码头区'],
        'crossSpace': isCross,
        'measured': !isCross,
        'hasUnmeasuredSegment': isCross,
        'physicalDistanceBase': isCross ? null : 2163.34,
        'physicalDistanceText': isCross ? null : '7.2 里',
        'effectiveDistanceBase': isCross ? null : 1622.5,
        'effectiveDistanceText': isCross ? null : '5.4 里',
        'travelTimes': isCross
            ? const <dynamic>[]
            : <Map<String, dynamic>>[
                <String, dynamic>{
                  'mode': '步行',
                  'duration': 0.27,
                  'unit': '日',
                  'text': '步行 0.27 日',
                },
                <String, dynamic>{
                  'mode': '骑行',
                  'duration': 0.05,
                  'unit': '日',
                  'text': '骑行 0.05 日',
                },
              ],
        'segments': <Map<String, dynamic>>[
          <String, dynamic>{
            'from': fromId,
            'fromName': fromId,
            'to': '码头区',
            'toName': '码头区',
            'terrain': '官道',
            'terrainFactor': 0.8,
            'method': null,
            'crossSpace': false,
            'measured': true,
            'physicalDistanceText': '3.6 里',
            'effectiveDistanceText': '2.9 里',
            'durationText': '0.14 日',
          },
          <String, dynamic>{
            'from': '码头区',
            'fromName': '码头区',
            'to': toId,
            'toName': toId,
            'terrain': '水路',
            'terrainFactor': 0.7,
            'method': null,
            'crossSpace': isCross,
            'measured': !isCross,
            'physicalDistanceText': isCross ? null : '3.6 里',
            'effectiveDistanceText': isCross ? null : '2.5 里',
            'durationText': isCross ? null : '0.13 日',
          },
        ],
        'summary': '经码头区：7.2 里（等效 5.4 里，步行约 0.27 日）',
      },
      'summary': '直线 6 里 / 通道 5.4 里',
    });
  }

  @override
  Future<String> ideRenderLocationSlice({
    required String filesJson,
    required String focusId,
    String optionsJson = '{}',
  }) async {
    sliceCalls.add(focusId);
    final isIndoor = focusId == '议事阁' || focusId == '称货厅';
    final List<String> nearbyList;
    if (isIndoor) {
      nearbyList = <String>[
        focusId == '议事阁'
            ? '称货厅（西南 15 步 · 低 2 丈 · 楼梯）'
            : '议事阁（东北 15 步 · 高 2 丈 · 楼梯）',
      ];
    } else if (focusId == '灯塔') {
      nearbyList = positioned
          ? const <String>['码头区（西南 · 水路 · 3.6 里）', '雾境裂隙（跨空间 · 潮汐秘门）']
          : const <String>['码头区（水路）', '上城（山路）', '雾境裂隙（跨空间 · 潮汐秘门）'];
    } else if (focusId == '码头区') {
      nearbyList = positioned
          ? const <String>['上城（西北 · 官道 · 3.6 里）', '灯塔（东北 · 水路 · 3.6 里）']
          : const <String>['上城（官道）', '灯塔（水路）'];
    } else {
      nearbyList = positioned
          ? const <String>['码头区（东南 · 官道 · 3.6 里）', '灯塔（正东 · 山路 · 6 里）']
          : const <String>['码头区（官道）', '灯塔（山路）'];
    }
    return jsonEncode(<String, dynamic>{
      'ok': true,
      'focusId': focusId,
      'slice': isIndoor
          ? <String, dynamic>{
              '当前位置链': '北湾 > 雾港 > 上城 > 商会馆 > $focusId',
              '邻近与出口': nearbyList,
              '下级区域': const <String>[],
              '角色分布': const <String>['议事阁：周掌柜'],
            }
          : <String, dynamic>{
              '当前位置链': '北湾 > 雾港 > $focusId',
              '邻近与出口': nearbyList,
              '下级区域': const <String>[],
              '角色分布': const <String>['上城：林见微'],
            },
      'text': '<空间>\n当前位置链：北湾 > 雾港 > $focusId\n</空间>',
    });
  }

  @override
  Future<String> ideUpdateLocationSpatial({
    required String filesJson,
    required String payloadJson,
  }) async {
    final payload = jsonDecode(payloadJson) as Map<String, dynamic>;
    spatialUpdateCalls.add(payload);
    final action = (payload['action'] ?? '').toString();
    if (action == 'initSpatialConfig') {
      final preset = (payload['preset'] ?? 'ancient').toString();
      hasSpatialConfig = true;
      return jsonEncode(<String, dynamic>{
        'ok': true,
        'file': '世界书/设定/空间.yaml',
        'preset': preset,
        'content':
            '基准单位: 步\n单位换算:\n  步: 1\n  丈: 2\n  里: 300\n时间基准: 日\n默认行程: 步行\n',
      });
    }
    if (action == 'setCoord') {
      final locId = (payload['locationId'] ?? '').toString();
      final rawList = payload['offset'];
      if (rawList is! List || (rawList.length != 2 && rawList.length != 3)) {
        return jsonEncode(<String, dynamic>{
          'ok': false,
          'error': 'offset 须为长度 2 或 3 的数组',
        });
      }
      const units = <String, double>{'里': 300.0, '丈': 2.0, '步': 1.0};
      final parsed = <double>[];
      for (var i = 0; i < rawList.length; i++) {
        final item = rawList[i];
        if (item is num && item.isFinite) {
          parsed.add(item.toDouble());
          continue;
        }
        if (item is String) {
          final trimmed = item.trim();
          if (trimmed.isEmpty) {
            return jsonEncode(<String, dynamic>{
              'ok': false,
              'error': '坐标分量不能为空',
            });
          }
          final pure = double.tryParse(trimmed);
          if (pure != null && pure.isFinite) {
            parsed.add(pure);
            continue;
          }
          if (hasSpatialConfig) {
            double? matched;
            for (final entry in units.entries) {
              if (trimmed.endsWith(entry.key)) {
                final numPart = trimmed
                    .substring(0, trimmed.length - entry.key.length)
                    .trimRight();
                final val = double.tryParse(numPart);
                if (val != null && val.isFinite) {
                  matched = val * entry.value;
                  break;
                }
              }
            }
            if (matched != null) {
              parsed.add(matched);
              continue;
            }
          }
          return jsonEncode(<String, dynamic>{
            'ok': false,
            'error': '无法解析坐标「$trimmed」：长度须为有限数字或带已声明单位的数值',
          });
        }
        return jsonEncode(<String, dynamic>{'ok': false, 'error': '坐标分量类型非法'});
      }

      final hasNonZeroZ = parsed.length >= 3 && parsed[2].abs() > 1e-9;
      final norm = hasNonZeroZ
          ? <double>[parsed[0], parsed[1], parsed[2]]
          : <double>[parsed[0], parsed[1]];
      final resolved = <double>[
        parsed[0],
        parsed[1],
        hasNonZeroZ ? parsed[2] : 0.0,
      ];
      positioned = true;
      if (locId == '灯塔') {
        lastSavedLighthouseOffset = resolved;
      }

      String fmtAxis(double v, {required bool isZ}) {
        String concise(double n) {
          final clean = n.abs() < 1e-9 ? 0.0 : n;
          final r = double.parse(clean.toStringAsFixed(4));
          return r == r.roundToDouble() ? r.round().toString() : r.toString();
        }

        final absV = v.abs();
        if (absV <= 1e-9) {
          return isZ ? '0步' : '0步';
        }
        for (final entry in units.entries) {
          if (absV >= entry.value) {
            return '${concise(v / entry.value)}${entry.key}';
          }
        }
        return '${concise(v)}步';
      }

      final formatted = hasSpatialConfig
          ? <Object>[
              fmtAxis(norm[0], isZ: false),
              fmtAxis(norm[1], isZ: false),
              if (norm.length >= 3) fmtAxis(norm[2], isZ: true),
            ]
          : <Object>[
              double.parse(norm[0].toStringAsFixed(4)),
              double.parse(norm[1].toStringAsFixed(4)),
              if (norm.length >= 3) double.parse(norm[2].toStringAsFixed(4)),
            ];
      final targetPath = '世界书/地点/雾港/$locId/$locId.txt';
      final coordYaml = formatted.join(', ');
      return jsonEncode(<String, dynamic>{
        'ok': true,
        'file': targetPath,
        'formattedCoord': formatted,
        'resolvedOffset': resolved,
        'content': '地点ID: $locId\n类型: 地标\n概况: 已通过地图拖拽更新坐标。\n坐标: [$coordYaml]\n',
      });
    }
    if (action == 'setBasemap') {
      final file = (payload['file'] ?? '').toString().trim();
      final boundsRaw = payload['bounds'];
      if (file.isEmpty || boundsRaw is! List || boundsRaw.length != 4) {
        return jsonEncode(<String, dynamic>{
          'ok': false,
          'error': '底图参数不合法',
        });
      }
      const units = <String, double>{'里': 300.0, '丈': 2.0, '步': 1.0};
      final parsedBounds = <double>[];
      for (final item in boundsRaw) {
        if (item is num && item.isFinite) {
          parsedBounds.add(item.toDouble());
        } else {
          final text = item.toString().trim();
          var v = double.tryParse(text);
          if (v == null) {
            for (final e in units.entries) {
              if (text.endsWith(e.key)) {
                final numPart =
                    text.substring(0, text.length - e.key.length).trim();
                final n = double.tryParse(numPart);
                if (n != null) {
                  v = n * e.value;
                  break;
                }
              }
            }
          }
          if (v == null || !v.isFinite) {
            return jsonEncode(<String, dynamic>{
              'ok': false,
              'error': '无法解析底图边界：$text',
            });
          }
          parsedBounds.add(v);
        }
      }
      if (!(parsedBounds[0] < parsedBounds[2] &&
          parsedBounds[1] < parsedBounds[3])) {
        return jsonEncode(<String, dynamic>{
          'ok': false,
          'error': '底图范围须满足西小于东且南小于北',
        });
      }
      rootBasemap = <String, dynamic>{
        'file': file,
        'rawBounds': boundsRaw,
        'boundsBase': parsedBounds,
        'valid': true,
      };
      final outPath = '世界书/地点/地点.txt';
      final content =
          '底图:\n  文件: $file\n  范围: [${boundsRaw.join(', ')}]\n说明: 已绑定底图。\n';
      files[outPath] = content;
      return jsonEncode(<String, dynamic>{
        'ok': true,
        'file': outPath,
        'content': content,
        'boundsBase': parsedBounds,
      });
    }
    if (action == 'clearBasemap') {
      rootBasemap = null;
      final outPath = '世界书/地点/地点.txt';
      const content = '说明: 已移除底图绑定。\n';
      files[outPath] = content;
      return jsonEncode(<String, dynamic>{
        'ok': true,
        'file': outPath,
        'content': content,
      });
    }
    return jsonEncode(<String, dynamic>{'ok': false, 'error': '未知动作'});
  }

  @override
  Future<Uint8List> workspaceReadBinaryFile({
    required String rootPath,
    required String relPath,
  }) async {
    final hit = binaryFiles[relPath];
    if (hit != null) return hit;
    final txt = files[relPath];
    if (txt != null) return Uint8List.fromList(utf8.encode(txt));
    throw StateError('文件不存在：$relPath');
  }

  @override
  Future<String> workspaceImportBasemap({
    required String rootPath,
    String? sourcePath,
    Uint8List? bytes,
    required String targetRelPath,
  }) async {
    final rel = targetRelPath.startsWith('地图/')
        ? targetRelPath
        : '地图/$targetRelPath';
    final mapFile = rel.substring('地图/'.length);
    importedBasemaps.add(rel);
    if (bytes != null) {
      binaryFiles[rel] = bytes;
    } else if (!binaryFiles.containsKey(rel) && !files.containsKey(rel)) {
      files[rel] = _wugangTerrainSvg;
    }
    return jsonEncode(<String, dynamic>{
      'ok': true,
      'path': rel,
      'mapFile': mapFile,
      'kind': mapFile.toLowerCase().endsWith('.svg') ? 'svg' : 'bitmap',
    });
  }

  @override
  Future<String> ideCalibrateBasemapBounds({
    required String payloadJson,
  }) async {
    final p = jsonDecode(payloadJson) as Map<String, dynamic>;
    calibrateCalls.add(p);
    final mode = (p['mode'] ?? '').toString();
    final imgW = (p['imageWidth'] as num).toDouble();
    final imgH = (p['imageHeight'] as num).toDouble();
    const units = <String, double>{'里': 300.0, '丈': 2.0, '步': 1.0};
    double? parseLen(dynamic raw) {
      if (raw is num) return raw.toDouble();
      final t = (raw ?? '').toString().trim();
      final pure = double.tryParse(t);
      if (pure != null) return pure;
      for (final e in units.entries) {
        if (t.endsWith(e.key)) {
          final n = double.tryParse(t.substring(0, t.length - e.key.length).trim());
          if (n != null) return n * e.value;
        }
      }
      return null;
    }

    String fmtLi(double v) {
      final r = double.parse((v / 300.0).toStringAsFixed(2));
      return '${r == r.roundToDouble() ? r.round() : r}里';
    }

    if (mode == 'two_points') {
      final a = p['anchorA'] as Map<String, dynamic>;
      final b = p['anchorB'] as Map<String, dynamic>;
      final ax = (a['px'] as num).toDouble();
      final ay = (a['py'] as num).toDouble();
      final awx = parseLen(a['worldX']) ?? 0.0;
      final awy = parseLen(a['worldY']) ?? 0.0;
      final bx = (b['px'] as num).toDouble();
      final by = (b['py'] as num).toDouble();
      final bwx = parseLen(b['worldX']) ?? 0.0;
      final bwy = parseLen(b['worldY']) ?? 0.0;
      final du = bx - ax;
      final dv = by - ay;
      final pxDist = math.sqrt(du * du + dv * dv);
      if (pxDist < 4) {
        return jsonEncode(<String, dynamic>{
          'ok': false,
          'error': '两锚点像素间距过近',
        });
      }
      final dx = bwx - awx;
      final dy = bwy - awy;
      final wDist = math.sqrt(dx * dx + dy * dy);
      if (wDist <= 0 || dx * du - dy * dv <= 0) {
        return jsonEncode(<String, dynamic>{
          'ok': false,
          'error': '两锚点方向相反或重合',
        });
      }
      final scale = wDist / pxDist;
      final midU = (ax + bx) / 2;
      final midV = (ay + by) / 2;
      final midX = (awx + bwx) / 2;
      final midY = (awy + bwy) / 2;
      final west = midX - midU * scale;
      final east = midX + (imgW - midU) * scale;
      final north = midY + midV * scale;
      final south = midY - (imgH - midV) * scale;
      final errA = math.sqrt(
        math.pow(west + ax * scale - awx, 2) +
            math.pow(north - ay * scale - awy, 2),
      );
      final errB = math.sqrt(
        math.pow(west + bx * scale - bwx, 2) +
            math.pow(north - by * scale - bwy, 2),
      );
      final maxErr = math.max(errA, errB);
      final bounds = <double>[west, south, east, north];
      return jsonEncode(<String, dynamic>{
        'ok': true,
        'mode': 'two_points',
        'boundsBase': bounds,
        'boundsFormatted': bounds.map(fmtLi).toList(),
        'maxErrorBase': maxErr,
        'maxErrorText': '${maxErr.toStringAsFixed(1)} 步',
      });
    }
    if (mode == 'ruler') {
      final a = p['pointA'] as Map<String, dynamic>;
      final b = p['pointB'] as Map<String, dynamic>;
      final dx = (b['px'] as num).toDouble() - (a['px'] as num).toDouble();
      final dy = (b['py'] as num).toDouble() - (a['py'] as num).toDouble();
      final pxDist = math.sqrt(dx * dx + dy * dy);
      final known = parseLen(p['knownDistance'] ?? p['knownDistanceBase']);
      if (pxDist < 4 || known == null || known <= 0) {
        return jsonEncode(<String, dynamic>{'ok': false, 'error': '标尺参数非法'});
      }
      final cx = parseLen(p['centerWorldX']) ?? 0.0;
      final cy = parseLen(p['centerWorldY']) ?? 0.0;
      final scale = known / pxDist;
      final halfW = imgW * scale / 2;
      final halfH = imgH * scale / 2;
      final bounds = <double>[cx - halfW, cy - halfH, cx + halfW, cy + halfH];
      return jsonEncode(<String, dynamic>{
        'ok': true,
        'mode': 'ruler',
        'boundsBase': bounds,
        'boundsFormatted': bounds.map(fmtLi).toList(),
        'maxErrorBase': 0.0,
        'maxErrorText': '0 步',
      });
    }
    return jsonEncode(<String, dynamic>{'ok': false, 'error': '不支持的模式'});
  }

  @override
  Stream<AgentStreamEvent> agentRunTurn(AgentRunRequest request) {
    agentRunCalls++;
    if (onMockAgentMutate != null) {
      onMockAgentMutate!();
      return Stream<AgentStreamEvent>.fromIterable(const <AgentStreamEvent>[
        AgentStreamEvent.toolCallStarted(
          callId: 'c-hot',
          name: 'ygg_map_save_svg_basemap',
        ),
        AgentStreamEvent.toolCallFinished(
          callId: 'c-hot',
          name: 'ygg_map_save_svg_basemap',
          ok: true,
          outputJson: '{"ok":true,"path":"地图/wugang-terrain.svg"}',
        ),
        AgentStreamEvent.turnChangesReady(
          summary: AgentTurnChangeSummary(
            snapshotId: 'snap-hot-1',
            createdAt: '2026-12-20T05:00:00Z',
            userPromptPreview: '重绘底图',
            files: <AgentFileChange>[
              AgentFileChange(
                path: '地图/wugang-terrain.svg',
                kind: AgentFileChangeKind.modified,
                linesAdded: 1,
                linesRemoved: 0,
              ),
            ],
            rolledBack: false,
          ),
        ),
        AgentStreamEvent.done(
          summary: '已重绘底图',
          steps: 1,
          stepLimitReached: false,
        ),
      ]);
    }
    return const Stream<AgentStreamEvent>.empty();
  }

  @override
  Future<String> workspaceOpenLocal({
    required String appDataDir,
    required String rootPath,
  }) async {
    final nodes = <Map<String, dynamic>>[
      for (final path in files.keys)
        <String, dynamic>{
          'path': path,
          'name': path.split('/').last,
          'section': path.startsWith('地图/') ? '地图' : '世界书',
          'is_dir': false,
          'size': files[path]!.length,
          'fingerprint': 'fp-${files[path]!.hashCode}',
        },
      for (final path in binaryFiles.keys)
        <String, dynamic>{
          'path': path,
          'name': path.split('/').last,
          'section': '地图',
          'is_dir': false,
          'size': binaryFiles[path]!.length,
          'fingerprint': 'fp-bin-${binaryFiles[path]!.length}',
        },
    ];
    return jsonEncode(<String, dynamic>{
      'rootPath': rootPath,
      'title': '雾港志',
      'fileCount': nodes.length,
      'nodes': nodes,
      'files': files,
      'fingerprints': <String, String>{
        for (final n in nodes) n['path'] as String: n['fingerprint'] as String,
      },
    });
  }

  @override
  Future<String> workspaceApplyBatch({
    required String rootPath,
    required String writesJson,
    required String deletesJson,
  }) async {
    final writes = Map<String, String>.from(
      (jsonDecode(writesJson) as Map).map(
        (dynamic k, dynamic v) => MapEntry(k.toString(), v.toString()),
      ),
    );
    batchWriteCalls.add(writes);
    files.addAll(writes);
    return jsonEncode(<String, dynamic>{
      'ok': true,
      'written': writes.keys.toList(),
      'deleted': const <String>[],
      'fingerprints': <String, String>{},
    });
  }

  @override
  Future<String> workspacePrepareLocalPlaySession({
    required String appDataDir,
    required String rootPath,
    bool reloadWorldbook = false,
  }) async => jsonEncode(<String, dynamic>{
    'ok': true,
    'worldId': 'w-wugang',
    'fileCount': files.length,
  });

  @override
  Future<String> novelLoadWorkspace({
    required String appDataDir,
    required String worldId,
  }) async => jsonEncode(_buildNovelWorkspacePayload());

  @override
  Future<String> novelSaveChapter({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    String? title,
    String? content,
    String? status,
    String? anchorJson,
  }) async {
    if (anchorJson != null && anchorJson.isNotEmpty) {
      final decoded = jsonDecode(anchorJson) as Map<String, dynamic>;
      novelSaveAnchorCalls.add(decoded);
      if (decoded['location'] != null) {
        activeChapterLocation = decoded['location'].toString();
      }
    }
    return jsonEncode(_buildNovelWorkspacePayload());
  }

  @override
  Future<String> storageLoadWorldSession({
    required String appDataDir,
    required String worldId,
  }) async {
    return jsonEncode(<String, dynamic>{
      'meta': <String, dynamic>{
        'id': worldId,
        'title': '雾港志',
        'subtitle': '港口悬疑',
        'source_type': 'local',
        'active_save_id': 'save-1',
        'current_floor': 1,
        'current_time': '雾纪001年03月05日',
        'current_location': playLocation,
        'worldline': '主线',
        'pending_growth_count': 0,
      },
      'save': <String, dynamic>{
        'floors': <Map<String, dynamic>>[
          <String, dynamic>{
            'floor': 0,
            'input': '',
            'narration': '海雾自港湾漫上陡坡，上城巷口铜钟轻响，林见微正站在青石台阶旁等候消息。',
            'timestamp': '2026-12-14T00:00:00Z',
          },
        ],
        'growth_inbox': const <dynamic>[],
        'state': const <String, dynamic>{},
      },
      'saves': <Map<String, dynamic>>[
        <String, dynamic>{
          'id': 'save-1',
          'name': '主存档',
          'current_floor': 1,
          'updated_at': '2026-12-14T00:00:00Z',
        },
      ],
    });
  }

  @override
  Future<String> storageInspectWorldGraph({
    required String appDataDir,
    required String worldId,
  }) async {
    return jsonEncode(<String, dynamic>{
      'ok': true,
      'currentTime': '雾纪001年03月05日',
      'currentLocation': <String, dynamic>{'地点': playLocation, '场景': '巷口'},
      'currentLocationChain': <String>['北湾', '雾港', playLocation],
      'receipt': '',
      'worldline': '主线',
      'worldlines': const <dynamic>[],
      'openingPlans': const <dynamic>[],
      'events': const <dynamic>[],
      'edges': const <dynamic>[],
      'characters': const <dynamic>[],
      'locations': const <dynamic>[],
      'factions': const <dynamic>[],
      'equipments': const <dynamic>[],
      'worldTexts': const <dynamic>[],
      'worldVariables': const <String, dynamic>{},
      'storyFlags': const <String, dynamic>{},
      'dynamicHooks': const <dynamic>[],
      'recentEvents': const <dynamic>[],
      'cast': <Map<String, dynamic>>[
        for (final id in playPresentIds)
          <String, dynamic>{
            'id': id,
            'displayName': id,
            'isPlayer': false,
            'present': true,
            'alive': '存活',
            'location': playLocation,
            'variables': const <String, dynamic>{},
          },
      ],
    });
  }

  @override
  Future<String> storagePrepareTurnContext({
    required String appDataDir,
    required String worldId,
    required String input,
  }) async {
    turnPrepareCount++;
    return '{}';
  }

  @override
  Stream<LlmStreamEvent> llmStreamChat(LlmStreamRequest request) {
    llmSendCount++;
    return const Stream<LlmStreamEvent>.empty();
  }

  @override
  Future<AppSettings> storageLoadSettings(String appDataDir) async =>
      defaultAppSettings();

  @override
  Future<void> storageSaveSettings({
    required String appDataDir,
    required AppSettings settings,
  }) async {}

  @override
  Future<List<WorldMeta>> storageListWorlds(String appDataDir) async =>
      const <WorldMeta>[];

  @override
  Future<bool> llmCancelStream(String requestId) async => true;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

IdeWorkspaceSnapshot _makeSnapshot(Map<String, String> files) {
  return IdeWorkspaceSnapshot(
    rootPath: '/tmp/wugang-map-test',
    title: '雾港志',
    fileCount: files.length,
    nodes: files.entries
        .map(
          (MapEntry<String, String> e) => IdeFileNode(
            path: e.key,
            name: e.key.split('/').last,
            section: e.key.startsWith('世界书/') ? '世界书' : e.key,
            isDir: false,
            size: e.value.length,
            fingerprint: 'fp:${e.value.length}',
          ),
        )
        .toList(),
    files: Map<String, String>.from(files),
    fingerprints: const <String, String>{},
    recentProjects: const <RecentLocalProject>[],
  );
}

void main() {
  testWidgets(
    'YG-MAP-03A v4：5 已定位（极端偏斜）+ 28 未定位 + 语义色 SVG 底图的主区尺度锚定、多行网格、聚焦、8.0× 缩放与 2× 截图实证',
    (WidgetTester tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(1360, 860);
      addTearDown(tester.view.reset);
      await _loadCaptureFonts(tester);

      const positionedSpecs = <({
        String id,
        String type,
        List<double> offset,
        List<String> rawCoord,
      })>[
        (
          id: '涿县',
          type: '县城',
          offset: <double>[360000, 246000, 0],
          rawCoord: <String>['1200里', '820里'],
        ),
        (
          id: '幽州',
          type: '州治',
          offset: <double>[396000, 264000, 0],
          rawCoord: <String>['1320里', '880里'],
        ),
        (
          id: '广宗',
          type: '城池',
          offset: <double>[324000, 192000, 0],
          rawCoord: <String>['1080里', '640里'],
        ),
        (
          id: '洛阳',
          type: '都城',
          offset: <double>[234000, 108000, 0],
          rawCoord: <String>['780里', '360里'],
        ),
        (
          id: '西凉',
          type: '边郡',
          offset: <double>[-72000, 198000, 0],
          rawCoord: <String>['-240里', '660里'],
        ),
      ];

      const unpositionedNames = <String>[
        '青州',
        '徐州',
        '兖州',
        '豫州',
        '荆州',
        '益州',
        '扬州',
        '交州',
        '并州',
        '凉州',
        '颍川',
        '南阳',
        '陈留',
        '下邳',
        '虎牢关',
        '汜水关',
        '长社城',
        '巨鹿郡',
        '平原县',
        '安喜县',
        '大兴山',
        '桃园庄',
        '张飞庄园',
        '东都官署',
        '北邙山麓',
        '宛城南门',
        '博望坡口',
        '白马津渡',
      ];
      expect(unpositionedNames.length, 28);

      final dynamicOffsets = <String, List<double>>{
        for (final spec in positionedSpecs) spec.id: List<double>.from(spec.offset),
      };

      const basemapBounds = <double>[-120000, -90000, 480000, 330000];
      final rootBasemapJson = <String, dynamic>{
        'file': 'tianxia-terrain.svg',
        'rawBounds': const <String>['-400里', '-300里', '1600里', '1100里'],
        'boundsBase': basemapBounds,
        'valid': true,
      };

      IdeWorldMapModel buildManyUnpositionedMap() {
        final nodes = <Map<String, dynamic>>[
          for (final spec in positionedSpecs)
            <String, dynamic>{
              'id': spec.id,
              'name': spec.id,
              'type': spec.type,
              'parentId': null,
              'childrenIds': const <String>[],
              'ancestors': const <String>[],
              'depth': 0,
              'spaceId': '__world__',
              'independent': false,
              'positioned': true,
              'offset': dynamicOffsets[spec.id],
              'globalCoord': dynamicOffsets[spec.id],
              'origin': const <double>[0, 0, 0],
              'zLevel': dynamicOffsets[spec.id]![2],
              'rawCoord': spec.rawCoord,
              'summary': '${spec.id}要地',
              'file': '世界书/地点/${spec.id}/${spec.id}.txt',
              'line': 1,
              'directEvents': const <Map<String, dynamic>>[],
            },
          for (final name in unpositionedNames)
            <String, dynamic>{
              'id': name,
              'name': name,
              'type': '地点',
              'parentId': null,
              'childrenIds': const <String>[],
              'ancestors': const <String>[],
              'depth': 0,
              'spaceId': '__world__',
              'independent': false,
              'positioned': false,
              'offset': null,
              'globalCoord': null,
              'origin': const <double>[0, 0, 0],
              'zLevel': 0.0,
              'rawCoord': null,
              'summary': '$name风物',
              'file': '世界书/地点/$name/$name.txt',
              'line': 1,
              'directEvents': const <Map<String, dynamic>>[],
            },
        ];

        final allIds = <String>[
          for (final s in positionedSpecs) s.id,
          ...unpositionedNames,
        ];

        return IdeWorldMapModel.fromJson(<String, dynamic>{
          'hasSpatialConfig': true,
          'hasAnySpatialFields': true,
          'rootBasemap': rootBasemapJson,
          'spatial': <String, dynamic>{
            'baseUnit': '步',
            'units': const <String, double>{'步': 1, '里': 300},
            'timeBase': '时辰',
            'speeds': const <String, String>{
              '步行': '10里/时辰',
              '骑行': '30里/时辰',
            },
            'defaultSpeed': '步行',
            'terrains': const <String, double>{'官道': 1.0, '山路': 1.5},
          },
          'spaces': <Map<String, dynamic>>[
            <String, dynamic>{
              'id': '__world__',
              'name': '天下',
              'isRoot': true,
              'nodeCount': allIds.length,
              'rootNodeIds': allIds,
            },
          ],
          'nodes': nodes,
          'edges': const <Map<String, dynamic>>[
            <String, dynamic>{
              'from': '涿县',
              'to': '幽州',
              'terrain': '官道',
              'bidirectional': true,
              'crossSpace': false,
              'physicalDistanceText': '134里',
            },
            <String, dynamic>{
              'from': '涿县',
              'to': '广宗',
              'terrain': '官道',
              'bidirectional': true,
              'crossSpace': false,
              'physicalDistanceText': '216里',
            },
            <String, dynamic>{
              'from': '广宗',
              'to': '洛阳',
              'terrain': '官道',
              'bidirectional': true,
              'crossSpace': false,
              'physicalDistanceText': '410里',
            },
            <String, dynamic>{
              'from': '洛阳',
              'to': '西凉',
              'terrain': '官道',
              'bidirectional': true,
              'crossSpace': false,
              'physicalDistanceText': '1063里',
            },
          ],
          'characters': const <Map<String, dynamic>>[],
          'timelinePoints': const <Map<String, dynamic>>[],
        });
      }

      // ① 纯布局引擎验证：主区尺度锚定、多行网格参数、确定性、withoutExpandDelta / scaledBy 守恒
      final initialMap = buildManyUnpositionedMap();
      final layoutA = computeWorldMapLayerLayout(
        worldMap: initialMap,
        visibleNodes: initialMap.nodes,
        parentNode: null,
        activeBasemap: initialMap.rootBasemap,
      );
      final layoutB = computeWorldMapLayerLayout(
        worldMap: initialMap,
        visibleNodes: initialMap.nodes,
        parentNode: null,
        activeBasemap: initialMap.rootBasemap,
      );
      expect(layoutA.primaryFocusRect, isNotNull);
      expect(layoutA.scaledBy(300.0).primaryFocusRect, layoutA.primaryFocusRect);
      expect(layoutA.withoutExpandDelta().primaryFocusRect, layoutA.primaryFocusRect);

      final basemapTopLeft = layoutA.worldToCanvas(
        Offset(basemapBounds[0], basemapBounds[3]),
      );
      final basemapBottomRight = layoutA.worldToCanvas(
        Offset(basemapBounds[2], basemapBounds[1]),
      );
      final basemapCanvasRect = Rect.fromPoints(
        basemapTopLeft,
        basemapBottomRight,
      );
      expect(
        math.max(basemapCanvasRect.width, basemapCanvasRect.height),
        greaterThanOrEqualTo(760.0),
      );
      expect(basemapCanvasRect.width, closeTo(920.0, 1e-6));

      final unposCanvasPoints = <Offset>[];
      for (final name in unpositionedNames) {
        final pA = layoutA.placements[name]!;
        final pB = layoutB.placements[name]!;
        expect(pA.isAutoLayout, isTrue);
        expect(pA.worldPos, pB.worldPos);
        final canvasPt = layoutA.worldToCanvas(pA.worldPos);
        expect(canvasPt.dy, greaterThan(basemapCanvasRect.bottom + 40.0));
        unposCanvasPoints.add(canvasPt);
      }

      final uniqueXs = unposCanvasPoints
          .map((p) => (p.dx * 10).round() / 10.0)
          .toSet()
          .toList()
        ..sort();
      final uniqueYs = unposCanvasPoints
          .map((p) => (p.dy * 10).round() / 10.0)
          .toSet()
          .toList()
        ..sort();
      expect(uniqueXs.length, inInclusiveRange(4, 8));
      expect(uniqueYs.length, greaterThanOrEqualTo(4));
      for (var i = 1; i < uniqueXs.length; i++) {
        expect(uniqueXs[i] - uniqueXs[i - 1], greaterThanOrEqualTo(128.0));
      }
      for (var i = 1; i < uniqueYs.length; i++) {
        expect(uniqueYs[i] - uniqueYs[i - 1], greaterThanOrEqualTo(72.0));
      }

      // ② 暗色主题渲染：初始 _fitCanvas 聚焦底图主区（居中且占屏宽 >= 40%）+ 2× 暗色截图
      final files = <String, String>{
        '世界书/设定/空间.yaml': '基准单位: 步\n',
        '地图/tianxia-terrain.svg': _tianxiaSemanticSvg,
        for (final spec in positionedSpecs)
          '世界书/地点/${spec.id}/${spec.id}.txt': '地点ID: ${spec.id}\n',
      };
      final gateway = _WorldMapTestGateway(
        files: files,
        rootBasemap: rootBasemapJson,
      );

      var currentMap = initialMap;
      late StateSetter hostSetState;

      Future<void> pumpFixture(ThemeMode mode) async {
        await tester.pumpWidget(
          _wrapMapApp(
            themeMode: mode,
            child: Scaffold(
              body: StatefulBuilder(
                builder: (BuildContext context, StateSetter setState) {
                  hostSetState = setState;
                  return IdeWorldMapView(
                    key: ValueKey<ThemeMode>(mode),
                    worldMap: currentMap,
                    gateway: gateway,
                    filesProvider: () => files,
                    initialShowDetails: false,
                    onOpenSource: (_, _) {},
                    onSaveSpatialFiles: (Map<String, String> updated) async {
                      files.addAll(updated);
                      final last = gateway.spatialUpdateCalls.lastWhere(
                        (c) => c['action'] == 'setCoord',
                      );
                      final id = last['locationId'].toString();
                      final off = (last['offset'] as List<dynamic>)
                          .map((dynamic e) => (e as num).toDouble())
                          .toList();
                      dynamicOffsets[id] = <double>[
                        off[0],
                        off[1],
                        off.length >= 3 ? off[2] : 0.0,
                      ];
                      hostSetState(() {
                        currentMap = buildManyUnpositionedMap();
                      });
                    },
                  );
                },
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
      }

      await pumpFixture(ThemeMode.dark);

      final viewerFinder = find.byKey(const Key('ide-map-interactive-viewer'));
      final viewerRect = tester.getRect(viewerFinder);
      final ctrlDark = tester
          .widget<InteractiveViewer>(viewerFinder)
          .transformationController!;
      final initScale = ctrlDark.value.storage[0];
      final initTx = ctrlDark.value.storage[12];
      final initTy = ctrlDark.value.storage[13];
      final screenBasemapRectDark = Rect.fromLTRB(
        viewerRect.left + basemapCanvasRect.left * initScale + initTx,
        viewerRect.top + basemapCanvasRect.top * initScale + initTy,
        viewerRect.left + basemapCanvasRect.right * initScale + initTx,
        viewerRect.top + basemapCanvasRect.bottom * initScale + initTy,
      );
      expect(
        screenBasemapRectDark.width,
        greaterThanOrEqualTo(viewerRect.width * 0.40),
      );
      expect(
        (screenBasemapRectDark.center - viewerRect.center).distance,
        lessThan(60.0),
      );

      await _captureScreenshot(
        tester,
        '01-basemap-with-many-unpositioned-dark-2x.png',
      );

      // ③ 连续放大至上限 8.0×（显示 800%）
      final zoomInBtn = find.byKey(const Key('ide-map-zoom-in'));
      for (var i = 0; i < 14; i++) {
        await tester.tap(zoomInBtn);
      }
      await tester.pumpAndSettle();
      expect(ctrlDark.value.storage[0], closeTo(8.0, 1e-6));
      expect(
        tester.widget<Text>(find.byKey(const Key('ide-map-zoom-pct'))).data,
        '800%',
      );

      // ④ 复位并同层拖拽任一节点：保持 basePxPerWorldUnit 锁定且未拖节点 0 像素跳动
      await tester.tap(find.byKey(const Key('ide-map-zoom-fit')));
      await tester.pumpAndSettle();
      final paintFinder = find.byKey(const Key('ide-map-canvas-paint'));
      final ppuBefore =
          (tester.widget<CustomPaint>(paintFinder).painter!
                  as WorldMapCanvasPainter)
              .layout
              .basePxPerWorldUnit;
      final youzhouBefore = tester.getCenter(
        find.byKey(const Key('ide-map-node-marker-幽州')),
      );
      final qingzhouBefore = tester.getCenter(
        find.byKey(const Key('ide-map-node-marker-青州')),
      );

      await tester.tap(find.byKey(const Key('ide-map-edit-toggle')));
      await tester.pumpAndSettle();
      await tester.drag(
        find.byKey(const Key('ide-map-node-marker-广宗')),
        const Offset(28, -18),
      );
      await tester.pumpAndSettle();

      final ppuAfter =
          (tester.widget<CustomPaint>(paintFinder).painter!
                  as WorldMapCanvasPainter)
              .layout
              .basePxPerWorldUnit;
      expect(ppuAfter, closeTo(ppuBefore, 1e-6));
      expect(
        (tester.getCenter(find.byKey(const Key('ide-map-node-marker-幽州'))) -
                youzhouBefore)
            .distance,
        lessThan(0.5),
      );
      expect(
        (tester.getCenter(find.byKey(const Key('ide-map-node-marker-青州'))) -
                qingzhouBefore)
            .distance,
        lessThan(0.5),
      );

      // ⑤ 暖纸亮色主题缩出全貌：展示底图与下方 4–8 列未定位多行网格，全部节点矩形 0 重叠
      currentMap = initialMap;
      await pumpFixture(ThemeMode.light);

      final ctrlLight = tester
          .widget<InteractiveViewer>(viewerFinder)
          .transformationController!;
      final vpLight = tester.getRect(viewerFinder);
      final contentTopLeft = Offset(
        math.min(basemapCanvasRect.left, uniqueXs.first - 60.0),
        basemapCanvasRect.top - 36.0,
      );
      final contentBottomRight = Offset(
        math.max(basemapCanvasRect.right, uniqueXs.last + 60.0),
        uniqueYs.last + 44.0,
      );
      final contentRect = Rect.fromPoints(contentTopLeft, contentBottomRight);
      final overviewScale = math.min(
        (vpLight.width - 64.0) / contentRect.width,
        (vpLight.height - 64.0) / contentRect.height,
      );
      ctrlLight.value = Matrix4.identity()
        ..storage[0] = overviewScale
        ..storage[5] = overviewScale
        ..storage[10] = overviewScale
        ..storage[12] = vpLight.width / 2 - contentRect.center.dx * overviewScale
        ..storage[13] = vpLight.height / 2 - contentRect.center.dy * overviewScale;
      await tester.pumpAndSettle();

      final screenBasemapBottomLight =
          vpLight.top +
          basemapCanvasRect.bottom * overviewScale +
          ctrlLight.value.storage[13];
      final nodeRects = <String, Rect>{
        for (final name in unpositionedNames)
          name: tester.getRect(find.byKey(Key('ide-map-node-$name'))),
      };
      for (final entry in nodeRects.entries) {
        expect(
          entry.value.top,
          greaterThan(screenBasemapBottomLight),
          reason: '未定位节点 ${entry.key} 须位于底图南缘下方',
        );
      }
      for (var i = 0; i < unpositionedNames.length; i++) {
        for (var j = i + 1; j < unpositionedNames.length; j++) {
          final a = unpositionedNames[i];
          final b = unpositionedNames[j];
          expect(
            nodeRects[a]!.overlaps(nodeRects[b]!),
            isFalse,
            reason: '未定位节点 $a 与 $b 矩形不应重叠',
          );
        }
      }

      await _captureScreenshot(
        tester,
        '02-basemap-zoom-and-grid-light-2x.png',
      );
    },
  );

  testWidgets('YG-MAP-03A v3：顶栏时间切换与 2× 悬浮滑块实证', (tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1360, 860);
    addTearDown(tester.view.reset);
    await _loadCaptureFonts(tester);

    final files = <String, String>{'地图/wugang-terrain.svg': _wugangTerrainSvg};
    final mapJson = _buildPositionedWorldMapJson(
      rootBasemap: <String, dynamic>{
        'file': 'wugang-terrain.svg',
        'rawBounds': const <String>['-2里', '-2里', '8里', '4里'],
        'boundsBase': const <double>[-600, -600, 2400, 1200],
        'valid': true,
      },
    );
    final map = IdeWorldMapModel.fromJson(mapJson);
    final gateway = _WorldMapTestGateway(files: files);
    final toggle = find.byKey(const Key('ide-map-timeline-toggle'));
    final all = find.byKey(const Key('ide-map-timeline-all-btn'));
    final filter = find.byKey(const Key('ide-map-timeline-filter-btn'));
    final floating = find.byKey(const Key('ide-map-timeline-floating-bar'));
    final slider = find.byKey(const Key('ide-map-timeline-slider'));
    final label = find.byKey(const Key('ide-map-timeline-label'));
    final scale = find.byType(WorldMapScaleBarWidget);
    final canvas = find.byKey(const Key('ide-map-interactive-viewer'));

    Future<void> pumpMap(
      ThemeMode theme,
      IdeWorldMapModel worldMap, {
      String? parentId,
    }) async {
      await tester.pumpWidget(
        _wrapMapApp(
          themeMode: theme,
          child: Scaffold(
            body: IdeWorldMapView(
              key: ValueKey(parentId),
              worldMap: worldMap,
              initialParentId: parentId,
              initialShowDetails: false,
              gateway: gateway,
              filesProvider: () => files,
              onOpenSource: (_, _) {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
    }

    await pumpMap(ThemeMode.light, map);
    final toolbar = find.byKey(const Key('ide-map-toolbar'));
    for (final size in const <Size>[
      Size(1360, 860),
      Size(960, 800),
      Size(580, 720),
      Size(420, 720),
    ]) {
      tester.view.physicalSize = size;
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull, reason: '$size');
      expect(find.descendant(of: toolbar, matching: toggle), findsOneWidget);
      expect(
        find.descendant(of: all.hitTestable(), matching: find.text('全部')),
        findsOneWidget,
      );
      expect(
        find.descendant(of: filter.hitTestable(), matching: find.text('按时间')),
        findsOneWidget,
      );
      expect(
        tester.getRect(filter).right,
        lessThan(
          tester.getRect(find.byKey(const Key('ide-map-zoom-fit'))).left,
        ),
      );
      expect(find.byKey(const Key('ide-map-timeline-bar')), findsNothing);
      expect(floating, findsNothing);
      expect(tester.getRect(canvas).bottom, size.height);
      if (size.width == 1360) {
        await _captureScreenshot(tester, '01-map-toolbar-all-mode-2x.png');
      }
    }

    tester.view.physicalSize = const Size(1360, 860);
    await pumpMap(ThemeMode.dark, map);

    int countFor(String id) {
      final badge = find.descendant(
        of: find.byKey(Key('ide-map-node-badge-$id')),
        matching: find.byType(Text),
      );
      return int.parse(tester.widget<Text>(badge).data!);
    }

    final allCount = countFor('上城');
    await tester.tap(filter);
    await tester.pumpAndSettle();
    expect(tester.widget<Text>(label).data, contains('雾纪001年03月12日'));
    final initialCount = countFor('上城');
    final sliderRect = tester.getRect(slider);
    await tester.dragFrom(
      Offset(sliderRect.right - 14, sliderRect.center.dy),
      Offset(28 - sliderRect.width, 0),
    );
    await tester.pumpAndSettle();
    expect(tester.widget<Text>(label).data, contains('雾纪001年03月01日'));
    expect(countFor('上城'), lessThan(initialCount));

    final wideBar = tester.getRect(floating);
    expect(wideBar.width, lessThanOrEqualTo(460));
    expect(wideBar.right, 1360 - 12);
    expect(wideBar.bottom, 860 - 12);
    expect(wideBar.overlaps(tester.getRect(scale)), isFalse);
    await _captureScreenshot(tester, '02-map-timeline-floating-dark-2x.png');

    tester.view.physicalSize = const Size(460, 720);
    await pumpMap(ThemeMode.light, map);
    await tester.tap(find.byKey(const Key('ide-map-zoom-fit')));
    await tester.pumpAndSettle();
    final narrowBar = tester.getRect(floating);
    expect(narrowBar.left, 12);
    expect(narrowBar.right, 460 - 12);
    expect(narrowBar.bottom, 720 - 52);
    expect(narrowBar.overlaps(tester.getRect(scale)), isFalse);
    await _captureScreenshot(tester, '03-map-timeline-floating-narrow-2x.png');

    await tester.tap(all);
    await tester.pumpAndSettle();
    expect(floating, findsNothing);
    expect(countFor('上城'), allCount);

    final points = mapJson['timelinePoints'] as List<Map<String, dynamic>>;
    await pumpMap(
      ThemeMode.light,
      IdeWorldMapModel.fromJson({
        ...mapJson,
        'timelinePoints': points.take(1).toList(),
      }),
    );
    await tester.tap(filter);
    await tester.pumpAndSettle();
    expect(floating, findsOneWidget);
    expect(label, findsOneWidget);
    expect(slider, findsNothing);
    await pumpMap(
      ThemeMode.light,
      IdeWorldMapModel.fromJson({...mapJson, 'timelinePoints': <dynamic>[]}),
    );
    expect(toggle, findsNothing);
    expect(floating, findsNothing);

    tester.view.physicalSize = const Size(420, 720);
    await pumpMap(ThemeMode.light, map, parentId: '商会馆');
    expect(
      find.byKey(const Key('ide-map-floor-dropdown')).hitTestable(),
      findsOneWidget,
    );
    expect(find.byKey(const Key('ide-map-back-parent-btn')), findsOneWidget);
    expect(filter.hitTestable(), findsOneWidget);
  });

  test('无坐标旧世界书确定性自动排布、动态 1/2/5 比例尺与深层人物事件向上聚合纯逻辑实证', () {
    final legacyMap = _buildVisualsModel(
      includeSpatialConfig: false,
      positioned: false,
    ).worldMap;
    final layerNodes = legacyMap.nodes
        .where((n) => n.spaceId == '__world__' && n.parentId == null)
        .toList();

    // 1. 两次运行自动排布结果 100% 确定一致
    final layout1 = computeWorldMapLayerLayout(
      worldMap: legacyMap,
      visibleNodes: layerNodes,
      parentNode: null,
    );
    final layout2 = computeWorldMapLayerLayout(
      worldMap: legacyMap,
      visibleNodes: layerNodes,
      parentNode: null,
    );
    for (final node in layerNodes) {
      final p1 = layout1.placements[node.id]!;
      final p2 = layout2.placements[node.id]!;
      expect(p1.isAutoLayout, isTrue);
      expect(p1.worldPos.dx, equals(p2.worldPos.dx));
      expect(p1.worldPos.dy, equals(p2.worldPos.dy));
      expect(p1.worldPos.dx.isFinite, isTrue);
      expect(p1.worldPos.dy.isFinite, isTrue);
    }

    // 2. 动态比例尺遵循 1/2/5 × 10^n 且随缩放倍数联动
    final s1 = computeNiceScaleBar(
      pixelsPerBaseUnit: 0.5,
      spatial: _buildVisualsModel().worldMap.spatial,
    );
    final s2 = computeNiceScaleBar(
      pixelsPerBaseUnit: 1.0,
      spatial: _buildVisualsModel().worldMap.spatial,
    );
    expect(s1.hasSpatialUnit, isTrue);
    expect(s2.hasSpatialUnit, isTrue);
    expect(s1.numericValue, isNotEmpty);
    expect(s2.numericValue, isNotEmpty);
    expect(
      s1.numericValue != s2.numericValue || s1.unitName != s2.unitName,
      isTrue,
    );

    // 3. 2 层以上深层子节点（上城 -> 商会馆 -> 议事阁）人物与事件向上聚合 + 纪年时间过滤
    final posMap = _buildVisualsModel().worldMap;
    final visibleRootNodes = posMap.nodes
        .where((n) => n.spaceId == '__world__' && n.parentId == null)
        .toList();
    final aggAll = computeWorldMapAggregations(
      worldMap: posMap,
      visibleNodes: visibleRootNodes,
      activeTimeOrder: null,
    );
    final shangchengAll = aggAll['上城']!;
    expect(
      shangchengAll.directCharacters.map((c) => c.character.id),
      contains('林见微'),
    );
    expect(
      shangchengAll.subCharacters.map((c) => c.character.id),
      contains('周掌柜'),
    );
    expect(shangchengAll.subEvents.map((e) => e.event.id), contains('商会密约'));

    final aggT0 = computeWorldMapAggregations(
      worldMap: posMap,
      visibleNodes: visibleRootNodes,
      activeTimeOrder: 0,
    );
    // t=0 时林见微尚在码头区、商会密约尚未发生，上城仅聚合议事阁的周掌柜
    expect(aggT0['上城']!.directCharacters, isEmpty);
    expect(aggT0['上城']!.subEvents, isEmpty);
    expect(
      aggT0['码头区']!.directCharacters.map((c) => c.character.id),
      contains('林见微'),
    );
    expect(aggT0['码头区']!.hasExactTimeEvent, isTrue);
  });

  testWidgets('左侧「世界」抽屉 6 大入口与命令面板打开地图、分屏渲染与暖纸亮色截图实证', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1360, 860);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);
    await _loadCaptureFonts(tester);

    final files = <String, String>{
      '世界书/设定/空间.yaml': '基准单位: 步\n',
      '世界书/地点/雾港/上城/上城.txt': '地点ID: 上城\n坐标: [0里, 2里]\n',
      '世界书/地点/雾港/码头区/码头区.txt': '地点ID: 码头区\n坐标: [3里, 0里]\n',
      '世界书/地点/雾港/灯塔/灯塔.txt': '地点ID: 灯塔\n坐标: [6里, 2里]\n',
    };
    final gateway = _WorldMapTestGateway(files: files);

    await tester.pumpWidget(
      _wrapMapApp(
        child: IdeShellPage(
          gateway: gateway,
          appDataDir: '/tmp/app',
          settings: defaultAppSettings(),
          onSettingsUpdated: (_) {},
          themeMode: ThemeMode.light,
          onToggleTheme: () {},
          initialSnapshot: _makeSnapshot(files),
          initialVisuals: _buildVisualsModel(),
          initialSidebarExpanded: true,
          initialSidebarSection: WorkbenchSidebarSection.world,
          initialOpenVisualTab: IdeVisualTab.worldTree,
          enableExternalPolling: false,
        ),
      ),
    );
    await tester.pumpAndSettle();

    // 确认左侧「世界」抽屉渲染全部 6 项入口含「地图」
    expect(find.byKey(const Key('wb-world-item-worldTree')), findsOneWidget);
    expect(find.byKey(const Key('wb-world-item-worldMap')), findsOneWidget);
    expect(find.byKey(const Key('wb-world-split-worldMap')), findsOneWidget);

    // 单击打开「地图」
    await tester.tap(find.byKey(const Key('wb-world-item-worldMap')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-vis-world-map')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-compass')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-scale-bar')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-node-上城')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-node-码头区')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-node-灯塔')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-exit-雾境裂隙')), findsOneWidget);

    // 点击缩放按钮验证比例尺实时响应
    final scaleBefore = tester
        .widget<Text>(find.byKey(const Key('ide-map-scale-bar-label')))
        .data;
    await tester.tap(find.byKey(const Key('ide-map-zoom-in')));
    await tester.tap(find.byKey(const Key('ide-map-zoom-in')));
    await tester.tap(find.byKey(const Key('ide-map-zoom-in')));
    await tester.pumpAndSettle();
    final scaleAfter = tester
        .widget<Text>(find.byKey(const Key('ide-map-scale-bar-label')))
        .data;
    expect(scaleBefore, isNotNull);
    expect(scaleAfter, isNotNull);
    await tester.tap(find.byKey(const Key('ide-map-zoom-fit')));
    await tester.pumpAndSettle();

    // 截图 1：暖纸亮色有坐标世界书地图全景
    await _captureScreenshot(tester, '01-light-positioned-map-2x.png');

    // 验证命令面板包含地图入口
    await tester.tap(find.byKey(const Key('ide-command-palette-trigger')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, '地图');
    await tester.pumpAndSettle();
    expect(find.text('打开地图'), findsOneWidget);
    await tester.tap(find.text('打开地图'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-vis-world-map')), findsOneWidget);

    // 验证向右分屏打开地图（原窗格与右侧分屏均展示地图视图）
    await tester.tap(find.byKey(const Key('wb-world-split-worldMap')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-vis-world-map')), findsNWidgets(2));
  });

  testWidgets('逐层下钻、面包屑回退、独立空间切换、跨层出口锚点跳转与时间轴筛选交互实证', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1280, 820);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);

    final files = <String, String>{};
    final gateway = _WorldMapTestGateway(files: files);

    await tester.pumpWidget(
      _wrapMapApp(
        child: Scaffold(
          body: IdeWorldMapView(
            worldMap: _buildVisualsModel().worldMap,
            gateway: gateway,
            filesProvider: () => files,
            onOpenSource: (_, _) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // 1. 选中「上城」并点击「进入下层」下钻到「商会馆」
    await tester.tap(find.byKey(const Key('ide-map-node-上城')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('ide-map-enter-sublevel-btn')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-map-node-商会馆')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-crumb-上城')), findsOneWidget);

    // 2. 点击面包屑回退到根层
    await tester.tap(find.byKey(const Key('ide-map-crumb-root')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-map-node-灯塔')), findsOneWidget);

    // 3. 点击跨空间出口锚点「雾境裂隙」直达目标独立空间并选中，独立空间根层不出现无效返回按钮
    await tester.tap(find.byKey(const Key('ide-map-exit-雾境裂隙')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-map-node-潮音回廊')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-back-parent-btn')), findsNothing);

    // 4. 通过独立空间下拉菜单切回默认「世界」空间
    await tester.tap(find.byKey(const Key('ide-map-space-dropdown')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('ide-map-space-opt-__world__')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-map-node-上城')), findsOneWidget);

    // 5. 开启底部时间滑块并验证当前刻度与拖动筛选
    await tester.tap(find.byKey(const Key('ide-map-timeline-filter-btn')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-map-timeline-slider')), findsOneWidget);
    final initialLabel = tester
        .widget<Text>(find.byKey(const Key('ide-map-timeline-label')))
        .data;
    expect(initialLabel, contains('雾纪001年03月'));
    // 拖到滑块最左端切换至最早时间点
    final sliderBox = tester.getRect(
      find.byKey(const Key('ide-map-timeline-slider')),
    );
    await tester.tapAt(Offset(sliderBox.left + 8, sliderBox.center.dy));
    await tester.pumpAndSettle();
    expect(
      tester.widget<Text>(find.byKey(const Key('ide-map-timeline-label'))).data,
      contains('雾纪001年03月01日'),
    );
  });

  testWidgets('多 z 轴楼层切换条自动显现、两点测距对比与深炭暗色截图实证', (WidgetTester tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1360, 860);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);
    await _loadCaptureFonts(tester);

    final files = <String, String>{};
    final gateway = _WorldMapTestGateway(files: files);

    await tester.pumpWidget(
      _wrapMapApp(
        themeMode: ThemeMode.dark,
        child: Scaffold(
          body: IdeWorldMapView(
            worldMap: _buildVisualsModel().worldMap,
            gateway: gateway,
            filesProvider: () => files,
            onOpenSource: (_, _) {},
            initialParentId: '商会馆',
            initialSelectedNodeId: '称货厅',
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // 商会馆下存在 z=0 (称货厅) 与 z=4 (议事阁) >=2 个 z 层 -> 楼层切换下拉自动显现
    expect(find.byKey(const Key('ide-map-floor-dropdown')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-node-称货厅')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-node-议事阁')), findsOneWidget);

    // 切换至 z=4.0000 楼层，确认非当前楼层节点（称货厅）淡化
    await tester.tap(find.byKey(const Key('ide-map-floor-dropdown')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('ide-map-floor-opt-4.0000')));
    await tester.pumpAndSettle();

    final offFloorOpacity = tester.widget<Opacity>(
      find
          .ancestor(
            of: find.byKey(const Key('ide-map-node-称货厅')),
            matching: find.byType(Opacity),
          )
          .first,
    );
    final onFloorOpacity = tester.widget<Opacity>(
      find
          .ancestor(
            of: find.byKey(const Key('ide-map-node-议事阁')),
            matching: find.byType(Opacity),
          )
          .first,
    );
    expect(offFloorOpacity.opacity, lessThan(0.5));
    expect(onFloorOpacity.opacity, equals(1.0));

    // 开启两点测距，依次点选 称货厅 与 议事阁，触发 ideQuerySpatialDistance 与切片刷新并显示直线 vs 通道对比卡
    await tester.tap(find.byKey(const Key('ide-map-measure-toggle')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('ide-map-node-称货厅')));
    await tester.pumpAndSettle();
    expect(gateway.sliceCalls.last, equals('称货厅'));
    expect(find.byKey(const Key('ide-map-slice-box')), findsOneWidget);

    await tester.tap(find.byKey(const Key('ide-map-node-议事阁')));
    await tester.pumpAndSettle();

    expect(gateway.distanceCalls, hasLength(1));
    expect(gateway.sliceCalls.last, equals('议事阁'));
    expect(find.byKey(const Key('ide-map-measure-card')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-slice-box')), findsOneWidget);
    expect(find.text('暂无周边地点信息'), findsNothing);
    expect(find.textContaining('15 步'), findsWidgets);
    expect(find.textContaining('高 2 丈'), findsWidgets);

    // 截图 2：深炭暗色楼层切换 + 两点测距对比态
    await _captureScreenshot(tester, '02-dark-floor-measure-2x.png');
  });

  testWidgets('无坐标旧世界书拖拽触发预设弹窗双分支（初始化预设 / 仅纯数字坐标）与有配置直接写回实证', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1280, 820);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);
    await _loadCaptureFonts(tester);

    // 分支 A：无 设定/空间.yaml -> 拖拽后弹出预设对话框，选古风预设写回 设定/空间.yaml + 地点坐标
    final legacyFilesA = <String, String>{
      '世界书/地点/雾港/灯塔/灯塔.txt': '地点ID: 灯塔\n类型: 地标\n概况: 旧世界书无坐标。\n',
    };
    final gatewayA = _WorldMapTestGateway(
      files: legacyFilesA,
      hasSpatialConfig: false,
      positioned: false,
    );

    await tester.pumpWidget(
      _wrapMapApp(
        child: IdeShellPage(
          gateway: gatewayA,
          appDataDir: '/tmp/app',
          settings: defaultAppSettings(),
          onSettingsUpdated: (_) {},
          themeMode: ThemeMode.light,
          onToggleTheme: () {},
          initialSnapshot: _makeSnapshot(legacyFilesA),
          initialVisuals: _buildVisualsModel(
            includeSpatialConfig: false,
            positioned: false,
          ),
          initialSidebarExpanded: false,
          initialOpenVisualTab: IdeVisualTab.worldMap,
          enableExternalPolling: false,
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('ide-map-auto-layout-banner')), findsOneWidget);

    // 开启编辑位置并拖拽「灯塔」节点
    await tester.tap(find.byKey(const Key('ide-map-edit-toggle')));
    await tester.pumpAndSettle();
    await tester.drag(
      find.byKey(const Key('ide-map-node-灯塔')),
      const Offset(80, -40),
    );
    await tester.pumpAndSettle();

    // 弹窗显现：展示 3 套预设 + 仅保存纯数字坐标；弹窗期间拖拽浮标隐藏不滞留遮罩背后，且右侧切片已同步为灯塔
    expect(
      find.byKey(const Key('ide-map-init-spatial-dialog')),
      findsOneWidget,
    );
    expect(find.byKey(const Key('ide-map-drag-preview')), findsNothing);
    expect(gatewayA.sliceCalls.last, equals('灯塔'));
    expect(find.byKey(const Key('ide-map-slice-box')), findsOneWidget);
    expect(find.text('暂无周边地点信息'), findsNothing);
    expect(find.byKey(const Key('ide-map-preset-ancient')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-preset-modern')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-preset-scifi')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-init-numeric-btn')), findsOneWidget);

    // 截图 3：无坐标旧世界书自动排布 + 预设初始化弹窗
    await _captureScreenshot(tester, '03-unpositioned-init-dialog-2x.png');

    // 选定古风预设并确认保存
    await tester.tap(find.byKey(const Key('ide-map-preset-ancient')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('ide-map-init-confirm-btn')));
    await tester.pumpAndSettle();

    expect(
      gatewayA.spatialUpdateCalls.any(
        (c) => c['action'] == 'initSpatialConfig' && c['preset'] == 'ancient',
      ),
      isTrue,
    );
    expect(
      gatewayA.spatialUpdateCalls.any(
        (c) => c['action'] == 'setCoord' && c['locationId'] == '灯塔',
      ),
      isTrue,
    );
    expect(gatewayA.batchWriteCalls, hasLength(1));
    expect(
      gatewayA.batchWriteCalls.first.keys,
      containsAll(<String>['世界书/设定/空间.yaml', '世界书/地点/雾港/灯塔/灯塔.txt']),
    );

    // 此时已存在 设定/空间.yaml，再次拖拽应跳过弹窗直接保存坐标
    await tester.drag(
      find.byKey(const Key('ide-map-node-灯塔')),
      const Offset(40, 20),
    );
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-map-init-spatial-dialog')), findsNothing);
    expect(gatewayA.batchWriteCalls, hasLength(2));

    // 分支 B：无 设定/空间.yaml -> 选择「仅保存纯数字坐标」不生成空间.yaml
    final legacyFilesB = <String, String>{
      '世界书/地点/雾港/灯塔/灯塔.txt': '地点ID: 灯塔\n类型: 地标\n概况: 旧世界书无坐标。\n',
    };
    final gatewayB = _WorldMapTestGateway(
      files: legacyFilesB,
      hasSpatialConfig: false,
      positioned: false,
    );

    await tester.pumpWidget(
      _wrapMapApp(
        child: Scaffold(
          body: IdeWorldMapView(
            worldMap: _buildVisualsModel(
              includeSpatialConfig: false,
              positioned: false,
            ).worldMap,
            gateway: gatewayB,
            filesProvider: () => legacyFilesB,
            onOpenSource: (_, _) {},
            onSaveSpatialFiles: (Map<String, String> updated) async {
              gatewayB.batchWriteCalls.add(updated);
              legacyFilesB.addAll(updated);
            },
            initialEditMode: true,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.drag(
      find.byKey(const Key('ide-map-node-灯塔')),
      const Offset(60, -30),
    );
    await tester.pumpAndSettle();
    expect(
      find.byKey(const Key('ide-map-init-spatial-dialog')),
      findsOneWidget,
    );
    await tester.tap(find.byKey(const Key('ide-map-init-numeric-btn')));
    await tester.pumpAndSettle();

    expect(
      gatewayB.spatialUpdateCalls.any(
        (c) => c['action'] == 'initSpatialConfig',
      ),
      isFalse,
    );
    expect(
      gatewayB.spatialUpdateCalls.any(
        (c) => c['action'] == 'setCoord' && c['locationId'] == '灯塔',
      ),
      isTrue,
    );
    expect(gatewayB.batchWriteCalls, hasLength(1));
    expect(
      gatewayB.batchWriteCalls.first.containsKey('世界书/设定/空间.yaml'),
      isFalse,
    );
  });

  testWidgets(
    '写作联动（设为本章地点）、扮演联动（前往此地预填不自动发送）、visitedLocations 迷雾接口与 480×720 窄分屏 0 溢出实证',
    (WidgetTester tester) async {
      // 1. 先单独验证 IdeWorldMapView 在 480×720 窄分屏 + visitedLocations 迷雾参数下 0 溢出
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(480, 720);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);

      final narrowFiles = <String, String>{};
      final narrowGateway = _WorldMapTestGateway(files: narrowFiles);
      await tester.pumpWidget(
        _wrapMapApp(
          child: Scaffold(
            body: IdeWorldMapView(
              worldMap: _buildVisualsModel().worldMap,
              gateway: narrowGateway,
              filesProvider: () => narrowFiles,
              onOpenSource: (_, _) {},
              visitedLocations: const <String>{'上城'},
              activePlayLocationId: '上城',
              activePlayPresentIds: const <String>['林见微'],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      // 未探索地点「灯塔」应用淡化样式
      final unvisitedOpacity = tester.widget<Opacity>(
        find
            .ancestor(
              of: find.byKey(const Key('ide-map-node-灯塔')),
              matching: find.byType(Opacity),
            )
            .first,
      );
      expect(unvisitedOpacity.opacity, lessThan(0.8));

      // 2. 双窗格窄分屏（左写作/扮演 480px + 右地图 480px，总宽 1016px × 720px）完整联动实证
      tester.view.physicalSize = const Size(1016, 720);
      await _loadCaptureFonts(tester);

      final dualFiles = <String, String>{
        '世界书/设定/空间.yaml': '基准单位: 步\n',
        '世界书/地点/雾港/上城/上城.txt': '地点ID: 上城\n坐标: [0里, 2里]\n',
        '世界书/地点/雾港/码头区/码头区.txt': '地点ID: 码头区\n坐标: [3里, 0里]\n',
        '世界书/地点/雾港/灯塔/灯塔.txt': '地点ID: 灯塔\n坐标: [6里, 2里]\n',
      };
      final gateway = _WorldMapTestGateway(files: dualFiles);
      final dualLayout = WorkbenchLayoutState(
        root: PaneSplit(
          splitId: 'split-linkage',
          axis: Axis.horizontal,
          ratio: 0.5,
          first: PaneLeaf(
            paneId: 'pane-left',
            tabs: <WorkbenchTab>[WorkbenchTab.novel(), WorkbenchTab.play()],
            activeTabId: WorkbenchTab.novel().id,
          ),
          second: PaneLeaf(
            paneId: 'pane-right',
            tabs: <WorkbenchTab>[WorkbenchTab.visual(IdeVisualTab.worldMap)],
            activeTabId: WorkbenchTab.visual(IdeVisualTab.worldMap).id,
          ),
        ),
        activePaneId: 'pane-right',
      );

      await tester.pumpWidget(
        _wrapMapApp(
          child: IdeShellPage(
            gateway: gateway,
            appDataDir: '/tmp/app',
            settings: defaultAppSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            initialSandboxWorldId: 'w-wugang',
            initialSnapshot: _makeSnapshot(dualFiles),
            initialVisuals: _buildVisualsModel(),
            initialLayout: dualLayout,
            initialSidebarExpanded: false,
            enableExternalPolling: false,
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);

      // 写作联动：当前章节地点为「上城」，选中「码头区」并点击「设为本章地点」
      await tester.tap(find.byKey(const Key('ide-map-node-码头区')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-map-set-novel-loc-btn')));
      await tester.pumpAndSettle();
      expect(gateway.novelSaveAnchorCalls, isNotEmpty);
      expect(gateway.novelSaveAnchorCalls.last['location'], equals('码头区'));

      // 切换左侧窗格至「扮演」，加载当前位置「上城」与在场角色「林见微」
      await tester.tap(find.byKey(const Key('wb-tab-pane-left-play')));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);

      // 在地图右侧面板中点击可达相邻地点「码头区」的「前往此地」按钮
      await tester.tap(find.byKey(const Key('ide-map-node-码头区')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ide-map-travel-here-btn')), findsOneWidget);
      await tester.tap(find.byKey(const Key('ide-map-travel-here-btn')));
      await tester.pump(const Duration(milliseconds: 300));
      await tester.pump(const Duration(milliseconds: 300));

      // 确认扮演输入框已预填「前往 码头区」且未自动发送消息（llmSendCount == 0）
      final playInput = tester.widget<TextField>(
        find.byKey(const Key('play-input-field')),
      );
      expect(playInput.controller?.text, equals('前往 码头区'));
      expect(gateway.llmSendCount, equals(0));
      expect(gateway.turnPrepareCount, equals(0));
      expect(tester.takeException(), isNull);

      // 等待浮动提示条入场完成后再走完 4s 停留与淡出动画，确保截屏时无 SnackBar 遮挡
      await tester.pumpAndSettle();
      await tester.pump(const Duration(seconds: 5));
      await tester.pumpAndSettle();
      expect(find.byType(SnackBar), findsNothing);

      // 截图 4：480×720 窄分屏双窗格（扮演 + 地图联动预填态）
      await _captureScreenshot(tester, '04-narrow-480x720-linkage-2x.png');
    },
  );

  testWidgets('R1 回归：非零 z 父节点下拖拽正/零/负相对 z 子节点保持相对与全局高度零漂移', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1280, 820);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);

    const parentZ = 10.0;
    final childOffsets = <String, List<double>>{
      '密室': <double>[5, 5, 2],
      '平厅': <double>[20, 5, 0],
      '地窖': <double>[35, 5, -10],
    };

    IdeWorldMapModel buildTowerMap() {
      return IdeWorldMapModel.fromJson(<String, dynamic>{
        'hasSpatialConfig': true,
        'hasAnySpatialFields': true,
        'spatial': <String, dynamic>{
          'baseUnit': '步',
          'units': <String, dynamic>{'步': 1, '丈': 2, '里': 300},
          'timeBase': '日',
          'defaultRate': '步行',
          'rates': <String, dynamic>{'步行': 6000},
          'terrainFactors': const <String, dynamic>{},
        },
        'spaces': <Map<String, dynamic>>[
          <String, dynamic>{
            'id': '__world__',
            'name': '世界',
            'rootNodeIds': const <String>['高塔'],
          },
        ],
        'timelinePoints': const <dynamic>[],
        'nodes': <Map<String, dynamic>>[
          <String, dynamic>{
            'id': '高塔',
            'name': '高塔',
            'type': '建筑',
            'summary': '十步石基高塔。',
            'parentId': null,
            'ancestors': const <String>[],
            'spaceId': '__world__',
            'independent': false,
            'positioned': true,
            'offset': const <double>[0, 0, parentZ],
            'globalCoord': const <double>[0, 0, parentZ],
            'origin': const <double>[0, 0, parentZ],
            'zLevel': parentZ,
            'missingParentCoord': false,
            'childrenIds': const <String>['密室', '平厅', '地窖'],
            'directCharacters': const <String>[],
            'directEvents': const <dynamic>[],
            'file': '世界书/地点/高塔/高塔.txt',
            'line': 1,
          },
          for (final entry in childOffsets.entries)
            <String, dynamic>{
              'id': entry.key,
              'name': entry.key,
              'type': '房间',
              'summary': '高塔内房间。',
              'parentId': '高塔',
              'ancestors': const <String>['高塔'],
              'spaceId': '__world__',
              'independent': false,
              'positioned': true,
              'offset': entry.value,
              'globalCoord': <double>[
                entry.value[0],
                entry.value[1],
                parentZ + entry.value[2],
              ],
              'origin': <double>[
                entry.value[0],
                entry.value[1],
                parentZ + entry.value[2],
              ],
              'zLevel': parentZ + entry.value[2],
              'missingParentCoord': false,
              'childrenIds': const <String>[],
              'directCharacters': const <String>[],
              'directEvents': const <dynamic>[],
              'file': '世界书/地点/高塔/${entry.key}.txt',
              'line': 1,
            },
        ],
        'edges': const <dynamic>[],
        'characters': const <dynamic>[],
      });
    }

    final files = <String, String>{
      '世界书/设定/空间.yaml': '基准单位: 步\n',
      '世界书/地点/高塔/高塔.txt': '地点ID: 高塔\n坐标: [0步, 0步, 5丈]\n',
      '世界书/地点/高塔/密室.txt': '地点ID: 密室\n坐标: [5步, 5步, 1丈]\n',
      '世界书/地点/高塔/平厅.txt': '地点ID: 平厅\n坐标: [20步, 5步]\n',
      '世界书/地点/高塔/地窖.txt': '地点ID: 地窖\n坐标: [35步, 5步, -5丈]\n',
    };
    final gateway = _WorldMapTestGateway(files: files);

    var currentMap = buildTowerMap();
    late void Function(VoidCallback) hostSetState;

    await tester.pumpWidget(
      _wrapMapApp(
        child: Scaffold(
          body: StatefulBuilder(
            builder: (BuildContext context, StateSetter setState) {
              hostSetState = setState;
              return IdeWorldMapView(
                worldMap: currentMap,
                gateway: gateway,
                filesProvider: () => files,
                onOpenSource: (_, _) {},
                initialParentId: '高塔',
                initialEditMode: true,
                onSaveSpatialFiles: (_) async {
                  // 按最后一次 setCoord 载荷真实模拟引擎重算相对与全局坐标
                  final last = gateway.spatialUpdateCalls.last;
                  final id = last['locationId'].toString();
                  final rawOff = (last['offset'] as List<dynamic>)
                      .map((dynamic e) => (e as num).toDouble())
                      .toList();
                  childOffsets[id] = <double>[
                    rawOff[0],
                    rawOff[1],
                    rawOff.length >= 3 ? rawOff[2] : 0.0,
                  ];
                  hostSetState(() {
                    currentMap = buildTowerMap();
                  });
                },
              );
            },
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // 1. 拖拽正相对 z 节点「密室」（offset.z=2, zLevel=12）两次，均只传相对 2 而非全局 12
    for (var round = 0; round < 2; round++) {
      await tester.drag(
        find.byKey(const Key('ide-map-node-密室')),
        const Offset(36, -18),
      );
      await tester.pumpAndSettle();
      final call = gateway.spatialUpdateCalls.last;
      expect(call['locationId'], equals('密室'));
      final sentOffset = (call['offset'] as List<dynamic>)
          .map((dynamic e) => (e as num).toDouble())
          .toList();
      expect(sentOffset, hasLength(3));
      expect(sentOffset[2], closeTo(2.0, 1e-6));
      final updated = currentMap.nodeById('密室')!;
      expect(updated.offset![2], closeTo(2.0, 1e-6));
      expect(updated.zLevel, closeTo(12.0, 1e-6));
    }

    // 2. 拖拽零相对 z 节点「平厅」（offset.z=0, zLevel=10）：保持 2D 载荷且全局高度仍为 10
    await tester.drag(
      find.byKey(const Key('ide-map-node-平厅')),
      const Offset(60, 30),
    );
    await tester.pumpAndSettle();
    final flatCall = gateway.spatialUpdateCalls.last;
    expect(flatCall['locationId'], equals('平厅'));
    expect((flatCall['offset'] as List<dynamic>), hasLength(2));
    expect(currentMap.nodeById('平厅')!.offset![2], closeTo(0.0, 1e-6));
    expect(currentMap.nodeById('平厅')!.zLevel, closeTo(10.0, 1e-6));

    // 3. 拖拽负相对 z 抵消父高度节点「地窖」（offset.z=-10, zLevel=0）：保留 -10 不被丢弃
    await tester.drag(
      find.byKey(const Key('ide-map-node-地窖')),
      const Offset(-60, 30),
    );
    await tester.pumpAndSettle();
    final cellarCall = gateway.spatialUpdateCalls.last;
    expect(cellarCall['locationId'], equals('地窖'));
    final cellarOffset = (cellarCall['offset'] as List<dynamic>)
        .map((dynamic e) => (e as num).toDouble())
        .toList();
    expect(cellarOffset, hasLength(3));
    expect(cellarOffset[2], closeTo(-10.0, 1e-6));
    expect(currentMap.nodeById('地窖')!.offset![2], closeTo(-10.0, 1e-6));
    expect(currentMap.nodeById('地窖')!.zLevel, closeTo(0.0, 1e-6));
  });

  testWidgets('R2 回归：有空间设定拖拽浮标实时显示换算耗时（常规与不足 0.1）', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1280, 820);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);

    final files = <String, String>{'世界书/设定/空间.yaml': '基准单位: 步\n'};
    final gateway = _WorldMapTestGateway(files: files);

    // 1. 大尺度层（灯塔距最近邻约 3~6 里，步行约 0.2~0.3 日）
    await tester.pumpWidget(
      _wrapMapApp(
        child: Scaffold(
          body: IdeWorldMapView(
            worldMap: _buildVisualsModel().worldMap,
            gateway: gateway,
            filesProvider: () => files,
            onOpenSource: (_, _) {},
            initialEditMode: true,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final lighthouseCenter = tester.getCenter(
      find.byKey(const Key('ide-map-node-灯塔')),
    );
    final gesture1 = await tester.startGesture(lighthouseCenter);
    await gesture1.moveBy(const Offset(40, -20));
    await tester.pump();

    expect(find.byKey(const Key('ide-map-drag-preview')), findsOneWidget);
    final previewText1 = tester
        .widget<Text>(
          find.descendant(
            of: find.byKey(const Key('ide-map-drag-preview')),
            matching: find.byType(Text),
          ),
        )
        .data!;
    expect(previewText1, contains('偏移'));
    expect(previewText1, contains('距「'));
    expect(previewText1, contains('步行约 '));
    expect(previewText1, contains('日'));
    // 拖拽开始同步刷新灯塔切片
    expect(gateway.sliceCalls.last, equals('灯塔'));
    await gesture1.up();
    await tester.pumpAndSettle();

    // 2. 室内近距层（议事阁距称货厅约 15 步，耗时 15/6000 < 0.1 -> 显示「步行不足 0.1 日」）
    await tester.pumpWidget(
      _wrapMapApp(
        child: Scaffold(
          body: IdeWorldMapView(
            key: const ValueKey<String>('r2-indoor-preview'),
            worldMap: _buildVisualsModel().worldMap,
            gateway: gateway,
            filesProvider: () => files,
            onOpenSource: (_, _) {},
            initialParentId: '商会馆',
            initialEditMode: true,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final pavilionCenter = tester.getCenter(
      find.byKey(const Key('ide-map-node-议事阁')),
    );
    final gesture2 = await tester.startGesture(pavilionCenter);
    await gesture2.moveBy(const Offset(48, -24));
    await tester.pump();

    expect(find.byKey(const Key('ide-map-drag-preview')), findsOneWidget);
    final previewText2 = tester
        .widget<Text>(
          find.descendant(
            of: find.byKey(const Key('ide-map-drag-preview')),
            matching: find.byType(Text),
          ),
        )
        .data!;
    expect(previewText2, contains('步行不足 0.1 日'));
    await gesture2.up();
    await tester.pumpAndSettle();
  });

  testWidgets('R3 回归：单次垂直滚轮单一路径平滑缩放、无双重跳变，横向滚轮缩放倍率 100% 不变', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1280, 820);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);

    final files = <String, String>{};
    final gateway = _WorldMapTestGateway(files: files);

    await tester.pumpWidget(
      _wrapMapApp(
        child: Scaffold(
          body: IdeWorldMapView(
            worldMap: _buildVisualsModel().worldMap,
            gateway: gateway,
            filesProvider: () => files,
            onOpenSource: (_, _) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final viewerFinder = find.byKey(const Key('ide-map-interactive-viewer'));
    final viewer = tester.widget<InteractiveViewer>(viewerFinder);
    final ctrl = viewer.transformationController!;
    final center = tester.getCenter(viewerFinder);

    final scale0 = ctrl.value.getMaxScaleOnAxis();
    expect(scale0, greaterThan(0));

    // 1. 单次鼠标垂直向上滚轮（dy = -40）：InteractiveViewer 单路径缩放 exp(40 / 200)
    tester.binding.handlePointerEvent(
      PointerScrollEvent(
        position: center,
        scrollDelta: const Offset(0, -40),
        kind: PointerDeviceKind.mouse,
      ),
    );
    await tester.pumpAndSettle();
    final scaleAfterVertical = ctrl.value.getMaxScaleOnAxis();
    final expectedSinglePath = scale0 * math.exp(40.0 / 200.0);
    expect(scaleAfterVertical, closeTo(expectedSinglePath, 1e-3));

    // 2. 横向滚轮（dx = 40, dy = 0）：缩放倍率必须 100% 保持不变
    tester.binding.handlePointerEvent(
      PointerScrollEvent(
        position: center,
        scrollDelta: const Offset(40, 0),
        kind: PointerDeviceKind.mouse,
      ),
    );
    await tester.pumpAndSettle();
    final scaleAfterHorizontal = ctrl.value.getMaxScaleOnAxis();
    expect(scaleAfterHorizontal, closeTo(scaleAfterVertical, 1e-6));

    // 3. 单次向下滚轮（dy = +40）：单路径平滑回落至 scale0
    tester.binding.handlePointerEvent(
      PointerScrollEvent(
        position: center,
        scrollDelta: const Offset(0, 40),
        kind: PointerDeviceKind.mouse,
      ),
    );
    await tester.pumpAndSettle();
    expect(ctrl.value.getMaxScaleOnAxis(), closeTo(scale0, 1e-3));
  });

  testWidgets('R4 回归：嵌套独立空间出口锚点跳转不撕裂、根层无无效返回按钮，下级聚合角色/事件直达子层定位', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1280, 820);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);

    // 1. 构造嵌套在「北湾」下且自身含子节点的独立空间「秘境」
    final nestedSpaceMap = IdeWorldMapModel.fromJson(<String, dynamic>{
      'hasSpatialConfig': true,
      'hasAnySpatialFields': true,
      'spatial': <String, dynamic>{
        'baseUnit': '步',
        'units': <String, dynamic>{'步': 1, '丈': 2, '里': 300},
        'timeBase': '日',
        'defaultRate': '步行',
        'rates': <String, dynamic>{'步行': 6000},
        'terrainFactors': const <String, dynamic>{},
      },
      'spaces': <Map<String, dynamic>>[
        <String, dynamic>{
          'id': '__world__',
          'name': '世界',
          'rootNodeIds': const <String>['北湾'],
        },
        <String, dynamic>{
          'id': '秘境',
          'name': '秘境',
          'rootNodeIds': const <String>['秘境'],
        },
      ],
      'timelinePoints': const <dynamic>[],
      'nodes': <Map<String, dynamic>>[
        <String, dynamic>{
          'id': '北湾',
          'name': '北湾',
          'type': '海域',
          'summary': '外海港湾。',
          'parentId': null,
          'ancestors': const <String>[],
          'spaceId': '__world__',
          'independent': false,
          'positioned': true,
          'offset': const <double>[0, 0],
          'globalCoord': const <double>[0, 0],
          'zLevel': 0,
          'missingParentCoord': false,
          'childrenIds': const <String>['雾港', '秘境'],
          'directCharacters': const <String>[],
          'directEvents': const <dynamic>[],
          'file': '世界书/地点/北湾/北湾.txt',
          'line': 1,
        },
        <String, dynamic>{
          'id': '雾港',
          'name': '雾港',
          'type': '港镇',
          'summary': '北湾下的普通港口。',
          'parentId': '北湾',
          'ancestors': const <String>['北湾'],
          'spaceId': '__world__',
          'independent': false,
          'positioned': true,
          'offset': const <double>[300, 0],
          'globalCoord': const <double>[300, 0],
          'zLevel': 0,
          'missingParentCoord': false,
          'childrenIds': const <String>[],
          'directCharacters': const <String>[],
          'directEvents': const <dynamic>[],
          'file': '世界书/地点/北湾/雾港.txt',
          'line': 1,
        },
        <String, dynamic>{
          'id': '秘境',
          'name': '秘境',
          'type': '异界',
          'summary': '嵌套在北湾目录树下的独立空间。',
          'parentId': '北湾',
          'ancestors': const <String>['北湾'],
          'spaceId': '秘境',
          'independent': true,
          'positioned': true,
          'offset': const <double>[0, 0],
          'globalCoord': const <double>[0, 0],
          'zLevel': 0,
          'missingParentCoord': false,
          'childrenIds': const <String>['潮音回廊', '暗殿'],
          'directCharacters': const <String>[],
          'directEvents': const <dynamic>[],
          'file': '世界书/地点/北湾/秘境/秘境.txt',
          'line': 1,
        },
        <String, dynamic>{
          'id': '潮音回廊',
          'name': '潮音回廊',
          'type': '秘境',
          'summary': '秘境入口石廊。',
          'parentId': '秘境',
          'ancestors': const <String>['北湾', '秘境'],
          'spaceId': '秘境',
          'independent': false,
          'positioned': true,
          'offset': const <double>[120, 40],
          'globalCoord': const <double>[120, 40],
          'zLevel': 0,
          'missingParentCoord': false,
          'childrenIds': const <String>[],
          'directCharacters': const <String>[],
          'directEvents': const <dynamic>[],
          'file': '世界书/地点/北湾/秘境/潮音回廊.txt',
          'line': 1,
        },
        <String, dynamic>{
          'id': '暗殿',
          'name': '暗殿',
          'type': '秘境',
          'summary': '秘境深处殿堂。',
          'parentId': '秘境',
          'ancestors': const <String>['北湾', '秘境'],
          'spaceId': '秘境',
          'independent': false,
          'positioned': true,
          'offset': const <double>[260, 80],
          'globalCoord': const <double>[260, 80],
          'zLevel': 0,
          'missingParentCoord': false,
          'childrenIds': const <String>['祭坛'],
          'directCharacters': const <String>[],
          'directEvents': const <dynamic>[],
          'file': '世界书/地点/北湾/秘境/暗殿/暗殿.txt',
          'line': 1,
        },
        <String, dynamic>{
          'id': '祭坛',
          'name': '祭坛',
          'type': '房间',
          'summary': '暗殿内层石坛。',
          'parentId': '暗殿',
          'ancestors': const <String>['北湾', '秘境', '暗殿'],
          'spaceId': '秘境',
          'independent': false,
          'positioned': true,
          'offset': const <double>[20, 10],
          'globalCoord': const <double>[280, 90],
          'zLevel': 0,
          'missingParentCoord': false,
          'childrenIds': const <String>[],
          'directCharacters': const <String>[],
          'directEvents': const <dynamic>[],
          'file': '世界书/地点/北湾/秘境/暗殿/祭坛.txt',
          'line': 1,
        },
      ],
      'edges': <Map<String, dynamic>>[
        <String, dynamic>{
          'from': '北湾',
          'to': '秘境',
          'terrain': null,
          'terrainFactor': 1.0,
          'method': '潮汐秘门',
          'bidirectional': true,
          'crossSpace': true,
          'measured': false,
          'physicalDistanceBase': null,
          'physicalDistanceText': null,
          'effectiveDistanceBase': null,
          'effectiveDistanceText': null,
          'durationText': null,
        },
      ],
      'characters': const <dynamic>[],
    });

    final files = <String, String>{};
    final gateway = _WorldMapTestGateway(files: files);

    await tester.pumpWidget(
      _wrapMapApp(
        child: Scaffold(
          body: IdeWorldMapView(
            worldMap: nestedSpaceMap,
            gateway: gateway,
            filesProvider: () => files,
            onOpenSource: (_, _) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // 点击通往嵌套独立空间「秘境」的跨空间出口锚点
    expect(find.byKey(const Key('ide-map-exit-秘境')), findsOneWidget);
    await tester.tap(find.byKey(const Key('ide-map-exit-秘境')));
    await tester.pumpAndSettle();

    // 空间下拉、面包屑、画布三者完全同步：展示秘境子节点，绝不混入原空间「雾港」或空面包屑
    expect(
      find.descendant(
        of: find.byKey(const Key('ide-map-space-dropdown')),
        matching: find.textContaining('秘境'),
      ),
      findsOneWidget,
    );
    expect(find.byKey(const Key('ide-map-crumb-秘境')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-crumb-北湾')), findsNothing);
    expect(find.byKey(const Key('ide-map-node-潮音回廊')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-node-暗殿')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-node-雾港')), findsNothing);
    // 独立空间根层不显现无效「返回上层」按钮
    expect(find.byKey(const Key('ide-map-back-parent-btn')), findsNothing);

    // 钻入独立空间下级「暗殿」后返回按钮出现，点击可安全退回「秘境」根层
    await tester.tap(find.byKey(const Key('ide-map-node-暗殿')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('ide-map-enter-sublevel-btn')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-map-node-祭坛')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-back-parent-btn')), findsOneWidget);
    await tester.tap(find.byKey(const Key('ide-map-back-parent-btn')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-map-node-潮音回廊')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-back-parent-btn')), findsNothing);

    // 2. 下级聚合角色与下级聚合事件点击：从世界根选中「上城」，直达 2 层深的「议事阁」并选中刷新切片
    final fullGateway = _WorldMapTestGateway(files: files);
    await tester.pumpWidget(
      _wrapMapApp(
        child: Scaffold(
          body: IdeWorldMapView(
            key: const ValueKey<String>('r4-sub-agg'),
            worldMap: _buildVisualsModel().worldMap,
            gateway: fullGateway,
            filesProvider: () => files,
            onOpenSource: (_, _) {},
            initialSelectedNodeId: '上城',
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // 点击「下级角色」中的「周掌柜（位于 议事阁）」
    final subCharFinder = find.byKey(const Key('ide-map-sub-char-周掌柜-议事阁'));
    await tester.scrollUntilVisible(
      subCharFinder,
      120,
      scrollable: find.descendant(
        of: find.byKey(const Key('ide-map-details-panel')),
        matching: find.byType(Scrollable),
      ),
    );
    await tester.tap(subCharFinder);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-map-node-议事阁')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-crumb-商会馆')), findsOneWidget);
    expect(
      tester.widget<Text>(find.byKey(const Key('ide-map-detail-title'))).data,
      equals('议事阁'),
    );
    expect(fullGateway.sliceCalls.last, equals('议事阁'));
    expect(find.byKey(const Key('ide-map-slice-box')), findsOneWidget);

    // 退回根层选中「上城」，点击「下级事件」中的「商会密约（位于 议事阁）」同样直达并选中「议事阁」
    await tester.tap(find.byKey(const Key('ide-map-crumb-root')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('ide-map-node-上城')));
    await tester.pumpAndSettle();
    final subEventFinder = find.byKey(const Key('ide-map-sub-event-商会密约-议事阁'));
    await tester.scrollUntilVisible(
      subEventFinder,
      120,
      scrollable: find.descendant(
        of: find.byKey(const Key('ide-map-details-panel')),
        matching: find.byType(Scrollable),
      ),
    );
    await tester.tap(subEventFinder);
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-map-node-议事阁')), findsOneWidget);
    expect(find.byKey(const Key('ide-map-crumb-商会馆')), findsOneWidget);
    expect(
      tester.widget<Text>(find.byKey(const Key('ide-map-detail-title'))).data,
      equals('议事阁'),
    );
    expect(fullGateway.sliceCalls.last, equals('议事阁'));
  });

  testWidgets('R1-v3 回归：地图顶栏统一为 36px 轻量纯图标 + 中文悬停提示与单一紧凑缩放组（宽/窄屏均无静态文字按钮）', (
    WidgetTester tester,
  ) async {
    final cjk = RegExp(r'[\u4e00-\u9fff]');

    void expectPureIconWithChineseTooltip(Key buttonKey, String expectedTip) {
      final finder = find.byKey(buttonKey);
      expect(finder, findsOneWidget);
      expect(
        find.descendant(of: finder, matching: find.byType(Text)),
        findsNothing,
        reason: '$buttonKey 必须为纯图标按钮，不得包含静态 Text 子组件',
      );
      expect(
        find.descendant(of: finder, matching: find.byType(Icon)),
        findsOneWidget,
      );
      final tooltipFinder = find.descendant(
        of: finder,
        matching: find.byType(Tooltip),
      );
      expect(tooltipFinder, findsOneWidget);
      final msg = tester.widget<Tooltip>(tooltipFinder).message ?? '';
      expect(msg, isNotEmpty);
      expect(cjk.hasMatch(msg), isTrue);
      expect(msg, equals(expectedTip));
    }

    // 1. 宽屏（1280×820）：验证 36px 高度、surface 底色、纯图标按钮与紧凑缩放组
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1280, 820);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);

    final files = <String, String>{};
    final gateway = _WorldMapTestGateway(files: files);

    await tester.pumpWidget(
      _wrapMapApp(
        child: Scaffold(
          body: IdeWorldMapView(
            worldMap: _buildVisualsModel().worldMap,
            gateway: gateway,
            filesProvider: () => files,
            onOpenSource: (_, _) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final toolbarFinder = find.byKey(const Key('ide-map-toolbar'));
    expect(toolbarFinder, findsOneWidget);
    expect(tester.getSize(toolbarFinder).height, closeTo(36.0, 0.1));

    expectPureIconWithChineseTooltip(const Key('ide-map-edit-toggle'), '编辑位置');
    expectPureIconWithChineseTooltip(const Key('ide-map-measure-toggle'), '测距');
    expectPureIconWithChineseTooltip(const Key('ide-map-zoom-fit'), '适应画布');
    expectPureIconWithChineseTooltip(
      const Key('ide-map-details-toggle'),
      '收起信息',
    );

    // 缩放控制收拢至单一 ide-map-zoom-group 容器内
    final zoomGroup = find.byKey(const Key('ide-map-zoom-group'));
    expect(zoomGroup, findsOneWidget);
    expect(
      find.descendant(
        of: zoomGroup,
        matching: find.byKey(const Key('ide-map-zoom-out')),
      ),
      findsOneWidget,
    );
    expect(
      find.descendant(
        of: zoomGroup,
        matching: find.byKey(const Key('ide-map-zoom-pct')),
      ),
      findsOneWidget,
    );
    expect(
      find.descendant(
        of: zoomGroup,
        matching: find.byKey(const Key('ide-map-zoom-in')),
      ),
      findsOneWidget,
    );
    expect(
      find.descendant(
        of: zoomGroup,
        matching: find.byKey(const Key('ide-map-zoom-fit')),
      ),
      findsOneWidget,
    );

    // 2. 极窄宽度（420×720 < 460px）：保留纯图标适应画布且 0 溢出
    tester.view.physicalSize = const Size(420, 720);
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.byKey(const Key('ide-map-zoom-group')), findsNothing);
    expectPureIconWithChineseTooltip(const Key('ide-map-edit-toggle'), '编辑位置');
    expectPureIconWithChineseTooltip(const Key('ide-map-measure-toggle'), '测距');
    expectPureIconWithChineseTooltip(const Key('ide-map-zoom-fit'), '适应画布');
    expectPureIconWithChineseTooltip(
      const Key('ide-map-details-toggle'),
      '收起信息',
    );
  });

  testWidgets('R2-v3 回归：地点去卡片化为精准对心 4 种地图节点形态、极小角标与完整悬停 Tooltip 承接', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1280, 820);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);

    final files = <String, String>{};
    final gateway = _WorldMapTestGateway(files: files);

    // 1. 已定位世界层：验证普通实心点（码头区/灯塔）、可下钻双环点（上城）、精准几何对心与悬停 Tooltip
    await tester.pumpWidget(
      _wrapMapApp(
        child: Scaffold(
          body: IdeWorldMapView(
            worldMap: _buildVisualsModel().worldMap,
            gateway: gateway,
            filesProvider: () => files,
            onOpenSource: (_, _) {},
            activePlayLocationId: '上城',
            activeNovelLocationId: '码头区',
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final shangchengMarker = tester.widget<WorldMapNodeMarker>(
      find.byKey(const Key('ide-map-node-marker-上城')),
    );
    expect(shangchengMarker.shape, equals(WorldMapNodeShape.compound));
    expect(shangchengMarker.hasChildren, isTrue);
    expect(shangchengMarker.isPlayLocation, isTrue);

    final dockMarker = tester.widget<WorldMapNodeMarker>(
      find.byKey(const Key('ide-map-node-marker-码头区')),
    );
    expect(dockMarker.shape, equals(WorldMapNodeShape.standard));
    expect(dockMarker.isNovelLocation, isTrue);

    final lighthouseMarker = tester.widget<WorldMapNodeMarker>(
      find.byKey(const Key('ide-map-node-marker-灯塔')),
    );
    expect(lighthouseMarker.shape, equals(WorldMapNodeShape.standard));

    // 节点不再是 168px 矩形卡片，且热区 >= 36×36；节点内不再堆叠「当前所在 / 本章地点」胶囊墙
    final shangchengBox = tester.getSize(
      find.byKey(const Key('ide-map-node-上城')),
    );
    expect(shangchengBox.width, greaterThanOrEqualTo(36));
    expect(shangchengBox.width, lessThan(130));
    expect(shangchengBox.height, greaterThanOrEqualTo(36));
    expect(
      find.descendant(
        of: find.byKey(const Key('ide-map-node-上城')),
        matching: find.text('当前所在'),
      ),
      findsNothing,
    );
    expect(
      find.descendant(
        of: find.byKey(const Key('ide-map-node-码头区')),
        matching: find.text('本章地点'),
      ),
      findsNothing,
    );

    // 右上角极小数量角标：上城共 2 人 + 1 事件 = 3
    expect(
      find.descendant(
        of: find.byKey(const Key('ide-map-node-badge-上城')),
        matching: find.text('3'),
      ),
      findsOneWidget,
    );

    // 悬停 Tooltip 完整承接地名、状态标签、下级提示与人物/事件统计
    final shangchengTip = tester
        .widget<Tooltip>(
          find.descendant(
            of: find.byKey(const Key('ide-map-node-上城')),
            matching: find.byType(Tooltip),
          ),
        )
        .message!;
    expect(shangchengTip, contains('上城'));
    expect(shangchengTip, contains('当前所在'));
    expect(shangchengTip, contains('含 1 处下级地点'));
    expect(shangchengTip, contains('2 人 · 1 事件'));

    final dockTip = tester
        .widget<Tooltip>(
          find.descendant(
            of: find.byKey(const Key('ide-map-node-码头区')),
            matching: find.byType(Tooltip),
          ),
        )
        .message!;
    expect(dockTip, contains('码头区'));
    expect(dockTip, contains('本章地点'));
    expect(dockTip, contains('0 人 · 1 事件'));

    // 节点圆心严格按真实坐标对心：上城(0,600) 与 灯塔(1800,600) 同纬，码头区(900,0) 居中偏南
    final cShang = tester.getCenter(
      find.byKey(const Key('ide-map-node-marker-上城')),
    );
    final cLight = tester.getCenter(
      find.byKey(const Key('ide-map-node-marker-灯塔')),
    );
    final cDock = tester.getCenter(
      find.byKey(const Key('ide-map-node-marker-码头区')),
    );
    expect((cShang.dy - cLight.dy).abs(), lessThan(0.5));
    expect((cDock.dx - (cShang.dx + cLight.dx) / 2).abs(), lessThan(0.5));
    expect(cDock.dy, greaterThan(cShang.dy));

    // 2. 未定位自动排布层：节点呈空心虚线圆环且状态由 Tooltip + 右侧详情栏承接（节点内无「自动排布」胶囊）
    await tester.pumpWidget(
      _wrapMapApp(
        child: Scaffold(
          body: IdeWorldMapView(
            key: const ValueKey<String>('r2-v3-unpositioned'),
            worldMap: _buildVisualsModel(
              includeSpatialConfig: false,
              positioned: false,
            ).worldMap,
            gateway: gateway,
            filesProvider: () => files,
            onOpenSource: (_, _) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final autoMarker = tester.widget<WorldMapNodeMarker>(
      find.byKey(const Key('ide-map-node-marker-灯塔')),
    );
    expect(autoMarker.shape, equals(WorldMapNodeShape.unpositioned));
    expect(autoMarker.isAutoLayout, isTrue);
    expect(
      find.descendant(
        of: find.byKey(const Key('ide-map-node-灯塔')),
        matching: find.text('自动排布'),
      ),
      findsNothing,
    );
    final autoTip = tester
        .widget<Tooltip>(
          find.descendant(
            of: find.byKey(const Key('ide-map-node-灯塔')),
            matching: find.byType(Tooltip),
          ),
        )
        .message!;
    expect(autoTip, contains('自动排布'));

    // 3. 独立空间入口节点：渲染为旋转 45° 菱形地标点（WorldMapNodeShape.independent）
    final indepLeafMap = IdeWorldMapModel.fromJson(<String, dynamic>{
      'hasSpatialConfig': true,
      'hasAnySpatialFields': true,
      'spatial': <String, dynamic>{
        'baseUnit': '步',
        'units': <String, dynamic>{'步': 1, '里': 300},
        'timeBase': '日',
        'defaultRate': '步行',
        'rates': <String, dynamic>{'步行': 6000},
        'terrainFactors': const <String, dynamic>{},
      },
      'spaces': <Map<String, dynamic>>[
        <String, dynamic>{
          'id': '雾境裂隙',
          'name': '雾境裂隙',
          'rootNodeIds': const <String>['雾境裂隙'],
        },
      ],
      'timelinePoints': const <dynamic>[],
      'nodes': <Map<String, dynamic>>[
        <String, dynamic>{
          'id': '雾境裂隙',
          'name': '雾境裂隙',
          'type': '异界',
          'summary': '独立秘境入口。',
          'parentId': null,
          'ancestors': const <String>[],
          'spaceId': '雾境裂隙',
          'independent': true,
          'positioned': true,
          'offset': const <double>[0, 0],
          'globalCoord': const <double>[0, 0],
          'zLevel': 0,
          'missingParentCoord': false,
          'childrenIds': const <String>[],
          'directCharacters': const <String>[],
          'directEvents': const <dynamic>[],
          'file': '世界书/地点/雾境裂隙.txt',
          'line': 1,
        },
      ],
      'edges': const <dynamic>[],
      'characters': const <dynamic>[],
    });

    await tester.pumpWidget(
      _wrapMapApp(
        child: Scaffold(
          body: IdeWorldMapView(
            key: const ValueKey<String>('r2-v3-independent'),
            worldMap: indepLeafMap,
            gateway: gateway,
            filesProvider: () => files,
            onOpenSource: (_, _) {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final indepMarker = tester.widget<WorldMapNodeMarker>(
      find.byKey(const Key('ide-map-node-marker-雾境裂隙')),
    );
    expect(indepMarker.shape, equals(WorldMapNodeShape.independent));
    final indepTip = tester
        .widget<Tooltip>(
          find.descendant(
            of: find.byKey(const Key('ide-map-node-雾境裂隙')),
            matching: find.byType(Tooltip),
          ),
        )
        .message!;
    expect(indepTip, contains('独立空间'));
  });

  final dragZoom = ValueVariant<String>(<String>{'放大', '缩小'});
  testWidgets('R1-v5 回归：锁定本层坐标系零跳动拖拽（自定义缩放/异步刷新/越界扩边平移补偿/主动适应画布）', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1280, 820);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);

    final nodeOffsets = <String, List<double>>{
      '上城': <double>[0, 600, 0],
      '码头区': <double>[900, 0, 0],
      '灯塔': <double>[1800, 600, 0],
    };

    IdeWorldMapModel buildDynamicMap() {
      final raw = _buildPositionedWorldMapJson();
      final nodes = (raw['nodes'] as List<dynamic>)
          .cast<Map<String, dynamic>>();
      for (final node in nodes) {
        final id = node['id'].toString();
        final custom = nodeOffsets[id];
        if (custom != null) {
          node['offset'] = custom;
          node['globalCoord'] = custom;
          node['zLevel'] = custom[2];
        }
      }
      return IdeWorldMapModel.fromJson(raw);
    }

    final files = <String, String>{
      '世界书/设定/空间.yaml': '基准单位: 步\n',
      '世界书/地点/雾港/上城/上城.txt': '地点ID: 上城\n坐标: [0里, 2里]\n',
      '世界书/地点/雾港/码头区/码头区.txt': '地点ID: 码头区\n坐标: [3里, 0里]\n',
      '世界书/地点/雾港/灯塔/灯塔.txt': '地点ID: 灯塔\n坐标: [6里, 2里]\n',
    };
    final gateway = _WorldMapTestGateway(files: files);

    var currentMap = buildDynamicMap();
    late StateSetter hostSetState;

    await tester.pumpWidget(
      _wrapMapApp(
        child: Scaffold(
          body: StatefulBuilder(
            builder: (BuildContext context, StateSetter setState) {
              hostSetState = setState;
              return IdeWorldMapView(
                worldMap: currentMap,
                gateway: gateway,
                filesProvider: () => files,
                onOpenSource: (_, _) {},
                onSaveSpatialFiles: (Map<String, String> updated) async {
                  files.addAll(updated);
                  // 模拟异步写盘延迟后回传全新 worldMap
                  await Future<void>.delayed(const Duration(milliseconds: 24));
                  final last = gateway.spatialUpdateCalls.lastWhere(
                    (c) => c['action'] == 'setCoord',
                  );
                  final id = last['locationId'].toString();
                  final off = (last['offset'] as List<dynamic>)
                      .map((dynamic e) => (e as num).toDouble())
                      .toList();
                  nodeOffsets[id] = <double>[
                    off[0],
                    off[1],
                    off.length >= 3 ? off[2] : 0.0,
                  ];
                  hostSetState(() {
                    currentMap = buildDynamicMap();
                  });
                },
              );
            },
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // 分别从放大与缩小状态验证扩边，保留原有的放大态覆盖。
    final zoomOut = dragZoom.currentValue == '缩小';
    final zoomButton = find.byKey(
      Key(zoomOut ? 'ide-map-zoom-out' : 'ide-map-zoom-in'),
    );
    await tester.tap(zoomButton);
    await tester.tap(zoomButton);
    await tester.pumpAndSettle();

    final viewerFinder = find.byKey(const Key('ide-map-interactive-viewer'));
    final ctrl = tester
        .widget<InteractiveViewer>(viewerFinder)
        .transformationController!;
    if (!zoomOut) {
      final customMatrix = Matrix4.copy(ctrl.value);
      customMatrix.storage[12] += 28.0;
      customMatrix.storage[13] -= 16.0;
      ctrl.value = customMatrix;
      await tester.pumpAndSettle();
    }

    final scaleBefore = ctrl.value.storage[0];
    final zoomLabel = find.byKey(const Key('ide-map-zoom-pct'));
    final zoomBefore = tester.widget<Text>(zoomLabel).data;
    final scaleBar = find.byKey(const Key('ide-map-scale-bar-label'));
    final scaleBarBefore = tester.widget<Text>(scaleBar).data;
    if (zoomOut) {
      expect(scaleBefore, closeTo(0.672, 1e-6));
    }
    expect(zoomBefore, '${(scaleBefore * 100).round()}%');
    final cShangBefore = tester.getCenter(
      find.byKey(const Key('ide-map-node-marker-上城')),
    );
    final cDockBefore = tester.getCenter(
      find.byKey(const Key('ide-map-node-marker-码头区')),
    );
    final cLightBefore = tester.getCenter(
      find.byKey(const Key('ide-map-node-marker-灯塔')),
    );

    // 开启编辑模式，在边界内拖拽「灯塔」
    await tester.tap(find.byKey(const Key('ide-map-edit-toggle')));
    await tester.pumpAndSettle();

    final drag1 = await tester.startGesture(
      cLightBefore,
      kind: PointerDeviceKind.mouse,
    );
    await drag1.moveBy(const Offset(18, -12));
    await drag1.moveBy(const Offset(36, -24));
    await tester.pump();
    final cLightAtRelease = tester.getCenter(
      find.byKey(const Key('ide-map-node-marker-灯塔')),
    );
    expect((cLightAtRelease - cLightBefore).distance, greaterThan(20.0));
    await drag1.up();
    await tester.pumpAndSettle();

    // ① 缩放倍率严格不变（无 _needsFit 重置）
    expect(ctrl.value.storage[0], closeTo(scaleBefore, 1e-6));
    // ② 未拖动节点屏幕几何中心位移 < 0.5 px
    final cShangAfter1 = tester.getCenter(
      find.byKey(const Key('ide-map-node-marker-上城')),
    );
    final cDockAfter1 = tester.getCenter(
      find.byKey(const Key('ide-map-node-marker-码头区')),
    );
    expect((cShangAfter1 - cShangBefore).distance, lessThan(0.5));
    expect((cDockAfter1 - cDockBefore).distance, lessThan(0.5));
    // ③ 被拖节点精准停在松手屏幕位置（< 1.0 px）
    final cLightAfter1 = tester.getCenter(
      find.byKey(const Key('ide-map-node-marker-灯塔')),
    );
    expect((cLightAfter1 - cLightAtRelease).distance, lessThan(1.0));

    // ④ 向左上拖出原画布边界，触发 expandLeftPx > 0 & expandTopPx > 0 静默扩边平移补偿
    final drag2 = await tester.startGesture(
      cShangAfter1,
      kind: PointerDeviceKind.mouse,
    );
    for (var i = 0; i < 8; i++) {
      await drag2.moveBy(const Offset(-34, -26));
    }
    await tester.pump();
    final cShangAtRelease = tester.getCenter(
      find.byKey(const Key('ide-map-node-marker-上城')),
    );
    await drag2.up();
    await tester.pumpAndSettle();

    expect(tester.takeException(), isNull);
    expect(nodeOffsets['上城']![0], lessThan(-252.0));
    expect(nodeOffsets['上城']![1], greaterThan(852.0));
    final cDockAfter2 = tester.getCenter(
      find.byKey(const Key('ide-map-node-marker-码头区')),
    );
    final cLightAfter2 = tester.getCenter(
      find.byKey(const Key('ide-map-node-marker-灯塔')),
    );
    final cShangAfter2 = tester.getCenter(
      find.byKey(const Key('ide-map-node-marker-上城')),
    );
    expect((cDockAfter2 - cDockAfter1).distance, lessThan(0.5));
    expect((cLightAfter2 - cLightAfter1).distance, lessThan(0.5));
    expect((cShangAfter2 - cShangAtRelease).distance, lessThan(1.0));
    expect(tester.widget<Text>(zoomLabel).data, zoomBefore);
    expect(tester.widget<Text>(scaleBar).data, scaleBarBefore);
    expect(ctrl.value.getMaxScaleOnAxis(), closeTo(scaleBefore, 1e-6));

    // ⑤ 主动点击顶栏「适应画布」按钮后才解锁重算居中布局
    await tester.tap(find.byKey(const Key('ide-map-zoom-fit')));
    await tester.pumpAndSettle();
    expect(
      (ctrl.value.getMaxScaleOnAxis() - scaleBefore).abs(),
      greaterThan(0.05),
    );
  }, variant: dragZoom);

  Finder nodeMarker(String id) => find.byKey(Key('ide-map-node-marker-$id'));

  List<String> xyInputs(WidgetTester tester) => <String>[
    for (final axis in <String>['x', 'y'])
      tester
          .widget<TextField>(find.byKey(Key('ide-map-coord-input-$axis')))
          .controller!
          .text,
  ];

  Future<TestGesture> moveNode(WidgetTester tester, String id) async {
    final gesture = await tester.startGesture(
      tester.getCenter(nodeMarker(id)),
      kind: PointerDeviceKind.mouse,
    );
    await gesture.moveBy(const Offset(18, -12));
    await gesture.moveBy(const Offset(40, -30));
    await tester.pump();
    return gesture;
  }

  Future<void> openEditableMap(
    WidgetTester tester,
    _WorldMapTestGateway gateway, {
    Future<void> Function(Map<String, String>)? onSave,
  }) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1280, 820);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);
    await tester.pumpWidget(
      _wrapMapApp(
        child: Scaffold(
          body: IdeWorldMapView(
            worldMap: _buildVisualsModel(
              includeSpatialConfig: gateway.hasSpatialConfig,
              positioned: gateway.positioned,
            ).worldMap,
            gateway: gateway,
            filesProvider: () => gateway.files,
            onOpenSource: (_, _) {},
            initialEditMode: true,
            onSaveSpatialFiles: onSave,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  testWidgets('R2-v5 回归：取消空间初始化后节点归位且 X/Y 立即恢复', (WidgetTester tester) async {
    final gateway = _WorldMapTestGateway(
      files: <String, String>{},
      hasSpatialConfig: false,
      positioned: false,
    );
    await openEditableMap(tester, gateway);
    await tester.tap(nodeMarker('灯塔'));
    await tester.pumpAndSettle();
    final start = tester.getCenter(nodeMarker('灯塔'));
    final original = xyInputs(tester);

    final drag = await moveNode(tester, '灯塔');
    final preview = xyInputs(tester);
    expect(preview[0], isNot(original[0]));
    expect(preview[1], isNot(original[1]));
    await drag.up();
    await tester.pumpAndSettle();
    expect(
      find.byKey(const Key('ide-map-init-spatial-dialog')),
      findsOneWidget,
    );
    await tester.tap(find.byKey(const Key('ide-map-init-cancel-btn')));
    await tester.pump();

    expect(tester.getCenter(nodeMarker('灯塔')), start);
    expect(xyInputs(tester), original);
    expect(gateway.spatialUpdateCalls, isEmpty);
  });

  testWidgets('R3-v5 回归：手势取消恢复节点和 X/Y，下一次拖拽可以保存', (WidgetTester tester) async {
    final gateway = _WorldMapTestGateway(files: <String, String>{});
    await openEditableMap(tester, gateway);
    await tester.tap(nodeMarker('灯塔'));
    await tester.pumpAndSettle();
    final start = tester.getCenter(nodeMarker('灯塔'));
    final original = xyInputs(tester);

    final drag = await moveNode(tester, '灯塔');
    expect(tester.getCenter(nodeMarker('灯塔')), isNot(start));
    expect(xyInputs(tester), isNot(original));
    expect(find.byKey(const Key('ide-map-drag-preview')), findsOneWidget);
    await drag.cancel();
    await tester.pump();

    expect(tester.getCenter(nodeMarker('灯塔')), start);
    expect(xyInputs(tester), original);
    expect(find.byKey(const Key('ide-map-drag-preview')), findsNothing);
    expect(gateway.spatialUpdateCalls, isEmpty);

    final retry = await moveNode(tester, '灯塔');
    await retry.up();
    await tester.pumpAndSettle();
    expect(gateway.spatialUpdateCalls.single['locationId'], '灯塔');
  });

  testWidgets('R3-v5 回归：保存挂起期间另一节点无预览、无假落位，完成后可再次拖拽', (
    WidgetTester tester,
  ) async {
    final gateway = _WorldMapTestGateway(files: <String, String>{});
    final releaseSave = Completer<void>();
    await openEditableMap(
      tester,
      gateway,
      onSave: (updated) async {
        await releaseSave.future;
        gateway.files.addAll(updated);
      },
    );
    final lighthouseStart = tester.getCenter(nodeMarker('灯塔'));
    final first = await moveNode(tester, '上城');
    final upperTownDrop = tester.getCenter(nodeMarker('上城'));
    await first.up();
    await tester.pumpAndSettle();
    expect(gateway.spatialUpdateCalls.single['locationId'], '上城');
    expect(gateway.files, isEmpty);
    final savingInputs = xyInputs(tester);
    expect(
      tester
          .widget<TextField>(find.byKey(const Key('ide-map-coord-input-x')))
          .enabled,
      isFalse,
    );

    final blocked = await moveNode(tester, '灯塔');
    final blockedCenter = tester.getCenter(nodeMarker('灯塔'));
    final blockedInputs = xyInputs(tester);
    await blocked.up();
    await tester.pumpAndSettle();
    expect(tester.getCenter(nodeMarker('灯塔')), lighthouseStart);
    expect(blockedCenter, lighthouseStart);
    expect(blockedInputs, savingInputs);
    expect(gateway.spatialUpdateCalls.single['locationId'], '上城');

    releaseSave.complete();
    await tester.pumpAndSettle();
    expect(gateway.files.keys.single, endsWith('/上城/上城.txt'));
    expect(
      (tester.getCenter(nodeMarker('上城')) - upperTownDrop).distance,
      lessThan(1.0),
    );

    final retry = await moveNode(tester, '灯塔');
    await retry.up();
    await tester.pumpAndSettle();
    expect(
      gateway.spatialUpdateCalls.map((call) => call['locationId']),
      <String>['上城', '灯塔'],
    );
    expect(gateway.files, hasLength(2));
  });

  final presetEntry = ValueVariant<String>(<String>{'拖拽', '表单'});
  testWidgets('R4-v5 回归：先保存纯数字再套用古风预设，已定位节点保持原位', (WidgetTester tester) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1280, 820);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);
    final files = <String, String>{};
    final gateway = _WorldMapTestGateway(
      files: files,
      hasSpatialConfig: false,
      positioned: false,
    );
    final savedOffsets = <String, List<double>>{};
    await tester.pumpWidget(
      _wrapMapApp(
        child: Scaffold(
          body: StatefulBuilder(
            builder: (context, setState) {
              final raw = _buildPositionedWorldMapJson(
                includeSpatialConfig: gateway.hasSpatialConfig,
                positioned: false,
              );
              raw['hasAnySpatialFields'] = savedOffsets.isNotEmpty;
              for (final node
                  in (raw['nodes'] as List).cast<Map<String, dynamic>>()) {
                final saved = savedOffsets[node['id']];
                if (saved != null) {
                  node['positioned'] = true;
                  node['offset'] = saved;
                  node['globalCoord'] = saved;
                }
              }
              return IdeWorldMapView(
                worldMap: IdeWorldMapModel.fromJson(raw),
                gateway: gateway,
                filesProvider: () => files,
                onOpenSource: (_, _) {},
                initialEditMode: true,
                onSaveSpatialFiles: (updated) async {
                  files.addAll(updated);
                  final call = gateway.spatialUpdateCalls.last;
                  final id = call['locationId'] as String;
                  final offset = (call['offset'] as List)
                      .map((axis) => double.parse(axis.toString()))
                      .toList();
                  setState(() => savedOffsets[id] = offset);
                },
              );
            },
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final first = await moveNode(tester, '灯塔');
    await first.up();
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('ide-map-init-numeric-btn')));
    await tester.pumpAndSettle();
    final lighthouseBefore = tester.getCenter(nodeMarker('灯塔'));
    final lighthouseFile = files.keys.single;
    final savedLighthouseContent = files[lighthouseFile];
    expect(savedOffsets.keys.single, '灯塔');
    expect(files, isNot(contains(YggIdeSchema.fileSpatialDeclZh)));

    if (presetEntry.currentValue == '拖拽') {
      final second = await moveNode(tester, '码头区');
      await second.up();
    } else {
      await tester.tap(nodeMarker('码头区'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-map-coord-apply-btn')));
    }
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('ide-map-preset-ancient')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('ide-map-init-confirm-btn')));
    await tester.pumpAndSettle();

    expect(files, contains(YggIdeSchema.fileSpatialDeclZh));
    expect(savedOffsets, contains('码头区'));
    expect(files[lighthouseFile], savedLighthouseContent);
    expect(
      (tester.getCenter(nodeMarker('灯塔')) - lighthouseBefore).distance,
      lessThan(0.5),
    );
  }, variant: presetEntry);

  testWidgets('R2-v4 回归：无坐标旧世界书拖拽第 1 个节点双分支零洗牌（仅纯数字 / 古风预设逆变换）与 2× 截图实证', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(1360, 860);
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);
    await _loadCaptureFonts(tester);

    IdeWorldMapModel buildLegacyWorldMap({
      required bool hasSpatialConfig,
      required Map<String, List<double>> positionedOverrides,
    }) {
      final specs = <({String id, String type, String summary})>[
        (id: '上城', type: '街区', summary: '陡坡上的石砌街区，窄巷挡风。'),
        (id: '码头区', type: '街区', summary: '栈桥之间夹着晒网场，石阶旁留有潮痕。'),
        (id: '灯塔', type: '地标', summary: '灰石塔立在东岬，旋梯通向灯室。'),
        (id: '西市', type: '市集', summary: '晨间鱼获与干货交易之地。'),
        (id: '北关', type: '关隘', summary: '扼守陆路山谷的旧石关门。'),
      ];
      return IdeWorldMapModel.fromJson(<String, dynamic>{
        'hasSpatialConfig': hasSpatialConfig,
        'hasAnySpatialFields': positionedOverrides.isNotEmpty,
        'spatial': hasSpatialConfig
            ? <String, dynamic>{
                'baseUnit': '步',
                'units': <String, dynamic>{'步': 1, '丈': 2, '里': 300},
                'timeBase': '日',
                'defaultRate': '步行',
                'rates': <String, dynamic>{'步行': 6000, '骑行': 30000},
                'terrainFactors': <String, dynamic>{'官道': 0.8, '山路': 1.5},
              }
            : null,
        'spaces': <Map<String, dynamic>>[
          <String, dynamic>{
            'id': '__world__',
            'name': '世界',
            'rootNodeIds': specs.map((s) => s.id).toList(),
          },
        ],
        'timelinePoints': const <dynamic>[],
        'nodes': <Map<String, dynamic>>[
          for (final s in specs)
            <String, dynamic>{
              'id': s.id,
              'name': s.id,
              'type': s.type,
              'summary': s.summary,
              'parentId': null,
              'ancestors': const <String>[],
              'spaceId': '__world__',
              'independent': false,
              'positioned': positionedOverrides.containsKey(s.id),
              'offset': positionedOverrides[s.id],
              'globalCoord': positionedOverrides[s.id],
              'zLevel': positionedOverrides[s.id]?.elementAtOrNull(2) ?? 0.0,
              'missingParentCoord': false,
              'childrenIds': const <String>[],
              'directCharacters': const <String>[],
              'directEvents': const <dynamic>[],
              'file': '世界书/地点/雾港/${s.id}/${s.id}.txt',
              'line': 1,
            },
        ],
        'edges': const <dynamic>[],
        'characters': const <dynamic>[],
      });
    }

    // 分支 A：全未定位旧世界书拖拽第 1 个节点 -> 选择「仅保存纯数字坐标」
    final filesA = <String, String>{
      for (final id in const <String>['上城', '码头区', '灯塔', '西市', '北关'])
        '世界书/地点/雾港/$id/$id.txt': '地点ID: $id\n类型: 地标\n概况: 旧世界书无坐标。\n',
    };
    final gatewayA = _WorldMapTestGateway(
      files: filesA,
      hasSpatialConfig: false,
      positioned: false,
    );
    final positionedA = <String, List<double>>{};
    var mapA = buildLegacyWorldMap(
      hasSpatialConfig: false,
      positionedOverrides: positionedA,
    );
    late StateSetter setStateA;

    await tester.pumpWidget(
      _wrapMapApp(
        child: Scaffold(
          body: StatefulBuilder(
            builder: (BuildContext context, StateSetter setState) {
              setStateA = setState;
              return IdeWorldMapView(
                key: const ValueKey<String>('r2-v4-numeric'),
                worldMap: mapA,
                gateway: gatewayA,
                filesProvider: () => filesA,
                onOpenSource: (_, _) {},
                initialEditMode: true,
                onSaveSpatialFiles: (Map<String, String> updated) async {
                  filesA.addAll(updated);
                  final last = gatewayA.spatialUpdateCalls.lastWhere(
                    (c) => c['action'] == 'setCoord',
                  );
                  final id = last['locationId'].toString();
                  final off = (last['offset'] as List<dynamic>)
                      .map((dynamic e) => (e as num).toDouble())
                      .toList();
                  positionedA[id] = <double>[
                    off[0],
                    off[1],
                    off.length >= 3 ? off[2] : 0.0,
                  ];
                  setStateA(() {
                    mapA = buildLegacyWorldMap(
                      hasSpatialConfig: gatewayA.hasSpatialConfig,
                      positionedOverrides: positionedA,
                    );
                  });
                },
              );
            },
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    const unmovedIds = <String>['上城', '码头区', '西市', '北关'];
    final beforeA = <String, Offset>{
      for (final id in <String>[...unmovedIds, '灯塔'])
        id: tester.getCenter(find.byKey(Key('ide-map-node-marker-$id'))),
    };

    final dragA = await tester.startGesture(
      beforeA['灯塔']!,
      kind: PointerDeviceKind.mouse,
    );
    await dragA.moveBy(const Offset(36, -24));
    await dragA.moveBy(const Offset(36, -24));
    await tester.pump();
    final dropA = tester.getCenter(
      find.byKey(const Key('ide-map-node-marker-灯塔')),
    );
    await dragA.up();
    await tester.pumpAndSettle();

    expect(
      find.byKey(const Key('ide-map-init-spatial-dialog')),
      findsOneWidget,
    );
    await tester.tap(find.byKey(const Key('ide-map-init-numeric-btn')));
    await tester.pumpAndSettle();

    for (final id in unmovedIds) {
      final after = tester.getCenter(
        find.byKey(Key('ide-map-node-marker-$id')),
      );
      expect(
        (after - beforeA[id]!).distance,
        lessThan(0.5),
        reason: '纯数字分支下未定位节点「$id」必须原地冻结不得洗牌',
      );
      final marker = tester.widget<WorldMapNodeMarker>(
        find.byKey(Key('ide-map-node-marker-$id')),
      );
      expect(marker.shape, equals(WorldMapNodeShape.unpositioned));
    }
    final lightAfterA = tester.getCenter(
      find.byKey(const Key('ide-map-node-marker-灯塔')),
    );
    expect((lightAfterA - dropA).distance, lessThan(1.0));
    expect(
      tester
          .widget<WorldMapNodeMarker>(
            find.byKey(const Key('ide-map-node-marker-灯塔')),
          )
          .shape,
      equals(WorldMapNodeShape.standard),
    );

    // 分支 B：全未定位旧世界书拖拽第 1 个节点 -> 套用古风预设（等比逆变换 0 像素跳动 + 物理比例尺切为「里」）
    final filesB = <String, String>{
      for (final id in const <String>['上城', '码头区', '灯塔', '西市', '北关'])
        '世界书/地点/雾港/$id/$id.txt': '地点ID: $id\n类型: 地标\n概况: 旧世界书无坐标。\n',
    };
    final gatewayB = _WorldMapTestGateway(
      files: filesB,
      hasSpatialConfig: false,
      positioned: false,
    );
    final positionedB = <String, List<double>>{};
    var mapB = buildLegacyWorldMap(
      hasSpatialConfig: false,
      positionedOverrides: positionedB,
    );
    late StateSetter setStateB;

    await tester.pumpWidget(
      _wrapMapApp(
        child: Scaffold(
          body: StatefulBuilder(
            builder: (BuildContext context, StateSetter setState) {
              setStateB = setState;
              return IdeWorldMapView(
                key: const ValueKey<String>('r2-v4-ancient'),
                worldMap: mapB,
                gateway: gatewayB,
                filesProvider: () => filesB,
                onOpenSource: (_, _) {},
                initialEditMode: true,
                onSaveSpatialFiles: (Map<String, String> updated) async {
                  filesB.addAll(updated);
                  final last = gatewayB.spatialUpdateCalls.lastWhere(
                    (c) => c['action'] == 'setCoord',
                  );
                  final id = last['locationId'].toString();
                  final off = (last['offset'] as List<dynamic>)
                      .map((dynamic e) => (e as num).toDouble())
                      .toList();
                  positionedB[id] = <double>[
                    off[0],
                    off[1],
                    off.length >= 3 ? off[2] : 0.0,
                  ];
                  setStateB(() {
                    mapB = buildLegacyWorldMap(
                      hasSpatialConfig: gatewayB.hasSpatialConfig,
                      positionedOverrides: positionedB,
                    );
                  });
                },
              );
            },
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final scaleLabelBefore = tester
        .widget<Text>(find.byKey(const Key('ide-map-scale-bar-label')))
        .data!;
    expect(scaleLabelBefore, contains('单位'));

    final beforeB = <String, Offset>{
      for (final id in <String>[...unmovedIds, '灯塔'])
        id: tester.getCenter(find.byKey(Key('ide-map-node-marker-$id'))),
    };

    final dragB = await tester.startGesture(
      beforeB['灯塔']!,
      kind: PointerDeviceKind.mouse,
    );
    await dragB.moveBy(const Offset(36, -24));
    await dragB.moveBy(const Offset(36, -24));
    await tester.pump();
    final dropB = tester.getCenter(
      find.byKey(const Key('ide-map-node-marker-灯塔')),
    );
    await dragB.up();
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const Key('ide-map-preset-ancient')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('ide-map-init-confirm-btn')));
    await tester.pumpAndSettle();

    // 验证古风预设按平滑尺度（×300 -> 自然「里」尺度）写盘且其余未定位节点 0 洗牌、0 尺度崩塌
    final savedCoordB = positionedB['灯塔']!;
    expect(
      math.max(savedCoordB[0].abs(), savedCoordB[1].abs()),
      greaterThan(5000.0),
    );
    for (final id in unmovedIds) {
      final after = tester.getCenter(
        find.byKey(Key('ide-map-node-marker-$id')),
      );
      expect(
        (after - beforeB[id]!).distance,
        lessThan(0.5),
        reason: '古风预设分支下未定位节点「$id」必须原地冻结且零尺度跳动',
      );
      final marker = tester.widget<WorldMapNodeMarker>(
        find.byKey(Key('ide-map-node-marker-$id')),
      );
      expect(marker.shape, equals(WorldMapNodeShape.unpositioned));
    }
    final lightAfterB = tester.getCenter(
      find.byKey(const Key('ide-map-node-marker-灯塔')),
    );
    expect((lightAfterB - dropB).distance, lessThan(1.0));
    expect(
      tester
          .widget<WorldMapNodeMarker>(
            find.byKey(const Key('ide-map-node-marker-灯塔')),
          )
          .shape,
      equals(WorldMapNodeShape.standard),
    );
    final scaleLabelAfter = tester
        .widget<Text>(find.byKey(const Key('ide-map-scale-bar-label')))
        .data!;
    expect(scaleLabelAfter, contains('里'));

    // 等待保存提示条淡出后截取 2× 视觉证据 2
    await tester.pump(const Duration(seconds: 5));
    await tester.pumpAndSettle();
    expect(find.byType(SnackBar), findsNothing);
    await _captureScreenshot(tester, '02-unpositioned-drag-no-jump-2x.png');
  });

  testWidgets(
    'R3-v4 回归：编辑态右侧详情栏 X/Y/Z 高度编辑、非法单位内联报错、顶栏楼层下拉自动显现、窄分屏 0 溢出与 2× 截图实证',
    (WidgetTester tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(1360, 860);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);
      await _loadCaptureFonts(tester);

      final nodeOffsets = <String, List<double>>{
        '上城': <double>[0, 600, 0],
        '码头区': <double>[900, 0, 0],
        '灯塔': <double>[1800, 600, 0],
      };
      final nodeRawCoords = <String, List<String>>{
        '上城': <String>['0里', '2里'],
        '码头区': <String>['3里', '0里'],
        '灯塔': <String>['6里', '2里'],
      };

      IdeWorldMapModel buildMap() {
        final raw = _buildPositionedWorldMapJson();
        final nodes = (raw['nodes'] as List<dynamic>)
            .cast<Map<String, dynamic>>();
        for (final node in nodes) {
          final id = node['id'].toString();
          if (nodeOffsets.containsKey(id)) {
            final off = nodeOffsets[id]!;
            node['offset'] = off;
            node['globalCoord'] = off;
            node['rawCoord'] = nodeRawCoords[id];
            node['zLevel'] = off[2];
          }
        }
        return IdeWorldMapModel.fromJson(raw);
      }

      final files = <String, String>{
        '世界书/设定/空间.yaml': '基准单位: 步\n',
        '世界书/地点/雾港/上城/上城.txt': '地点ID: 上城\n坐标: [0里, 2里]\n',
        '世界书/地点/雾港/码头区/码头区.txt': '地点ID: 码头区\n坐标: [3里, 0里]\n',
        '世界书/地点/雾港/灯塔/灯塔.txt': '地点ID: 灯塔\n坐标: [6里, 2里]\n',
      };
      final gateway = _WorldMapTestGateway(files: files);

      var currentMap = buildMap();
      late StateSetter hostSetState;

      await tester.pumpWidget(
        _wrapMapApp(
          child: Scaffold(
            body: StatefulBuilder(
              builder: (BuildContext context, StateSetter setState) {
                hostSetState = setState;
                return IdeWorldMapView(
                  worldMap: currentMap,
                  gateway: gateway,
                  filesProvider: () => files,
                  onOpenSource: (_, _) {},
                  initialSelectedNodeId: '灯塔',
                  onSaveSpatialFiles: (Map<String, String> updated) async {
                    files.addAll(updated);
                    final lastCall = gateway.spatialUpdateCalls.lastWhere(
                      (c) => c['action'] == 'setCoord',
                    );
                    final targetId = lastCall['locationId'].toString();
                    final rawResp = await gateway.ideUpdateLocationSpatial(
                      filesJson: jsonEncode(files),
                      payloadJson: jsonEncode(lastCall),
                    );
                    gateway.spatialUpdateCalls.removeLast();
                    final parsed = jsonDecode(rawResp) as Map<String, dynamic>;
                    final resolved = (parsed['resolvedOffset'] as List<dynamic>)
                        .map((dynamic e) => (e as num).toDouble())
                        .toList();
                    final formatted =
                        (parsed['formattedCoord'] as List<dynamic>)
                            .map((dynamic e) => e.toString())
                            .toList();
                    nodeOffsets[targetId] = resolved;
                    nodeRawCoords[targetId] = formatted;
                    hostSetState(() {
                      currentMap = buildMap();
                    });
                  },
                );
              },
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // ① 浏览态下不渲染坐标编辑表单，且同层全 z=0 时不显现楼层下拉
      expect(find.byKey(const Key('ide-map-coord-editor')), findsNothing);
      expect(find.byKey(const Key('ide-map-floor-dropdown')), findsNothing);

      // ② 开启编辑模式，详情栏显现 X/Y/Z 表单并预填灯塔坐标
      await tester.tap(find.byKey(const Key('ide-map-edit-toggle')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ide-map-coord-editor')), findsOneWidget);
      expect(
        tester
            .widget<TextField>(find.byKey(const Key('ide-map-coord-input-x')))
            .controller
            ?.text,
        equals('6里'),
      );
      expect(
        tester
            .widget<TextField>(find.byKey(const Key('ide-map-coord-input-y')))
            .controller
            ?.text,
        equals('2里'),
      );
      expect(
        tester
            .widget<TextField>(find.byKey(const Key('ide-map-coord-input-z')))
            .controller
            ?.text,
        equals('0步'),
      );

      // ③ 输入非法未声明单位 -> 表单下方展示清晰内联错误提示，不崩溃、不写盘
      await tester.enterText(
        find.byKey(const Key('ide-map-coord-input-z')),
        '5英尺',
      );
      await tester.tap(find.byKey(const Key('ide-map-coord-apply-btn')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ide-map-coord-error')), findsOneWidget);
      expect(find.byKey(const Key('ide-map-floor-dropdown')), findsNothing);
      expect(tester.takeException(), isNull);

      // 记录修改 Z 前视角与节点屏幕位置
      final ctrl = tester
          .widget<InteractiveViewer>(
            find.byKey(const Key('ide-map-interactive-viewer')),
          )
          .transformationController!;
      final scaleBefore = ctrl.value.getMaxScaleOnAxis();
      final cLightBefore = tester.getCenter(
        find.byKey(const Key('ide-map-node-marker-灯塔')),
      );
      final cShangBefore = tester.getCenter(
        find.byKey(const Key('ide-map-node-marker-上城')),
      );

      // ④ 修改 Z 为「2丈」并提交 -> 正确调用引擎解析写盘、视角零跳动、顶栏楼层下拉立即自动显现
      await tester.enterText(
        find.byKey(const Key('ide-map-coord-input-z')),
        '2丈',
      );
      await tester.tap(find.byKey(const Key('ide-map-coord-apply-btn')));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('ide-map-coord-error')), findsNothing);
      final lastCall = gateway.spatialUpdateCalls.last;
      expect(lastCall['action'], equals('setCoord'));
      expect(lastCall['locationId'], equals('灯塔'));
      expect(lastCall['offset'], equals(<dynamic>['6里', '2里', '2丈']));

      // 视角与节点屏幕坐标纹丝不动
      expect(ctrl.value.getMaxScaleOnAxis(), closeTo(scaleBefore, 1e-6));
      expect(
        (tester.getCenter(find.byKey(const Key('ide-map-node-marker-灯塔'))) -
                cLightBefore)
            .distance,
        lessThan(0.5),
      );
      expect(
        (tester.getCenter(find.byKey(const Key('ide-map-node-marker-上城'))) -
                cShangBefore)
            .distance,
        lessThan(0.5),
      );

      // 顶栏「高度」楼层切换下拉自动显现并可立刻筛选楼层
      expect(find.byKey(const Key('ide-map-floor-dropdown')), findsOneWidget);
      await tester.tap(find.byKey(const Key('ide-map-floor-dropdown')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ide-map-floor-opt-0.0000')), findsOneWidget);
      expect(find.byKey(const Key('ide-map-floor-opt-4.0000')), findsOneWidget);
      await tester.tap(find.byKey(const Key('ide-map-floor-opt-4.0000')));
      await tester.pumpAndSettle();

      final shangOffOpacity = tester.widget<Opacity>(
        find
            .ancestor(
              of: find.byKey(const Key('ide-map-node-上城')),
              matching: find.byType(Opacity),
            )
            .first,
      );
      expect(shangOffOpacity.opacity, lessThan(0.5));

      // 切回「全部」高度并等待提示条淡出后截取 2× 视觉证据 1
      await tester.tap(find.byKey(const Key('ide-map-floor-dropdown')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-map-floor-opt-all')));
      await tester.pump(const Duration(seconds: 5));
      await tester.pumpAndSettle();
      expect(find.byType(SnackBar), findsNothing);
      await _captureScreenshot(tester, '01-edit-mode-xyz-and-floor-2x.png');

      // ⑤ 480×720 窄分屏编辑态底部详情卡展开 X/Y/Z 表单 -> 0 RenderFlex overflow
      tester.view.physicalSize = const Size(480, 720);
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(
        find.byKey(const Key('ide-map-coord-editor')),
        120,
        scrollable: find
            .descendant(
              of: find.byKey(const Key('ide-map-details-panel')),
              matching: find.byType(Scrollable),
            )
            .first,
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ide-map-coord-editor')), findsOneWidget);
      expect(tester.takeException(), isNull);

      // ⑥ 关闭编辑模式 -> 表单完整隐藏恢复浏览态清爽
      await tester.tap(find.byKey(const Key('ide-map-edit-toggle')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ide-map-coord-editor')), findsNothing);
    },
  );

  testWidgets(
    'YG-MAP-03A：SVG 底图精准对齐（< 0.5 px）、亮暗语义色切换、显隐与透明度调节、窄分屏 0 溢出与 2× 截图',
    (WidgetTester tester) async {
      await _loadCaptureFonts(tester);
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final files = <String, String>{
        '世界书/设定/空间.yaml': '基准单位: 步\n',
        '世界书/地点/地点.txt':
            '底图:\n  文件: wugang-terrain.svg\n  范围: [-2里, -2里, 8里, 4里]\n',
        '地图/wugang-terrain.svg': _wugangTerrainSvg,
      };
      final rootBasemap = <String, dynamic>{
        'file': 'wugang-terrain.svg',
        'rawBounds': const <String>['-2里', '-2里', '8里', '4里'],
        'boundsBase': const <double>[-600, -600, 2400, 1200],
        'valid': true,
      };
      final gateway = _WorldMapTestGateway(
        files: files,
        rootBasemap: rootBasemap,
      );
      final visuals = _buildVisualsModel(rootBasemap: rootBasemap);
      var themeMode = ThemeMode.light;
      late StateSetter hostSetState;

      await tester.pumpWidget(
        StatefulBuilder(
          builder: (BuildContext context, StateSetter setState) {
            hostSetState = setState;
            return _wrapMapApp(
              themeMode: themeMode,
              child: Scaffold(
                body: IdeWorldMapView(
                  worldMap: visuals.worldMap,
                  gateway: gateway,
                  filesProvider: () => files,
                  workspaceRootPath: '/tmp/wugang',
                  onOpenSource: (_, _) {},
                  initialSelectedNodeId: '上城',
                ),
              ),
            );
          },
        ),
      );
      await tester.pumpAndSettle();

      // 1. 验证 SVG 底图加载成功，且 3 个节点标记圆心与底图内物理坐标严格对齐（偏差 < 0.5 px）
      final customPaintFinder = find.byKey(const Key('ide-map-canvas-paint'));
      expect(customPaintFinder, findsOneWidget);
      final painterLight =
          tester.widget<CustomPaint>(customPaintFinder).painter!
              as WorldMapCanvasPainter;
      expect(painterLight.basemapSvg, isNotNull);
      expect(painterLight.basemapRect, isNotNull);
      expect(painterLight.basemapPalette?.isDark, isFalse);

      final paintBox = tester.renderObject<RenderBox>(customPaintFinder);
      final rect = painterLight.basemapRect!;
      const expectedSvgCoords = <String, Offset>{
        '上城': Offset(200, 200),
        '码头区': Offset(500, 400),
        '灯塔': Offset(800, 200),
      };
      for (final entry in expectedSvgCoords.entries) {
        final expectedLocal = Offset(
          rect.left + (entry.value.dx / 1000.0) * rect.width,
          rect.top + (entry.value.dy / 600.0) * rect.height,
        );
        final expectedGlobal = paintBox.localToGlobal(expectedLocal);
        final actualCenter = tester.getCenter(
          find.byKey(Key('ide-map-node-marker-${entry.key}')),
        );
        expect(
          (actualCenter - expectedGlobal).distance,
          lessThan(0.5),
          reason: '节点 ${entry.key} 圆心须与 SVG 底图坐标对齐误差 < 0.5 px',
        );
      }

      // 截取 2× 亮色 SVG 底图实证
      await _captureScreenshot(tester, '01-svg-basemap-light-2x.png');

      // 2. 切换深炭暗色主题 -> 同一 SVG 语义色板自动切换并截取 2× 暗色实证
      hostSetState(() => themeMode = ThemeMode.dark);
      await tester.pumpAndSettle();
      final painterDark =
          tester.widget<CustomPaint>(customPaintFinder).painter!
              as WorldMapCanvasPainter;
      expect(painterDark.basemapPalette?.isDark, isTrue);
      await _captureScreenshot(tester, '02-svg-basemap-dark-2x.png');

      // 切回亮色测试显隐与透明度，确认零视角跳动
      hostSetState(() => themeMode = ThemeMode.light);
      await tester.pumpAndSettle();
      final beforeCenter = tester.getCenter(
        find.byKey(const Key('ide-map-node-marker-上城')),
      );

      await tester.tap(find.byKey(const Key('ide-map-basemap-btn')));
      await tester.pumpAndSettle();
      final sliderFinder = find.byKey(
        const Key('ide-map-basemap-opacity-slider'),
      );
      expect(sliderFinder, findsOneWidget);
      await tester.drag(sliderFinder, const Offset(-80, 0));
      await tester.pumpAndSettle();
      final painterFaded =
          tester.widget<CustomPaint>(customPaintFinder).painter!
              as WorldMapCanvasPainter;
      expect(painterFaded.basemapOpacity, lessThan(0.92));

      await tester.tap(find.byKey(const Key('ide-map-basemap-toggle-visible')));
      await tester.pumpAndSettle();
      final painterHidden =
          tester.widget<CustomPaint>(customPaintFinder).painter!
              as WorldMapCanvasPainter;
      expect(painterHidden.basemapVisible, isFalse);
      expect(
        (tester.getCenter(find.byKey(const Key('ide-map-node-marker-上城'))) -
                beforeCenter)
            .distance,
        lessThan(0.5),
      );

      // 重新显示并在 480×720 窄分屏验证 0 RenderFlex overflow
      await tester.tap(find.byKey(const Key('ide-map-basemap-btn')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-map-basemap-toggle-visible')));
      await tester.pumpAndSettle();
      tester.view.physicalSize = const Size(480, 720);
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'YG-MAP-03A：位图底图异步解码对齐、缺失/非法底图温和可关闭提示与带底图锁定坐标系零跳动拖拽',
    (WidgetTester tester) async {
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      // 生成合法 100×60 PNG 位图字节
      final pngBytes = await tester.runAsync(() async {
        final rec = ui.PictureRecorder();
        final c = Canvas(rec);
        c.drawRect(
          const Rect.fromLTWH(0, 0, 100, 60),
          Paint()..color = const Color(0xFFEAE3D2),
        );
        c.drawCircle(
          const Offset(50, 30),
          12,
          Paint()..color = const Color(0xFFC8D8E4),
        );
        final pic = rec.endRecording();
        final img = await pic.toImage(100, 60);
        final bd = await img.toByteData(format: ui.ImageByteFormat.png);
        img.dispose();
        pic.dispose();
        return bd!.buffer.asUint8List();
      });

      final files = <String, String>{
        '世界书/设定/空间.yaml': '基准单位: 步\n',
        '世界书/地点/地点.txt':
            '底图:\n  文件: bay-photo.png\n  范围: [-2里, -2里, 8里, 4里]\n',
      };
      final validBitmapMeta = <String, dynamic>{
        'file': 'bay-photo.png',
        'rawBounds': const <String>['-2里', '-2里', '8里', '4里'],
        'boundsBase': const <double>[-600, -600, 2400, 1200],
        'valid': true,
      };
      final gateway = _WorldMapTestGateway(
        files: files,
        rootBasemap: validBitmapMeta,
      );
      gateway.binaryFiles['地图/bay-photo.png'] = pngBytes!;

      var currentMap = _buildVisualsModel(rootBasemap: validBitmapMeta).worldMap;
      late StateSetter hostSetState;

      await tester.pumpWidget(
        _wrapMapApp(
          child: Scaffold(
            body: StatefulBuilder(
              builder: (BuildContext context, StateSetter setState) {
                hostSetState = setState;
                return IdeWorldMapView(
                  worldMap: currentMap,
                  gateway: gateway,
                  filesProvider: () => files,
                  workspaceRootPath: '/tmp/wugang',
                  onOpenSource: (_, _) {},
                  onSaveSpatialFiles: (Map<String, String> updated) async {
                    files.addAll(updated);
                    hostSetState(() {
                      currentMap = _buildVisualsModel(
                        rootBasemap: gateway.rootBasemap,
                        lighthouseOffset: gateway.lastSavedLighthouseOffset,
                      ).worldMap;
                    });
                  },
                );
              },
            ),
          ),
        ),
      );
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 80)));
      await tester.pumpAndSettle();

      final customPaintFinder = find.byKey(const Key('ide-map-canvas-paint'));
      final painterBmp =
          tester.widget<CustomPaint>(customPaintFinder).painter!
              as WorldMapCanvasPainter;
      expect(painterBmp.basemapBitmap, isNotNull);
      expect(find.byKey(const Key('ide-map-basemap-error-banner')), findsNothing);

      // 验证带位图底图时拖拽「灯塔」：同层锁定坐标系零跳动（「上城」与「码头区」位置纹丝不动）
      await tester.tap(find.byKey(const Key('ide-map-edit-toggle')));
      await tester.pumpAndSettle();
      final shangBefore = tester.getCenter(
        find.byKey(const Key('ide-map-node-marker-上城')),
      );
      final dockBefore = tester.getCenter(
        find.byKey(const Key('ide-map-node-marker-码头区')),
      );
      final ppuBefore = painterBmp.layout.basePxPerWorldUnit;

      await tester.drag(
        find.byKey(const Key('ide-map-node-marker-灯塔')),
        const Offset(36, -24),
      );
      await tester.pumpAndSettle();

      final painterAfterDrag =
          tester.widget<CustomPaint>(customPaintFinder).painter!
              as WorldMapCanvasPainter;
      expect(painterAfterDrag.layout.basePxPerWorldUnit, closeTo(ppuBefore, 1e-6));
      expect(
        (tester.getCenter(find.byKey(const Key('ide-map-node-marker-上城'))) -
                shangBefore)
            .distance,
        lessThan(0.5),
      );
      expect(
        (tester.getCenter(find.byKey(const Key('ide-map-node-marker-码头区'))) -
                dockBefore)
            .distance,
        lessThan(0.5),
      );

      // 切换为缺失底图 -> 顶部显现可关闭温和提示条，且点击地点仍畅通无阻
      final missingMeta = <String, dynamic>{
        'file': 'missing.png',
        'rawBounds': const <String>['-2里', '-2里', '8里', '4里'],
        'boundsBase': const <double>[-600, -600, 2400, 1200],
        'valid': true,
      };
      hostSetState(() {
        gateway.rootBasemap = missingMeta;
        currentMap = _buildVisualsModel(rootBasemap: missingMeta).worldMap;
      });
      await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 50)));
      await tester.pumpAndSettle();

      expect(
        find.byKey(const Key('ide-map-basemap-error-banner')),
        findsOneWidget,
      );
      await tester.tap(find.byKey(const Key('ide-map-basemap-error-dismiss')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('ide-map-basemap-error-banner')),
        findsNothing,
      );
      await tester.tap(find.byKey(const Key('ide-map-node-marker-码头区')));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);

      // 切换为危险 SVG -> 安全拒收并温和提示不崩溃
      files['地图/evil.svg'] = '<svg><script>alert(1)</script></svg>';
      final evilMeta = <String, dynamic>{
        'file': 'evil.svg',
        'rawBounds': const <String>['-2里', '-2里', '8里', '4里'],
        'boundsBase': const <double>[-600, -600, 2400, 1200],
        'valid': true,
      };
      hostSetState(() {
        gateway.rootBasemap = evilMeta;
        currentMap = _buildVisualsModel(rootBasemap: evilMeta).worldMap;
      });
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('ide-map-basemap-error-banner')),
        findsOneWidget,
      );
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'YG-MAP-03A：导入底图、选用已有底图、两点/标尺/手动范围校准弹窗、移除底图与 2× 截图',
    (WidgetTester tester) async {
      await _loadCaptureFonts(tester);
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final files = <String, String>{
        '世界书/设定/空间.yaml': '基准单位: 步\n',
        '世界书/地点/地点.txt': '说明: 雾港地形。\n',
        '地图/existing-bay.svg': _wugangTerrainSvg,
      };
      final gateway = _WorldMapTestGateway(files: files);
      var currentMap = _buildVisualsModel().worldMap;
      late StateSetter hostSetState;

      await tester.pumpWidget(
        _wrapMapApp(
          child: Scaffold(
            body: StatefulBuilder(
              builder: (BuildContext context, StateSetter setState) {
                hostSetState = setState;
                return IdeWorldMapView(
                  worldMap: currentMap,
                  gateway: gateway,
                  filesProvider: () => files,
                  workspaceRootPath: '/tmp/wugang',
                  pickBasemapFileOverride: () async =>
                      '/tmp/external/wugang-terrain.svg',
                  onOpenSource: (_, _) {},
                  onSaveSpatialFiles: (Map<String, String> updated) async {
                    files.addAll(updated);
                    hostSetState(() {
                      currentMap = _buildVisualsModel(
                        rootBasemap: gateway.rootBasemap,
                      ).worldMap;
                    });
                  },
                );
              },
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 1. 点击顶栏底图按钮 → 导入底图 → 自动打开校准弹窗
      await tester.tap(find.byKey(const Key('ide-map-basemap-btn')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-map-basemap-import')));
      await tester.pumpAndSettle();

      expect(gateway.importedBasemaps, contains('地图/wugang-terrain.svg'));
      expect(
        find.byKey(const Key('ide-map-calibration-dialog')),
        findsOneWidget,
      );

      // 2. 两点校准：按实际等比 fitRect 精确点击 SVG (200, 200) 上城 与 (800, 200) 灯塔 位置
      final previewRect = tester.getRect(
        find.byKey(const Key('ide-map-calib-preview')),
      );
      const previewMargin = 12.0;
      final fitScale = math.min(
        (previewRect.width - previewMargin * 2) / 1000.0,
        (previewRect.height - previewMargin * 2) / 600.0,
      );
      final fitW = 1000.0 * fitScale;
      final fitH = 600.0 * fitScale;
      final fitLeft = previewRect.left + (previewRect.width - fitW) / 2;
      final fitTop = previewRect.top + (previewRect.height - fitH) / 2;
      await tester.tapAt(
        Offset(fitLeft + fitW * 0.2, fitTop + fitH * (200.0 / 600.0)),
      );
      await tester.pumpAndSettle();
      await tester.tapAt(
        Offset(fitLeft + fitW * 0.8, fitTop + fitH * (200.0 / 600.0)),
      );
      await tester.pumpAndSettle();

      // 绑定锚点 1 = 上城，锚点 2 = 灯塔 -> 触发 ideCalibrateBasemapBounds(two_points)
      await tester.tap(find.byKey(const Key('ide-map-calib-node-picker-0')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-map-calib-node-opt-0-上城')));
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const Key('ide-map-calib-node-picker-1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-map-calib-node-opt-1-灯塔')));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('ide-map-calib-result-box')), findsOneWidget);
      expect(
        gateway.calibrateCalls.any((c) => c['mode'] == 'two_points'),
        isTrue,
      );

      // 等待导入 SnackBar 消散后截取 2× 双点校准弹窗实证
      await tester.pump(const Duration(seconds: 5));
      await tester.pumpAndSettle();
      await _captureScreenshot(tester, '03-basemap-calibration-dialog-2x.png');

      // 3. 切换至「标尺校准」模式：点选两端并输入已知距离 10里
      await tester.tap(find.byKey(const Key('ide-map-calib-mode-ruler')));
      await tester.pumpAndSettle();
      await tester.tapAt(
        Offset(
          previewRect.left + previewRect.width * 0.25,
          previewRect.top + previewRect.height * 0.5,
        ),
      );
      await tester.pumpAndSettle();
      await tester.tapAt(
        Offset(
          previewRect.left + previewRect.width * 0.75,
          previewRect.top + previewRect.height * 0.5,
        ),
      );
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byKey(const Key('ide-map-calib-ruler-dist')),
        '10里',
      );
      await tester.pumpAndSettle();
      expect(gateway.calibrateCalls.any((c) => c['mode'] == 'ruler'), isTrue);

      // 4. 切换至「手动范围」模式填写 [-2里, -2里, 8里, 4里] 并保存
      await tester.tap(find.byKey(const Key('ide-map-calib-mode-manual')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const Key('ide-map-calib-west')), '-2里');
      await tester.enterText(find.byKey(const Key('ide-map-calib-south')), '-2里');
      await tester.enterText(find.byKey(const Key('ide-map-calib-east')), '8里');
      await tester.enterText(find.byKey(const Key('ide-map-calib-north')), '4里');
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-map-calib-save')));
      await tester.pumpAndSettle();

      expect(
        gateway.spatialUpdateCalls.any(
          (c) =>
              c['action'] == 'setBasemap' &&
              c['file'] == 'wugang-terrain.svg',
        ),
        isTrue,
      );
      expect(currentMap.rootBasemap?.file, 'wugang-terrain.svg');

      // 5. 测试「选用已有底图」列表
      await tester.tap(find.byKey(const Key('ide-map-basemap-btn')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-map-basemap-existing')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('ide-map-existing-basemap-dialog')),
        findsOneWidget,
      );
      expect(
        find.byKey(const Key('ide-map-existing-item-existing-bay.svg')),
        findsOneWidget,
      );
      await tester.tap(find.text('取消'));
      await tester.pumpAndSettle();

      // 6. 测试「移除底图」仅解除绑定，保留磁盘 SVG 原文件
      await tester.tap(find.byKey(const Key('ide-map-basemap-btn')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-map-basemap-remove')));
      await tester.pumpAndSettle();

      expect(
        gateway.spatialUpdateCalls.any((c) => c['action'] == 'clearBasemap'),
        isTrue,
      );
      expect(currentMap.rootBasemap, isNull);
      expect(files.containsKey('地图/wugang-terrain.svg'), isTrue);
    },
  );

  testWidgets(
    'YG-MAP-03A：桌面地图与内置 AI 助手协作（友好工具名、预填不自动发送、Agent 热刷新、资源管理器地图分区）与 2× 截图',
    (WidgetTester tester) async {
      await _loadCaptureFonts(tester);
      tester.view.physicalSize = const Size(1440, 860);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final files = <String, String>{
        '世界书/设定/空间.yaml': '基准单位: 步\n',
        '世界书/地点/地点.txt':
            '底图:\n  文件: wugang-terrain.svg\n  范围: [-2里, -2里, 8里, 4里]\n',
        '世界书/地点/雾港/上城/上城.txt': '地点ID: 上城\n坐标: [0里, 2里]\n',
        '地图/wugang-terrain.svg': _wugangTerrainSvg,
      };
      final rootBasemap = <String, dynamic>{
        'file': 'wugang-terrain.svg',
        'rawBounds': const <String>['-2里', '-2里', '8里', '4里'],
        'boundsBase': const <double>[-600, -600, 2400, 1200],
        'valid': true,
      };
      final gateway = _WorldMapTestGateway(
        files: files,
        rootBasemap: rootBasemap,
      );
      gateway.binaryFiles['地图/bay-photo.png'] = Uint8List.fromList(
        const <int>[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A],
      );
      final snapshot = IdeWorkspaceSnapshot(
        rootPath: '/tmp/wugang',
        title: '雾港志',
        fileCount: files.length + 1,
        nodes: <IdeFileNode>[
          const IdeFileNode(
            path: '世界书/地点/雾港/上城/上城.txt',
            name: '上城.txt',
            section: '世界书',
            isDir: false,
            size: 64,
            fingerprint: 'fp-1',
          ),
          const IdeFileNode(
            path: '地图/wugang-terrain.svg',
            name: 'wugang-terrain.svg',
            section: '地图',
            isDir: false,
            size: 1024,
            fingerprint: 'fp-svg',
          ),
          const IdeFileNode(
            path: '地图/bay-photo.png',
            name: 'bay-photo.png',
            section: '地图',
            isDir: false,
            size: 256,
            fingerprint: 'fp-png',
          ),
        ],
        files: files,
        fingerprints: const <String, String>{
          '世界书/地点/雾港/上城/上城.txt': 'fp-1',
          '地图/wugang-terrain.svg': 'fp-svg',
          '地图/bay-photo.png': 'fp-png',
        },
        recentProjects: const <RecentLocalProject>[],
      );

      final initialTurns = <AgentChatTurn>[
        AgentChatTurn(
          id: 'turn-map-draw-1',
          userPrompt: '请按当前坐标绘制一张雾港静态 SVG 地形底图，突出北崖丘陵与雾港外湾。',
          assistantText:
              '已先查询当前层物理范围与地点像素对照表，随后绘制并绑定了静态安全 SVG 地形底图，全部节点已对齐。',
          steps: 2,
          activities: <AgentActivityRecord>[
            AgentActivityRecord(
              id: 'call-canvas',
              kind: AgentActivityKind.tool,
              name: 'ygg_map_canvas',
              completed: true,
              ok: true,
              outputPreview: '0 0 1000 600',
            ),
            AgentActivityRecord(
              id: 'call-save',
              kind: AgentActivityKind.tool,
              name: 'ygg_map_save_svg_basemap',
              completed: true,
              ok: true,
              outputPreview: '地图/wugang-terrain.svg',
            ),
          ],
          changeSummary: const AgentTurnChangeSummary(
            snapshotId: 'snap-map-draw-1',
            createdAt: '2026-12-20T04:50:00Z',
            userPromptPreview: '绘制雾港静态 SVG 地形底图',
            files: <AgentFileChange>[
              AgentFileChange(
                path: '地图/wugang-terrain.svg',
                kind: AgentFileChangeKind.created,
                linesAdded: 46,
                linesRemoved: 0,
              ),
              AgentFileChange(
                path: '世界书/地点/地点.txt',
                kind: AgentFileChangeKind.modified,
                linesAdded: 3,
                linesRemoved: 1,
              ),
            ],
            rolledBack: false,
          ),
        ),
      ];

      final baseSettings = defaultAppSettings();
      final settings = AppSettings(
        themeMode: baseSettings.themeMode,
        themePreset: baseSettings.themePreset,
        fontSize: baseSettings.fontSize,
        lineHeight: baseSettings.lineHeight,
        primaryModel: const ModelProfile(
          baseUrl: 'https://api.example.test/v1',
          model: 'claude-3-7-sonnet',
          apiKey: 'sk-test',
          temperature: 0.8,
          maxTokens: null,
          reasoningEffort: null,
          availableModels: <String>['claude-3-7-sonnet'],
        ),
        separateBookkeeper: baseSettings.separateBookkeeper,
        bookkeeperModel: baseSettings.bookkeeperModel,
        bookkeeperResponseMode: baseSettings.bookkeeperResponseMode,
        recentLocalProjects: baseSettings.recentLocalProjects,
        allowEditBuiltinSkills: baseSettings.allowEditBuiltinSkills,
      );

      await tester.pumpWidget(
        _wrapMapApp(
          child: IdeShellPage(
            gateway: gateway,
            appDataDir: '/tmp/app',
            settings: settings,
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            initialRootPath: '/tmp/wugang',
            initialSnapshot: snapshot,
            initialInspection: IdeInspectionResult.empty(),
            initialVisuals: _buildVisualsModel(rootBasemap: rootBasemap),
            initialOpenVisualTab: IdeVisualTab.worldMap,
            initialSidebarExpanded: true,
            initialSidebarSection: WorkbenchSidebarSection.files,
            initialAgentExpanded: true,
            initialAgentTurns: initialTurns,
            enableExternalPolling: false,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 1. 确认左侧资源管理器出现「地图」分区与文件，右侧 AI 助手展示友好中文地图工具名与改动卡片
      expect(
        find.byKey(const Key('ide-tree-file-地图/wugang-terrain.svg')),
        findsOneWidget,
      );
      expect(
        find.byKey(const Key('ide-tree-file-地图/bay-photo.png')),
        findsOneWidget,
      );
      expect(find.textContaining('读取地图坐标'), findsOneWidget);
      expect(find.textContaining('保存 SVG 底图'), findsOneWidget);
      final changeToggle = find.byKey(
        const Key('agent-change-toggle-snap-map-draw-1'),
      );
      await tester.ensureVisible(changeToggle);
      await tester.tap(changeToggle);
      await tester.pumpAndSettle();
      expect(find.text('地图/wugang-terrain.svg'), findsWidgets);

      // 收起地图自带右侧详情抽屉并自适应画布，让地图底图与右侧内置 AI 助手并排清晰呈现
      await tester.tap(find.byKey(const Key('ide-map-details-toggle')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-map-zoom-fit')));
      await tester.pumpAndSettle();

      // 截取 2× 桌面双窗格（地图底图 + 内置 AI 助手绘图与改动审阅卡）实证
      await _captureScreenshot(tester, '04-map-and-agent-drawing-2x.png');

      // 2. 点击资源管理器中的位图文件 -> 提示去地图视图查看，不打开源码标签页
      await tester.tap(find.byKey(const Key('ide-tree-file-地图/bay-photo.png')));
      await tester.pumpAndSettle();
      expect(find.text('请在地图视图查看或校准此底图'), findsOneWidget);

      // 3. 点击资源管理器中的 .svg 文件 -> 以文本方式打开且隐藏「表单」切换项
      await tester.tap(
        find.byKey(const Key('ide-tree-file-地图/wugang-terrain.svg')),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ide-view-yaml-btn')), findsOneWidget);
      expect(find.byKey(const Key('ide-view-form-btn')), findsNothing);

      // 4. 切回地图标签页，先收起 AI 助手，再点击「用助手绘制底图」-> 展开并预填但不自动发送
      await tester.tap(find.byKey(const Key('wb-toggle-agent')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('地图').last);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-map-basemap-btn')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-map-basemap-draw-agent')));
      await tester.pumpAndSettle();

      expect(gateway.agentRunCalls, 0);
      final agentInput = tester.widget<TextField>(
        find.byKey(const Key('agent-prompt-input')),
      );
      expect(agentInput.controller?.text, contains('ygg_map_canvas'));
      expect(agentInput.controller?.text, contains('ygg_map_save_svg_basemap'));

      // 清空底部提示条后触发发送，验证 Agent 轮次写盘更新 SVG 时地图画布零操作即时热刷新
      ScaffoldMessenger.of(
        tester.element(find.byKey(const Key('ide-shell-page'))),
      ).clearSnackBars();
      await tester.pumpAndSettle();
      final paintFinder = find.byKey(const Key('ide-map-canvas-paint'));
      final hashBefore =
          (tester.widget<CustomPaint>(paintFinder).painter!
                  as WorldMapCanvasPainter)
              .basemapSvg!
              .contentHash;
      gateway.onMockAgentMutate = () {
        files['地图/wugang-terrain.svg'] = _wugangTerrainSvg.replaceFirst(
          '</svg>',
          '<circle cx="500" cy="300" r="14" fill="var(--ygg-accent, #a36a2b)"/></svg>',
        );
      };
      await tester.tap(find.byKey(const Key('agent-send-button')));
      await tester.pumpAndSettle();
      expect(gateway.agentRunCalls, 1);
      final hashAfter =
          (tester.widget<CustomPaint>(paintFinder).painter!
                  as WorldMapCanvasPainter)
              .basemapSvg!
              .contentHash;
      expect(hashAfter, isNot(equals(hashBefore)));
    },
  );

  testWidgets(
    'YG-MAP-03A：位图校准弹窗持有独立 ui.Image 克隆，开启期间刷新 basemapAssetRevision 标点与关闭零异常无泄漏',
    (WidgetTester tester) async {
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final pngBytes = await tester.runAsync(() async {
        final rec = ui.PictureRecorder();
        final c = Canvas(rec);
        c.drawRect(
          const Rect.fromLTWH(0, 0, 160, 100),
          Paint()..color = const Color(0xFFEAE3D2),
        );
        c.drawCircle(
          const Offset(40, 40),
          14,
          Paint()..color = const Color(0xFFA36A2B),
        );
        c.drawCircle(
          const Offset(120, 60),
          14,
          Paint()..color = const Color(0xFF273847),
        );
        final pic = rec.endRecording();
        final img = await pic.toImage(160, 100);
        final bd = await img.toByteData(format: ui.ImageByteFormat.png);
        img.dispose();
        pic.dispose();
        return bd!.buffer.asUint8List();
      });

      final files = <String, String>{
        '世界书/设定/空间.yaml': '基准单位: 步\n',
        '世界书/地点/地点.txt':
            '底图:\n  文件: bay-photo.png\n  范围: [-2里, -2里, 8里, 4里]\n',
      };
      final validBitmapMeta = <String, dynamic>{
        'file': 'bay-photo.png',
        'rawBounds': const <String>['-2里', '-2里', '8里', '4里'],
        'boundsBase': const <double>[-600, -600, 2400, 1200],
        'valid': true,
      };
      final gateway = _WorldMapTestGateway(
        files: files,
        rootBasemap: validBitmapMeta,
      );
      gateway.binaryFiles['地图/bay-photo.png'] = pngBytes!;

      var currentMap = _buildVisualsModel(rootBasemap: validBitmapMeta).worldMap;
      var assetRevision = 0;
      late StateSetter hostSetState;

      await tester.pumpWidget(
        _wrapMapApp(
          child: Scaffold(
            body: StatefulBuilder(
              builder: (BuildContext context, StateSetter setState) {
                hostSetState = setState;
                return IdeWorldMapView(
                  worldMap: currentMap,
                  gateway: gateway,
                  filesProvider: () => files,
                  workspaceRootPath: '/tmp/wugang',
                  basemapAssetRevision: assetRevision,
                  onOpenSource: (_, _) {},
                  onSaveSpatialFiles: (Map<String, String> updated) async {
                    files.addAll(updated);
                    hostSetState(() {
                      currentMap = _buildVisualsModel(
                        rootBasemap: gateway.rootBasemap,
                      ).worldMap;
                    });
                  },
                );
              },
            ),
          ),
        ),
      );
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 80)),
      );
      await tester.pumpAndSettle();

      final canvasFinder = find.byKey(const Key('ide-map-canvas-paint'));
      final viewBitmap1 =
          (tester.widget<CustomPaint>(canvasFinder).painter!
                  as WorldMapCanvasPainter)
              .basemapBitmap;
      expect(viewBitmap1, isNotNull);
      expect(viewBitmap1!.debugDisposed, isFalse);

      // 1. 打开位图校准弹窗，校验其持有独立 clone 句柄
      await tester.tap(find.byKey(const Key('ide-map-basemap-btn')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-map-basemap-calibrate')));
      await tester.pumpAndSettle();

      expect(
        find.byKey(const Key('ide-map-calibration-dialog')),
        findsOneWidget,
      );
      final dialogBitmap1 = tester
          .widget<IdeWorldMapBasemapCalibrationDialog>(
            find.byType(IdeWorldMapBasemapCalibrationDialog),
          )
          .bitmapImage;
      expect(dialogBitmap1, isNotNull);
      expect(identical(dialogBitmap1, viewBitmap1), isFalse);
      expect(dialogBitmap1!.debugDisposed, isFalse);

      // 2. 弹窗打开期间宿主递增 basemapAssetRevision 触发底层释放并异步重载底图
      hostSetState(() {
        assetRevision++;
      });
      await tester.pump();
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 80)),
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(viewBitmap1.debugDisposed, isTrue);
      expect(dialogBitmap1.debugDisposed, isFalse);

      // 3. 在弹窗预览区点击标定两点、绑定节点并保存，全程 0 异常且关闭后独立句柄正确释放
      final previewRect = tester.getRect(
        find.byKey(const Key('ide-map-calib-preview')),
      );
      await tester.tapAt(
        Offset(
          previewRect.left + previewRect.width * 0.25,
          previewRect.top + previewRect.height * 0.35,
        ),
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);

      await tester.tapAt(
        Offset(
          previewRect.left + previewRect.width * 0.75,
          previewRect.top + previewRect.height * 0.35,
        ),
      );
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);

      await tester.tap(find.byKey(const Key('ide-map-calib-node-picker-0')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-map-calib-node-opt-0-上城')));
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const Key('ide-map-calib-node-picker-1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-map-calib-node-opt-1-灯塔')));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('ide-map-calib-result-box')), findsOneWidget);
      await tester.tap(find.byKey(const Key('ide-map-calib-save')));
      // 逐帧推进弹窗淡出动画，确保退场期间不会对已释放句柄重绘
      await tester.pump(const Duration(milliseconds: 50));
      expect(tester.takeException(), isNull);
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(dialogBitmap1.debugDisposed, isTrue);
      expect(
        gateway.spatialUpdateCalls.any(
          (c) => c['action'] == 'setBasemap' && c['file'] == 'bay-photo.png',
        ),
        isTrue,
      );

      // 4. 再次打开弹窗、刷新 basemapAssetRevision 后点击预览并取消关闭，同样 0 异常且无泄漏
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 80)),
      );
      await tester.pumpAndSettle();
      final viewBitmap2 =
          (tester.widget<CustomPaint>(canvasFinder).painter!
                  as WorldMapCanvasPainter)
              .basemapBitmap;
      expect(viewBitmap2, isNotNull);

      await tester.tap(find.byKey(const Key('ide-map-basemap-btn')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-map-basemap-calibrate')));
      await tester.pumpAndSettle();

      final dialogBitmap2 = tester
          .widget<IdeWorldMapBasemapCalibrationDialog>(
            find.byType(IdeWorldMapBasemapCalibrationDialog),
          )
          .bitmapImage;
      expect(dialogBitmap2, isNotNull);
      expect(identical(dialogBitmap2, viewBitmap2), isFalse);

      hostSetState(() {
        assetRevision++;
      });
      await tester.pump();
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 80)),
      );
      await tester.pumpAndSettle();
      expect(viewBitmap2!.debugDisposed, isTrue);
      expect(dialogBitmap2!.debugDisposed, isFalse);

      final previewRect2 = tester.getRect(
        find.byKey(const Key('ide-map-calib-preview')),
      );
      await tester.tapAt(previewRect2.center);
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);

      await tester.tap(find.byKey(const Key('ide-map-calib-cancel')));
      await tester.pump(const Duration(milliseconds: 50));
      expect(tester.takeException(), isNull);
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(dialogBitmap2.debugDisposed, isTrue);
    },
  );

  test(
    'YG-MAP-03B2-v2：computeMapNodeVisualScale 缩放阻尼与 computeVisibleMapLabelIds 优先级/防碰撞',
    () {
      expect(computeMapNodeVisualScale(0.5), 1.0);
      expect(computeMapNodeVisualScale(1.0), 1.0);
      expect(
        computeMapNodeVisualScale(3.0),
        closeTo(1.0 / math.pow(3.0, 0.82), 1e-6),
      );
      expect(computeMapNodeVisualScale(8.0), 0.28);

      IdeWorldMapNode makeNode(
        String id, {
        bool positioned = true,
        List<String> childrenIds = const <String>[],
        bool independent = false,
      }) {
        return IdeWorldMapNode(
          id: id,
          name: id,
          type: childrenIds.isNotEmpty ? '州郡' : '城邑',
          summary: '',
          parentId: null,
          ancestors: const <String>[],
          spaceId: '__world__',
          independent: independent,
          positioned: positioned,
          offset: positioned ? const <double>[0, 0] : null,
          globalCoord: positioned ? const <double>[0, 0] : null,
          origin: const <double>[0, 0, 0],
          rawCoord: positioned ? const <String>['0', '0'] : null,
          zLevel: 0,
          missingParentCoord: false,
          childrenIds: childrenIds,
          directCharacters: const <String>[],
          directEvents: const <IdeWorldMapDirectEvent>[],
          file: '世界书/地点/$id.txt',
          line: 1,
        );
      }

      final hub = makeNode('洛阳枢纽', childrenIds: const <String>['北宫']);
      final leafActive = makeNode('东市集');
      final leafQuiet = makeNode('西郊寨');
      final leafUnpos = makeNode('未名营', positioned: false);
      final positions = <String, Offset>{
        '洛阳枢纽': const Offset(200, 200),
        '东市集': const Offset(224, 202),
        '西郊寨': const Offset(240, 204),
        '未名营': const Offset(212, 206),
      };
      final nodes = <IdeWorldMapNode>[leafUnpos, leafQuiet, leafActive, hub];

      // 缩览态 0.78×：密集拥挤仅保留最高优先级枢纽标签
      final overview = computeVisibleMapLabelIds(
        nodes: nodes,
        nodePositions: positions,
        scale: 0.78,
        activityCounts: const <String, int>{'东市集': 3, '西郊寨': 0},
      );
      expect(overview, contains('洛阳枢纽'));
      expect(overview, isNot(contains('西郊寨')));
      expect(overview, isNot(contains('未名营')));

      // 悬停或选中低优先级节点：无条件显示该节点标签
      final hovered = computeVisibleMapLabelIds(
        nodes: nodes,
        nodePositions: positions,
        scale: 0.78,
        hoveredNodeId: '西郊寨',
        selectedNodeId: '未名营',
      );
      expect(hovered, contains('西郊寨'));
      expect(hovered, contains('未名营'));

      // 放大至 3.0×：阻尼缩放拉开屏幕间距，邻近节点标签平滑浮现
      final separatedPositions = <String, Offset>{
        '洛阳枢纽': const Offset(200, 200),
        '东市集': const Offset(258, 200),
        '西郊寨': const Offset(316, 200),
        '未名营': const Offset(374, 200),
      };
      final atOne = computeVisibleMapLabelIds(
        nodes: nodes,
        nodePositions: separatedPositions,
        scale: 1.0,
      );
      expect(atOne.length, lessThan(4));
      final zoomedIn = computeVisibleMapLabelIds(
        nodes: nodes,
        nodePositions: separatedPositions,
        scale: 3.0,
      );
      expect(zoomedIn, containsAll(<String>['洛阳枢纽', '东市集', '西郊寨', '未名营']));

      // 活跃度优先级：同层叶子节点，活跃数高者优先于低者
      final pair = <IdeWorldMapNode>[makeNode('甲营'), makeNode('乙营')];
      final pairPos = <String, Offset>{
        '甲营': const Offset(100, 100),
        '乙营': const Offset(110, 100),
      };
      final pairVisible = computeVisibleMapLabelIds(
        nodes: pair,
        nodePositions: pairPos,
        scale: 0.78,
        activityCounts: const <String, int>{'甲营': 0, '乙营': 5},
      );
      expect(pairVisible, equals(<String>{'乙营'}));
    },
  );

  testWidgets(
    'YG-MAP-03B2-v2：悬停隐藏标签节点即时显现并置顶、传入画布高亮端点',
    (WidgetTester tester) async {
      tester.view.physicalSize = const Size(1280, 900);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final worldMap = IdeWorldVisualsModel.parse(
        jsonEncode(<String, dynamic>{
          'ok': true,
          'worldTree': <String, dynamic>{
            'nodes': const <dynamic>[],
            'edges': const <dynamic>[],
            'worldlines': const <dynamic>[],
          },
          'relationGraph': <String, dynamic>{
            'nodes': const <dynamic>[],
            'edges': const <dynamic>[],
          },
          'characterProfiles': const <dynamic>[],
          'meta': <String, dynamic>{
            'worldlines': const <dynamic>[],
            'openingPlans': const <dynamic>[],
            'locations': const <dynamic>[],
          },
          'worldMap': <String, dynamic>{
            'hasSpatialConfig': true,
            'hasAnySpatialFields': true,
            'spatial': <String, dynamic>{
              'baseUnit': '步',
              'units': <String, dynamic>{'步': 1, '里': 300},
              'timeBase': '日',
              'defaultRate': '步行',
              'rates': <String, dynamic>{'步行': 15000},
              'terrainFactors': <String, dynamic>{
                '官道': 0.8,
                '山路': 1.5,
                '水路': 0.7,
              },
            },
            'spaces': <Map<String, dynamic>>[
              <String, dynamic>{
                'id': '__world__',
                'name': '世界',
                'rootNodeIds': <String>['主城', '近营', '远津'],
              },
            ],
            'timelinePoints': const <Map<String, dynamic>>[],
            'nodes': <Map<String, dynamic>>[
              <String, dynamic>{
                'id': '主城',
                'name': '主城',
                'type': '城邑',
                'summary': '',
                'parentId': null,
                'ancestors': const <String>[],
                'spaceId': '__world__',
                'independent': false,
                'positioned': true,
                'offset': const <double>[0, 0],
                'globalCoord': const <double>[0, 0],
                'zLevel': 0,
                'missingParentCoord': false,
                'childrenIds': const <String>['内殿'],
                'directCharacters': const <String>[],
                'directEvents': const <Map<String, dynamic>>[],
                'file': '世界书/地点/主城/主城.txt',
                'line': 1,
              },
              <String, dynamic>{
                'id': '内殿',
                'name': '内殿',
                'type': '宫殿',
                'summary': '',
                'parentId': '主城',
                'ancestors': const <String>['主城'],
                'spaceId': '__world__',
                'independent': false,
                'positioned': true,
                'offset': const <double>[0, 0],
                'globalCoord': const <double>[0, 0],
                'zLevel': 0,
                'missingParentCoord': false,
                'childrenIds': const <String>[],
                'directCharacters': const <String>[],
                'directEvents': const <Map<String, dynamic>>[],
                'file': '世界书/地点/主城/内殿.txt',
                'line': 1,
              },
              <String, dynamic>{
                'id': '近营',
                'name': '近营',
                'type': '军营',
                'summary': '',
                'parentId': null,
                'ancestors': const <String>[],
                'spaceId': '__world__',
                'independent': false,
                'positioned': true,
                'offset': const <double>[12000, 0],
                'globalCoord': const <double>[12000, 0],
                'zLevel': 0,
                'missingParentCoord': false,
                'childrenIds': const <String>[],
                'directCharacters': const <String>[],
                'directEvents': const <Map<String, dynamic>>[],
                'file': '世界书/地点/近营.txt',
                'line': 1,
              },
              <String, dynamic>{
                'id': '远津',
                'name': '远津',
                'type': '渡口',
                'summary': '',
                'parentId': null,
                'ancestors': const <String>[],
                'spaceId': '__world__',
                'independent': false,
                'positioned': true,
                'offset': const <double>[180000, 0],
                'globalCoord': const <double>[180000, 0],
                'zLevel': 0,
                'missingParentCoord': false,
                'childrenIds': const <String>[],
                'directCharacters': const <String>[],
                'directEvents': const <Map<String, dynamic>>[],
                'file': '世界书/地点/远津.txt',
                'line': 1,
              },
            ],
            'edges': <Map<String, dynamic>>[
              <String, dynamic>{
                'from': '主城',
                'to': '近营',
                'terrain': '山路',
                'terrainFactor': 1.5,
                'bidirectional': true,
                'crossSpace': false,
                'measured': true,
                'physicalDistanceBase': 180.0,
                'physicalDistanceText': '0.6里',
                'effectiveDistanceBase': 270.0,
                'effectiveDistanceText': '0.9里',
                'durationText': '',
              },
              <String, dynamic>{
                'from': '主城',
                'to': '远津',
                'terrain': '水路',
                'terrainFactor': 0.7,
                'bidirectional': true,
                'crossSpace': false,
                'measured': true,
                'physicalDistanceBase': 180000.0,
                'physicalDistanceText': '600里',
                'effectiveDistanceBase': 126000.0,
                'effectiveDistanceText': '420里',
                'durationText': '',
              },
            ],
            'characters': const <Map<String, dynamic>>[],
          },
        }),
      ).worldMap;

      final gateway = _WorldMapTestGateway(files: const <String, String>{});
      await tester.pumpWidget(
        _wrapMapApp(
          themeMode: ThemeMode.dark,
          child: Scaffold(
            body: IdeWorldMapView(
              worldMap: worldMap,
              gateway: gateway,
              filesProvider: () => const <String, String>{},
              initialSelectedNodeId: '主城',
              onOpenSource: (_, _) {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 默认下「近营」因紧贴主城枢纽且优先级较低，其静态文字标签被防碰撞隐藏，但热区仍在
      final nearNodeFinder = find.byKey(const Key('ide-map-node-近营'));
      expect(nearNodeFinder, findsOneWidget);
      expect(
        find.descendant(of: nearNodeFinder, matching: find.text('近营')),
        findsNothing,
      );

      // 悬停到「近营」热区：标签显现，hoveredNodeId 传给 painter，且槽位提升到最顶层
      final gesture = await tester.createGesture(
        kind: PointerDeviceKind.mouse,
      );
      addTearDown(gesture.removePointer);
      await gesture.addPointer(location: Offset.zero);
      await tester.pump();
      await gesture.moveTo(tester.getCenter(nearNodeFinder));
      await tester.pumpAndSettle();

      expect(
        find.descendant(of: nearNodeFinder, matching: find.text('近营')),
        findsOneWidget,
      );
      final canvasPainter =
          tester.widget<CustomPaint>(find.byKey(const Key('ide-map-canvas-paint')))
              .painter!
              as WorldMapCanvasPainter;
      expect(canvasPainter.selectedNodeId, '主城');
      expect(canvasPainter.hoveredNodeId, '近营');

      final stack = tester.widget<Stack>(
        find
            .ancestor(
              of: find.byKey(const Key('ide-map-node-slot-近营')),
              matching: find.byType(Stack),
            )
            .first,
      );
      expect(stack.children.last.key, const Key('ide-map-node-slot-近营'));
    },
  );

  testWidgets(
    'YG-MAP-03B2-v2：真实《三国演义》9大州世界根、司隶与洛阳分层底图暗/亮渲染并输出 4 张 2× 截图',
    (WidgetTester tester) async {
      await _loadCaptureFonts(tester);
      tester.view.physicalSize = const Size(1280, 900);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final tianxiaSvg = File('../examples/three-kingdoms/maps/天下.svg').readAsStringSync();
      final siliSvg = File('../examples/three-kingdoms/maps/司隶.svg').readAsStringSync();
      final youzhouSvg = File('../examples/three-kingdoms/maps/幽州.svg').readAsStringSync();
      final luoyangSvg = File('../examples/three-kingdoms/maps/洛阳.svg').readAsStringSync();
      final zhuojunSvg = File('../examples/three-kingdoms/maps/涿郡.svg').readAsStringSync();
      final files = <String, String>{
        '世界书/设定/空间.yaml': '基准单位: 步\n',
        '地图/天下.svg': tianxiaSvg,
        '地图/司隶.svg': siliSvg,
        '地图/幽州.svg': youzhouSvg,
        '地图/洛阳.svg': luoyangSvg,
        '地图/涿郡.svg': zhuojunSvg,
      };
      final gateway = _SanguoMapTestGateway(files: files);

      Map<String, dynamic> node(
        String id,
        String type,
        List<double>? offset, {
        String? parentId,
        List<String> ancestors = const <String>[],
        List<String> childrenIds = const <String>[],
        List<double>? globalCoord,
        Map<String, dynamic>? basemap,
      }) {
        final positioned = offset != null;
        return <String, dynamic>{
          'id': id,
          'name': id,
          'type': type,
          'summary': '',
          'parentId': parentId,
          'ancestors': ancestors,
          'spaceId': '__world__',
          'independent': false,
          'positioned': positioned,
          'offset': offset,
          'globalCoord': globalCoord ?? offset,
          'zLevel': 0,
          'missingParentCoord': false,
          'childrenIds': childrenIds,
          'directCharacters': const <String>[],
          'directEvents': const <Map<String, dynamic>>[],
          'basemap': basemap,
          'file': '世界书/地点/$id.txt',
          'line': 1,
        };
      }

      Map<String, dynamic> edge(String from, String to, String terrain) {
        return <String, dynamic>{
          'from': from,
          'to': to,
          'terrain': terrain,
          'terrainFactor': terrain == '山路'
              ? 1.5
              : (terrain == '水路' ? 0.7 : 0.8),
          'method': null,
          'bidirectional': true,
          'crossSpace': false,
          'measured': true,
          'physicalDistanceBase': 100.0,
          'physicalDistanceText': '',
          'effectiveDistanceBase': 80.0,
          'effectiveDistanceText': '',
          'durationText': '',
        };
      }

      final rootBasemapMeta = <String, dynamic>{
        'file': '天下.svg',
        'rawBounds': const <String>['-1629.5里', '-1979里', '1659.5里', '1999里'],
        'boundsBase': const <double>[-488850, -593700, 497850, 599700],
        'valid': true,
      };
      final siliBasemapMeta = <String, dynamic>{
        'file': '司隶.svg',
        'rawBounds': const <String>['-675.5里', '-177.5里', '325.5里', '147.5里'],
        'boundsBase': const <double>[-202650, -53250, 97650, 44250],
        'valid': true,
      };
      final youzhouBasemapMeta = <String, dynamic>{
        'file': '幽州.svg',
        'rawBounds': const <String>['-623.5里', '-179里', '273.5里', '159里'],
        'boundsBase': const <double>[-187050, -53700, 82050, 47700],
        'valid': true,
      };
      final luoyangBasemapMeta = <String, dynamic>{
        'file': '洛阳.svg',
        'rawBounds': const <String>['-2.9里', '-4.2里', '4.9里', '6.2里'],
        'boundsBase': const <double>[-870, -1260, 1470, 1860],
        'valid': true,
      };

      final nodes = <Map<String, dynamic>>[
        // 世界根：9 大州 + 3 未定位泛指点
        node(
          '司隶',
          '州郡',
          const <double>[0, 0],
          childrenIds: const <String>[
            '洛阳',
            '帝都（未名）',
            '北邙山',
            '渑池',
            '阳城',
            '陕西',
            '丁原军营（未名）',
            '董卓军寨（未名）',
            '吕布寨（未名）',
          ],
          basemap: siliBasemapMeta,
        ),
        node(
          '幽州',
          '州郡',
          const <double>[264000, 426000],
          childrenIds: const <String>['幽州府（未名）', '涿县', '涿郡', '渔阳', '代州'],
          basemap: youzhouBasemapMeta,
        ),
        node(
          '冀州',
          '州郡',
          const <double>[180000, 258000],
          childrenIds: const <String>['中山', '巨鹿郡', '广宗', '曲阳', '河间'],
        ),
        node(
          '青州',
          '州郡',
          const <double>[384000, 156000],
          childrenIds: const <String>['青州城', '平原'],
        ),
        node(
          '兖州',
          '州郡',
          const <double>[240000, 111000],
          childrenIds: const <String>['顿丘', '泰山'],
        ),
        node(
          '豫州',
          '州郡',
          const <double>[126000, -60000],
          childrenIds: const <String>['颍川', '沛国谯郡', '朱隽军营（未名）'],
        ),
        node(
          '荆州',
          '州郡',
          const <double>[36000, -288000],
          childrenIds: const <String>['南阳', '江夏竟陵', '长沙'],
        ),
        node(
          '并州',
          '州郡',
          const <double>[-60000, 366000],
          childrenIds: const <String>['五原'],
        ),
        node('西凉', '州郡', const <double>[-375000, 120000]),
        node('半路（未名）', '道路', null),
        node('山后（未名）', '山地', null),
        node('山后高冈（未名）', '山地', null),
        // 司隶子层
        node(
          '洛阳',
          '城邑',
          const <double>[0, 0],
          parentId: '司隶',
          ancestors: const <String>['司隶'],
          childrenIds: const <String>[
            '北宫',
            '长乐宫',
            '青琐门',
            '翠花楼',
            '温明园',
            '何进私宅',
            '文陵',
          ],
          basemap: luoyangBasemapMeta,
        ),
        node(
          '帝都（未名）',
          '城邑',
          const <double>[27000, 15000],
          parentId: '司隶',
          ancestors: const <String>['司隶'],
          childrenIds: const <String>['温德殿', '玉堂', '省中'],
        ),
        node(
          '北邙山',
          '山地',
          const <double>[0, 33000],
          parentId: '司隶',
          ancestors: const <String>['司隶'],
          childrenIds: const <String>['崔毅庄'],
        ),
        node(
          '丁原军营（未名）',
          '军营',
          const <double>[-33000, -21000],
          parentId: '司隶',
          ancestors: const <String>['司隶'],
        ),
        node(
          '吕布寨（未名）',
          '军营',
          const <double>[-36000, 25500],
          parentId: '司隶',
          ancestors: const <String>['司隶'],
        ),
        node(
          '董卓军寨（未名）',
          '军营',
          const <double>[-42000, 9000],
          parentId: '司隶',
          ancestors: const <String>['司隶'],
        ),
        node(
          '渑池',
          '城邑',
          const <double>[-60000, 6000],
          parentId: '司隶',
          ancestors: const <String>['司隶'],
        ),
        node(
          '阳城',
          '城邑',
          const <double>[63000, -42000],
          parentId: '司隶',
          ancestors: const <String>['司隶'],
        ),
        node(
          '陕西',
          '州郡',
          const <double>[-168000, -12000],
          parentId: '司隶',
          ancestors: const <String>['司隶'],
        ),
        // 洛阳子层
        node(
          '北宫',
          '宫殿',
          const <double>[0, 900],
          parentId: '洛阳',
          ancestors: const <String>['司隶', '洛阳'],
        ),
        node(
          '长乐宫',
          '宫殿',
          const <double>[600, -300],
          parentId: '洛阳',
          ancestors: const <String>['司隶', '洛阳'],
          childrenIds: const <String>['嘉德门'],
        ),
        node(
          '青琐门',
          '宫殿',
          const <double>[-450, 540],
          parentId: '洛阳',
          ancestors: const <String>['司隶', '洛阳'],
        ),
        node(
          '翠花楼',
          '宫殿',
          const <double>[450, 540],
          parentId: '洛阳',
          ancestors: const <String>['司隶', '洛阳'],
        ),
        node(
          '温明园',
          '庄园',
          const <double>[-600, -300],
          parentId: '洛阳',
          ancestors: const <String>['司隶', '洛阳'],
        ),
        node(
          '何进私宅',
          '庄园',
          const <double>[-600, -900],
          parentId: '洛阳',
          ancestors: const <String>['司隶', '洛阳'],
        ),
        node(
          '文陵',
          '陵墓',
          const <double>[1200, 1500],
          parentId: '洛阳',
          ancestors: const <String>['司隶', '洛阳'],
        ),
      ];

      final edges = <Map<String, dynamic>>[
        // 世界根 9 大州主干网
        edge('司隶', '冀州', '官道'),
        edge('冀州', '幽州', '官道'),
        edge('司隶', '豫州', '官道'),
        edge('豫州', '荆州', '官道'),
        edge('司隶', '兖州', '官道'),
        edge('兖州', '青州', '官道'),
        edge('冀州', '青州', '官道'),
        edge('冀州', '兖州', '官道'),
        edge('幽州', '并州', '山路'),
        edge('司隶', '西凉', '山路'),
        // 司隶内通道
        edge('陕西', '渑池', '官道'),
        edge('渑池', '董卓军寨（未名）', '官道'),
        edge('董卓军寨（未名）', '洛阳', '官道'),
        edge('渑池', '洛阳', '官道'),
        edge('洛阳', '帝都（未名）', '官道'),
        edge('洛阳', '北邙山', '山路'),
        edge('洛阳', '丁原军营（未名）', '官道'),
        edge('洛阳', '吕布寨（未名）', '官道'),
        edge('洛阳', '阳城', '官道'),
        // 洛阳城内通道
        edge('北宫', '翠花楼', '官道'),
        edge('北宫', '青琐门', '官道'),
        edge('北宫', '长乐宫', '官道'),
        edge('北宫', '文陵', '官道'),
        edge('长乐宫', '温明园', '官道'),
        edge('温明园', '何进私宅', '官道'),
      ];

      final sanguoMap = IdeWorldVisualsModel.parse(
        jsonEncode(<String, dynamic>{
          'ok': true,
          'worldTree': <String, dynamic>{
            'nodes': const <dynamic>[],
            'edges': const <dynamic>[],
            'worldlines': const <dynamic>[],
          },
          'relationGraph': <String, dynamic>{
            'nodes': const <dynamic>[],
            'edges': const <dynamic>[],
          },
          'characterProfiles': const <dynamic>[],
          'meta': <String, dynamic>{
            'worldlines': const <dynamic>[],
            'openingPlans': const <dynamic>[],
            'locations': const <dynamic>[],
          },
          'worldMap': <String, dynamic>{
            'hasSpatialConfig': true,
            'hasAnySpatialFields': true,
            'rootBasemap': rootBasemapMeta,
            'spatial': <String, dynamic>{
              'baseUnit': '步',
              'units': <String, dynamic>{'步': 1, '丈': 2, '里': 300},
              'timeBase': '日',
              'defaultRate': '步行',
              'rates': <String, dynamic>{
                '步行': 15000,
                '行军': 9000,
                '骑行': 45000,
                '快马': 240000,
              },
              'terrainFactors': <String, dynamic>{
                '官道': 0.8,
                '山路': 1.5,
                '水路': 0.7,
              },
            },
            'spaces': <Map<String, dynamic>>[
              <String, dynamic>{
                'id': '__world__',
                'name': '世界',
                'rootNodeIds': nodes
                    .where((n) => n['parentId'] == null)
                    .map((n) => n['id'] as String)
                    .toList(),
              },
            ],
            'timelinePoints': const <Map<String, dynamic>>[],
            'nodes': nodes,
            'edges': edges,
            'characters': const <Map<String, dynamic>>[],
          },
        }),
      ).worldMap;

      var themeMode = ThemeMode.dark;
      late StateSetter hostSetState;

      await tester.pumpWidget(
        StatefulBuilder(
          builder: (BuildContext context, StateSetter setState) {
            hostSetState = setState;
            return _wrapMapApp(
              themeMode: themeMode,
              child: Scaffold(
                body: IdeWorldMapView(
                  worldMap: sanguoMap,
                  gateway: gateway,
                  filesProvider: () => files,
                  workspaceRootPath: '/tmp/sanguo',
                  initialSelectedNodeId: '司隶',
                  onOpenSource: (_, _) {},
                ),
              ),
            );
          },
        ),
      );
      await tester.pumpAndSettle();

      final canvasFinder = find.byKey(const Key('ide-map-canvas-paint'));
      final painterDark =
          tester.widget<CustomPaint>(canvasFinder).painter!
              as WorldMapCanvasPainter;
      expect(painterDark.basemapSvg, isNotNull);
      expect(painterDark.basemapPalette?.isDark, isTrue);
      await _captureScreenshot(tester, '01-sanguo-world-9provinces-dark-2x.png');

      hostSetState(() => themeMode = ThemeMode.light);
      await tester.pumpAndSettle();
      final painterLight =
          tester.widget<CustomPaint>(canvasFinder).painter!
              as WorldMapCanvasPainter;
      expect(painterLight.basemapPalette?.isDark, isFalse);
      await _captureScreenshot(tester, '02-sanguo-world-9provinces-light-2x.png');

      // 切回暗色并点击侧栏「进入下层」下钻「司隶」，验证 司隶.svg 与洛阳枢纽防碰撞/高亮通道
      hostSetState(() => themeMode = ThemeMode.dark);
      await tester.pumpAndSettle();
      final enterBtn = find.byKey(const Key('ide-map-enter-sublevel-btn'));
      expect(enterBtn, findsOneWidget);
      await tester.tap(enterBtn);
      await tester.pumpAndSettle();
      final siliPainter =
          tester.widget<CustomPaint>(canvasFinder).painter!
              as WorldMapCanvasPainter;
      expect(siliPainter.basemapSvg, isNotNull);
      expect(
        siliPainter.basemapSvg!.contentHash,
        isNot(equals(painterDark.basemapSvg!.contentHash)),
      );
      await _captureScreenshot(tester, '03-sanguo-sili-dark-2x.png');

      // 继续下钻「洛阳」，验证 洛阳.svg 城垣宫苑底图
      await tester.tap(find.byKey(const Key('ide-map-node-洛阳')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-map-enter-sublevel-btn')));
      await tester.pumpAndSettle();
      final luoyangPainter =
          tester.widget<CustomPaint>(canvasFinder).painter!
              as WorldMapCanvasPainter;
      expect(luoyangPainter.basemapSvg, isNotNull);
      expect(
        luoyangPainter.basemapSvg!.contentHash,
        isNot(equals(siliPainter.basemapSvg!.contentHash)),
      );
      await _captureScreenshot(tester, '04-sanguo-luoyang-dark-2x.png');
    },
  );

  testWidgets(
    'YG-MAP-PERF-01：静动双层独立 RepaintBoundary 隔离，悬停/点选/缩放零重绘静态层且零重录 SVG Picture',
    (WidgetTester tester) async {
      SvgEngine.clearCache();
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final files = <String, String>{
        '世界书/设定/空间.yaml': '基准单位: 步\n',
        '世界书/地点/地点.txt':
            '底图:\n  文件: wugang-terrain.svg\n  范围: [-2里, -2里, 8里, 4里]\n',
        '地图/wugang-terrain.svg': _wugangTerrainSvg,
      };
      final rootBasemap = <String, dynamic>{
        'file': 'wugang-terrain.svg',
        'rawBounds': const <String>['-2里', '-2里', '8里', '4里'],
        'boundsBase': const <double>[-600, -600, 2400, 1200],
        'valid': true,
      };
      final gateway = _WorldMapTestGateway(
        files: files,
        rootBasemap: rootBasemap,
      );
      final visuals = _buildVisualsModel(rootBasemap: rootBasemap);
      var themeMode = ThemeMode.light;
      late StateSetter hostSetState;

      await tester.pumpWidget(
        StatefulBuilder(
          builder: (BuildContext context, StateSetter setState) {
            hostSetState = setState;
            return _wrapMapApp(
              themeMode: themeMode,
              child: Scaffold(
                body: IdeWorldMapView(
                  worldMap: visuals.worldMap,
                  gateway: gateway,
                  filesProvider: () => files,
                  workspaceRootPath: '/tmp/wugang',
                  onOpenSource: (_, _) {},
                  initialSelectedNodeId: '上城',
                ),
              ),
            );
          },
        ),
      );
      await tester.pumpAndSettle();

      final staticFinder = find.byKey(const Key('ide-map-static-paint'));
      final dynamicFinder = find.byKey(const Key('ide-map-canvas-paint'));
      expect(staticFinder, findsOneWidget);
      expect(dynamicFinder, findsOneWidget);

      // 确认静/动两层各自拥有独立的 RepaintBoundary 祖先
      final staticBoundary = tester.widget<RepaintBoundary>(
        find
            .ancestor(of: staticFinder, matching: find.byType(RepaintBoundary))
            .first,
      );
      final dynamicBoundary = tester.widget<RepaintBoundary>(
        find
            .ancestor(of: dynamicFinder, matching: find.byType(RepaintBoundary))
            .first,
      );
      expect(identical(staticBoundary, dynamicBoundary), isFalse);

      final staticPainter0 =
          tester.widget<CustomPaint>(staticFinder).painter!
              as WorldMapStaticLayerPainter;
      final dynamicPainter0 =
          tester.widget<CustomPaint>(dynamicFinder).painter!
              as WorldMapCanvasPainter;
      expect(dynamicPainter0.paintStaticBackground, isFalse);
      final recordCountAfterFirstPaint = SvgEngine.debugPictureRecordCount;
      expect(recordCountAfterFirstPaint, 1);

      // 1. 悬停节点 -> 静态层 shouldRepaint 为 false 且 SVG Picture 不重录
      final mouse = await tester.createGesture(kind: PointerDeviceKind.mouse);
      await mouse.addPointer(
        location: tester.getCenter(find.byKey(const Key('ide-map-node-marker-码头区'))),
      );
      await tester.pumpAndSettle();
      final staticPainterHover =
          tester.widget<CustomPaint>(staticFinder).painter!
              as WorldMapStaticLayerPainter;
      expect(staticPainterHover.shouldRepaint(staticPainter0), isFalse);
      expect(SvgEngine.debugPictureRecordCount, recordCountAfterFirstPaint);

      // 2. 点选切换节点 -> 静态层 shouldRepaint 为 false 且 SVG Picture 不重录
      await tester.tap(find.byKey(const Key('ide-map-node-marker-灯塔')));
      await tester.pumpAndSettle();
      final staticPainterSelect =
          tester.widget<CustomPaint>(staticFinder).painter!
              as WorldMapStaticLayerPainter;
      expect(staticPainterSelect.shouldRepaint(staticPainter0), isFalse);
      expect(SvgEngine.debugPictureRecordCount, recordCountAfterFirstPaint);

      // 3. 按钮缩放 -> 静态层 shouldRepaint 为 false 且 SVG Picture 不重录
      await tester.tap(find.byKey(const Key('ide-map-zoom-in')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-map-zoom-out')));
      await tester.pumpAndSettle();
      final staticPainterZoom =
          tester.widget<CustomPaint>(staticFinder).painter!
              as WorldMapStaticLayerPainter;
      expect(staticPainterZoom.shouldRepaint(staticPainter0), isFalse);
      expect(SvgEngine.debugPictureRecordCount, recordCountAfterFirstPaint);

      // 4. 切换暗色主题 -> 静态层 shouldRepaint 为 true，SVG Picture 仅新增 1 次录制
      // 跳过 MaterialApp 默认 200ms 过渡中间帧，直接验证稳态暗色色板命中分桶
      hostSetState(() => themeMode = ThemeMode.dark);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      final staticPainterDark =
          tester.widget<CustomPaint>(staticFinder).painter!
              as WorldMapStaticLayerPainter;
      expect(staticPainterDark.shouldRepaint(staticPainter0), isTrue);
      expect(SvgEngine.debugPictureRecordCount, recordCountAfterFirstPaint + 1);

      // 切回稳态亮色主题 -> 命中原亮色缓存，不新增录制
      hostSetState(() => themeMode = ThemeMode.light);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      expect(SvgEngine.debugPictureRecordCount, recordCountAfterFirstPaint + 1);

      await mouse.removePointer();
    },
  );
}

class _SanguoMapTestGateway extends _WorldMapTestGateway {
  _SanguoMapTestGateway({required super.files});

  @override
  Future<String> ideRenderLocationSlice({
    required String filesJson,
    required String focusId,
    String optionsJson = '{}',
  }) async {
    sliceCalls.add(focusId);
    final isLuoyangChild = const <String>{
      '北宫',
      '长乐宫',
      '青琐门',
      '翠花楼',
      '温明园',
      '何进私宅',
      '文陵',
    }.contains(focusId);
    final chain = isLuoyangChild ? '世界 > 洛阳 > $focusId' : '世界 > $focusId';
    final nearby = focusId == '洛阳'
        ? const <String>[
            '帝都（未名）（东北 · 官道 · 103 里）',
            '北邙山（正北 · 山路 · 110 里）',
            '渑池（正西 · 官道 · 201 里）',
            '阳城（东南 · 官道 · 252 里）',
            '南阳（正南 · 官道 · 481 里）',
            '顿丘（东北 · 官道 · 662 里）',
          ]
        : const <String>[
            '长乐宫（东南 · 官道 · 4.5 里）',
            '翠花楼（东南 · 官道 · 1.9 里）',
            '青琐门（西南 · 官道 · 1.9 里）',
            '文陵（东北 · 官道 · 4.5 里）',
          ];
    return jsonEncode(<String, dynamic>{
      'ok': true,
      'focusId': focusId,
      'slice': <String, dynamic>{
        '当前位置链': focusId == '司隶' ? '世界 > 司隶' : chain,
        '邻近与出口': focusId == '司隶'
            ? const <String>[
                '冀州（东北 · 官道 · 1049 里）',
                '豫州（东南 · 官道 · 465 里）',
                '兖州（东北 · 官道 · 881 里）',
                '西凉（西北 · 山路 · 1312 里）',
              ]
            : nearby,
        '下级区域': focusId == '司隶'
            ? const <String>[
                '洛阳',
                '帝都（未名）',
                '北邙山',
                '渑池',
                '阳城',
                '陕西',
                '丁原军营（未名）',
                '董卓军寨（未名）',
                '吕布寨（未名）',
              ]
            : focusId == '洛阳'
            ? const <String>['北宫', '长乐宫', '青琐门', '翠花楼', '温明园', '何进私宅', '文陵']
            : const <String>[],
        '角色分布': const <String>[],
      },
      'text': '<空间>\n当前位置链：$chain\n</空间>',
    });
  }
}

const String _wugangTerrainSvg = '''
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 600">
  <style>
    .paper { fill: var(--ygg-paper, #f7f4ee); }
    .sea { fill: var(--ygg-water, #c8d8e4); }
    .land { fill: var(--ygg-land, #eae3d2); stroke: var(--ygg-border, #d8d1c4); stroke-width: 2; }
    .contour { fill: none; stroke: var(--ygg-border, #d8d1c4); stroke-width: 1.4; stroke-dasharray: 6 4; opacity: 0.85; }
    .road { fill: none; stroke: var(--ygg-accent, #a36a2b); stroke-width: 2.2; stroke-linecap: round; opacity: 0.65; }
    .sealane { fill: none; stroke: var(--ygg-ink-muted, #6a655d); stroke-width: 1.6; stroke-dasharray: 8 6; opacity: 0.55; }
    .label { fill: var(--ygg-ink-muted, #6a655d); font-size: 16px; letter-spacing: 3px; }
    .sublabel { fill: var(--ygg-ink-muted, #6a655d); font-size: 12px; opacity: 0.8; }
    .landmark { fill: none; stroke: var(--ygg-accent, #a36a2b); stroke-width: 1.5; opacity: 0.55; }
  </style>
  <defs>
    <linearGradient id="bayGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="var(--ygg-water, #c8d8e4)" stop-opacity="0.72"/>
      <stop offset="100%" stop-color="var(--ygg-water, #c8d8e4)" stop-opacity="1"/>
    </linearGradient>
    <radialGradient id="beaconGlow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="var(--ygg-accent, #a36a2b)" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="var(--ygg-accent, #a36a2b)" stop-opacity="0"/>
    </radialGradient>
    <filter id="softHill">
      <feGaussianBlur stdDeviation="3"/>
    </filter>
  </defs>
  <rect class="paper" width="1000" height="600"/>
  <path fill="url(#bayGrad)" d="M 0 310 Q 170 340 310 385 Q 480 445 660 390 Q 820 345 1000 320 L 1000 600 L 0 600 Z"/>
  <path class="land" d="M 0 0 L 1000 0 L 1000 320 Q 820 345 660 390 Q 480 445 310 385 Q 170 340 0 310 Z"/>
  <path class="contour" d="M 55 245 Q 200 120 420 155 Q 640 190 885 135"/>
  <path class="contour" d="M 90 145 Q 260 68 480 95 Q 700 120 915 80"/>
  <path d="M 110 125 L 155 78 L 198 125 M 168 118 L 210 72 L 252 118 M 620 112 L 668 62 L 716 112" fill="none" stroke="var(--ygg-ink-muted, #6a655d)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" opacity="0.55"/>
  <path d="M 160 475 Q 240 462 320 475 M 640 505 Q 730 490 820 505 M 370 535 Q 465 520 560 535" fill="none" stroke="var(--ygg-paper, #f7f4ee)" stroke-width="1.6" stroke-linecap="round" opacity="0.6"/>
  <circle cx="800" cy="200" r="56" fill="url(#beaconGlow)" filter="url(#softHill)"/>
  <path class="road" d="M 200 200 Q 345 295 500 400"/>
  <path class="sealane" d="M 500 400 Q 675 345 800 200"/>
  <circle class="landmark" cx="200" cy="200" r="24"/>
  <circle class="landmark" cx="500" cy="400" r="24"/>
  <circle class="landmark" cx="800" cy="200" r="24"/>
  <text class="label" x="345" y="72" text-anchor="middle">北崖丘陵</text>
  <text class="label" x="500" y="515" text-anchor="middle">雾港外湾</text>
  <text class="sublabel" x="885" y="395" text-anchor="middle">东岬礁群</text>
  <text class="sublabel" x="315" y="318" text-anchor="middle">石阶官道</text>
</svg>
''';

const String _tianxiaSemanticSvg = '''
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 700">
  <style>
    .paper { fill: var(--ygg-paper); }
    .sea { fill: var(--ygg-water); opacity: 0.58; }
    .land { fill: var(--ygg-land); stroke: var(--ygg-border); stroke-width: 2; }
    .river { fill: none; stroke: var(--ygg-water); stroke-linecap: round; stroke-linejoin: round; }
    .ridge { fill: none; stroke: var(--ygg-ink-muted); stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; opacity: 0.55; }
    .contour { fill: none; stroke: var(--ygg-border); stroke-width: 1.3; stroke-dasharray: 7 5; opacity: 0.72; }
    .road { fill: none; stroke: var(--ygg-accent); stroke-width: 1.8; stroke-dasharray: 5 5; opacity: 0.62; }
    .region { fill: var(--ygg-ink-muted); font-size: 18px; letter-spacing: 5px; opacity: 0.75; }
    .subregion { fill: var(--ygg-ink-muted); font-size: 13px; letter-spacing: 3px; opacity: 0.62; }
  </style>
  <rect class="paper" width="1000" height="700"/>
  <path class="sea" d="M 790 0 L 1000 0 L 1000 700 L 725 700 Q 795 570 840 445 Q 885 330 825 235 Q 770 155 835 85 Q 870 40 790 0 Z"/>
  <path class="land" d="M 0 0 L 790 0 Q 870 40 835 85 Q 770 155 825 235 Q 885 330 840 445 Q 795 570 725 700 L 0 700 Z"/>
  <path class="contour" d="M 48 160 Q 260 115 470 148 Q 660 175 790 120"/>
  <path class="contour" d="M 62 520 Q 280 485 510 535 Q 670 570 785 510"/>
  <path class="river" stroke-width="9" d="M 65 245 Q 195 210 315 265 Q 430 315 555 280 Q 685 242 820 212"/>
  <path class="river" stroke-width="11" d="M 55 470 Q 210 515 380 468 Q 545 422 700 458 Q 775 475 842 442"/>
  <path class="ridge" d="M 110 210 L 145 168 L 180 210 M 160 205 L 195 162 L 230 205 M 210 212 L 245 170 L 280 212"/>
  <path class="ridge" d="M 495 148 L 530 108 L 565 148 M 545 142 L 580 100 L 615 142 M 600 152 L 635 112 L 670 152"/>
  <path class="ridge" d="M 275 375 L 315 332 L 355 375 M 335 372 L 375 328 L 415 372 M 395 380 L 435 338 L 475 380"/>
  <path class="road" d="M 800 140 Q 745 215 655 295 Q 570 355 485 352 Q 320 345 135 225"/>
  <text class="region" x="660" y="92" text-anchor="middle">幽燕平原</text>
  <text class="region" x="520" y="348" text-anchor="middle">中原腹地</text>
  <text class="region" x="615" y="545" text-anchor="middle">江淮水乡</text>
  <text class="region" x="210" y="295" text-anchor="middle">陇右山原</text>
  <text class="subregion" x="915" y="355" text-anchor="middle">东海</text>
  <text class="subregion" x="455" y="255" text-anchor="middle">黄河</text>
  <text class="subregion" x="455" y="495" text-anchor="middle">长江</text>
</svg>
''';
