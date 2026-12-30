import 'dart:async';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/app.dart';
import 'package:yggdrasill_client/bridge/ygg_bridge.dart';
import 'package:yggdrasill_client/features/settings/webdav_controller.dart';
import 'package:yggdrasill_client/models/sync_models.dart';
import 'package:yggdrasill_client/theme/ygg_icons.dart';

import 'ide_gateway_stub_mixin.dart';

const _capture = Key('webdav-screen-capture');
const _stamp = '2026-12-10T11:55:00Z';
const _remote = WebDavConfig(
  enabled: true,
  endpointUrl: 'https://dav.example.test/author',
  username: 'writer',
  password: 'sample-password',
  passphrase: 'sample-passphrase',
);

const _report = SyncRunReport(
  uploaded: 4,
  downloaded: 2,
  deleted: 0,
  conflicts: [
    SyncConflict(
      path: '写作/第一章.md',
      workId: 'fixture',
      copyPath: '写作/第一章.conflict-20261210-195500.md',
    ),
  ],
  settingsSynced: true,
  syncedWorks: 2,
  completedAt: _stamp,
  summary: 'conflicts_preserved',
);

AppSettings _settings({String theme = 'light'}) => AppSettings(
  themeMode: theme,
  themePreset: 'gallery',
  fontSize: 16,
  lineHeight: 1.75,
  primaryModel: defaultAppSettings().primaryModel,
  separateBookkeeper: false,
  bookkeeperModel: defaultAppSettings().bookkeeperModel,
  bookkeeperResponseMode: 'prompt_json',
  recentLocalProjects: const [
    RecentLocalProject(
      rootPath: '/fixtures/writing',
      title: '渡口札记',
      lastOpenedAt: _stamp,
      fileCount: 27,
    ),
  ],
  allowEditBuiltinSkills: false,
);

const _example = WorldMeta(
  id: 'fixture',
  title: '雾港',
  subtitle: '沿海旧城的故事',
  sourceType: 'sandbox',
  createdAt: _stamp,
  updatedAt: _stamp,
  activeSaveId: 'main',
  currentFloor: 1,
  currentTime: '',
  currentLocation: '',
  pendingGrowthCount: 0,
  hasOriginCard: false,
  novelChapterCount: 1,
);

const _newWorld = WorldMeta(
  id: 'new-fixture',
  title: '渡口札记',
  subtitle: '',
  sourceType: 'converted_local',
  createdAt: _stamp,
  updatedAt: _stamp,
  activeSaveId: 'main',
  currentFloor: 0,
  currentTime: '',
  currentLocation: '',
  pendingGrowthCount: 0,
  hasOriginCard: false,
  novelChapterCount: 2,
);

