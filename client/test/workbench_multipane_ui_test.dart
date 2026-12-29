import 'dart:async';
import 'dart:convert';

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/app.dart';
import 'package:yggdrasill_client/bridge/ygg_bridge.dart';
import 'package:yggdrasill_client/features/ide/ide_shell_page.dart';
import 'package:yggdrasill_client/features/ide/ide_welcome_page.dart';
import 'package:yggdrasill_client/features/ide/ide_yaml_editor.dart';
import 'package:yggdrasill_client/features/ide/visuals/ide_character_profiles.dart';
import 'package:yggdrasill_client/features/ide/visuals/ide_context_preview.dart';
import 'package:yggdrasill_client/features/ide/visuals/ide_relation_graph.dart';
import 'package:yggdrasill_client/features/ide/visuals/ide_visuals_hub.dart';
import 'package:yggdrasill_client/features/ide/visuals/ide_what_if_panel.dart';
import 'package:yggdrasill_client/features/ide/visuals/ide_world_tree_canvas.dart';
import 'package:yggdrasill_client/features/novel/novel_page.dart';
import 'package:yggdrasill_client/features/play/play_page.dart';
import 'package:yggdrasill_client/features/settings/settings_page.dart';
import 'package:yggdrasill_client/features/workbench/workbench_pane_tree.dart';
import 'package:yggdrasill_client/features/workbench/workbench_pane_view.dart';
import 'package:yggdrasill_client/l10n/app_localizations.dart';
import 'package:yggdrasill_client/models/ide_models.dart';
import 'package:yggdrasill_client/models/ide_visual_models.dart';
import 'package:yggdrasill_client/theme/ygg_theme.dart';
import 'package:yggdrasill_client/theme/ygg_widgets.dart';
import 'package:yggdrasill_client/widgets/desktop_title_bar.dart';

import 'ide_gateway_stub_mixin.dart';

class _WorkbenchTestGateway with IdeGatewayStubMixin implements YggEngineGateway {
  _WorkbenchTestGateway() {
    files['世界书/历史/事件/桃园结义/事件.txt'] = '''事件ID: 桃园结义
事件标题: 桃园三结义
事件概要: 刘备、关羽、张飞在涿县桃园焚香结拜。
主类型: 关系
默认分支: 结义
''';
    files['世界书/角色/刘备/角色组.yaml'] = '''显示名: 刘备
角色包: 蜀汉
分类: 主角
默认启用: true
初始所在: 涿县
''';
  }

  final Map<String, String> files = <String, String>{};
  final List<String> recordedActions = <String>[];

  @override
  Future<String> workspaceInitLocalProject({
    required String appDataDir,
    required String rootPath,
    required String title,
  }) async {
    recordedActions.add('init_local:$rootPath:$title');
    return jsonEncode(<String, Object?>{
      'ok': true,
      'rootPath': rootPath,
      'title': title,
      'createdFiles': const <String>[],
    });
  }

  @override
  Future<WorldMeta> storageCreateSandboxWorld({
    required String appDataDir,
    required String title,
    required String premise,
    required String protagonistName,
    required String openingGreeting,
  }) async {
    recordedActions.add('create_quick:$title:$premise');
    return WorldMeta(
      id: 'quick-1',
      title: title,
      subtitle: premise,
      sourceType: 'sandbox',
      createdAt: '2026-12-09T00:00:00Z',
      updatedAt: '2026-12-09T00:00:00Z',
      activeSaveId: 'save-1',
      currentFloor: 0,
      currentTime: '',
      currentLocation: '',
      pendingGrowthCount: 0,
      hasOriginCard: false,
      novelChapterCount: 0,
    );
  }

  IdeWorkspaceSnapshot buildSnapshot() {
    final nodes = files.keys
        .map(
          (p) => IdeFileNode(
            path: p,
            name: p.split('/').last,
            section: '世界书',
            isDir: false,
            size: files[p]!.length,
            fingerprint: 'fp:${files[p]!.length}',
          ),
        )
        .toList();
    return IdeWorkspaceSnapshot(
      rootPath: '/virtual/sanguo',
      title: '三国演义',
      fileCount: files.length,
      nodes: nodes,
      files: Map<String, String>.from(files),
      fingerprints: <String, String>{
        for (final e in files.entries) e.key: 'fp:${e.value.length}',
      },
      recentProjects: const <RecentLocalProject>[],
    );
  }

