import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/app.dart';
import 'package:yggdrasill_client/bridge/ygg_bridge.dart';
import 'package:yggdrasill_client/features/play/play_page.dart';
import 'package:yggdrasill_client/features/settings/settings_page.dart';
import 'package:yggdrasill_client/features/workbench/workbench_pane_tree.dart';
import 'package:yggdrasill_client/features/workbench/workbench_pane_view.dart';
import 'package:yggdrasill_client/l10n/app_localizations.dart';
import 'package:yggdrasill_client/models/llm_provider_presets.dart';
import 'package:yggdrasill_client/theme/ygg_icons.dart';
import 'package:yggdrasill_client/theme/ygg_theme.dart';
import 'package:yggdrasill_client/theme/ygg_tokens.dart';
import 'package:yggdrasill_client/utils/onboarding_store.dart';
import 'package:yggdrasill_client/widgets/desktop_title_bar.dart';

import 'ide_gateway_stub_mixin.dart';

class _PolishTestGateway with IdeGatewayStubMixin implements YggEngineGateway {
  _PolishTestGateway({AppSettings? settings})
    : _settings = settings ?? defaultAppSettings();

  AppSettings _settings;
  final List<AppSettings> savedSettingsLog = <AppSettings>[];
  final List<LlmStreamRequest> streamRequests = <LlmStreamRequest>[];
  int listModelsCalls = 0;
  int testConnectionCalls = 0;
  List<String> stubModels = <String>[
    'deepseek-chat',
    'deepseek-reasoner',
    'gpt-4o',
  ];

