import 'dart:convert';

import 'package:flutter_rust_bridge/flutter_rust_bridge_for_generated.dart';

import 'generated/api.dart' as frb_api;
import 'generated/engine.dart';
import 'generated/frb_generated.dart';
import 'generated/llm.dart';

export 'generated/engine.dart' show EngineInfo;
export 'generated/llm.dart'
    show LlmMessage, LlmResponseMode, LlmStreamEvent, LlmStreamEventKind, LlmStreamRequest;

/// 引擎与流式代理抽象网关，便于业务层解耦及单元测试注入替身。
abstract class YggEngineGateway {
  Future<EngineInfo> getEngineInfo();

  Future<String> checkWorldbook(String filesJson);

  Future<String> compileAndRoute({
    required String filesJson,
    required String stateJson,
    required String inputText,
    required String optionsJson,
  });

  Future<String> playInitSandbox(String optionsJson);

  Future<String> playInitCard({
    required String filesJson,
    required String optionsJson,
  });

  Future<String> playBuildContext(String payloadJson);

  Future<String> playBuildBookkeeperPrompt(String payloadJson);

  Future<String> playCommitTurn(String payloadJson);

  Stream<LlmStreamEvent> llmStreamChat(LlmStreamRequest request);

  Future<bool> llmCancelStream(String requestId);
}

/// 真实 flutter_rust_bridge (Rust + QuickJS + rustls) 网关实现。
class FrbYggEngineGateway implements YggEngineGateway {
  FrbYggEngineGateway();

  static bool _initialized = false;

  static Future<void> ensureInitialized({ExternalLibrary? externalLibrary}) async {
    if (_initialized) return;
    await RustLib.init(externalLibrary: externalLibrary);
    _initialized = true;
  }

  @override
  Future<EngineInfo> getEngineInfo() => frb_api.engineInfo();

  @override
  Future<String> checkWorldbook(String filesJson) =>
      frb_api.checkWorldbook(filesJson: filesJson);

  @override
  Future<String> compileAndRoute({
    required String filesJson,
    required String stateJson,
    required String inputText,
    required String optionsJson,
  }) => frb_api.compileAndRoute(
    filesJson: filesJson,
    stateJson: stateJson,
    inputText: inputText,
    optionsJson: optionsJson,
  );

  @override
  Future<String> playInitSandbox(String optionsJson) =>
      frb_api.playInitSandbox(optionsJson: optionsJson);

  @override
  Future<String> playInitCard({
    required String filesJson,
    required String optionsJson,
  }) => frb_api.playInitCard(filesJson: filesJson, optionsJson: optionsJson);

  @override
  Future<String> playBuildContext(String payloadJson) =>
      frb_api.playBuildContext(payloadJson: payloadJson);

  @override
  Future<String> playBuildBookkeeperPrompt(String payloadJson) =>
      frb_api.playBuildBookkeeperPrompt(payloadJson: payloadJson);

  @override
  Future<String> playCommitTurn(String payloadJson) =>
      frb_api.playCommitTurn(payloadJson: payloadJson);

  @override
  Stream<LlmStreamEvent> llmStreamChat(LlmStreamRequest request) =>
      frb_api.llmStreamChat(request: request);

  @override
  Future<bool> llmCancelStream(String requestId) =>
      frb_api.llmCancelStream(requestId: requestId);
}

/// 单次端到端底座自检结果摘要。
class BootstrapSelfCheckReport {
  const BootstrapSelfCheckReport({
    required this.totalMs,
    required this.sandboxMs,
    required this.contextMs,
    required this.checkMs,
    required this.initialFloor,
    required this.sandboxFileCount,
    required this.currentTime,
    required this.renderedCharCount,
    required this.renderedExcerpt,
    required this.checkErrors,
    required this.checkHints,
    required this.checkedFileCount,
  });

  final int totalMs;
  final int sandboxMs;
  final int contextMs;
  final int checkMs;
  final int initialFloor;
  final int sandboxFileCount;
  final String currentTime;
  final int renderedCharCount;
  final String renderedExcerpt;
  final int checkErrors;
  final int checkHints;
  final int checkedFileCount;
}

