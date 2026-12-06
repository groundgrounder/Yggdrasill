import 'dart:convert';
import 'dart:io';

import 'package:flutter_rust_bridge/flutter_rust_bridge_for_generated.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/bridge/ygg_bridge.dart';

String _resolveHostNativeLib() {
  final fileName = Platform.isMacOS
      ? 'libygg_rust_core.dylib'
      : Platform.isWindows
      ? 'ygg_rust_core.dll'
      : 'libygg_rust_core.so';

  final candidates = <String>[
    'rust/target/debug/$fileName',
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

  test('Dart → Rust (FRB) → QuickJS engine_info & sandbox self-check smoke', () async {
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
  });

  test('Dart → Rust (FRB) storage init with bundled Sanguo & world graph', () async {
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

    final graphRaw = await gateway.storageInspectWorldGraph(
      appDataDir: tmpDir.path,
      worldId: worlds.first.id,
    );
    final graph = jsonDecode(graphRaw) as Map<String, dynamic>;
    expect(graph['ok'], isTrue);
    expect((graph['events'] as List).length, greaterThanOrEqualTo(10));
    expect((graph['characters'] as List).length, greaterThanOrEqualTo(10));
  }, timeout: const Timeout(Duration(seconds: 60)));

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
    },
    timeout: const Timeout(Duration(seconds: 90)),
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
          (initMap['files'] as Map<String, dynamic>)['卡面.yaml'] as String;
      final parsedFormRaw = await gateway.ideParseEntityForm(
        filePath: '卡面.yaml',
        content: faceText,
      );
      final parsedForm = jsonDecode(parsedFormRaw) as Map<String, dynamic>;
      expect(parsedForm['ok'], isTrue);
      final serRaw = await gateway.ideSerializeEntityForm(
        filePath: '卡面.yaml',
        formJson: parsedFormRaw,
      );
      final ser = jsonDecode(serRaw) as Map<String, dynamic>;
      expect(ser['ok'], isTrue);
      expect((ser['yaml'] as String), contains('长林烟雨'));
    },
    timeout: const Timeout(Duration(seconds: 60)),
  );
}
