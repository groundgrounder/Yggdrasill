import 'dart:async';

import 'package:flutter/foundation.dart';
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
import 'package:yggdrasill_client/features/novel/world_workspace_page.dart';
import 'package:yggdrasill_client/l10n/app_localizations.dart';
import 'package:yggdrasill_client/models/ide_models.dart';
import 'package:yggdrasill_client/theme/ygg_controls.dart';
import 'package:yggdrasill_client/theme/ygg_icons.dart';
import 'package:yggdrasill_client/theme/ygg_theme.dart';

import 'ide_gateway_stub_mixin.dart';

class _AgentTestGateway with IdeGatewayStubMixin implements YggEngineGateway {
  _AgentTestGateway();

  final List<String> cancelledRunIds = <String>[];
  final List<String> rolledBackSnapshotIds = <String>[];
  final List<AgentRunRequest> receivedRequests = <AgentRunRequest>[];
  final List<AppSettings> savedSettingsLog = <AppSettings>[];
  int listModelsCalls = 0;
  List<String> stubModels = <String>[
    'claude-3-7-sonnet',
    'deepseek-reasoner',
    'gpt-4o',
  ];
  bool holdStreamOpen = false;
  StreamController<AgentStreamEvent>? activeController;
  List<List<AgentStreamEvent>>? scriptedTurns;

  @override
  Future<List<String>> llmListModels({
    required String endpointUrl,
    required String apiKey,
  }) async {
    listModelsCalls++;
    return List<String>.from(stubModels);
  }

  @override
  Future<void> storageSaveSettings({
    required String appDataDir,
    required AppSettings settings,
  }) async {
    savedSettingsLog.add(settings);
  }

  List<AgentTurnChangeSummary> snapshots = <AgentTurnChangeSummary>[
    const AgentTurnChangeSummary(
      snapshotId: 'snap-hist-1',
      createdAt: '2026-12-09T10:30:00Z',
      userPromptPreview: '补全涿县地点条目并校准时间线',
      files: <AgentFileChange>[
        AgentFileChange(
          path: '世界书/地点/涿县.txt',
          kind: AgentFileChangeKind.modified,
          linesAdded: 6,
          linesRemoved: 1,
        ),
      ],
      rolledBack: false,
    ),
  ];

  @override
  Future<String> workspaceOpenLocal({
    required String appDataDir,
    required String rootPath,
  }) async =>
      '{"rootPath":"/tmp/sample-world","title":"雾港纪事","fileCount":2,"nodes":[],"files":{}}';

  @override
  Future<AgentSkillsCatalog> agentSkillsCatalog() async {
    return const AgentSkillsCatalog(
      schemaVersion: 1,
      tag: 'v0.2.1',
      commit: 'afacdf0',
      bundleSha256: 'abc',
      categories: <AgentSkillCategory>[
        AgentSkillCategory(
          id: 'worldbuilding',
          displayName: '世界构筑',
          description: '分层搭建世界书',
          optional: false,
        ),
        AgentSkillCategory(
          id: 'play',
          displayName: '游玩',
          description: '交互式扮演',
          optional: false,
        ),
        AgentSkillCategory(
          id: 'novel',
          displayName: '写作',
          description: '长篇大纲与写作',
          optional: false,
        ),
        AgentSkillCategory(
          id: 'sillytavern',
          displayName: 'SillyTavern 扩展',
          description: '角色卡打包与迁移',
          optional: true,
        ),
      ],
      skills: <AgentSkillSummary>[
        AgentSkillSummary(
          id: 'ygg-guide',
          category: 'worldbuilding',
          displayName: '世界树·统筹',
          summary: '原始旧简介（含填景与第 4b 层）',
          optional: false,
        ),
        AgentSkillSummary(
          id: 'ygg-scenes',
          category: 'worldbuilding',
          displayName: '世界树·填景',
          summary: '第 4b 层热生长旧简介',
          optional: false,
        ),
        AgentSkillSummary(
          id: 'ygg-play',
          category: 'play',
          displayName: '世界树·游玩',
          summary: '独立记账与无损旧简介',
          optional: false,
        ),
        AgentSkillSummary(
          id: 'ygg-novel',
          category: 'novel',
          displayName: '世界树·写作',
          summary: '试戏与章末记账旧简介',
          optional: false,
        ),
        AgentSkillSummary(
          id: 'ygg-pack',
          category: 'sillytavern',
          displayName: '世界树·打包',
          summary: 'SillyTavern 旧简介',
          optional: true,
        ),
      ],
    );
  }

