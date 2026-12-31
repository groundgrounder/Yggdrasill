import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/app.dart';
import 'package:yggdrasill_client/bridge/ygg_bridge.dart';
import 'package:yggdrasill_client/features/agent/agent_skills_sheet.dart';
import 'package:yggdrasill_client/features/bootstrap/bootstrap_page.dart';
import 'package:yggdrasill_client/features/ide/ide_welcome_page.dart';
import 'package:yggdrasill_client/features/settings/settings_page.dart';
import 'package:yggdrasill_client/l10n/app_localizations.dart';
import 'package:yggdrasill_client/models/cli_agent_models.dart';
import 'package:yggdrasill_client/models/norms_models.dart';
import 'package:yggdrasill_client/theme/ygg_theme.dart';
import 'package:yggdrasill_client/theme/ygg_tokens.dart';
import 'package:yggdrasill_client/utils/ui_locale_store.dart';
import 'package:yggdrasill_client/widgets/desktop_title_bar.dart';
import 'package:yggdrasill_client/widgets/ygg_particle_tree.dart';

import 'ide_gateway_stub_mixin.dart';

class _FakeBootstrapGateway with IdeGatewayStubMixin implements YggEngineGateway {
  _FakeBootstrapGateway({
    this.failEngineInfo = false,
    this.failSelfCheck = false,
  });

  final bool failEngineInfo;
  final bool failSelfCheck;

  @override
  Future<EngineInfo> getEngineInfo() async {
    if (failEngineInfo) {
      throw StateError('模拟 QuickJS 初始化失败');
    }
    return EngineInfo(
      engineVersion: '1.4.1',
      bundleSha256:
          'a3f2ee79c146d208d1faaa2730156ffea5b7d781cfa2a01e91aa480e2e89dd51',
      bundleBytes: BigInt.from(781210),
      quickjsReady: true,
    );
  }

  @override
  Future<String> playInitSandbox(String optionsJson) async {
    if (failSelfCheck) {
      throw StateError('模拟沙盒初始化异常');
    }
    return jsonEncode(<String, Object?>{
      'ok': true,
      'files': <String, String>{
        '世界书/设定/纪年.yaml': '前缀: 纪元\n年位数: 4\n月数: 12\n每月天数: 30\n',
        '世界书/世界概况/世界背景.txt': '背景概况: 雾中灯塔。\n',
      },
      'session': <String, Object?>{'currentFloor': 0, 'title': '雾中灯塔'},
      'state': <String, Object?>{
        '世界': <String, Object?>{'当前时间': '纪元0001年01月01日'},
      },
    });
  }

  @override
  Future<String> playBuildContext(String payloadJson) async {
    return jsonEncode(<String, Object?>{
      'rendered': '<协议>\n# 扮演准则\n</协议>\n\n<世界状态>\n当前时间: 纪元0001年01月01日\n</世界状态>',
    });
  }

  @override
  Future<String> checkWorldbook(String filesJson) async {
    return jsonEncode(<String, Object?>{
      'errors': const <Object>[],
      'hints': const <Object>[],
      'summary': <String, int>{'错误': 0, '提示': 0, '文件': 2},
    });
  }

  @override
  Future<String> compileAndRoute({
    required String filesJson,
    required String stateJson,
    required String inputText,
    required String optionsJson,
  }) async => '{}';

  @override
  Future<String> playInitCard({
    required String filesJson,
    required String optionsJson,
  }) async => '{}';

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
  Stream<LlmStreamEvent> llmStreamChat(LlmStreamRequest request) =>
      const Stream<LlmStreamEvent>.empty();

  @override
  Future<bool> llmCancelStream(String requestId) async => false;

  @override
  Future<LlmConnectionTestResult> llmTestConnection({
    required String endpointUrl,
    required String apiKey,
    required String model,
  }) async => LlmConnectionTestResult(
    ok: true,
    elapsedMs: BigInt.from(42),
    preview: 'OK',
  );

  @override
  Future<List<WorldMeta>> storageInitWorkspace({
    required String appDataDir,
    Uint8List? bundledSanguoZip,
  }) async => const <WorldMeta>[];

  @override
  Future<WorldMeta> storageInstallBundledWorld({
    required String appDataDir,
    required Uint8List bundledSanguoZip,
  }) async => throw UnimplementedError();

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
  Future<WorldMeta> storageCreateSandboxWorld({
    required String appDataDir,
    required String title,
    required String premise,
    required String protagonistName,
    required String openingGreeting,
  }) async => throw UnimplementedError();

  @override
  Future<void> storageDeleteWorld({
    required String appDataDir,
    required String worldId,
  }) async {}

  @override
  Future<String> storageLoadWorldSession({
    required String appDataDir,
    required String worldId,
  }) async => '{}';

  @override
  Future<List<SaveSlotSummary>> storageListSaves({
    required String appDataDir,
    required String worldId,
  }) async => const <SaveSlotSummary>[];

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
  Future<String> storageInspectWorldGraph({
    required String appDataDir,
    required String worldId,
  }) async => '{}';

  @override
  Future<WorldMeta> packageImportWorldZip({
    required String appDataDir,
    required String zipPath,
  }) async => throw UnimplementedError();

  @override
  Future<ExportPackageResult> packageExportWorldZip({
    required String appDataDir,
    required String worldId,
    required String outputPath,
  }) async => throw UnimplementedError();

  @override
  Future<WorldMeta> packageImportCard({
    required String appDataDir,
    required String filePath,
  }) async => throw UnimplementedError();