  IdeWorldVisualsModel sampleVisuals() {
    return IdeWorldVisualsModel.parse(
      jsonEncode(<String, Object?>{
        'meta': <String, Object?>{
          'defaultWorldlineId': '正史线',
          'worldlines': <Map<String, Object?>>[
            <String, Object?>{
              'id': '正史线',
              'name': '正史线',
              'isDefault': true,
              'summary': '汉末正史',
              'file': '世界书/历史/世界线/正史线.yaml',
            },
          ],
          'openingPlans': <Map<String, Object?>>[
            <String, Object?>{
              'id': '涿县起兵',
              'worldline': '正史线',
              'startTime': '汉末0184年02月01日',
              'summary': '涿县起兵',
              'file': '世界书/历史/开局方案/涿县起兵.yaml',
            },
          ],
          'locations': <Map<String, Object?>>[
            <String, Object?>{'id': '涿县', 'name': '涿县'},
          ],
        },
        'worldTree': <String, Object?>{
          'worldlines': <Map<String, Object?>>[
            <String, Object?>{
              'id': '正史线',
              'name': '正史线',
              'isDefault': true,
              'summary': '汉末正史',
              'file': '',
            },
          ],
          'nodes': <Map<String, Object?>>[
            <String, Object?>{
              'id': '桃园结义',
              'title': '桃园三结义',
              'summary': '三人结拜',
              'chainId': '起兵线',
              'worldlines': <String>['正史线'],
              'earliest': '汉末0184年02月01日',
              'latest': '汉末0184年02月15日',
              'mainType': '关系',
              'confirmationPolicy': '条件确认',
              'isDynamic': false,
              'reachable': true,
              'defaultBranch': '结义',
              'branches': <Map<String, Object?>>[
                <String, Object?>{'id': '结义', 'result': '结为兄弟', 'condition': ''},
              ],
              'participants': <String>['刘备', '关羽'],
              'locations': <String>['涿县'],
              'tags': <String>['结义'],
              'file': '世界书/历史/事件/桃园结义/事件.txt',
              'line': 1,
              'column': 0,
              'row': 0,
            },
          ],
          'edges': const <Object>[],
          'maxColumn': 0,
          'maxRow': 0,
        },
        'relationGraph': <String, Object?>{
          'nodes': <Map<String, Object?>>[
            <String, Object?>{
              'id': 'group:刘备',
              'entityId': '刘备',
              'type': 'group',
              'label': '刘备',
              'subtitle': '蜀汉',
              'category': '主角',
              'pack': '蜀汉',
              'file': '世界书/角色/刘备/角色组.yaml',
              'line': 1,
              'degree': 1,
              'x': 500,
              'y': 400,
            },
            <String, Object?>{
              'id': 'group:关羽',
              'entityId': '关羽',
              'type': 'group',
              'label': '关羽',
              'subtitle': '蜀汉',
              'category': '主角',
              'pack': '蜀汉',
              'file': '世界书/角色/刘备/角色组.yaml',
              'line': 1,
              'degree': 1,
              'x': 720,
              'y': 400,
            },
          ],
          'edges': <Map<String, Object?>>[
            <String, Object?>{
              'id': 'e1',
              'from': 'group:刘备',
              'to': 'group:关羽',
              'relationType': 'character_relation',
              'label': '结义',
              'directed': true,
              'file': '世界书/角色/刘备/角色组.yaml',
              'line': 1,
            },
          ],
        },
        'characterProfiles': <Map<String, Object?>>[
          <String, Object?>{
            'groupId': '刘备',
            'displayName': '刘备',
            'aliases': <String>['玄德'],
            'pack': '蜀汉',
            'category': '主角',
            'defaultEnabled': true,
            'initialLocation': '涿县',
            'hasGroupBasicInfo': true,
            'groupBasicInfoFile': '世界书/角色/刘备/角色组.yaml',
            'groupBasicSummary': <Map<String, Object?>>[
              <String, Object?>{'key': '姓名', 'value': '刘备'},
            ],
            'versions': <Map<String, Object?>>[
              <String, Object?>{
                'id': '正史',
                'displayName': '正史版',
                'description': '',
                'defaultProfile': '刘备·初起',
              },
            ],
            'profiles': <Map<String, Object?>>[
              <String, Object?>{
                'profileId': '刘备·初起',
                'isDefault': true,
                'versionId': '正史',
                'applicableCondition': '',
                'predecessorId': '',
                'isOverride': false,
                'file': '世界书/角色/刘备/角色组.yaml',
                'line': 1,
                'effectiveBasicSummary': <Map<String, Object?>>[
                  <String, Object?>{'key': '姓名', 'value': '刘备'},
                ],
                'impression': <String, Object?>{
                  'coreIdentity': <String>['仁厚义军首领'],
                  'principles': const <String>[],
                  'values': const <String>[],
                  'forbidden': const <String>[],
                },
                'inheritedAbilities': const <Object>[],
                'deltaFromPrevious': const <Object>[],
              },
            ],
            'file': '世界书/角色/刘备/角色组.yaml',
            'line': 1,
          },
        ],
      }),
    );
  }

  @override
  Future<String> ideInspectProject({
    required String filesJson,
    String optionsJson = '{}',
  }) async {
    return jsonEncode(<String, Object?>{
      'ok': true,
      'diagnostics': const <Object>[],
      'symbols': const <Object>[],
      'references': const <Object>[],
      'summary': <String, Object?>{
        'fileCount': files.length,
        'errorCount': 0,
        'warningCount': 0,
        'hintCount': 2,
        'worldbookHash': 'h1',
      },
    });
  }

  @override
  Future<String> ideBuildWorldVisuals({
    required String filesJson,
    String optionsJson = '{}',
  }) async {
    final v = sampleVisuals();
    return jsonEncode(<String, Object?>{
      'ok': true,
      'meta': <String, Object?>{
        'defaultWorldlineId': v.defaultWorldlineId,
        'worldlines': <Map<String, Object?>>[
          <String, Object?>{
            'id': '正史线',
            'name': '正史线',
            'isDefault': true,
            'summary': '汉末正史',
            'file': '',
          },
        ],
        'openingPlans': const <Object>[],
        'locations': const <Object>[],
      },
      'worldTree': <String, Object?>{
        'worldlines': const <Object>[],
        'nodes': <Map<String, Object?>>[
          <String, Object?>{
            'id': '桃园结义',
            'title': '桃园三结义',
            'summary': '三人结拜',
            'chainId': '起兵线',
            'worldlines': <String>['正史线'],
            'earliest': '汉末0184年02月01日',
            'latest': '汉末0184年02月15日',
            'mainType': '关系',
            'confirmationPolicy': '条件确认',
            'isDynamic': false,
            'reachable': true,
            'defaultBranch': '结义',
            'branches': const <Object>[],
            'participants': <String>['刘备'],
            'locations': <String>['涿县'],
            'tags': const <String>[],
            'file': '世界书/历史/事件/桃园结义/事件.txt',
            'line': 1,
            'column': 0,
            'row': 0,
          },
        ],
        'edges': const <Object>[],
        'maxColumn': 0,
        'maxRow': 0,
      },
      'relationGraph': <String, Object?>{
        'nodes': const <Object>[],
        'edges': const <Object>[],
      },
      'characterProfiles': const <Object>[],
    });
  }

  @override
  Future<String> workspacePrepareLocalPlaySession({
    required String appDataDir,
    required String rootPath,
    bool reloadWorldbook = false,
  }) async {
    return jsonEncode(<String, Object?>{
      'ok': true,
      'worldId': 'local-sanguo-1',
      'rootPath': rootPath,
      'reloaded': reloadWorldbook,
      'fileCount': files.length,
      'title': '三国演义',
      'session': const <String, Object?>{},
    });
  }