  final List<WorldMeta> worlds = <WorldMeta>[
    const WorldMeta(
      id: 'sanguo-bundled',
      title: '三国演义·第一至三回',
      subtitle: '中平元年四月，涿县城中，招军榜文贴在榜栏上。',
      sourceType: 'bundled',
      createdAt: '2026-12-06T00:00:00Z',
      updatedAt: '2026-12-06T00:00:00Z',
      activeSaveId: 'main',
      currentFloor: 1,
      currentTime: '中平001年04月02日',
      currentLocation: '涿县 · 招军榜文之前',
      pendingGrowthCount: 0,
      hasOriginCard: false,
      novelChapterCount: 0,
    ),
  ];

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
    savedSettingsLog.add(settings);
  }

  @override
  Future<List<String>> llmListModels({
    required String endpointUrl,
    required String apiKey,
  }) async {
    listModelsCalls++;
    return List<String>.from(stubModels);
  }

  @override
  Future<LlmConnectionTestResult> llmTestConnection({
    required String endpointUrl,
    required String apiKey,
    required String model,
  }) async {
    testConnectionCalls++;
    return LlmConnectionTestResult(
      ok: true,
      elapsedMs: BigInt.from(42),
      preview: 'OK',
    );
  }

  @override
  Future<String> storageLoadWorldSession({
    required String appDataDir,
    required String worldId,
  }) async => jsonEncode(<String, Object?>{
    'meta': <String, Object?>{
      'id': worldId,
      'title': '三国演义·第一至三回',
      'subtitle': '中平元年四月',
      'source_type': 'bundled',
      'active_save_id': 'main',
      'current_floor': 1,
      'current_time': '中平001年04月02日',
      'current_location': '涿县',
      'worldline': '正史线',
      'pending_growth_count': 0,
      'has_origin_card': false,
    },
    'save': <String, Object?>{
      'save_id': 'main',
      'name': '默认存档',
      'session': <String, Object?>{'currentFloor': 1},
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
          'narration': '中平元年四月，涿县城中。',
          'warnings': const <String>[],
        },
        <String, Object?>{
          'floor': 1,
          'timestamp': '2026-12-06T00:05:00Z',
          'input': '拱手问礼',
          'narration': '张飞朗声一笑，邀众人入村店小酌。',
          'warnings': const <String>[],
        },
      ],
      'chat_lines': const <Object>[],
      'growth_inbox': const <Object>[],
      'updated_at': '2026-12-06T00:05:00Z',
    },
    'saves': const <Object>[],
  });

  @override
  Future<String> storagePrepareTurnContext({
    required String appDataDir,
    required String worldId,
    required String input,
  }) async => jsonEncode(<String, String>{'rendered': '<世界状态>涿县</世界状态>'});

  @override
  Future<String> storagePrepareBookkeeperPrompt({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
  }) async => jsonEncode(<String, Object?>{
    'system': 'sys',
    'user': narration,
    'schema': <String, Object?>{'type': 'object'},
  });

  @override
  Future<String> storageCommitTurn({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
    required String keepJsonText,
    bool allowPartial = false,
  }) async => storageLoadWorldSession(appDataDir: appDataDir, worldId: worldId);

  @override
  Future<String> storageInspectWorldGraph({
    required String appDataDir,
    required String worldId,
  }) async => jsonEncode(<String, Object?>{
    'ok': true,
    'currentTime': '中平001年04月02日',
    'worldline': '正史线',
    'worldlines': const <Object>[],
    'events': const <Object>[],
    'edges': const <Object>[],
    'characters': const <Object>[],
    'locations': const <Object>[],
    'factions': const <Object>[],
    'equipments': const <Object>[],
    'worldTexts': const <Object>[],
  });

  @override
  Stream<LlmStreamEvent> llmStreamChat(LlmStreamRequest request) async* {
    streamRequests.add(request);
    yield LlmStreamEvent(
      requestId: request.requestId,
      kind: LlmStreamEventKind.delta,
      delta: request.responseMode == LlmResponseMode.text
          ? '春风吹过桃园枝头。'
          : '{"ok":true}',
    );
    yield LlmStreamEvent(
      requestId: request.requestId,
      kind: LlmStreamEventKind.done,
      delta: '',
      finishReason: 'stop',
    );
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

AppSettings _configuredSettings({
  String baseUrl = 'https://api.deepseek.com/v1',
  String apiKey = 'sk-polish-test',
  String model = 'deepseek-chat',
  String? reasoningEffort,
  List<String> availableModels = const <String>[],
  List<RecentLocalProject> recentLocalProjects = const <RecentLocalProject>[],
}) {
  return AppSettings(
    themeMode: 'light',
    themePreset: 'gallery',
    fontSize: 16.0,
    lineHeight: 1.75,
    primaryModel: ModelProfile(
      baseUrl: baseUrl,
      apiKey: apiKey,
      model: model,
      temperature: 0.8,
      maxTokens: 2048,
      reasoningEffort: reasoningEffort,
      availableModels: availableModels,
    ),
    separateBookkeeper: false,
    bookkeeperModel: const ModelProfile(
      baseUrl: '',
      apiKey: '',
      model: '',
      temperature: 0.0,
      maxTokens: 1536,
      reasoningEffort: null,
      availableModels: <String>[],
    ),
    bookkeeperResponseMode: 'prompt_json',
    recentLocalProjects: recentLocalProjects,
    allowEditBuiltinSkills: false,
  );
}

void main() {
  group('A2: Dark mode title bar & subtle borders have no bright white ridge', () {
    test('charcoalDark borderSubtle uses low-contrast dark charcoal instead of 12% ivory', () {
      const dark = YggThemeTokens.charcoalDark;
      expect(dark.borderSubtle, isNot(const Color(0x1FEDEAE2)));
      // 不再高于 surfaceElevated 亮度，彻底杜绝暗色顶栏底边白脊
      expect(
        dark.borderSubtle.computeLuminance(),
        lessThanOrEqualTo(dark.surfaceElevated.computeLuminance()),
      );
    });

    testWidgets('DesktopTitleBar uses dark low-contrast bottom edge in dark mode', (
      WidgetTester tester,
    ) async {
      // 默认素白暗色使用不透明低亮度石板灰底边
      await tester.pumpWidget(
        MaterialApp(
          theme: YggTheme.light(),
          darkTheme: YggTheme.dark(),
          themeMode: ThemeMode.dark,
          home: const Scaffold(
            body: DesktopTitleBar(barKey: Key('test-gallery-dark-titlebar')),
          ),
        ),
      );
      final galleryDarkContainer = tester.widget<Container>(
        find.byKey(const Key('test-gallery-dark-titlebar')),
      );
      final galleryDarkDeco = galleryDarkContainer.decoration! as BoxDecoration;
      expect(
        (galleryDarkDeco.border! as Border).bottom.color,
        YggThemeTokens.galleryDark.borderSubtle,
      );

      // 暖纸暗色保持低亮度过渡底边
      await tester.pumpWidget(
        MaterialApp(
          theme: YggTheme.light(preset: YggThemePreset.paper),
          darkTheme: YggTheme.dark(preset: YggThemePreset.paper),
          themeMode: ThemeMode.dark,
          home: const Scaffold(
            body: DesktopTitleBar(barKey: Key('test-dark-titlebar')),
          ),
        ),
      );

      final darkContainer = tester.widget<Container>(
        find.byKey(const Key('test-dark-titlebar')),
      );
      final darkDeco = darkContainer.decoration! as BoxDecoration;
      final darkBottom = (darkDeco.border! as Border).bottom.color;
      expect(darkBottom, isNot(const Color(0x1FEDEAE2)));
      expect(
        darkBottom.computeLuminance(),
        lessThan(YggThemeTokens.charcoalDark.surfaceElevated.computeLuminance()),
      );
      expect(
        darkBottom.computeLuminance(),
        greaterThan(YggThemeTokens.charcoalDark.canvas.computeLuminance()),
      );

      // 暖纸亮色保持细边线
      await tester.pumpWidget(
        MaterialApp(
          theme: YggTheme.light(preset: YggThemePreset.paper),
          darkTheme: YggTheme.dark(preset: YggThemePreset.paper),
          themeMode: ThemeMode.light,
          home: const Scaffold(
            body: DesktopTitleBar(barKey: Key('test-light-titlebar')),
          ),
        ),
      );
      await tester.pumpAndSettle();
      final lightContainer = tester.widget<Container>(
        find.byKey(const Key('test-light-titlebar')),
      );
      final lightDeco = lightContainer.decoration! as BoxDecoration;
      expect(
        (lightDeco.border! as Border).bottom.color,
        YggThemeTokens.paperLight.borderSubtle,
      );
    });

    testWidgets(
      'R1: WorkbenchPaneTreeView has no accentPrimary top border line in single or multi pane (dark & light)',
      (WidgetTester tester) async {
        final singleLayout = WorkbenchLayoutState(
          root: PaneLeaf(
            paneId: 'pane-1',
            tabs: <WorkbenchTab>[WorkbenchTab.play()],
            activeTabId: 'play',
          ),
          activePaneId: 'pane-1',
        );

        final multiLayout = WorkbenchLayoutState(
          root: PaneSplit(
            splitId: 'split-1',
            axis: Axis.horizontal,
            ratio: 0.5,
            first: PaneLeaf(
              paneId: 'pane-1',
              tabs: <WorkbenchTab>[WorkbenchTab.play()],
              activeTabId: 'play',
            ),
            second: PaneLeaf(
              paneId: 'pane-2',
              tabs: <WorkbenchTab>[WorkbenchTab.novel()],
              activeTabId: 'novel',
            ),
          ),
          activePaneId: 'pane-1',
        );

        Widget buildHarness(WorkbenchLayoutState layout, ThemeMode mode) {
          return MaterialApp(
            theme: YggTheme.light(),
            darkTheme: YggTheme.dark(),
            themeMode: mode,
            locale: const Locale('zh'),
            localizationsDelegates: AppLocalizations.localizationsDelegates,
            supportedLocales: AppLocalizations.supportedLocales,
            home: Scaffold(
              body: Column(
                children: <Widget>[
                  const DesktopTitleBar(barKey: Key('wb-test-titlebar')),
                  Expanded(
                    child: WorkbenchPaneTreeView(
                      layout: layout,
                      tabTitleBuilder: (WorkbenchTab t) =>
                          t.kind == WorkbenchTabKind.play ? '游玩' : '写作',
                      tabIconBuilder: (WorkbenchTab t) =>
                          t.kind == WorkbenchTabKind.play
                          ? YggIcons.play
                          : YggIcons.novel,
                      isTabDirty: (_) => false,
                      contentBuilder: (_, _, _) => const SizedBox.expand(),
                      onFocusPane: (_) {},
                      onSelectTab: (_, _) {},
                      onCloseTab: (_, _) {},
                      onCloseOtherTabs: (_, _) {},
                      onSplitPane: (_, _, {String? tabId}) {},
                      onClosePane: (_) {},
                      onMoveTab: (_, _, _, _) {},
                      onUpdateSplitRatio: (_, _) {},
                    ),
                  ),
                ],
              ),
            ),
          );
        }

        void assertNoTopBorder(String paneKey) {
          final paneContainer = tester.widget<Container>(
            find.byKey(Key(paneKey)),
          );
          final deco = paneContainer.decoration as BoxDecoration?;
          final border = deco?.border as Border?;
          expect(border, isNull);
        }

        // 暗色单窗格（活跃态）无亮白顶边线
        await tester.pumpWidget(buildHarness(singleLayout, ThemeMode.dark));
        await tester.pumpAndSettle();
        assertNoTopBorder('wb-pane-pane-1');

        // 暗色多窗格（活跃与非活跃）均无顶边线
        await tester.pumpWidget(buildHarness(multiLayout, ThemeMode.dark));
        await tester.pumpAndSettle();
        assertNoTopBorder('wb-pane-pane-1');
        assertNoTopBorder('wb-pane-pane-2');

        // 亮色多窗格同样无顶边强调线
        await tester.pumpWidget(buildHarness(multiLayout, ThemeMode.light));
        await tester.pumpAndSettle();
        assertNoTopBorder('wb-pane-pane-1');
        assertNoTopBorder('wb-pane-pane-2');
      },
    );
  });

  group('A3: PlayPage model & reasoning effort controls (desktop & mobile)', () {
    testWidgets(
      'Desktop narrow split PlayPage switches model & effort, persists, syncs external updates, zero overflow',
      (WidgetTester tester) async {
        await tester.binding.setSurfaceSize(const Size(480, 720));
        addTearDown(() => tester.binding.setSurfaceSize(null));

        final gw = _PolishTestGateway();
        var currentSettings = _configuredSettings();
        late StateSetter outerSetState;

        await tester.pumpWidget(
          StatefulBuilder(
            builder: (BuildContext ctx, StateSetter setOuterState) {
              outerSetState = setOuterState;
              return YggdrasillApp(
                gateway: gw,
                appDataDir: '/tmp/ygg-polish-play-desktop',
                initialSettings: currentSettings,
                homeOverride: PlayPage(
                  gateway: gw,
                  appDataDir: '/tmp/ygg-polish-play-desktop',
                  worldId: 'sanguo-bundled',
                  settings: currentSettings,
                  onSettingsUpdated: (AppSettings next) {
                    setOuterState(() => currentSettings = next);
                  },
                  themeMode: ThemeMode.light,
                  onToggleTheme: () {},
                  embeddedInIde: true,
                ),
              );
            },
          ),
        );
        await tester.pumpAndSettle();

        expect(tester.takeException(), isNull);
        expect(find.byKey(const Key('play-model-dropdown')), findsOneWidget);
        expect(find.byKey(const Key('play-effort-dropdown')), findsOneWidget);
        expect(find.byKey(const Key('play-regenerate-button')), findsOneWidget);
        expect(find.byKey(const Key('play-rollback-button')), findsOneWidget);
        expect(gw.listModelsCalls, greaterThanOrEqualTo(1));

        // 切换模型为 deepseek-reasoner
        await tester.tap(find.byKey(const Key('play-model-dropdown')));
        await tester.pumpAndSettle();
        await tester.tap(
          find.byKey(const Key('play-model-opt-deepseek-reasoner')),
        );
        await tester.pumpAndSettle();
        expect(currentSettings.primaryModel.model, 'deepseek-reasoner');
        expect(gw.savedSettingsLog.last.primaryModel.model, 'deepseek-reasoner');

        // 切换思考强度为高
        await tester.tap(find.byKey(const Key('play-effort-dropdown')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('play-effort-opt-high')));
        await tester.pumpAndSettle();
        expect(currentSettings.primaryModel.reasoningEffort, 'high');
        expect(gw.savedSettingsLog.last.primaryModel.reasoningEffort, 'high');

        // 下一轮游玩发送立即使用新模型与新思考档位
        await tester.enterText(
          find.byKey(const Key('play-input-field')),
          '推门步入桃园',
        );
        await tester.tap(find.byKey(const Key('play-send-button')));
        await tester.pumpAndSettle();
        final narrativeReq = gw.streamRequests.firstWhere(
          (r) => r.responseMode == LlmResponseMode.text,
        );
        expect(narrativeReq.model, 'deepseek-reasoner');
        expect(narrativeReq.reasoningEffort, 'high');

        // 外部设置更新后 PlayPage 通过 didUpdateWidget 实时同步展示
        outerSetState(() {
          currentSettings = _configuredSettings(
            model: 'gpt-4o',
            reasoningEffort: 'low',
            availableModels: const <String>['deepseek-chat', 'gpt-4o'],
          );
        });
        await tester.pumpAndSettle();
        expect(find.text('gpt-4o'), findsOneWidget);
        expect(find.text('低'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'Mobile PlayPage displays shared model & effort switcher and persists changes',
      (WidgetTester tester) async {
        await tester.binding.setSurfaceSize(const Size(412, 892));
        addTearDown(() => tester.binding.setSurfaceSize(null));

        final gw = _PolishTestGateway();
        var currentSettings = _configuredSettings();

        await tester.pumpWidget(
          StatefulBuilder(
            builder: (BuildContext ctx, StateSetter setOuterState) {
              return YggdrasillApp(
                gateway: gw,
                appDataDir: '/tmp/ygg-polish-play-mobile',
                initialSettings: currentSettings,
                forceDesktopShell: false,
                homeOverride: PlayPage(
                  gateway: gw,
                  appDataDir: '/tmp/ygg-polish-play-mobile',
                  worldId: 'sanguo-bundled',
                  settings: currentSettings,
                  onSettingsUpdated: (AppSettings next) {
                    setOuterState(() => currentSettings = next);
                  },
                  themeMode: ThemeMode.light,
                  onToggleTheme: () {},
                  embeddedInIde: false,
                ),
              );
            },
          ),
        );
        await tester.pumpAndSettle();

        expect(tester.takeException(), isNull);
        expect(find.byKey(const Key('play-model-dropdown')), findsOneWidget);
        expect(find.byKey(const Key('play-effort-dropdown')), findsOneWidget);

        await tester.tap(find.byKey(const Key('play-effort-dropdown')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('play-effort-opt-medium')));
        await tester.pumpAndSettle();
        expect(currentSettings.primaryModel.reasoningEffort, 'medium');
        expect(gw.savedSettingsLog.last.primaryModel.reasoningEffort, 'medium');
      },
    );
  });

  testWidgets('最大输出长度默认留空，仅保存正整数（位于主力模型卡片，无需展开进阶设置）', (tester) async {
    await tester.binding.setSurfaceSize(const Size(850, 900));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final initial = defaultAppSettings();
    expect(initial.primaryModel.maxTokens, isNull);
    expect(initial.bookkeeperModel.maxTokens, isNull);
    final gateway = _PolishTestGateway();
    AppSettings? saved;
    await tester.pumpWidget(
      YggdrasillApp(
        gateway: gateway,
        appDataDir: '/tmp/ygg-settings-output-limit',
        initialSettings: initial,
        homeOverride: SettingsPage(
          gateway: gateway,
          appDataDir: '/tmp/ygg-settings-output-limit',
          initialSettings: initial,
          onSettingsUpdated: (settings) => saved = settings,
          themeMode: ThemeMode.light,
          onToggleTheme: () {},
        ),
      ),
    );
    await tester.pumpAndSettle();

    // 无需展开进阶设置，直接在主力模型卡片内可见「采样参数（可选）」、温度与最大输出长度
    final primaryCard = find.byKey(const Key('settings-primary-model-card'));
    final heading = find.byKey(const Key('settings-primary-params-heading'));
    final tempField = find.byKey(const Key('settings-primary-temperature'));
    final field = find.byKey(const Key('settings-primary-max-tokens'));
    final advanced = find.byKey(const Key('settings-advanced-tile'));

    expect(
      find.descendant(of: primaryCard, matching: heading),
      findsOneWidget,
    );
    expect(tester.widget<Text>(heading).data, '采样参数（可选）');
    expect(
      find.descendant(of: primaryCard, matching: tempField),
      findsOneWidget,
    );
    expect(find.descendant(of: primaryCard, matching: field), findsOneWidget);
    expect(find.byKey(const Key('settings-primary-params-row')), findsOneWidget);

    await tester.ensureVisible(field);
    final widget = tester.widget<TextField>(field);
    expect(widget.controller!.text, isEmpty);
    expect(widget.decoration!.hintText, '留空由模型默认决定');
    for (final (input, expected) in [
      ('4096', 4096),
      ('32768', 32768),
      ('', null),
      ('0', null),
      ('abc', null),
      ('-1', null),
    ]) {
      saved = null;
      await tester.enterText(field, input);
      await tester.pump(const Duration(milliseconds: 400));
      await tester.pumpAndSettle();
      expect(saved, isNotNull, reason: input);
      expect(saved?.primaryModel.maxTokens, expected, reason: input);
      expect(saved?.bookkeeperModel.maxTokens, isNull);
    }

    // 窄宽自动折成单列且 0 溢出
    await tester.binding.setSurfaceSize(const Size(430, 900));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.byKey(const Key('settings-primary-params-row')), findsNothing);
    expect(
      tester.getTopLeft(field).dy,
      greaterThan(tester.getBottomLeft(tempField).dy),
    );

    // 展开进阶设置：副标题已更新且内部不再出现温度或最大输出长度框
    await tester.binding.setSurfaceSize(const Size(850, 900));
    await tester.pumpAndSettle();
    expect(
      find.descendant(
        of: advanced,
        matching: find.text('设置独立后台模型、应答格式与内置技能权限。'),
      ),
      findsOneWidget,
    );
    await tester.ensureVisible(advanced);
    await tester.tap(advanced);
    await tester.pumpAndSettle();
    expect(find.descendant(of: advanced, matching: tempField), findsNothing);
    expect(find.descendant(of: advanced, matching: field), findsNothing);
  });

  testWidgets('YG-MAP-03A v4：暗色设置页主力模型采样参数归位 2× 视觉实证', (
    WidgetTester tester,
  ) async {
    tester.view.devicePixelRatio = 1;
    tester.view.physicalSize = const Size(920, 820);
    addTearDown(tester.view.reset);

    final fontFile = Platform.environment['YGG_MAP_CAPTURE_FONT'];
    if (fontFile != null && fontFile.isNotEmpty) {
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
          final loader = FontLoader(name)
            ..addFont(Future<ByteData>.value(bytes));
          await loader.load();
        }
        final icons = FontLoader('packages/lucide_icons_flutter/Lucide')
          ..addFont(
            rootBundle.load(
              'packages/lucide_icons_flutter/assets/build_font/LucideVariable-w400.ttf',
            ),
          );
        await icons.load();
      });
    }

    final initial = _configuredSettings(
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-demo-masked-key',
      model: 'deepseek-chat',
      reasoningEffort: 'high',
      availableModels: const <String>['deepseek-chat', 'deepseek-reasoner'],
    );
    final settingsWithEmptyMax = AppSettings(
      themeMode: 'dark',
      themePreset: initial.themePreset,
      fontSize: initial.fontSize,
      lineHeight: initial.lineHeight,
      primaryModel: ModelProfile(
        baseUrl: initial.primaryModel.baseUrl,
        apiKey: initial.primaryModel.apiKey,
        model: initial.primaryModel.model,
        temperature: 0.8,
        maxTokens: null,
        reasoningEffort: 'high',
        availableModels: initial.primaryModel.availableModels,
      ),
      separateBookkeeper: false,
      bookkeeperModel: initial.bookkeeperModel,
      bookkeeperResponseMode: initial.bookkeeperResponseMode,
      recentLocalProjects: initial.recentLocalProjects,
      allowEditBuiltinSkills: false,
    );
    final gateway = _PolishTestGateway(settings: settingsWithEmptyMax);
    const captureKey = Key('settings-v4-capture-boundary');

    await tester.pumpWidget(
      RepaintBoundary(
        key: captureKey,
        child: YggdrasillApp(
          gateway: gateway,
          appDataDir: '/tmp/ygg-settings-v4-dark',
          initialSettings: settingsWithEmptyMax,
          homeOverride: SettingsPage(
            gateway: gateway,
            appDataDir: '/tmp/ygg-settings-v4-dark',
            initialSettings: settingsWithEmptyMax,
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.dark,
            onToggleTheme: () {},
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(
      find.byKey(const Key('settings-primary-params-heading')),
      findsOneWidget,
    );
    expect(
      find.byKey(const Key('settings-primary-max-tokens')),
      findsOneWidget,
    );

    final dir = Platform.environment['YGG_MAP_CAPTURE_DIR'];
    if (dir != null && dir.isNotEmpty) {
      await tester.runAsync(() async {
        final boundary = tester.renderObject<RenderRepaintBoundary>(
          find.byKey(captureKey),
        );
        final image = await boundary.toImage(pixelRatio: 2);
        final png = await image.toByteData(format: ui.ImageByteFormat.png);
        await Directory(dir).create(recursive: true);
        await File(
          '$dir/03-settings-primary-sampling-dark-2x.png',
        ).writeAsBytes(png!.buffer.asUint8List());
        image.dispose();
      });
    }
  });

  group('A4/R2: Inline LLM provider preset dropdown in SettingsPage', () {
    test('LlmProviderPresets resolves 6 built-in providers and trailing slashes', () {
      expect(LlmProviderPresets.builtIn.length, 6);
      expect(LlmProviderPresets.deepSeek.baseUrl, 'https://api.deepseek.com/v1');
      expect(LlmProviderPresets.miniMax.baseUrl, 'https://api.minimaxi.com/v1');
      expect(
        LlmProviderPresets.googleAiStudio.baseUrl,
        'https://generativelanguage.googleapis.com/v1beta/openai',
      );
      expect(LlmProviderPresets.openAi.baseUrl, 'https://api.openai.com/v1');
      expect(
        LlmProviderPresets.openRouter.baseUrl,
        'https://openrouter.ai/api/v1',
      );
      expect(
        LlmProviderPresets.siliconFlow.baseUrl,
        'https://api.siliconflow.cn/v1',
      );

      expect(
        LlmProviderPresets.matchByBaseUrl('https://api.deepseek.com/v1/')?.id,
        LlmProviderPresets.idDeepSeek,
      );
      expect(
        LlmProviderPresets.matchByBaseUrl(
          'https://generativelanguage.googleapis.com/v1beta/openai/',
        )?.id,
        LlmProviderPresets.idGoogle,
      );
      expect(
        LlmProviderPresets.matchByBaseUrl('https://custom.proxy.local/v1'),
        isNull,
      );
    });

    testWidgets(
      'SettingsPage uses inline Base URL dropdown (no standalone bar), fills URL, clears stale models, fetches new models, and checks reverse match',
      (WidgetTester tester) async {
        await tester.binding.setSurfaceSize(const Size(430, 900));
        addTearDown(() => tester.binding.setSurfaceSize(null));

        final gw = _PolishTestGateway();
        AppSettings? updated;
        final initial = _configuredSettings(
          baseUrl: 'https://old.example.com/v1',
          apiKey: 'sk-existing-key',
          model: 'old-model',
          availableModels: const <String>['stale-old-model'],
        );

        await tester.pumpWidget(
          YggdrasillApp(
            gateway: gw,
            appDataDir: '/tmp/ygg-polish-presets',
            initialSettings: initial,
            homeOverride: SettingsPage(
              gateway: gw,
              appDataDir: '/tmp/ygg-polish-presets',
              initialSettings: initial,
              onSettingsUpdated: (AppSettings next) => updated = next,
              themeMode: ThemeMode.light,
              onToggleTheme: () {},
            ),
          ),
        );
        await tester.pumpAndSettle();

        // 已彻底移除独立服务商按钮条，改为 API Base URL 栏内下拉触发
        expect(
          find.byKey(const Key('settings-primary-preset-bar')),
          findsNothing,
        );
        expect(
          find.byKey(const Key('settings-primary-preset-dropdown')),
          findsOneWidget,
        );

        // 展开下拉菜单：初始自定义地址无任何勾选，6 家内置服务商齐全
        await tester.tap(
          find.byKey(const Key('settings-primary-preset-dropdown')),
        );
        await tester.pumpAndSettle();
        for (final preset in LlmProviderPresets.builtIn) {
          expect(
            find.byKey(Key('settings-primary-preset-${preset.id}')),
            findsOneWidget,
          );
          expect(
            find.byKey(Key('settings-primary-preset-check-${preset.id}')),
            findsNothing,
          );
        }

        // 点选 DeepSeek：填入 URL、自动保存、清空旧模型并触发拉取新模型
        await tester.tap(
          find.byKey(const Key('settings-primary-preset-deepseek')),
        );
        await tester.pumpAndSettle();

        final urlField = tester.widget<TextField>(
          find.byKey(const Key('settings-primary-url')),
        );
        expect(urlField.controller?.text, 'https://api.deepseek.com/v1');
        expect(updated?.primaryModel.baseUrl, 'https://api.deepseek.com/v1');
        expect(gw.listModelsCalls, greaterThanOrEqualTo(1));
        expect(
          updated?.primaryModel.availableModels,
          isNot(contains('stale-old-model')),
        );
        expect(
          updated?.primaryModel.availableModels,
          contains('deepseek-reasoner'),
        );

        // 再次展开下拉验证 DeepSeek 勾选反显，并切换至 Google AI Studio
        await tester.tap(
          find.byKey(const Key('settings-primary-preset-dropdown')),
        );
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('settings-primary-preset-check-deepseek')),
          findsOneWidget,
        );
        await tester.tap(
          find.byKey(const Key('settings-primary-preset-google')),
        );
        await tester.pumpAndSettle();
        expect(
          urlField.controller?.text,
          'https://generativelanguage.googleapis.com/v1beta/openai',
        );

        // 手改 Base URL 带尾斜杠，展开下拉反显「硅基流动」勾选态
        await tester.enterText(
          find.byKey(const Key('settings-primary-url')),
          'https://api.siliconflow.cn/v1/',
        );
        await tester.pumpAndSettle();
        await tester.tap(
          find.byKey(const Key('settings-primary-preset-dropdown')),
        );
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('settings-primary-preset-check-siliconflow')),
          findsOneWidget,
        );
        // 关闭菜单（点空白或选当前项）
        await tester.tap(
          find.byKey(const Key('settings-primary-preset-siliconflow')),
        );
        await tester.pumpAndSettle();

        // 展开进阶设置并开启独立后台模型，验证后台模型同样使用栏内下拉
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

        expect(
          find.byKey(const Key('settings-keeper-preset-bar')),
          findsNothing,
        );
        final keeperDropdown = find.byKey(
          const Key('settings-keeper-preset-dropdown'),
        );
        await tester.ensureVisible(keeperDropdown);
        await tester.tap(keeperDropdown);
        await tester.pumpAndSettle();

        await tester.tap(
          find.byKey(const Key('settings-keeper-preset-minimax')),
        );
        await tester.pumpAndSettle();
        expect(updated?.bookkeeperModel.baseUrl, 'https://api.minimaxi.com/v1');
        expect(tester.takeException(), isNull);
      },
    );
  });

  group('A5: 3-step first-launch onboarding, persistence, guards & settings re-open', () {
    late Directory tempDir;

    setUp(() async {
      OnboardingStore.clearMemoryFallback();
      tempDir = await Directory.systemTemp.createTemp('ygg_onboarding_test_');
    });

    tearDown(() async {
      if (await tempDir.exists()) {
        await tempDir.delete(recursive: true);
      }
    });

    testWidgets(
      'Branch 1 & 2: Fresh cold start auto-shows 3-step onboarding, configures & persists, second launch does not re-pop',
      (WidgetTester tester) async {
        await tester.binding.setSurfaceSize(const Size(1280, 820));
        addTearDown(() => tester.binding.setSurfaceSize(null));

        final gw = _PolishTestGateway(settings: defaultAppSettings());

        // 首次冷启动（无 onboarding_state.json、无 API Key、无本地项目）
        await tester.pumpWidget(
          YggdrasillApp(
            gateway: gw,
            appDataDir: tempDir.path,
            forceDesktopShell: true,
          ),
        );
        await tester.pumpAndSettle();

        expect(find.byKey(const Key('onboarding-dialog')), findsOneWidget);
        expect(find.byKey(const Key('onboarding-step-1')), findsOneWidget);
        expect(find.text('欢迎使用 Yggdrasill'), findsOneWidget);

        // 第 1 步 -> 第 2 步
        await tester.tap(find.byKey(const Key('onboarding-next-btn')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('onboarding-step-2')), findsOneWidget);

        // 在第 2 步确认无独立预设条，改为 Base URL 栏内下拉选择服务商
        expect(find.byKey(const Key('onboarding-preset-bar')), findsNothing);
        await tester.tap(find.byKey(const Key('onboarding-preset-dropdown')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('onboarding-preset-deepseek')));
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const Key('onboarding-api-key')),
          'sk-onboard-key',
        );
        await tester.pump(const Duration(milliseconds: 550));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('onboarding-test-connection-btn')));
        await tester.pumpAndSettle();
        expect(gw.testConnectionCalls, 1);
        expect(find.byKey(const Key('onboarding-test-result')), findsOneWidget);
        expect(gw._settings.primaryModel.baseUrl, 'https://api.deepseek.com/v1');
        expect(gw._settings.primaryModel.apiKey, 'sk-onboard-key');

        // 第 2 步 -> 第 3 步 -> 进入工作台
        await tester.tap(find.byKey(const Key('onboarding-next-btn')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('onboarding-step-3')), findsOneWidget);
        expect(
          find.byKey(const Key('onboarding-open-sample-btn')),
          findsOneWidget,
        );
        await tester.tap(find.byKey(const Key('onboarding-finish-btn')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('onboarding-dialog')), findsNothing);

        // 验证 onboarding_state.json 已落盘
        final stateFile = File(
          '${tempDir.path}${Platform.pathSeparator}${OnboardingStore.fileName}',
        );
        expect(stateFile.existsSync(), isTrue);
        expect(await OnboardingStore.isCompleted(tempDir.path), isTrue);

        // 二次冷启动（即使设置清空）不再自动弹出
        final gw2 = _PolishTestGateway(settings: defaultAppSettings());
        await tester.pumpWidget(
          YggdrasillApp(
            key: const ValueKey<String>('second-launch'),
            gateway: gw2,
            appDataDir: tempDir.path,
            forceDesktopShell: true,
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('onboarding-dialog')), findsNothing);
      },
    );

    testWidgets(
      'Branch 3: Skipping onboarding on step 1 persists completion and prevents re-popup',
      (WidgetTester tester) async {
        await tester.binding.setSurfaceSize(const Size(412, 892));
        addTearDown(() => tester.binding.setSurfaceSize(null));

        final gw = _PolishTestGateway(settings: defaultAppSettings());
        await tester.pumpWidget(
          YggdrasillApp(
            gateway: gw,
            appDataDir: tempDir.path,
            forceDesktopShell: false,
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('onboarding-dialog')), findsOneWidget);

        await tester.tap(find.byKey(const Key('onboarding-skip-btn')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('onboarding-dialog')), findsNothing);
        expect(await OnboardingStore.isCompleted(tempDir.path), isTrue);
      },
    );

    testWidgets(
      'Branch 4: Existing users with API Key or recent local projects are never interrupted',
      (WidgetTester tester) async {
        await tester.binding.setSurfaceSize(const Size(1280, 820));
        addTearDown(() => tester.binding.setSurfaceSize(null));

        // 4a. 已有 API Key
        final gwWithKey = _PolishTestGateway(
          settings: _configuredSettings(apiKey: 'sk-old-user'),
        );
        await tester.pumpWidget(
          YggdrasillApp(
            key: const ValueKey<String>('old-user-key'),
            gateway: gwWithKey,
            appDataDir: tempDir.path,
            forceDesktopShell: true,
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('onboarding-dialog')), findsNothing);

        // 4b. 已有本地作品目录
        final gwWithProject = _PolishTestGateway(
          settings: _configuredSettings(
            baseUrl: '',
            apiKey: '',
            model: '',
            recentLocalProjects: const <RecentLocalProject>[
              RecentLocalProject(
                rootPath: '/workspace/existing',
                title: '旧作',
                lastOpenedAt: '2026-12-01T00:00:00Z',
                fileCount: 12,
              ),
            ],
          ),
        );
        await tester.pumpWidget(
          YggdrasillApp(
            key: const ValueKey<String>('old-user-project'),
            gateway: gwWithProject,
            appDataDir: tempDir.path,
            forceDesktopShell: true,
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('onboarding-dialog')), findsNothing);
      },
    );

    testWidgets(
      'Branch 5: initialSettings suppresses auto-popup unless forceShowOnboarding is true, and Settings re-opens onboarding',
      (WidgetTester tester) async {
        await tester.binding.setSurfaceSize(const Size(1280, 820));
        addTearDown(() => tester.binding.setSurfaceSize(null));

        final gw = _PolishTestGateway();

        // 传入 initialSettings 默认不自动弹出
        await tester.pumpWidget(
          YggdrasillApp(
            key: const ValueKey<String>('with-initial-settings'),
            gateway: gw,
            appDataDir: tempDir.path,
            initialSettings: defaultAppSettings(),
            forceDesktopShell: true,
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('onboarding-dialog')), findsNothing);

        // forceShowOnboarding: true 显式驱动弹出
        await tester.pumpWidget(
          YggdrasillApp(
            key: const ValueKey<String>('forced-onboarding'),
            gateway: gw,
            appDataDir: tempDir.path,
            initialSettings: defaultAppSettings(),
            forceDesktopShell: true,
            forceShowOnboarding: true,
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('onboarding-dialog')), findsOneWidget);
        await tester.tap(find.byKey(const Key('onboarding-skip-btn')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('onboarding-dialog')), findsNothing);

        // 进入设置页，点击底部「新手引导」重看入口重新打开完整 3 步引导
        await tester.tap(find.byKey(const Key('ide-welcome-settings-button')));
        await tester.pumpAndSettle();
        final reopenBtn = find.byKey(
          const Key('settings-open-onboarding-button'),
        );
        await tester.ensureVisible(reopenBtn);
        await tester.tap(reopenBtn);
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('onboarding-dialog')), findsOneWidget);
        expect(find.byKey(const Key('onboarding-step-1')), findsOneWidget);
      },
    );
  });
}
