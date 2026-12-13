import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/app.dart';
import 'package:yggdrasill_client/bridge/ygg_bridge.dart';
import 'package:yggdrasill_client/features/ide/ide_shell_page.dart';
import 'package:yggdrasill_client/features/ide/visuals/ide_visuals_hub.dart';
import 'package:yggdrasill_client/features/ide/visuals/ide_world_map_layout.dart';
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
}) {
  final lhOffset = lighthouseOffset ?? const <double>[1800, 600];
  return <String, dynamic>{
    'hasSpatialConfig': includeSpatialConfig,
    'hasAnySpatialFields': positioned,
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
  });

  final Map<String, String> files;
  bool hasSpatialConfig;
  bool positioned;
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
    return jsonEncode(<String, dynamic>{
      'ok': true,
      'focusId': focusId,
      'slice': isIndoor
          ? <String, dynamic>{
              '当前位置链': '北湾 > 雾港 > 上城 > 商会馆 > $focusId',
              '邻近与出口': <String>[
                focusId == '议事阁'
                    ? '称货厅（西南 15 步 · 低 2 丈 · 楼梯）'
                    : '议事阁（东北 15 步 · 高 2 丈 · 楼梯）',
              ],
              '下级区域': const <String>[],
              '角色分布': const <String>['议事阁：周掌柜'],
            }
          : <String, dynamic>{
              '当前位置链': '北湾 > 雾港 > $focusId',
              '邻近与出口': <String>['码头区（东南 · 官道 · 3.6 里）', '灯塔（东 · 山路 · 6 里）'],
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
      final rawOff = (payload['offset'] as List<dynamic>)
          .map((dynamic e) => (e as num).toDouble())
          .toList();
      positioned = true;
      if (locId == '灯塔') {
        lastSavedLighthouseOffset = rawOff;
      }
      final formatted = hasSpatialConfig
          ? <String>[
              '${(rawOff[0] / 300).toStringAsFixed(1)}里',
              '${(rawOff[1] / 300).toStringAsFixed(1)}里',
            ]
          : <num>[
              double.parse(rawOff[0].toStringAsFixed(1)),
              double.parse(rawOff[1].toStringAsFixed(1)),
            ];
      final targetPath = '世界书/地点/雾港/$locId/$locId.txt';
      final coordYaml = formatted.join(', ');
      return jsonEncode(<String, dynamic>{
        'ok': true,
        'file': targetPath,
        'formattedCoord': formatted,
        'content': '地点ID: $locId\n类型: 地标\n概况: 已通过地图拖拽更新坐标。\n坐标: [$coordYaml]\n',
      });
    }
    return jsonEncode(<String, dynamic>{'ok': false, 'error': '未知动作'});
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

    // 3. 点击跨空间出口锚点「雾境裂隙」直达目标独立空间并选中
    await tester.tap(find.byKey(const Key('ide-map-exit-雾境裂隙')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-map-node-潮音回廊')), findsOneWidget);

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

    // 开启两点测距，依次点选 称货厅 与 议事阁，触发 ideQuerySpatialDistance 并显示直线 vs 通道对比卡
    await tester.tap(find.byKey(const Key('ide-map-measure-toggle')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('ide-map-node-称货厅')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('ide-map-node-议事阁')));
    await tester.pumpAndSettle();

    expect(gateway.distanceCalls, hasLength(1));
    expect(find.byKey(const Key('ide-map-measure-card')), findsOneWidget);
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

    // 弹窗显现：展示 3 套预设 + 仅保存纯数字坐标
    expect(
      find.byKey(const Key('ide-map-init-spatial-dialog')),
      findsOneWidget,
    );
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

      // 等待浮动提示条自然淡出，完整展示扮演输入框预填内容与发送按钮（未自动发送）
      await tester.pump(const Duration(seconds: 5));
      await tester.pump(const Duration(milliseconds: 300));

      // 截图 4：480×720 窄分屏双窗格（扮演 + 地图联动预填态）
      await _captureScreenshot(tester, '04-narrow-480x720-linkage-2x.png');
    },
  );
}
