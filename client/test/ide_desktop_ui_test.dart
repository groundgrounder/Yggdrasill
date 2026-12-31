import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/app.dart';
import 'package:yggdrasill_client/bridge/ygg_bridge.dart';
import 'package:yggdrasill_client/features/ide/ide_bottom_panel.dart';
import 'package:yggdrasill_client/features/ide/ide_command_palette.dart';
import 'package:yggdrasill_client/features/ide/ide_diff_viewer.dart';
import 'package:yggdrasill_client/features/ide/ide_shell_page.dart';
import 'package:yggdrasill_client/features/ide/ide_welcome_page.dart';
import 'package:yggdrasill_client/features/ide/ide_yaml_editor.dart';
import 'package:yggdrasill_client/features/library/library_page.dart';
import 'package:yggdrasill_client/features/novel/novel_world_ref_sheet.dart';
import 'package:yggdrasill_client/features/workbench/workbench_rail_and_drawer.dart';
import 'package:yggdrasill_client/l10n/app_localizations.dart';
import 'package:yggdrasill_client/models/ide_models.dart';
import 'package:yggdrasill_client/models/novel_models.dart';
import 'package:yggdrasill_client/theme/ygg_controls.dart';
import 'package:yggdrasill_client/theme/ygg_icons.dart';
import 'package:yggdrasill_client/theme/ygg_theme.dart';

import 'ide_gateway_stub_mixin.dart';

class _InMemoryIdeGateway with IdeGatewayStubMixin implements YggEngineGateway {
  _InMemoryIdeGateway() {
    files['世界书/历史/事件/桃园结义/事件.txt'] = '''# 桃园典故
事件ID: 桃园结义
事件标题: 桃园三结义
事件概要: 刘备、关羽、张飞在涿县桃园焚香结拜。
主类型: 关系
确认策略: 条件确认
核心参与者:
  - 刘备
  - 关羽
默认分支: 结义
''';
    files['世界书/历史/事件/黄巾起义/事件.txt'] = '''事件ID: 黄巾起义
事件标题: 苍天已死
事件概要: 太平道聚众起事，州郡震动。
主类型: 世界
确认策略: 自动确认
核心参与者: []
默认分支: 起事
''';
    files['世界书/角色/刘备/角色组.yaml'] = '''显示名: 刘备
角色包: 蜀汉
分类: 主角
默认启用: true
初始所在: 涿县
档案:
  - 档案ID: 刘备·初起
    默认: true
''';
    files['卡面.yaml'] = '''卡ID: yggdrasill.sanguo
卡版本: 1.0.0
名称: 三国演义
描述: 东汉末年群雄并起。
''';
  }

  final Map<String, String> files = <String, String>{};
  final List<String> savedPaths = <String>[];
  final List<WorldMeta> worlds = <WorldMeta>[];
  final List<Uint8List?> initBundledZips = <Uint8List?>[];
  final List<Uint8List> installedBundledZips = <Uint8List>[];
  int installBundledCalls = 0;
  int lastInstalledBundledBytes = 0;