class _Gateway
    with IdeGatewayStubMixin
    implements YggEngineGateway, WebDavGateway {
  _Gateway(this.config);

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);

  WebDavConfig config;
  AppSettings settings = _settings();
  List<WorldMeta> worlds = <WorldMeta>[_example];
  int saves = 0;
  int tested = 0;
  int runs = 0;
  int cancels = 0;
  bool? lastForceUnlock;
  void Function(SyncProgress progress)? lastOnProgress;
  int listedWorlds = 0;
  String? converted;
  String? restored;
  String? backedUp;
  Completer<SyncRunReport>? pendingSync;
  Completer<List<WorldMeta>>? workspaceReady;

  @override
  Future<List<WorldMeta>> storageInitWorkspace({
    required String appDataDir,
    Uint8List? bundledSanguoZip,
  }) async => workspaceReady != null ? await workspaceReady!.future : worlds;

  @override
  Future<AppSettings> storageLoadSettings(String appDataDir) async => settings;

  @override
  Future<List<WorldMeta>> storageListWorlds(String appDataDir) async {
    listedWorlds++;
    return worlds;
  }

  @override
  Future<WebDavConfig> syncLoadConfig(String appDataDir) async => config;

  @override
  Future<void> syncSaveConfig(String appDataDir, WebDavConfig config) async {
    saves++;
    this.config = config;
  }

  @override
  Future<void> syncTestConnection(String appDataDir) async {
    tested++;
  }

  @override
  Future<SyncRunReport> syncRun(
    String appDataDir, {
    bool forceUnlock = false,
    void Function(SyncProgress progress)? onProgress,
  }) async {
    runs++;
    lastForceUnlock = forceUnlock;
    lastOnProgress = onProgress;
    return pendingSync != null ? await pendingSync!.future : _report;
  }

  @override
  Future<bool> syncCancel(String appDataDir) async {
    cancels++;
    return pendingSync != null && !pendingSync!.isCompleted;
  }

  @override
  Future<String> syncBackupWork(
    String appDataDir, {
    String? workId,
    String? localRoot,
  }) async {
    backedUp = localRoot ?? workId;
    return '渡口札记-20261210-195500.zip';
  }

  @override
  Future<List<CloudBackup>> syncListBackups(String appDataDir) async => const [
    CloudBackup(
      name: '渡口札记-20261210-195500.zip',
      size: 48128,
      modifiedAt: '2026-12-10 19:55',
    ),
    CloudBackup(
      name: '雾港-20261209-141400.zip',
      size: 339968,
      modifiedAt: '2026-12-09 14:14',
    ),
  ];

  @override
  Future<WorldMeta> syncRestoreBackup(String appDataDir, String name) async {
    restored = name;
    worlds = [_example, _newWorld];
    return _newWorld;
  }

  @override
  Future<WorldMeta> storageConvertLocalToManaged(
    String appDataDir,
    String rootPath,
  ) async {
    converted = rootPath;
    worlds = [_example, _newWorld];
    return _newWorld;
  }
}