  @override
  Future<ExportPackageResult> packageExportCardPng({
    required String appDataDir,
    required String worldId,
    required String outputPath,
  }) async => throw UnimplementedError();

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
  }) async => '{}';

  @override
  Future<String> novelUpdateBookMeta({
    required String appDataDir,
    required String worldId,
    required String bookTitle,
    required String authorNote,
    required String defaultStyle,
  }) async => '{}';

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
  }) async => '{}';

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
  }) async => '{}';

  @override
  Future<String> novelReorderChapters({
    required String appDataDir,
    required String worldId,
    required String branchId,
    required List<String> orderedChapterIds,
  }) async => '{}';

  @override
  Future<String> novelDeleteChapter({
    required String appDataDir,
    required String worldId,
    required String chapterId,
  }) async => '{}';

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
  }) async => '{}';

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
  }) async => '{}';

  @override
  Future<String> novelDeleteBranch({
    required String appDataDir,
    required String worldId,
    required String branchId,
  }) async => '{}';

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
  }) async => throw UnimplementedError();
}

void main() {
  group('Editorial Design System tokens', () {
    test(
      'Gallery Light (default) uses single-plane #FAFAF8 hairline grid and sharp geometry',
      () {
        final theme = YggTheme.light();
        final tokens = theme.extension<YggThemeTokens>()!;

        expect(tokens.preset, YggThemePreset.gallery);
        expect(tokens.isGallery, isTrue);
        expect(tokens.canvas, const Color(0xFFFAFAF8));
        expect(tokens.surface, const Color(0xFFFAFAF8));
        expect(tokens.surfaceElevated, const Color(0xFFFAFAF8));
        expect(tokens.surfaceSubtle, const Color(0xFFF3F2EE));
        expect(tokens.inkPrimary, const Color(0xFF141413));
        expect(tokens.borderSubtle, const Color(0x17141413));
        expect(tokens.accentPrimary, const Color(0xFF141413));
        expect(theme.colorScheme.primary, tokens.accentPrimary);
        expect(theme.colorScheme.onPrimary, const Color(0xFFFAFAF8));
        expect(theme.colorScheme.scrim, tokens.scrim);
        expect(tokens.radiusXs, 3.0);
        expect(tokens.radiusTag, 3.5);
        expect(tokens.radiusSm, 4.0);
        expect(tokens.radiusMd, 6.0);
        expect(tokens.radiusLg, 6.0);
        expect(theme.colorScheme.surfaceTint, Colors.transparent);
        expect(theme.cardTheme.elevation, 0);
        expect(theme.appBarTheme.elevation, 0);
      },
    );

    test(
      'Gallery Dark (default) uses single-plane #0D1117 hairline grid and opaque slate border',
      () {
        final theme = YggTheme.dark();
        final tokens = theme.extension<YggThemeTokens>()!;

        expect(tokens.preset, YggThemePreset.gallery);
        expect(tokens.isGallery, isTrue);
        expect(tokens.canvas, const Color(0xFF0D1117));
        expect(tokens.surface, const Color(0xFF0D1117));
        expect(tokens.surfaceElevated, const Color(0xFF0D1117));
        expect(tokens.surfaceSubtle, const Color(0xFF131921));
        expect(tokens.inkPrimary, const Color(0xFFE6EDF3));
        expect(tokens.borderSubtle, const Color(0xFF1E2631));
        expect(tokens.accentPrimary, const Color(0xFFE6EDF3));
        expect(theme.colorScheme.primary, tokens.accentPrimary);
        expect(theme.colorScheme.onPrimary, const Color(0xFF0D1117));
        expect(theme.colorScheme.scrim, tokens.scrim);
        expect(tokens.radiusTag, 3.5);
        expect(tokens.radiusSm, 4.0);
        expect(tokens.radiusMd, 6.0);
        expect(tokens.radiusLg, 6.0);
      },
    );

    test(
      'Paper Light preserves warm paper surfaces and uses pure charcoal ink accent (zero green)',
      () {
        final theme = YggTheme.light(preset: YggThemePreset.paper);
        final tokens = theme.extension<YggThemeTokens>()!;

        expect(tokens.preset, YggThemePreset.paper);
        expect(tokens.isGallery, isFalse);
        expect(tokens.canvas, const Color(0xFFF7F4EE));
        expect(tokens.canvas, isNot(const Color(0xFFFFFFFF)));
        expect(tokens.surface, const Color(0xFFFCFBF8));
        expect(tokens.surfaceSubtle, const Color(0xFFEFECE4));
        expect(tokens.surfaceElevated, const Color(0xFFF3EFE6));
        expect(tokens.inkPrimary, const Color(0xFF22201D));
        expect(tokens.canvas, isNot(tokens.surface));
        expect(tokens.surface, isNot(tokens.surfaceSubtle));

        expect(tokens.accentPrimary, const Color(0xFF22201D));
        expect(tokens.accentPrimarySoft, const Color(0x1422201D));
        expect(theme.colorScheme.primary, tokens.accentPrimary);
        expect(theme.colorScheme.onPrimary, const Color(0xFFFCFBF8));
        expect(theme.colorScheme.primary, isNot(const Color(0xFF2F5D4B)));
        expect(theme.colorScheme.primary, isNot(const Color(0xFF6750A4)));
        expect(tokens.semanticWarning, const Color(0xFFA36A2B));
        expect(tokens.semanticError, const Color(0xFF9E3E37));
        expect(tokens.radiusTag, 999.0);
        expect(tokens.radiusSm, 6.0);
        expect(tokens.radiusMd, 10.0);
        expect(tokens.radiusLg, 14.0);

        expect(theme.colorScheme.surfaceTint, Colors.transparent);
        expect(theme.cardTheme.elevation, 0);
        expect(theme.appBarTheme.elevation, 0);
        expect(tokens.borderWidth, 1.0);
      },
    );

    test(
      'Charcoal Dark preserves charcoal paper surfaces and uses pure ivory accent (zero green)',
      () {
        final theme = YggTheme.dark(preset: YggThemePreset.paper);
        final tokens = theme.extension<YggThemeTokens>()!;

        expect(tokens.preset, YggThemePreset.paper);
        expect(tokens.isGallery, isFalse);
        expect(tokens.canvas, const Color(0xFF171614));
        expect(tokens.canvas, isNot(const Color(0xFF000000)));
        expect(
          (tokens.canvas.r * 255).round(),
          greaterThanOrEqualTo((tokens.canvas.b * 255).round()),
        );
        expect(tokens.surface, const Color(0xFF1F1E1B));
        expect(tokens.surfaceSubtle, const Color(0xFF282622));
        expect(tokens.surfaceElevated, const Color(0xFF2F2C27));
        expect(tokens.inkPrimary, const Color(0xFFEDEAE2));

        expect(tokens.accentPrimary, const Color(0xFFEDEAE2));
        expect(tokens.accentPrimarySoft, const Color(0x1FEDEAE2));
        expect(theme.colorScheme.primary, tokens.accentPrimary);
        expect(theme.colorScheme.onPrimary, const Color(0xFF171614));
        expect(theme.colorScheme.primary, isNot(const Color(0xFF6EA48C)));
        expect(tokens.semanticWarning, const Color(0xFFCFA05E));
        expect(tokens.semanticError, const Color(0xFFD97A73));
        expect(tokens.radiusTag, 999.0);
        expect(tokens.radiusSm, 6.0);
        expect(tokens.radiusMd, 10.0);
        expect(tokens.radiusLg, 14.0);
      },
    );

    test('parseYggThemePreset falls back to gallery for null or unknown values', () {
      expect(parseYggThemePreset(null), YggThemePreset.gallery);
      expect(parseYggThemePreset(''), YggThemePreset.gallery);
      expect(parseYggThemePreset('gallery'), YggThemePreset.gallery);
      expect(parseYggThemePreset('unknown'), YggThemePreset.gallery);
      expect(parseYggThemePreset('paper'), YggThemePreset.paper);
    });

    test('Reading typography enforces explicit FontWeight.w400 and line height', () {
      const reading = YggReadingTypography();
      expect(reading.lineHeight, 1.75);
      expect(reading.maxLineWidth, 680.0);

      final normal = reading.bodyStyle(YggThemeTokens.paperLight.inkPrimary);
      final clampedHigh = reading.bodyStyle(
        YggThemeTokens.paperLight.inkPrimary,
        scale: 3.0,
      );
      expect(normal.fontSize, 16.0);
      expect(normal.fontWeight, FontWeight.w400);
      expect(normal.height, 1.75);
      expect(clampedHigh.fontSize, closeTo(16.0 * reading.maxTextScale, 0.01));
    });
  });

  group('Chinese l10n & BootstrapPage diagnostics', () {
    testWidgets('renders Chinese ARB copy, toggles theme, and completes self-check', (
      WidgetTester tester,
    ) async {
      await tester.binding.setSurfaceSize(const Size(1200, 860));
      addTearDown(() => tester.binding.setSurfaceSize(null));

      final gw = _FakeBootstrapGateway();
      var mode = ThemeMode.light;
      await tester.pumpWidget(
        StatefulBuilder(
          builder: (BuildContext ctx, StateSetter setOuterState) {
            return YggdrasillApp(
              gateway: gw,
              appDataDir: '/tmp/ygg-test-bootstrap',
              initialThemeMode: mode,
              initialSettings: defaultAppSettings(),
              homeOverride: BootstrapPage(
                gateway: gw,
                themeMode: mode,
                onToggleTheme: () => setOuterState(() {
                  mode = mode == ThemeMode.dark
                      ? ThemeMode.light
                      : ThemeMode.dark;
                }),
              ),
            );
          },
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Yggdrasill'), findsOneWidget);
      expect(find.text('引擎状态'), findsOneWidget);
      expect(find.text('QuickJS 已就绪'), findsOneWidget);
      expect(find.text('v1.4.1'), findsOneWidget);
      expect(find.text('尚未运行自检'), findsOneWidget);

      await tester.tap(find.byKey(const Key('run-self-check-button')));
      await tester.pumpAndSettle();

      expect(find.text('引擎自检全部通过'), findsOneWidget);
      expect(find.text('1. 世界开局初始化'), findsOneWidget);
      expect(find.text('2. 上下文构建'), findsOneWidget);
      expect(find.text('3. 世界书规则检查'), findsOneWidget);
      expect(find.textContaining('0 错误'), findsOneWidget);
    });

    testWidgets('displays clean error states when engine or self-check fails', (
      WidgetTester tester,
    ) async {
      final gw = _FakeBootstrapGateway(
        failEngineInfo: true,
        failSelfCheck: true,
      );
      await tester.pumpWidget(
        YggdrasillApp(
          gateway: gw,
          appDataDir: '/tmp/ygg-test-bootstrap-err',
          initialSettings: defaultAppSettings(),
          homeOverride: BootstrapPage(
            gateway: gw,
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('内核加载异常'), findsWidgets);
      expect(find.text('重新读取状态'), findsOneWidget);

      await tester.tap(find.byKey(const Key('run-self-check-button')));
      await tester.pumpAndSettle();

      expect(find.text('自检执行未通过'), findsOneWidget);
      expect(find.textContaining('模拟沙盒初始化异常'), findsOneWidget);
    });

    testWidgets(
      'desktop BootstrapPage and SettingsPage use 42px DesktopTitleBar with 返回 tooltip',
      (WidgetTester tester) async {
        await tester.binding.setSurfaceSize(const Size(1200, 860));
        addTearDown(() => tester.binding.setSurfaceSize(null));

        final gw = _FakeBootstrapGateway();
        await tester.pumpWidget(
          YggdrasillApp(
            gateway: gw,
            appDataDir: '/tmp/ygg-test-desktop-bars',
            initialSettings: defaultAppSettings(),
            homeOverride: Builder(
              builder: (BuildContext ctx) => Scaffold(
                body: Center(
                  child: TextButton(
                    key: const Key('push-settings-btn'),
                    onPressed: () {
                      Navigator.of(ctx).push(
                        MaterialPageRoute<void>(
                          builder: (_) => SettingsPage(
                            gateway: gw,
                            appDataDir: '/tmp/ygg-test-desktop-bars',
                            initialSettings: defaultAppSettings(),
                            onSettingsUpdated: (_) {},
                            themeMode: ThemeMode.light,
                            onToggleTheme: () {},
                          ),
                        ),
                      );
                    },
                    child: const Text('open'),
                  ),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        // 1. 桌面 SettingsPage 使用 DesktopTitleBar，无 AppBar，返回按钮 tooltip 为「返回」
        await tester.tap(find.byKey(const Key('push-settings-btn')));
        await tester.pumpAndSettle();

        expect(
          find.byKey(const Key('settings-desktop-titlebar')),
          findsOneWidget,
        );
        expect(find.byType(DesktopTitleBar), findsOneWidget);
        expect(find.byType(AppBar), findsNothing);
        expect(find.byTooltip('返回'), findsOneWidget);
        expect(find.byTooltip('取消'), findsNothing);

        // 2. 从设置页推入桌面 BootstrapPage：使用 42px DesktopTitleBar，无移动 AppBar，返回 tooltip 为「返回」
        final openDiagBtn = find.byKey(
          const Key('settings-open-diagnostics-button'),
        );
        await tester.ensureVisible(openDiagBtn);
        await tester.tap(openDiagBtn);
        await tester.pumpAndSettle();

        expect(
          find.byKey(const Key('bootstrap-desktop-titlebar')),
          findsOneWidget,
        );
        expect(find.byType(AppBar), findsNothing);
        expect(find.byKey(const Key('bootstrap-back-button')), findsOneWidget);
        expect(find.byTooltip('返回'), findsOneWidget);
        expect(find.byKey(const Key('theme-toggle-button')), findsOneWidget);
        expect(find.text('引擎诊断'), findsOneWidget);
      },
      variant: TargetPlatformVariant.only(TargetPlatform.macOS),
    );

    testWidgets(
      'IdeWelcomePage shows YggParticleTreeMasthead in gallery and hides it in paper',
      (WidgetTester tester) async {
        await tester.binding.setSurfaceSize(const Size(1200, 860));
        addTearDown(() => tester.binding.setSurfaceSize(null));

        final gw = _FakeBootstrapGateway();
        const gallerySettings = AppSettings(
          themeMode: 'light',
          themePreset: 'gallery',
          fontSize: 16.0,
          lineHeight: 1.75,
          primaryModel: ModelProfile(
            baseUrl: '',
            apiKey: '',
            model: '',
            temperature: 0.8,
            maxTokens: null,
            reasoningEffort: null,
            availableModels: <String>[],
          ),
          separateBookkeeper: false,
          bookkeeperModel: ModelProfile(
            baseUrl: '',
            apiKey: '',
            model: '',
            temperature: 0.0,
            maxTokens: null,
            reasoningEffort: null,
            availableModels: <String>[],
          ),
          bookkeeperResponseMode: 'prompt_json',
          recentLocalProjects: <RecentLocalProject>[],
          allowEditBuiltinSkills: false,
        );
        const paperSettings = AppSettings(
          themeMode: 'light',
          themePreset: 'paper',
          fontSize: 16.0,
          lineHeight: 1.75,
          primaryModel: ModelProfile(
            baseUrl: '',
            apiKey: '',
            model: '',
            temperature: 0.8,
            maxTokens: null,
            reasoningEffort: null,
            availableModels: <String>[],
          ),
          separateBookkeeper: false,
          bookkeeperModel: ModelProfile(
            baseUrl: '',
            apiKey: '',
            model: '',
            temperature: 0.0,
            maxTokens: null,
            reasoningEffort: null,
            availableModels: <String>[],
          ),
          bookkeeperResponseMode: 'prompt_json',
          recentLocalProjects: <RecentLocalProject>[],
          allowEditBuiltinSkills: false,
        );

        await tester.pumpWidget(
          YggdrasillApp(
            gateway: gw,
            appDataDir: '/tmp/ygg-test-preset-welcome',
            forceDesktopShell: true,
            initialSettings: gallerySettings,
            initialWorlds: const <WorldMeta>[],
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byType(IdeWelcomePage), findsOneWidget);
        expect(find.byType(YggParticleTreeMasthead), findsOneWidget);

        await tester.tap(find.byKey(const Key('ide-welcome-settings-button')));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('settings-desktop-dialog')),
          findsOneWidget,
        );
        await tester.tap(find.byKey(const Key('settings-nav-appearance')));
        await tester.pumpAndSettle();
        final presetSegmented = find.byKey(
          const Key('settings-theme-preset-segmented'),
        );
        await tester.ensureVisible(presetSegmented);
        expect(find.text('主题风格'), findsOneWidget);
        expect(find.text('外观模式'), findsOneWidget);
        await tester.tap(find.text('暖纸'));
        await tester.pumpAndSettle();

        final appAfterPaper = tester.widget<MaterialApp>(
          find.byType(MaterialApp),
        );
        expect(
          appAfterPaper.theme!.extension<YggThemeTokens>()!.preset,
          YggThemePreset.paper,
        );
        expect(
          appAfterPaper.theme!.extension<YggThemeTokens>()!.canvas,
          YggThemeTokens.paperLight.canvas,
        );

        await tester.tap(find.byKey(const Key('settings-dialog-close-button')));
        await tester.pumpAndSettle();
        expect(find.byType(YggParticleTreeMasthead), findsNothing);

        // 显式注入 paperSettings 验证初始暖纸态
        await tester.pumpWidget(
          YggdrasillApp(
            gateway: gw,
            appDataDir: '/tmp/ygg-test-preset-welcome-2',
            forceDesktopShell: true,
            initialSettings: paperSettings,
            initialWorlds: const <WorldMeta>[],
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byType(YggParticleTreeMasthead), findsNothing);
      },
      variant: TargetPlatformVariant.only(TargetPlatform.macOS),
    );

    testWidgets(
      'openYggSettings shows split desktop dialog on macOS with zero overflow at 1200x860 and 480x720',
      (WidgetTester tester) async {
        await tester.binding.setSurfaceSize(const Size(1200, 860));
        addTearDown(() => tester.binding.setSurfaceSize(null));

        final gw = _FakeBootstrapGateway();
        await tester.pumpWidget(
          YggdrasillApp(
            gateway: gw,
            appDataDir: '/tmp/ygg-test-open-settings-mac',
            initialSettings: defaultAppSettings(),
            homeOverride: Builder(
              builder: (BuildContext ctx) => Scaffold(
                body: Center(
                  child: TextButton(
                    key: const Key('open-ygg-settings-btn'),
                    onPressed: () {
                      openYggSettings(
                        ctx,
                        gateway: gw,
                        appDataDir: '/tmp/ygg-test-open-settings-mac',
                        initialSettings: defaultAppSettings(),
                        onSettingsUpdated: (_) {},
                        themeMode: ThemeMode.light,
                        onToggleTheme: () {},
                      );
                    },
                    child: const Text('open'),
                  ),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(const Key('open-ygg-settings-btn')));
        await tester.pumpAndSettle();

        expect(
          find.byKey(const Key('settings-desktop-dialog')),
          findsOneWidget,
        );
        expect(
          find.byKey(const Key('settings-desktop-titlebar')),
          findsNothing,
        );
        expect(find.byType(AppBar), findsNothing);

        final navKeys = <Key>[
          const Key('settings-nav-models'),
          const Key('settings-nav-creative'),
          const Key('settings-nav-appearance'),
          const Key('settings-nav-cloud'),
          const Key('settings-nav-mcp'),
          const Key('settings-nav-about'),
        ];

        // 1200x860 宽屏双栏态切换全部分类零溢出
        for (final key in navKeys) {
          final finder = find.byKey(key);
          if (finder.evaluate().isEmpty) continue;
          await tester.tap(finder);
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull);
        }

        // 480x720 窄窗态自动切换水平胶囊导航，切换全部分类零溢出
        await tester.binding.setSurfaceSize(const Size(480, 720));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);

        for (final key in navKeys) {
          final finder = find.byKey(key);
          if (finder.evaluate().isEmpty) continue;
          await tester.ensureVisible(finder);
          await tester.tap(finder);
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull);
        }

        await tester.tap(find.byKey(const Key('settings-dialog-close-button')));
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('settings-desktop-dialog')), findsNothing);
      },
      variant: TargetPlatformVariant.only(TargetPlatform.macOS),
    );

    testWidgets(
      'openYggSettings pushes fullscreen AppBar SettingsPage on Android',
      (WidgetTester tester) async {
        await tester.binding.setSurfaceSize(const Size(420, 840));
        addTearDown(() => tester.binding.setSurfaceSize(null));

        final gw = _FakeBootstrapGateway();
        await tester.pumpWidget(
          YggdrasillApp(
            gateway: gw,
            appDataDir: '/tmp/ygg-test-open-settings-android',
            initialSettings: defaultAppSettings(),
            homeOverride: Builder(
              builder: (BuildContext ctx) => Scaffold(
                body: Center(
                  child: TextButton(
                    key: const Key('open-ygg-settings-btn'),
                    onPressed: () {
                      openYggSettings(
                        ctx,
                        gateway: gw,
                        appDataDir: '/tmp/ygg-test-open-settings-android',
                        initialSettings: defaultAppSettings(),
                        onSettingsUpdated: (_) {},
                        themeMode: ThemeMode.light,
                        onToggleTheme: () {},
                      );
                    },
                    child: const Text('open'),
                  ),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(const Key('open-ygg-settings-btn')));
        await tester.pumpAndSettle();

        expect(find.byKey(const Key('settings-desktop-dialog')), findsNothing);
        expect(find.byType(SettingsPage), findsOneWidget);
        expect(find.byType(AppBar), findsOneWidget);
        expect(
          find.byKey(const Key('settings-creative-interaction-card')),
          findsOneWidget,
        );
        expect(
          find.byKey(const Key('settings-creative-norms-card')),
          findsOneWidget,
        );
      },
      variant: TargetPlatformVariant.only(TargetPlatform.android),
    );

    testWidgets(
      'creative section auto-saves prefs, embeds global preset editor/importer in a single Dialog, and exposes CLI permission mode',
      (WidgetTester tester) async {
        await tester.binding.setSurfaceSize(const Size(1200, 860));
        addTearDown(() => tester.binding.setSurfaceSize(null));

        final gw = _CreativeSettingsTestGateway();
        await tester.pumpWidget(
          YggdrasillApp(
            gateway: gw,
            appDataDir: '/tmp/ygg-test-creative-settings',
            initialSettings: defaultAppSettings(),
            homeOverride: Builder(
              builder: (BuildContext ctx) => Scaffold(
                body: Center(
                  child: TextButton(
                    key: const Key('open-creative-settings-btn'),
                    onPressed: () {
                      openYggSettings(
                        ctx,
                        gateway: gw,
                        appDataDir: '/tmp/ygg-test-creative-settings',
                        initialSettings: defaultAppSettings(),
                        onSettingsUpdated: (_) {},
                        themeMode: ThemeMode.light,
                        onToggleTheme: () {},
                        cliDesktopOverride: true,
                        initialSection: YggSettingsSection.creative,
                        pickStPresetFile: () async => StPresetPickedFile(
                          name: 'sample.json',
                          bytes: Uint8List.fromList(utf8.encode('{}')),
                        ),
                      );
                    },
                    child: const Text('open-creative'),
                  ),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(const Key('open-creative-settings-btn')));
        await tester.pumpAndSettle();

        // 1) 直达「创作偏好」分栏且仅 1 层 Dialog
        expect(find.byType(Dialog), findsOneWidget);
        expect(
          find.byKey(const Key('settings-creative-interaction-card')),
          findsOneWidget,
        );

        // 切换三个开关并验证自动保存
        await tester.tap(
          find.byKey(const Key('settings-auto-approve-growth-switch')),
        );
        await tester.pumpAndSettle();
        expect(gw.savedCreativePrefs['auto_approve_growth'], isTrue);

        await tester.tap(
          find.byKey(const Key('settings-default-living-switch')),
        );
        await tester.pumpAndSettle();
        expect(gw.savedCreativePrefs['default_living'], isFalse);

        await tester.tap(
          find.byKey(const Key('settings-default-turn-options-switch')),
        );
        await tester.pumpAndSettle();
        expect(gw.savedCreativePrefs['default_turn_options'], isFalse);

        // 切换全局默认文本规范与文风并验证调用 normsUpdateProjectConfig(worldId: null, localRoot: null)
        await tester.tap(
          find.byKey(const Key('settings-global-text-norms-dropdown')),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.text('内置默认').last);
        await tester.pumpAndSettle();
        expect(gw.lastNormsWorldId, isNull);
        expect(gw.lastNormsLocalRoot, isNull);
        expect(gw.globalTextNorms, '内置默认');

        await tester.tap(
          find.byKey(const Key('settings-global-style-preset-dropdown')),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.text('冷峻简练').last);
        await tester.pumpAndSettle();
        expect(gw.globalStylePreset, '冷峻简练');

        // 2) 管理预设原位内嵌切换（严格保持单层 Dialog）
        await tester.tap(
          find.byKey(const Key('settings-manage-global-presets-btn')),
        );
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('norms-preset-editor-dialog')),
          findsOneWidget,
        );
        expect(find.byType(Dialog), findsOneWidget);
        await tester.tap(find.byKey(const Key('norms-dialog-close-btn')));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('settings-creative-norms-card')),
          findsOneWidget,
        );

        // 3) 导入酒馆预设原位内嵌切换（严格保持单层 Dialog）
        await tester.tap(
          find.byKey(const Key('settings-import-global-st-preset-btn')),
        );
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('st-preset-import-dialog')),
          findsOneWidget,
        );
        expect(find.byType(Dialog), findsOneWidget);
        await tester.tap(find.byKey(const Key('st-import-close-btn')));
        await tester.pumpAndSettle();

        // 4) 切到「模型连接」，选择 CLI 后端并切换执行权限持久化
        await tester.tap(find.byKey(const Key('settings-nav-models')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('settings-primary-backend-cli')));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const Key('settings-cli-permission-mode')),
          findsOneWidget,
        );
        await tester.tap(
          find.byKey(const Key('settings-cli-permission-interactive')),
        );
        await tester.pumpAndSettle();
        expect(gw.savedCliConfig['permission_mode'], kCliPermInteractive);

        // 窄窗 480x720 零溢出
        await tester.binding.setSurfaceSize(const Size(480, 720));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        await tester.tap(find.byKey(const Key('settings-nav-creative')));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
      },
      variant: TargetPlatformVariant.only(TargetPlatform.macOS),
    );
  });

  group('English l10n, UI locale switching & CJK glyph fallback', () {
    test('resolveYggUiLocale resolves runtime and test locales deterministically', () {
      expect(
        resolveYggUiLocale(
          mode: 'system',
          systemLocale: const Locale('en', 'US'),
          isFlutterTest: false,
        ),
        const Locale('en'),
      );
      expect(
        resolveYggUiLocale(
          mode: 'system',
          systemLocale: const Locale('fr', 'FR'),
          isFlutterTest: false,
        ),
        const Locale('en'),
      );
      expect(
        resolveYggUiLocale(
          mode: 'system',
          systemLocale: const Locale('zh', 'CN'),
          isFlutterTest: false,
        ),
        const Locale('zh'),
      );
      expect(
        resolveYggUiLocale(
          mode: 'system',
          systemLocale: const Locale('zh', 'TW'),
          isFlutterTest: false,
        ),
        const Locale('zh'),
      );
      expect(
        resolveYggUiLocale(
          mode: 'system',
          systemLocale: const Locale('en', 'US'),
          isFlutterTest: true,
        ),
        const Locale('zh'),
      );
      expect(
        resolveYggUiLocale(
          mode: 'en',
          systemLocale: const Locale('zh', 'CN'),
          isFlutterTest: false,
        ),
        const Locale('en'),
      );
      expect(
        resolveYggUiLocale(
          mode: 'zh',
          systemLocale: const Locale('en', 'US'),
          isFlutterTest: false,
        ),
        const Locale('zh'),
      );
    });

    test('UiLocaleStore persists ui_locale.json and falls back in memory', () async {
      UiLocaleStore.clearMemoryFallback();
      final tmpDir = Directory.systemTemp.createTempSync('ygg-ui-locale-test-');
      addTearDown(() {
        UiLocaleStore.clearMemoryFallback();
        if (tmpDir.existsSync()) {
          tmpDir.deleteSync(recursive: true);
        }
      });

      expect(await UiLocaleStore.loadMode(tmpDir.path), 'system');

      await UiLocaleStore.saveMode(tmpDir.path, 'en');
      expect(UiLocaleStore.loadModeSync(tmpDir.path), 'en');
      final raw = File(
        '${tmpDir.path}${Platform.pathSeparator}${UiLocaleStore.fileName}',
      ).readAsStringSync();
      expect((jsonDecode(raw) as Map<String, dynamic>)['mode'], 'en');

      await UiLocaleStore.saveMode(tmpDir.path, 'invalid-mode');
      expect(await UiLocaleStore.loadMode(tmpDir.path), 'system');

      await UiLocaleStore.saveMode('', 'zh');
      expect(UiLocaleStore.loadModeSync(''), 'zh');
    });

    testWidgets(
      'renders English UI copy, localized menus, ygg-map skill name, and preserves kYggSimplifiedChineseLocale',
      (WidgetTester tester) async {
        await tester.binding.setSurfaceSize(const Size(1200, 860));
        addTearDown(() => tester.binding.setSurfaceSize(null));

        final gw = _FakeBootstrapGateway();
        BuildContext? capturedCtx;
        await tester.pumpWidget(
          YggdrasillApp(
            gateway: gw,
            appDataDir: '/tmp/ygg-test-en-bootstrap',
            initialLocale: const Locale('en'),
            initialSettings: defaultAppSettings(),
            homeOverride: Builder(
              builder: (BuildContext ctx) {
                capturedCtx = ctx;
                return BootstrapPage(
                  gateway: gw,
                  themeMode: ThemeMode.light,
                  onToggleTheme: () {},
                );
              },
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('Engine Status'), findsOneWidget);
        expect(find.text('QuickJS Ready'), findsOneWidget);
        expect(find.text('No self-check run yet'), findsOneWidget);

        final l10nEn = AppLocalizations.of(capturedCtx!)!;
        expect(l10nEn.menuFile, 'File');
        expect(l10nEn.menuEdit, 'Edit');
        expect(l10nEn.menuView, 'View');
        expect(l10nEn.menuWindow, 'Window');
        expect(localizedSkillDisplayName(l10nEn, 'ygg-map'), 'Spatial Map');

        final theme = Theme.of(capturedCtx!);
        expect(theme.textTheme.bodyMedium?.locale, kYggSimplifiedChineseLocale);
        expect(yggMonoTextStyle().locale, kYggSimplifiedChineseLocale);
        expect(
          const YggReadingTypography()
              .bodyStyle(theme.extension<YggThemeTokens>()!.inkPrimary)
              .locale,
          kYggSimplifiedChineseLocale,
        );
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'SettingsPage language segmented control switches English and Chinese live and persists ui_locale.json',
      (WidgetTester tester) async {
        await tester.binding.setSurfaceSize(const Size(1200, 860));
        addTearDown(() => tester.binding.setSurfaceSize(null));

        final tmpDir = Directory.systemTemp.createTempSync(
          'ygg-settings-lang-test-',
        );
        addTearDown(() {
          UiLocaleStore.clearMemoryFallback();
          if (tmpDir.existsSync()) {
            tmpDir.deleteSync(recursive: true);
          }
        });

        final gw = _FakeBootstrapGateway();
        BuildContext? capturedCtx;
        await tester.pumpWidget(
          YggdrasillApp(
            gateway: gw,
            appDataDir: tmpDir.path,
            initialLocale: const Locale('en'),
            initialSettings: defaultAppSettings(),
            homeOverride: Builder(
              builder: (BuildContext ctx) {
                capturedCtx = ctx;
                return Scaffold(
                  body: Center(
                    child: TextButton(
                      key: const Key('open-lang-settings-btn'),
                      onPressed: () {
                        openYggSettings(
                          ctx,
                          gateway: gw,
                          appDataDir: tmpDir.path,
                          initialSettings: defaultAppSettings(),
                          onSettingsUpdated: (_) {},
                          themeMode: ThemeMode.light,
                          onToggleTheme: () {},
                          initialSection: YggSettingsSection.appearance,
                        );
                      },
                      child: const Text('open'),
                    ),
                  ),
                );
              },
            ),
          ),
        );
        await tester.pumpAndSettle();

        await tester.tap(find.byKey(const Key('open-lang-settings-btn')));
        await tester.pumpAndSettle();

        expect(
          find.byKey(const Key('settings-ui-language-segmented')),
          findsOneWidget,
        );
        expect(find.text('Language'), findsOneWidget);
        expect(find.text('Theme'), findsOneWidget);
        expect(find.text('Color Mode'), findsOneWidget);
        expect(find.text('External MCP'), findsOneWidget);
        expect(tester.takeException(), isNull);

        await tester.tap(
          find.descendant(
            of: find.byKey(const Key('settings-ui-language-segmented')),
            matching: find.text('简体中文'),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('界面语言'), findsOneWidget);
        expect(find.text('主题风格'), findsOneWidget);
        expect(find.text('外观模式'), findsOneWidget);
        expect(
          localizedSkillDisplayName(AppLocalizations.of(capturedCtx!)!, 'ygg-map'),
          '空间地图',
        );
        expect(await UiLocaleStore.loadMode(tmpDir.path), 'zh');

        await tester.tap(
          find.descendant(
            of: find.byKey(const Key('settings-ui-language-segmented')),
            matching: find.text('English'),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('Language'), findsOneWidget);
        expect(find.text('Theme'), findsOneWidget);
        expect(await UiLocaleStore.loadMode(tmpDir.path), 'en');
        expect(tester.takeException(), isNull);
      },
      variant: TargetPlatformVariant.only(TargetPlatform.macOS),
    );
  });
}

class _CreativeSettingsTestGateway extends _FakeBootstrapGateway {
  Map<String, dynamic> savedCreativePrefs = <String, dynamic>{
    'auto_approve_growth': false,
    'default_living': true,
    'default_turn_options': true,
  };
  Map<String, dynamic> savedCliConfig = <String, dynamic>{
    'primary_backend': 'api',
    'bookkeeper_backend': 'api',
    'permission_mode': 'auto_approve',
    'primary_cli': CliAgentProfileModel.defaultPrimary().toJson(),
    'bookkeeper_cli': CliAgentProfileModel.defaultBookkeeper().toJson(),
  };
  String globalTextNorms = '关闭';
  String globalStylePreset = '不限定';
  String? lastNormsWorldId = 'sentinel';
  String? lastNormsLocalRoot = 'sentinel';

  @override
  Future<String> storageLoadCreativePrefs({required String appDataDir}) async =>
      jsonEncode(savedCreativePrefs);

  @override
  Future<String> storageSaveCreativePrefs({
    required String appDataDir,
    required String prefsJson,
  }) async {
    savedCreativePrefs = Map<String, dynamic>.from(
      jsonDecode(prefsJson) as Map,
    );
    return jsonEncode(savedCreativePrefs);
  }

  @override
  Future<String> cliAgentLoadConfig({required String appDataDir}) async =>
      jsonEncode(savedCliConfig);

  @override
  Future<void> cliAgentSaveConfig({
    required String appDataDir,
    required String configJson,
  }) async {
    savedCliConfig = Map<String, dynamic>.from(jsonDecode(configJson) as Map);
  }

  @override
  Future<String> normsLoadOverview({
    required String appDataDir,
    String? worldId,
    String? localRoot,
  }) async => jsonEncode(<String, Object?>{
    'config': <String, String>{
      '文本规范': globalTextNorms,
      '文风': globalStylePreset,
    },
    'globalConfig': <String, String>{
      '文本规范': globalTextNorms,
      '文风': globalStylePreset,
    },
    'hasConfig': false,
    'hasGlobalConfig': true,
    'hasNormsDir': false,
    'projectScopeAvailable': false,
    'globalRoot': '$appDataDir/norms',
    'presets': <String, Object?>{
      '文本规范': <Map<String, Object?>>[
        <String, Object?>{
          'id': 'builtin',
          'name': '内置默认',
          'category': '文本规范',
          'source': 'builtin',
          'readonly': true,
          'meta': <String, String>{'标题': '内置默认'},
          'body': '默认规范',
        },
      ],
      '文风': <Map<String, Object?>>[
        <String, Object?>{
          'id': '冷峻简练',
          'name': '冷峻简练',
          'category': '文风',
          'source': 'builtin',
          'readonly': true,
          'meta': <String, String>{'标题': '冷峻简练'},
          'body': '冷峻简练',
        },
      ],
      '旁白': const <Object>[],
    },
  });

  @override
  Future<String> normsUpdateProjectConfig({
    required String appDataDir,
    String? worldId,
    String? localRoot,
    required String textNorms,
    required String stylePreset,
  }) async {
    lastNormsWorldId = worldId;
    lastNormsLocalRoot = localRoot;
    globalTextNorms = textNorms;
    globalStylePreset = stylePreset;
    return normsLoadOverview(
      appDataDir: appDataDir,
      worldId: worldId,
      localRoot: localRoot,
    );
  }
}
