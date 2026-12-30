import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/bridge/ygg_bridge.dart';
import 'package:yggdrasill_client/features/novel/world_workspace_page.dart';
import 'package:yggdrasill_client/features/play/growth_inbox_sheet.dart';
import 'package:yggdrasill_client/features/world_viewer/world_viewer_page.dart';
import 'package:yggdrasill_client/l10n/app_localizations.dart';
import 'package:yggdrasill_client/models/play_models.dart';
import 'package:yggdrasill_client/theme/ygg_icons.dart';
import 'package:yggdrasill_client/theme/ygg_theme.dart';
import 'package:yggdrasill_client/theme/ygg_tokens.dart';

import 'ide_gateway_stub_mixin.dart';

AppSettings _mobileTestSettings() => const AppSettings(
  themeMode: 'light',
  themePreset: 'gallery',
  fontSize: 16.0,
  lineHeight: 1.75,
  primaryModel: ModelProfile(
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'sk-test',
    model: 'gpt-4o',
    temperature: 0.7,
    maxTokens: 2048,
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

class _MobileTopbarGateway
    with IdeGatewayStubMixin
    implements YggEngineGateway {
  _MobileTopbarGateway({
    this.withChapters = true,
    this.pendingGrowthCount = 3,
    this.identity = const PlayerIdentityModel(
      mode: 'custom',
      displayName: '',
      configured: false,
    ),
  });

  final bool withChapters;
  final int pendingGrowthCount;
  final PlayerIdentityModel identity;
  final String workTitle = '三国演义·第一至三回长卷精校本';

  @override
  Future<String> storageLoadWorldSession({
    required String appDataDir,
    required String worldId,
  }) async => jsonEncode(<String, Object?>{
    'meta': <String, Object?>{
      'id': worldId,
      'title': workTitle,
      'subtitle': '东汉末年，群雄初起。',
      'source_type': 'bundled',
      'created_at': '2026-12-11T00:00:00Z',
      'updated_at': '2026-12-11T00:00:00Z',
      'active_save_id': 'main',
      'current_floor': 0,
      'current_time': '中平001年04月02日',
      'current_location': '涿县 · 招军榜文之前',
      'worldline': '正史线',
      'pending_growth_count': pendingGrowthCount,
      'has_origin_card': false,
      'novel_chapter_count': withChapters ? 1 : 0,
    },
    'player_identity': <String, Object?>{
      'mode': identity.mode,
      'role_id': identity.roleId,
      'display_name': identity.displayName,
      'bio': identity.bio,
      'appearance': identity.appearance,
      'configured': identity.configured,
    },
    'opening_plan_id': '榜前长叹',
    'save': <String, Object?>{
      'save_id': 'main',
      'name': '默认存档',
      'session': <String, Object?>{'currentFloor': 0, 'title': workTitle},
      'state': <String, Object?>{
        '世界': <String, Object?>{
          '当前时间': '中平001年04月02日',
          '当前地点': <String, String>{'地标': '涿县', '场景': '招军榜文之前'},
        },
      },
      'floors': <Map<String, Object?>>[
        <String, Object?>{
          'floor': 0,
          'timestamp': '2026-12-11T00:00:00Z',
          'input': '',
          'narration': '中平元年四月，涿县城中，招军榜文贴在榜栏上，墨迹犹新。',
          'warnings': const <String>[],
          'state': <String, Object?>{
            '世界': <String, Object?>{
              '当前时间': '中平001年04月02日',
              '当前地点': <String, String>{'地标': '涿县', '场景': '招军榜文之前'},
            },
          },
        },
      ],
      'chat_lines': const <Object>[],
      'growth_inbox': <Map<String, Object?>>[
        for (var i = 0; i < pendingGrowthCount; i++)
          <String, Object?>{
            'id': 'grow-$i',
            'floor': 1,
            'kind': 'location',
            'entity_id': '桃园-$i',
            'title': '桃园草亭 $i',
            'summary': '张飞庄后桃园，正值春风拂面。',
            'status': 'pending',
            'file_paths': const <String>[],
            'moved_files': const <Object>[],
            'editable_fields': const <String, Object?>{},
            'created_at': '2026-12-11T00:05:00Z',
          },
      ],
      'updated_at': '2026-12-11T00:05:00Z',
    },
    'saves': <Map<String, Object?>>[
      <String, Object?>{
        'save_id': 'main',
        'name': '默认存档',
        'current_floor': 0,
        'current_time': '中平001年04月02日',
        'updated_at': '2026-12-11T00:05:00Z',
        'is_active': true,
      },
    ],
  });

  @override
  Future<String> storageInspectWorldGraph({
    required String appDataDir,
    required String worldId,
  }) async => jsonEncode(<String, Object?>{
    'ok': true,
    'currentTime': '中平001年04月02日',
    'currentLocation': <String, String>{'地标': '涿县', '场景': '招军榜文之前'},
    'currentLocationChain': <String>['幽州', '涿郡', '涿县'],
    'receipt': '（已保存 · 第 0 轮 · 中平001年04月02日）',
    'worldline': '正史线',
    'worldlines': <Map<String, Object?>>[
      <String, Object?>{
        'id': '正史线',
        'name': '正史线',
        'description': '桃园结义至虎牢关。',
        'active': true,
      },
    ],
    'openingPlans': <Map<String, Object?>>[
      <String, Object?>{
        'id': '榜前长叹',
        'title': '榜前长叹',
        'summary': '涿县城中，刘备见招军榜文慨然长叹。',
        'startTime': '中平001年04月02日',
        'isDefault': true,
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
    ],
    'edges': const <Object>[],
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
            'basicInfo': <String, Object?>{'姓名': '刘备'},
            'impression': <String, Object?>{
              '核心身份': <String>['汉室宗亲'],
            },
          },
        ],
      },
    ],
    'locations': const <Object>[],
    'factions': const <Object>[],
    'equipments': const <Object>[],
    'worldTexts': const <Object>[],
    'stateSnapshot': <String, Object?>{
      'floor': 0,
      'worldVariables': <String, Object?>{'民心': 62},
      'storyFlags': const <String, Object?>{},
      'dynamicHooks': const <Object>[],
      'recentEvents': const <Object>[],
      'cast': const <Object>[],
    },
  });

  @override
  Future<String> novelLoadWorkspace({
    required String appDataDir,
    required String worldId,
  }) async => jsonEncode(<String, Object?>{
    'world_id': worldId,
    'world_title': workTitle,
    'manifest': <String, Object?>{
      'book_title': workTitle,
      'author_note': '',
      'default_style': '',
      'chapters': withChapters
          ? <Map<String, Object?>>[
              <String, Object?>{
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
                  'scene_outline': '榜前偶遇张飞。',
                },
                'word_count': 36,
                'updated_at': '2026-12-11T00:05:00Z',
              },
            ]
          : const <Object>[],
      'updated_at': '2026-12-11T00:05:00Z',
    },
    'branches': const <Object>[],
    'active_chapter_id': withChapters ? 'chap-1' : null,
    'active_content': withChapters ? '中平元年四月，涿县城中风尘微起。' : '',
  });

  @override
  Future<String> storageCreateSave({
    required String appDataDir,
    required String worldId,
    required String saveName,
  }) => storageLoadWorldSession(appDataDir: appDataDir, worldId: worldId);

  @override
  Future<List<WorldMeta>> storageInitWorkspace({
    required String appDataDir,
    Uint8List? bundledSanguoZip,
  }) async => const <WorldMeta>[];

  @override
  Future<List<WorldMeta>> storageListWorlds(String appDataDir) async =>
      const <WorldMeta>[];

  @override
  Future<AppSettings> storageLoadSettings(String appDataDir) async =>
      _mobileTestSettings();

  @override
  Future<void> storageSaveSettings({
    required String appDataDir,
    required AppSettings settings,
  }) async {}

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _PushedWorkspaceHarness extends StatefulWidget {
  const _PushedWorkspaceHarness({
    required this.gateway,
    required this.themeMode,
    required this.textScale,
    this.initialMode = WorldWorkspaceMode.play,
  });

  final YggEngineGateway gateway;
  final ThemeMode themeMode;
  final double textScale;
  final WorldWorkspaceMode initialMode;

  @override
  State<_PushedWorkspaceHarness> createState() =>
      _PushedWorkspaceHarnessState();
}