void main() {
  testWidgets(
    'custom form masks secrets, saves both switches, tests and synchronizes',
    (tester) async {
      final gateway = _Gateway(const WebDavConfig());
      await _mount(tester, gateway);
      await _openCard(tester);
      final card = find.byKey(const Key('webdav-settings-card'));
      expect(
        find.descendant(of: card, matching: find.byType(TextFormField)),
        findsNWidgets(4),
      );
      expect(
        find.descendant(
          of: card,
          matching: find.byType(DropdownButtonFormField<String>),
        ),
        findsNothing,
      );
      expect(
        find.descendant(of: card, matching: find.byType(SwitchListTile)),
        findsNWidgets(2),
      );
      expect(
        find.descendant(
          of: card,
          matching: find.text('同步内容会自动存放在该地址下的 Yggdrasill 文件夹中。'),
        ),
        findsOneWidget,
      );
      expect(
        tester
            .widget<SwitchListTile>(find.byKey(const Key('webdav-startup')))
            .value,
        isFalse,
      );
      expect(
        tester
            .widget<SwitchListTile>(
              find.byKey(const Key('webdav-encrypt-works')),
            )
            .value,
        isFalse,
      );
      final password = find.byKey(const Key('webdav-password'));
      final passphrase = find.byKey(const Key('webdav-passphrase'));
      EditableText edit(Finder field) => tester.widget<EditableText>(
        find.descendant(of: field, matching: find.byType(EditableText)),
      );
      expect(edit(password).obscureText, isTrue);
      expect(edit(passphrase).obscureText, isTrue);
      await tester.tap(
        find.descendant(of: password, matching: find.byIcon(YggIcons.preview)),
      );
      await tester.pump();
      expect(edit(password).obscureText, isFalse);
      await tester.tap(
        find.descendant(of: password, matching: find.byIcon(YggIcons.eyeOff)),
      );
      for (final (key, value) in [
        ('webdav-endpoint', _remote.endpointUrl),
        ('webdav-username', _remote.username),
        ('webdav-password', _remote.password),
        ('webdav-passphrase', _remote.passphrase),
      ]) {
        await tester.enterText(find.byKey(Key(key)), value);
        await tester.pump();
      }
      await tester.tap(find.byKey(const Key('webdav-startup')));
      await tester.pump();
      await tester.tap(find.byKey(const Key('webdav-encrypt-works')));
      await tester.pumpAndSettle(const Duration(milliseconds: 400));
      expect(gateway.saves, greaterThan(0));
      expect(gateway.config.endpointUrl, _remote.endpointUrl);
      expect(gateway.config.password, _remote.password);
      expect(gateway.config.passphrase, _remote.passphrase);
      expect(gateway.config.syncOnStartup, isTrue);
      expect(gateway.config.encryptWorks, isTrue);
      await _tap(tester, find.text('测试连接').last);
      expect(gateway.tested, 1);
      expect(find.text('连接成功'), findsOneWidget);
      await _tap(tester, find.text('立即同步'));
      expect(gateway.runs, 1);
      expect(find.textContaining('上传 4 项'), findsOneWidget);
      await _tap(tester, find.text('冲突明细'));
      expect(find.text('写作/第一章.conflict-20261210-195500.md'), findsOneWidget);
      await tester.ensureVisible(card);
      await tester.pumpAndSettle();
      await _screenshot(tester, '01-settings-webdav-card.png');
    },
    variant: const TargetPlatformVariant({TargetPlatform.linux}),
  );

  testWidgets(
    'lists cloud archives and restores the selected ZIP as a new work',
    (tester) async {
      final gateway = _Gateway(_remote);
      await _mount(tester, gateway);
      await _openCard(tester);
      await _tap(tester, find.text('云端备份'));
      expect(find.byKey(const Key('webdav-backups-dialog')), findsOneWidget);
      expect(find.text('渡口札记-20261210-195500.zip'), findsOneWidget);
      expect(find.textContaining('47.0 KB'), findsOneWidget);
      expect(find.textContaining('2026-12-10 19:55'), findsOneWidget);
      await _screenshot(tester, '02-webdav-backups-dialog.png');
      await _tap(tester, find.text('恢复').first);
      expect(gateway.restored, '渡口札记-20261210-195500.zip');
      expect(find.text('已恢复为「渡口札记」'), findsOneWidget);
      expect(gateway.listedWorlds, greaterThan(0));
    },
    variant: const TargetPlatformVariant({TargetPlatform.linux}),
  );

  testWidgets(
    'desktop local menu backs up a directory and converts without removing it',
    (tester) async {
      final gateway = _Gateway(_remote);
      await _mount(tester, gateway);
      final menu = find.byKey(const Key('ide-welcome-local-work-menu'));
      expect(find.byKey(const Key('webdav-quick-sync')), findsOneWidget);
      await _tap(tester, menu);
      expect(find.text('备份到云端'), findsOneWidget);
      expect(find.text('转为同步作品'), findsOneWidget);
      await _screenshot(tester, '03-welcome-local-work-sync-menu.png');
      await _tap(tester, find.text('备份到云端'));
      await _tap(tester, find.text('确认'));
      expect(gateway.backedUp, '/fixtures/writing');
      await _tap(tester, menu);
      await _tap(tester, find.text('转为同步作品'));
      expect(gateway.converted, '/fixtures/writing');
      expect(menu, findsOneWidget);
      expect(
        find.byKey(const Key('ide-welcome-world-new-fixture')),
        findsOneWidget,
      );
    },
    variant: const TargetPlatformVariant({TargetPlatform.linux}),
  );

  testWidgets('cold start with startup disabled calls no WebDAV operations', (
    tester,
  ) async {
    final gateway = _Gateway(_remote);
    await _mount(tester, gateway, desktop: false);
    expect(gateway.runs, 0);
    expect(gateway.tested, 0);
    expect(find.byKey(const Key('webdav-quick-sync')), findsOneWidget);
    await _tap(tester, find.byKey(const Key('webdav-quick-sync')));
    expect(gateway.runs, 1);
    expect(find.textContaining('上传 4 项'), findsOneWidget);
  });

  testWidgets(
    'cold start waits for workspace, runs once in background, and refreshes',
    (tester) async {
      final gateway = _Gateway(_remote.copyWith(syncOnStartup: true))
        ..pendingSync = Completer<SyncRunReport>()
        ..workspaceReady = Completer<List<WorldMeta>>();
      await _mount(tester, gateway, desktop: false, pending: true);
      expect(gateway.runs, 0);
      gateway.workspaceReady!.complete(gateway.worlds);
      await tester.pump();
      await tester.pump();
      expect(gateway.runs, 1);
      expect(find.byKey(const Key('mobile-library-page')), findsOneWidget);
      expect(find.byTooltip('正在同步…'), findsOneWidget);
      gateway.settings = _settings(theme: 'dark');
      gateway.worlds = [_example, _newWorld];
      gateway.pendingSync!.complete(_report);
      await tester.pumpAndSettle();
      expect(gateway.runs, 1);
      expect(
        tester.widget<MaterialApp>(find.byType(MaterialApp)).themeMode,
        ThemeMode.dark,
      );
      expect(find.byKey(const Key('world-card-new-fixture')), findsOneWidget);
      expect(gateway.listedWorlds, 1);
    },
  );

  test(
    'forceUnlockAndSync passes explicit forceUnlock without marker file',
    () async {
      final tempDir = Directory.systemTemp.createTempSync('ygg-webdav-unlock-');
      addTearDown(() => tempDir.deleteSync(recursive: true));
      final gateway = _Gateway(_remote);
      final controller = WebDavController(
        gateway: gateway,
        appDataDir: tempDir.path,
        reloadSettings: () async => gateway.settings,
      );
      addTearDown(controller.dispose);
      await controller.load();

      await controller.syncNow();
      expect(gateway.runs, 1);
      expect(gateway.lastForceUnlock, isFalse);

      await controller.forceUnlockAndSync();
      expect(gateway.runs, 2);
      expect(gateway.lastForceUnlock, isTrue);
      expect(tempDir.listSync(recursive: true), isEmpty);
    },
  );

  testWidgets(
    'settings card shows live progress updates and cancels an active sync',
    (tester) async {
      final gateway = _Gateway(_remote)
        ..pendingSync = Completer<SyncRunReport>();
      await _mount(tester, gateway);
      await _openCard(tester);

      final syncBtn = find.text('立即同步');
      await tester.ensureVisible(syncBtn);
      await tester.tap(syncBtn);
      await tester.pump();

      final progressFinder = find.byKey(const Key('webdav-sync-progress'));
      final cancelBtn = find.byKey(const Key('webdav-cancel-sync-btn'));
      expect(progressFinder, findsOneWidget);
      expect(cancelBtn, findsOneWidget);
      expect(find.text('正在连接云端…'), findsOneWidget);
      final initialBar = tester.widget<LinearProgressIndicator>(
        find.descendant(
          of: progressFinder,
          matching: find.byType(LinearProgressIndicator),
        ),
      );
      expect(initialBar.value, isNull);

      gateway.lastOnProgress!(
        const SyncProgress(
          phase: 'work',
          label: '雾港',
          completed: 3,
          total: 10,
        ),
      );
      await tester.pump();

      expect(find.text('正在同步「雾港」（3/10）'), findsOneWidget);
      final determinateBar = tester.widget<LinearProgressIndicator>(
        find.descendant(
          of: progressFinder,
          matching: find.byType(LinearProgressIndicator),
        ),
      );
      expect(determinateBar.value, closeTo(0.3, 0.001));

      gateway.lastOnProgress!(
        const SyncProgress(
          phase: 'works_parallel',
          label: '4\n星海回廊',
          completed: 6,
          total: 16,
        ),
      );
      await tester.pump();

      expect(find.text('正在并行同步「星海回廊」等 4 部作品（6/16）'), findsOneWidget);
      final parallelBar = tester.widget<LinearProgressIndicator>(
        find.descendant(
          of: progressFinder,
          matching: find.byType(LinearProgressIndicator),
        ),
      );
      expect(parallelBar.value, closeTo(0.375, 0.001));

      await tester.ensureVisible(cancelBtn);
      await tester.tap(cancelBtn);
      await tester.pump();

      expect(gateway.cancels, 1);
      expect(find.text('正在取消…'), findsOneWidget);
      final cancellingBtn = tester.widget<ButtonStyleButton>(cancelBtn);
      expect(cancellingBtn.onPressed, isNull);

      gateway.pendingSync!.completeError(StateError('sync_cancelled'));
      await tester.pumpAndSettle();

      expect(progressFinder, findsNothing);
      expect(cancelBtn, findsNothing);
      expect(
        find.descendant(
          of: find.byKey(const Key('webdav-settings-card')),
          matching: find.text('已取消同步'),
        ),
        findsOneWidget,
      );
    },
    variant: const TargetPlatformVariant({TargetPlatform.linux}),
  );
}

