import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:yggdrasill_client/bridge/ygg_bridge.dart';
import 'package:yggdrasill_client/features/ide/ide_bottom_panel.dart';
import 'package:yggdrasill_client/features/ide/ide_shell_page.dart';
import 'package:yggdrasill_client/features/ide/ide_terminal_dock.dart';
import 'package:yggdrasill_client/features/ide/ide_welcome_page.dart';
import 'package:yggdrasill_client/features/play/play_page.dart';
import 'package:yggdrasill_client/features/workbench/workbench_pane_tree.dart';
import 'package:yggdrasill_client/features/workbench/workbench_rail_and_drawer.dart';
import 'package:yggdrasill_client/l10n/app_localizations.dart';
import 'package:yggdrasill_client/models/ide_models.dart';
import 'package:yggdrasill_client/models/play_models.dart';
import 'package:yggdrasill_client/theme/ygg_icons.dart';
import 'package:yggdrasill_client/theme/ygg_theme.dart';
import 'package:yggdrasill_client/theme/ygg_tokens.dart';
import 'package:yggdrasill_client/widgets/ygg_particle_tree.dart';

import 'ide_gateway_stub_mixin.dart';

AppSettings defaultAppSettings() => const AppSettings(
  themeMode: 'system',
  themePreset: 'gallery',
  fontSize: 16.0,
  lineHeight: 1.75,
  primaryModel: ModelProfile(
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: '',
    availableModels: <String>[],
  ),
  separateBookkeeper: false,
  bookkeeperModel: ModelProfile(
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: '',
    availableModels: <String>[],
  ),
  bookkeeperResponseMode: 'auto',
  recentLocalProjects: <RecentLocalProject>[],
  allowEditBuiltinSkills: false,
);

class _Polish02Gateway with IdeGatewayStubMixin implements YggEngineGateway {
  final List<Map<String, dynamic>> localInitCalls = <Map<String, dynamic>>[];
  final List<Map<String, dynamic>> sandboxCreateCalls =
      <Map<String, dynamic>>[];
  final List<Map<String, dynamic>> openingSaveCalls = <Map<String, dynamic>>[];

  PlayerIdentityModel currentIdentity = const PlayerIdentityModel(
    mode: 'custom',
    displayName: '',
    configured: false,
  );
  String? currentPlanId = '榜前长叹';
  int pendingGrowth = 2;

  @override
  Future<WorldMeta> storageCreateSandboxWorld({
    required String appDataDir,
    required String title,
    required String premise,
    required String protagonistName,
    required String openingGreeting,
  }) async {
    sandboxCreateCalls.add(<String, dynamic>{
      'title': title,
      'premise': premise,
      'protagonistName': protagonistName,
      'openingGreeting': openingGreeting,
    });
    return WorldMeta(
      id: 'sandbox-created-1',
      title: title,
      subtitle: premise,
      sourceType: 'sandbox',
      createdAt: '2026-12-10T00:00:00Z',
      updatedAt: '2026-12-10T00:00:00Z',
      activeSaveId: 'main',
      currentFloor: 0,
      currentTime: '纪元0001年01月01日',
      currentLocation: '',
      pendingGrowthCount: 0,
      hasOriginCard: false,
      novelChapterCount: 0,
    );
  }

  @override
  Future<String> workspaceInitLocalProjectWithOptions({
    required String appDataDir,
    required String rootPath,
    required String title,
    required String premise,
    required String protagonistName,
    required String openingGreeting,
  }) async {
    localInitCalls.add(<String, dynamic>{
      'rootPath': rootPath,
      'title': title,
      'premise': premise,
      'protagonistName': protagonistName,
      'openingGreeting': openingGreeting,
    });
    return jsonEncode(<String, Object?>{
      'ok': true,
      'rootPath': rootPath,
      'title': title,
      'fileCount': 10,
      'nodes': const <Object>[],
      'files': const <String, String>{},
      'fingerprints': const <String, String>{},
      'recentProjects': const <Object>[],
    });
  }

  @override
  Future<String> workspaceOpenLocal({
    required String appDataDir,
    required String rootPath,
  }) async => jsonEncode(<String, Object?>{
    'ok': true,
    'rootPath': rootPath,
    'title': '本地作品',
    'fileCount': 1,
    'nodes': const <Object>[],
    'files': const <String, String>{'卡面.yaml': '名称: 本地作品\n'},
    'fingerprints': const <String, String>{},
    'recentProjects': const <Object>[],
  });