class _PushedWorkspaceHarnessState extends State<_PushedWorkspaceHarness> {
  final GlobalKey<NavigatorState> _navKey = GlobalKey<NavigatorState>();

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      navigatorKey: _navKey,
      theme: YggTheme.light(),
      darkTheme: YggTheme.dark(),
      themeMode: widget.themeMode,
      locale: const Locale('zh'),
      localizationsDelegates: const <LocalizationsDelegate<dynamic>>[
        AppLocalizations.delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      supportedLocales: const <Locale>[Locale('zh')],
      builder: (BuildContext ctx, Widget? child) {
        final mq = MediaQuery.of(ctx);
        return MediaQuery(
          data: mq.copyWith(textScaler: TextScaler.linear(widget.textScale)),
          child: child ?? const SizedBox.shrink(),
        );
      },
      home: Builder(
        builder: (BuildContext ctx) => Scaffold(
          key: const Key('test-library-root'),
          body: Center(
            child: ElevatedButton(
              key: const Key('open-workspace-btn'),
              onPressed: () {
                Navigator.of(ctx).push(
                  MaterialPageRoute<void>(
                    builder: (_) => WorldWorkspacePage(
                      gateway: widget.gateway,
                      appDataDir: '/tmp/ygg-mobile-topbar-test',
                      worldId: 'sanguo-bundled',
                      settings: _mobileTestSettings(),
                      onSettingsUpdated: (_) {},
                      themeMode: widget.themeMode,
                      onToggleTheme: () {},
                      initialMode: widget.initialMode,
                    ),
                  ),
                );
              },
              child: const Text('Open'),
            ),
          ),
        ),
      ),
    );
  }
}