  @override
  Stream<AgentStreamEvent> agentRunTurn(AgentRunRequest request) {
    receivedRequests.add(request);
    if (scriptedTurns case final turns?) {
      return Stream<AgentStreamEvent>.fromIterable(
        turns[receivedRequests.length - 1],
      );
    }
    final controller = StreamController<AgentStreamEvent>();
    activeController = controller;
    if (holdStreamOpen) {
      Future<void>.microtask(() {
        if (!controller.isClosed) {
          controller.add(
            const AgentStreamEvent.toolCallStarted(
              callId: 'c-hold',
              name: 'ygg_check',
            ),
          );
        }
      });
    } else {
      Future<void>.microtask(() {
        if (controller.isClosed) return;
        controller.add(
          const AgentStreamEvent.skillLoaded(skillId: 'ygg-novel'),
        );
        controller.add(
          const AgentStreamEvent.toolCallStarted(
            callId: 'call-1',
            name: 'write_file',
          ),
        );
        controller.add(
          const AgentStreamEvent.toolCallFinished(
            callId: 'call-1',
            name: 'write_file',
            ok: true,
            outputJson: '{"ok":true,"path":"小说/正文/001-开篇.md"}',
          ),
        );
        controller.add(
          const AgentStreamEvent.assistantDelta(delta: '已为你起草第一章并校验通过。'),
        );
        const turnSummary = AgentTurnChangeSummary(
          snapshotId: 'snap-turn-1',
          createdAt: '2026-12-09T11:00:00Z',
          userPromptPreview: '写第一章',
          files: <AgentFileChange>[
            AgentFileChange(
              path: '小说/正文/001-开篇.md',
              kind: AgentFileChangeKind.created,
              linesAdded: 18,
              linesRemoved: 0,
            ),
          ],
          rolledBack: false,
        );
        snapshots = <AgentTurnChangeSummary>[turnSummary, ...snapshots];
        controller.add(
          const AgentStreamEvent.turnChangesReady(summary: turnSummary),
        );
        controller.add(
          const AgentStreamEvent.done(
            summary: '完成',
            steps: 2,
            stepLimitReached: false,
          ),
        );
        controller.close();
      });
    }
    return controller.stream;
  }

  @override
  Future<bool> agentCancelRun(String runId) async {
    cancelledRunIds.add(runId);
    final ctrl = activeController;
    if (ctrl != null && !ctrl.isClosed) {
      ctrl.add(const AgentStreamEvent.cancelled());
      await ctrl.close();
    }
    return true;
  }

  @override
  Future<List<AgentTurnChangeSummary>> agentListTurnSnapshots({
    required String appDataDir,
    required AgentProjectTarget target,
  }) async => snapshots;

  @override
  Future<AgentRollbackResult> agentRollbackTurn({
    required String appDataDir,
    required AgentProjectTarget target,
    required String snapshotId,
  }) async {
    rolledBackSnapshotIds.add(snapshotId);
    snapshots = snapshots
        .map(
          (s) => s.snapshotId == snapshotId
              ? AgentTurnChangeSummary(
                  snapshotId: s.snapshotId,
                  createdAt: s.createdAt,
                  userPromptPreview: s.userPromptPreview,
                  files: s.files,
                  rolledBack: true,
                )
              : s,
        )
        .toList();
    return AgentRollbackResult(
      snapshotId: snapshotId,
      restoredPaths: const <String>['小说/正文/001-开篇.md'],
      rolledBack: true,
    );
  }

  @override
  Future<String> storageLoadWorldSession({
    required String appDataDir,
    required String worldId,
  }) async =>
      '{"meta":{"id":"$worldId","title":"雾港","subtitle":"","source_type":"sandbox","created_at":"2026-12-09T00:00:00Z","updated_at":"2026-12-09T00:00:00Z","active_save_id":"main","current_floor":0,"current_time":"纪元0001年01月01日","current_location":"灯塔","pending_growth_count":0,"has_origin_card":false,"novel_chapter_count":0},"save":{"save_id":"main","name":"默认存档","session":{"currentFloor":0},"state":{},"floors":[{"floor":0,"timestamp":"2026-12-09T00:00:00Z","input":"","narration":"海雾弥漫。"}],"chat_lines":[],"growth_inbox":[],"updated_at":"2026-12-09T00:00:00Z"},"saves":[]}';

  @override
  Future<String> novelLoadWorkspace({
    required String appDataDir,
    required String worldId,
  }) async =>
      '{"world_id":"$worldId","world_title":"雾港","manifest":{"book_title":"雾港","author_note":"","default_style":"","chapters":[],"updated_at":"2026-12-09T00:00:00Z"},"branches":[],"active_chapter_id":null,"active_content":""}';