  @override
  Future<String> workspaceOpenSandboxWorld({
    required String appDataDir,
    required String worldId,
  }) async => jsonEncode(<String, Object?>{
    'ok': true,
    'rootPath': '/sandbox/$worldId',
    'title': '三国演义',
    'fileCount': 1,
    'nodes': const <Object>[],
    'files': const <String, String>{'卡面.yaml': '名称: 三国演义\n'},
    'fingerprints': const <String, String>{},
    'recentProjects': const <Object>[],
  });

  @override
  Future<List<WorldMeta>> storageListWorlds(String appDataDir) async =>
      const <WorldMeta>[];

  @override
  Future<AppSettings> storageLoadSettings(String appDataDir) async =>
      defaultAppSettings();

  @override
  Future<String> storageLoadWorldSession({
    required String appDataDir,
    required String worldId,
  }) async => _sessionJson(worldId);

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
    currentPlanId = opts['planId'] as String? ?? currentPlanId;
    if (opts['playerMode'] == 'roleplay') {
      final rid = (opts['roleId'] as String?) ?? '刘备';
      currentIdentity = PlayerIdentityModel(
        mode: 'roleplay',
        roleId: rid,
        displayName: rid,
        configured: true,
      );
    } else {
      final prof =
          opts['customProfile'] as Map<String, dynamic>? ??
          const <String, dynamic>{};
      currentIdentity = PlayerIdentityModel(
        mode: 'custom',
        displayName: (prof['name'] as String?) ?? '',
        bio: prof['bio'] as String?,
        appearance: prof['appearance'] as String?,
        configured: true,
      );
    }
    return _sessionJson(worldId);
  }

  @override
  Future<String> storageInspectWorldGraph({
    required String appDataDir,
    required String worldId,
  }) async => jsonEncode(<String, Object?>{
    'ok': true,
    'currentTime': '中平001年04月02日',
    'currentLocation': <String, String>{'地标': '涿县', '场景': '招军榜文之前'},
    'currentLocationChain': <String>['幽州', '涿县'],
    'worldline': '正史线',
    'worldlines': const <Object>[],
    'openingPlans': <Map<String, Object?>>[
      <String, Object?>{
        'id': '榜前长叹',
        'title': '榜前长叹',
        'summary': '涿县城中，刘备见招军榜文慨然长叹，三英雄将在桃园结义。',
        'startTime': '中平001年04月02日',
        'isDefault': true,
      },
      <String, Object?>{
        'id': '温明园盛宴',
        'title': '温明园盛宴',
        'summary': '中平六年六月，董卓率军入洛阳，温明园中百官赴宴。',
        'startTime': '中平006年06月13日',
        'isDefault': false,
      },
    ],
    'events': const <Object>[],
    'edges': const <Object>[],
    'characters': <Map<String, Object?>>[
      <String, Object?>{
        'id': '刘备',
        'displayName': '刘备',
        'aliases': <String>['玄德'],
        'category': '主角',
        'enabled': true,
        'present': true,
        'alive': '存续',
        'profiles': <Map<String, Object?>>[
          <String, Object?>{
            'id': '刘备·织席贩履',
            'isDefault': true,
            'isActive': true,
            'basicInfo': <String, Object?>{'出身': '中山靖王之后，织席贩履为业'},
            'impression': <String, Object?>{
              '核心身份': <String>['汉室宗亲', '仁厚宽和'],
            },
          },
        ],
      },
      <String, Object?>{
        'id': '张飞',
        'displayName': '张飞',
        'aliases': <String>['翼德'],
        'category': '主角',
        'enabled': true,
        'present': true,
        'alive': '存续',
        'profiles': <Map<String, Object?>>[
          <String, Object?>{
            'id': '张飞·涿县庄主',
            'isDefault': true,
            'isActive': true,
            'basicInfo': <String, Object?>{'出身': '世居涿郡，颇有庄田，卖酒屠猪'},
            'impression': <String, Object?>{
              '核心身份': <String>['豪侠义士'],
            },
          },
        ],
      },
    ],
    'locations': const <Object>[],
    'factions': const <Object>[],
    'equipments': const <Object>[],
    'worldTexts': const <Object>[],
    'stateSnapshot': const <String, Object?>{
      'floor': 0,
      'worldVariables': <String, Object?>{},
      'storyFlags': <String, Object?>{},
      'dynamicHooks': <Object>[],
      'recentEvents': <Object>[],
      'cast': <Object>[],
    },
  });

  @override
  Future<String> novelLoadWorkspace({
    required String appDataDir,
    required String worldId,
  }) async => jsonEncode(<String, Object?>{
    'ok': true,
    'manifest': <String, Object?>{
      'book_title': '三国演义',
      'author_note': '',
      'default_style': '',
      'branches': const <Object>[],
      'chapters': <Map<String, Object?>>[
        <String, Object?>{
          'id': '正文/001.md',
          'branch_id': 'main',
          'title': '第一回 宴桃园豪杰三结义',
          'status': 'draft',
          'order': 0,
          'accounted': false,
          'anchor': <String, Object?>{
            'anchor_time': '中平001年04月02日',
            'pov_group_id': '刘备',
          },
        },
      ],
    },
    'active_chapter_id': '正文/001.md',
    'active_content': '话说天下大势，分久必合，合久必分。',
  });

  String _sessionJson(String worldId) => jsonEncode(<String, Object?>{
    'meta': <String, Object?>{
      'id': worldId,
      'title': '三国演义',
      'subtitle': '东汉末年',
      'source_type': 'bundled',
      'created_at': '2026-12-10T00:00:00Z',
      'updated_at': '2026-12-10T00:00:00Z',
      'active_save_id': 'main',
      'current_floor': 0,
      'current_time': '中平001年04月02日',
      'current_location': '涿县 · 招军榜文之前',
      'worldline': '正史线',
      'pending_growth_count': pendingGrowth,
      'has_origin_card': false,
      'novel_chapter_count': 1,
    },
    'player_identity': <String, Object?>{
      'mode': currentIdentity.mode,
      'role_id': currentIdentity.roleId,
      'display_name': currentIdentity.displayName,
      'bio': currentIdentity.bio,
      'appearance': currentIdentity.appearance,
      'configured': currentIdentity.configured,
    },
    'opening_plan_id': currentPlanId,
    'save': <String, Object?>{
      'save_id': 'main',
      'name': '默认存档',
      'session': <String, Object?>{'currentFloor': 0, 'title': '三国演义'},
      'state': const <String, Object?>{},
      'floors': <Map<String, Object?>>[
        <String, Object?>{
          'floor': 0,
          'timestamp': '2026-12-10T00:00:00Z',
          'input': '',
          'narration': '中平元年四月，涿县城中，招军榜文墨迹犹新。',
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
        <String, Object?>{
          'id': 'g-1',
          'floor': 1,
          'kind': 'location',
          'entity_id': '桃园',
          'title': '桃园',
          'summary': '张飞庄后桃园，正值桃花盛开。',
          'status': 'pending',
          'file_paths': const <String>[],
          'moved_files': const <Object>[],
          'editable_fields': const <String, Object?>{},
          'created_at': '2026-12-10T00:00:00Z',
        },
      ],
      'updated_at': '2026-12-10T00:00:00Z',
    },
    'saves': <Map<String, Object?>>[
      <String, Object?>{
        'save_id': 'main',
        'name': '默认存档',
        'current_floor': 0,
        'current_time': '中平001年04月02日',
        'updated_at': '2026-12-10T00:00:00Z',
        'is_active': true,
      },
    ],
  });

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

Widget _wrapApp(Widget child) {
  return MaterialApp(
    theme: YggTheme.light(),
    locale: const Locale('zh'),
    localizationsDelegates: AppLocalizations.localizationsDelegates,
    supportedLocales: AppLocalizations.supportedLocales,
    home: child,
  );
}

void main() {
  group('YG-POLISH-02 全项 UI 与图标唯一化专项验收', () {
    testWidgets('A2: 首页「新建作品」单表单直出 + 默认折叠「高级」保留全部创作字段初始化本地目录', (
      WidgetTester tester,
    ) async {
      tester.view.physicalSize = const Size(1280, 820);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final gw = _Polish02Gateway();
      await tester.pumpWidget(
        _wrapApp(
          IdeWelcomePage(
            gateway: gw,
            appDataDir: '/tmp/ygg-p02-a2',
            settings: defaultAppSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            initialWorlds: const <WorldMeta>[],
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 1. 打开新建作品：无双模式分段条，直接显示创作字段，高级默认折叠
      await tester.tap(find.byKey(const Key('ide-welcome-new-local-btn')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('new-work-mode-segmented')), findsNothing);
      expect(find.byKey(const Key('new-world-title-field')), findsOneWidget);
      expect(find.byKey(const Key('new-world-premise-field')), findsOneWidget);
      expect(
        find.byKey(const Key('new-world-protagonist-field')),
        findsOneWidget,
      );
      expect(find.byKey(const Key('new-world-opening-field')), findsOneWidget);
      expect(find.byKey(const Key('new-local-project-dir')), findsNothing);

      // 2. 留空目录时默认创建应用内作品
      await tester.enterText(
        find.byKey(const Key('new-world-title-field')),
        '潮汐灯塔镇',
      );
      await tester.enterText(
        find.byKey(const Key('new-world-premise-field')),
        '海雾港城',
      );
      await tester.enterText(
        find.byKey(const Key('new-world-protagonist-field')),
        '林墨',
      );
      await tester.enterText(
        find.byKey(const Key('new-world-opening-field')),
        '钟声响起。',
      );
      await tester.tap(find.byKey(const Key('new-world-submit-button')));
      await tester.pumpAndSettle();

      expect(gw.sandboxCreateCalls, hasLength(1));
      expect(gw.sandboxCreateCalls.single['title'], '潮汐灯塔镇');
      expect(gw.sandboxCreateCalls.single['protagonistName'], '林墨');
      expect(gw.localInitCalls, isEmpty);

      // 3. 展开「高级」填入目录，连同背景/主角/开场白完整初始化至本地目录
      await tester.pumpWidget(
        KeyedSubtree(
          key: const ValueKey<String>('p02-a2-local'),
          child: _wrapApp(
            IdeWelcomePage(
              gateway: gw,
              appDataDir: '/tmp/ygg-p02-a2-local',
              settings: defaultAppSettings(),
              onSettingsUpdated: (_) {},
              themeMode: ThemeMode.light,
              onToggleTheme: () {},
              initialWorlds: const <WorldMeta>[],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const Key('ide-welcome-new-local-btn')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('new-work-advanced-toggle')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('new-local-project-dir')), findsOneWidget);

      await tester.enterText(
        find.byKey(const Key('new-world-title-field')),
        '青岚纪事',
      );
      await tester.enterText(
        find.byKey(const Key('new-world-premise-field')),
        '云海群峰间的剑阁旧事',
      );
      await tester.enterText(
        find.byKey(const Key('new-world-protagonist-field')),
        '沈清秋',
      );
      await tester.enterText(
        find.byKey(const Key('new-world-opening-field')),
        '晨雾未散，剑鸣穿云。',
      );
      await tester.enterText(
        find.byKey(const Key('new-local-project-dir')),
        '/tmp/qinglan-local',
      );
      await tester.tap(find.byKey(const Key('new-world-submit-button')));
      await tester.pumpAndSettle();

      expect(gw.localInitCalls, hasLength(1));
      expect(gw.localInitCalls.single['rootPath'], '/tmp/qinglan-local');
      expect(gw.localInitCalls.single['title'], '青岚纪事');
      expect(gw.localInitCalls.single['premise'], '云海群峰间的剑阁旧事');
      expect(gw.localInitCalls.single['protagonistName'], '沈清秋');
      expect(gw.localInitCalls.single['openingGreeting'], '晨雾未散，剑鸣穿云。');
    });

    testWidgets('A3: 扮演开局弹窗支持方案选择、扮演角色（刘备）与新建自建角色（林渊），并在顶栏清晰回显身份', (
      WidgetTester tester,
    ) async {
      tester.view.physicalSize = const Size(1280, 820);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final gw = _Polish02Gateway();
      final ctrl = PlayPageController();
      addTearDown(ctrl.dispose);

      await tester.pumpWidget(
        _wrapApp(
          PlayPage(
            gateway: gw,
            appDataDir: '/tmp/ygg-p02-a3',
            worldId: 'sanguo-bundled',
            settings: defaultAppSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            embeddedInIde: true,
            controller: ctrl,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 首次 0 楼未选定时展示快捷选角入口
      expect(
        find.byKey(const Key('play-opening-identity-prompt')),
        findsOneWidget,
      );
      await tester.tap(find.byKey(const Key('play-opening-identity-cta')));
      await tester.pumpAndSettle();

      // 弹窗展示双开局方案与世界书角色列表
      expect(find.byKey(const Key('roleplay-opening-dialog')), findsOneWidget);
      expect(find.text('榜前长叹'), findsWidgets);
      expect(find.text('温明园盛宴'), findsOneWidget);
      expect(
        find.byKey(const Key('roleplay-opening-role-刘备')),
        findsOneWidget,
      );

      // 选择扮演「刘备」并开始扮演
      await tester.tap(find.byKey(const Key('roleplay-opening-role-刘备')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('roleplay-opening-submit-btn')));
      await tester.pumpAndSettle();

      expect(gw.openingSaveCalls, hasLength(1));
      expect(gw.openingSaveCalls.last['options']['playerMode'], 'roleplay');
      expect(gw.openingSaveCalls.last['options']['roleId'], '刘备');
      expect(gw.openingSaveCalls.last['options']['replaceActiveIfUnused'], isTrue);
      expect(
        find.descendant(
          of: find.byKey(const Key('play-header-identity-pill')),
          matching: find.text('扮演：刘备'),
        ),
        findsOneWidget,
      );

      // 从身份签再次打开「调整开局」弹窗（第 0 轮原位替换，隐藏存档名输入框），切换「新建角色」填写「林渊」并选择「温明园盛宴」
      await tester.tap(find.byKey(const Key('play-header-identity-pill')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('roleplay-opening-save-name')), findsNothing);
      expect(
        find.descendant(
          of: find.byKey(const Key('roleplay-opening-dialog')),
          matching: find.text('调整开局'),
        ),
        findsOneWidget,
      );
      expect(
        find.descendant(
          of: find.byKey(const Key('roleplay-opening-submit-btn')),
          matching: find.text('确认开局'),
        ),
        findsOneWidget,
      );
      await tester.tap(find.byKey(const Key('roleplay-opening-plan-温明园盛宴')));
      await tester.tap(find.byKey(const Key('roleplay-opening-tab-custom')));
      await tester.pumpAndSettle();

      await tester.enterText(
        find.byKey(const Key('roleplay-opening-custom-name')),
        '林渊',
      );
      await tester.enterText(
        find.byKey(const Key('roleplay-opening-custom-bio')),
        '游学洛阳的寒门士子',
      );
      await tester.enterText(
        find.byKey(const Key('roleplay-opening-custom-appearance')),
        '青衫束发，目光沉静',
      );
      await tester.pumpAndSettle();
      expect(
        find.descendant(
          of: find.byKey(const Key('roleplay-opening-preview')),
          matching: find.text('自建：林渊'),
        ),
        findsOneWidget,
      );

      await tester.tap(find.byKey(const Key('roleplay-opening-submit-btn')));
      await tester.pumpAndSettle();

      expect(gw.openingSaveCalls, hasLength(2));
      expect(gw.openingSaveCalls.last['options']['playerMode'], 'custom');
      expect(gw.openingSaveCalls.last['options']['planId'], '温明园盛宴');
      expect(
        gw.openingSaveCalls.last['options']['customProfile']['name'],
        '林渊',
      );
      expect(
        find.descendant(
          of: find.byKey(const Key('play-header-identity-pill')),
          matching: find.text('自建：林渊'),
        ),
        findsOneWidget,
      );
    });

    testWidgets('A4: 写作与扮演功能键位对称统一至各自 36px 顶栏右端，扮演侧栏无重复设定变更钮且窄分屏零溢出', (
      WidgetTester tester,
    ) async {
      tester.view.physicalSize = const Size(1440, 860);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final gw = _Polish02Gateway()
        ..currentIdentity = const PlayerIdentityModel(
          mode: 'roleplay',
          roleId: '刘备',
          displayName: '刘备',
          configured: true,
        );

      final layout = WorkbenchLayoutState.initial(
        tabs: <WorkbenchTab>[WorkbenchTab.novel()],
      ).openTabInSplit(WorkbenchTab.play(), axis: Axis.horizontal);

      await tester.pumpWidget(
        _wrapApp(
          IdeShellPage(
            gateway: gw,
            appDataDir: '/tmp/ygg-p02-a4',
            settings: defaultAppSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            initialSandboxWorldId: 'sanguo-bundled',
            initialSnapshot: IdeWorkspaceSnapshot(
              rootPath: '/sandbox/sanguo-bundled',
              title: '三国演义',
              fileCount: 1,
              nodes: const <IdeFileNode>[],
              files: const <String, String>{'卡面.yaml': '名称: 三国演义\n'},
              fingerprints: const <String, String>{},
              recentProjects: const <RecentLocalProject>[],
            ),
            initialLayout: layout,
            initialSidebarExpanded: true,
            initialSidebarSection: WorkbenchSidebarSection.play,
            enableExternalPolling: false,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 左侧扮演侧栏标题栏不含设定变更按钮，正文展示当前身份
      expect(find.byKey(const Key('wb-drawer-play')), findsOneWidget);
      expect(find.byKey(const Key('wb-play-growth-inbox-btn')), findsNothing);
      expect(find.byKey(const Key('wb-play-section-identity')), findsOneWidget);
      expect(
        find.descendant(
          of: find.byKey(const Key('wb-play-section-identity')),
          matching: find.text('扮演：刘备'),
        ),
        findsOneWidget,
      );

      // 扮演窗格 36px 顶栏右端有「设定变更」按钮且使用 bookCheck（与写作「同步设定」一致）
      final playGrowthBtn = find.byKey(const Key('play-tool-growth-inbox'));
      expect(playGrowthBtn, findsOneWidget);
      final playGrowthIcon = tester.widget<Icon>(
        find.descendant(of: playGrowthBtn, matching: find.byType(Icon)),
      );
      expect(playGrowthIcon.icon, YggIcons.syncSettings);

      final novelSyncBtn = find.byKey(const Key('novel-tool-sync'));
      expect(novelSyncBtn, findsOneWidget);
      final novelSyncIcon = tester.widget<Icon>(
        find.descendant(of: novelSyncBtn, matching: find.byType(Icon)),
      );
      expect(novelSyncIcon.icon, YggIcons.syncSettings);
    });

    test('A5: 全应用语义图标唯一化映射（1 图标 = 1 语义，零撞车）', () {
      // 关键核心语义图标映射固定且两两不同
      expect(YggIcons.work, LucideIcons.bookOpen);
      expect(YggIcons.novel, LucideIcons.bookOpenText);
      expect(YggIcons.play, LucideIcons.compass);
      expect(YggIcons.world, LucideIcons.trees);
      expect(YggIcons.files, LucideIcons.folderTree);
      expect(YggIcons.sparkles, LucideIcons.sparkles);
      expect(YggIcons.syncSettings, LucideIcons.bookCheck);
      expect(YggIcons.bookCheck, YggIcons.syncSettings);
      expect(YggIcons.skills, LucideIcons.blocks);
      expect(YggIcons.worldRef, LucideIcons.bookMarked);
      expect(YggIcons.playAction, LucideIcons.play);

      final uniqueSemantics = <String, int>{
        'work': YggIcons.work.codePoint,
        'novel': YggIcons.novel.codePoint,
        'play': YggIcons.play.codePoint,
        'world': YggIcons.world.codePoint,
        'files': YggIcons.files.codePoint,
        'sparkles': YggIcons.sparkles.codePoint,
        'syncSettings': YggIcons.syncSettings.codePoint,
        'skills': YggIcons.skills.codePoint,
        'worldRef': YggIcons.worldRef.codePoint,
        'playAction': YggIcons.playAction.codePoint,
      };
      expect(
        uniqueSemantics.values.toSet().length,
        uniqueSemantics.length,
        reason: '核心语义图标存在 codePoint 撞车：$uniqueSemantics',
      );

      // 源码级回归守卫：杜绝旧撞车写法复燃（play_page 仅在第 0 轮 AI 生成开场白使用 sparkles，设定变更统一使用 syncSettings）
      final playSrc = File('lib/features/play/play_page.dart').readAsStringSync();
      expect(playSrc.contains('YggIcons.syncSettings'), isTrue);
      expect(
        RegExp(r'YggIcons\.sparkles').allMatches(playSrc).length,
        1,
        reason: 'play_page.dart 仅允许在 AI 生成开场白按钮使用 YggIcons.sparkles',
      );
      expect(
        playSrc.contains("Key('play-generate-opening-btn')") &&
            playSrc.contains('icon: const Icon(YggIcons.sparkles, size: 13)'),
        isTrue,
      );

      final drawerSrc = File(
        'lib/features/workbench/workbench_rail_and_drawer.dart',
      ).readAsStringSync();
      expect(drawerSrc.contains('YggIcons.sparkles'), isFalse);

      final novelSrc = File(
        'lib/features/novel/novel_page.dart',
      ).readAsStringSync();
      expect(novelSrc.contains('YggIcons.playAction'), isFalse);
      expect(novelSrc.contains('YggIcons.bookOpen'), isFalse);

      final agentSrc = File(
        'lib/features/agent/agent_assistant_panel.dart',
      ).readAsStringSync();
      expect(agentSrc.contains('YggIcons.bookOpen'), isFalse);
      expect(agentSrc.contains('YggIcons.skills'), isTrue);

      final skillsSheetSrc = File(
        'lib/features/agent/agent_skills_sheet.dart',
      ).readAsStringSync();
      expect(skillsSheetSrc.contains('YggIcons.skills'), isTrue);
      expect(skillsSheetSrc.contains('YggIcons.bookOpen'), isFalse);

      final welcomeSrc = File(
        'lib/features/ide/ide_welcome_page.dart',
      ).readAsStringSync();
      expect(welcomeSrc.contains('YggIcons.work'), isTrue);
      expect(welcomeSrc.contains('isBundled ? YggIcons.bookOpen'), isFalse);
    });

    testWidgets('A5-UI: 欢迎页全部作品（本地目录 / 内置示例 / 应用内新建）均使用同一作品图标 YggIcons.work', (
      WidgetTester tester,
    ) async {
      tester.view.physicalSize = const Size(1280, 820);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final gw = _Polish02Gateway();
      final settings = AppSettings(
        themeMode: 'light',
        themePreset: 'gallery',
        fontSize: 16,
        lineHeight: 1.75,
        primaryModel: defaultAppSettings().primaryModel,
        separateBookkeeper: false,
        bookkeeperModel: defaultAppSettings().bookkeeperModel,
        bookkeeperResponseMode: 'prompt_json',
        recentLocalProjects: const <RecentLocalProject>[
          RecentLocalProject(
            rootPath: '/tmp/local-work',
            title: '本地目录作品',
            lastOpenedAt: '2026-12-10T03:00:00Z',
            fileCount: 12,
          ),
        ],
        allowEditBuiltinSkills: false,
      );
      const worlds = <WorldMeta>[
        WorldMeta(
          id: 'sanguo-bundled',
          title: '三国演义',
          subtitle: '东汉末年',
          sourceType: 'bundled',
          createdAt: '2026-12-10T00:00:00Z',
          updatedAt: '2026-12-10T02:00:00Z',
          activeSaveId: 'main',
          currentFloor: 0,
          currentTime: '中平001年04月02日',
          currentLocation: '涿县',
          pendingGrowthCount: 0,
          hasOriginCard: false,
          novelChapterCount: 0,
        ),
        WorldMeta(
          id: 'sandbox-1',
          title: '潮汐灯塔镇',
          subtitle: '海雾港城',
          sourceType: 'sandbox',
          createdAt: '2026-12-10T00:00:00Z',
          updatedAt: '2026-12-10T01:00:00Z',
          activeSaveId: 'main',
          currentFloor: 2,
          currentTime: '纪元0001年01月01日',
          currentLocation: '旧码头',
          pendingGrowthCount: 0,
          hasOriginCard: false,
          novelChapterCount: 0,
        ),
      ];

      await tester.pumpWidget(
        _wrapApp(
          IdeWelcomePage(
            gateway: gw,
            appDataDir: '/tmp/ygg-p02-a5',
            settings: settings,
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            initialWorlds: worlds,
          ),
        ),
      );
      await tester.pumpAndSettle();

      for (final key in const <Key>[
        Key('ide-welcome-local-/tmp/local-work'),
        Key('ide-welcome-world-sanguo-bundled'),
        Key('ide-welcome-world-sandbox-1'),
      ]) {
        expect(
          find.descendant(
            of: find.byKey(key),
            matching: find.byType(YggPixelClusterGlyph),
          ),
          findsOneWidget,
        );
      }

      // 显式暖纸预设下保留统一作品图标 YggIcons.work
      await tester.pumpWidget(
        MaterialApp(
          theme: YggTheme.light(preset: YggThemePreset.paper),
          locale: const Locale('zh'),
          localizationsDelegates: AppLocalizations.localizationsDelegates,
          supportedLocales: AppLocalizations.supportedLocales,
          home: IdeWelcomePage(
            gateway: gw,
            appDataDir: '/tmp/ygg-p02-a5-paper',
            settings: settings,
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            initialWorlds: worlds,
          ),
        ),
      );
      await tester.pumpAndSettle();

      for (final key in const <Key>[
        Key('ide-welcome-local-/tmp/local-work'),
        Key('ide-welcome-world-sanguo-bundled'),
        Key('ide-welcome-world-sandbox-1'),
      ]) {
        final rowIcons = tester
            .widgetList<Icon>(
              find.descendant(of: find.byKey(key), matching: find.byType(Icon)),
            )
            .toList();
        expect(rowIcons.first.icon, YggIcons.work);
      }
    });

    testWidgets('A6: 底栏单层终端无双层栏、底栏三标签为「诊断」「输出」「终端」、诊断筛选无边框且占位为「筛选」', (
      WidgetTester tester,
    ) async {
      tester.view.physicalSize = const Size(1280, 720);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final gw = _Polish02Gateway();
      final s1 = IdeTerminalSession(
        id: 'term-1',
        index: 1,
        cwd: '/tmp',
        gateway: gw,
        onStateChanged: () {},
      );
      final s2 = IdeTerminalSession(
        id: 'term-2',
        index: 2,
        cwd: '/tmp',
        gateway: gw,
        onStateChanged: () {},
      );
      addTearDown(() async {
        await s1.close();
        await s2.close();
      });

      var activeTab = IdeBottomTab.diagnostics;
      var activeTermId = s1.id;
      final sessions = <IdeTerminalSession>[s1, s2];
      var createdCount = 0;
      final closedIds = <String>[];

      await tester.pumpWidget(
        _wrapApp(
          StatefulBuilder(
            builder: (BuildContext ctx, StateSetter setSt) {
              return Scaffold(
                body: SizedBox(
                  height: 260,
                  child: IdeBottomPanel(
                    activeTab: activeTab,
                    onTabChanged: (IdeBottomTab t) => setSt(() => activeTab = t),
                    diagnostics: const <IdeDiagnostic>[],
                    toolRun: null,
                    onJumpToDiagnostic: (_) {},
                    onInspectToolDiff: (_) {},
                    onApplyToolRun: () {},
                    onClearToolRun: () {},
                    onCollapse: () {},
                    showTerminalTab: true,
                    terminalCount: sessions.length,
                    terminalSessions: sessions,
                    activeTerminalId: activeTermId,
                    onSelectTerminalSession: (String id) =>
                        setSt(() => activeTermId = id),
                    onCreateTerminalSession: () => setSt(() => createdCount++),
                    onCloseTerminalSession: (String id) => setSt(() {
                      closedIds.add(id);
                      sessions.removeWhere((s) => s.id == id);
                      if (sessions.isNotEmpty) activeTermId = sessions.first.id;
                    }),
                    terminalChild: IdeTerminalDock(
                      sessions: sessions,
                      activeSessionId: activeTermId,
                      embeddedInBottomPanel: true,
                      onSelectSession: (String id) =>
                          setSt(() => activeTermId = id),
                      onCreateSession: () => setSt(() => createdCount++),
                      onCloseSession: (String id) {},
                    ),
                  ),
                ),
              );
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 1. 底栏 3 标签统一为 2 字短标签：诊断 / 输出 / 终端
      expect(find.text('诊断 (0)'), findsOneWidget);
      expect(find.text('输出'), findsOneWidget);
      expect(find.text('工具输出'), findsNothing);
      expect(find.text('终端 (2)'), findsOneWidget);

      // 2. 诊断筛选框无外边框且占位为「筛选」
      final filterField = tester.widget<TextField>(
        find.byKey(const Key('ide-diag-filter-input')),
      );
      expect(filterField.decoration?.hintText, '筛选');
      expect(filterField.decoration?.border, InputBorder.none);
      expect(filterField.decoration?.enabledBorder, InputBorder.none);
      expect(filterField.decoration?.focusedBorder, InputBorder.none);
      final filterBox = tester.getSize(
        find.byKey(const Key('ide-diag-filter-container')),
      );
      expect(filterBox.width, inInclusiveRange(96.0, 112.0));

      // 3. 切到「终端」：单层顶栏含会话芯片、+ 与关闭当前终端，彻底隐藏第二层 32px 标题栏
      await tester.tap(find.byKey(const Key('ide-bottom-tab-terminal')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('ide-terminal-standalone-header')),
        findsNothing,
      );
      expect(find.byKey(const Key('ide-terminal-tab-term-1')), findsOneWidget);
      expect(find.byKey(const Key('ide-terminal-tab-term-2')), findsOneWidget);
      expect(find.byKey(const Key('ide-terminal-new-btn')), findsOneWidget);
      expect(
        find.byKey(const Key('ide-terminal-close-active-btn')),
        findsOneWidget,
      );

      // 切换、新建与关闭当前终端均完好
      await tester.tap(find.byKey(const Key('ide-terminal-tab-term-2')));
      await tester.pumpAndSettle();
      expect(activeTermId, 'term-2');

      await tester.tap(find.byKey(const Key('ide-terminal-new-btn')));
      await tester.pumpAndSettle();
      expect(createdCount, 1);

      await tester.tap(find.byKey(const Key('ide-terminal-close-active-btn')));
      await tester.pumpAndSettle();
      expect(closedIds, <String>['term-2']);
      expect(sessions, hasLength(1));
    });
  });
}
