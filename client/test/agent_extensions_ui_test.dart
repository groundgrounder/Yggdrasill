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
import 'package:yggdrasill_client/features/agent/agent_skills_sheet.dart';
import 'package:yggdrasill_client/features/ide/ide_shell_page.dart';
import 'package:yggdrasill_client/l10n/app_localizations.dart';
import 'package:yggdrasill_client/models/ide_models.dart';
import 'package:yggdrasill_client/models/sync_models.dart';
import 'package:yggdrasill_client/theme/ygg_icons.dart';
import 'package:yggdrasill_client/theme/ygg_theme.dart';
import 'package:yggdrasill_client/theme/ygg_tokens.dart';

import 'ide_gateway_stub_mixin.dart';

const _captureKey = Key('agent-ext-screen-capture');

class _MutableSkillEntry {
  _MutableSkillEntry({
    required this.id,
    required this.source,
    required this.category,
    required this.displayName,
    required this.summary,
    this.optional = false,
    this.overridden = false,
    this.officialUpdated = false,
    Map<String, String>? files,
    Map<String, String>? officialFiles,
  }) : files = files ?? <String, String>{},
       officialFiles = officialFiles ?? <String, String>{};

  final String id;
  final String source; // builtin | custom
  final String category;
  String displayName;
  String summary;
  final bool optional;
  bool overridden;
  bool officialUpdated;
  final Map<String, String> files;
  final Map<String, String> officialFiles;

  List<String> get referencePaths =>
      files.keys.where((k) => k != 'SKILL.md').toList()..sort();
}