  IdeWorkspaceSnapshot buildSnapshot() {
    final nodes = files.keys
        .map(
          (p) => IdeFileNode(
            path: p,
            name: p.split('/').last,
            section: p.startsWith('世界书/') ? '世界书' : p,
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

  @override
  Future<String> workspaceOpenLocal({
    required String appDataDir,
    required String rootPath,
  }) async {
    final snap = buildSnapshot();
    return jsonEncode(<String, Object?>{
      'ok': true,
      'rootPath': snap.rootPath,
      'title': snap.title,
      'fileCount': snap.fileCount,
      'nodes': snap.nodes
          .map(
            (n) => <String, Object?>{
              'path': n.path,
              'name': n.name,
              'section': n.section,
              'is_dir': n.isDir,
              'size': n.size,
              'fingerprint': n.fingerprint,
            },
          )
          .toList(),
      'files': snap.files,
      'fingerprints': snap.fingerprints,
      'recentProjects': const <Object>[],
    });
  }

  @override
  Future<String> workspaceWriteFile({
    required String rootPath,
    required String relPath,
    required String content,
  }) async {
    files[relPath] = content;
    savedPaths.add(relPath);
    return jsonEncode(<String, Object?>{
      'ok': true,
      'path': relPath,
      'bytes': content.length,
      'fingerprint': 'fp:${content.length}',
    });
  }

  @override
  Future<String> ideInspectProject({
    required String filesJson,
    String optionsJson = '{}',
  }) async {
    return jsonEncode(<String, Object?>{
      'ok': true,
      'diagnostics': <Map<String, Object?>>[
        <String, Object?>{
          'id': 'diag-1',
          'severity': 'hint',
          'levelLabel': '提示',
          'file': '世界书/历史/事件/桃园结义/事件.txt',
          'line': 4,
          'rule': '事件.概要建议',
          'message': '可补充更多桃园环境描写',
          'snippet': '事件概要: 刘备、关羽、张飞在涿县桃园焚香结拜。',
        },
        <String, Object?>{
          'id': 'diag-2',
          'severity': 'error',
          'levelLabel': '错误',
          'file': '世界书/历史/事件/黄巾起义/事件.txt',
          'line': 2,
          'rule': '事件.缺必填',
          'message': '缺少必填字段“触发时间”',
          'snippet': '事件标题: 苍天已死',
        },
      ],
      'symbols': <Map<String, Object?>>[
        <String, Object?>{
          'key': '事件:桃园结义',
          'type': '事件',
          'id': '桃园结义',
          'shortId': '桃园结义',
          'name': '桃园三结义',
          'file': '世界书/历史/事件/桃园结义/事件.txt',
          'line': 3,
          'summary': '刘备、关羽、张飞在涿县桃园焚香结拜。',
        },
        <String, Object?>{
          'key': '角色组:刘备',
          'type': '角色组',
          'id': '刘备',
          'shortId': '刘备',
          'name': '刘备',
          'file': '世界书/角色/刘备/角色组.yaml',
          'line': 1,
          'summary': '蜀汉 · 主角 · 涿县',
        },
        <String, Object?>{
          'key': '事件:黄巾起义',
          'type': '事件',
          'id': '黄巾起义',
          'shortId': '黄巾起义',
          'name': '苍天已死',
          'file': '世界书/历史/事件/黄巾起义/事件.txt',
          'line': 2,
          'summary': '太平道聚众起事。',
        },
      ],
      'references': <Map<String, Object?>>[
        <String, Object?>{
          'sourceKey': '事件:桃园结义',
          'sourceType': '事件',
          'sourceFile': '世界书/历史/事件/桃园结义/事件.txt',
          'targetKey': '角色组:刘备',
          'targetType': '角色组',
          'targetId': '刘备',
          'targetShortId': '刘备',
          'targetFile': '世界书/角色/刘备/角色组.yaml',
          'targetLine': 1,
          'field': '核心参与者[1]',
          'kind': '核心参与者',
        },
      ],
      'summary': <String, Object?>{
        'fileCount': files.length,
        'errorCount': 1,
        'warningCount': 0,
        'hintCount': 1,
        'worldbookHash': 'abc123',
      },
    });
  }

  @override
  Future<String> ideParseEntityForm({
    required String filePath,
    required String content,
    String optionsJson = '{}',
  }) async {
    final titleLine = content
        .split('\n')
        .firstWhere((l) => l.startsWith('事件标题:'), orElse: () => '事件标题: 桃园三结义');
    final titleVal = titleLine.replaceFirst('事件标题:', '').trim();
    return jsonEncode(<String, Object?>{
      'ok': true,
      'supported': true,
      'filePath': filePath,
      'kind': '事件',
      'kindLabel': '事件',
      'headerComment': '# 桃园典故',
      'fields': <Map<String, Object?>>[
        <String, Object?>{
          'key': '事件ID',
          'label': '事件 ID',
          'section': '基础信息',
          'fieldType': 'text',
          'required': true,
          'present': true,
          'value': '桃园结义',
        },
        <String, Object?>{
          'key': '事件标题',
          'label': '事件标题',
          'section': '基础信息',
          'fieldType': 'text',
          'required': false,
          'present': true,
          'value': titleVal,
        },
      ],
      'extraFields': <String, Object?>{'自定义注记': '无损保留测试'},
    });
  }

  @override
  Future<String> ideSerializeEntityForm({
    required String filePath,
    required String formJson,
  }) async {
    final form = jsonDecode(formJson) as Map<String, dynamic>;
    final fields = (form['fields'] as List<dynamic>)
        .cast<Map<String, dynamic>>();
    final title = fields.firstWhere((f) => f['key'] == '事件标题')['value'];
    return jsonEncode(<String, Object?>{
      'ok': true,
      'yaml': '# 桃园典故\n事件ID: 桃园结义\n事件标题: $title\n自定义注记: 无损保留测试\n',
    });
  }

  @override
  Future<String> ideFormatWorldbook({
    required String filesJson,
    String optionsJson = '{}',
  }) async {
    const targetPath = '世界书/历史/事件/桃园结义/事件.txt';
    final before = files[targetPath]!;
    final after = '$before# formatted\n';
    return jsonEncode(<String, Object?>{
      'ok': true,
      'dryRun': true,
      'summary': <String, Object?>{
        'totalFiles': files.length,
        'changedFiles': 1,
        'errorCount': 0,
      },
      'files': <Map<String, Object?>>[
        <String, Object?>{
          'path': targetPath,
          'changed': true,
          'status': '有差异',
          'before': before,
          'after': after,
        },
      ],
      'updatedFiles': <String, Object?>{targetPath: after},
    });
  }

  @override
  Future<String> workspaceOpenSandboxWorld({
    required String appDataDir,
    required String worldId,
  }) async {
    return workspaceOpenLocal(
      appDataDir: appDataDir,
      rootPath: '/virtual/sandbox/$worldId',
    );
  }

  @override
  Future<List<WorldMeta>> storageInitWorkspace({
    required String appDataDir,
    Uint8List? bundledSanguoZip,
  }) async {
    initBundledZips.add(bundledSanguoZip);
    if (worlds.isEmpty && bundledSanguoZip != null && bundledSanguoZip.isNotEmpty) {
      final meta = _bundledMetaForBytes(bundledSanguoZip);
      worlds.add(meta);
    }
    return List<WorldMeta>.from(worlds);
  }

  WorldMeta _bundledMetaForBytes(Uint8List bytes) {
    final camelotBytes = File('assets/bundled/camelot.generated.zip').readAsBytesSync();
    final isCamelot = bytes.length == camelotBytes.length &&
        bytes.isNotEmpty &&
        bytes.first == camelotBytes.first;
    if (isCamelot) {
      return const WorldMeta(
        id: 'camelot-bundled',
        title: 'The Rise of Camelot',
        subtitle: 'Britain without a king',
        sourceType: 'bundled',
        createdAt: '2026-12-26T00:00:00Z',
        updatedAt: '2026-12-26T00:00:00Z',
        activeSaveId: 'main',
        currentFloor: 0,
        currentTime: 'AD498-01-01',
        currentLocation: 'London',
        pendingGrowthCount: 0,
        hasOriginCard: false,
        novelChapterCount: 0,
      );
    }
    return const WorldMeta(
      id: 'sanguo-bundled',
      title: '三国演义',
      subtitle: '东汉末年',
      sourceType: 'bundled',
      createdAt: '2026-12-26T00:00:00Z',
      updatedAt: '2026-12-26T00:00:00Z',
      activeSaveId: 'main',
      currentFloor: 0,
      currentTime: '中平001年04月02日',
      currentLocation: '涿县',
      pendingGrowthCount: 0,
      hasOriginCard: false,
      novelChapterCount: 0,
    );
  }

  @override
  Future<List<WorldMeta>> storageListWorlds(String appDataDir) async =>
      List<WorldMeta>.from(worlds);

  @override
  Future<WorldMeta> storageInstallBundledWorld({
    required String appDataDir,
    required Uint8List bundledSanguoZip,
  }) async {
    installBundledCalls++;
    lastInstalledBundledBytes = bundledSanguoZip.length;
    installedBundledZips.add(bundledSanguoZip);
    final bundled = _bundledMetaForBytes(bundledSanguoZip);
    worlds.removeWhere((w) => w.id == bundled.id);
    worlds.insert(0, bundled);
    return bundled;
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
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _DiskBackedIdeGateway extends _InMemoryIdeGateway {
  _DiskBackedIdeGateway(this.rootDir) {
    for (final entry in files.entries) {
      final target = File('${rootDir.path}/${entry.key}');
      target.parent.createSync(recursive: true);
      target.writeAsStringSync(entry.value);
    }
  }

  final Directory rootDir;
  String? lastInspectedFilesJson;

  @override
  IdeWorkspaceSnapshot buildSnapshot() {
    final diskFiles = <String, String>{};
    for (final entity in rootDir.listSync(recursive: true)) {
      if (entity is! File) continue;
      final rel = entity.path
          .substring(rootDir.path.length + 1)
          .replaceAll('\\', '/');
      diskFiles[rel] = entity.readAsStringSync();
    }
    final keys = diskFiles.keys.toList()..sort();
    final nodes = keys
        .map(
          (p) => IdeFileNode(
            path: p,
            name: p.split('/').last,
            section: p.split('/').first,
            isDir: false,
            size: diskFiles[p]!.length,
            fingerprint: 'fp:${diskFiles[p]!.length}',
          ),
        )
        .toList();
    return IdeWorkspaceSnapshot(
      rootPath: rootDir.path,
      title: '三国演义',
      fileCount: diskFiles.length,
      nodes: nodes,
      files: diskFiles,
      fingerprints: <String, String>{
        for (final e in diskFiles.entries) e.key: 'fp:${e.value.length}',
      },
      recentProjects: const <RecentLocalProject>[],
    );
  }

  @override
  Future<String> ideInspectProject({
    required String filesJson,
    String optionsJson = '{}',
  }) async {
    lastInspectedFilesJson = filesJson;
    return super.ideInspectProject(
      filesJson: filesJson,
      optionsJson: optionsJson,
    );
  }
}

const String _diagPathA = '世界书/历史/事件/桃园结义/事件.txt';
const String _diagPathB = '世界书/历史/事件/黄巾起义/事件.txt';
const String _diagPathC = '世界书/历史/事件/赤壁/事件.txt';
const String _diagPathCInitial =
    '# 赤壁\n事件ID: 赤壁\n事件标题: 赤壁之战\n事件概要: 江上火光。\n';
const String _diagPathCRewritten =
    '# 赤壁\n事件ID: 赤壁\n事件标题: 赤壁新篇\n新增字段: 已刷新\n事件概要: 外部改写。\n';

class _DiagRefreshTestGateway extends _InMemoryIdeGateway {
  final List<String> inspectedFilesJsons = <String>[];
  final Set<String> ghostDiagnosticPaths = <String>{};
  final List<String> parsedFormContents = <String>[];
  String? _pendingPollJson;

  void queuePollChanges({
    required List<String> modified,
    required List<String> deleted,
  }) {
    _pendingPollJson = jsonEncode(<String, Object?>{
      'ok': true,
      'hasChanges': true,
      'created': const <String>[],
      'modified': modified,
      'deleted': deleted,
      'fingerprints': <String, String>{
        for (final e in files.entries) e.key: 'fp:${e.value.length}',
      },
      'nodes': const <Object>[],
    });
  }

  @override
  Future<String> ideInspectProject({
    required String filesJson,
    String optionsJson = '{}',
  }) async {
    inspectedFilesJsons.add(filesJson);
    final sent = (jsonDecode(filesJson) as Map<String, dynamic>).keys.toSet();
    final diagnostics = <Map<String, Object?>>[];
    for (final path in ghostDiagnosticPaths) {
      if (sent.contains(path)) {
        diagnostics.add(<String, Object?>{
          'id': 'ghost-old-error',
          'severity': 'error',
          'levelLabel': '错误',
          'file': path,
          'line': 1,
          'rule': '幽灵路径.重复条目',
          'message': '旧诊断：幽灵缓冲',
          'snippet': '',
        });
      }
    }
    return jsonEncode(<String, Object?>{
      'ok': true,
      'diagnostics': diagnostics,
      'symbols': const <Object>[],
      'references': const <Object>[],
      'summary': <String, Object?>{
        'fileCount': sent.length,
        'errorCount': diagnostics.length,
        'warningCount': 0,
        'hintCount': 0,
        'worldbookHash': 'diag-refresh-test',
      },
    });
  }

  @override
  Future<String> ideParseEntityForm({
    required String filePath,
    required String content,
    String optionsJson = '{}',
  }) async {
    parsedFormContents.add(content);
    if (filePath == _diagPathC) {
      final titleLine = content.split('\n').firstWhere(
        (l) => l.startsWith('事件标题:'),
        orElse: () => '事件标题: 未命名',
      );
      final titleVal = titleLine.replaceFirst('事件标题:', '').trim();
      return jsonEncode(<String, Object?>{
        'ok': true,
        'supported': true,
        'filePath': filePath,
        'kind': '事件',
        'kindLabel': '事件',
        'headerComment': '',
        'fields': <Map<String, Object?>>[
          <String, Object?>{
            'key': '事件ID',
            'label': '事件 ID',
            'section': '基础信息',
            'fieldType': 'text',
            'required': true,
            'present': true,
            'value': '赤壁',
          },
          <String, Object?>{
            'key': '事件标题',
            'label': '事件标题',
            'section': '基础信息',
            'fieldType': 'text',
            'required': false,
            'present': true,
            'value': titleVal,
          },
          if (content.contains('新增字段'))
            <String, Object?>{
              'key': '新增字段',
              'label': '新增字段',
              'section': '基础信息',
              'fieldType': 'text',
              'required': false,
              'present': true,
              'value': '已刷新',
            },
        ],
        'extraFields': const <String, Object?>{},
      });
    }
    return super.ideParseEntityForm(
      filePath: filePath,
      content: content,
      optionsJson: optionsJson,
    );
  }

  @override
  Future<String> workspaceReadFile({
    required String rootPath,
    required String relPath,
  }) async {
    final content = files[relPath];
    if (content == null) {
      return jsonEncode(<String, Object?>{
        'ok': false,
        'path': relPath,
        'content': '',
        'bytes': 0,
        'fingerprint': '',
      });
    }
    return jsonEncode(<String, Object?>{
      'ok': true,
      'path': relPath,
      'content': content,
      'bytes': content.length,
      'fingerprint': 'fp:${content.length}',
    });
  }

  @override
  Future<String> workspacePollChanges({
    required String rootPath,
    required String knownFingerprintMapJson,
  }) async {
    final pending = _pendingPollJson;
    _pendingPollJson = null;
    if (pending != null) return pending;
    return super.workspacePollChanges(
      rootPath: rootPath,
      knownFingerprintMapJson: knownFingerprintMapJson,
    );
  }
}

IdeInspectionResult _diagSeededInspection() {
  return const IdeInspectionResult(
    diagnostics: <IdeDiagnostic>[
      IdeDiagnostic(
        id: 'ghost-old-error',
        severity: 'error',
        levelLabel: '错误',
        file: _diagPathA,
        line: 1,
        rule: '幽灵路径.重复条目',
        message: '旧诊断：幽灵缓冲',
        snippet: '',
      ),
    ],
    symbols: <IdeSymbol>[],
    references: <IdeReference>[],
    fileCount: 4,
    errorCount: 1,
    warningCount: 0,
    hintCount: 0,
    worldbookHash: 'old',
  );
}

Future<void> _pumpDiagRefreshShell(
  WidgetTester tester,
  _DiagRefreshTestGateway gw, {
  required bool enableExternalPolling,
}) async {
  await tester.binding.setSurfaceSize(const Size(1440, 900));
  addTearDown(() => tester.binding.setSurfaceSize(null));
  await tester.pumpWidget(
    YggdrasillApp(
      gateway: gw,
      appDataDir: '/tmp/ygg-diag-refresh-test',
      initialSettings: defaultAppSettings(),
      homeOverride: IdeShellPage(
        gateway: gw,
        appDataDir: '/tmp/ygg-diag-refresh-test',
        settings: defaultAppSettings(),
        onSettingsUpdated: (_) {},
        themeMode: ThemeMode.light,
        onToggleTheme: () {},
        initialSnapshot: gw.buildSnapshot(),
        initialInspection: _diagSeededInspection(),
        initialOpenFiles: const <String>[_diagPathA, _diagPathB, _diagPathC],
        initialOpenFile: _diagPathC,
        initialBottomExpanded: true,
        enableExternalPolling: enableExternalPolling,
      ),
    ),
  );
  await tester.pumpAndSettle();
}

Future<void> _prepareDiagRefreshScenario(
  WidgetTester tester,
  _DiagRefreshTestGateway gw,
) async {
  // C 初始处于激活态，切结构化表单以加载 formModel。
  await tester.tap(find.byKey(const Key('ide-view-form-btn')));
  await tester.pumpAndSettle();
  expect(find.byKey(const Key('ide-entity-form')), findsOneWidget);
  expect(
    tester
        .widget<TextField>(find.byKey(const Key('ide-form-field-事件标题')))
        .controller!
        .text,
    '赤壁之战',
  );

  // B 写入未保存草稿后切回 C，保持 C 处于表单视图。
  await tester.tap(find.byKey(const Key('ide-tab-$_diagPathB')));
  await tester.pumpAndSettle();
  await tester.enterText(
    find.byKey(const Key('ide-yaml-textfield')),
    '${gw.files[_diagPathB]!}\n# 未保存草稿',
  );
  await tester.pump();
  await tester.tap(find.byKey(const Key('ide-tab-$_diagPathC')));
  await tester.pumpAndSettle();
  // 冲掉已排定的防抖巡检，确保后续断言只对应外部刷新触发的巡检。
  await tester.pump(const Duration(milliseconds: 600));
  await tester.pumpAndSettle();
}

void _expectDiagRefreshSettled(
  WidgetTester tester,
  _DiagRefreshTestGateway gw,
) {
  expect(find.byKey(const Key('ide-tab-$_diagPathA')), findsNothing);
  expect(find.byKey(const Key('ide-tab-$_diagPathB')), findsOneWidget);
  expect(find.byKey(const Key('ide-diag-row-ghost-old-error')), findsNothing);

  final sent =
      jsonDecode(gw.inspectedFilesJsons.last) as Map<String, dynamic>;
  expect(sent.containsKey(_diagPathA), isFalse);
  expect(sent.containsKey(_diagPathB), isTrue);
  expect(sent[_diagPathB], contains('未保存草稿'));
  expect(sent[_diagPathC], _diagPathCRewritten);

  expect(gw.parsedFormContents.last, _diagPathCRewritten);
  expect(
    tester
        .widget<TextField>(find.byKey(const Key('ide-form-field-事件标题')))
        .controller!
        .text,
    '赤壁新篇',
  );
  expect(find.byKey(const Key('ide-form-field-新增字段')), findsOneWidget);
}

void main() {
  test('YAML 折叠区间、双列 Diff 与中英文分词模糊打分单测', () {
    const yaml = '''事件ID: 桃园结义
核心参与者:
  - 刘备
  - 关羽
分支:
  - 分支ID: 结义
    分支结果: 结为异姓兄弟
''';
    final folds = computeYamlFoldRanges(yaml);
    expect(folds[2], 4);
    expect(folds[5], 7);

    final diff = computeSideBySideDiff('line1\nold\nline3', 'line1\nnew\nline3');
    expect(diff.addedLines, 1);
    expect(diff.removedLines, 1);
    expect(diff.hasChanges, isTrue);

    expect(ideFuzzyScore('桃园 结义', '桃园三结义 世界书/历史/事件/桃园结义/事件.txt'), greaterThan(0));
    expect(ideFuzzyScore('桃义', '桃园三结义'), greaterThan(0));
    expect(ideFuzzyScore('不存在词', '桃园三结义'), 0);
  });

  testWidgets('桌面 IDE 三区 Dock、同名标签消歧、切签保活、表单双切、Diff 与 Ctrl/Cmd+P 语义跳转', (
    WidgetTester tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(1440, 900));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    final gw = _InMemoryIdeGateway();
    final snap = gw.buildSnapshot();

    await tester.pumpWidget(
      YggdrasillApp(
        gateway: gw,
        appDataDir: '/tmp/ygg-ide-ui-test',
        initialSettings: defaultAppSettings(),
        homeOverride: IdeShellPage(
          gateway: gw,
          appDataDir: '/tmp/ygg-ide-ui-test',
          settings: defaultAppSettings(),
          onSettingsUpdated: (_) {},
          themeMode: ThemeMode.light,
          onToggleTheme: () {},
          initialSnapshot: snap,
          initialOpenFile: '世界书/历史/事件/桃园结义/事件.txt',
          initialBottomExpanded: true,
          enableExternalPolling: false,
        ),
      ),
    );
    await tester.pumpAndSettle();

    // 1. 顶栏、56px 左导航轨、文件树、YAML 编辑器、底部面板与 24px 状态栏就绪，且可折叠展开左栏
    expect(find.byKey(const Key('ide-top-command-bar')), findsOneWidget);
    expect(find.byKey(const Key('wb-nav-rail')), findsOneWidget);
    expect(find.byKey(const Key('wb-status-bar')), findsOneWidget);
    expect(find.byKey(const Key('ide-explorer')), findsOneWidget);
    expect(find.byKey(const Key('ide-yaml-editor')), findsOneWidget);
    expect(find.byKey(const Key('ide-bottom-panel')), findsOneWidget);

    await tester.tap(find.byKey(const Key('ide-explorer-collapse')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-explorer')), findsNothing);
    await tester.tap(find.byKey(const Key('wb-toggle-sidebar')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-explorer')), findsOneWidget);

    // 2. 点击底部诊断直接打开第二个同名事件文件，验证父目录消歧（事件.txt (桃园结义) 与 事件.txt (黄巾起义)）
    await tester.tap(find.byKey(const Key('ide-diag-row-diag-2')));
    await tester.pumpAndSettle();
    expect(find.text('事件.txt (桃园结义)'), findsOneWidget);
    expect(find.text('事件.txt (黄巾起义)'), findsOneWidget);

    // 3. 切回桃园结义，切结构化表单并编辑标题，验证实时回写 YAML 与切签保活
    await tester.tap(
      find.byKey(const Key('ide-tab-世界书/历史/事件/桃园结义/事件.txt')),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('ide-view-form-btn')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-entity-form')), findsOneWidget);

    await tester.enterText(
      find.byKey(const Key('ide-form-field-事件标题')),
      '桃园三结义·修订',
    );
    await tester.pumpAndSettle();

    // 切到黄巾起义再切回桃园结义，确认缓冲与视图保活
    await tester.tap(
      find.byKey(const Key('ide-tab-世界书/历史/事件/黄巾起义/事件.txt')),
    );
    await tester.pumpAndSettle();
    await tester.tap(
      find.byKey(const Key('ide-tab-世界书/历史/事件/桃园结义/事件.txt')),
    );
    await tester.pumpAndSettle();

    // 切到双列 Diff 对比，验证改动可视化呈现
    await tester.tap(find.byKey(const Key('ide-view-diff-btn')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-diff-viewer')), findsOneWidget);

    // 切回 YAML 源码并触发语义引用自动补全浮窗
    await tester.tap(find.byKey(const Key('ide-view-yaml-btn')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('ide-yaml-autocomplete-btn')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-yaml-autocomplete-popup')), findsOneWidget);

    // 4. 打开 Ctrl/Cmd+P 语义命令面板，搜索「刘备」并跳转打开角色组文件
    await tester.tap(find.byKey(const Key('ide-command-palette-trigger')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-command-palette')), findsOneWidget);
    await tester.enterText(find.byKey(const Key('ide-palette-input')), '刘备');
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('ide-palette-item-0')));
    await tester.pumpAndSettle();
    expect(
      find.byKey(const Key('ide-tab-世界书/角色/刘备/角色组.yaml')),
      findsOneWidget,
    );

    // 5. 左侧「工具」面板：触发全库格式化预览
    await tester.tap(find.byKey(const Key('wb-rail-tools')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('wb-tool-format')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-diff-viewer')), findsOneWidget);
  });

  testWidgets(
    '平台分流铁律：桌面 OS（含窄窗 <840px）直入 IDE 欢迎页并统一进工作台，移动 OS 严守书架双态零 IDE 暴露',
    (WidgetTester tester) async {
      final gw = _InMemoryIdeGateway();
      const sampleWorld = WorldMeta(
        id: 'sanguo-bundled',
        title: '三国演义',
        subtitle: '东汉末年',
        sourceType: 'bundled',
        createdAt: '2026-12-06T00:00:00Z',
        updatedAt: '2026-12-06T00:00:00Z',
        activeSaveId: 'main',
        currentFloor: 0,
        currentTime: '中平001年04月02日',
        currentLocation: '涿县',
        pendingGrowthCount: 0,
        hasOriginCard: false,
        novelChapterCount: 0,
      );

      // 1. 移动 OS（forceDesktopShell: false）412×892：进入极简世界书架，零 IDE / 零终端暴露
      await tester.binding.setSurfaceSize(const Size(412, 892));
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        YggdrasillApp(
          gateway: gw,
          appDataDir: '/tmp/ygg-mobile-iso',
          initialSettings: defaultAppSettings(),
          initialWorlds: <WorldMeta>[sampleWorld],
          forceDesktopShell: false,
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byType(LibraryPage), findsOneWidget);
      expect(find.byType(IdeWelcomePage), findsNothing);
      expect(find.byKey(const Key('ide-welcome-open-local-btn')), findsNothing);
      expect(find.byKey(const Key('wb-nav-rail')), findsNothing);
      expect(find.byKey(const Key('wb-status-bar')), findsNothing);

      // 2. 桌面 OS（forceDesktopShell: true）窄窗 760×720（<840px）：绝不退化回手机书架，仍展示桌面 IDE 欢迎页
      await tester.binding.setSurfaceSize(const Size(760, 720));
      final desktopSettings = AppSettings(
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
            rootPath: '/workspace/sanguo',
            title: '三国演义本地仓',
            lastOpenedAt: '2026-12-06T00:00:00Z',
            fileCount: 744,
          ),
        ],
        allowEditBuiltinSkills: false,
      );
      await tester.pumpWidget(
        YggdrasillApp(
          gateway: gw,
          appDataDir: '/tmp/ygg-desktop-narrow',
          initialSettings: desktopSettings,
          initialWorlds: <WorldMeta>[sampleWorld],
          forceDesktopShell: true,
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byType(IdeWelcomePage), findsOneWidget);
      expect(find.byType(LibraryPage), findsNothing);
      expect(
        find.byKey(const Key('ide-welcome-open-local-btn')),
        findsOneWidget,
      );
      expect(
        find.byKey(const Key('ide-welcome-local-/workspace/sanguo')),
        findsOneWidget,
      );
      expect(
        find.byKey(const Key('ide-welcome-world-sanguo-bundled')),
        findsOneWidget,
      );

      // 3. 桌面 1440×900：点击内置体验世界《三国演义》同样直入统一 IdeShellPage 工作台
      await tester.binding.setSurfaceSize(const Size(1440, 900));
      await tester.pumpAndSettle();
      await tester.tap(
        find.byKey(const Key('ide-welcome-world-sanguo-bundled')),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('ide-shell-page')), findsOneWidget);
      expect(find.byKey(const Key('wb-nav-rail')), findsOneWidget);
      expect(find.byKey(const Key('wb-status-bar')), findsOneWidget);
    },
  );

  testWidgets('第 3 波收口：默认世界线回退称谓统一经 l10n（初始故事线）', (WidgetTester tester) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: YggTheme.light(),
        locale: const Locale('zh'),
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        supportedLocales: AppLocalizations.supportedLocales,
        home: Scaffold(
          body: NovelWorldRefSheet(
            povContext: const NovelPovContextModel(
              worldline: '',
              anchorTime: '纪元0001年01月01日',
              povMode: 'omniscient',
              povDisplayName: '',
              whatIfPremise: '',
              excludedFutureEventCount: 5,
              characters: <NovelVisibleCharacter>[],
              occurredEvents: <NovelVisibleEvent>[],
              messages: <LlmMessage>[],
            ),
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('初始故事线'), findsOneWidget);
  });

  testWidgets('桌面欢迎页与移动书架：移除常驻装入示例入口与旧空状态文案，内置示例菜单支持确认重置', (
    WidgetTester tester,
  ) async {
    const userWorld = WorldMeta(
      id: 'sandbox-user-1',
      title: '雾港纪行',
      subtitle: '海雾群岛',
      sourceType: 'sandbox',
      createdAt: '2026-12-25T00:00:00Z',
      updatedAt: '2026-12-25T00:00:00Z',
      activeSaveId: 'main',
      currentFloor: 3,
      currentTime: '纪元0001年02月01日',
      currentLocation: '灯塔港',
      pendingGrowthCount: 0,
      hasOriginCard: false,
      novelChapterCount: 0,
    );
    const bundledWorld = WorldMeta(
      id: 'sanguo-bundled',
      title: '三国演义',
      subtitle: '东汉末年',
      sourceType: 'bundled',
      createdAt: '2026-12-26T00:00:00Z',
      updatedAt: '2026-12-26T00:00:00Z',
      activeSaveId: 'main',
      currentFloor: 0,
      currentTime: '中平001年04月02日',
      currentLocation: '涿县',
      pendingGrowthCount: 0,
      hasOriginCard: false,
      novelChapterCount: 0,
    );
    const emptyBody = '可新建作品，或从角色卡、世界包导入。';
    const legacyEmptyBody = '可新建作品、导入角色卡或世界包，也可装入内置示例《三国演义》。';

    // 1. 桌面欢迎页：仅含普通用户作品时不再出现装入示例入口或字样，普通作品菜单无重置项
    await tester.binding.setSurfaceSize(const Size(1280, 820));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final desktopGw = _InMemoryIdeGateway()..worlds.add(userWorld);

    await tester.pumpWidget(
      KeyedSubtree(
        key: const ValueKey<String>('desktop-user-world'),
        child: YggdrasillApp(
          gateway: desktopGw,
          appDataDir: '/tmp/ygg-bundled-desktop-ui',
          initialSettings: defaultAppSettings(),
          initialWorlds: const <WorldMeta>[userWorld],
          forceDesktopShell: true,
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(
      find.byKey(const Key('ide-welcome-restore-bundled-btn')),
      findsNothing,
    );
    expect(
      find.byKey(const Key('library-restore-bundled-button')),
      findsNothing,
    );
    expect(find.text('装入《三国演义》'), findsNothing);
    await tester.tap(
      find.byKey(const Key('ide-welcome-world-menu-sandbox-user-1')),
    );
    await tester.pumpAndSettle();
    expect(find.text('重置示例作品'), findsNothing);
    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();

    // 2. 桌面欢迎页：作品列表为空时展示精简空状态，同样不再出现装入入口或旧文案
    final desktopEmptyGw = _InMemoryIdeGateway();
    await tester.pumpWidget(
      KeyedSubtree(
        key: const ValueKey<String>('desktop-empty'),
        child: YggdrasillApp(
          gateway: desktopEmptyGw,
          appDataDir: '/tmp/ygg-bundled-desktop-ui',
          initialSettings: defaultAppSettings(),
          initialWorlds: const <WorldMeta>[],
          forceDesktopShell: true,
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(
      find.byKey(const Key('ide-welcome-restore-bundled-btn')),
      findsNothing,
    );
    expect(find.text('装入《三国演义》'), findsNothing);
    expect(find.text(emptyBody), findsOneWidget);
    expect(find.text(legacyEmptyBody), findsNothing);

    // 3. 桌面欢迎页：初始含内置示例时，示例菜单「重置示例作品」及确认弹窗仍正常
    final desktopBundledGw = _InMemoryIdeGateway()..worlds.add(bundledWorld);
    await tester.pumpWidget(
      KeyedSubtree(
        key: const ValueKey<String>('desktop-bundled'),
        child: YggdrasillApp(
          gateway: desktopBundledGw,
          appDataDir: '/tmp/ygg-bundled-desktop-ui',
          initialSettings: defaultAppSettings(),
          initialWorlds: const <WorldMeta>[bundledWorld],
          forceDesktopShell: true,
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(
      find.byKey(const Key('ide-welcome-world-sanguo-bundled')),
      findsOneWidget,
    );
    await tester.tap(
      find.byKey(const Key('ide-welcome-world-menu-sanguo-bundled')),
    );
    await tester.pumpAndSettle();
    expect(
      find.byKey(const Key('ide-welcome-world-reset-bundled-sanguo-bundled')),
      findsOneWidget,
    );
    await tester.tap(
      find.byKey(const Key('ide-welcome-world-reset-bundled-sanguo-bundled')),
    );
    await tester.pumpAndSettle();
    expect(
      find.byKey(const Key('reset-bundled-confirm-dialog')),
      findsOneWidget,
    );
    expect(find.text('重置示例作品'), findsOneWidget);
    expect(
      find.text('将《三国演义》恢复为当前内置最新版本。你在该示例中的改动会被清除，其他作品不受影响。'),
      findsOneWidget,
    );
    await tester.tap(find.text('取消'));
    await tester.pumpAndSettle();
    expect(desktopBundledGw.installBundledCalls, 0);

    await tester.tap(
      find.byKey(const Key('ide-welcome-world-menu-sanguo-bundled')),
    );
    await tester.pumpAndSettle();
    await tester.tap(
      find.byKey(const Key('ide-welcome-world-reset-bundled-sanguo-bundled')),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('reset-bundled-confirm-btn')));
    await tester.pumpAndSettle();
    expect(desktopBundledGw.installBundledCalls, 1);

    // 4. 移动书架：仅含普通用户作品时不显示装入入口或字样，普通卡菜单无重置项
    await tester.binding.setSurfaceSize(const Size(412, 892));
    final mobileGw = _InMemoryIdeGateway()..worlds.add(userWorld);

    await tester.pumpWidget(
      KeyedSubtree(
        key: const ValueKey<String>('mobile-user-world'),
        child: YggdrasillApp(
          gateway: mobileGw,
          appDataDir: '/tmp/ygg-bundled-mobile-ui',
          initialSettings: defaultAppSettings(),
          initialWorlds: const <WorldMeta>[userWorld],
          forceDesktopShell: false,
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(
      find.byKey(const Key('library-restore-bundled-button')),
      findsNothing,
    );
    expect(
      find.byKey(const Key('ide-welcome-restore-bundled-btn')),
      findsNothing,
    );
    expect(find.text('装入《三国演义》'), findsNothing);
    await tester.tap(find.byKey(const Key('world-card-menu-sandbox-user-1')));
    await tester.pumpAndSettle();
    expect(find.text('重置示例作品'), findsNothing);
    await tester.tapAt(const Offset(10, 10));
    await tester.pumpAndSettle();

    // 5. 移动书架：空状态展示精简文案与新建/导入入口，无旧文案或装入按钮
    final mobileEmptyGw = _InMemoryIdeGateway();
    await tester.pumpWidget(
      KeyedSubtree(
        key: const ValueKey<String>('mobile-empty'),
        child: YggdrasillApp(
          gateway: mobileEmptyGw,
          appDataDir: '/tmp/ygg-bundled-mobile-ui',
          initialSettings: defaultAppSettings(),
          initialWorlds: const <WorldMeta>[],
          forceDesktopShell: false,
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(
      find.byKey(const Key('library-restore-bundled-button')),
      findsNothing,
    );
    expect(find.text('装入《三国演义》'), findsNothing);
    expect(find.text(emptyBody), findsOneWidget);
    expect(find.text(legacyEmptyBody), findsNothing);
    expect(find.byKey(const Key('library-new-world-button')), findsOneWidget);
    expect(find.byKey(const Key('library-import-button')), findsOneWidget);

    // 6. 移动书架：初始含内置示例时，示例卡菜单「重置示例作品」及确认弹窗仍正常
    final mobileBundledGw = _InMemoryIdeGateway()..worlds.add(bundledWorld);
    await tester.pumpWidget(
      KeyedSubtree(
        key: const ValueKey<String>('mobile-bundled'),
        child: YggdrasillApp(
          gateway: mobileBundledGw,
          appDataDir: '/tmp/ygg-bundled-mobile-ui',
          initialSettings: defaultAppSettings(),
          initialWorlds: const <WorldMeta>[bundledWorld],
          forceDesktopShell: false,
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('world-card-sanguo-bundled')), findsOneWidget);
    await tester.tap(find.byKey(const Key('world-card-menu-sanguo-bundled')));
    await tester.pumpAndSettle();
    await tester.tap(
      find.byKey(const Key('world-card-reset-bundled-sanguo-bundled')),
    );
    await tester.pumpAndSettle();
    expect(
      find.byKey(const Key('reset-bundled-confirm-dialog')),
      findsOneWidget,
    );
    expect(find.text('重置示例作品'), findsOneWidget);
    await tester.tap(find.byKey(const Key('reset-bundled-confirm-btn')));
    await tester.pumpAndSettle();
    expect(mobileBundledGw.installBundledCalls, 1);
  });

  testWidgets('双内置示例：英文首启装入 Camelot、中文首启装入 Three Kingdoms，作品库可互装并分别重置两张示例卡', (
    WidgetTester tester,
  ) async {
    final camelotBytes = File(
      'assets/bundled/camelot.generated.zip',
    ).readAsBytesSync();
    final sanguoBytes = File(
      'assets/bundled/sanguo.generated.zip',
    ).readAsBytesSync();

    // 1. 英文 UI 桌面端首启应装入 Camelot，并支持从示例菜单装入 Three Kingdoms 及分别重置
    await tester.binding.setSurfaceSize(const Size(1280, 820));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final enDesktopGw = _InMemoryIdeGateway();
    await tester.pumpWidget(
      KeyedSubtree(
        key: const ValueKey<String>('en-desktop-init'),
        child: YggdrasillApp(
          gateway: enDesktopGw,
          appDataDir: '/tmp/ygg-dual-bundled-en-desktop',
          initialLocale: const Locale('en'),
          initialSettings: defaultAppSettings(),
          forceDesktopShell: true,
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(enDesktopGw.initBundledZips, isNotEmpty);
    expect(enDesktopGw.initBundledZips.first, equals(camelotBytes));
    expect(
      find.byKey(const Key('ide-welcome-world-camelot-bundled')),
      findsOneWidget,
    );
    expect(
      find.byKey(const Key('ide-welcome-world-sanguo-bundled')),
      findsNothing,
    );

    // 打开示例菜单并装入另一套示例（Three Kingdoms）
    await tester.tap(find.byKey(const Key('ide-welcome-samples-menu-btn')));
    await tester.pumpAndSettle();
    await tester.tap(
      find.byKey(const Key('ide-welcome-sample-install-sanguo-bundled')),
    );
    await tester.pumpAndSettle();
    expect(enDesktopGw.installBundledCalls, 1);
    expect(enDesktopGw.installedBundledZips.last, equals(sanguoBytes));
    expect(
      find.byKey(const Key('ide-welcome-world-camelot-bundled')),
      findsOneWidget,
    );
    expect(
      find.byKey(const Key('ide-welcome-world-sanguo-bundled')),
      findsOneWidget,
    );

    // 分别重置 Camelot 与 Three Kingdoms
    await tester.tap(
      find.byKey(const Key('ide-welcome-world-menu-camelot-bundled')),
    );
    await tester.pumpAndSettle();
    await tester.tap(
      find.byKey(const Key('ide-welcome-world-reset-bundled-camelot-bundled')),
    );
    await tester.pumpAndSettle();
    expect(
      find.text(
        'Restore The Rise of Camelot to the bundled version. Local edits in this sample will be cleared; other projects are unaffected.',
      ),
      findsOneWidget,
    );
    await tester.tap(find.byKey(const Key('reset-bundled-confirm-btn')));
    await tester.pumpAndSettle();
    expect(enDesktopGw.installedBundledZips.last, equals(camelotBytes));

    await tester.tap(
      find.byKey(const Key('ide-welcome-world-menu-sanguo-bundled')),
    );
    await tester.pumpAndSettle();
    await tester.tap(
      find.byKey(const Key('ide-welcome-world-reset-bundled-sanguo-bundled')),
    );
    await tester.pumpAndSettle();
    expect(
      find.text(
        'Restore Romance of the Three Kingdoms to the bundled version. Local edits in this sample will be cleared; other projects are unaffected.',
      ),
      findsOneWidget,
    );
    await tester.tap(find.byKey(const Key('reset-bundled-confirm-btn')));
    await tester.pumpAndSettle();
    expect(enDesktopGw.installedBundledZips.last, equals(sanguoBytes));

    // 2. 中文 UI 移动端首启应装入 Three Kingdoms，并支持从示例菜单装入 Camelot 及分别重置
    await tester.binding.setSurfaceSize(const Size(412, 892));
    final zhMobileGw = _InMemoryIdeGateway();
    await tester.pumpWidget(
      KeyedSubtree(
        key: const ValueKey<String>('zh-mobile-init'),
        child: YggdrasillApp(
          gateway: zhMobileGw,
          appDataDir: '/tmp/ygg-dual-bundled-zh-mobile',
          initialLocale: const Locale('zh'),
          initialSettings: defaultAppSettings(),
          forceDesktopShell: false,
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(zhMobileGw.initBundledZips, isNotEmpty);
    expect(zhMobileGw.initBundledZips.first, equals(sanguoBytes));
    expect(find.byKey(const Key('world-card-sanguo-bundled')), findsOneWidget);
    expect(find.byKey(const Key('world-card-camelot-bundled')), findsNothing);

    await tester.tap(find.byKey(const Key('library-samples-menu-btn')));
    await tester.pumpAndSettle();
    await tester.tap(
      find.byKey(const Key('library-sample-install-camelot-bundled')),
    );
    await tester.pumpAndSettle();
    expect(zhMobileGw.installBundledCalls, 1);
    expect(zhMobileGw.installedBundledZips.last, equals(camelotBytes));
    expect(find.byKey(const Key('world-card-sanguo-bundled')), findsOneWidget);
    expect(find.byKey(const Key('world-card-camelot-bundled')), findsOneWidget);

    await tester.tap(find.byKey(const Key('world-card-menu-camelot-bundled')));
    await tester.pumpAndSettle();
    await tester.tap(
      find.byKey(const Key('world-card-reset-bundled-camelot-bundled')),
    );
    await tester.pumpAndSettle();
    expect(
      find.text('将《卡美洛的崛起》恢复为当前内置最新版本。你在该示例中的改动会被清除，其他作品不受影响。'),
      findsOneWidget,
    );
    await tester.tap(find.byKey(const Key('reset-bundled-confirm-btn')));
    await tester.pumpAndSettle();
    expect(zhMobileGw.installedBundledZips.last, equals(camelotBytes));

    await tester.tap(find.byKey(const Key('world-card-menu-sanguo-bundled')));
    await tester.pumpAndSettle();
    await tester.tap(
      find.byKey(const Key('world-card-reset-bundled-sanguo-bundled')),
    );
    await tester.pumpAndSettle();
    expect(
      find.text('将《三国演义》恢复为当前内置最新版本。你在该示例中的改动会被清除，其他作品不受影响。'),
      findsOneWidget,
    );
    await tester.tap(find.byKey(const Key('reset-bundled-confirm-btn')));
    await tester.pumpAndSettle();
    expect(zhMobileGw.installedBundledZips.last, equals(sanguoBytes));
  });

  test('UI 源码（lib/features/**、lib/widgets/**、lib/theme/** 与 lib/app.dart）严格 0 处非注释硬编码中文', () {
    final cjk = RegExp(r'[\u4e00-\u9fff]');
    final hits = <String>[];
    final targets = <File>[
      File('lib/app.dart'),
      for (final dir in <String>['lib/features', 'lib/widgets', 'lib/theme'])
        if (Directory(dir).existsSync())
          ...Directory(dir)
              .listSync(recursive: true)
              .whereType<File>()
              .where((f) => f.path.endsWith('.dart')),
    ];
    for (final file in targets) {
      final lines = file.readAsLinesSync();
      for (var i = 0; i < lines.length; i++) {
        final codeOnly = lines[i].replaceFirst(RegExp(r'//.*$'), '');
        if (cjk.hasMatch(codeOnly)) {
          hits.add('${file.path}:${i + 1}: ${codeOnly.trim()}');
        }
      }
    }
    expect(hits, isEmpty, reason: '发现 UI 源码非注释硬编码中文：\n${hits.join('\n')}');
  });

  testWidgets('来源资料与作者资料展示、导入来源资料、只读预览、打开所在文件夹及新建弹窗说明', (
    WidgetTester tester,
  ) async {
    final tmp = Directory.systemTemp.createTempSync('ygg-source-ui-');
    final workDir = Directory('${tmp.path}/work')..createSync(recursive: true);
    final importFile = File('${tmp.path}/第一卷.txt')
      ..writeAsStringSync('第一章 晨雾漫过渡口。\n');
    final authorFile = File('${workDir.path}/作者资料/通读/总账.yaml')
      ..parent.createSync(recursive: true)
      ..writeAsStringSync('卷次: 第一卷\n');
    expect(authorFile.existsSync(), isTrue);
    addTearDown(() => tmp.deleteSync(recursive: true));

    final gw = _DiskBackedIdeGateway(workDir);
    final revealed = <String>[];

    await tester.binding.setSurfaceSize(const Size(1440, 900));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    await tester.pumpWidget(
      YggdrasillApp(
        gateway: gw,
        appDataDir: '${tmp.path}/app_data',
        initialSettings: defaultAppSettings(),
        homeOverride: IdeShellPage(
          gateway: gw,
          appDataDir: '${tmp.path}/app_data',
          settings: defaultAppSettings(),
          onSettingsUpdated: (_) {},
          themeMode: ThemeMode.light,
          onToggleTheme: () {},
          initialSnapshot: gw.buildSnapshot(),
          initialOpenFile: '世界书/历史/事件/桃园结义/事件.txt',
          enableExternalPolling: false,
          onRevealFolderOverride: revealed.add,
          onPickImportSourcesOverride: () async => <String>[importFile.path],
        ),
      ),
    );
    await tester.pumpAndSettle();

    // 文件面板显示「作者资料」分区，且检查输入不包含 作者资料/
    expect(find.text('作者资料'), findsOneWidget);
    expect(find.byKey(const Key('ide-explorer-import-sources')), findsOneWidget);
    expect(find.byKey(const Key('ide-explorer-reveal-folder')), findsOneWidget);
    expect(gw.lastInspectedFilesJson, isNotNull);
    final inspectedBefore =
        jsonDecode(gw.lastInspectedFilesJson!) as Map<String, dynamic>;
    expect(inspectedBefore.keys.any((k) => k.startsWith('作者资料/')), isFalse);

    // 点击「导入来源资料」后文件落盘至 <root>/来源资料/、自动展开并弹出提示
    await tester.tap(find.byKey(const Key('ide-explorer-import-sources')));
    final copied = File('${workDir.path}/来源资料/第一卷.txt');
    for (var i = 0; i < 50 && !copied.existsSync(); i++) {
      await tester.pump();
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 10)),
      );
    }
    await tester.pumpAndSettle();
    expect(copied.existsSync(), isTrue);
    expect(copied.readAsStringSync(), '第一章 晨雾漫过渡口。\n');
    expect(find.text('来源资料'), findsOneWidget);
    expect(find.byKey(const Key('ide-tree-file-来源资料/第一卷.txt')), findsOneWidget);
    expect(find.text('已导入来源资料至当前作品（共 1 个文件）'), findsOneWidget);

    // 打开 来源资料/ 文件应使用只读视图，隐藏表单切换，禁用保存与格式化
    await tester.tap(find.byKey(const Key('ide-tree-file-来源资料/第一卷.txt')));
    await tester.pumpAndSettle();
    expect(
      find.byKey(const Key('ide-source-readonly-viewer')),
      findsOneWidget,
    );
    expect(find.byKey(const Key('ide-view-form-btn')), findsNothing);
    final saveBtn = tester.widget<FilledButton>(
      find.byKey(const Key('ide-save-file-button')),
    );
    expect(saveBtn.onPressed, isNull);

    // 确认 _effectiveFilesForInspect 仍过滤 来源资料/ 与 作者资料/
    final inspectedAfter =
        jsonDecode(gw.lastInspectedFilesJson!) as Map<String, dynamic>;
    expect(inspectedAfter.keys.any((k) => k.startsWith('来源资料/')), isFalse);
    expect(inspectedAfter.keys.any((k) => k.startsWith('作者资料/')), isFalse);

    // 文件面板与命令面板均触发「打开所在文件夹」
    await tester.tap(find.byKey(const Key('ide-explorer-reveal-folder')));
    await tester.pumpAndSettle();
    expect(revealed, <String>[workDir.path]);

    await tester.tap(find.byKey(const Key('ide-command-palette-trigger')));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.byKey(const Key('ide-palette-input')),
      '>打开所在文件夹',
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('ide-palette-item-0')));
    await tester.pumpAndSettle();
    expect(revealed, <String>[workDir.path, workDir.path]);

    // 顶栏作品切换菜单触发「打开所在文件夹」
    await tester.tap(find.byKey(const Key('ide-project-switcher')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-menu-reveal-folder')), findsOneWidget);
    await tester.tap(find.byKey(const Key('ide-menu-reveal-folder')));
    await tester.pumpAndSettle();
    expect(revealed, <String>[workDir.path, workDir.path, workDir.path]);

    // 桌面欢迎页：本地作品与应用内作品菜单「打开所在文件夹」+ 新建作品弹窗存储说明
    final welcomeRevealed = <String>[];
    final appDataDir = '${tmp.path}/welcome_data';
    const sampleWorld = WorldMeta(
      id: 'world-abc',
      title: '潮汐灯塔',
      subtitle: '港城',
      sourceType: 'sandbox',
      createdAt: '2026-12-29T00:00:00Z',
      updatedAt: '2026-12-29T00:00:00Z',
      activeSaveId: 'main',
      currentFloor: 0,
      currentTime: '',
      currentLocation: '',
      pendingGrowthCount: 0,
      hasOriginCard: false,
      novelChapterCount: 0,
    );
    final welcomeSettings = AppSettings(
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
          rootPath: '/local/my-novel',
          title: '山居笔记',
          lastOpenedAt: '2026-12-29T01:00:00Z',
          fileCount: 12,
        ),
      ],
      allowEditBuiltinSkills: false,
    );

    await tester.pumpWidget(
      KeyedSubtree(
        key: const ValueKey<String>('welcome-reveal-test'),
        child: YggdrasillApp(
          gateway: gw,
          appDataDir: appDataDir,
          initialSettings: welcomeSettings,
          forceDesktopShell: true,
          homeOverride: IdeWelcomePage(
            gateway: gw,
            appDataDir: appDataDir,
            settings: welcomeSettings,
            onSettingsUpdated: (_) {},
            themeMode: ThemeMode.light,
            onToggleTheme: () {},
            initialWorlds: const <WorldMeta>[sampleWorld],
            onRevealFolderOverride: welcomeRevealed.add,
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const Key('ide-welcome-local-work-menu')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('打开所在文件夹'));
    await tester.pumpAndSettle();

    await tester.tap(
      find.byKey(const Key('ide-welcome-world-menu-world-abc')),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('打开所在文件夹'));
    await tester.pumpAndSettle();

    expect(welcomeRevealed, <String>[
      '/local/my-novel',
      '$appDataDir${Platform.pathSeparator}worlds${Platform.pathSeparator}world-abc${Platform.pathSeparator}files',
    ]);

    await tester.tap(find.byKey(const Key('ide-welcome-new-local-btn')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('new-work-storage-note')), findsOneWidget);
    expect(
      find.text(
        '未指定本地目录时，作品保存在应用数据目录中；创建后可随时点击「打开所在文件夹」或「导入来源资料」放入文件。',
      ),
      findsOneWidget,
    );
  });

  testWidgets('诊断面板重新校验按钮：外部删除收口幽灵标签、保留脏缓冲并同步表单', (
    WidgetTester tester,
  ) async {
    final gw = _DiagRefreshTestGateway()
      ..files[_diagPathC] = _diagPathCInitial
      ..ghostDiagnosticPaths.add(_diagPathA);
    await _pumpDiagRefreshShell(tester, gw, enableExternalPolling: false);
    await _prepareDiagRefreshScenario(tester, gw);
    expect(find.byKey(const Key('ide-diag-row-ghost-old-error')), findsOneWidget);

    gw.files.remove(_diagPathA);
    gw.files.remove(_diagPathB);
    gw.files[_diagPathC] = _diagPathCRewritten;

    await tester.tap(find.byKey(const Key('ide-diag-refresh-button')));
    await tester.pumpAndSettle();

    _expectDiagRefreshSettled(tester, gw);
  });

  testWidgets('外部轮询删除/改写同样收口幽灵标签、保留脏缓冲并同步表单', (
    WidgetTester tester,
  ) async {
    final gw = _DiagRefreshTestGateway()
      ..files[_diagPathC] = _diagPathCInitial
      ..ghostDiagnosticPaths.add(_diagPathA);
    await _pumpDiagRefreshShell(tester, gw, enableExternalPolling: true);
    await _prepareDiagRefreshScenario(tester, gw);
    expect(find.byKey(const Key('ide-diag-row-ghost-old-error')), findsOneWidget);

    gw.files.remove(_diagPathA);
    gw.files.remove(_diagPathB);
    gw.files[_diagPathC] = _diagPathCRewritten;
    gw.queuePollChanges(
      modified: const <String>[_diagPathC],
      deleted: const <String>[_diagPathA, _diagPathB],
    );

    await tester.pump(const Duration(seconds: 4));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 600));
    await tester.pumpAndSettle();

    _expectDiagRefreshSettled(tester, gw);

    await tester.pumpWidget(const SizedBox.shrink());
    await tester.pump();
  });

  testWidgets('底部诊断栏刷新按钮仅在诊断页签显示且巡检中禁用', (
    WidgetTester tester,
  ) async {
    var activeTab = IdeBottomTab.diagnostics;
    var isInspecting = false;
    var taps = 0;
    late StateSetter setPanelState;

    await tester.pumpWidget(
      MaterialApp(
        theme: YggTheme.light(),
        locale: const Locale('zh'),
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        supportedLocales: AppLocalizations.supportedLocales,
        home: Scaffold(
          body: StatefulBuilder(
            builder: (BuildContext context, StateSetter setState) {
              setPanelState = setState;
              return SizedBox(
                height: 300,
                child: IdeBottomPanel(
                  activeTab: activeTab,
                  onTabChanged: (IdeBottomTab tab) =>
                      setState(() => activeTab = tab),
                  diagnostics: const <IdeDiagnostic>[],
                  toolRun: null,
                  onJumpToDiagnostic: (_) {},
                  onInspectToolDiff: (_) {},
                  onApplyToolRun: () {},
                  onClearToolRun: () {},
                  onCollapse: () {},
                  onRefreshDiagnostics: () => taps++,
                  isInspecting: isInspecting,
                ),
              );
            },
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    final refreshFinder = find.byKey(const Key('ide-diag-refresh-button'));
    expect(refreshFinder, findsOneWidget);
    final button = tester.widget<YggChromeIconButton>(refreshFinder);
    expect(button.tooltip, '重新校验');
    expect(button.icon, YggIcons.refresh);
    expect(button.size, 26);
    expect(button.iconSize, 14);
    expect(button.onPressed, isNotNull);

    await tester.tap(refreshFinder);
    await tester.pumpAndSettle();
    expect(taps, 1);

    setPanelState(() => isInspecting = true);
    await tester.pump();
    expect(
      tester.widget<YggChromeIconButton>(refreshFinder).onPressed,
      isNull,
    );
    await tester.tap(refreshFinder, warnIfMissed: false);
    await tester.pumpAndSettle();
    expect(taps, 1);

    await tester.tap(find.byKey(const Key('ide-bottom-tab-tool-output')));
    await tester.pumpAndSettle();
    expect(refreshFinder, findsNothing);

    setPanelState(() {
      isInspecting = false;
      activeTab = IdeBottomTab.diagnostics;
    });
    await tester.pumpAndSettle();
    expect(refreshFinder, findsOneWidget);
    expect(
      tester.widget<YggChromeIconButton>(refreshFinder).onPressed,
      isNotNull,
    );
  });

  testWidgets('非空有存档作品导入角色卡弹出冲突确认窗并按模式分发，作品切换菜单支持导入新作品', (
    WidgetTester tester,
  ) async {
    await tester.binding.setSurfaceSize(const Size(1280, 820));
    addTearDown(() => tester.binding.setSurfaceSize(null));

    final gw = _CardMergeTestGateway();
    final settings = AppSettings(
      themeMode: 'light',
      themePreset: 'gallery',
      fontSize: 16,
      lineHeight: 1.75,
      primaryModel: defaultAppSettings().primaryModel,
      separateBookkeeper: false,
      bookkeeperModel: defaultAppSettings().bookkeeperModel,
      bookkeeperResponseMode: 'prompt_json',
      recentLocalProjects: const <RecentLocalProject>[],
      allowEditBuiltinSkills: false,
    );

    await tester.pumpWidget(
      MaterialApp(
        theme: YggTheme.light(),
        locale: const Locale('zh'),
        localizationsDelegates: AppLocalizations.localizationsDelegates,
        supportedLocales: AppLocalizations.supportedLocales,
        home: IdeShellPage(
          gateway: gw,
          appDataDir: '/virtual/app_data',
          settings: settings,
          onSettingsUpdated: (_) {},
          themeMode: ThemeMode.light,
          onToggleTheme: () {},
          initialRootPath: '/virtual/sanguo',
          initialSnapshot: gw.buildSnapshot(),
          initialSidebarExpanded: true,
          initialSidebarSection: WorkbenchSidebarSection.tools,
          enableExternalPolling: false,
          onPickCardOverride: () async => '/virtual/incoming_card.json',
          onPickNewWorkOverride: () async => '/virtual/new_work_card.png',
        ),
      ),
    );
    await tester.pumpAndSettle();

    // 1. 点击「工具 -> 导入角色卡…」应先预检并弹窗，绝不静默写入
    await tester.tap(find.byKey(const Key('wb-tool-import-card')));
    await tester.pumpAndSettle();
    expect(gw.previewCalls, 1);
    expect(gw.importWithModeCalls, isEmpty);
    expect(find.byKey(const Key('card-import-conflict-dialog')), findsOneWidget);
    expect(find.byKey(const Key('card-import-notice-banner')), findsOneWidget);
    expect(find.textContaining('2 个存档'), findsOneWidget);
    expect(find.textContaining('4 项同名冲突'), findsOneWidget);
    expect(find.text('苏晚晴'), findsOneWidget);
    expect(find.text('地点：星图图书馆'), findsOneWidget);
    expect(find.text('世界背景：校园地理'), findsOneWidget);
    expect(find.text('文风：现代文风'), findsOneWidget);

    // 取消不写入
    await tester.tap(find.text('取消'));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('card-import-conflict-dialog')), findsNothing);
    expect(gw.importWithModeCalls, isEmpty);

    // 2. 默认选中「并入当前作品」+「跳过同名项」
    await tester.tap(find.byKey(const Key('wb-tool-import-card')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('card-import-confirm-btn')));
    await tester.pumpAndSettle();
    expect(gw.importWithModeCalls, <String>['merge_skip']);

    // 3. 切换「加后缀共存」
    await tester.tap(find.byKey(const Key('wb-tool-import-card')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('card-import-conflict-rename')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('card-import-confirm-btn')));
    await tester.pumpAndSettle();
    expect(gw.importWithModeCalls, <String>['merge_skip', 'merge_rename']);

    // 4. 切换「覆盖同名内容」，确认按钮切换警示文案
    await tester.tap(find.byKey(const Key('wb-tool-import-card')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('card-import-mode-overwrite')));
    await tester.pumpAndSettle();
    expect(find.text('确认覆盖'), findsOneWidget);
    await tester.tap(find.byKey(const Key('card-import-confirm-btn')));
    await tester.pumpAndSettle();
    expect(gw.importWithModeCalls, <String>[
      'merge_skip',
      'merge_rename',
      'overwrite',
    ]);

    // 5. 切换「新建独立作品」触发 packageImportCard 并切换工作区
    await tester.tap(find.byKey(const Key('wb-tool-import-card')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const Key('card-import-mode-new-work')));
    await tester.pumpAndSettle();
    expect(find.text('新建作品'), findsOneWidget);
    await tester.tap(find.byKey(const Key('card-import-confirm-btn')));
    await tester.pumpAndSettle();
    expect(gw.importedCardPaths, <String>['/virtual/incoming_card.json']);
    expect(gw.openedSandboxWorldIds, <String>['world-new-1']);

    // 6. 左上角作品切换菜单「导入新作品…」直接导入为新作品并切换
    await tester.tap(find.byKey(const Key('ide-project-switcher')));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('ide-menu-import-new-work')), findsOneWidget);
    await tester.tap(find.byKey(const Key('ide-menu-import-new-work')));
    await tester.pumpAndSettle();
    expect(gw.importedCardPaths, <String>[
      '/virtual/incoming_card.json',
      '/virtual/new_work_card.png',
    ]);
    expect(gw.openedSandboxWorldIds, <String>['world-new-1', 'world-new-2']);
  });
}

class _CardMergeTestGateway extends _InMemoryIdeGateway {
  int previewCalls = 0;
  final List<String> importWithModeCalls = <String>[];
  final List<String> importedCardPaths = <String>[];
  final List<String> openedSandboxWorldIds = <String>[];
  int _nextWorldSeq = 1;

  @override
  Future<String> workspacePreviewCardImport({
    required String appDataDir,
    required String cardPath,
    required String targetDir,
    String? worldId,
  }) async {
    previewCalls++;
    return jsonEncode(<String, Object?>{
      'ok': true,
      'cardTitle': '海雾新篇',
      'cardForm': 'multi_or_world',
      'isEmptyTarget': false,
      'saveCount': 2,
      'hasProgressSave': true,
      'incoming': <String, Object?>{
        'roles': const <String>['苏晚晴', '周明远'],
        'entries': const <String>['地点：星图图书馆', '地点：观潮长廊'],
        'settings': const <String>['世界背景：校园地理'],
        'presets': const <String>['文风：现代文风'],
        'counts': <String, int>{
          'roles': 2,
          'entries': 2,
          'settings': 1,
          'presets': 1,
          'total': 6,
        },
      },
      'conflicts': <String, Object?>{
        'roles': const <String>['苏晚晴'],
        'entries': const <String>['地点：星图图书馆'],
        'settings': const <String>['世界背景：校园地理'],
        'presets': const <String>['文风：现代文风'],
        'total': 4,
      },
    });
  }

  @override
  Future<String> workspaceImportCardWithMode({
    required String cardPath,
    required String targetDir,
    String optionsJson = '{}',
  }) async {
    final map = jsonDecode(optionsJson) as Map<String, dynamic>;
    final mode = (map['mode'] ?? '').toString();
    importWithModeCalls.add(mode);
    return jsonEncode(<String, Object?>{
      'ok': true,
      'rootPath': targetDir,
      'title': '海雾新篇',
      'cardForm': 'multi_or_world',
      'mode': mode,
      'fileCount': 8,
      'deletedCount': mode == 'overwrite' ? 1 : 0,
      'stats': <String, int>{
        'writtenCount': 8,
        'skippedCount': mode == 'merge_skip' ? 4 : 0,
        'renamedCount': mode == 'merge_rename' ? 4 : 0,
        'overwrittenCount': mode == 'overwrite' ? 4 : 0,
      },
    });
  }

  @override
  Future<WorldMeta> packageImportCard({
    required String appDataDir,
    required String filePath,
  }) async {
    importedCardPaths.add(filePath);
    final id = 'world-new-${_nextWorldSeq++}';
    final meta = WorldMeta(
      id: id,
      title: '独立新作品',
      subtitle: '角色卡',
      sourceType: 'imported_card',
      createdAt: '2026-12-30T00:00:00Z',
      updatedAt: '2026-12-30T00:00:00Z',
      activeSaveId: 'save-1',
      currentFloor: 0,
      currentTime: '',
      currentLocation: '',
      pendingGrowthCount: 0,
      hasOriginCard: false,
      novelChapterCount: 0,
    );
    worlds.add(meta);
    return meta;
  }

  @override
  Future<String> workspaceOpenSandboxWorld({
    required String appDataDir,
    required String worldId,
  }) async {
    openedSandboxWorldIds.add(worldId);
    final snap = buildSnapshot();
    return jsonEncode(<String, Object?>{
      'ok': true,
      'rootPath': '/virtual/worlds/$worldId/files',
      'title': '独立新作品',
      'fileCount': snap.fileCount,
      'nodes': snap.nodes
          .map(
            (n) => <String, Object?>{
              'path': n.path,
              'name': n.name,
              'section': n.section,
              'is_dir': n.isDir,
              'size': n.size,
              'fingerprint': n.fingerprint,
            },
          )
          .toList(),
      'files': snap.files,
      'fingerprints': snap.fingerprints,
      'recentProjects': const <Object>[],
    });
  }
}