  @override
  Future<String> storageLoadWorldSession({
    required String appDataDir,
    required String worldId,
  }) async {
    return jsonEncode(<String, Object?>{
      'meta': <String, Object?>{
        'id': worldId,
        'title': '三国演义',
        'subtitle': '东汉末年',
        'source_type': 'local_ide',
        'created_at': '2026-12-08T00:00:00Z',
        'updated_at': '2026-12-08T00:00:00Z',
        'active_save_id': 'save-1',
        'current_floor': 0,
        'current_time': '汉末0184年02月01日',
        'current_location': '涿县',
        'worldline': '正史线',
        'pending_growth_count': 0,
        'has_origin_card': false,
        'novel_chapter_count': 1,
      },
      'save': <String, Object?>{
        'save_id': 'save-1',
        'name': '主存档',
        'session': <String, Object?>{'currentFloor': 0},
        'state': const <String, Object?>{},
        'floors': <Map<String, Object?>>[
          <String, Object?>{
            'floor': 0,
            'input': '',
            'narration': '春风吹过涿县桃园，花瓣落满石桌。',
            'time': '汉末0184年02月01日',
            'location': '涿县 · 桃园',
          },
        ],
        'chat_lines': const <Object>[],
        'growth_inbox': const <Object>[],
        'updated_at': '2026-12-08T00:00:00Z',
      },
      'saves': const <Object>[],
    });
  }

  @override
  Future<String> novelLoadWorkspace({
    required String appDataDir,
    required String worldId,
  }) async {
    return jsonEncode(<String, Object?>{
      'world_id': worldId,
      'world_title': '三国演义',
      'manifest': <String, Object?>{
        'book_title': '三国演义手稿',
        'author_note': '',
        'default_style': '温润白描',
        'updated_at': '2026-12-08T00:00:00Z',
        'chapters': <Map<String, Object?>>[
          <String, Object?>{
            'id': 'ch-1',
            'title': '第一回 · 桃园结义',
            'branch_id': 'main',
            'order': 0,
            'status': 'draft',
            'anchor': <String, Object?>{
              'worldline_id': '正史线',
              'anchor_time': '汉末0184年02月01日',
              'scene_outline': '桃园立誓',
            },
            'word_count': 20,
            'updated_at': '2026-12-08T00:00:00Z',
          },
        ],
      },
      'branches': const <Object>[],
      'active_chapter_id': 'ch-1',
      'active_content': '话说天下大势，分久必合，合久必分。',
    });
  }

  @override
  Future<String> storageInspectWorldGraph({
    required String appDataDir,
    required String worldId,
  }) async {
    return jsonEncode(<String, Object?>{
      'ok': true,
      'worldlines': const <Object>[],
      'events': const <Object>[],
      'characters': const <Object>[],
      'locations': const <Object>[],
      'settings': const <Object>[],
    });
  }

  @override
  Future<String> ideRunWhatIf({
    required String filesJson,
    String optionsJson = '{}',
  }) async {
    return jsonEncode(<String, Object?>{
      'ok': true,
      'input': const <String, Object?>{'worldline': '正史线'},
      'summary': const <String, Object?>{},
      'removed': const <Object>[],
      'added': const <Object>[],
      'branchChanged': const <Object>[],
      'statusChanged': const <Object>[],
      'affectedCharacters': const <Object>[],
      'anomalies': const <Object>[],
    });
  }

  @override
  Future<String> idePreviewContext({
    required String filesJson,
    String optionsJson = '{}',
  }) async {
    return jsonEncode(<String, Object?>{
      'ok': true,
      'input': const <String, Object?>{'worldline': '正史线'},
      'totalChars': 1200,
      'sections': <Map<String, Object?>>[
        <String, Object?>{'tag': '世界状态', 'chars': 1200, 'ratio': 1.0},
      ],
      'budget': const <String, Object?>{},
      'hitEvents': const <String, Object?>{
        'experienced': <Object>[],
        'candidates': <Object>[],
      },
      'hitCharacters': const <Object>[],
      'hitEntries': const <Object>[],
      'mentions': const <Object>[],
      'anomalies': const <Object>[],
      'rendered': '<世界状态>汉末0184年02月01日</世界状态>',
    });
  }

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
  group('A3-1: WorkbenchLayoutState 自由多窗格树纯逻辑单测', () {
    test('支持水平/垂直嵌套三窗格拆分、拖拽合并/边缘拆分与关闭空窗格自动折叠', () {
      var state = WorkbenchLayoutState.initial(
        tabs: <WorkbenchTab>[
          WorkbenchTab.novel(),
          WorkbenchTab.file('世界书/角色/刘备/角色组.yaml'),
        ],
      );
      expect(state.paneCount, 1);

      // 1. 向右拆分：左小说 + 右游玩
      state = state.openTabInSplit(WorkbenchTab.play(), axis: Axis.horizontal);
      expect(state.paneCount, 2);
      expect(state.leaves[0].tabs.any((t) => t.kind == WorkbenchTabKind.novel), isTrue);
      expect(state.leaves[1].tabs.any((t) => t.kind == WorkbenchTabKind.play), isTrue);

      // 2. 向下拆分右侧窗格放世界主树 -> 形成复合三窗格
      final rightPaneId = state.leaves[1].paneId;
      state = state.openTabInSplit(
        WorkbenchTab.visual(IdeVisualTab.worldTree),
        axis: Axis.vertical,
        sourcePaneId: rightPaneId,
      );
      expect(state.paneCount, 3);

      // 3. 把世界主树标签拖拽合入左窗格中部 -> 原空窗格自动折叠回 2 窗格
      final bottomRightPaneId = state.leaves[2].paneId;
      state = state.moveTab(
        fromPaneId: bottomRightPaneId,
        tabId: WorkbenchTab.visual(IdeVisualTab.worldTree).id,
        toPaneId: state.leaves[0].paneId,
        zone: WorkbenchDropZone.center,
      );
      expect(state.paneCount, 2);
      expect(
        state.leaves[0].tabs.any((t) => t.visualTab == IdeVisualTab.worldTree),
        isTrue,
      );

      // 4. 关闭右窗格唯一标签 -> 自动合并回单窗格
      state = state.closeTab(state.leaves[1].paneId, WorkbenchTab.play().id);
      expect(state.paneCount, 1);
      expect(state.root, isA<PaneLeaf>());

      // 5. 5 向拖拽落区判定精确
      expect(
        computeWorkbenchDropZone(const Offset(50, 200), const Size(400, 400)),
        WorkbenchDropZone.left,
      );
      expect(
        computeWorkbenchDropZone(const Offset(360, 200), const Size(400, 400)),
        WorkbenchDropZone.right,
      );
      expect(
        computeWorkbenchDropZone(const Offset(200, 40), const Size(400, 400)),
        WorkbenchDropZone.top,
      );
      expect(
        computeWorkbenchDropZone(const Offset(200, 360), const Size(400, 400)),
        WorkbenchDropZone.bottom,
      );
      expect(
        computeWorkbenchDropZone(const Offset(200, 200), const Size(400, 400)),
        WorkbenchDropZone.center,
      );
    });
  });