class _AgentExtTestGateway
    with IdeGatewayStubMixin
    implements YggEngineGateway, WebDavGateway {
  _AgentExtTestGateway({bool allowEditBuiltinSkills = false}) {
    settings = _makeSettings(allowEditBuiltinSkills: allowEditBuiltinSkills);
    _seedDefaultSkills();
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);

  late AppSettings settings;
  WebDavConfig syncConfig = const WebDavConfig(
    enabled: true,
    endpointUrl: 'https://dav.example.test/author',
    username: 'writer',
    password: 'sample-password',
    passphrase: 'sample-passphrase',
  );
  bool cloudAllowEditAfterSync = true;
  final List<AppSettings> savedSettings = <AppSettings>[];
  final Map<String, _MutableSkillEntry> skills =
      <String, _MutableSkillEntry>{};

  String globalInstructions =
      '# 全局写作偏好\n\n- 保持克制古雅的白描笔法，避免现代网络用语。\n- 修改世界书前先核对时间线与角色在场状态。\n';
  String projectInstructions =
      '# 本作约束（三国演义）\n\n- 人物称谓遵循汉末礼制：刘备称玄德，关羽称云长。\n- 严禁在黄巾起义前剧透官渡、赤壁等后世战事。\n';

  final List<String> savedInstructionScopes = <String>[];
  final List<String> savedCustomSkillCalls = <String>[];
  final List<String> deletedCustomSkills = <String>[];
  final List<String> deletedCustomRefs = <String>[];
  final List<String> savedBuiltinOverrides = <String>[];
  final List<String> resetBuiltinOverrides = <String>[];
  final List<String> importedNames = <String>[];
  bool failImportOnceAlreadyExists = false;

  // IDE files including root AGENTS.md
  final Map<String, String> ideFiles = <String, String>{
    '卡面.yaml': '卡ID: yggdrasill.sanguo\n卡版本: 1.0.0\n名称: 三国演义\n描述: 东汉末年。\n',
    'AGENTS.md': '# 本作助手指令\n\n保持史实考据与汉末语境。\n',
    '世界书/历史/事件/桃园结义/事件.txt':
        '事件ID: 桃园结义\n事件标题: 桃园三结义\n事件概要: 涿县桃园结义。\n主类型: 关系\n确认策略: 条件确认\n核心参与者:\n  - 刘备\n默认分支: 结义\n',
  };

  static AppSettings _makeSettings({required bool allowEditBuiltinSkills}) =>
      AppSettings(
        themeMode: 'light',
        themePreset: 'gallery',
        fontSize: 16,
        lineHeight: 1.75,
        primaryModel: defaultAppSettings().primaryModel,
        separateBookkeeper: false,
        bookkeeperModel: defaultAppSettings().bookkeeperModel,
        bookkeeperResponseMode: 'prompt_json',
        recentLocalProjects: const <RecentLocalProject>[],
        allowEditBuiltinSkills: allowEditBuiltinSkills,
      );

  void _seedDefaultSkills() {
    skills['voice-rhythm'] = _MutableSkillEntry(
      id: 'voice-rhythm',
      source: 'custom',
      category: 'custom',
      displayName: '章回节奏指南',
      summary: '控制章末悬念、短句收束与对话留白。',
      files: <String, String>{
        'SKILL.md':
            '---\nname: 章回节奏指南\ndescription: 控制章末悬念、短句收束与对话留白。\n---\n\n# 章回节奏指南\n\n- 每回结尾保留一个未解悬念。\n',
        'references/dialogue.md': '# 对话留白\n\n少用解释性副词，多用动作替代心理独白。\n',
      },
    );
    skills['ygg-guide'] = _MutableSkillEntry(
      id: 'ygg-guide',
      source: 'builtin',
      category: 'worldbuilding',
      displayName: '总控统筹',
      summary: '统筹分层搭建世界书。',
      officialFiles: <String, String>{
        'SKILL.md': '# ygg-guide 官方版\n\n统筹世界树构筑与校验流程。\n',
      },
      files: <String, String>{
        'SKILL.md': '# ygg-guide 官方版\n\n统筹世界树构筑与校验流程。\n',
      },
    );
    skills['ygg-novel'] = _MutableSkillEntry(
      id: 'ygg-novel',
      source: 'builtin',
      category: 'novel',
      displayName: '小说写作',
      summary: '长篇大纲、章前上下文与章末整理。',
      overridden: true,
      officialUpdated: false,
      officialFiles: <String, String>{
        'SKILL.md': '# ygg-novel 官方版\n\n标准小说写作工作流与大纲规范。\n',
      },
      files: <String, String>{
        'SKILL.md': '# ygg-novel 自定义覆写版\n\n按章回体组织段落，注重人物动作白描。\n',
      },
    );
    skills['ygg-play'] = _MutableSkillEntry(
      id: 'ygg-play',
      source: 'builtin',
      category: 'play',
      displayName: '扮演游玩',
      summary: '交互式叙事推进与回合整理。',
      overridden: true,
      officialUpdated: true,
      officialFiles: <String, String>{
        'SKILL.md': '# ygg-play 官方新版 v0.2.1\n\n新增多分支线索回收说明。\n',
      },
      files: <String, String>{
        'SKILL.md': '# ygg-play 旧覆写版\n\n基于旧版官方说明定制的扮演节奏。\n',
      },
    );
    skills['ygg-pack'] = _MutableSkillEntry(
      id: 'ygg-pack',
      source: 'builtin',
      category: 'sillytavern',
      displayName: '角色卡打包',
      summary: '导出兼容角色卡。',
      optional: true,
      overridden: true,
      officialUpdated: true,
      officialFiles: <String, String>{
        'SKILL.md': '# ygg-pack 官方新版 v0.3.3\n\n新增打包校验说明。\n',
      },
      files: <String, String>{
        'SKILL.md': '# ygg-pack 旧覆写版\n\n基于旧版官方说明定制的打包检查项。\n',
      },
    );
  }

  @override
  Future<List<WorldMeta>> storageInitWorkspace({
    required String appDataDir,
    Uint8List? bundledSanguoZip,
  }) async => const <WorldMeta>[];

  @override
  Future<AppSettings> storageLoadSettings(String appDataDir) async => settings;

  @override
  Future<void> storageSaveSettings({
    required String appDataDir,
    required AppSettings settings,
  }) async {
    this.settings = settings;
    savedSettings.add(settings);
  }

  @override
  Future<WebDavConfig> syncLoadConfig(String appDataDir) async => syncConfig;

  @override
  Future<void> syncSaveConfig(String appDataDir, WebDavConfig config) async {
    syncConfig = config;
  }

  @override
  Future<void> syncTestConnection(String appDataDir) async {}

  @override
  Future<SyncRunReport> syncRun(
    String appDataDir, {
    bool forceUnlock = false,
    void Function(SyncProgress progress)? onProgress,
  }) async {
    settings = _makeSettings(allowEditBuiltinSkills: cloudAllowEditAfterSync);
    return const SyncRunReport(
      uploaded: 0,
      downloaded: 1,
      deleted: 0,
      conflicts: <SyncConflict>[],
      settingsSynced: true,
      syncedWorks: 0,
      completedAt: '2026-12-13T05:00:00Z',
      summary: 'completed',
    );
  }

  @override
  Future<bool> syncCancel(String appDataDir) async => false;

  @override
  Future<String> syncBackupWork(
    String appDataDir, {
    String? workId,
    String? localRoot,
  }) async => 'backup.zip';

  @override
  Future<List<CloudBackup>> syncListBackups(String appDataDir) async =>
      const <CloudBackup>[];

  @override
  Future<WorldMeta> syncRestoreBackup(String appDataDir, String name) async =>
      throw UnimplementedError();

  @override
  Future<String> agentExtensionsOverview({required String appDataDir}) async {
    final allow = settings.allowEditBuiltinSkills;
    final list = skills.values
        .where((s) => s.id != 'ygg-play')
        .map((s) {
      final isBuiltin = s.source == 'builtin';
      return <String, Object?>{
        'id': s.id,
        'source': s.source,
        'category': s.category,
        'display_name': s.displayName,
        'summary': s.summary,
        'optional': s.optional,
        'references': s.referencePaths,
        'overridden': isBuiltin ? s.overridden : false,
        'override_active': isBuiltin ? (s.overridden && allow) : false,
        'official_updated': isBuiltin ? (s.overridden && s.officialUpdated) : false,
      };
    }).toList();
    return jsonEncode(<String, Object?>{
      'tag': 'v0.2.1',
      'allow_edit_builtin_skills': allow,
      'categories': <Map<String, Object?>>[
        <String, Object?>{
          'id': 'custom',
          'display_name': '自定义技能',
          'description': '按个人偏好新建或导入的写作与世界构建指南。',
          'optional': false,
        },
        <String, Object?>{
          'id': 'worldbuilding',
          'display_name': '世界构筑',
          'description': '分层搭建世界书',
          'optional': false,
        },
        <String, Object?>{
          'id': 'novel',
          'display_name': '写作',
          'description': '长篇大纲与写作',
          'optional': false,
        },
        <String, Object?>{
          'id': 'sillytavern',
          'display_name': '角色卡导出',
          'description': '角色卡打包与迁移',
          'optional': true,
        },
      ],
      'skills': list,
    });
  }

  @override
  Future<String> agentReadSkillFile({
    required String appDataDir,
    required String skillId,
    String? referencePath,
    bool officialOnly = false,
  }) async {
    final entry = skills[skillId]!;
    final rel = referencePath ?? 'SKILL.md';
    final isBuiltin = entry.source == 'builtin';
    final allow = settings.allowEditBuiltinSkills;
    final useOfficial = isBuiltin && (officialOnly || !allow || !entry.overridden);
    final content = useOfficial
        ? (entry.officialFiles[rel] ?? entry.files[rel] ?? '')
        : (entry.files[rel] ?? entry.officialFiles[rel] ?? '');
    return jsonEncode(<String, Object?>{
      'skill_id': skillId,
      'source': entry.source,
      'path': rel,
      'content': content,
      'references': entry.referencePaths,
      'overridden': isBuiltin ? entry.overridden : false,
      'override_active': isBuiltin ? (entry.overridden && allow) : false,
      'official_updated': isBuiltin ? (entry.overridden && entry.officialUpdated) : false,
      'official_only': officialOnly,
      'allow_edit_builtin_skills': allow,
      'readonly': isBuiltin ? (!allow || officialOnly) : false,
    });
  }

  @override
  Future<String> agentSaveCustomSkillFile({
    required String appDataDir,
    required String skillId,
    required String relPath,
    required String content,
  }) async {
    savedCustomSkillCalls.add('$skillId:$relPath');
    final entry = skills.putIfAbsent(
      skillId,
      () => _MutableSkillEntry(
        id: skillId,
        source: 'custom',
        category: 'custom',
        displayName: skillId,
        summary: '自定义技能摘要',
      ),
    );
    entry.files[relPath] = content;
    if (relPath == 'SKILL.md') {
      final match = RegExp(r'^name:\s*(.+)$', multiLine: true).firstMatch(content);
      if (match != null) {
        entry.displayName = match.group(1)!.trim();
      }
    }
    return jsonEncode(<String, Object?>{'ok': true, 'skill_id': skillId, 'path': relPath});
  }

  @override
  Future<void> agentDeleteCustomSkill({
    required String appDataDir,
    required String skillId,
  }) async {
    deletedCustomSkills.add(skillId);
    skills.remove(skillId);
  }

  @override
  Future<void> agentDeleteCustomSkillReference({
    required String appDataDir,
    required String skillId,
    required String referencePath,
  }) async {
    deletedCustomRefs.add('$skillId:$referencePath');
    skills[skillId]?.files.remove(referencePath);
  }

  @override
  Future<String> agentImportCustomSkill({
    required String appDataDir,
    String? sourcePath,
    String? fileName,
    Uint8List? bytes,
    String? skillIdOverride,
    bool overwrite = false,
  }) async {
    if (failImportOnceAlreadyExists && !overwrite) {
      failImportOnceAlreadyExists = false;
      throw StateError('skill_already_exists: 自定义技能 imported-lore 已存在');
    }
    final name = fileName ?? sourcePath ?? 'imported';
    importedNames.add('$name:overwrite=$overwrite');
    skills['imported-lore'] = _MutableSkillEntry(
      id: 'imported-lore',
      source: 'custom',
      category: 'custom',
      displayName: '考据校对助手',
      summary: '核对年号、官职与地名沿革。',
      files: <String, String>{
        'SKILL.md': '---\nname: 考据校对助手\ndescription: 核对年号、官职与地名沿革。\n---\n\n# 考据校对\n',
      },
    );
    return jsonEncode(<String, Object?>{
      'skill_id': 'imported-lore',
      'display_name': '考据校对助手',
      'file_count': 1,
      'skipped_files': <String>['.DS_Store'],
    });
  }

  @override
  Future<String> agentSaveBuiltinOverrideFile({
    required String appDataDir,
    required String skillId,
    required String relPath,
    required String content,
  }) async {
    if (!settings.allowEditBuiltinSkills) {
      throw StateError('未开启允许编辑内置技能');
    }
    savedBuiltinOverrides.add('$skillId:$relPath');
    final entry = skills[skillId]!;
    entry.overridden = true;
    entry.officialUpdated = false;
    entry.files[relPath] = content;
    return jsonEncode(<String, Object?>{'ok': true});
  }

  @override
  Future<void> agentResetBuiltinOverride({
    required String appDataDir,
    required String skillId,
  }) async {
    resetBuiltinOverrides.add(skillId);
    final entry = skills[skillId]!;
    entry.overridden = false;
    entry.officialUpdated = false;
    entry.files
      ..clear()
      ..addAll(entry.officialFiles);
  }

  @override
  Future<String> agentLoadInstructions({
    required String appDataDir,
    AgentProjectTarget? target,
  }) async {
    return jsonEncode(<String, Object?>{
      'global_content': globalInstructions,
      'global_bytes': utf8.encode(globalInstructions).length,
      'project_content': target != null ? projectInstructions : null,
      'project_bytes': target != null ? utf8.encode(projectInstructions).length : 0,
      'max_prompt_bytes': 16 * 1024,
    });
  }

  @override
  Future<String> agentSaveInstructions({
    required String appDataDir,
    required String scope,
    AgentProjectTarget? target,
    required String content,
  }) async {
    savedInstructionScopes.add(scope);
    if (scope == 'global') {
      globalInstructions = content;
    } else {
      projectInstructions = content;
    }
    return jsonEncode(<String, Object?>{
      'ok': true,
      'scope': scope,
      'bytes': utf8.encode(content).length,
    });
  }

  @override
  Future<String> workspaceOpenLocal({
    required String appDataDir,
    required String rootPath,
  }) async {
    final nodes = ideFiles.keys
        .map(
          (p) => <String, Object?>{
            'path': p,
            'name': p.split('/').last,
            'section': p.startsWith('世界书/') ? '世界书' : p,
            'is_dir': false,
            'size': ideFiles[p]!.length,
            'fingerprint': 'fp:${ideFiles[p]!.length}',
          },
        )
        .toList();
    return jsonEncode(<String, Object?>{
      'ok': true,
      'rootPath': rootPath,
      'title': '三国演义',
      'fileCount': ideFiles.length,
      'nodes': nodes,
      'files': ideFiles,
      'fingerprints': <String, String>{
        for (final e in ideFiles.entries) e.key: 'fp:${e.value.length}',
      },
      'recentProjects': const <Object>[],
    });
  }
}