Future<void> _mount(
  WidgetTester tester,
  _Gateway gateway, {
  bool desktop = true,
  bool pending = false,
}) async {
  tester.view.devicePixelRatio = 1;
  tester.view.physicalSize = desktop
      ? const Size(1160, 880)
      : const Size(390, 820);
  addTearDown(tester.view.resetDevicePixelRatio);
  addTearDown(tester.view.resetPhysicalSize);
  await _loadScreenshotFonts(tester);
  await tester.pumpWidget(
    RepaintBoundary(
      key: _capture,
      child: YggdrasillApp(
        gateway: gateway,
        appDataDir: '/fixtures/app-data',
        forceDesktopShell: desktop,
        initialSettings: gateway.settings,
        initialWorlds: pending ? null : gateway.worlds,
      ),
    ),
  );
  if (pending) {
    await tester.pump();
  } else {
    await tester.pumpAndSettle();
  }
}

Future<void> _openCard(WidgetTester tester) async {
  await _tap(tester, find.byIcon(YggIcons.settings));
  final cloudNav = find.byKey(const Key('settings-nav-cloud'));
  if (cloudNav.evaluate().isNotEmpty) {
    await _tap(tester, cloudNav);
  }
  await tester.ensureVisible(find.byKey(const Key('webdav-settings-card')));
  await tester.pumpAndSettle();
}