Future<void> _pumpPushedWorkspace(
  WidgetTester tester, {
  required Size size,
  required _MobileTopbarGateway gateway,
  ThemeMode themeMode = ThemeMode.light,
  double textScale = 1.0,
  WorldWorkspaceMode initialMode = WorldWorkspaceMode.play,
}) async {
  await tester.binding.setSurfaceSize(size);
  addTearDown(() => tester.binding.setSurfaceSize(null));

  await tester.pumpWidget(
    _PushedWorkspaceHarness(
      gateway: gateway,
      themeMode: themeMode,
      textScale: textScale,
      initialMode: initialMode,
    ),
  );
  await tester.pumpAndSettle();
  await tester.tap(find.byKey(const Key('open-workspace-btn')));
  await tester.pumpAndSettle();
  expect(find.byType(WorldWorkspacePage), findsOneWidget);
}

void _assertTopbarClearance(
  WidgetTester tester, {
  required Key backKey,
  required List<Key> rightActionKeys,
  required double minGap,
}) {
  final switcherFinder = find.byKey(const Key('world-mode-switcher'));
  final backFinder = find.byKey(backKey);
  expect(switcherFinder, findsOneWidget);
  expect(backFinder, findsOneWidget);

  final switcherRect = tester.getRect(switcherFinder);
  final backRect = tester.getRect(backFinder);

  expect(
    switcherRect.overlaps(backRect),
    isFalse,
    reason: 'world-mode-switcher 与左侧返回按钮不应相交: $switcherRect vs $backRect',
  );
  expect(
    switcherRect.left - backRect.right,
    greaterThanOrEqualTo(minGap),
    reason:
        'world-mode-switcher 与左侧返回按钮安全间距不足 $minGap px: '
        '${switcherRect.left - backRect.right}',
  );

  for (final actionKey in rightActionKeys) {
    final actionFinder = find.byKey(actionKey);
    expect(actionFinder, findsOneWidget);
    final actionRect = tester.getRect(actionFinder);
    expect(
      switcherRect.overlaps(actionRect),
      isFalse,
      reason:
          'world-mode-switcher 与右侧按钮 $actionKey 不应相交: '
          '$switcherRect vs $actionRect',
    );
    expect(
      actionRect.left - switcherRect.right,
      greaterThanOrEqualTo(minGap),
      reason:
          'world-mode-switcher 与右侧按钮 $actionKey 安全间距不足 $minGap px: '
          '${actionRect.left - switcherRect.right}',
    );
  }
}

