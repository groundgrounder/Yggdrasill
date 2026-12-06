import 'dart:convert';

import 'package:flutter_rust_bridge/flutter_rust_bridge_for_generated.dart';

import 'generated/api.dart' as frb_api;
import 'generated/engine.dart';
import 'generated/frb_generated.dart';
import 'generated/llm.dart';
import 'generated/package.dart';
import 'generated/storage.dart';

export 'generated/engine.dart' show EngineInfo;
export 'generated/llm.dart'
    show
        LlmConnectionTestResult,
        LlmMessage,
        LlmResponseMode,
        LlmStreamEvent,
        LlmStreamEventKind,
        LlmStreamRequest;
export 'generated/package.dart' show ExportPackageResult;
export 'generated/storage.dart'
    show AppSettings, ModelProfile, SaveSlotSummary, WorldMeta;

/// 引擎、本地存储、包管理与流式 LLM 代理抽象网关，便于业务层解耦及单元测试注入替身。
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

  Future<String> playRollback(String payloadJson);

  Future<String> playExportToCanon(String payloadJson);

  Future<String> inspectWorldGraph({
    required String filesJson,
    required String stateJson,
    required String optionsJson,
  });

  Future<String> extractAndCanonizeChat({
    required String filesJson,
    required String chatJsonlText,
    required String optionsJson,
  });

  Future<String> unpackCardJson(String cardJsonText);

  Future<String> repackCardPng(String payloadJson);

  Stream<LlmStreamEvent> llmStreamChat(LlmStreamRequest request);

  Future<bool> llmCancelStream(String requestId);

  Future<LlmConnectionTestResult> llmTestConnection({
    required String endpointUrl,
    required String apiKey,
    required String model,
  });

  // ---------- 本地工作区存储 ----------

  Future<List<WorldMeta>> storageInitWorkspace({
    required String appDataDir,
    Uint8List? bundledSanguoZip,
  });

  Future<WorldMeta> storageInstallBundledWorld({
    required String appDataDir,
    required Uint8List bundledSanguoZip,
  });

  Future<AppSettings> storageLoadSettings(String appDataDir);

  Future<void> storageSaveSettings({
    required String appDataDir,
    required AppSettings settings,
  });

  Future<List<WorldMeta>> storageListWorlds(String appDataDir);

  Future<WorldMeta> storageCreateSandboxWorld({
    required String appDataDir,
    required String title,
    required String premise,
    required String protagonistName,
    required String openingGreeting,
  });

  Future<void> storageDeleteWorld({
    required String appDataDir,
    required String worldId,
  });

  Future<String> storageLoadWorldSession({
    required String appDataDir,
    required String worldId,
  });

  Future<List<SaveSlotSummary>> storageListSaves({
    required String appDataDir,
    required String worldId,
  });

  Future<String> storageCreateSave({
    required String appDataDir,
    required String worldId,
    required String saveName,
  });

  Future<String> storageSwitchSave({
    required String appDataDir,
    required String worldId,
    required String saveId,
  });

  Future<String> storagePrepareTurnContext({
    required String appDataDir,
    required String worldId,
    required String input,
  });

  Future<String> storagePrepareBookkeeperPrompt({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
  });

  Future<String> storageCommitTurn({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
    required String keepJsonText,
    bool allowPartial = false,
  });

  Future<String> storageCommitNarrationOnly({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
    required String warning,
  });

  Future<String> storageRollbackTurn({
    required String appDataDir,
    required String worldId,
    required int targetFloor,
  });

  Future<String> storageResolveGrowthItem({
    required String appDataDir,
    required String worldId,
    required String itemId,
    required String action,
    String editsJson = '',
  });

  Future<String> storageInspectWorldGraph({
    required String appDataDir,
    required String worldId,
  });

  // ---------- 显式导入 / 导出与外部合流 ----------

  Future<WorldMeta> packageImportWorldZip({
    required String appDataDir,
    required String zipPath,
  });

  Future<ExportPackageResult> packageExportWorldZip({
    required String appDataDir,
    required String worldId,
    required String outputPath,
  });

  Future<WorldMeta> packageImportCard({
    required String appDataDir,
    required String filePath,
  });

  Future<ExportPackageResult> packageExportCardPng({
    required String appDataDir,
    required String worldId,
    required String outputPath,
  });

  Future<String> packageCanonizeChat({
    required String appDataDir,
    required String worldId,
    required String chatJsonlText,
    required bool apply,
    String? planId,
  });
}