  group('A2 + A3: 零重复按钮、一体顶栏、原生菜单、快捷键、自由分屏与右键菜单实证', () {
    testWidgets('验证零重复按钮架构、56px 语义左轨、24px 状态栏、PlatformMenuBar 与快捷键', (
      WidgetTester tester,
    ) async {
      tester.view.physicalSize = const Size(1440, 900);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final gw = _WorkbenchTestGateway();

      await tester.pumpWidget(
        _wrapApp(
          IdeShellPage(
            gateway: gw,
            appDataDir: '/tmp/ygg-ui-01-chrome',
            settings: defaultAppSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            initialSnapshot: gw.buildSnapshot(),
            initialOpenFile: '世界书/历史/事件/桃园结义/事件.txt',
            enableExternalPolling: false,
            isMacOsOverride: true,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 1. 一体顶栏与原生菜单栏就绪
      expect(find.byType(PlatformMenuBar), findsOneWidget);
      expect(find.byType(DesktopTitleBar), findsOneWidget);
      expect(find.byKey(const Key('ide-project-switcher')), findsOneWidget);
      expect(find.byKey(const Key('ide-command-palette-trigger')), findsOneWidget);
      expect(find.byKey(const Key('wb-toggle-sidebar')), findsOneWidget);
      expect(find.byKey(const Key('wb-toggle-bottom')), findsOneWidget);
      expect(find.byKey(const Key('ide-theme-toggle')), findsOneWidget);
      expect(find.byKey(const Key('ide-settings-button')), findsOneWidget);

      // 2. 零重复按钮严格断言：旧重复控件完全清零
      expect(find.byKey(const Key('ide-mode-switcher')), findsNothing);
      expect(find.byKey(const Key('ide-status-capsule')), findsNothing);
      expect(find.byKey(const Key('ide-tools-menu-button')), findsNothing);
      expect(find.byKey(const Key('ide-toggle-explorer')), findsNothing);
      expect(find.byKey(const Key('ide-toggle-right-dock')), findsNothing);
      expect(find.byKey(const Key('ide-split-visual-right-btn')), findsNothing);
      expect(find.byKey(const Key('ide-rail-terminal')), findsNothing);
      expect(find.byKey(const Key('ide-rail-explorer')), findsNothing);

      // 3. 左侧 56px 主导航轨 5 项 2 字中文短标签齐全
      expect(find.byKey(const Key('wb-nav-rail')), findsOneWidget);
      for (final label in const <String>['写作', '扮演', '世界', '文件', '工具']) {
        expect(
          find.descendant(
            of: find.byKey(const Key('wb-nav-rail')),
            matching: find.text(label),
          ),
          findsOneWidget,
        );
      }

      // 4. 24px 底部状态栏为诊断与终端唯一遥测入口
      expect(find.byKey(const Key('wb-status-bar')), findsOneWidget);
      expect(find.byKey(const Key('wb-status-diagnostics')), findsOneWidget);
      expect(find.byKey(const Key('wb-status-terminal')), findsOneWidget);

      // 5. 快捷键实证：⌘B 切左栏、⌘J 切底栏、⌘\ 向右拆分、⌘W 关闭标签、⌘P 打开命令面板、⌘, 打开设置
      expect(find.byKey(const Key('ide-explorer')), findsOneWidget);
      await tester.sendKeyDownEvent(LogicalKeyboardKey.metaLeft);
      await tester.sendKeyEvent(LogicalKeyboardKey.keyB);
      await tester.sendKeyUpEvent(LogicalKeyboardKey.metaLeft);
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ide-explorer')), findsNothing);

      await tester.sendKeyDownEvent(LogicalKeyboardKey.metaLeft);
      await tester.sendKeyEvent(LogicalKeyboardKey.keyJ);
      await tester.sendKeyUpEvent(LogicalKeyboardKey.metaLeft);
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ide-bottom-panel')), findsOneWidget);

      await tester.sendKeyDownEvent(LogicalKeyboardKey.metaLeft);
      await tester.sendKeyEvent(LogicalKeyboardKey.backslash);
      await tester.sendKeyUpEvent(LogicalKeyboardKey.metaLeft);
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('wb-pane-pane-1')), findsOneWidget);
      expect(find.byKey(const Key('wb-pane-pane-2')), findsOneWidget);

      // ⌘W 关闭活跃右侧窗格唯一标签 -> 自动收缩回单窗格
      await tester.sendKeyDownEvent(LogicalKeyboardKey.metaLeft);
      await tester.sendKeyEvent(LogicalKeyboardKey.keyW);
      await tester.sendKeyUpEvent(LogicalKeyboardKey.metaLeft);
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('wb-pane-pane-2')), findsNothing);

      // ⌘P 唤起命令面板
      await tester.sendKeyDownEvent(LogicalKeyboardKey.metaLeft);
      await tester.sendKeyEvent(LogicalKeyboardKey.keyP);
      await tester.sendKeyUpEvent(LogicalKeyboardKey.metaLeft);
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ide-command-palette')), findsOneWidget);
      await tester.sendKeyEvent(LogicalKeyboardKey.escape);
      await tester.pumpAndSettle();

      // ⌘, 打开设置弹窗（桌面端居中分栏弹窗，背后工作台保持挂载）
      await tester.sendKeyDownEvent(LogicalKeyboardKey.metaLeft);
      await tester.sendKeyEvent(LogicalKeyboardKey.comma);
      await tester.sendKeyUpEvent(LogicalKeyboardKey.metaLeft);
      await tester.pumpAndSettle();
      expect(find.byType(SettingsPage), findsOneWidget);
      expect(find.byKey(const Key('settings-desktop-dialog')), findsOneWidget);
      expect(find.byKey(const Key('settings-desktop-titlebar')), findsNothing);
      expect(find.byType(IdeShellPage), findsOneWidget);

      await tester.tap(find.byKey(const Key('settings-nav-appearance')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('settings-theme-preset-segmented')),
        findsOneWidget,
      );

      await tester.tap(find.byKey(const Key('settings-nav-mcp')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('settings-mcp-card')), findsOneWidget);

      await tester.tap(find.byKey(const Key('settings-nav-about')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('settings-open-diagnostics-button')),
        findsOneWidget,
      );

      await tester.tap(find.byKey(const Key('settings-nav-models')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('settings-primary-model-card')),
        findsOneWidget,
      );

      await tester.tap(find.byKey(const Key('settings-dialog-close-button')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('settings-desktop-dialog')), findsNothing);
      expect(find.byType(IdeShellPage), findsOneWidget);
    }, variant: TargetPlatformVariant.only(TargetPlatform.macOS));

    testWidgets('标签右键上下文菜单支持向右拆分、向下拆分与移至另一窗格，欢迎页一体顶栏焕新', (
      WidgetTester tester,
    ) async {
      tester.view.physicalSize = const Size(1440, 900);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final gw = _WorkbenchTestGateway();

      // 1. 欢迎页采用共享 DesktopTitleBar，无应用内品牌图标、无重复名称与宣传口号
      await tester.pumpWidget(
        _wrapApp(
          IdeWelcomePage(
            gateway: gw,
            appDataDir: '/tmp/ygg-ui-01-welcome',
            settings: defaultAppSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            initialWorlds: const <WorldMeta>[],
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byType(DesktopTitleBar), findsOneWidget);
      expect(find.byKey(const Key('ide-welcome-brand-mark')), findsNothing);
      expect(find.text('Yggdrasill'), findsOneWidget);
      expect(find.text('AI 小说工作台 · 造梦工具'), findsNothing);

      // 欢迎页设置按钮打开桌面居中分栏弹窗，可正常关闭
      await tester.tap(find.byKey(const Key('ide-welcome-settings-button')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('settings-desktop-dialog')), findsOneWidget);
      expect(find.byKey(const Key('settings-desktop-titlebar')), findsNothing);
      await tester.sendKeyEvent(LogicalKeyboardKey.escape);
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('settings-desktop-dialog')), findsNothing);

      // 2. 工作台内右键点击标签页打开上下文菜单 -> 向右拆分 -> 再移至另一窗格自动收拢
      await tester.pumpWidget(
        _wrapApp(
          IdeShellPage(
            gateway: gw,
            appDataDir: '/tmp/ygg-ui-01-ctxmenu',
            settings: defaultAppSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            initialSnapshot: gw.buildSnapshot(),
            initialOpenFiles: const <String>[
              '世界书/历史/事件/桃园结义/事件.txt',
              '世界书/角色/刘备/角色组.yaml',
            ],
            enableExternalPolling: false,
          ),
        ),
      );
      await tester.pumpAndSettle();

      final targetTab = find.byKey(
        const Key('wb-tab-pane-1-file:世界书/角色/刘备/角色组.yaml'),
      );
      expect(targetTab, findsOneWidget);
      await tester.tap(targetTab, buttons: kSecondaryMouseButton);
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('wb-tab-ctx-split-right')), findsOneWidget);
      await tester.tap(find.byKey(const Key('wb-tab-ctx-split-right')));
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('wb-pane-pane-1')), findsOneWidget);
      expect(find.byKey(const Key('wb-pane-pane-2')), findsOneWidget);

      // 在第二窗格右键点击标签「移至另一窗格」-> 自动合并回单窗格
      final movedTab = find.byKey(
        const Key('wb-tab-pane-2-file:世界书/角色/刘备/角色组.yaml'),
      );
      await tester.tap(movedTab, buttons: kSecondaryMouseButton);
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('wb-tab-ctx-move-other')), findsOneWidget);
      await tester.tap(find.byKey(const Key('wb-tab-ctx-move-other')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('wb-pane-pane-2')), findsNothing);
    }, variant: TargetPlatformVariant.only(TargetPlatform.macOS));
  });

  group('A3-3: 480px 窄分屏窗格全子视图零 RenderFlex 溢出实证', () {
    testWidgets('全 7 类子视图在 480×720 窄分屏下渲染 0 异常 / 0 RenderFlex 溢出', (
      WidgetTester tester,
    ) async {
      final gw = _WorkbenchTestGateway();
      final visuals = gw.sampleVisuals();
      final errors = <FlutterErrorDetails>[];
      final oldHandler = FlutterError.onError;
      FlutterError.onError = (FlutterErrorDetails details) {
        errors.add(details);
      };
      addTearDown(() => FlutterError.onError = oldHandler);

      Future<void> pumpNarrow(Widget child) async {
        await tester.pumpWidget(
          _wrapApp(
            Scaffold(
              body: Center(
                child: SizedBox(width: 480, height: 720, child: child),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
      }

      // 1. 世界主树（单一下拉密度菜单 + 紧邻缩放组）
      await pumpNarrow(
        IdeWorldTreeCanvas(
          worldTree: visuals.worldTree,
          onOpenSource: (_, _) {},
        ),
      );
      expect(find.byKey(const Key('ide-tree-density-dropdown')), findsOneWidget);
      expect(find.byKey(const Key('ide-tree-zoom-group')), findsOneWidget);

      // 2. 关系图（单一下拉关系筛选 + 底部详情叠层）
      await pumpNarrow(
        IdeRelationGraphView(
          graph: visuals.relationGraph,
          initialFocusedNodeId: 'group:刘备',
          onOpenSource: (_, _) {},
        ),
      );
      expect(find.byKey(const Key('ide-rel-filter-dropdown')), findsOneWidget);

      // 3. 角色分期档案（顶部角色下拉 + 全宽分期时间轴）
      await pumpNarrow(
        IdeCharacterProfilesView(
          groups: visuals.characterProfiles,
          onOpenSource: (_, _) {},
        ),
      );
      expect(find.byKey(const Key('ide-char-select-dropdown')), findsOneWidget);

      // 4. What-If 推演（参数 | 结果 分段单栏）
      await pumpNarrow(
        IdeWhatIfPanel(
          gateway: gw,
          filesProvider: () => gw.files,
          visuals: visuals,
          onOpenSource: (_, _) {},
        ),
      );
      expect(find.byKey(const Key('ide-vis-what-if')), findsOneWidget);

      // 5. 动态上下文预览（参数 | 结果 分段单栏）
      await pumpNarrow(
        IdeContextPreviewPanel(
          gateway: gw,
          filesProvider: () => gw.files,
          visuals: visuals,
          onOpenSource: (_, _) {},
        ),
      );
      expect(find.byKey(const Key('ide-vis-context-preview')), findsOneWidget);

      // 6. 嵌入式写作窗格（480px 分屏下 6 枚纯图标动作全部直达；极窄 360px 渐进折入 ⋯ 零溢出）
      await pumpNarrow(
        NovelPage(
          gateway: gw,
          appDataDir: '/tmp/ygg-narrow-novel',
          worldId: 'local-sanguo-1',
          settings: defaultAppSettings(),
          onSettingsUpdated: (_) {},
          themeMode: ThemeMode.light,
          onToggleTheme: () {},
          embeddedInIde: true,
        ),
      );
      expect(find.byKey(const Key('novel-open-drawer-button')), findsNothing);
      expect(find.byKey(const Key('novel-tool-pov-continue')), findsOneWidget);
      expect(find.byKey(const Key('novel-tool-consistency')), findsOneWidget);
      expect(find.byKey(const Key('novel-tool-sync')), findsOneWidget);
      expect(
        find.byKey(const Key('novel-tool-play-from-chapter')),
        findsOneWidget,
      );
      expect(find.byKey(const Key('novel-tool-world-ref')), findsOneWidget);
      expect(find.byKey(const Key('novel-tool-export')), findsOneWidget);
      expect(find.byKey(const Key('novel-desktop-more-menu')), findsNothing);

      await tester.pumpWidget(
        _wrapApp(
          Scaffold(
            body: Center(
              child: SizedBox(
                width: 360,
                height: 720,
                child: NovelPage(
                  gateway: gw,
                  appDataDir: '/tmp/ygg-ultra-narrow-novel',
                  worldId: 'local-sanguo-1',
                  settings: defaultAppSettings(),
                  onSettingsUpdated: (_) {},
                  themeMode: ThemeMode.light,
                  onToggleTheme: () {},
                  embeddedInIde: true,
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('novel-desktop-more-menu')), findsOneWidget);
      expect(find.byKey(const Key('novel-tool-export')), findsNothing);

      // 7. 嵌入式游玩窗格（36px 纯图标顶栏 + 一体化圆角复合输入框，极窄自动折叠进 ⋯）
      await pumpNarrow(
        PlayPage(
          gateway: gw,
          appDataDir: '/tmp/ygg-narrow-play',
          worldId: 'local-sanguo-1',
          settings: defaultAppSettings(),
          onSettingsUpdated: (_) {},
          themeMode: ThemeMode.light,
          onToggleTheme: () {},
          embeddedInIde: true,
          onHotReloadWorldbook: () {},
          onFocusPlaySidebar: () {},
        ),
      );
      expect(find.byKey(const Key('ide-play-pane-header')), findsOneWidget);
      expect(find.byKey(const Key('play-header-save-trigger')), findsOneWidget);
      expect(find.byKey(const Key('play-header-new-save-btn')), findsOneWidget);
      expect(find.byKey(const Key('play-tool-growth-inbox')), findsOneWidget);
      expect(find.byKey(const Key('play-tool-prefs')), findsOneWidget);
      expect(find.byKey(const Key('play-tool-opening')), findsNothing);
      expect(find.byKey(const Key('play-tool-world-tree')), findsNothing);
      expect(find.byKey(const Key('play-tool-canonize')), findsNothing);
      expect(find.byKey(const Key('play-tool-export')), findsNothing);
      expect(find.byKey(const Key('play-unified-composer')), findsOneWidget);

      await tester.pumpWidget(
        _wrapApp(
          Scaffold(
            body: Center(
              child: SizedBox(
                width: 300,
                height: 720,
                child: PlayPage(
                  gateway: gw,
                  appDataDir: '/tmp/ygg-ultra-narrow-play',
                  worldId: 'local-sanguo-1',
                  settings: defaultAppSettings(),
                  onSettingsUpdated: (_) {},
                  themeMode: ThemeMode.light,
                  onToggleTheme: () {},
                  embeddedInIde: true,
                  onHotReloadWorldbook: () {},
                  onFocusPlaySidebar: () {},
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('play-desktop-more-menu')), findsOneWidget);
      expect(tester.takeException(), isNull);

      expect(
        errors,
        isEmpty,
        reason:
            '480px 窄分屏下发现布局/溢出异常：\n${errors.map((e) => e.exceptionAsString()).join('\n')}',
      );
    });
  });

  group('v2 精修实证：单一「我的作品」欢迎页、宽窗格无重复缩放百分比', () {
    testWidgets('欢迎页合并本地目录与示例作品为单一「我的作品」列表，无伪导航双栏与重复分组', (
      WidgetTester tester,
    ) async {
      tester.view.physicalSize = const Size(1280, 820);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final gw = _WorkbenchTestGateway();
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
            rootPath: '/workspace/qinglan',
            title: '青岚纪事',
            lastOpenedAt: '2026-12-09T01:00:00Z',
            fileCount: 42,
          ),
        ],
        allowEditBuiltinSkills: false,
      );
      const sampleWorld = WorldMeta(
        id: 'sanguo-bundled',
        title: '三国演义',
        subtitle: '东汉末年',
        sourceType: 'bundled',
        createdAt: '2026-12-08T00:00:00Z',
        updatedAt: '2026-12-08T12:00:00Z',
        activeSaveId: 'main',
        currentFloor: 0,
        currentTime: '中平001年04月02日',
        currentLocation: '涿县',
        pendingGrowthCount: 0,
        hasOriginCard: false,
        novelChapterCount: 2,
      );
      const activeWorld = WorldMeta(
        id: 'card-world',
        title: '雾港旧事',
        subtitle: '',
        sourceType: 'imported_card',
        createdAt: '2026-12-08T00:00:00Z',
        updatedAt: '2026-12-08T11:00:00Z',
        activeSaveId: 'main',
        currentFloor: 5,
        currentTime: '雾历002年03月12日',
        currentLocation: '旧码头',
        pendingGrowthCount: 0,
        hasOriginCard: true,
        novelChapterCount: 0,
      );

      await tester.pumpWidget(
        _wrapApp(
          IdeWelcomePage(
            gateway: gw,
            appDataDir: '/tmp/ygg-ui-01-v2-welcome',
            settings: settings,
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            initialWorlds: const <WorldMeta>[sampleWorld, activeWorld],
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('ide-welcome-action-bar')), findsOneWidget);
      expect(find.byKey(const Key('ide-welcome-works-list')), findsOneWidget);
      expect(find.text('我的作品'), findsOneWidget);
      expect(find.text('新建作品'), findsOneWidget);
      expect(find.text('打开目录'), findsOneWidget);
      expect(find.text('导入'), findsOneWidget);
      expect(find.text('一句开世界'), findsNothing);
      expect(find.text('第 0 轮'), findsNothing);
      expect(find.text('第 0 楼'), findsNothing);
      expect(find.text('青岚纪事'), findsOneWidget);
      expect(find.text('三国演义'), findsOneWidget);
      expect(find.text('雾港旧事'), findsOneWidget);
      expect(find.text('42 个文件'), findsOneWidget);
      expect(find.text('2 章'), findsOneWidget);
      expect(find.text('第 5 轮'), findsOneWidget);
      // 桌面欢迎页作品列表不渲染任何来源胶囊
      expect(find.text('本地目录'), findsNothing);
      expect(find.text('示例作品'), findsNothing);
      expect(find.text('快速开局'), findsNothing);
      expect(find.text('角色卡'), findsNothing);
      expect(find.text('世界包'), findsNothing);
      expect(find.byType(YggPill), findsNothing);
      expect(find.text('最近本地作品'), findsNothing);
      expect(find.text('内置体验与应用内世界'), findsNothing);
    });

    testWidgets('新建作品弹窗单表单直出创作字段，默认折叠「高级」支持指定目录初始化', (
      WidgetTester tester,
    ) async {
      tester.view.physicalSize = const Size(1280, 820);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final gw = _WorkbenchTestGateway();

      await tester.pumpWidget(
        _wrapApp(
          IdeWelcomePage(
            gateway: gw,
            appDataDir: '/tmp/ygg-ui-01-v4-newwork',
            settings: defaultAppSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            initialWorlds: const <WorldMeta>[],
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 路径 1：默认单表单直接创建应用内作品（无顶部双模式分段条，「高级」默认折叠）
      await tester.tap(find.byKey(const Key('ide-welcome-new-local-btn')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('new-work-dialog')), findsOneWidget);
      expect(find.byKey(const Key('new-work-mode-segmented')), findsNothing);
      expect(find.byKey(const Key('new-world-title-field')), findsOneWidget);
      expect(find.byKey(const Key('new-world-premise-field')), findsOneWidget);
      expect(find.byKey(const Key('new-local-project-dir')), findsNothing);

      await tester.enterText(
        find.byKey(const Key('new-world-title-field')),
        '潮汐灯塔镇',
      );
      await tester.enterText(
        find.byKey(const Key('new-world-premise-field')),
        '海雾常年不散的群岛港城',
      );
      await tester.tap(find.byKey(const Key('new-world-submit-button')));
      await tester.pumpAndSettle();
      expect(gw.recordedActions, contains('create_quick:潮汐灯塔镇:海雾常年不散的群岛港城'));

      // 路径 2：展开「高级」填写指定目录，连同创作字段一并初始化本地目录
      await tester.pumpWidget(
        KeyedSubtree(
          key: const ValueKey<String>('v4-newwork-advanced-dir'),
          child: _wrapApp(
            IdeWelcomePage(
              gateway: gw,
              appDataDir: '/tmp/ygg-ui-01-v4-newwork-2',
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
        find.byKey(const Key('new-local-project-dir')),
        '/tmp/new-local-work',
      );
      await tester.tap(find.byKey(const Key('new-world-submit-button')));
      await tester.pumpAndSettle();
      expect(gw.recordedActions, contains('init_local:/tmp/new-local-work:青岚纪事'));
    });

    testWidgets('v4 收口：事件树同值 ID 隐藏、空窗格按平台区分快捷键、YAML 行号本地化', (
      WidgetTester tester,
    ) async {
      tester.view.physicalSize = const Size(1280, 820);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      // 1. 事件树详情卡：node.id == node.title 时隐藏重复 ID
      final sameIdTree = IdeWorldTreeModel.fromJson(<String, Object?>{
        'worldlines': const <Object>[],
        'nodes': <Map<String, Object?>>[
          <String, Object?>{
            'id': '雷雹坏屋',
            'title': '雷雹坏屋',
            'summary': '暴雨雷雹损毁屋舍',
            'chainId': '',
            'worldlines': const <String>[],
            'earliest': '中平001年04月01日',
            'latest': '',
            'mainType': '环境',
            'confirmationPolicy': '自动确认',
            'isDynamic': false,
            'reachable': true,
            'defaultBranch': '默认',
            'branches': const <Object>[],
            'participants': const <String>[],
            'locations': const <String>[],
            'tags': const <String>[],
            'file': '世界书/历史/事件/雷雹坏屋/事件.txt',
            'line': 1,
            'column': 0,
            'row': 0,
          },
        ],
        'edges': const <Object>[],
        'maxColumn': 0,
        'maxRow': 0,
      });

      await tester.pumpWidget(
        _wrapApp(
          Scaffold(
            body: IdeWorldTreeCanvas(
              worldTree: sameIdTree,
              onOpenSource: (_, _) {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      // 点击节点展开详情卡：标题与 ID 同值时详情卡内仅展示 1 次「雷雹坏屋」
      await tester.tap(find.byKey(const Key('ide-tree-node-雷雹坏屋')));
      await tester.pumpAndSettle();
      final detailCard = find.byKey(const Key('ide-tree-detail-panel'));
      expect(detailCard, findsOneWidget);
      expect(
        find.descendant(of: detailCard, matching: find.text('雷雹坏屋')),
        findsOneWidget,
      );

      // 2. 空窗格提示：按平台只显示对应快捷键，不混写 ⌘P / Ctrl+P
      final emptyLayout = WorkbenchLayoutState.initial(
        tabs: const <WorkbenchTab>[],
      );
      await tester.pumpWidget(
        MaterialApp(
          theme: YggTheme.light().copyWith(platform: TargetPlatform.macOS),
          locale: const Locale('zh'),
          localizationsDelegates: AppLocalizations.localizationsDelegates,
          supportedLocales: AppLocalizations.supportedLocales,
          home: Scaffold(
            body: WorkbenchPaneTreeView(
              layout: emptyLayout,
              tabTitleBuilder: (t) => t.id,
              tabIconBuilder: (_) => Icons.circle,
              isTabDirty: (_) => false,
              contentBuilder: (_, _, _) => const SizedBox.shrink(),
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
        ),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('⌘P'), findsOneWidget);
      expect(find.textContaining('Ctrl+P'), findsNothing);

      await tester.pumpWidget(
        MaterialApp(
          theme: YggTheme.light().copyWith(platform: TargetPlatform.windows),
          locale: const Locale('zh'),
          localizationsDelegates: AppLocalizations.localizationsDelegates,
          supportedLocales: AppLocalizations.supportedLocales,
          home: Scaffold(
            body: WorkbenchPaneTreeView(
              layout: emptyLayout,
              tabTitleBuilder: (t) => t.id,
              tabIconBuilder: (_) => Icons.circle,
              isTabDirty: (_) => false,
              contentBuilder: (_, _, _) => const SizedBox.shrink(),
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
        ),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('Ctrl+P'), findsOneWidget);
      expect(find.textContaining('⌘P'), findsNothing);

      // 3. YAML 编辑器左下角状态行本地化
      final yamlCtrl = YggYamlTextController(
        text: '事件ID: 桃园结义\n事件标题: 桃园三结义\n',
      );
      final yamlScroll = ScrollController();
      addTearDown(yamlCtrl.dispose);
      addTearDown(yamlScroll.dispose);
      await tester.pumpWidget(
        _wrapApp(
          Scaffold(
            body: IdeYamlEditor(
              filePath: '世界书/历史/事件/桃园结义/事件.txt',
              controller: yamlCtrl,
              scrollController: yamlScroll,
              symbols: const <IdeSymbol>[],
              references: const <IdeReference>[],
              diagnostics: const <IdeDiagnostic>[],
              softWrap: true,
              onChanged: (_) {},
              onSaveShortcut: () {},
              onJumpToSymbol: (_, _) {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('第 1 行 · 共 3 行'), findsOneWidget);
      expect(find.textContaining('Ln 1'), findsNothing);
    });

    testWidgets('世界主树宽窗格统计仅展示节点与因果边，不与缩放控件重复显示百分比', (
      WidgetTester tester,
    ) async {
      tester.view.physicalSize = const Size(1280, 800);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final gw = _WorkbenchTestGateway();
      final visuals = gw.sampleVisuals();

      await tester.pumpWidget(
        _wrapApp(
          Scaffold(
            body: IdeWorldTreeCanvas(
              worldTree: visuals.worldTree,
              onOpenSource: (_, _) {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('1 个事件 · 0 条关联'), findsOneWidget);
      expect(find.textContaining('缩放 '), findsNothing);
    });

    testWidgets('关闭标签页会释放编辑器 ScrollController 且外部轮询具备重入守卫', (
      WidgetTester tester,
    ) async {
      tester.view.physicalSize = const Size(1280, 820);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      const fileA = '世界书/历史/事件/桃园结义/事件.txt';
      const fileB = '世界书/世界概况/世界概况.txt';
      final gw = _PollGuardTestGateway()..pendingPoll = Completer<String>();
      final snap = gw.buildSnapshot();

      await tester.pumpWidget(
        _wrapApp(
          IdeShellPage(
            gateway: gw,
            appDataDir: '/tmp/ygg-shell-leak-poll',
            settings: defaultAppSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            initialSnapshot: snap,
            initialInspection: IdeInspectionResult.empty(),
            initialOpenFiles: const <String>[fileA, fileB],
            initialOpenFile: fileA,
            enableExternalPolling: true,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 捕获 fileA 的 ScrollController，关闭该标签页后确认已被 dispose。
      final editorA = tester.widget<IdeYamlEditor>(
        find.byKey(const ValueKey<String>('yaml-editor-pane-1-$fileA')),
      );
      final ctrlA = editorA.scrollController;
      final closeBtnA = find.byKey(
        ValueKey<String>('wb-tab-close-pane-1-${WorkbenchTab.file(fileA).id}'),
      );
      expect(closeBtnA, findsOneWidget);
      await tester.tap(closeBtnA);
      await tester.pumpAndSettle();
      expect(
        () => ctrlA.addListener(() {}),
        throwsFlutterError,
      );

      // 验证外部轮询在慢 I/O 未返回时不会重入并发调用。
      await tester.pump(const Duration(seconds: 4));
      await tester.pump(const Duration(seconds: 4));
      await tester.pump(const Duration(seconds: 4));
      expect(gw.pollCalls, 1);

      gw.pendingPoll!.complete(
        '{"ok":true,"hasChanges":false,"created":[],"modified":[],"deleted":[],"fingerprints":{},"nodes":[]}',
      );
      await tester.pump();
      gw.pendingPoll = Completer<String>();
      await tester.pump(const Duration(seconds: 4));
      expect(gw.pollCalls, 2);
      gw.pendingPoll!.complete(
        '{"ok":true,"hasChanges":false,"created":[],"modified":[],"deleted":[],"fingerprints":{},"nodes":[]}',
      );
      await tester.pump();
    });
  });
}

class _PollGuardTestGateway extends _WorkbenchTestGateway {
  int pollCalls = 0;
  Completer<String>? pendingPoll;

  @override
  Future<List<WorldMeta>> storageListWorlds(String appDataDir) async =>
      const <WorldMeta>[];

  @override
  Future<String> workspacePollChanges({
    required String rootPath,
    required String knownFingerprintMapJson,
  }) async {
    pollCalls++;
    return pendingPoll!.future;
  }
}