void main() {
  group('Mobile Dual-Mode Topbar & Context Bar Layout (Plan A)', () {
    final matrix = <({String name, Size size, double textScale, ThemeMode themeMode, bool withChapters})>[
      (
        name: '360x780 极窄屏 · 1.0x · 暖纸亮 · 有章节',
        size: const Size(360, 780),
        textScale: 1.0,
        themeMode: ThemeMode.light,
        withChapters: true,
      ),
      (
        name: '360x780 极窄屏 · 1.25x 大字号 · 深炭暗 · 有章节',
        size: const Size(360, 780),
        textScale: 1.25,
        themeMode: ThemeMode.dark,
        withChapters: true,
      ),
      (
        name: '360x780 极窄屏 · 1.25x 大字号 · 暖纸亮 · 0 章节空态',
        size: const Size(360, 780),
        textScale: 1.25,
        themeMode: ThemeMode.light,
        withChapters: false,
      ),
      (
        name: '412x892 标准安卓屏 · 1.0x · 暖纸亮 · 有章节',
        size: const Size(412, 892),
        textScale: 1.0,
        themeMode: ThemeMode.light,
        withChapters: true,
      ),
      (
        name: '412x892 标准安卓屏 · 1.25x 大字号 · 深炭暗 · 0 章节空态',
        size: const Size(412, 892),
        textScale: 1.25,
        themeMode: ThemeMode.dark,
        withChapters: false,
      ),
    ];

    for (final c in matrix) {
      testWidgets('顶栏防挤压与双态对称校验: ${c.name}', (WidgetTester tester) async {
        final gw = _MobileTopbarGateway(withChapters: c.withChapters);
        await _pumpPushedWorkspace(
          tester,
          size: c.size,
          gateway: gw,
          themeMode: c.themeMode,
          textScale: c.textScale,
        );

        // 1. 扮演态：0 溢出 + 顶栏安全间距 + 第 2 层上下文条
        expect(tester.takeException(), isNull);
        _assertTopbarClearance(
          tester,
          backKey: const Key('play-back-button'),
          rightActionKeys: const <Key>[
            Key('play-open-agent-button'),
            Key('play-more-menu'),
          ],
          minGap: 8.0,
        );
        final playSwitcherRect = tester.getRect(
          find.byKey(const Key('world-mode-switcher')),
        );
        final playBackRect = tester.getRect(
          find.byKey(const Key('play-back-button')),
        );
        final playBarFinder = find.byKey(const Key('play-mobile-context-bar'));
        expect(playBarFinder, findsOneWidget);
        final playBarRect = tester.getRect(playBarFinder);
        expect(playBarRect.height, inInclusiveRange(38.0, 42.0));

        final expectedSurfaceElevated = c.themeMode == ThemeMode.dark
            ? YggThemeTokens.galleryDark.surfaceElevated
            : YggThemeTokens.galleryLight.surfaceElevated;
        final playBarContainer = tester.widget<Container>(playBarFinder);
        final playBarDeco = playBarContainer.decoration! as BoxDecoration;
        expect(playBarDeco.color, expectedSurfaceElevated);

        // 扮演第 2 层上下文条内全部主控件在视口内且无溢出（含 play-save-pill 置首）
        final savePillFinder = find.byKey(const Key('play-save-pill'));
        final openingBtnFinder = find.byKey(const Key('play-opening-button'));
        expect(savePillFinder, findsOneWidget);
        expect(openingBtnFinder, findsOneWidget);
        expect(
          tester.getRect(savePillFinder).left,
          lessThan(tester.getRect(openingBtnFinder).left),
        );
        final playContextButtons = <Key>[
          const Key('play-growth-inbox-button'),
          const Key('play-state-drawer-button'),
          const Key('play-world-viewer-button'),
        ];
        double prevRight = -1;
        for (final k in playContextButtons) {
          final rect = tester.getRect(find.byKey(k));
          expect(rect.left, greaterThanOrEqualTo(prevRight));
          expect(rect.right, lessThanOrEqualTo(c.size.width));
          prevRight = rect.right;
        }

        // 2. 切换至写作态：0 溢出 + 顶栏安全间距 + 胶囊与返回键位置对称不跳动
        await tester.tap(find.byKey(const Key('world-mode-novel-tab')));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);

        _assertTopbarClearance(
          tester,
          backKey: const Key('novel-back-to-library-button'),
          rightActionKeys: <Key>[
            const Key('novel-open-agent-button'),
            if (c.withChapters) const Key('novel-toggle-preview-button'),
          ],
          minGap: 8.0,
        );
        final novelSwitcherRect = tester.getRect(
          find.byKey(const Key('world-mode-switcher')),
        );
        final novelBackRect = tester.getRect(
          find.byKey(const Key('novel-back-to-library-button')),
        );

        expect(
          (novelSwitcherRect.center.dx - playSwitcherRect.center.dx).abs(),
          lessThanOrEqualTo(2.0),
          reason:
              '扮演 ⇄ 写作 切换前后 world-mode-switcher 水平中心偏差超过 2.0 px: '
              'play=${playSwitcherRect.center.dx}, novel=${novelSwitcherRect.center.dx}',
        );
        expect(
          (novelBackRect.left - playBackRect.left).abs(),
          lessThanOrEqualTo(1.0),
          reason: '返回按钮左侧位置应保持一致',
        );
        expect(
          (novelBackRect.top - playBackRect.top).abs(),
          lessThanOrEqualTo(1.0),
          reason: '返回按钮顶部位置应保持一致',
        );
        expect(
          (novelBackRect.width - playBackRect.width).abs(),
          lessThanOrEqualTo(1.0),
          reason: '返回按钮宽度应保持一致',
        );

        final novelBarFinder = find.byKey(
          const Key('novel-mobile-context-bar'),
        );
        expect(novelBarFinder, findsOneWidget);
        final novelBarRect = tester.getRect(novelBarFinder);
        expect(novelBarRect.height, inInclusiveRange(38.0, 42.0));
        expect(
          (novelBarRect.height - playBarRect.height).abs(),
          lessThanOrEqualTo(2.0),
        );
        final novelBarContainer = tester.widget<Container>(novelBarFinder);
        final novelBarDeco = novelBarContainer.decoration! as BoxDecoration;
        expect(novelBarDeco.color, expectedSurfaceElevated);

        // 写作态目录钮恒可见；有章时锚点条唯一存在，0 章节时显示书名并隐藏锚点条
        expect(find.byKey(const Key('novel-open-drawer-button')), findsOneWidget);
        if (c.withChapters) {
          expect(find.byKey(const Key('novel-anchor-bar')), findsOneWidget);
        } else {
          expect(find.byKey(const Key('novel-anchor-bar')), findsNothing);
          expect(
            find.descendant(
              of: novelBarFinder,
              matching: find.text(gw.workTitle),
            ),
            findsOneWidget,
          );
        }

        // 切回扮演态仍保持中心对齐与零异常
        await tester.tap(find.byKey(const Key('world-mode-play-tab')));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        final playSwitcherRectAgain = tester.getRect(
          find.byKey(const Key('world-mode-switcher')),
        );
        expect(
          (playSwitcherRectAgain.center.dx - playSwitcherRect.center.dx).abs(),
          lessThanOrEqualTo(2.0),
        );
      });
    }

    testWidgets(
      '360x780 扮演第 2 层上下文条全控件（含待审角标）与更多菜单可点击且零溢出',
      (WidgetTester tester) async {
        final gw = _MobileTopbarGateway(withChapters: true, pendingGrowthCount: 3);
        await _pumpPushedWorkspace(
          tester,
          size: const Size(360, 780),
          gateway: gw,
          themeMode: ThemeMode.light,
          textScale: 1.0,
        );

        final playBar = find.byKey(const Key('play-mobile-context-bar'));
        expect(playBar, findsOneWidget);

        // 未配置身份时胶囊展示作品名，点击打开扮演开局面板
        final openingBtn = find.byKey(const Key('play-opening-button'));
        expect(openingBtn, findsOneWidget);
        expect(
          find.descendant(of: openingBtn, matching: find.text(gw.workTitle)),
          findsOneWidget,
        );
        await tester.tap(openingBtn);
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('roleplay-opening-dialog')), findsOneWidget);
        expect(tester.takeException(), isNull);
        Navigator.of(
          tester.element(find.byKey(const Key('roleplay-opening-dialog'))),
        ).pop();
        await tester.pumpAndSettle();

        // 设定变更钮含待审数字角标 3，点击打开设定变更面板
        final growthBtn = find.byKey(const Key('play-growth-inbox-button'));
        expect(growthBtn, findsOneWidget);
        final badge = tester.widget<Badge>(
          find.descendant(of: growthBtn, matching: find.byType(Badge)),
        );
        expect(badge.isLabelVisible, isTrue);
        expect(
          find.descendant(of: growthBtn, matching: find.text('3')),
          findsOneWidget,
        );
        await tester.tap(growthBtn);
        await tester.pumpAndSettle();
        expect(
          find.descendant(
            of: find.byType(GrowthInboxSheet),
            matching: find.text('设定变更'),
          ),
          findsOneWidget,
        );
        expect(tester.takeException(), isNull);
        await tester.tap(find.byIcon(YggIcons.close));
        await tester.pumpAndSettle();

        // 当前状态钮可点击并打开只读状态抽屉
        await tester.tap(find.byKey(const Key('play-state-drawer-button')));
        await tester.pumpAndSettle();
        expect(find.text('当前状态'), findsOneWidget);
        expect(tester.takeException(), isNull);
        await tester.tap(find.byIcon(YggIcons.close));
        await tester.pumpAndSettle();

        // 世界钮可点击并进入只读世界浏览页
        await tester.tap(find.byKey(const Key('play-world-viewer-button')));
        await tester.pumpAndSettle();
        expect(find.byType(WorldViewerPage), findsOneWidget);
        expect(tester.takeException(), isNull);
        Navigator.of(
          tester.element(find.byType(WorldViewerPage)),
        ).pop();
        await tester.pumpAndSettle();

        // 存档胶囊可打开移动端存档管理面板（无底部文本框陷阱，提供新建存档按钮）
        final savePill = find.byKey(const Key('play-save-pill'));
        expect(savePill, findsOneWidget);
        await tester.tap(savePill);
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('play-saves-sheet')), findsOneWidget);
        expect(find.byKey(const Key('play-saves-create-btn')), findsOneWidget);
        expect(
          find.descendant(
            of: find.byKey(const Key('play-saves-sheet')),
            matching: find.byType(TextField),
          ),
          findsNothing,
        );
        Navigator.of(
          tester.element(find.byKey(const Key('play-saves-sheet'))),
        ).pop();
        await tester.pumpAndSettle();

        // 更多菜单已移除重复「扮演开局」，保留存档/导入/导出入口
        await tester.tap(find.byKey(const Key('play-more-menu')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('play-menu-opening')), findsNothing);
        expect(find.byKey(const Key('play-menu-saves')), findsOneWidget);
        expect(find.byKey(const Key('play-menu-canonize')), findsOneWidget);
        expect(find.text('存档管理'), findsOneWidget);
        expect(find.text('导入聊天记录'), findsOneWidget);
        expect(find.text('导出 .png 成品卡'), findsOneWidget);
        expect(find.text('导出 .zip 世界包'), findsOneWidget);
        await tester.tap(find.byKey(const Key('play-menu-saves')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('play-saves-sheet')), findsOneWidget);
        expect(tester.takeException(), isNull);
        Navigator.of(
          tester.element(find.byKey(const Key('play-saves-sheet'))),
        ).pop();
        await tester.pumpAndSettle();

        // 左上返回按钮可返回作品列表页
        await tester.tap(find.byKey(const Key('play-back-button')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('test-library-root')), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      '已选定扮演身份时，移动端 play-opening-button 胶囊展示当前身份标签',
      (WidgetTester tester) async {
        final gw = _MobileTopbarGateway(
          identity: const PlayerIdentityModel(
            mode: 'roleplay',
            roleId: '刘备',
            displayName: '刘备',
            configured: true,
          ),
        );
        await _pumpPushedWorkspace(
          tester,
          size: const Size(360, 780),
          gateway: gw,
          themeMode: ThemeMode.dark,
        );
        expect(
          find.descendant(
            of: find.byKey(const Key('play-opening-button')),
            matching: find.text('扮演：刘备'),
          ),
          findsOneWidget,
        );
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      '360x780 写作第 2 层上下文条：目录按钮（含 0 章节态）与锚点条可点击、无重叠且返回书架正常',
      (WidgetTester tester) async {
        // 1. 有章节态：目录钮与 novel-anchor-bar 零相交且均稳定可点
        final gwWithChapters = _MobileTopbarGateway(withChapters: true);
        await _pumpPushedWorkspace(
          tester,
          size: const Size(360, 780),
          gateway: gwWithChapters,
          initialMode: WorldWorkspaceMode.novel,
        );

        final drawerBtn = find.byKey(const Key('novel-open-drawer-button'));
        final anchorBar = find.byKey(const Key('novel-anchor-bar'));
        expect(drawerBtn, findsOneWidget);
        expect(anchorBar, findsOneWidget);

        final drawerRect = tester.getRect(drawerBtn);
        final anchorRect = tester.getRect(anchorBar);
        expect(drawerRect.overlaps(anchorRect), isFalse);
        expect(anchorRect.left, greaterThan(drawerRect.right));

        // 点击 novel-anchor-bar 稳定打开章节设定，而非误触目录抽屉
        await tester.tap(anchorBar);
        await tester.pumpAndSettle();
        expect(find.text('章节设定'), findsOneWidget);
        expect(find.byKey(const Key('novel-chapter-drawer')), findsNothing);
        Navigator.of(tester.element(find.text('章节设定'))).pop();
        await tester.pumpAndSettle();

        // 点击目录按钮稳定打开章节目录抽屉
        await tester.tap(drawerBtn);
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('novel-chapter-drawer')), findsOneWidget);
        Navigator.of(
          tester.element(find.byKey(const Key('novel-chapter-drawer'))),
        ).pop();
        await tester.pumpAndSettle();

        // 点击左上返回按钮返回书架根页
        await tester.tap(find.byKey(const Key('novel-back-to-library-button')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('test-library-root')), findsOneWidget);
        expect(tester.takeException(), isNull);

        // 2. 0 章节空态：目录按钮仍在第 2 层上下文条中可随时打开抽屉
        final gwEmpty = _MobileTopbarGateway(withChapters: false);
        await _pumpPushedWorkspace(
          tester,
          size: const Size(360, 780),
          gateway: gwEmpty,
          textScale: 1.25,
          themeMode: ThemeMode.dark,
          initialMode: WorldWorkspaceMode.novel,
        );
        expect(find.byKey(const Key('novel-mobile-context-bar')), findsOneWidget);
        expect(find.byKey(const Key('novel-anchor-bar')), findsNothing);
        await tester.tap(find.byKey(const Key('novel-open-drawer-button')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('novel-chapter-drawer')), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );
  });
}
