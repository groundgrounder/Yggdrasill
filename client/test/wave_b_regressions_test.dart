import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/app.dart';
import 'package:yggdrasill_client/bridge/ygg_bridge.dart';
import 'package:yggdrasill_client/features/ide/ide_diff_viewer.dart';
import 'package:yggdrasill_client/features/ide/ide_shell_page.dart';
import 'package:yggdrasill_client/features/ide/ide_yaml_editor.dart';
import 'package:yggdrasill_client/features/novel/novel_page.dart';
import 'package:yggdrasill_client/features/play/play_page.dart';
import 'package:yggdrasill_client/features/settings/webdav_controller.dart';
import 'package:yggdrasill_client/features/settings/webdav_controls.dart';
import 'package:yggdrasill_client/features/workbench/workbench_pane_tree.dart';
import 'package:yggdrasill_client/features/workbench/workbench_pane_view.dart';
import 'package:yggdrasill_client/l10n/app_localizations.dart';
import 'package:yggdrasill_client/models/ide_models.dart';
import 'package:yggdrasill_client/models/novel_models.dart';
import 'package:yggdrasill_client/models/play_models.dart';
import 'package:yggdrasill_client/models/sync_models.dart';
import 'package:yggdrasill_client/theme/ygg_theme.dart';
import 'package:yggdrasill_client/utils/export_file_helper.dart';
import 'package:yggdrasill_client/utils/filename_utils.dart';

import 'ide_gateway_stub_mixin.dart';

Widget _wrapTestApp(Widget child) {
  return MaterialApp(
    theme: YggTheme.light(),
    locale: const Locale('zh'),
    localizationsDelegates: AppLocalizations.localizationsDelegates,
    supportedLocales: AppLocalizations.supportedLocales,
    home: child,
  );
}

class _WaveBGateway
    with IdeGatewayStubMixin
    implements YggEngineGateway, WebDavGateway {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);

  Completer<String>? writeFileCompleter;
  final List<String> writtenContents = <String>[];
  bool failNovelSave = false;
  int switchSaveCalls = 0;
  StreamController<LlmStreamEvent>? playStreamCtrl;
  WebDavConfig davConfig = const WebDavConfig();
  int davSyncCalls = 0;

  @override
  Future<String> workspaceWriteFile({
    required String rootPath,
    required String relPath,
    required String content,
  }) async {
    writtenContents.add(content);
    if (writeFileCompleter != null) {
      return writeFileCompleter!.future;
    }
    return jsonEncode(<String, Object?>{'fingerprint': 'fp-1'});
  }

  @override
  Future<String> ideInspectProject({
    required String filesJson,
    String optionsJson = '{}',
  }) async {
    return jsonEncode(<String, Object?>{
      'ok': true,
      'diagnostics': <Object?>[],
      'symbols': <Object?>[],
      'references': <Object?>[],
      'errorCount': 0,
      'warningCount': 0,
      'hintCount': 0,
    });
  }

  @override
  Future<List<WorldMeta>> storageListWorlds(String appDataDir) async =>
      const <WorldMeta>[];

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
    if (failNovelSave) {
      throw StateError('disk_full');
    }
    return jsonEncode(<String, Object?>{
      'world_id': worldId,
      'world_title': '测试',
      'manifest': <String, Object?>{
        'book_title': '测试',
        'author_note': '',
        'default_style': '',
        'chapters': <Object?>[],
      },
      'branches': <Object?>[],
      'active_chapter_id': chapterId,
      'active_content': content ?? '',
    });
  }

  @override
  Future<String> novelReadChapter({
    required String appDataDir,
    required String worldId,
    required String chapterId,
  }) async {
    return jsonEncode(<String, Object?>{
      'chapter_id': chapterId,
      'content': '第二章内容',
    });
  }

  @override
  Future<String> storagePrepareTurnContext({
    required String appDataDir,
    required String worldId,
    required String input,
  }) async {
    return jsonEncode(<String, Object?>{'rendered': 'system prompt'});
  }

  @override
  Stream<LlmStreamEvent> llmStreamChat(LlmStreamRequest req) {
    return (playStreamCtrl ?? StreamController<LlmStreamEvent>()).stream;
  }

  @override
  Future<bool> llmCancelStream(String requestId) async => true;

  @override
  Future<String> storageSwitchSave({
    required String appDataDir,
    required String worldId,
    required String saveId,
  }) async {
    switchSaveCalls++;
    return '{}';
  }

  @override
  Future<WebDavConfig> syncLoadConfig(String appDataDir) async => davConfig;

  @override
  Future<void> syncSaveConfig(String appDataDir, WebDavConfig config) async {
    davConfig = config;
  }

  @override
  Future<void> syncTestConnection(String appDataDir) async {}

  @override
  Future<SyncRunReport> syncRun(
    String appDataDir, {
    bool forceUnlock = false,
    void Function(SyncProgress progress)? onProgress,
  }) async {
    davSyncCalls++;
    return const SyncRunReport(
      uploaded: 0,
      downloaded: 0,
      deleted: 0,
      conflicts: <SyncConflict>[],
      settingsSynced: false,
      syncedWorks: 0,
      completedAt: '2026-12-10T12:00:00Z',
      summary: 'ok',
    );
  }

  @override
  Future<bool> syncCancel(String appDataDir) async => false;

  @override
  Future<String> syncBackupWork(
    String appDataDir, {
    String? workId,
    String? localRoot,
  }) async => 'b.zip';

  @override
  Future<List<CloudBackup>> syncListBackups(String appDataDir) async =>
      const <CloudBackup>[];

  @override
  Future<WorldMeta> syncRestoreBackup(String appDataDir, String name) async =>
      throw UnimplementedError();

  @override
  Future<WorldMeta> storageConvertLocalToManaged(
    String appDataDir,
    String rootPath,
  ) async => throw UnimplementedError();
}

