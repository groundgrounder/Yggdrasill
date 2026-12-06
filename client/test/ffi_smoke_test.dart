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
    '未找到宿主原生动态库 $fileName（请先在 client/rust 执行 cargo build）',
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

    // 额外验证 play_init_sandbox 返回的 JSON 契约结构
    final raw = await gateway.playInitSandbox('{}');
    final decoded = jsonDecode(raw) as Map<String, dynamic>;
    expect(decoded['ok'], isTrue);
  });
}
