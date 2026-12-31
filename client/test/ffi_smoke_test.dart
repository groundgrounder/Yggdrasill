import 'dart:convert';
import 'dart:io';

import 'package:flutter_rust_bridge/flutter_rust_bridge_for_generated.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/bridge/ygg_bridge.dart';
import 'package:yggdrasill_client/models/ide_visual_models.dart';
import 'package:yggdrasill_client/models/sync_models.dart';

String _resolveHostNativeLib() {
  final fileName = Platform.isMacOS
      ? 'libygg_rust_core.dylib'
      : Platform.isWindows
      ? 'ygg_rust_core.dll'
      : 'libygg_rust_core.so';

  final releaseOnly = Platform.environment['YGG_FFI_RELEASE'] == '1';
  final candidates = <String>[
    if (!releaseOnly) 'rust/target/debug/$fileName',
    'rust/target/release/$fileName',
  ];
  for (final rel in candidates) {
    final file = File(rel);
    if (file.existsSync()) return file.absolute.path;
  }
  throw StateError(
    'Host native library $fileName not found (run cargo build in client/rust first)',
  );
}

void main() {
  late FrbYggEngineGateway gateway;

  setUpAll(() async {
    final libPath = _resolveHostNativeLib();
    await FrbYggEngineGateway.ensureInitialized(
      externalLibrary: ExternalLibrary.open(libPath),
    );
    gateway = FrbYggEngineGateway();
  });

  test(
    'Dart → Rust (FRB) → QuickJS engine_info & sandbox self-check smoke',
    () async {
      final info = await gateway.getEngineInfo();
      expect(info.quickjsReady, isTrue);
      expect(info.engineVersion, isNotEmpty);
      expect(info.bundleSha256.length, 64);
      expect(info.bundleBytes.toInt(), greaterThan(100000));

      final report = await runBootstrapSelfCheck(gateway);
      expect(report.initialFloor, 0);
      expect(report.sandboxFileCount, greaterThanOrEqualTo(6));
      expect(report.currentTime, '纪元0001年01月01日');
      expect(report.renderedCharCount, greaterThan(500));
      expect(report.checkErrors, 0);
      expect(report.renderedExcerpt, contains('<协议>'));

      final raw = await gateway.playInitSandbox('{}');
      final decoded = jsonDecode(raw) as Map<String, dynamic>;
      expect(decoded['ok'], isTrue);
    },
  );

  test(
    'Release FRB round-trips WebDAV configuration and converts a desktop work',
    () async {
      final tmp = await Directory.systemTemp.createTemp('ygg-sync-ffi-');
      addTearDown(() => tmp.delete(recursive: true));
      final appDataDir = '${tmp.path}/app';
      final project = '${tmp.path}/work';
      final initial = await gateway.syncLoadConfig(appDataDir);
      expect(initial.enabled, isFalse);
      expect(initial.encryptWorks, isFalse);
      expect(initial.syncOnStartup, isFalse);
      await gateway.syncSaveConfig(
        appDataDir,
        const WebDavConfig(
          enabled: true,
          endpointUrl: 'https://dav.example.test/work',
          username: 'fixture-user',
          password: 'fixture-password',
          passphrase: 'fixture-passphrase',
          syncOnStartup: true,
          encryptWorks: true,
        ),
      );
      final config = await gateway.syncLoadConfig(appDataDir);
      expect(config.password, 'fixture-password');
      expect(config.passphrase, 'fixture-passphrase');
      expect(
        config.configured && config.syncOnStartup && config.encryptWorks,
        isTrue,
      );

      await gateway.storageInitWorkspace(appDataDir: appDataDir);
      await gateway.workspaceInitLocalProject(
        appDataDir: appDataDir,
        rootPath: project,
        title: '渡口札记',
      );
      await gateway.workspacePrepareLocalPlaySession(
        appDataDir: appDataDir,
        rootPath: project,
        reloadWorldbook: false,
      );
      final chapter = await File('$project/小说/章节.md').create(recursive: true);
      await chapter.writeAsString('潮声远了。');
      final meta = await gateway.storageConvertLocalToManaged(
        appDataDir,
        project,
      );
      expect(meta.title, '渡口札记');
      expect(meta.sourceType, 'converted_local');
      expect(await chapter.readAsString(), '潮声远了。');
      expect(
        await File(
          '$appDataDir/worlds/${meta.id}/files/小说/章节.md',
        ).readAsString(),
        '潮声远了。',
      );
      expect(
        (await gateway.storageListSaves(
          appDataDir: appDataDir,
          worldId: meta.id,
        )).length,
        1,
      );
      expect(await File('$project/meta.json').exists(), isFalse);
      final storageSettings = await File(
        '$appDataDir/settings.json',
      ).readAsString();
      expect(storageSettings, isNot(contains('fixture-password')));
      expect(storageSettings, isNot(contains('fixture-passphrase')));
    },
  );

  test(
    'Dart → Rust (FRB) storage init with bundled Sanguo & world graph',
    () async {
      final tmpDir = await Directory.systemTemp.createTemp('ygg-ffi-storage-');
      addTearDown(() async {
        if (tmpDir.existsSync()) await tmpDir.delete(recursive: true);
      });

      final sanguoBytes = await File(
        'assets/bundled/sanguo.generated.zip',
      ).readAsBytes();
      final worlds = await gateway.storageInitWorkspace(
        appDataDir: tmpDir.path,
        bundledSanguoZip: sanguoBytes,
      );
      expect(worlds.length, 1);
      expect(worlds.first.sourceType, 'bundled');
      expect(worlds.first.title, contains('三国演义'));

      final worldFilesDir = '${tmpDir.path}/worlds/${worlds.first.id}/files';
      expect(
        File('$worldFilesDir/worldbook/settings/space.yaml').existsSync(),
        isTrue,
      );
      expect(File('$worldFilesDir/maps/天下.svg').existsSync(), isTrue);
      expect(File('$worldFilesDir/maps/司隶.svg').existsSync(), isTrue);
      expect(File('$worldFilesDir/maps/幽州.svg').existsSync(), isTrue);
      expect(File('$worldFilesDir/maps/洛阳.svg').existsSync(), isTrue);
      expect(File('$worldFilesDir/maps/涿郡.svg').existsSync(), isTrue);

      final graphRaw = await gateway.storageInspectWorldGraph(
        appDataDir: tmpDir.path,
        worldId: worlds.first.id,
      );
      final graph = jsonDecode(graphRaw) as Map<String, dynamic>;
      expect(graph['ok'], isTrue);
      expect((graph['events'] as List).length, greaterThanOrEqualTo(10));
      expect((graph['characters'] as List).length, greaterThanOrEqualTo(10));
    },
    timeout: const Timeout(Duration(seconds: 60)),
  );

  test(
    'Dart → Rust (FRB) NovelWriter POV context, consistency check, and EPUB 3 export',
    () async {
      final tmpDir = await Directory.systemTemp.createTemp('ygg-ffi-novel-');
      addTearDown(() async {
        if (tmpDir.existsSync()) await tmpDir.delete(recursive: true);
      });

      final sanguoBytes = await File(
        'assets/bundled/sanguo.generated.zip',
      ).readAsBytes();
      final worlds = await gateway.storageInitWorkspace(
        appDataDir: tmpDir.path,
        bundledSanguoZip: sanguoBytes,
      );
      final worldId = worlds.first.id;

      final createdRaw = await gateway.novelCreateChapter(
        appDataDir: tmpDir.path,
        worldId: worldId,
        branchId: 'main',
        title: '第一章 · 涿县榜前',
        anchorJson: jsonEncode(<String, Object?>{
          'anchor_time': '中平001年04月02日',
          'pov_group_id': '刘备',
          'scene_outline': '刘备在涿县招军榜文前感慨时局。',
        }),
        initialContent: '中平元年四月，涿县城中风尘微起。刘备驻足榜前，长叹一声。',
      );
      final created = jsonDecode(createdRaw) as Map<String, dynamic>;
      final chapterId = created['active_chapter_id'] as String;
      expect(chapterId, isNotEmpty);

      final povRaw = await gateway.novelPreparePovContext(
        appDataDir: tmpDir.path,
        worldId: worldId,
        chapterId: chapterId,
        instruction: '',
      );
      final pov = jsonDecode(povRaw) as Map<String, dynamic>;
      expect(pov['ok'], isTrue);
      expect((pov['excludedFutureEventCount'] as num).toInt(), greaterThan(0));

      final checkRaw = await gateway.novelCheckChapterConsistency(
        appDataDir: tmpDir.path,
        worldId: worldId,
        chapterId: chapterId,
        chapterText: '刘备想起中平003年08月15日的战事。',
      );
      final check = jsonDecode(checkRaw) as Map<String, dynamic>;
      expect(check['ok'], isTrue);
      expect((check['deterministicIssues'] as List), isNotEmpty);

      final epubPath = '${tmpDir.path}/sanguo_novel.epub';
      final exported = await gateway.novelExportBook(
        appDataDir: tmpDir.path,
        worldId: worldId,
        format: 'epub',
        scope: 'main',
        outputPath: epubPath,
      );
      expect(exported.chapterCount, 1);
      expect(exported.bytes.toInt(), greaterThan(400));
      expect(File(epubPath).existsSync(), isTrue);

      // 验证标准 novel/ 目录格式已落盘
      expect(chapterId, startsWith('chapters/'));
      expect(chapterId, endsWith('.md'));
      expect(
        File('${tmpDir.path}/worlds/$worldId/files/novel/book.yaml').existsSync(),
        isTrue,
      );

      // 验证章末记账回写世界书（dry_run 预览 + 真实写入 + 章节 已记账: true）
      final syncPromptRaw = await gateway.novelPrepareSyncPrompt(
        appDataDir: tmpDir.path,
        worldId: worldId,
        chapterId: chapterId,
      );
      final syncPrompt = jsonDecode(syncPromptRaw) as Map<String, dynamic>;
      expect(syncPrompt['ok'], isTrue);
      final locs =
          ((syncPrompt['knownIds'] as Map)['libraries'] as Map)['地点'] as List;
      final parentLoc = locs
          .map((e) => e.toString())
          .firstWhere(
            (e) => e.contains('涿'),
            orElse: () => locs.first.toString(),
          );
      final proposalJson = jsonEncode(<String, Object?>{
        'newRoles': const <Object>[],
        'newEntries': <Map<String, Object?>>[
          <String, Object?>{
            '库名': '地点',
            'id': '清风茶棚',
            '名称': '清风茶棚',
            '上级': parentLoc,
            '字段': <String, Object?>{'类型': '庄园', '概况': '涿县官道旁的简朴茶棚，过客常在此歇脚。'},
          },
        ],
        'dynamicEvents': const <Object>[],
        'confirmEvents': const <Object>[],
      });
      final drySyncRaw = await gateway.novelApplySyncProposal(
        appDataDir: tmpDir.path,
        worldId: worldId,
        chapterId: chapterId,
        proposalJson: proposalJson,
        dryRun: true,
      );
      final drySync = jsonDecode(drySyncRaw) as Map<String, dynamic>;
      expect(drySync['ok'], isTrue);
      expect(drySync['dryRun'], isTrue);

      final applySyncRaw = await gateway.novelApplySyncProposal(
        appDataDir: tmpDir.path,
        worldId: worldId,
        chapterId: chapterId,
        proposalJson: proposalJson,
        dryRun: false,
      );
      final applySync = jsonDecode(applySyncRaw) as Map<String, dynamic>;
      expect(applySync['ok'], isTrue);
      expect(applySync['dryRun'], isFalse);

      final reloadedWsRaw = await gateway.novelLoadWorkspace(
        appDataDir: tmpDir.path,
        worldId: worldId,
      );
      final reloadedWs = jsonDecode(reloadedWsRaw) as Map<String, dynamic>;
      final chapters = (reloadedWs['manifest'] as Map)['chapters'] as List;
      expect((chapters.first as Map)['accounted'], isTrue);

      // 验证从本章开局试戏创建并激活锚定存档
      final playSeedRaw = await gateway.novelStartPlayFromChapter(
        appDataDir: tmpDir.path,
        worldId: worldId,
        chapterId: chapterId,
        saveName: '榜前试戏',
      );
      final playSeed = jsonDecode(playSeedRaw) as Map<String, dynamic>;
      expect(playSeed['ok'], isTrue);
      expect(playSeed['save_name'], '榜前试戏');
      expect((playSeed['seed'] as Map)['roleplay'], '刘备');
    },
    timeout: const Timeout(Duration(seconds: 120)),
  );

  test(
    'Dart → Rust (FRB) Desktop IDE local workspace, inspect & form roundtrip',
    () async {
      final tmpDir = await Directory.systemTemp.createTemp('ygg-ffi-ide-');
      addTearDown(() async {
        if (tmpDir.existsSync()) await tmpDir.delete(recursive: true);
      });

      final projDir = '${tmpDir.path}/local_proj';
      final initRaw = await gateway.workspaceInitLocalProject(
        appDataDir: tmpDir.path,
        rootPath: projDir,
        title: '长林烟雨',
      );
      final initMap = jsonDecode(initRaw) as Map<String, dynamic>;
      expect(initMap['ok'], isTrue);

      final inspectRaw = await gateway.ideInspectProject(
        filesJson: jsonEncode(initMap['files']),
      );
      final inspect = jsonDecode(inspectRaw) as Map<String, dynamic>;
      expect(inspect['ok'], isTrue);
      expect((inspect['summary']['errorCount'] as num).toInt(), 0);

      final faceText =
          (initMap['files'] as Map<String, dynamic>)['card.yaml'] as String;
      final parsedFormRaw = await gateway.ideParseEntityForm(
        filePath: 'card.yaml',
        content: faceText,
      );
      final parsedForm = jsonDecode(parsedFormRaw) as Map<String, dynamic>;
      expect(parsedForm['ok'], isTrue);
      final serRaw = await gateway.ideSerializeEntityForm(
        filePath: 'card.yaml',
        formJson: parsedFormRaw,
      );
      final ser = jsonDecode(serRaw) as Map<String, dynamic>;
      expect(ser['ok'], isTrue);
      expect((ser['yaml'] as String), contains('长林烟雨'));
    },
    timeout: const Timeout(Duration(seconds: 60)),
  );

  test('Dart → FRB → Rust reads the pinned offline Skills catalog', () async {
    final catalog = await gateway.agentSkillsCatalog();
    expect(catalog.tag, 'v0.4.0');
    expect(catalog.commit, '9ef006390499841bfb2602c0a521c0cd7c7f6d04');
    expect(catalog.bundleSha256, hasLength(64));
    expect(catalog.categories, hasLength(4));
    expect(catalog.skills, hasLength(16));
    final mapSkill = catalog.skills.firstWhere((s) => s.id == 'ygg-map');
    expect(mapSkill.optional, isTrue);
    final mapDoc = await gateway.agentLoadSkillDoc('ygg-map');
    expect(mapDoc.skillId, 'ygg-map');
    expect(mapDoc.content, startsWith('---'));
    expect(mapDoc.references, contains('references/spatial-and-basemap-spec.md'));
    final mapRef = await gateway.agentLoadSkillDoc(
      'ygg-map',
      referencePath: 'references/spatial-and-basemap-spec.md',
    );
    expect(mapRef.referencePath, 'references/spatial-and-basemap-spec.md');
    expect(mapRef.content, isNotEmpty);
    final doc = await gateway.agentLoadSkillDoc('ygg-novel');
    expect(doc.skillId, 'ygg-novel');
    expect(doc.content, startsWith('---'));
    expect(doc.references, isNotEmpty);
    final reference = await gateway.agentLoadSkillDoc(
      'ygg-novel',
      referencePath: doc.references.first,
    );
    expect(reference.referencePath, doc.references.first);
    expect(reference.content, isNotEmpty);
  });

  test(
    'Dart SSE → FRB Agent writes a file and rolls back exact bytes',
    () async {
      final dir = await Directory.systemTemp.createTemp('ygg-ffi-agent-');
      addTearDown(() => dir.delete(recursive: true));
      final root = await Directory('${dir.path}/project').create();
      final app = await Directory('${dir.path}/app').create();
      const path = '作者资料/提纲.md';
      final file = File('${root.path}/$path');
      await file.parent.create();
      final original = utf8.encode('原始内容\r\n');
      await file.writeAsBytes(original);
      final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
      addTearDown(() => server.close(force: true));
      final requests = <Map<String, dynamic>>[];
      server.listen((request) async {
        final response = request.response;
        if (request.method == 'GET' && request.uri.path == '/v1/models') {
          response.headers.contentType = ContentType.json;
          response.write(
            jsonEncode({
              'object': 'list',
              'data': [
                {'id': 'mock-agent'},
                {'id': 'deepseek-reasoner'},
              ],
            }),
          );
          await response.close();
          return;
        }
        final raw = await utf8.decoder.bind(request).join();
        requests.add(jsonDecode(raw) as Map<String, dynamic>);
        response.headers.contentType = ContentType('text', 'event-stream');
        final deltas = <Map<String, Object?>>[
          if (requests.length == 1)
            {
              'tool_calls': [
                {
                  'index': 0,
                  'id': 'dart-',
                  'function': {'name': 'write_', 'arguments': '{"path":'},
                },
              ],
            }
          else
            {'content': '已更新提纲。'},
          if (requests.length == 1)
            {
              'tool_calls': [
                {
                  'index': 0,
                  'id': '1',
                  'function': {
                    'name': 'file',
                    'arguments': '${jsonEncode(path)},"content":"新提纲"}',
                  },
                },
              ],
            },
        ];
        for (final delta in deltas) {
          final frame = jsonEncode({
            'choices': [
              {'delta': delta},
            ],
          });
          response.add(utf8.encode('data: $frame\n\n'));
          await response.flush();
        }
        response.add(utf8.encode('data: [DONE]\n\n'));
        await response.close();
      });

      final listedModels = await gateway.llmListModels(
        endpointUrl: 'http://127.0.0.1:${server.port}/v1',
        apiKey: 'ffi-test-placeholder',
      );
      expect(listedModels, ['deepseek-reasoner', 'mock-agent']);

      final target = AgentProjectTarget.localDirectory(rootPath: root.path);
      const runId = 'ffi-agent-write';
      final events = await gateway
          .agentRunTurn(
            AgentRunRequest(
              runId: runId,
              appDataDir: app.path,
              target: target,
              userPrompt: '更新提纲',
              history: const [],
              primaryModel: ModelProfile(
                baseUrl: 'http://127.0.0.1:${server.port}/v1',
                apiKey: 'ffi-test-placeholder',
                model: 'mock-agent',
                reasoningEffort: 'high',
                availableModels: const <String>[],
              ),
            ),
          )
          .toList()
          .timeout(const Duration(seconds: 20));

      expect(events.whereType<AgentStreamEventError>(), isEmpty);
      expect(
        events.whereType<AgentStreamEventToolCallStarted>().single.name,
        'write_file',
      );
      expect(
        events.whereType<AgentStreamEventToolCallFinished>().single.ok,
        isTrue,
      );
      expect(events.last, isA<AgentStreamEventDone>());
      expect(requests, hasLength(2));
      expect(requests.first['reasoning_effort'], 'high');
      expect(requests.last['messages'].last['tool_call_id'], 'dart-1');
      expect(await file.readAsString(), '新提纲');
      expect(await gateway.agentCancelRun(runId), isFalse);

      final change = events
          .whereType<AgentStreamEventTurnChangesReady>()
          .single
          .summary;
      expect(change.files.single.path, path);
      expect(change.files.single.kind, AgentFileChangeKind.modified);
      final snapshots = await gateway.agentListTurnSnapshots(
        appDataDir: app.path,
        target: target,
      );
      expect(snapshots.single.snapshotId, change.snapshotId);
      final rolled = await gateway.agentRollbackTurn(
        appDataDir: app.path,
        target: target,
        snapshotId: change.snapshotId,
      );
      expect(rolled.rolledBack, isTrue);
      expect(rolled.restoredPaths, [path]);
      expect(await file.readAsBytes(), original);
    },
  );

  test(
    'Dart → Rust (FRB) roleplay opening plans, identity switch & local init with options',
    () async {
      final tmpDir = await Directory.systemTemp.createTemp('ygg-ffi-polish02-');
      addTearDown(() async {
        if (tmpDir.existsSync()) await tmpDir.delete(recursive: true);
      });

      final sanguoBytes = await File(
        'assets/bundled/sanguo.generated.zip',
      ).readAsBytes();
      final worlds = await gateway.storageInitWorkspace(
        appDataDir: tmpDir.path,
        bundledSanguoZip: sanguoBytes,
      );
      final worldId = worlds.first.id;

      // 1. 验证 openingPlans 透出
      final graphRaw = await gateway.storageInspectWorldGraph(
        appDataDir: tmpDir.path,
        worldId: worldId,
      );
      final graph = jsonDecode(graphRaw) as Map<String, dynamic>;
      final plans = graph['openingPlans'] as List;
      expect(plans.length, greaterThanOrEqualTo(2));

      // 2. 验证扮演已有角色（刘备）+ chat.jsonl user_name
      final rpRaw = await gateway.storageCreateSaveWithOpening(
        appDataDir: tmpDir.path,
        worldId: worldId,
        saveName: '刘备开局',
        openingOptionsJson: jsonEncode(<String, Object?>{
          'planId': '榜前长叹',
          'playerMode': 'roleplay',
          'roleId': '刘备',
          'replaceActiveIfUnused': true,
        }),
      );
      final rpBundle = jsonDecode(rpRaw) as Map<String, dynamic>;
      final rpIdentity = rpBundle['player_identity'] as Map<String, dynamic>;
      expect(rpIdentity['mode'], 'roleplay');
      expect(rpIdentity['role_id'], '刘备');
      expect(rpIdentity['display_name'], '刘备');
      expect((rpBundle['saves'] as List).length, 1);

      final rpSaveId = (rpBundle['meta'] as Map)['active_save_id'] as String;
      final rpJsonl = await File(
        '${tmpDir.path}/worlds/$worldId/saves/$rpSaveId.chat.jsonl',
      ).readAsString();
      final rpHeader =
          jsonDecode(rpJsonl.split('\n').first) as Map<String, dynamic>;
      expect(rpHeader['user_name'], '刘备');

      // 3. 验证自建角色（林渊）新建存档 + chat.jsonl user_name
      final customRaw = await gateway.storageCreateSaveWithOpening(
        appDataDir: tmpDir.path,
        worldId: worldId,
        saveName: '林渊开局',
        openingOptionsJson: jsonEncode(<String, Object?>{
          'planId': '温明园盛宴',
          'playerMode': 'custom',
          'customProfile': <String, Object?>{
            'name': '林渊',
            'bio': '游学洛阳的寒门士子',
            'appearance': '青衫束发，目光沉静',
          },
          'replaceActiveIfUnused': false,
        }),
      );
      final customBundle = jsonDecode(customRaw) as Map<String, dynamic>;
      final customIdentity =
          customBundle['player_identity'] as Map<String, dynamic>;
      expect(customIdentity['mode'], 'custom');
      expect(customIdentity['display_name'], '林渊');
      expect((customBundle['saves'] as List).length, 2);

      // 4. 验证桌面高级指定目录带完整创作字段初始化
      final localDir = '${tmpDir.path}/custom_local_work';
      final initRaw = await gateway.workspaceInitLocalProjectWithOptions(
        appDataDir: tmpDir.path,
        rootPath: localDir,
        title: '潮汐灯塔镇',
        premise: '海雾常年不散的群岛港城',
        protagonistName: '林墨',
        openingGreeting: '暮色降临，木栈道尽头的铜灯次第亮起。',
      );
      final initMap = jsonDecode(initRaw) as Map<String, dynamic>;
      expect(initMap['ok'], isTrue);
      expect(initMap['title'], '潮汐灯塔镇');
      final faceYaml = await File('$localDir/card.yaml').readAsString();
      expect(faceYaml, contains('林墨'));
      expect(faceYaml, contains('木栈道尽头的铜灯次第亮起'));
    },
    timeout: const Timeout(Duration(seconds: 120)),
  );

  test(
    'Dart → FRB → Rust Agent custom skills, builtin override Scheme A, and dual-layer AGENTS.md',
    () async {
      final tmpDir = await Directory.systemTemp.createTemp(
        'ygg-ffi-agent-ext-',
      );
      addTearDown(() async {
        if (tmpDir.existsSync()) await tmpDir.delete(recursive: true);
      });
      final appDir = '${tmpDir.path}/app';
      final localDir = '${tmpDir.path}/local_work';
      await Directory(appDir).create(recursive: true);

      // 1. 默认设置关闭允许编辑内置技能，覆写被后端强拒
      final initSettings = await gateway.storageLoadSettings(appDir);
      expect(initSettings.allowEditBuiltinSkills, isFalse);
      expect(initSettings.themePreset, 'gallery');
      await expectLater(
        () => gateway.agentSaveBuiltinOverrideFile(
          appDataDir: appDir,
          skillId: 'ygg-novel',
          relPath: 'SKILL.md',
          content: '# forbidden',
        ),
        throwsA(anything),
      );

      // 2. 自定义技能新建、读取、参考文件管理、文件导入与删除
      await gateway.agentSaveCustomSkillFile(
        appDataDir: appDir,
        skillId: 'pace-helper',
        relPath: 'SKILL.md',
        content: '---\nname: 节奏助手\ndescription: 保持叙事张力。\n---\n\n# 节奏助手\n',
      );
      await gateway.agentSaveCustomSkillFile(
        appDataDir: appDir,
        skillId: 'pace-helper',
        relPath: 'references/checklist.md',
        content: '# 核对表\n短句收尾。\n',
      );
      final overview1 =
          jsonDecode(await gateway.agentExtensionsOverview(appDataDir: appDir))
              as Map<String, dynamic>;
      expect(overview1['allow_edit_builtin_skills'], isFalse);
      final customSkill = (overview1['skills'] as List)
          .cast<Map<String, dynamic>>()
          .firstWhere((s) => s['id'] == 'pace-helper');
      expect(customSkill['source'], 'custom');
      expect(customSkill['display_name'], '节奏助手');
      expect(customSkill['references'], <String>['references/checklist.md']);

      final readSkill =
          jsonDecode(
                await gateway.agentReadSkillFile(
                  appDataDir: appDir,
                  skillId: 'pace-helper',
                  referencePath: 'references/checklist.md',
                  officialOnly: false,
                ),
              )
              as Map<String, dynamic>;
      expect(readSkill['content'], contains('短句收尾'));

      final importRes =
          jsonDecode(
                await gateway.agentImportCustomSkill(
                  appDataDir: appDir,
                  fileName: 'imported-voice.md',
                  bytes: Uint8List.fromList(
                    utf8.encode('---\nname: 口吻模板\n---\n\n# 口吻模板\n'),
                  ),
                  overwrite: false,
                ),
              )
              as Map<String, dynamic>;
      expect(importRes['skill_id'], 'imported-voice');

      await gateway.agentDeleteCustomSkillReference(
        appDataDir: appDir,
        skillId: 'pace-helper',
        referencePath: 'references/checklist.md',
      );
      await gateway.agentDeleteCustomSkill(
        appDataDir: appDir,
        skillId: 'imported-voice',
      );

      // 3. 开启允许编辑内置技能 → 覆写生效 → 查看官方版 → 恢复默认
      final enabledSettings = AppSettings(
        themeMode: initSettings.themeMode,
        themePreset: 'paper',
        fontSize: initSettings.fontSize,
        lineHeight: initSettings.lineHeight,
        primaryModel: initSettings.primaryModel,
        separateBookkeeper: initSettings.separateBookkeeper,
        bookkeeperModel: initSettings.bookkeeperModel,
        bookkeeperResponseMode: initSettings.bookkeeperResponseMode,
        recentLocalProjects: initSettings.recentLocalProjects,
        allowEditBuiltinSkills: true,
      );
      await gateway.storageSaveSettings(
        appDataDir: appDir,
        settings: enabledSettings,
      );
      final reloadedSettings = await gateway.storageLoadSettings(appDir);
      expect(reloadedSettings.themePreset, 'paper');
      final unknownSettings = AppSettings(
        themeMode: enabledSettings.themeMode,
        themePreset: 'unknown',
        fontSize: enabledSettings.fontSize,
        lineHeight: enabledSettings.lineHeight,
        primaryModel: enabledSettings.primaryModel,
        separateBookkeeper: enabledSettings.separateBookkeeper,
        bookkeeperModel: enabledSettings.bookkeeperModel,
        bookkeeperResponseMode: enabledSettings.bookkeeperResponseMode,
        recentLocalProjects: enabledSettings.recentLocalProjects,
        allowEditBuiltinSkills: enabledSettings.allowEditBuiltinSkills,
      );
      await gateway.storageSaveSettings(
        appDataDir: appDir,
        settings: unknownSettings,
      );
      expect(
        (await gateway.storageLoadSettings(appDir)).themePreset,
        'gallery',
      );
      await gateway.storageSaveSettings(
        appDataDir: appDir,
        settings: enabledSettings,
      );
      await gateway.agentSaveBuiltinOverrideFile(
        appDataDir: appDir,
        skillId: 'ygg-novel',
        relPath: 'SKILL.md',
        content: '# 覆写小说技能\n自定义规则。\n',
      );
      final overriddenView =
          jsonDecode(
                await gateway.agentReadSkillFile(
                  appDataDir: appDir,
                  skillId: 'ygg-novel',
                  officialOnly: false,
                ),
              )
              as Map<String, dynamic>;
      expect(overriddenView['overridden'], isTrue);
      expect(overriddenView['override_active'], isTrue);
      expect(overriddenView['content'], contains('自定义规则'));

      final officialView =
          jsonDecode(
                await gateway.agentReadSkillFile(
                  appDataDir: appDir,
                  skillId: 'ygg-novel',
                  officialOnly: true,
                ),
              )
              as Map<String, dynamic>;
      expect(officialView['is_official_view'], isTrue);
      expect(officialView['content'], isNot(contains('自定义规则')));

      await gateway.agentResetBuiltinOverride(
        appDataDir: appDir,
        skillId: 'ygg-novel',
      );
      final resetView =
          jsonDecode(
                await gateway.agentReadSkillFile(
                  appDataDir: appDir,
                  skillId: 'ygg-novel',
                  officialOnly: false,
                ),
              )
              as Map<String, dynamic>;
      expect(resetView['overridden'], isFalse);

      // 4. 双层 AGENTS.md（全局 + 本地项目根目录）往返
      await gateway.workspaceInitLocalProject(
        appDataDir: appDir,
        rootPath: localDir,
        title: '雾港纪事',
      );
      final target = AgentProjectTarget.localDirectory(rootPath: localDir);
      await gateway.agentSaveInstructions(
        appDataDir: appDir,
        scope: 'global',
        content: '# 全局指令\n保持古雅。\n',
      );
      await gateway.agentSaveInstructions(
        appDataDir: appDir,
        scope: 'project',
        target: target,
        content: '# 作品指令\n遵循雾港纪年。\n',
      );
      final loadedInstr =
          jsonDecode(
                await gateway.agentLoadInstructions(
                  appDataDir: appDir,
                  target: target,
                ),
              )
              as Map<String, dynamic>;
      expect(loadedInstr['global_content'], contains('保持古雅'));
      expect(loadedInstr['project_content'], contains('遵循雾港纪年'));
      expect(
        await File('$localDir/AGENTS.md').readAsString(),
        contains('遵循雾港纪年'),
      );
    },
    timeout: const Timeout(Duration(seconds: 60)),
  );

  test(
    'Dart → Rust (FRB) → QuickJS spatial worldMap, distance, slice & update roundtrip',
    () async {
      final tmpDir = await Directory.systemTemp.createTemp('ygg-ffi-spatial-');
      addTearDown(() async {
        if (tmpDir.existsSync()) await tmpDir.delete(recursive: true);
      });

      final projDir = '${tmpDir.path}/spatial_work';
      final initRaw = await gateway.workspaceInitLocalProject(
        appDataDir: tmpDir.path,
        rootPath: projDir,
        title: '雾港测绘',
      );
      final initMap = jsonDecode(initRaw) as Map<String, dynamic>;
      expect(initMap['ok'], isTrue);
      final files = Map<String, String>.from(
        (initMap['files'] as Map).map(
          (dynamic k, dynamic v) => MapEntry(k.toString(), v.toString()),
        ),
      );
      files['worldbook/locations/青石街/青石街.txt'] =
          'id: 青石街\ntype: region\nsummary: 雨后反光的青石长街。\nchannels:\n  - target: 钟楼\n    terrain: 公路\n    bidirectional: true\n';
      files['worldbook/locations/钟楼/钟楼.txt'] = 'id: 钟楼\ntype: region\nsummary: 俯瞰全城的石砌钟楼。\n';

      // 1. 初始化 modern 空间预设
      final cfgRaw = await gateway.ideUpdateLocationSpatial(
        filesJson: jsonEncode(files),
        payloadJson: jsonEncode(<String, Object?>{
          'action': 'initSpatialConfig',
          'preset': 'modern',
        }),
      );
      final cfgMap = jsonDecode(cfgRaw) as Map<String, dynamic>;
      expect(cfgMap['ok'], isTrue);
      expect(cfgMap['file'], 'worldbook/settings/space.yaml');
      files[cfgMap['file'] as String] = cfgMap['content'] as String;

      // 2. 分别写入两地坐标
      for (final entry in <String, List<num>>{
        '青石街': <num>[0, 0],
        '钟楼': <num>[1500, 2000],
      }.entries) {
        final updRaw = await gateway.ideUpdateLocationSpatial(
          filesJson: jsonEncode(files),
          payloadJson: jsonEncode(<String, Object?>{
            'action': 'setCoord',
            'locationId': entry.key,
            'offset': entry.value,
          }),
        );
        final updMap = jsonDecode(updRaw) as Map<String, dynamic>;
        expect(updMap['ok'], isTrue, reason: updRaw);
        files[updMap['file'] as String] = updMap['content'] as String;
      }

      // 3. checkWorldbook 0 错误闭环
      final checkRaw = await gateway.checkWorldbook(jsonEncode(files));
      final checkMap = jsonDecode(checkRaw) as Map<String, dynamic>;
      expect((checkMap['errors'] as List?) ?? const <dynamic>[], isEmpty);

      // 4. ideBuildWorldVisuals -> worldMap 模型完整解析
      final visRaw = await gateway.ideBuildWorldVisuals(
        filesJson: jsonEncode(files),
      );
      final visuals = IdeWorldVisualsModel.parse(visRaw);
      expect(visuals.worldMap.hasSpatialConfig, isTrue);
      expect(visuals.worldMap.spatial?.baseUnit, '米');
      expect(visuals.worldMap.nodeById('青石街')?.positioned, isTrue);
      expect(visuals.worldMap.nodeById('钟楼')?.positioned, isTrue);
      expect(visuals.worldMap.edges, isNotEmpty);

      // 5. ideQuerySpatialDistance 两点测距
      final distRaw = await gateway.ideQuerySpatialDistance(
        filesJson: jsonEncode(files),
        fromId: '青石街',
        toId: '钟楼',
      );
      final dist = IdeSpatialDistanceResultModel.parse(distRaw);
      expect(dist.sameSpace, isTrue);
      expect(dist.straight?.distanceBase, closeTo(2500.0, 1e-3));
      expect(dist.route.reachable, isTrue);
      expect(dist.route.travelTimes, isNotEmpty);

      // 6. ideRenderLocationSlice 焦点地点空间切片
      final sliceRaw = await gateway.ideRenderLocationSlice(
        filesJson: jsonEncode(files),
        focusId: '青石街',
      );
      final slice = IdeLocationSliceResultModel.parse(sliceRaw);
      expect(slice.focusId, '青石街');
      expect(slice.nearby, isNotEmpty);
      expect(slice.text, contains('钟楼'));
    },
    timeout: const Timeout(Duration(seconds: 60)),
  );

  test(
    'Dart → Rust (FRB) → QuickJS basemap import, binary read, canvas, validate-svg, calibrate & set/clear roundtrip',
    () async {
      final tmpDir = await Directory.systemTemp.createTemp('ygg-ffi-basemap-');
      addTearDown(() async {
        if (tmpDir.existsSync()) await tmpDir.delete(recursive: true);
      });

      final projDir = '${tmpDir.path}/basemap_work';
      final initRaw = await gateway.workspaceInitLocalProject(
        appDataDir: tmpDir.path,
        rootPath: projDir,
        title: '沧澜图志',
      );
      final initMap = jsonDecode(initRaw) as Map<String, dynamic>;
      expect(initMap['ok'], isTrue);
      final files = Map<String, String>.from(
        (initMap['files'] as Map).map(
          (dynamic k, dynamic v) => MapEntry(k.toString(), v.toString()),
        ),
      );
      files['worldbook/locations/青石街/青石街.txt'] =
          'id: 青石街\ntype: region\nsummary: 雨后反光的青石长街。\ncoords: [0米, 0米]\n';
      files['worldbook/locations/钟楼/钟楼.txt'] =
          'id: 钟楼\ntype: region\nsummary: 俯瞰全城的石砌钟楼。\ncoords: [1500米, 2000米]\n';
      final cfgRaw = await gateway.ideUpdateLocationSpatial(
        filesJson: jsonEncode(files),
        payloadJson: jsonEncode(<String, Object?>{
          'action': 'initSpatialConfig',
          'preset': 'modern',
        }),
      );
      final cfgMap = jsonDecode(cfgRaw) as Map<String, dynamic>;
      files[cfgMap['file'] as String] = cfgMap['content'] as String;

      // 1. workspaceImportBasemap & workspaceReadBinaryFile (SVG + PNG + 安全拦截)
      const safeSvg =
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 800"><rect width="1000" height="800" fill="var(--ygg-paper, #f7f4ee)"/><text x="500" y="400">青石街</text></svg>';
      final importSvgRaw = await gateway.workspaceImportBasemap(
        rootPath: projDir,
        bytes: Uint8List.fromList(utf8.encode(safeSvg)),
        targetRelPath: 'maps/world.svg',
      );
      final importSvg = jsonDecode(importSvgRaw) as Map<String, dynamic>;
      expect(importSvg['ok'], isTrue);
      expect(importSvg['mapFile'], 'world.svg');
      expect(importSvg['kind'], 'svg');

      final validPng = Uint8List.fromList(<int>[
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D,
        0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
        0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4, 0x89, 0x00, 0x00, 0x00,
        0x0A, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00,
        0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00, 0x00, 0x00, 0x00, 0x49,
        0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
      ]);
      final importPngRaw = await gateway.workspaceImportBasemap(
        rootPath: projDir,
        bytes: validPng,
        targetRelPath: 'maps/terrain.png',
      );
      final importPng = jsonDecode(importPngRaw) as Map<String, dynamic>;
      expect(importPng['ok'], isTrue);
      expect(importPng['kind'], 'bitmap');

      final readPng = await gateway.workspaceReadBinaryFile(
        rootPath: projDir,
        relPath: 'maps/terrain.png',
      );
      expect(readPng, orderedEquals(validPng));

      await expectLater(
        gateway.workspaceImportBasemap(
          rootPath: projDir,
          bytes: Uint8List.fromList(utf8.encode('<svg><script>alert(1)</script></svg>')),
          targetRelPath: 'maps/evil.svg',
        ),
        throwsA(anything),
      );

      // 2. ideValidateSafeSvg
      final validSvgRes =
          jsonDecode(await gateway.ideValidateSafeSvg(svgText: safeSvg))
              as Map<String, dynamic>;
      expect(validSvgRes['ok'], isTrue);
      final invalidSvgRes =
          jsonDecode(
                await gateway.ideValidateSafeSvg(
                  svgText: '<svg><script>alert(1)</script></svg>',
                ),
              )
              as Map<String, dynamic>;
      expect(invalidSvgRes['ok'], isFalse);

      // 3. ideMapBasemapCanvas
      files['maps/world.svg'] = safeSvg;
      final canvasRaw = await gateway.ideMapBasemapCanvas(
        filesJson: jsonEncode(files),
        optionsJson: jsonEncode(<String, Object?>{'width': 1000, 'height': 800}),
      );
      final canvas = jsonDecode(canvasRaw) as Map<String, dynamic>;
      expect(canvas['ok'], isTrue);
      expect((canvas['viewBox'] as Map)['attr'], '0 0 1000 800');
      expect((canvas['nodes'] as List).length, greaterThanOrEqualTo(2));

      // 4. ideCalibrateBasemapBounds (two_points & ruler)
      final calibTwoRaw = await gateway.ideCalibrateBasemapBounds(
        payloadJson: jsonEncode(<String, Object?>{
          'mode': 'two_points',
          'imageWidth': 1000,
          'imageHeight': 500,
          'anchorA': <String, Object?>{
            'px': 0,
            'py': 500,
            'worldX': 0,
            'worldY': 0,
          },
          'anchorB': <String, Object?>{
            'px': 1000,
            'py': 0,
            'worldX': 2000,
            'worldY': 1000,
          },
        }),
      );
      final calibTwo = jsonDecode(calibTwoRaw) as Map<String, dynamic>;
      expect(calibTwo['ok'], isTrue);
      expect(calibTwo['boundsBase'], orderedEquals(<num>[0, 0, 2000, 1000]));

      final calibRulerRaw = await gateway.ideCalibrateBasemapBounds(
        payloadJson: jsonEncode(<String, Object?>{
          'mode': 'ruler',
          'imageWidth': 800,
          'imageHeight': 400,
          'pointA': <String, Object?>{'px': 200, 'py': 200},
          'pointB': <String, Object?>{'px': 600, 'py': 200},
          'knownDistanceBase': 1000,
          'centerWorldX': 0,
          'centerWorldY': 0,
        }),
      );
      final calibRuler = jsonDecode(calibRulerRaw) as Map<String, dynamic>;
      expect(calibRuler['ok'], isTrue);
      expect(
        calibRuler['boundsBase'],
        orderedEquals(<num>[-1000, -500, 1000, 500]),
      );

      // 5. ideUpdateLocationSpatial(setBasemap / clearBasemap) + ideBuildWorldVisuals
      final setRaw = await gateway.ideUpdateLocationSpatial(
        filesJson: jsonEncode(files),
        payloadJson: jsonEncode(<String, Object?>{
          'action': 'setBasemap',
          'file': 'world.svg',
          'bounds': <String>['-500米', '-500米', '2000米', '2500米'],
        }),
      );
      final setMap = jsonDecode(setRaw) as Map<String, dynamic>;
      expect(setMap['ok'], isTrue);
      files[setMap['file'] as String] = setMap['content'] as String;

      final visWithBasemap = IdeWorldVisualsModel.parse(
        await gateway.ideBuildWorldVisuals(filesJson: jsonEncode(files)),
      );
      expect(visWithBasemap.worldMap.rootBasemap?.file, 'world.svg');
      expect(visWithBasemap.worldMap.rootBasemap?.valid, isTrue);

      final clearRaw = await gateway.ideUpdateLocationSpatial(
        filesJson: jsonEncode(files),
        payloadJson: jsonEncode(<String, Object?>{'action': 'clearBasemap'}),
      );
      final clearMap = jsonDecode(clearRaw) as Map<String, dynamic>;
      expect(clearMap['ok'], isTrue);
      files[clearMap['file'] as String] = clearMap['content'] as String;

      final visCleared = IdeWorldVisualsModel.parse(
        await gateway.ideBuildWorldVisuals(filesJson: jsonEncode(files)),
      );
      expect(visCleared.worldMap.rootBasemap, isNull);
    },
    timeout: const Timeout(Duration(seconds: 60)),
  );

  test(
    'Dart → FRB → Rust norms presets, preferences, turn options, and novel bindings round-trip',
    () async {
      final tmp = await Directory.systemTemp.createTemp('ygg_norms_ffi_');
      try {
        final world = await gateway.storageCreateSandboxWorld(
          appDataDir: tmp.path,
          title: '烟雨渡',
          premise: '渡口夜话。',
          protagonistName: '沈砚',
          openingGreeting: '雾起江心。',
        );

        final ov0Raw = await gateway.normsLoadOverview(
          appDataDir: tmp.path,
          worldId: world.id,
        );
        final ov0 = jsonDecode(ov0Raw) as Map<String, dynamic>;
        expect((ov0['presets']['文本规范'] as List<dynamic>), hasLength(1));
        expect((ov0['presets']['文风'] as List<dynamic>), hasLength(6));
        expect((ov0['presets']['旁白'] as List<dynamic>), hasLength(2));

        final builtinRaw = await gateway.normsExportBuiltinMarkdown(
          category: '文本规范',
          nameOrId: '内置默认',
        );
        final builtin = jsonDecode(builtinRaw) as Map<String, dynamic>;
        expect(builtin['ok'], isTrue);
        expect((builtin['markdown'] as String), contains('破折号'));

        final extRaw = await gateway.playExtractTurnOptions(
          narration: '灯影摇曳。\n\n---\n1. 推门而出\n2. 吹熄油灯\n3. 静听脚步',
        );
        final ext = jsonDecode(extRaw) as Map<String, dynamic>;
        expect(ext['extracted'], isTrue);
        expect(ext['cleanNarration'], '灯影摇曳。');
        expect((ext['options'] as List<dynamic>), hasLength(3));

        final savedRaw = await gateway.normsSavePreset(
          appDataDir: tmp.path,
          scope: 'project',
          worldId: world.id,
          category: '文本规范',
          name: '简笔',
          metaJson: jsonEncode(<String, String>{'标题': '简笔'}),
          body: '少用虚指模糊词。',
        );
        final saved = jsonDecode(savedRaw) as Map<String, dynamic>;
        expect(saved['savedPath'], 'guidelines/rules/简笔.md');

        final cfgRaw = await gateway.normsUpdateProjectConfig(
          appDataDir: tmp.path,
          worldId: world.id,
          textNorms: '简笔',
          stylePreset: '冷峻简练',
        );
        final cfg = jsonDecode(cfgRaw) as Map<String, dynamic>;
        expect(cfg['config']['文本规范'], '简笔');

        final prefsRaw = await gateway.storageUpdateSavePreferences(
          appDataDir: tmp.path,
          worldId: world.id,
          patchJson: jsonEncode(<String, dynamic>{
            'textNorms': '简笔',
            'turnOptions': false,
          }),
          living: false,
        );
        final prefsSession = jsonDecode(prefsRaw) as Map<String, dynamic>;
        expect(prefsSession['living'], isFalse);
        expect(prefsSession['preferences']['textNorms'], '简笔');
        expect(prefsSession['preferences']['turnOptions'], isFalse);

        final novelRaw = await gateway.novelUpdateNormsBinding(
          appDataDir: tmp.path,
          worldId: world.id,
          textNorms: '内置默认',
          stylePreset: '古风古典',
        );
        final novelMap = jsonDecode(novelRaw) as Map<String, dynamic>;
        expect(novelMap['manifest']['text_norms'], 'builtin');
        expect(novelMap['manifest']['style_preset'], '古风古典');

        final delRaw = await gateway.normsDeletePreset(
          appDataDir: tmp.path,
          scope: 'project',
          worldId: world.id,
          category: '文本规范',
          name: '简笔',
        );
        final del = jsonDecode(delRaw) as Map<String, dynamic>;
        expect(del['configReset'], isTrue);
        expect(del['config']['文本规范'], '关闭');
      } finally {
        await tmp.delete(recursive: true);
      }
    },
    timeout: const Timeout(Duration(seconds: 60)),
  );

  test(
    'Dart → Rust (FRB) → QuickJS SillyTavern preset parse, merge, prompt & convert response',
    () async {
      final presetJson = jsonEncode(<String, dynamic>{
        'temperature': 0.8,
        'openai_max_tokens': 3072,
        'prompts': <Map<String, dynamic>>[
          <String, dynamic>{
            'identifier': 'p-style',
            'name': '文风基调',
            'role': 'system',
            'content': '{{// 注释}}{{trim}}{{setvar::s::短句白描，留白克制。}}',
          },
          <String, dynamic>{
            'identifier': 'p-norm',
            'name': '去八股规则',
            'role': 'system',
            'content': '{{setglobalvar::n::不用破折号与翻案句式。}}',
          },
          <String, dynamic>{
            'identifier': 'p-dup',
            'name': '重复总装',
            'role': 'system',
            'content': '{{getvar::s}}\n{{getglobalvar::n}}',
          },
          <String, dynamic>{
            'identifier': 'p-marker',
            'name': 'Chat History',
            'marker': true,
            'role': 'system',
            'content': '',
          },
        ],
        'prompt_order': <Map<String, dynamic>>[
          <String, dynamic>{
            'character_id': 100001,
            'order': <Map<String, dynamic>>[
              <String, dynamic>{'identifier': 'p-style', 'enabled': true},
              <String, dynamic>{'identifier': 'p-norm', 'enabled': true},
              <String, dynamic>{'identifier': 'p-dup', 'enabled': true},
              <String, dynamic>{'identifier': 'p-marker', 'enabled': true},
            ],
          },
        ],
        'extensions': <String, dynamic>{
          'regex_scripts': <Map<String, String>>[
            <String, String>{'scriptName': 'r1'},
          ],
          'padding': 'A' * 4096,
        },
      });

      final parsedRaw = await gateway.normsParseStPreset(
        fileName: 'synthetic-st.json',
        rawBytes: Uint8List.fromList(utf8.encode(presetJson)),
      );
      final parsed = jsonDecode(parsedRaw) as Map<String, dynamic>;
      expect(parsed['ok'], isTrue);
      expect(parsed['summary']['hasExtensions'], isTrue);
      expect(parsed['summary']['regexScriptCount'], 1);
      expect(parsed['summary']['enabledCount'], 2);
      expect(parsed['summary']['filteredCount'], 2);
      expect(parsed['sampling']['maxTokens'], 3072);

      final mergedRaw = await gateway.normsMergeStPresetMarkdown(
        payloadJson: jsonEncode(<String, dynamic>{
          'parsed': parsed,
          'options': <String, dynamic>{
            'category': '文本规范',
            'name': '烟测合并',
            'selectedIds': <String>['p-norm'],
          },
        }),
      );
      final merged = jsonDecode(mergedRaw) as Map<String, dynamic>;
      expect(merged['ok'], isTrue);
      expect(merged['markdown'], contains('不用破折号与翻案句式。'));

      final promptRaw = await gateway.normsBuildStConvertPrompt(
        payloadJson: jsonEncode(<String, dynamic>{
          'parsed': parsed,
          'options': <String, dynamic>{
            'selectedIds': <String>['p-style', 'p-norm'],
          },
        }),
      );
      final prompt = jsonDecode(promptRaw) as Map<String, dynamic>;
      expect(prompt['ok'], isTrue);
      expect(prompt['selectedCount'], 2);

      final convRaw = await gateway.normsParseStConvertResponse(
        rawText:
            '```json\n{"textNorms":{"enabled":true,"name":"烟测禁区","title":"烟测禁区","summary":"","body":"少用虚指词。"},"style":{"enabled":true,"name":"烟测文风","title":"烟测文风","summary":"","pov":"第三人称","length":"约 500 字","body":"短句白描。"},"narrator":{"enabled":false},"droppedNotes":["剔除扩展"]}\n```',
        optionsJson: jsonEncode(<String, String>{'baseName': '烟测'}),
      );
      final conv = jsonDecode(convRaw) as Map<String, dynamic>;
      expect(conv['ok'], isTrue);
      expect(conv['drafts']['textNorms']['name'], '烟测禁区');
      expect(conv['drafts']['style']['name'], '烟测文风');
      expect(conv['drafts']['narrator']['enabled'], isFalse);
    },
    timeout: const Timeout(Duration(seconds: 60)),
  );

  test(
    'Dart → FRB → Rust CLI config/discover/test, MCP config, sessions CRUD & reasoningDelta decode',
    () async {
      final tmpDir = await Directory.systemTemp.createTemp(
        'ygg-ffi-persist01-',
      );
      addTearDown(() async {
        if (tmpDir.existsSync()) await tmpDir.delete(recursive: true);
      });
      final appDir = '${tmpDir.path}/app';
      final projDir = '${tmpDir.path}/work';
      await Directory(appDir).create(recursive: true);
      await Directory(projDir).create(recursive: true);

      // 1. CLI 配置读写与预设发现
      final defaultCfg =
          jsonDecode(await gateway.cliAgentLoadConfig(appDataDir: appDir))
              as Map<String, dynamic>;
      expect(defaultCfg['primary_backend'], 'api');
      defaultCfg['permission_mode'] = 'interactive';
      await gateway.cliAgentSaveConfig(
        appDataDir: appDir,
        configJson: jsonEncode(defaultCfg),
      );
      final reloadedCfg =
          jsonDecode(await gateway.cliAgentLoadConfig(appDataDir: appDir))
              as Map<String, dynamic>;
      expect(reloadedCfg['permission_mode'], 'interactive');
      expect(File('$appDir/cli_agents.json').existsSync(), isTrue);

      final discovered =
          jsonDecode(await gateway.cliAgentDiscoverPresets()) as List<dynamic>;
      expect(discovered, isA<List<dynamic>>());

      // 2. 外部 MCP 配置生成
      final mcpCfg =
          jsonDecode(
                await gateway.mcpBuildClientConfig(
                  appDataDir: appDir,
                  projectDir: projDir,
                  readOnly: true,
                ),
              )
              as Map<String, dynamic>;
      expect(mcpCfg['ok'], isTrue);
      expect(mcpCfg['args'], contains('--read-only'));
      expect(
        (jsonDecode(mcpCfg['config_json'] as String)
                as Map<String, dynamic>)['mcpServers'],
        contains('yggdrasill'),
      );

      // 3. 多会话 CRUD 与审批空返回
      final target = AgentProjectTarget.localDirectory(rootPath: projDir);
      final created =
          jsonDecode(
                await gateway.agentCreateSession(
                  appDataDir: appDir,
                  target: target,
                  optionsJson: jsonEncode(<String, Object?>{
                    'title': '烟测多会话',
                    'backend': 'cli',
                    'cli_preset_id': 'agy',
                    'cli_adapter': 'acp',
                  }),
                ),
              )
              as Map<String, dynamic>;
      final sid = created['session_id'] as String;
      expect(sid, isNotEmpty);

      final listed =
          jsonDecode(
                await gateway.agentListSessions(
                  appDataDir: appDir,
                  target: target,
                  query: '烟测',
                  backendFilter: 'agy',
                ),
              )
              as List<dynamic>;
      expect(listed, hasLength(1));

      final renamed =
          jsonDecode(
                await gateway.agentRenameSession(
                  appDataDir: appDir,
                  target: target,
                  sessionId: sid,
                  title: '烟测改名会话',
                ),
              )
              as Map<String, dynamic>;
      expect(renamed['title'], '烟测改名会话');

      final loaded =
          jsonDecode(
                await gateway.agentLoadSession(
                  appDataDir: appDir,
                  target: target,
                  sessionId: sid,
                ),
              )
              as Map<String, dynamic>;
      expect((loaded['session'] as Map<String, dynamic>)['title'], '烟测改名会话');

      expect(
        await gateway.agentRespondApproval(
          runId: 'no-such-run',
          approvalId: 'no-such-approval',
          optionId: 'allow_once',
        ),
        isFalse,
      );

      final deleted =
          jsonDecode(
                await gateway.agentDeleteSession(
                  appDataDir: appDir,
                  target: target,
                  sessionId: sid,
                  deleteSnapshots: true,
                ),
              )
              as Map<String, dynamic>;
      expect(deleted['deleted_session_ids'], [sid]);

      final cleared =
          jsonDecode(
                await gateway.agentClearFinishedSessions(
                  appDataDir: appDir,
                  target: target,
                  deleteSnapshots: true,
                ),
              )
              as Map<String, dynamic>;
      expect(cleared['deleted_session_ids'], isEmpty);

      // 4. 真实动态库测试 cliAgentTestConnection 与 LlmStreamEventKind.reasoningDelta 解码
      if (!Platform.isWindows) {
        final jsFile = File('${tmpDir.path}/mock_acp.js');
        await jsFile.writeAsString(r'''
const readline = require('readline');
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  const send = (obj) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\n');
  if (msg.method === 'initialize') {
    send({ id: msg.id, result: { protocolVersion: 1, agentInfo: { name: 'ffi-acp', version: '1.0' }, agentCapabilities: {} } });
  } else if (msg.method === 'session/new') {
    send({ id: msg.id, result: { sessionId: 'ffi-sess-1', configOptions: [{ id: 'model', category: 'model', currentValue: 'm1', options: [{ value: 'm1', name: 'M1' }] }] } });
  } else if (msg.method === 'session/set_config_option') {
    send({ id: msg.id, result: {} });
  } else if (msg.method === 'session/prompt') {
    send({ method: 'session/update', params: { sessionId: 'ffi-sess-1', update: { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'ffi思考' } } } });
    send({ method: 'session/update', params: { sessionId: 'ffi-sess-1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ffi正文' } } } });
    send({ id: msg.id, result: { stopReason: 'end_turn' } });
  } else if (msg.method === 'session/close') {
    send({ id: msg.id, result: {} });
  }
});
''');
        final wrapper = File('${tmpDir.path}/mock_acp.sh');
        await wrapper.writeAsString(
          '#!/bin/sh\nexec node "${jsFile.path}"\n',
        );
        await Process.run('chmod', ['+x', wrapper.path]);

        final profileJson = jsonEncode(<String, Object?>{
          'preset_id': 'custom',
          'adapter': 'acp',
          'command': wrapper.path,
          'args': const <String>[],
          'model': '',
          'thought_level': '',
          'proxy_mode': 'follow',
          'proxy_url': '',
          'cached_models': const <String>[],
          'cached_thought_levels': const <String>[],
        });
        final conn =
            jsonDecode(
                  await gateway.cliAgentTestConnection(
                    profileJson: profileJson,
                    cwd: projDir,
                  ),
                )
                as Map<String, dynamic>;
        expect(conn['ok'], isTrue);
        expect((conn['models'] as List).first['id'], 'm1');

        final events = await gateway
            .llmStreamChat(
              LlmStreamRequest(
                requestId: 'ffi-reasoning-smoke',
                endpointUrl: 'ygg-cli://primary',
                apiKey: '',
                model: 'm1',
                messages: const <LlmMessage>[
                  LlmMessage(role: 'user', content: '测试思考流解码'),
                ],
                responseMode: LlmResponseMode.text,
                extraHeaders: <(String, String)>[
                  ('x-ygg-cli-profile-json', profileJson),
                ],
              ),
            )
            .toList()
            .timeout(const Duration(seconds: 15));
        expect(
          events.any(
            (e) =>
                e.kind == LlmStreamEventKind.reasoningDelta &&
                e.delta == 'ffi思考',
          ),
          isTrue,
        );
        expect(
          events.any(
            (e) => e.kind == LlmStreamEventKind.delta && e.delta == 'ffi正文',
          ),
          isTrue,
        );
        expect(events.last.kind, LlmStreamEventKind.done);
      }
      expect(LlmStreamEventKind.values, contains(LlmStreamEventKind.reasoningDelta));
      expect(Directory('$projDir/agent_sessions').existsSync(), isFalse);
    },
    timeout: const Timeout(Duration(seconds: 60)),
  );
}