  @override
  Future<List<WorldMeta>> storageListWorlds(String appDataDir) async =>
      const <WorldMeta>[];

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

AppSettings _configuredSettings() => const AppSettings(
  themeMode: 'light',
  themePreset: 'gallery',
  fontSize: 16,
  lineHeight: 1.75,
  primaryModel: ModelProfile(
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'test-key',
    model: 'gpt-4o',
    temperature: 0.7,
    maxTokens: 2048,
    reasoningEffort: null,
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

Widget _wrapApp(Widget home, {ThemeMode mode = ThemeMode.light}) {
  return MaterialApp(
    theme: YggTheme.light(),
    darkTheme: YggTheme.dark(),
    themeMode: mode,
    locale: const Locale('zh'),
    localizationsDelegates: const <LocalizationsDelegate<dynamic>>[
      AppLocalizations.delegate,
      GlobalMaterialLocalizations.delegate,
      GlobalWidgetsLocalizations.delegate,
      GlobalCupertinoLocalizations.delegate,
    ],
    supportedLocales: const <Locale>[Locale('zh')],
    home: home,
  );
}

IdeWorkspaceSnapshot _sampleSnapshot() {
  return const IdeWorkspaceSnapshot(
    rootPath: '/tmp/sample-world',
    title: '雾港纪事',
    fileCount: 2,
    nodes: <IdeFileNode>[
      IdeFileNode(
        path: '卡面.yaml',
        name: '卡面.yaml',
        section: '卡面.yaml',
        isDir: false,
        size: 40,
        fingerprint: 'fp1',
      ),
      IdeFileNode(
        path: '小说/正文/001-开篇.md',
        name: '001-开篇.md',
        section: '小说',
        isDir: false,
        size: 80,
        fingerprint: 'fp2',
      ),
    ],
    files: <String, String>{
      '卡面.yaml': '名称: 雾港纪事\n',
      '小说/正文/001-开篇.md': '---\n标题: 开篇\n---\n\n海雾漫过石堤。\n',
    },
    fingerprints: <String, String>{
      '卡面.yaml': 'fp1',
      '小说/正文/001-开篇.md': 'fp2',
    },
    recentProjects: <RecentLocalProject>[],
  );
}

void main() {
  group('Built-in AI Assistant UI (Desktop & Mobile)', () {
    testWidgets('地图工具轮次保留历史摘要和消息交替', (tester) async {
      const done = AgentStreamEvent.done(
        summary: '',
        steps: 2,
        stepLimitReached: false,
      );
      const canvas = AgentStreamEvent.toolCallFinished(
        callId: 'canvas',
        name: 'ygg_map_canvas',
        ok: true,
        outputJson: '{}',
      );
      const tree = AgentStreamEvent.toolCallFinished(
        callId: 'tree',
        name: 'ygg_map_tree',
        ok: true,
        outputJson: '{}',
      );
      final gw = _AgentTestGateway()
        ..scriptedTurns = const [
          [canvas, tree, done],
          [
            AgentStreamEvent.assistantDelta(delta: '已保存。'),
            AgentStreamEvent.turnChangesReady(
              summary: AgentTurnChangeSummary(
                snapshotId: 'map-turn',
                createdAt: '2026-12-20T07:00:00Z',
                userPromptPreview: '继续',
                files: [
                  AgentFileChange(
                    path: '地图/雾港.svg',
                    kind: AgentFileChangeKind.created,
                    linesAdded: 5,
                    linesRemoved: 0,
                  ),
                ],
                rolledBack: false,
              ),
            ),
            done,
          ],
          [AgentStreamEvent.error(message: '模型未返回回复。')],
          [done],
        ];
      await tester.pumpWidget(
        _wrapApp(
          Scaffold(
            body: AgentAssistantPanel(
              gateway: gw,
              appDataDir: '/tmp/app',
              target: const AgentProjectTarget.managedWorld(
                appDataDir: '/tmp/app',
                worldId: 'w-map',
              ),
              settings: _configuredSettings(),
              onOpenSettings: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final input = find.byKey(const Key('agent-prompt-input'));
      for (final prompt in ['绘制一张 SVG 底图', '继续', '核对底图', '继续']) {
        await tester.enterText(input, prompt);
        await tester.tap(find.byKey(const Key('agent-send-button')));
        await tester.pumpAndSettle();
      }

      final history = gw.receivedRequests.last.history;
      expect(history.map((m) => m.role), [
        'user',
        'assistant',
        'user',
        'assistant',
        'user',
        'assistant',
      ]);
      expect(
        history[1].content,
        '[Tools executed: ygg_map_canvas, ygg_map_tree]',
      );
      expect(history[2].content, '继续');
      expect(
        history[3].content,
        '已保存。\n\n[files modified: ${Uri.encodeFull('地图/雾港.svg')}]',
      );
      expect(history[5].content, '[No assistant response.]');
      expect(tester.takeException(), isNull);
    });

    testWidgets('桌面顶栏按钮与 ⌘I 快捷键可收折右侧 AI 助手栏，流式对话 + 工具进度 + 改动卡片 + 撤销闭环', (
      WidgetTester tester,
    ) async {
      tester.view.physicalSize = const Size(1360, 860);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final gw = _AgentTestGateway();
      await tester.pumpWidget(
        _wrapApp(
          IdeShellPage(
            gateway: gw,
            appDataDir: '/tmp/app',
            settings: _configuredSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            initialRootPath: '/tmp/sample-world',
            initialSnapshot: _sampleSnapshot(),
            initialInspection: IdeInspectionResult.empty(),
            enableExternalPolling: false,
            isMacOsOverride: true,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 初始折叠，点击顶栏按钮展开
      expect(find.byKey(const Key('agent-assistant-panel')), findsNothing);
      await tester.tap(find.byKey(const Key('wb-toggle-agent')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('agent-assistant-panel')), findsOneWidget);

      // 打开内置技能只读目录弹窗：验证通俗大白话名称与 0 晦涩历史词
      await tester.tap(find.byKey(const Key('agent-skills-button')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('agent-skills-dialog')), findsOneWidget);
      expect(find.textContaining('版本 v0.2.1'), findsOneWidget);
      expect(find.text('创作引导'), findsOneWidget);
      expect(find.text('事件正文'), findsOneWidget);
      expect(find.text('角色卡导出'), findsOneWidget);
      expect(find.text('角色卡打包'), findsOneWidget);
      expect(find.textContaining('锁版'), findsNothing);
      expect(find.textContaining('填景'), findsNothing);
      expect(find.textContaining('试戏'), findsNothing);
      expect(find.textContaining('记账'), findsNothing);
      expect(find.textContaining('SillyTavern'), findsNothing);
      expect(find.text('ygg-scenes'), findsNothing);
      expect(find.byKey(const Key('agent-skill-item-ygg-play')), findsNothing);
      expect(find.byKey(const Key('agent-skill-item-ygg-novel')), findsOneWidget);
      await tester.tap(find.byKey(const Key('agent-skills-close-btn')));
      await tester.pumpAndSettle();

      // 一体化复合输入框：无多余「模型：」「档位：」前缀，精简占位文案
      expect(find.byKey(const Key('agent-unified-composer')), findsOneWidget);
      expect(find.textContaining('模型：'), findsNothing);
      expect(find.textContaining('档位：'), findsNothing);

      // 内联模型与思考档位下拉切换（自动拉取模型列表 + 切换后直接透传到下轮 agentRunTurn）
      expect(gw.listModelsCalls, greaterThanOrEqualTo(1));
      await tester.tap(find.byKey(const Key('agent-model-dropdown')));
      await tester.pumpAndSettle();
      await tester.tap(
        find.byKey(const Key('agent-model-opt-deepseek-reasoner')),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const Key('agent-effort-dropdown')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('agent-effort-opt-high')));
      await tester.pumpAndSettle();

      expect(gw.savedSettingsLog.last.primaryModel.model, 'deepseek-reasoner');
      expect(gw.savedSettingsLog.last.primaryModel.reasoningEffort, 'high');

      // 发送指令并验证技能加载映射为通俗中文、工具完成、正文回复、透传模型与档位及文件改动卡片
      await tester.enterText(
        find.byKey(const Key('agent-prompt-input')),
        '帮我起草第一章',
      );
      await tester.tap(find.byKey(const Key('agent-send-button')));
      await tester.pumpAndSettle();

      expect(gw.receivedRequests.length, 1);
      expect(gw.receivedRequests.last.primaryModel?.model, 'deepseek-reasoner');
      expect(gw.receivedRequests.last.primaryModel?.reasoningEffort, 'high');
      expect(find.text('已加载技能：写作'), findsOneWidget);
      expect(find.textContaining('ygg-novel'), findsNothing);
      expect(find.textContaining('已为你起草第一章'), findsOneWidget);
      // 已有对话轮次仍不存在冗余「清空对话」按钮；顶栏图标语义归位
      expect(find.byKey(const Key('agent-clear-chat-button')), findsNothing);
      expect(
        tester
            .widget<YggChromeIconButton>(
              find.byKey(const Key('agent-sessions-button')),
            )
            .icon,
        YggIcons.history,
      );
      expect(
        tester
            .widget<YggChromeIconButton>(
              find.byKey(const Key('agent-history-button')),
            )
            .icon,
        YggIcons.diff,
      );

      // 改动卡片默认单行折叠，展开后再折叠
      expect(
        find.byKey(const Key('agent-change-card-snap-turn-1')),
        findsOneWidget,
      );
      expect(
        find.byKey(const Key('agent-rollback-btn-snap-turn-1')),
        findsOneWidget,
      );
      expect(
        find.byKey(const Key('agent-change-file-小说/正文/001-开篇.md')),
        findsNothing,
      );
      await tester.tap(
        find.byKey(const Key('agent-change-toggle-snap-turn-1')),
      );
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('agent-change-file-小说/正文/001-开篇.md')),
        findsOneWidget,
      );
      await tester.tap(
        find.byKey(const Key('agent-change-toggle-snap-turn-1')),
      );
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('agent-change-file-小说/正文/001-开篇.md')),
        findsNothing,
      );

      // 收起态直接点击撤销本轮改动并确认
      await tester.tap(find.byKey(const Key('agent-rollback-btn-snap-turn-1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('agent-rollback-confirm-btn')));
      await tester.pumpAndSettle();

      expect(gw.rolledBackSnapshotIds, contains('snap-turn-1'));
      expect(
        find.byKey(const Key('agent-rollback-btn-snap-turn-1')),
        findsNothing,
      );
      expect(
        find.byKey(const Key('agent-rolled-back-badge-snap-turn-1')),
        findsOneWidget,
      );

      // 打开历史改动面板验证标题图标、默认展开与折叠
      await tester.tap(find.byKey(const Key('agent-history-button')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('agent-history-sheet')), findsOneWidget);
      expect(find.text('补全涿县地点条目并校准时间线'), findsOneWidget);
      expect(
        find.descendant(
          of: find.byKey(const Key('agent-history-sheet')),
          matching: find.byWidgetPredicate(
            (Widget w) => w is Icon && w.icon == YggIcons.history,
          ),
        ),
        findsNothing,
      );
      expect(
        find.descendant(
          of: find.byKey(const Key('agent-history-sheet')),
          matching: find.byWidgetPredicate(
            (Widget w) => w is Icon && w.icon == YggIcons.diff,
          ),
        ),
        findsWidgets,
      );
      expect(
        find.byKey(const Key('agent-change-file-世界书/地点/涿县.txt')),
        findsOneWidget,
      );
      await tester.tap(
        find.byKey(const Key('agent-change-toggle-snap-hist-1')),
      );
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('agent-change-file-世界书/地点/涿县.txt')),
        findsNothing,
      );
      await tester.tap(
        find.byKey(const Key('agent-change-toggle-snap-hist-1')),
      );
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('agent-change-file-世界书/地点/涿县.txt')),
        findsOneWidget,
      );
      Navigator.of(tester.element(find.byKey(const Key('agent-history-sheet')))).pop();
      await tester.pumpAndSettle();

      // ⌘I 快捷键收起助手栏
      await tester.sendKeyDownEvent(LogicalKeyboardKey.metaLeft);
      await tester.sendKeyDownEvent(LogicalKeyboardKey.keyI);
      await tester.sendKeyUpEvent(LogicalKeyboardKey.keyI);
      await tester.sendKeyUpEvent(LogicalKeyboardKey.metaLeft);
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('agent-assistant-panel')), findsNothing);
      expect(tester.takeException(), isNull);
    });

    testWidgets('对话流改动卡片默认折叠，展开后点击文件行触发打开文件', (
      WidgetTester tester,
    ) async {
      tester.view.physicalSize = const Size(480, 720);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final gw = _AgentTestGateway();
      final openedPaths = <String>[];
      await tester.pumpWidget(
        _wrapApp(
          Scaffold(
            body: AgentAssistantPanel(
              gateway: gw,
              appDataDir: '/tmp/app',
              target: const AgentProjectTarget.managedWorld(
                appDataDir: '/tmp/app',
                worldId: 'w-change-card',
              ),
              settings: _configuredSettings(),
              onOpenSettings: () {},
              onOpenFile: openedPaths.add,
              initialTurns: <AgentChatTurn>[
                AgentChatTurn(
                  id: 'turn-card',
                  userPrompt: '写第一章',
                  assistantText: '已完成。',
                  changeSummary: const AgentTurnChangeSummary(
                    snapshotId: 'snap-card',
                    createdAt: '2026-12-09T11:00:00Z',
                    userPromptPreview: '写第一章',
                    files: <AgentFileChange>[
                      AgentFileChange(
                        path: '小说/正文/001-开篇.md',
                        kind: AgentFileChangeKind.created,
                        linesAdded: 18,
                        linesRemoved: 0,
                      ),
                      AgentFileChange(
                        path: '世界书/地点/涿县.txt',
                        kind: AgentFileChangeKind.modified,
                        linesAdded: 6,
                        linesRemoved: 1,
                      ),
                    ],
                    rolledBack: false,
                  ),
                ),
              ],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('agent-clear-chat-button')), findsNothing);
      expect(
        find.byKey(const Key('agent-change-card-snap-card')),
        findsOneWidget,
      );
      expect(
        find.byKey(const Key('agent-rollback-btn-snap-card')),
        findsOneWidget,
      );
      expect(
        find.byKey(const Key('agent-change-file-小说/正文/001-开篇.md')),
        findsNothing,
      );
      expect(
        find.byKey(const Key('agent-change-file-世界书/地点/涿县.txt')),
        findsNothing,
      );
      expect(tester.takeException(), isNull);

      await tester.tap(find.byKey(const Key('agent-change-toggle-snap-card')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('agent-change-file-小说/正文/001-开篇.md')),
        findsOneWidget,
      );
      expect(
        find.byKey(const Key('agent-change-file-世界书/地点/涿县.txt')),
        findsOneWidget,
      );
      await tester.tap(
        find.byKey(const Key('agent-change-file-小说/正文/001-开篇.md')),
      );
      await tester.pumpAndSettle();
      expect(openedPaths, <String>['小说/正文/001-开篇.md']);
      expect(tester.takeException(), isNull);
    });

    testWidgets('停止按钮与组件 dispose 均显式调用 agentCancelRun 防止后台流泄漏', (
      WidgetTester tester,
    ) async {
      final gw = _AgentTestGateway()..holdStreamOpen = true;
      await tester.pumpWidget(
        _wrapApp(
          Scaffold(
            body: AgentAssistantPanel(
              gateway: gw,
              appDataDir: '/tmp/app',
              target: const AgentProjectTarget.managedWorld(
                appDataDir: '/tmp/app',
                worldId: 'w-1',
              ),
              settings: _configuredSettings(),
              onOpenSettings: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 1. 发送后点击停止 -> 显式调用 agentCancelRun
      await tester.enterText(
        find.byKey(const Key('agent-prompt-input')),
        '检查设定',
      );
      await tester.tap(find.byKey(const Key('agent-send-button')));
      await tester.pump();
      expect(find.byKey(const Key('agent-stop-button')), findsOneWidget);
      final firstRunId = gw.receivedRequests.last.runId;
      await tester.tap(find.byKey(const Key('agent-stop-button')));
      await tester.pumpAndSettle();
      expect(gw.cancelledRunIds, contains(firstRunId));

      // 2. 再次启动运行中直接销毁组件 -> dispose 显式调用 agentCancelRun
      await tester.enterText(
        find.byKey(const Key('agent-prompt-input')),
        '再次检查',
      );
      await tester.tap(find.byKey(const Key('agent-send-button')));
      await tester.pump();
      final secondRunId = gw.receivedRequests.last.runId;
      await tester.pumpWidget(const SizedBox.shrink());
      await tester.pump();
      expect(gw.cancelledRunIds, contains(secondRunId));
    });

    testWidgets('480x720 窄屏助手面板与移动端 412x892 顶栏入口零溢出', (
      WidgetTester tester,
    ) async {
      // 480x720 窄分屏验证 AgentAssistantPanel 零溢出
      tester.view.physicalSize = const Size(480, 720);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final gw = _AgentTestGateway();
      await tester.pumpWidget(
        _wrapApp(
          Scaffold(
            body: AgentAssistantPanel(
              gateway: gw,
              appDataDir: '/tmp/app',
              target: const AgentProjectTarget.managedWorld(
                appDataDir: '/tmp/app',
                worldId: 'w-narrow',
              ),
              settings: const AppSettings(
                themeMode: 'light',
                themePreset: 'gallery',
                fontSize: 16,
                lineHeight: 1.75,
                primaryModel: ModelProfile(
                  baseUrl: '',
                  apiKey: '',
                  model: '',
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
              ),
              onOpenSettings: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('agent-model-config-card')), findsOneWidget);
      expect(find.byKey(const Key('agent-quick-start')), findsOneWidget);
      expect(find.text('空间地图'), findsOneWidget);
      expect(
        find.text('查看当前世界书的地点尺度与通道坐标，检查空间连接是否合理。'),
        findsOneWidget,
      );
      expect(
        find.text('根据当前作品的地点坐标，规划并绘制一张静态 SVG 地形底图。'),
        findsOneWidget,
      );
      expect(find.textContaining('查看当前扮演进度'), findsNothing);
      expect(find.textContaining('整理最近的扮演记录'), findsNothing);
      expect(tester.takeException(), isNull);

      // 移动端 412x892 WorldWorkspacePage 顶栏 AI 助手按钮可呼出全屏助手页且零溢出
      tester.view.physicalSize = const Size(412, 892);
      await tester.pumpWidget(
        _wrapApp(
          WorldWorkspacePage(
            gateway: gw,
            appDataDir: '/tmp/app',
            worldId: 'w-mobile',
            settings: _configuredSettings(),
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('play-open-agent-button')), findsOneWidget);
      await tester.tap(find.byKey(const Key('play-open-agent-button')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('agent-mobile-assistant-page')), findsOneWidget);
      expect(find.byKey(const Key('agent-clear-chat-button')), findsNothing);
      expect(
        (tester
                    .widget<IconButton>(
                      find.byKey(const Key('agent-mobile-sessions-btn')),
                    )
                    .icon
                as Icon)
            .icon,
        YggIcons.history,
      );
      expect(
        (tester
                    .widget<IconButton>(
                      find.byKey(const Key('agent-mobile-history-btn')),
                    )
                    .icon
                as Icon)
            .icon,
        YggIcons.diff,
      );
      expect(tester.takeException(), isNull);
    });

    testWidgets('对话区不再嵌套 SelectableText，鼠标悬停助手正文滚轮直接驱动外层滚动', (
      WidgetTester tester,
    ) async {
      tester.view.physicalSize = const Size(800, 600);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final longReply = List<String>.generate(
        60,
        (int i) =>
            '第 ${i + 1} 段：海雾漫过石堤，灯塔的光束掠过潮面，记录着长夜里的每一次回声。',
      ).join('\n');

      final gw = _AgentTestGateway();
      await tester.pumpWidget(
        _wrapApp(
          Scaffold(
            body: AgentAssistantPanel(
              gateway: gw,
              appDataDir: '/tmp/app',
              target: const AgentProjectTarget.managedWorld(
                appDataDir: '/tmp/app',
                worldId: 'w-wheel',
              ),
              settings: _configuredSettings(),
              onOpenSettings: () {},
              initialTurns: <AgentChatTurn>[
                AgentChatTurn(
                  id: 'turn-long',
                  userPrompt: '生成长回复',
                  assistantText: longReply,
                ),
              ],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final scrollViewFinder = find.byKey(
        const Key('agent-chat-scroll-view'),
      );
      expect(scrollViewFinder, findsOneWidget);
      expect(
        find.descendant(
          of: scrollViewFinder,
          matching: find.byType(SelectableText),
        ),
        findsNothing,
      );
      final scrollView = tester.widget<SingleChildScrollView>(
        scrollViewFinder,
      );
      final controller = scrollView.controller!;
      expect(controller.offset, 0);
      expect(controller.position.maxScrollExtent, greaterThan(200));

      final pointer = TestPointer(1, PointerDeviceKind.mouse);
      final hoverPosition = tester.getCenter(scrollViewFinder);
      await tester.sendEventToBinding(pointer.hover(hoverPosition));
      await tester.pump();
      await tester.sendEventToBinding(pointer.scroll(const Offset(0, 240)));
      await tester.pump();
      expect(controller.offset, greaterThan(0));
      expect(tester.takeException(), isNull);
    });

    testWidgets('流式分片默认贴底跟随，用户上滚不被强拽回底，滚回底部或新消息恢复跟随', (
      WidgetTester tester,
    ) async {
      tester.view.physicalSize = const Size(800, 600);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final gw = _AgentTestGateway()..holdStreamOpen = true;
      await tester.pumpWidget(
        _wrapApp(
          Scaffold(
            body: AgentAssistantPanel(
              gateway: gw,
              appDataDir: '/tmp/app',
              target: const AgentProjectTarget.managedWorld(
                appDataDir: '/tmp/app',
                worldId: 'w-stream',
              ),
              settings: _configuredSettings(),
              onOpenSettings: () {},
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.enterText(find.byKey(const Key('agent-prompt-input')), '写长文');
      await tester.tap(find.byKey(const Key('agent-send-button')));
      await tester.pump();

      final controller = tester
          .widget<SingleChildScrollView>(
            find.byKey(const Key('agent-chat-scroll-view')),
          )
          .controller!;
      final stream = gw.activeController!;

      Future<void> emit(AgentStreamEvent event) async {
        stream.add(event);
        await tester.pump();
        await tester.pump();
      }

      await emit(const AgentStreamEvent.thoughtDelta(delta: '思考：先梳理线索。'));
      for (int i = 0; i < 24; i++) {
        await emit(
          AgentStreamEvent.assistantDelta(
            delta: '第 $i 段：海雾漫过石堤，灯塔的光束掠过潮面，记录着长夜里的每一次回声。\n',
          ),
        );
      }
      expect(controller.position.maxScrollExtent, greaterThan(200));
      expect(
        controller.offset,
        closeTo(controller.position.maxScrollExtent, 0.01),
      );

      final pointer = TestPointer(2, PointerDeviceKind.mouse);
      final hoverPosition = tester.getCenter(
        find.byKey(const Key('agent-chat-scroll-view')),
      );
      await tester.sendEventToBinding(pointer.hover(hoverPosition));
      await tester.pump();
      await tester.sendEventToBinding(pointer.scroll(const Offset(0, -180)));
      await tester.pump();
      final heldOffset = controller.offset;
      expect(
        controller.position.maxScrollExtent - heldOffset,
        greaterThan(36.0),
      );

      final heldMax = controller.position.maxScrollExtent;
      for (int i = 24; i < 32; i++) {
        await emit(
          AgentStreamEvent.assistantDelta(
            delta: '第 $i 段：海雾漫过石堤，灯塔的光束掠过潮面，记录着长夜里的每一次回声。\n',
          ),
        );
      }
      expect(controller.position.maxScrollExtent, greaterThan(heldMax));
      expect(controller.offset, closeTo(heldOffset, 0.01));

      await tester.sendEventToBinding(pointer.scroll(const Offset(0, 4000)));
      await tester.pump();
      expect(
        controller.position.maxScrollExtent - controller.offset,
        lessThanOrEqualTo(0.01),
      );
      await emit(const AgentStreamEvent.assistantDelta(delta: '滚回底部后的新分片。\n'));
      expect(
        controller.offset,
        closeTo(controller.position.maxScrollExtent, 0.01),
      );

      await tester.sendEventToBinding(pointer.scroll(const Offset(0, -220)));
      await tester.pump();
      expect(
        controller.position.maxScrollExtent - controller.offset,
        greaterThan(36.0),
      );
      await emit(
        const AgentStreamEvent.done(
          summary: '',
          steps: 1,
          stepLimitReached: false,
        ),
      );
      await stream.close();
      await tester.pump();

      await tester.enterText(find.byKey(const Key('agent-prompt-input')), '继续写');
      await tester.tap(find.byKey(const Key('agent-send-button')));
      await tester.pump();
      await tester.pump();
      expect(controller.position.maxScrollExtent, greaterThan(200));
      expect(
        controller.offset,
        closeTo(controller.position.maxScrollExtent, 0.01),
      );
      expect(tester.takeException(), isNull);
    });

    testWidgets(
      'macOS 下跨行选区支持 ⌘C、原生编辑菜单复制、右键保留多词选区与整段复制按钮',
      (WidgetTester tester) async {
        final prevPlatform = debugDefaultTargetPlatformOverride;
        debugDefaultTargetPlatformOverride = TargetPlatform.macOS;
        addTearDown(() => debugDefaultTargetPlatformOverride = prevPlatform);

        tester.view.physicalSize = const Size(1360, 860);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(tester.view.reset);

        String? clipboardText;
        tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
          SystemChannels.platform,
          (MethodCall call) async {
            if (call.method == 'Clipboard.setData') {
              final args = call.arguments as Map<dynamic, dynamic>;
              clipboardText = args['text'] as String?;
            }
            return null;
          },
        );
        addTearDown(() {
          tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(
            SystemChannels.platform,
            null,
          );
        });

        try {
          const fullReply =
              'Alpha beta gamma delta with `inline_token` marker.\n\n'
              'Second line confirms copy behavior across blocks.';
          final gw = _AgentTestGateway();
          await tester.pumpWidget(
            MaterialApp(
              theme: YggTheme.light(platform: TargetPlatform.macOS),
              darkTheme: YggTheme.dark(platform: TargetPlatform.macOS),
              themeMode: ThemeMode.light,
              locale: const Locale('zh'),
              localizationsDelegates: const <LocalizationsDelegate<dynamic>>[
                AppLocalizations.delegate,
                GlobalMaterialLocalizations.delegate,
                GlobalWidgetsLocalizations.delegate,
                GlobalCupertinoLocalizations.delegate,
              ],
              supportedLocales: const <Locale>[Locale('zh')],
              home: IdeShellPage(
                gateway: gw,
                appDataDir: '/tmp/app',
                settings: _configuredSettings(),
                onSettingsUpdated: (_) {},
                themeMode: ThemeMode.light,
                onToggleTheme: () {},
                initialRootPath: '/tmp/sample-world',
                initialSnapshot: _sampleSnapshot(),
                initialInspection: IdeInspectionResult.empty(),
                enableExternalPolling: false,
                isMacOsOverride: true,
                initialAgentExpanded: true,
                initialAgentTurns: <AgentChatTurn>[
                  AgentChatTurn(
                    id: 'turn-select-1',
                    userPrompt: '验证复制',
                    assistantText: fullReply,
                    steps: 2,
                  ),
                ],
              ),
            ),
          );
          await tester.pumpAndSettle();

          final agentPanel = find.byKey(const Key('agent-assistant-panel'));
          final firstLine = find.descendant(
            of: agentPanel,
            matching: find.textContaining('Alpha beta gamma'),
          );
          final secondLine = find.descendant(
            of: agentPanel,
            matching: find.textContaining('Second line confirms'),
          );
          expect(firstLine, findsOneWidget);
          expect(secondLine, findsOneWidget);

          final startPos = tester.getRect(firstLine).topLeft + const Offset(2, 8);
          final endPos =
              tester.getRect(secondLine).bottomRight - const Offset(2, 4);

          final drag = await tester.startGesture(
            startPos,
            kind: PointerDeviceKind.mouse,
          );
          await tester.pump();
          await drag.moveTo(endPos);
          await tester.pump();
          await drag.up();
          await tester.pumpAndSettle();

          List<RenderParagraph> selectedParagraphs() => find
              .descendant(of: agentPanel, matching: find.byType(RichText))
              .evaluate()
              .map((Element e) => e.renderObject)
              .whereType<RenderParagraph>()
              .where((RenderParagraph p) => p.selections.isNotEmpty)
              .toList();

          expect(selectedParagraphs().length, greaterThanOrEqualTo(2));

          // 1. ⌘C 复制完整跨行选区
          await tester.sendKeyDownEvent(LogicalKeyboardKey.metaLeft);
          await tester.sendKeyDownEvent(LogicalKeyboardKey.keyC);
          await tester.sendKeyUpEvent(LogicalKeyboardKey.keyC);
          await tester.sendKeyUpEvent(LogicalKeyboardKey.metaLeft);
          await tester.pump();
          expect(clipboardText, contains('Alpha beta gamma'));
          expect(clipboardText, contains('Second line confirms'));

          // 2. 直接触发原生 PlatformMenuBar「编辑 → 复制」菜单项回调
          clipboardText = null;
          final menuBar = tester.widget<PlatformMenuBar>(
            find.byType(PlatformMenuBar),
          );
          final editMenu = menuBar.menus
              .whereType<PlatformMenu>()
              .firstWhere((PlatformMenu m) => m.label == '编辑');
          PlatformMenuItem? copyMenuItem;
          for (final entry in editMenu.menus) {
            if (entry is PlatformMenuItemGroup) {
              for (final member in entry.members) {
                if (member.label == '复制') {
                  copyMenuItem = member;
                }
              }
            } else if (entry.label == '复制') {
              copyMenuItem = entry;
            }
          }
          expect(copyMenuItem, isNotNull);
          expect(copyMenuItem!.onSelected, isNotNull);
          copyMenuItem.onSelected!();
          await tester.pump();
          expect(clipboardText, contains('Alpha beta gamma'));
          expect(clipboardText, contains('Second line confirms'));

          // 3. macOS 右键不重置多词选区，并通过弹出菜单复制完整选区
          final selectedBeforeRightClick = selectedParagraphs();
          expect(selectedBeforeRightClick.length, greaterThanOrEqualTo(2));
          final rightClickPos =
              tester.getRect(firstLine).topLeft + const Offset(24, 8);
          await tester.tapAt(rightClickPos, buttons: kSecondaryMouseButton);
          await tester.pumpAndSettle();

          expect(selectedParagraphs().length, greaterThanOrEqualTo(2));
          expect(
            find.byKey(const Key('agent-selection-menu-copy')),
            findsOneWidget,
          );
          clipboardText = null;
          await tester.tap(find.byKey(const Key('agent-selection-menu-copy')));
          await tester.pumpAndSettle();
          expect(clipboardText, contains('Alpha beta gamma'));
          expect(clipboardText, contains('Second line confirms'));

          // 4. 点击完成态回复底部「复制回复」按钮写入整段原文并切换图标状态
          clipboardText = null;
          final copyTurnBtn = find.byKey(
            const Key('agent-copy-turn-turn-select-1'),
          );
          expect(copyTurnBtn, findsOneWidget);
          expect(
            find.descendant(
              of: copyTurnBtn,
              matching: find.byIcon(YggIcons.copy),
            ),
            findsOneWidget,
          );
          await tester.tap(copyTurnBtn);
          await tester.pump();
          expect(clipboardText, fullReply);
          expect(
            find.descendant(
              of: copyTurnBtn,
              matching: find.byIcon(YggIcons.check),
            ),
            findsOneWidget,
          );
          await tester.pump(const Duration(milliseconds: 1700));
          expect(
            find.descendant(
              of: copyTurnBtn,
              matching: find.byIcon(YggIcons.copy),
            ),
            findsOneWidget,
          );
          expect(tester.takeException(), isNull);
        } finally {
          debugDefaultTargetPlatformOverride = prevPlatform;
        }
      },
    );

    testWidgets(
      '移动端 AI 助手订阅 YggSettingsScope 后实时同步更新后的 API 模型配置',
      (WidgetTester tester) async {
        final gw = _AgentTestGateway();
        final initialSettings = _configuredSettings();
        final settingsNotifier = ValueNotifier<AppSettings>(initialSettings);
        addTearDown(settingsNotifier.dispose);

        await tester.pumpWidget(
          YggSettingsScope(
            notifier: settingsNotifier,
            child: _wrapApp(
              AgentMobileAssistantPage(
                gateway: gw,
                appDataDir: '/tmp/app',
                worldId: 'w-mobile-sync',
                settings: initialSettings,
                onOpenSettings: () {},
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        final updatedSettings = AppSettings(
          themeMode: initialSettings.themeMode,
          themePreset: initialSettings.themePreset,
          fontSize: initialSettings.fontSize,
          lineHeight: initialSettings.lineHeight,
          primaryModel: const ModelProfile(
            baseUrl: 'https://updated.example.com/v1',
            apiKey: 'updated-key',
            model: 'deepseek-reasoner',
            temperature: 0.5,
            maxTokens: 4096,
            reasoningEffort: 'high',
            availableModels: <String>[],
          ),
          separateBookkeeper: initialSettings.separateBookkeeper,
          bookkeeperModel: initialSettings.bookkeeperModel,
          bookkeeperResponseMode: initialSettings.bookkeeperResponseMode,
          recentLocalProjects: initialSettings.recentLocalProjects,
          allowEditBuiltinSkills: initialSettings.allowEditBuiltinSkills,
        );
        settingsNotifier.value = updatedSettings;
        await tester.pumpAndSettle();

        await tester.enterText(
          find.byKey(const Key('agent-prompt-input')),
          '用新模型回答',
        );
        await tester.tap(find.byKey(const Key('agent-send-button')));
        await tester.pumpAndSettle();

        expect(gw.receivedRequests, hasLength(1));
        expect(
          gw.receivedRequests.last.primaryModel?.model,
          'deepseek-reasoner',
        );
        expect(
          gw.receivedRequests.last.primaryModel?.baseUrl,
          'https://updated.example.com/v1',
        );
        expect(tester.takeException(), isNull);
      },
    );
  });
}