Future<void> _tap(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

bool _fontsLoaded = false;

Future<void> _loadScreenshotFonts(WidgetTester tester) async {
  final fontFile = Platform.environment['YGG_SYNC_CAPTURE_FONT'];
  if (_fontsLoaded || fontFile == null) return;
  await tester.runAsync(() async {
    final bytes = ByteData.sublistView(await File(fontFile).readAsBytes());
    for (final name in [
      'Ahem',
      'Roboto',
      'Noto Sans CJK SC',
      'YggSans',
      'Menlo',
      'monospace',
    ]) {
      final loader = FontLoader(name)..addFont(Future.value(bytes));
      await loader.load();
    }
    final icons = FontLoader('packages/lucide_icons_flutter/Lucide')
      ..addFont(
        rootBundle.load(
          'packages/lucide_icons_flutter/assets/build_font/LucideVariable-w400.ttf',
        ),
      );
    await icons.load();
    _fontsLoaded = true;
  });
}

Future<void> _screenshot(WidgetTester tester, String name) async {
  final path = Platform.environment['YGG_SYNC_CAPTURE_DIR'];
  if (path == null) return;
  await tester.runAsync(() async {
    final boundary = tester.renderObject<RenderRepaintBoundary>(
      find.byKey(_capture),
    );
    final image = await boundary.toImage(pixelRatio: 2);
    final png = await image.toByteData(format: ui.ImageByteFormat.png);
    await File('$path/$name').writeAsBytes(png!.buffer.asUint8List());
    image.dispose();
  });
}
