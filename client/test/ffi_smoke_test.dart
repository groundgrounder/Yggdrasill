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
  });
}