/// 真实经由 Dart → Rust (FRB) → QuickJS (core/pure.mjs) 执行三段底座自检：
/// 1. 沙盒世界开局
/// 2. 上下文确定性构建
/// 3. 世界书规范检查
Future<BootstrapSelfCheckReport> runBootstrapSelfCheck(
  YggEngineGateway gateway,
) async {
  final totalWatch = Stopwatch()..start();

  // 1. 沙盒世界开局
  final sandboxWatch = Stopwatch()..start();
  final sandboxRaw = await gateway.playInitSandbox(
    jsonEncode(<String, Object?>{
      'spec': <String, Object?>{
        '标题': '雾中灯塔',
        '开局时间': '纪元0001年01月01日',
        '世界概况': '一座位于潮汐群岛边缘的古老灯塔镇，海雾与钟声交替记录着时光。',
        '初始地点': <Map<String, Object?>>[
          <String, Object?>{
            'id': '灯塔码头',
            '名称': '灯塔码头',
            '类型': '城镇',
            '概况': '木栈道与石堤相连的海港码头。',
          },
        ],
        '初始场景': <String, Object?>{
          '地标': '灯塔码头',
          '场景': '木栈道尽头',
        },
        '开场白': '潮水退去，灯塔钟声敲响第一下。',
      },
      'nowIso': '2026-12-06T00:00:00.000Z',
    }),
  );
  sandboxWatch.stop();

  final sandboxMap = jsonDecode(sandboxRaw) as Map<String, dynamic>;
  if (sandboxMap['ok'] != true) {
    throw StateError('沙盒开局未通过：${sandboxMap['errors'] ?? sandboxRaw}');
  }
  final files = Map<String, dynamic>.from(sandboxMap['files'] as Map);
  final state = Map<String, dynamic>.from(sandboxMap['state'] as Map);
  final session = Map<String, dynamic>.from(sandboxMap['session'] as Map);
  final world = Map<String, dynamic>.from(state['世界'] as Map);

  // 2. 上下文确定性构建
  final contextWatch = Stopwatch()..start();
  final contextRaw = await gateway.playBuildContext(
    jsonEncode(<String, Object?>{
      'files': files,
      'state': state,
      'recentMessages': const <Object>[],
      'input': '沿着木栈道望向灯塔高处的暖光。',
    }),
  );
  contextWatch.stop();

  final contextMap = jsonDecode(contextRaw) as Map<String, dynamic>;
  final rendered = (contextMap['rendered'] as String?) ?? '';
  if (!rendered.contains('<协议>') || !rendered.contains('<世界状态>')) {
    throw StateError('上下文构建输出缺少预期协议或世界状态标签');
  }

  // 3. 世界书规范检查
  final checkWatch = Stopwatch()..start();
  final checkRaw = await gateway.checkWorldbook(jsonEncode(files));
  checkWatch.stop();

  final checkMap = jsonDecode(checkRaw) as Map<String, dynamic>;
  final summary = Map<String, dynamic>.from(checkMap['summary'] as Map);
  final checkErrors = (summary['错误'] as num?)?.toInt() ?? -1;
  final checkHints = (summary['提示'] as num?)?.toInt() ?? 0;
  final checkedFileCount = (summary['文件'] as num?)?.toInt() ?? files.length;
  if (checkErrors != 0) {
    throw StateError('世界书检查返回 $checkErrors 项错误');
  }

  totalWatch.stop();

  final excerptLines = rendered.split('\n').take(12).join('\n').trim();
  return BootstrapSelfCheckReport(
    totalMs: totalWatch.elapsedMilliseconds,
    sandboxMs: sandboxWatch.elapsedMilliseconds,
    contextMs: contextWatch.elapsedMilliseconds,
    checkMs: checkWatch.elapsedMilliseconds,
    initialFloor: (session['currentFloor'] as num?)?.toInt() ?? 0,
    sandboxFileCount: files.length,
    currentTime: (world['当前时间'] as String?) ?? '',
    renderedCharCount: rendered.length,
    renderedExcerpt: excerptLines,
    checkErrors: checkErrors,
    checkHints: checkHints,
    checkedFileCount: checkedFileCount,
  );
}