Widget _wrapSheet(Widget child, {TargetPlatform? platform}) {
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
      theme: YggTheme.light(platform: platform),
      home: Scaffold(body: Center(child: child)),
    ),
  );
}

bool _fontsLoaded = false;

Future<void> _loadCaptureFonts(WidgetTester tester) async {
  final fontFile = Platform.environment['YGG_EXT_CAPTURE_FONT'];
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
      // ignore if MaterialIcons font is not bundled in test assets
    }
    _fontsLoaded = true;
  });
}

Future<void> _captureScreenshot(WidgetTester tester, String fileName) async {
  final dir = Platform.environment['YGG_EXT_CAPTURE_DIR'];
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

void main() {
  testWidgets(
    '设置页高级区默认关闭「允许编辑内置技能」，切换立即保存并响应云同步刷新',
    (WidgetTester tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(1160, 880);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);
      await _loadCaptureFonts(tester);

      final gateway = _AgentExtTestGateway(allowEditBuiltinSkills: false);
      await tester.pumpWidget(
        RepaintBoundary(
          key: _captureKey,
          child: YggdrasillApp(
            gateway: gateway,
            appDataDir: '/fixtures/app-data',
            forceDesktopShell: true,
            initialSettings: gateway.settings,
            initialWorlds: const <WorldMeta>[],
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 进入设置页并展开「高级」
      await tester.tap(find.byIcon(YggIcons.settings));
      await tester.pumpAndSettle();

      final advTile = find.byKey(const Key('settings-advanced-tile'));
      await tester.ensureVisible(advTile);
      await tester.tap(advTile);
      await tester.pumpAndSettle();

      final swFinder = find.byKey(
        const Key('settings-allow-edit-builtin-skills-switch'),
      );
      await tester.ensureVisible(advTile);
      await tester.pumpAndSettle();
      expect(tester.widget<SwitchListTile>(swFinder).value, isFalse);

      // 截图 1：设置页高级区（完整展开的高级卡片 + 允许编辑内置技能开关）
      await _captureScreenshot(tester, '01-settings-advanced-switch.png');
      await tester.ensureVisible(swFinder);
      await tester.pumpAndSettle();

      // 打开开关 → 立即自动保存
      await tester.tap(swFinder);
      await tester.pumpAndSettle(const Duration(milliseconds: 500));
      expect(tester.widget<SwitchListTile>(swFinder).value, isTrue);
      expect(gateway.savedSettings, isNotEmpty);
      expect(gateway.savedSettings.last.allowEditBuiltinSkills, isTrue);

      // 模拟云端同步拉回 allowEditBuiltinSkills=false，验证 didChangeDependencies 自动刷新开关
      gateway.cloudAllowEditAfterSync = false;
      final syncNow = find.text('立即同步');
      await tester.ensureVisible(syncNow);
      await tester.tap(syncNow);
      await tester.pumpAndSettle();

      await tester.ensureVisible(swFinder);
      expect(tester.widget<SwitchListTile>(swFinder).value, isFalse);
    },
  );

  testWidgets(
    '内置技能在高级开关关闭时严格只读，开启后支持编辑覆写、查看官方版本与恢复默认',
    (WidgetTester tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(900, 740);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);
      await _loadCaptureFonts(tester);

      // 1. 开关关闭：严格只读，零保存按钮
      final readonlyGateway = _AgentExtTestGateway(allowEditBuiltinSkills: false);
      await tester.pumpWidget(
        _wrapSheet(
          AgentSkillsSheet(
            gateway: readonlyGateway,
            appDataDir: '/fixtures/app-data',
            forceDesktopImport: true,
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const Key('agent-skill-item-ygg-novel')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('agent-ext-readonly-notice')), findsOneWidget);
      expect(find.byKey(const Key('agent-ext-save-skill-btn')), findsNothing);
      final readonlyField = tester.widget<TextField>(
        find.byKey(const Key('agent-ext-skill-editor')),
      );
      expect(readonlyField.readOnly, isTrue);
      expect(readonlyField.controller!.text, contains('官方版'));

      // 2. 开关开启：展示「已修改」与「官方已更新」徽章 + 编辑/查看官方/恢复默认闭环
      final editableGateway = _AgentExtTestGateway(allowEditBuiltinSkills: true);
      await tester.pumpWidget(
        _wrapSheet(
          AgentSkillsSheet(
            key: const ValueKey<String>('sheet-editable'),
            gateway: editableGateway,
            appDataDir: '/fixtures/app-data',
            forceDesktopImport: true,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('已修改'), findsOneWidget);
      expect(find.text('官方已更新'), findsOneWidget);
      expect(find.byKey(const Key('agent-skill-item-ygg-play')), findsNothing);

      // 截图 2：技能管理弹窗（自定义技能 + 内置技能徽章）
      await _captureScreenshot(tester, '02-skills-manager.png');

      // 打开漂移项 ygg-pack：可见「官方已更新」提示与「查看官方版本」切换
      await tester.tap(find.byKey(const Key('agent-skill-item-ygg-pack')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('agent-ext-official-updated-notice')),
        findsOneWidget,
      );
      expect(find.byKey(const Key('agent-ext-save-skill-btn')), findsOneWidget);

      // 切换查看官方版本 → 只读且隐藏保存按钮
      await tester.tap(find.byKey(const Key('agent-ext-toggle-official-btn')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('agent-ext-save-skill-btn')), findsNothing);
      expect(
        tester
            .widget<TextField>(find.byKey(const Key('agent-ext-skill-editor')))
            .controller!
            .text,
        contains('官方新版'),
      );

      // 切回编辑版并保存修改
      await tester.tap(find.byKey(const Key('agent-ext-toggle-official-btn')));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byKey(const Key('agent-ext-skill-editor')),
        '# ygg-pack 新覆写内容\n',
      );
      await tester.tap(find.byKey(const Key('agent-ext-save-skill-btn')));
      await tester.pumpAndSettle();
      expect(editableGateway.savedBuiltinOverrides, contains('ygg-pack:SKILL.md'));

      // 恢复默认（需二次确认）
      await tester.tap(find.byKey(const Key('agent-ext-reset-default-btn')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('agent-ext-reset-confirm-btn')));
      await tester.pumpAndSettle();
      expect(editableGateway.resetBuiltinOverrides, contains('ygg-pack'));
    },
  );

  testWidgets(
    '自定义技能完整 CRUD、桌面文件夹/文件导入菜单与重名覆盖提示',
    (WidgetTester tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(900, 740);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);

      final gateway = _AgentExtTestGateway(allowEditBuiltinSkills: false)
        ..failImportOnceAlreadyExists = true;
      bool? lastPickDirectory;

      await tester.pumpWidget(
        _wrapSheet(
          AgentSkillsSheet(
            gateway: gateway,
            appDataDir: '/fixtures/app-data',
            forceDesktopImport: true,
            onPickImportSource: ({required bool pickDirectory}) async {
              lastPickDirectory = pickDirectory;
              return const AgentImportPickResult(
                sourcePath: '/tmp/imported-lore',
                fileName: 'imported-lore.zip',
              );
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 1. 桌面导入弹出菜单包含「导入文件夹」与「导入文件」，触发重名覆盖确认
      await tester.tap(find.byKey(const Key('agent-ext-import-btn')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('agent-ext-import-folder')), findsOneWidget);
      expect(find.byKey(const Key('agent-ext-import-file')), findsOneWidget);
      await tester.tap(find.byKey(const Key('agent-ext-import-folder')));
      await tester.pumpAndSettle();
      expect(lastPickDirectory, isTrue);

      // 重名覆盖确认对话框
      expect(find.byKey(const Key('agent-ext-overwrite-confirm')), findsOneWidget);
      await tester.tap(find.byKey(const Key('agent-ext-overwrite-confirm')));
      await tester.pumpAndSettle();
      expect(
        gateway.importedNames,
        contains('imported-lore.zip:overwrite=true'),
      );
      expect(find.byKey(const Key('agent-ext-import-banner')), findsOneWidget);
      expect(find.byKey(const Key('agent-skill-item-imported-lore')), findsOneWidget);

      // 2. 新建自定义技能 → 自动进入详情页
      await tester.tap(find.byKey(const Key('agent-ext-new-skill-btn')));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byKey(const Key('agent-ext-new-skill-id')),
        'scene-mood',
      );
      await tester.enterText(
        find.byKey(const Key('agent-ext-new-skill-name')),
        '氛围渲染指南',
      );
      await tester.enterText(
        find.byKey(const Key('agent-ext-new-skill-summary')),
        '以光影气味烘托场域气氛。',
      );
      await tester.tap(find.byKey(const Key('agent-ext-new-skill-confirm')));
      await tester.pumpAndSettle();
      expect(gateway.savedCustomSkillCalls, contains('scene-mood:SKILL.md'));
      expect(find.byKey(const Key('agent-ext-detail-scene-mood')), findsOneWidget);

      // 3. 新建参考文件 → 删除参考文件 → 删除整项自定义技能
      await tester.tap(find.byKey(const Key('agent-ext-add-ref-btn')));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byKey(const Key('agent-ext-new-ref-input')),
        'references/weather.md',
      );
      await tester.tap(find.byKey(const Key('agent-ext-new-ref-confirm')));
      await tester.pumpAndSettle();
      expect(
        gateway.savedCustomSkillCalls,
        contains('scene-mood:references/weather.md'),
      );

      await tester.tap(find.byKey(const Key('agent-ext-delete-ref-btn')));
      await tester.pumpAndSettle();
      expect(
        gateway.deletedCustomRefs,
        contains('scene-mood:references/weather.md'),
      );

      await tester.tap(find.byKey(const Key('agent-ext-delete-skill-btn')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('agent-ext-delete-skill-confirm')));
      await tester.pumpAndSettle();
      expect(gateway.deletedCustomSkills, contains('scene-mood'));
      expect(find.byKey(const Key('agent-skill-item-scene-mood')), findsNothing);
    },
  );

  testWidgets(
    '双层 AGENTS.md 指令编辑：全局/作品切换、16 KB 超限提示、onWorkspaceMutated 触发与移动端零溢出',
    (WidgetTester tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(900, 740);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);
      await _loadCaptureFonts(tester);

      final gateway = _AgentExtTestGateway(allowEditBuiltinSkills: false);
      int workspaceMutations = 0;

      await tester.pumpWidget(
        _wrapSheet(
          AgentSkillsSheet(
            gateway: gateway,
            appDataDir: '/fixtures/app-data',
            target: const AgentProjectTarget.managedWorld(
              appDataDir: '/fixtures/app-data',
              worldId: 'w-sanguo',
            ),
            initialTab: AgentSkillsSheetTab.instructions,
            onWorkspaceMutated: () => workspaceMutations++,
            forceDesktopImport: true,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.byKey(const Key('agent-ext-instructions-view')), findsOneWidget);
      expect(find.byKey(const Key('agent-ext-instructions-size')), findsOneWidget);

      // 截图 3：指令（AGENTS.md）编辑页
      await _captureScreenshot(tester, '03-instructions-editor.png');

      // 保存全局指令不应触发 onWorkspaceMutated
      await tester.tap(find.byKey(const Key('agent-ext-save-instructions-btn')));
      await tester.pumpAndSettle();
      expect(gateway.savedInstructionScopes, <String>['global']);
      expect(workspaceMutations, 0);

      // 切换作品指令，写入超 16 KB 内容验证截断提示，再保存验证触发 onWorkspaceMutated
      await tester.tap(find.byKey(const Key('agent-ext-scope-project')));
      await tester.pumpAndSettle();
      final huge = List<String>.filled(6000, '汉').join(); // 18 KB UTF-8
      await tester.enterText(
        find.byKey(const Key('agent-ext-instructions-editor')),
        huge,
      );
      await tester.pump();
      expect(
        find.byKey(const Key('agent-ext-instructions-truncate-warn')),
        findsOneWidget,
      );

      await tester.tap(find.byKey(const Key('agent-ext-save-instructions-btn')));
      await tester.pumpAndSettle();
      expect(gateway.savedInstructionScopes, <String>['global', 'project']);
      expect(workspaceMutations, 1);

      // 移动端 412x892 窄屏零溢出，且导入按钮为文件导入单按钮
      tester.view.physicalSize = const Size(412, 892);
      await tester.pumpWidget(
        _wrapSheet(
          AgentSkillsSheet(
            key: const ValueKey<String>('sheet-mobile'),
            gateway: gateway,
            appDataDir: '/fixtures/app-data',
            target: null,
            forceDesktopImport: false,
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('agent-ext-import-btn')), findsOneWidget);
      expect(tester.takeException(), isNull);

      // 移动端切换至「指令」页且无当前作品时，作品指令提示禁用且零溢出
      await tester.tap(find.byKey(const Key('agent-ext-tab-instructions')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('agent-ext-scope-project')));
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<TextField>(
              find.byKey(const Key('agent-ext-instructions-editor')),
            )
            .readOnly,
        isTrue,
      );
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    '桌面 IDE 资源管理器展示顶层 AGENTS.md，打开后以纯文本编辑且不提供 YAML 实体表单',
    (WidgetTester tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(1280, 840);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);

      final gateway = _AgentExtTestGateway(allowEditBuiltinSkills: false);
      final snap = IdeWorkspaceSnapshot(
        rootPath: '/virtual/sanguo',
        title: '三国演义',
        fileCount: gateway.ideFiles.length,
        nodes: gateway.ideFiles.keys
            .map(
              (p) => IdeFileNode(
                path: p,
                name: p.split('/').last,
                section: p.startsWith('世界书/') ? '世界书' : p,
                isDir: false,
                size: gateway.ideFiles[p]!.length,
                fingerprint: 'fp:${gateway.ideFiles[p]!.length}',
              ),
            )
            .toList(),
        files: Map<String, String>.from(gateway.ideFiles),
        fingerprints: <String, String>{
          for (final e in gateway.ideFiles.entries)
            e.key: 'fp:${e.value.length}',
        },
        recentProjects: const <RecentLocalProject>[],
      );
      await tester.pumpWidget(
        MaterialApp(
          locale: const Locale('zh'),
          supportedLocales: AppLocalizations.supportedLocales,
          localizationsDelegates: const <LocalizationsDelegate<dynamic>>[
            AppLocalizations.delegate,
            GlobalMaterialLocalizations.delegate,
            GlobalWidgetsLocalizations.delegate,
            GlobalCupertinoLocalizations.delegate,
          ],
          theme: YggTheme.light(),
          home: IdeShellPage(
            gateway: gateway,
            appDataDir: '/fixtures/app-data',
            settings: gateway.settings,
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            initialSnapshot: snap,
            initialOpenFile: '世界书/历史/事件/桃园结义/事件.txt',
            enableExternalPolling: false,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // 顶层配置区应可见 AGENTS.md
      final agentsRow = find.text('AGENTS.md');
      expect(agentsRow, findsOneWidget);

      // 点击打开 AGENTS.md：无表单模式按钮，保留纯文本与对比视图
      await tester.tap(agentsRow);
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ide-view-yaml-btn')), findsOneWidget);
      expect(find.byKey(const Key('ide-view-diff-btn')), findsOneWidget);
      expect(find.byKey(const Key('ide-view-form-btn')), findsNothing);
    },
  );

  testWidgets(
    '指令编辑框、技能编辑框与参考文件标签均使用无衬线 UI 字体回退链而非 monospace',
    (WidgetTester tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(900, 740);
      addTearDown(tester.view.resetDevicePixelRatio);
      addTearDown(tester.view.resetPhysicalSize);

      final gateway = _AgentExtTestGateway(allowEditBuiltinSkills: false)
        ..globalInstructions = '';
      gateway.skills['ygg-guide']!.officialFiles['references/合流规范与兼容矩阵.md'] =
          '# 合流规范与兼容矩阵\n';
      gateway.skills['ygg-guide']!.files['references/合流规范与兼容矩阵.md'] =
          '# 合流规范与兼容矩阵\n';

      final expectedUiFallback = yggUiFontFallback(
        platform: TargetPlatform.linux,
      );

      // 1. 验证「指令」编辑框 style 与 decoration.hintStyle 均不使用 monospace 且继承 UI 字体回退链
      await tester.pumpWidget(
        _wrapSheet(
          AgentSkillsSheet(
            gateway: gateway,
            appDataDir: '/fixtures/app-data',
            initialTab: AgentSkillsSheetTab.instructions,
            forceDesktopImport: true,
          ),
          platform: TargetPlatform.linux,
        ),
      );
      await tester.pumpAndSettle();

      final instructionsFinder = find.byKey(
        const Key('agent-ext-instructions-editor'),
      );
      final instructionsTheme = Theme.of(tester.element(instructionsFinder));
      final instructionsEditor = tester.widget<TextField>(instructionsFinder);
      expect(instructionsEditor.style, isNotNull);
      expect(
        instructionsEditor.style!.fontFamily,
        equals(instructionsTheme.textTheme.bodyMedium?.fontFamily),
      );
      expect(instructionsEditor.style!.fontFamily, isNot('monospace'));
      expect(
        instructionsEditor.style!.fontFamilyFallback,
        equals(expectedUiFallback),
      );
      expect(
        instructionsEditor.style!.fontFamilyFallback,
        isNot(contains('monospace')),
      );

      final instructionsHintStyle = instructionsEditor.decoration?.hintStyle;
      expect(instructionsHintStyle, isNotNull);
      expect(
        instructionsHintStyle!.fontFamily,
        equals(instructionsTheme.textTheme.bodyMedium?.fontFamily),
      );
      expect(instructionsHintStyle.fontFamily, isNot('monospace'));
      expect(
        instructionsHintStyle.fontFamilyFallback,
        equals(expectedUiFallback),
      );
      expect(
        instructionsHintStyle.fontFamilyFallback,
        isNot(contains('monospace')),
      );

      // 2. 切换至「技能」并打开含中文参考文件名的技能详情，验证编辑框与 _FileChip 均不使用 monospace
      await tester.tap(find.byKey(const Key('agent-ext-tab-skills')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('agent-skill-item-ygg-guide')));
      await tester.pumpAndSettle();

      final skillEditorFinder = find.byKey(const Key('agent-ext-skill-editor'));
      final skillTheme = Theme.of(tester.element(skillEditorFinder));
      final skillEditor = tester.widget<TextField>(skillEditorFinder);
      expect(skillEditor.style, isNotNull);
      expect(
        skillEditor.style!.fontFamily,
        equals(skillTheme.textTheme.bodyMedium?.fontFamily),
      );
      expect(skillEditor.style!.fontFamily, isNot('monospace'));
      expect(skillEditor.style!.fontFamilyFallback, equals(expectedUiFallback));
      expect(
        skillEditor.style!.fontFamilyFallback,
        isNot(contains('monospace')),
      );

      final skillMdChipText = tester.widget<Text>(
        find.descendant(
          of: find.byKey(const Key('agent-ext-file-SKILL.md')),
          matching: find.byType(Text),
        ),
      );
      expect(skillMdChipText.style, isNotNull);
      expect(
        skillMdChipText.style!.fontFamily,
        equals(skillTheme.textTheme.labelSmall?.fontFamily),
      );
      expect(skillMdChipText.style!.fontFamily, isNot('monospace'));
      expect(
        skillMdChipText.style!.fontFamilyFallback,
        equals(expectedUiFallback),
      );
      expect(
        skillMdChipText.style!.fontFamilyFallback,
        isNot(contains('monospace')),
      );

      final cnRefChipText = tester.widget<Text>(
        find.descendant(
          of: find.byKey(
            const Key('agent-ext-file-references/合流规范与兼容矩阵.md'),
          ),
          matching: find.byType(Text),
        ),
      );
      expect(cnRefChipText.style, isNotNull);
      expect(
        cnRefChipText.style!.fontFamily,
        equals(skillTheme.textTheme.labelSmall?.fontFamily),
      );
      expect(cnRefChipText.style!.fontFamily, isNot('monospace'));
      expect(
        cnRefChipText.style!.fontFamilyFallback,
        equals(expectedUiFallback),
      );
      expect(
        cnRefChipText.style!.fontFamilyFallback,
        isNot(contains('monospace')),
      );
    },
  );
}