void main() {
  group('YG-FIX-100B Wave B Regression Tests', () {
    testWidgets('窄窗多窗格分屏（totalMain < 240）安全收口，不抛出 clamp ArgumentError', (
      WidgetTester tester,
    ) async {
      final layout = WorkbenchLayoutState(
        root: PaneSplit(
          splitId: 'split-narrow',
          axis: Axis.horizontal,
          ratio: 0.5,
          first: PaneLeaf(
            paneId: 'pane-1',
            tabs: <WorkbenchTab>[WorkbenchTab.file('a.yaml')],
            activeTabId: 'file:a.yaml',
          ),
          second: PaneLeaf(
            paneId: 'pane-2',
            tabs: <WorkbenchTab>[WorkbenchTab.file('b.yaml')],
            activeTabId: 'file:b.yaml',
          ),
        ),
        activePaneId: 'pane-1',
      );

      await tester.pumpWidget(
        _wrapTestApp(
          Scaffold(
            body: SizedBox(
              width: 180,
              height: 160,
              child: WorkbenchPaneTreeView(
                layout: layout,
                tabTitleBuilder: (WorkbenchTab t) => t.filePath ?? t.id,
                tabIconBuilder: (_) => Icons.description,
                isTabDirty: (_) => false,
                contentBuilder: (_, _, _) => const SizedBox.shrink(),
                onFocusPane: (_) {},
                onSelectTab: (_, _) {},
                onCloseTab: (_, _) {},
                onCloseOtherTabs: (_, _) {},
                onSplitPane: (_, _, {tabId}) {},
                onClosePane: (_) {},
                onMoveTab: (_, _, _, _) {},
                onUpdateSplitRatio: (_, _) {},
              ),
            ),
          ),
        ),
      );
      await tester.pump();
      expect(tester.takeException(), isNull);
    });

    testWidgets('IDE 关闭脏标签弹未保存确认，且保存中途继续输入不误清脏标记', (
      WidgetTester tester,
    ) async {
      tester.view.physicalSize = const Size(1280, 840);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final gw = _WaveBGateway();
      const filePath = '世界书/设定/条目.yaml';
      final snapshot = IdeWorkspaceSnapshot(
        rootPath: '/tmp/wb-ide',
        title: '测试工程',
        fileCount: 1,
        files: const <String, String>{filePath: '名称: 原始\n'},
        fingerprints: const <String, String>{filePath: 'fp-0'},
        nodes: const <IdeFileNode>[
          IdeFileNode(
            path: filePath,
            name: '条目.yaml',
            section: '世界书',
            isDir: false,
            size: 12,
            fingerprint: 'fp-0',
          ),
        ],
        recentProjects: const <RecentLocalProject>[],
      );

      await tester.pumpWidget(
        _wrapTestApp(
          IdeShellPage(
            gateway: gw,
            appDataDir: '/tmp/app',
            settings: defaultAppSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            initialSnapshot: snapshot,
            initialInspection: IdeInspectionResult.empty(),
            initialOpenFile: filePath,
            enableExternalPolling: false,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 编辑文件变脏，但保存走挂起的 Completer
      final editorFinder = find.byKey(const Key('ide-yaml-textfield'));
      expect(editorFinder, findsOneWidget);
      await tester.enterText(editorFinder, '名称: 第一次修改\n');
      await tester.pump();

      gw.writeFileCompleter = Completer<String>();
      final saveFinder = find.byKey(const Key('ide-save-file-button'));
      await tester.ensureVisible(saveFinder);
      await tester.tap(saveFinder);
      await tester.pump();

      // 保存尚未完成时继续输入第二次修改
      await tester.enterText(editorFinder, '名称: 第二次修改\n');
      await tester.pump();

      gw.writeFileCompleter!.complete(
        jsonEncode(<String, Object?>{'fingerprint': 'fp-1'}),
      );
      await tester.pumpAndSettle();

      // 保存按钮必须保持可点击（仍为脏），且仅落盘了第一次快照
      expect(gw.writtenContents, equals(<String>['名称: 第一次修改\n']));
      final saveBtn = tester.widget<ButtonStyleButton>(
        find.byKey(const Key('ide-save-file-button')),
      );
      expect(saveBtn.onPressed, isNotNull);

      // 尝试关闭脏标签 -> 弹出确认对话框，点击「不保存」后方才关闭
      await tester.tap(find.byKey(const Key('wb-tab-close-pane-1-file:$filePath')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('ide-unsaved-confirm-dialog')),
        findsOneWidget,
      );
      await tester.tap(find.byKey(const Key('ide-unsaved-cancel-btn')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('wb-tab-pane-1-file:$filePath')),
        findsOneWidget,
      );

      await tester.tap(find.byKey(const Key('wb-tab-close-pane-1-file:$filePath')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('ide-unsaved-discard-btn')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('wb-tab-pane-1-file:$filePath')), findsNothing);
    });

    testWidgets('NovelPage 多场景章只读拦截，且保存失败暴露错误态并阻止切章', (
      WidgetTester tester,
    ) async {
      final gw = _WaveBGateway()..failNovelSave = true;
      final ctrl = NovelPageController();
      addTearDown(ctrl.dispose);

      // 1. 多场景章只读提示与禁写
      final multiWs = NovelWorkspaceModel(
        worldId: 'w1',
        worldTitle: '测试书',
        bookTitle: '测试书',
        authorNote: '',
        defaultStyle: '',
        chapters: const <NovelChapterMetaModel>[
          NovelChapterMetaModel(
            id: '正文/01-多场章',
            title: '多场章',
            branchId: 'main',
            volumeTitle: '正文',
            order: 1,
            status: 'draft',
            isMultiScene: true,
            anchor: NovelAnchorModel(),
            wordCount: 12,
            updatedAt: '2026-12-10T12:00:00Z',
          ),
        ],
        branches: const <NovelWhatIfBranchModel>[],
        activeChapterId: '正文/01-多场章',
        activeContent: '场景一\n\n场景二',
      );

      await tester.pumpWidget(
        _wrapTestApp(
          NovelPage(
            gateway: gw,
            appDataDir: '/tmp/app',
            worldId: 'w1',
            settings: defaultAppSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            initialWorkspace: multiWs,
            controller: ctrl,
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('novel-multiscene-readonly-banner')),
        findsOneWidget,
      );
      final bodyField = tester.widget<TextField>(
        find.byKey(const Key('novel-body-editor')),
      );
      expect(bodyField.readOnly, isTrue);

      // 2. 普通章保存失败时展示失败态并阻止切换章节
      final regularWs = NovelWorkspaceModel(
        worldId: 'w1',
        worldTitle: '测试书',
        bookTitle: '测试书',
        authorNote: '',
        defaultStyle: '',
        chapters: const <NovelChapterMetaModel>[
          NovelChapterMetaModel(
            id: '正文/01.md',
            title: '第一章',
            branchId: 'main',
            volumeTitle: '正文',
            order: 1,
            status: 'draft',
            anchor: NovelAnchorModel(),
            wordCount: 4,
            updatedAt: '2026-12-10T12:00:00Z',
          ),
          NovelChapterMetaModel(
            id: '正文/02.md',
            title: '第二章',
            branchId: 'main',
            volumeTitle: '正文',
            order: 2,
            status: 'draft',
            anchor: NovelAnchorModel(),
            wordCount: 4,
            updatedAt: '2026-12-10T12:00:00Z',
          ),
        ],
        branches: const <NovelWhatIfBranchModel>[],
        activeChapterId: '正文/01.md',
        activeContent: '初始正文',
      );

      await tester.pumpWidget(
        _wrapTestApp(
          NovelPage(
            key: const ValueKey<String>('regular-novel'),
            gateway: gw,
            appDataDir: '/tmp/app',
            worldId: 'w1',
            settings: defaultAppSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            initialWorkspace: regularWs,
            controller: ctrl,
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.enterText(
        find.byKey(const Key('novel-body-editor')),
        '修改但写入磁盘失败',
      );
      await tester.pump(const Duration(milliseconds: 650));
      await tester.pump();
      expect(find.byKey(const Key('novel-save-failed-retry')), findsOneWidget);

      ctrl.selectChapter('正文/02.md');
      await tester.pumpAndSettle();
      expect(ctrl.activeChapterId, equals('正文/01.md'));
    });

    testWidgets('PlayPage 流式生成中拒绝切换存档，避免跨存档串写', (
      WidgetTester tester,
    ) async {
      final gw = _WaveBGateway();
      final streamCtrl = StreamController<LlmStreamEvent>();
      addTearDown(streamCtrl.close);
      gw.playStreamCtrl = streamCtrl;

      final ctrl = PlayPageController();
      addTearDown(ctrl.dispose);

      final configured = AppSettings(
        themeMode: 'light',
        themePreset: 'gallery',
        fontSize: 16,
        lineHeight: 1.75,
        primaryModel: const ModelProfile(
          baseUrl: 'https://api.example.test/v1',
          apiKey: 'k',
          model: 'm',
          availableModels: <String>[],
        ),
        separateBookkeeper: false,
        bookkeeperModel: defaultAppSettings().bookkeeperModel,
        bookkeeperResponseMode: 'prompt_json',
        recentLocalProjects: const <RecentLocalProject>[],
        allowEditBuiltinSkills: false,
      );

      final session = WorldSessionBundle(
        worldId: 'w1',
        title: '测试作品',
        subtitle: '',
        sourceType: 'sandbox',
        activeSaveId: 'main',
        currentFloor: 0,
        currentTime: '纪元0001年01月01日',
        currentLocation: '广场',
        worldline: null,
        pendingGrowthCount: 0,
        floors: const <FloorRecordModel>[],
        growthInbox: const <GrowthInboxItemModel>[],
        saves: const <SaveSlotItem>[
          SaveSlotItem(
            saveId: 'main',
            name: '主档',
            currentFloor: 0,
            currentTime: '',
            updatedAt: '',
            isActive: true,
          ),
          SaveSlotItem(
            saveId: 'slot2',
            name: '二号档',
            currentFloor: 0,
            currentTime: '',
            updatedAt: '',
            isActive: false,
          ),
        ],
      );

      await tester.pumpWidget(
        _wrapTestApp(
          PlayPage(
            gateway: gw,
            appDataDir: '/tmp/app',
            worldId: 'w1',
            settings: configured,
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            initialSession: session,
            controller: ctrl,
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.enterText(find.byKey(const Key('play-input-field')), '推门而入');
      await tester.tap(find.byKey(const Key('play-send-button')));
      await tester.pump();

      ctrl.switchSave('slot2');
      await tester.pump();
      expect(gw.switchSaveCalls, equals(0));
      expect(find.byType(SnackBar), findsOneWidget);
    });

    test('exportStagedFile 取消保存返回 null 且无论结果均在 finally 清理中转文件', () async {
      final tmp = await Directory.systemTemp.createTemp('yg-export-helper-');
      addTearDown(() async {
        if (await tmp.exists()) await tmp.delete(recursive: true);
      });

      // 1. 用户取消保存对话框
      final cancelStage = '${tmp.path}${Platform.pathSeparator}cancel.zip';
      final cancelRes = await exportStagedFile<String>(
        stagePath: cancelStage,
        fileName: 'demo.zip',
        mimeType: 'application/zip',
        produceStageFile: (String path) async {
          await File(path).writeAsBytes(const <int>[1, 2, 3]);
          return 'ok';
        },
        saveFileOverride:
            ({required fileName, required bytes, required mimeType}) async =>
                null,
      );
      expect(cancelRes, isNull);
      expect(await File(cancelStage).exists(), isFalse);

      // 2. 保存成功同样删除中转文件
      final okStage = '${tmp.path}${Platform.pathSeparator}ok.zip';
      final destPath = '${tmp.path}${Platform.pathSeparator}final.zip';
      final okRes = await exportStagedFile<String>(
        stagePath: okStage,
        fileName: 'demo.zip',
        mimeType: 'application/zip',
        produceStageFile: (String path) async {
          await File(path).writeAsBytes(const <int>[4, 5, 6]);
          return 'ok';
        },
        saveFileOverride:
            ({required fileName, required bytes, required mimeType}) async =>
                Uri.file(destPath),
      );
      expect(okRes, isNotNull);
      expect(okRes!.destinationLabel, equals(destPath));
      expect(await File(okStage).exists(), isFalse);

      // 3. 保存抛异常同样在 finally 删除中转文件
      final errStage = '${tmp.path}${Platform.pathSeparator}err.zip';
      await expectLater(
        () => exportStagedFile<String>(
          stagePath: errStage,
          fileName: 'demo.zip',
          mimeType: 'application/zip',
          produceStageFile: (String path) async {
            await File(path).writeAsBytes(const <int>[7, 8]);
            return 'ok';
          },
          saveFileOverride:
              ({required fileName, required bytes, required mimeType}) async =>
                  throw StateError('picker_failed'),
        ),
        throwsStateError,
      );
      expect(await File(errStage).exists(), isFalse);

      // Windows 保留设备名清洗回归
      expect(sanitizeFileName('CON'), equals('_CON'));
      expect(sanitizeExportFileName('nul', 'zip'), equals('_nul.zip'));
      for (final raw in ['CON.1', 'NUL.draft']) {
        final sanitized = sanitizeFileName(raw);
        expect(sanitized, equals('_$raw'));
        expect(isWindowsReservedDeviceName(sanitized), isFalse);
      }
      expect(isWindowsReservedDeviceName('COM1.yaml'), isTrue);
      expect(isWindowsReservedDeviceName('normal'), isFalse);
    });

    testWidgets('CRLF YAML 语法高亮保持字符长度精确且 Diff 忽略纯换行符差异', (
      WidgetTester tester,
    ) async {
      const crlfYaml = '标题: 桃园结义\r\n数量: 42\r\n# 尾注\r\n';
      final ctrl = YggYamlTextController(text: crlfYaml);
      addTearDown(ctrl.dispose);

      late TextSpan built;
      await tester.pumpWidget(
        _wrapTestApp(
          Builder(
            builder: (BuildContext ctx) {
              built = ctrl.buildTextSpan(
                context: ctx,
                withComposing: false,
              );
              return const SizedBox.shrink();
            },
          ),
        ),
      );
      expect(built.toPlainText(), equals(crlfYaml));
      final children = built.children!.whereType<TextSpan>().toList();
      final keySpan = children.firstWhere((s) => s.text == '标题');
      final numSpan = children.firstWhere((s) => s.text == '42');
      expect(keySpan.style?.fontWeight, equals(FontWeight.w600));
      expect(numSpan.style?.fontWeight, equals(FontWeight.w500));

      final diff = computeSideBySideDiff(
        '标题: 桃园结义\r\n数量: 42\r\n',
        '标题: 桃园结义\n数量: 42\n',
      );
      expect(diff.hasChanges, isFalse);
    });

    testWidgets('WebDAV 损坏摘要不阻断设置卡片，且遇云端锁展示经确认的解除入口', (
      WidgetTester tester,
    ) async {
      final gw = _WaveBGateway()
        ..davConfig = const WebDavConfig(
          enabled: true,
          endpointUrl: 'https://dav.example.test',
          username: 'u',
          password: 'p',
          passphrase: 'pass',
          lastSyncSummary: '{corrupted-summary-json',
        );
      final controller = WebDavController(
        gateway: gw,
        appDataDir: '/tmp/ygg-nonexistent-dav-test',
        reloadSettings: () async => defaultAppSettings(),
      );
      addTearDown(controller.dispose);

      await controller.load();
      expect(controller.configurationFailed, isFalse);
      controller.runError = 'sync_remote_busy';

      await tester.pumpWidget(
        _wrapTestApp(
          Scaffold(
            body: SingleChildScrollView(
              child: WebDavSettingsCard(
                controller: controller,
                beforeSync: () async {},
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final unlockBtn = find.byKey(const Key('webdav-force-unlock-btn'));
      expect(unlockBtn, findsOneWidget);
      await tester.ensureVisible(unlockBtn);
      await tester.pumpAndSettle();
      await tester.tap(unlockBtn);
      await tester.pumpAndSettle();
      await tester.tap(
        find.byKey(const Key('webdav-force-unlock-confirm-btn')),
      );
      await tester.pumpAndSettle();
      expect(gw.davSyncCalls, equals(1));
    });
  });
}