/// 真实 flutter_rust_bridge (Rust + QuickJS + rustls) 网关实现。
class FrbYggEngineGateway implements YggEngineGateway {
  FrbYggEngineGateway();

  static bool _initialized = false;

  static Future<void> ensureInitialized({
    ExternalLibrary? externalLibrary,
  }) async {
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
  Future<String> playRollback(String payloadJson) =>
      frb_api.playRollback(payloadJson: payloadJson);

  @override
  Future<String> playExportToCanon(String payloadJson) =>
      frb_api.playExportToCanon(payloadJson: payloadJson);

  @override
  Future<String> inspectWorldGraph({
    required String filesJson,
    required String stateJson,
    required String optionsJson,
  }) => frb_api.inspectWorldGraph(
    filesJson: filesJson,
    stateJson: stateJson,
    optionsJson: optionsJson,
  );

  @override
  Future<String> extractAndCanonizeChat({
    required String filesJson,
    required String chatJsonlText,
    required String optionsJson,
  }) => frb_api.extractAndCanonizeChat(
    filesJson: filesJson,
    chatJsonlText: chatJsonlText,
    optionsJson: optionsJson,
  );

  @override
  Future<String> unpackCardJson(String cardJsonText) =>
      frb_api.unpackCardJson(cardJsonText: cardJsonText);

  @override
  Future<String> repackCardPng(String payloadJson) =>
      frb_api.repackCardPng(payloadJson: payloadJson);

  @override
  Stream<LlmStreamEvent> llmStreamChat(LlmStreamRequest request) =>
      frb_api.llmStreamChat(request: request);

  @override
  Future<bool> llmCancelStream(String requestId) =>
      frb_api.llmCancelStream(requestId: requestId);

  @override
  Future<LlmConnectionTestResult> llmTestConnection({
    required String endpointUrl,
    required String apiKey,
    required String model,
  }) => frb_api.llmTestConnection(
    endpointUrl: endpointUrl,
    apiKey: apiKey,
    model: model,
  );

  @override
  Future<List<WorldMeta>> storageInitWorkspace({
    required String appDataDir,
    Uint8List? bundledSanguoZip,
  }) => frb_api.storageInitWorkspace(
    appDataDir: appDataDir,
    bundledSanguoZip: bundledSanguoZip,
  );

  @override
  Future<WorldMeta> storageInstallBundledWorld({
    required String appDataDir,
    required Uint8List bundledSanguoZip,
  }) => frb_api.storageInstallBundledWorld(
    appDataDir: appDataDir,
    bundledSanguoZip: bundledSanguoZip,
  );

  @override
  Future<AppSettings> storageLoadSettings(String appDataDir) =>
      frb_api.storageLoadSettings(appDataDir: appDataDir);

  @override
  Future<void> storageSaveSettings({
    required String appDataDir,
    required AppSettings settings,
  }) => frb_api.storageSaveSettings(appDataDir: appDataDir, settings: settings);

  @override
  Future<List<WorldMeta>> storageListWorlds(String appDataDir) =>
      frb_api.storageListWorlds(appDataDir: appDataDir);

  @override
  Future<WorldMeta> storageCreateSandboxWorld({
    required String appDataDir,
    required String title,
    required String premise,
    required String protagonistName,
    required String openingGreeting,
  }) => frb_api.storageCreateSandboxWorld(
    appDataDir: appDataDir,
    title: title,
    premise: premise,
    protagonistName: protagonistName,
    openingGreeting: openingGreeting,
  );

  @override
  Future<void> storageDeleteWorld({
    required String appDataDir,
    required String worldId,
  }) => frb_api.storageDeleteWorld(appDataDir: appDataDir, worldId: worldId);

  @override
  Future<String> storageLoadWorldSession({
    required String appDataDir,
    required String worldId,
  }) => frb_api.storageLoadWorldSession(
    appDataDir: appDataDir,
    worldId: worldId,
  );

  @override
  Future<List<SaveSlotSummary>> storageListSaves({
    required String appDataDir,
    required String worldId,
  }) => frb_api.storageListSaves(appDataDir: appDataDir, worldId: worldId);

  @override
  Future<String> storageCreateSave({
    required String appDataDir,
    required String worldId,
    required String saveName,
  }) => frb_api.storageCreateSave(
    appDataDir: appDataDir,
    worldId: worldId,
    saveName: saveName,
  );

  @override
  Future<String> storageSwitchSave({
    required String appDataDir,
    required String worldId,
    required String saveId,
  }) => frb_api.storageSwitchSave(
    appDataDir: appDataDir,
    worldId: worldId,
    saveId: saveId,
  );

  @override
  Future<String> storagePrepareTurnContext({
    required String appDataDir,
    required String worldId,
    required String input,
  }) => frb_api.storagePrepareTurnContext(
    appDataDir: appDataDir,
    worldId: worldId,
    input: input,
  );

  @override
  Future<String> storagePrepareBookkeeperPrompt({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
  }) => frb_api.storagePrepareBookkeeperPrompt(
    appDataDir: appDataDir,
    worldId: worldId,
    input: input,
    narration: narration,
  );

  @override
  Future<String> storageCommitTurn({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
    required String keepJsonText,
    bool allowPartial = false,
  }) => frb_api.storageCommitTurn(
    appDataDir: appDataDir,
    worldId: worldId,
    input: input,
    narration: narration,
    keepJsonText: keepJsonText,
    allowPartial: allowPartial,
  );

  @override
  Future<String> storageCommitNarrationOnly({
    required String appDataDir,
    required String worldId,
    required String input,
    required String narration,
    required String warning,
  }) => frb_api.storageCommitNarrationOnly(
    appDataDir: appDataDir,
    worldId: worldId,
    input: input,
    narration: narration,
    warning: warning,
  );

  @override
  Future<String> storageRollbackTurn({
    required String appDataDir,
    required String worldId,
    required int targetFloor,
  }) => frb_api.storageRollbackTurn(
    appDataDir: appDataDir,
    worldId: worldId,
    targetFloor: targetFloor,
  );

  @override
  Future<String> storageResolveGrowthItem({
    required String appDataDir,
    required String worldId,
    required String itemId,
    required String action,
    String editsJson = '',
  }) => frb_api.storageResolveGrowthItem(
    appDataDir: appDataDir,
    worldId: worldId,
    itemId: itemId,
    action: action,
    editsJson: editsJson,
  );

  @override
  Future<String> storageInspectWorldGraph({
    required String appDataDir,
    required String worldId,
  }) => frb_api.storageInspectWorldGraph(
    appDataDir: appDataDir,
    worldId: worldId,
  );

  @override
  Future<WorldMeta> packageImportWorldZip({
    required String appDataDir,
    required String zipPath,
  }) => frb_api.packageImportWorldZip(appDataDir: appDataDir, zipPath: zipPath);

  @override
  Future<ExportPackageResult> packageExportWorldZip({
    required String appDataDir,
    required String worldId,
    required String outputPath,
  }) => frb_api.packageExportWorldZip(
    appDataDir: appDataDir,
    worldId: worldId,
    outputPath: outputPath,
  );

  @override
  Future<WorldMeta> packageImportCard({
    required String appDataDir,
    required String filePath,
  }) => frb_api.packageImportCard(appDataDir: appDataDir, filePath: filePath);

  @override
  Future<ExportPackageResult> packageExportCardPng({
    required String appDataDir,
    required String worldId,
    required String outputPath,
  }) => frb_api.packageExportCardPng(
    appDataDir: appDataDir,
    worldId: worldId,
    outputPath: outputPath,
  );

  @override
  Future<String> packageCanonizeChat({
    required String appDataDir,
    required String worldId,
    required String chatJsonlText,
    required bool apply,
    String? planId,
  }) => frb_api.packageCanonizeChat(
    appDataDir: appDataDir,
    worldId: worldId,
    chatJsonlText: chatJsonlText,
    apply: apply,
    planId: planId,
  );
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
        '初始场景': <String, Object?>{'地标': '灯塔码头', '场景': '木栈道尽头'},
        '开场白': '潮水退去，灯塔钟声敲响第一下。',
      },
      'nowIso': '2026-12-06T00:00:00.000Z',
    }),
  );
  sandboxWatch.stop();

  final sandboxMap = jsonDecode(sandboxRaw) as Map<String, dynamic>;
  if (sandboxMap['ok'] != true) {
    throw StateError('Sandbox init failed: ${sandboxMap['errors'] ?? sandboxRaw}');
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
    throw StateError('Rendered context missing protocol/state tags');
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
    throw StateError('Worldbook check returned $checkErrors errors');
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
