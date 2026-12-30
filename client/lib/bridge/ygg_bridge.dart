import 'dart:convert';

import 'package:flutter_rust_bridge/flutter_rust_bridge_for_generated.dart';

import '../models/sync_models.dart';
import 'generated/api.dart' as frb_api;
import 'generated/api/agent.dart';
import 'generated/api/agent/skills.dart';
import 'generated/api/agent/snapshot.dart';
import 'generated/engine.dart';
import 'generated/frb_generated.dart';
import 'generated/llm.dart';
import 'generated/novel.dart';
import 'generated/package.dart';
import 'generated/storage.dart';
import 'generated/terminal.dart';

export 'generated/api/agent.dart';
export 'generated/api/agent/protocol.dart' show AgentToolProtocol;
export 'generated/api/agent/skills.dart'
    show
        AgentSkillCategory,
        AgentSkillDoc,
        AgentSkillsCatalog,
        AgentSkillSummary;
export 'generated/api/agent/snapshot.dart';
export 'generated/engine.dart' show EngineInfo;
export 'generated/llm.dart'
    show
        LlmConnectionTestResult,
        LlmMessage,
        LlmResponseMode,
        LlmStreamEvent,
        LlmStreamEventKind,
        LlmStreamRequest;
export 'generated/novel.dart' show NovelExportResult;
export 'generated/package.dart' show ExportPackageResult;
export 'generated/storage.dart'
    show
        AppSettings,
        ModelProfile,
        RecentLocalProject,
        SaveSlotSummary,
        WorldMeta;
export 'generated/terminal.dart'
    show TerminalOutputEvent, TerminalOutputEventKind;

/// 引擎、本地存储、包管理与流式 LLM 代理抽象网关，便于业务层解耦及单元测试注入替身。
abstract class YggEngineGateway {
  Future<AgentSkillsCatalog> agentSkillsCatalog();

  Future<AgentSkillDoc> agentLoadSkillDoc(
    String skillId, {
    String? referencePath,
  });

  Stream<AgentStreamEvent> agentRunTurn(AgentRunRequest request);

  Future<bool> agentCancelRun(String runId);

  Future<bool> agentRespondApproval({
    required String runId,
    required String approvalId,
    required String optionId,
  });

  Future<bool> agentRespondUserInput({
    required String runId,
    required String requestId,
    required String responseJson,
  });

  Future<String> agentListSessions({
    required String appDataDir,
    required AgentProjectTarget target,
    String? query,
    String? backendFilter,
  });

  Future<String> agentCreateSession({
    required String appDataDir,
    required AgentProjectTarget target,
    String? optionsJson,
  });

  Future<String> agentLoadSession({
    required String appDataDir,
    required AgentProjectTarget target,
    required String sessionId,
  });

  Future<String> agentRenameSession({
    required String appDataDir,
    required AgentProjectTarget target,
    required String sessionId,
    required String title,
  });

  Future<String> agentDeleteSession({
    required String appDataDir,
    required AgentProjectTarget target,
    required String sessionId,
    required bool deleteSnapshots,
  });

  Future<String> agentClearFinishedSessions({
    required String appDataDir,
    required AgentProjectTarget target,
    required bool deleteSnapshots,
  });

  Future<String> cliAgentLoadConfig({required String appDataDir});

  Future<void> cliAgentSaveConfig({
    required String appDataDir,
    required String configJson,
  });

  Future<String> cliAgentDiscoverPresets();

  Future<String> cliAgentTestConnection({
    required String profileJson,
    String? cwd,
  });

  Future<String> mcpBuildClientConfig({
    required String appDataDir,
    String? projectDir,
    required bool readOnly,
  });

  Future<List<AgentTurnChangeSummary>> agentListTurnSnapshots({
    required String appDataDir,
    required AgentProjectTarget target,
  });

  Future<AgentRollbackResult> agentRollbackTurn({
    required String appDataDir,
    required AgentProjectTarget target,
    required String snapshotId,
  });

  Future<String> agentExtensionsOverview({required String appDataDir});

  Future<String> agentReadSkillFile({
    required String appDataDir,
    required String skillId,
    String? referencePath,
    bool officialOnly = false,
  });

  Future<String> agentSaveCustomSkillFile({
    required String appDataDir,
    required String skillId,
    required String relPath,
    required String content,
  });

  Future<void> agentDeleteCustomSkill({
    required String appDataDir,
    required String skillId,
  });

  Future<void> agentDeleteCustomSkillReference({
    required String appDataDir,
    required String skillId,
    required String referencePath,
  });

  Future<String> agentImportCustomSkill({
    required String appDataDir,
    String? sourcePath,
    String? fileName,
    Uint8List? bytes,
    String? skillIdOverride,
    bool overwrite = false,
  });

  Future<String> agentSaveBuiltinOverrideFile({
    required String appDataDir,
    required String skillId,
    required String relPath,
    required String content,
  });

  Future<void> agentResetBuiltinOverride({
    required String appDataDir,
    required String skillId,
  });

  Future<String> agentLoadInstructions({
    required String appDataDir,
    AgentProjectTarget? target,
  });

  Future<String> agentSaveInstructions({
    required String appDataDir,
    required String scope,
    AgentProjectTarget? target,
    required String content,
  });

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

  Future<List<String>> llmListModels({
    required String endpointUrl,
    required String apiKey,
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

  Future<String> storageCreateSaveWithOpening({
    required String appDataDir,
    required String worldId,
    required String saveName,
    required String openingOptionsJson,
  });

  Future<String> storageSwitchSave({
    required String appDataDir,
    required String worldId,
    required String saveId,
  });

  Future<String> storageRenameSave({
    required String appDataDir,
    required String worldId,
    required String saveId,
    required String saveName,
  });

  Future<String> storageDeleteSave({
    required String appDataDir,
    required String worldId,
    required String saveId,
  });

  Future<String> storageUpdateSavePreferences({
    required String appDataDir,
    required String worldId,
    required String patchJson,
    bool? living,
  });

  Future<String> novelUpdateNormsBinding({
    required String appDataDir,
    required String worldId,
    String? branchId,
    String? textNorms,
    String? stylePreset,
  });

  Future<String> normsLoadOverview({
    required String appDataDir,
    String? worldId,
    String? localRoot,
  });

  Future<String> normsSavePreset({
    required String appDataDir,
    required String scope,
    String? worldId,
    String? localRoot,
    required String category,
    required String name,
    required String metaJson,
    required String body,
  });

  Future<String> normsDeletePreset({
    required String appDataDir,
    required String scope,
    String? worldId,
    String? localRoot,
    required String category,
    required String name,
  });

  Future<String> normsUpdateProjectConfig({
    required String appDataDir,
    String? worldId,
    String? localRoot,
    required String textNorms,
    required String stylePreset,
  });

  Future<String> normsExportBuiltinMarkdown({
    required String category,
    required String nameOrId,
  });

  Future<String> normsParseStPreset({
    String? sourcePath,
    String? fileName,
    Uint8List? rawBytes,
  });

  Future<String> normsMergeStPresetMarkdown({required String payloadJson});

  Future<String> normsBuildStConvertPrompt({required String payloadJson});

  Future<String> normsParseStConvertResponse({
    required String rawText,
    String optionsJson = '{}',
  });

  Future<String> playExtractTurnOptions({required String narration});

  Future<String> storagePrepareOpeningPrompt({
    required String appDataDir,
    required String worldId,
    required String hint,
  });

  Future<String> storageCommitOpeningNarration({
    required String appDataDir,
    required String worldId,
    required String narration,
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
    bool rollbackGrowth = false,
  });

  Future<String> storageResolveGrowthItem({
    required String appDataDir,
    required String worldId,
    required String itemId,
    required String action,
    String editsJson = '',
  });

  Future<String> storageLoadCreativePrefs({required String appDataDir});

  Future<String> storageSaveCreativePrefs({
    required String appDataDir,
    required String prefsJson,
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

  // ---------- NovelWriter 写作态（files/小说/） ----------

  Future<String> novelLoadWorkspace({
    required String appDataDir,
    required String worldId,
  });

  Future<String> novelUpdateBookMeta({
    required String appDataDir,
    required String worldId,
    required String bookTitle,
    required String authorNote,
    required String defaultStyle,
  });

  Future<String> novelCreateChapter({
    required String appDataDir,
    required String worldId,
    required String branchId,
    required String title,
    required String anchorJson,
    required String initialContent,
    String? sourceSaveId,
    int? sourceFromFloor,
    int? sourceToFloor,
  });

  Future<String> novelReadChapter({
    required String appDataDir,
    required String worldId,
    required String chapterId,
  });

  Future<String> novelSaveChapter({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    String? title,
    String? status,
    String? anchorJson,
    String? content,
  });

  Future<String> novelReorderChapters({
    required String appDataDir,
    required String worldId,
    required String branchId,
    required List<String> orderedChapterIds,
  });

  Future<String> novelDeleteChapter({
    required String appDataDir,
    required String worldId,
    required String chapterId,
  });

  Future<String> novelCreateBranch({
    required String appDataDir,
    required String worldId,
    required String title,
    String? baseWorldlineId,
    String? baseAnchorTime,
    String? baseAnchorEventId,
    required String premise,
    required String historyChoicesJson,
  });

  Future<String> novelUpdateBranch({
    required String appDataDir,
    required String worldId,
    required String branchId,
    required String title,
    String? baseWorldlineId,
    String? baseAnchorTime,
    String? baseAnchorEventId,
    required String premise,
    required String historyChoicesJson,
  });

  Future<String> novelDeleteBranch({
    required String appDataDir,
    required String worldId,
    required String branchId,
  });

  Future<String> novelPreparePovContext({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    required String instruction,
  });

  Future<String> novelCheckChapterConsistency({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    required String chapterText,
  });

  Future<String> novelPreparePlayAdaptation({
    required String appDataDir,
    required String worldId,
    String? saveId,
    int? fromFloor,
    int? toFloor,
    required String style,
    String? povGroupId,
    int? targetSectionIndex,
  });

  Future<NovelExportResult> novelExportBook({
    required String appDataDir,
    required String worldId,
    required String format,
    required String scope,
    required String outputPath,
  });

  Future<String> novelPrepareSyncPrompt({
    required String appDataDir,
    required String worldId,
    required String chapterId,
  });

  Future<String> novelApplySyncProposal({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    required String proposalJson,
    required bool dryRun,
  });

  Future<String> novelStartPlayFromChapter({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    String? saveName,
  });

  // ---------- 桌面世界树 IDE：纯 JS 语义桥接与本地项目工作区 ----------

  Future<String> ideInspectProject({
    required String filesJson,
    String optionsJson = '{}',
  });

  Future<String> ideFormatWorldbook({
    required String filesJson,
    String optionsJson = '{}',
  });

  Future<String> ideMigrateProfiles({
    required String filesJson,
    String optionsJson = '{}',
  });

  Future<String> ideCreateEntityTemplate({
    required String entityKind,
    String payloadJson = '{}',
  });

  Future<String> ideParseEntityForm({
    required String filePath,
    required String content,
    String optionsJson = '{}',
  });

  Future<String> ideSerializeEntityForm({
    required String filePath,
    required String formJson,
  });

  Future<String> workspaceOpenLocal({
    required String appDataDir,
    required String rootPath,
  });

  Future<String> workspaceOpenSandboxWorld({
    required String appDataDir,
    required String worldId,
  });

  Future<String> workspaceInitLocalProject({
    required String appDataDir,
    required String rootPath,
    required String title,
  });

  Future<String> workspaceInitLocalProjectWithOptions({
    required String appDataDir,
    required String rootPath,
    required String title,
    required String premise,
    required String protagonistName,
    required String openingGreeting,
  });

  Future<String> workspaceReadFile({
    required String rootPath,
    required String relPath,
  });

  Future<Uint8List> workspaceReadBinaryFile({
    required String rootPath,
    required String relPath,
  });

  Future<String> workspaceImportBasemap({
    required String rootPath,
    String? sourcePath,
    Uint8List? bytes,
    required String targetRelPath,
  });

  Future<String> workspaceWriteFile({
    required String rootPath,
    required String relPath,
    required String content,
  });

  Future<String> workspaceCreateFile({
    required String rootPath,
    required String relPath,
    required String content,
  });

  Future<String> workspaceRenameFile({
    required String rootPath,
    required String oldRelPath,
    required String newRelPath,
  });

  Future<String> workspaceDeleteFile({
    required String rootPath,
    required String relPath,
  });

  Future<String> workspaceApplyBatch({
    required String rootPath,
    required String writesJson,
    required String deletesJson,
  });

  Future<String> workspacePollChanges({
    required String rootPath,
    required String knownFingerprintMapJson,
  });

  Future<ExportPackageResult> workspaceExportCardPng({
    required String rootPath,
    required String outputPath,
  });

  Future<ExportPackageResult> workspaceExportZip({
    required String rootPath,
    required String outputPath,
  });

  Future<String> workspacePreviewCardImport({
    required String appDataDir,
    required String cardPath,
    required String targetDir,
    String? worldId,
  });

  Future<String> workspaceImportCardWithMode({
    required String cardPath,
    required String targetDir,
    String optionsJson = '{}',
  });

  Future<String> workspaceImportCardIntoDir({
    required String cardPath,
    required String targetDir,
  });

  Future<String> workspacePrepareLocalPlaySession({
    required String appDataDir,
    required String rootPath,
    bool reloadWorldbook = false,
  });

  // ---------- 第 4B 波：可视化画布、What-If 推演、路由预览与内置多终端 PTY ----------

  Future<String> ideBuildWorldVisuals({
    required String filesJson,
    String optionsJson = '{}',
  });

  Future<String> ideRunWhatIf({
    required String filesJson,
    String optionsJson = '{}',
  });

  Future<String> idePreviewContext({
    required String filesJson,
    String optionsJson = '{}',
  });

  Future<String> ideQuerySpatialDistance({
    required String filesJson,
    required String fromId,
    required String toId,
    String optionsJson = '{}',
  });

  Future<String> ideRenderLocationSlice({
    required String filesJson,
    required String focusId,
    String optionsJson = '{}',
  });

  Future<String> ideUpdateLocationSpatial({
    required String filesJson,
    required String payloadJson,
  });

  Future<String> ideMapBasemapCanvas({
    required String filesJson,
    String optionsJson = '{}',
  });

  Future<String> ideValidateSafeSvg({required String svgText});

  Future<String> ideCalibrateBasemapBounds({required String payloadJson});

  Stream<TerminalOutputEvent> terminalSpawn({
    required String sessionId,
    required String cwd,
    required int cols,
    required int rows,
    String? shellOverride,
  });

  Future<void> terminalWrite({required String sessionId, required String data});

  Future<void> terminalResize({
    required String sessionId,
    required int cols,
    required int rows,
  });

  Future<bool> terminalKill({required String sessionId});
}

abstract interface class WebDavGateway {
  Future<WebDavConfig> syncLoadConfig(String appDataDir);
  Future<void> syncSaveConfig(String appDataDir, WebDavConfig config);
  Future<void> syncTestConnection(String appDataDir);
  Future<SyncRunReport> syncRun(
    String appDataDir, {
    bool forceUnlock = false,
    void Function(SyncProgress progress)? onProgress,
  });
  Future<bool> syncCancel(String appDataDir);
  Future<String> syncBackupWork(
    String appDataDir, {
    String? workId,
    String? localRoot,
  });
  Future<List<CloudBackup>> syncListBackups(String appDataDir);
  Future<WorldMeta> syncRestoreBackup(String appDataDir, String name);
  Future<WorldMeta> storageConvertLocalToManaged(
    String appDataDir,
    String rootPath,
  );
}

/// 真实 flutter_rust_bridge (Rust + QuickJS + rustls) 网关实现。
class FrbYggEngineGateway implements YggEngineGateway, WebDavGateway {
  @override
  Future<WebDavConfig> syncLoadConfig(String appDataDir) async =>
      WebDavConfig.fromJson(
        await frb_api.syncLoadConfig(appDataDir: appDataDir),
      );

  @override
  Future<void> syncSaveConfig(String appDataDir, WebDavConfig config) => frb_api
      .syncSaveConfig(appDataDir: appDataDir, configJson: config.toJson());

  @override
  Future<void> syncTestConnection(String appDataDir) =>
      frb_api.syncTestConnection(appDataDir: appDataDir);

  @override
  Future<SyncRunReport> syncRun(
    String appDataDir, {
    bool forceUnlock = false,
    void Function(SyncProgress progress)? onProgress,
  }) async {
    SyncRunReport? report;
    String? syncError;
    await for (final raw in frb_api.syncRunWithProgress(
      appDataDir: appDataDir,
      forceUnlock: forceUnlock,
    )) {
      final event = jsonDecode(raw) as Map<String, dynamic>;
      switch (event['type']) {
        case 'progress':
          onProgress?.call(SyncProgress.fromMap(event));
        case 'done':
          report = SyncRunReport.fromMap(
            event['report'] as Map<String, dynamic>,
          );
        case 'error':
          syncError = event['error'] as String? ?? 'sync_operation_failed';
      }
    }
    if (syncError != null) {
      throw StateError(syncError);
    }
    if (report == null) {
      throw StateError('sync_operation_failed');
    }
    return report;
  }

  @override
  Future<bool> syncCancel(String appDataDir) =>
      frb_api.syncCancel(appDataDir: appDataDir);

  @override
  Future<String> syncBackupWork(
    String appDataDir, {
    String? workId,
    String? localRoot,
  }) => frb_api.syncBackupWork(
    appDataDir: appDataDir,
    workId: workId,
    localRoot: localRoot,
  );

  @override
  Future<List<CloudBackup>> syncListBackups(String appDataDir) async =>
      (jsonDecode(await frb_api.syncListBackups(appDataDir: appDataDir))
              as List<dynamic>)
          .cast<Map<String, dynamic>>()
          .map(CloudBackup.fromJson)
          .toList(growable: false);

  @override
  Future<WorldMeta> syncRestoreBackup(String appDataDir, String name) =>
      frb_api.syncRestoreBackup(appDataDir: appDataDir, name: name);

  @override
  Future<WorldMeta> storageConvertLocalToManaged(
    String appDataDir,
    String rootPath,
  ) => frb_api.storageConvertLocalToManaged(
    appDataDir: appDataDir,
    rootPath: rootPath,
  );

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
  Future<AgentSkillsCatalog> agentSkillsCatalog() =>
      frb_api.agentSkillsCatalog();

  @override
  Future<AgentSkillDoc> agentLoadSkillDoc(
    String skillId, {
    String? referencePath,
  }) =>
      frb_api.agentLoadSkillDoc(skillId: skillId, referencePath: referencePath);

  @override
  Stream<AgentStreamEvent> agentRunTurn(AgentRunRequest request) =>
      frb_api.agentRunTurn(request: request);

  @override
  Future<bool> agentCancelRun(String runId) =>
      frb_api.agentCancelRun(runId: runId);

  @override
  Future<bool> agentRespondApproval({
    required String runId,
    required String approvalId,
    required String optionId,
  }) => frb_api.agentRespondApproval(
    runId: runId,
    approvalId: approvalId,
    optionId: optionId,
  );

  @override
  Future<bool> agentRespondUserInput({
    required String runId,
    required String requestId,
    required String responseJson,
  }) => frb_api.agentRespondUserInput(
    runId: runId,
    requestId: requestId,
    responseJson: responseJson,
  );

  @override
  Future<String> agentListSessions({
    required String appDataDir,
    required AgentProjectTarget target,
    String? query,
    String? backendFilter,
  }) => frb_api.agentListSessions(
    appDataDir: appDataDir,
    target: target,
    query: query,
    backendFilter: backendFilter,
  );

  @override
  Future<String> agentCreateSession({
    required String appDataDir,
    required AgentProjectTarget target,
    String? optionsJson,
  }) => frb_api.agentCreateSession(
    appDataDir: appDataDir,
    target: target,
    optionsJson: optionsJson,
  );

  @override
  Future<String> agentLoadSession({
    required String appDataDir,
    required AgentProjectTarget target,
    required String sessionId,
  }) => frb_api.agentLoadSession(
    appDataDir: appDataDir,
    target: target,
    sessionId: sessionId,
  );

  @override
  Future<String> agentRenameSession({
    required String appDataDir,
    required AgentProjectTarget target,
    required String sessionId,
    required String title,
  }) => frb_api.agentRenameSession(
    appDataDir: appDataDir,
    target: target,
    sessionId: sessionId,
    title: title,
  );

  @override
  Future<String> agentDeleteSession({
    required String appDataDir,
    required AgentProjectTarget target,
    required String sessionId,
    required bool deleteSnapshots,
  }) => frb_api.agentDeleteSession(
    appDataDir: appDataDir,
    target: target,
    sessionId: sessionId,
    deleteSnapshots: deleteSnapshots,
  );

  @override
  Future<String> agentClearFinishedSessions({
    required String appDataDir,
    required AgentProjectTarget target,
    required bool deleteSnapshots,
  }) => frb_api.agentClearFinishedSessions(
    appDataDir: appDataDir,
    target: target,
    deleteSnapshots: deleteSnapshots,
  );

  @override
  Future<String> cliAgentLoadConfig({required String appDataDir}) =>
      frb_api.cliAgentLoadConfig(appDataDir: appDataDir);

  @override
  Future<void> cliAgentSaveConfig({
    required String appDataDir,
    required String configJson,
  }) => frb_api.cliAgentSaveConfig(
    appDataDir: appDataDir,
    configJson: configJson,
  );

  @override
  Future<String> cliAgentDiscoverPresets() => frb_api.cliAgentDiscoverPresets();

  @override
  Future<String> cliAgentTestConnection({
    required String profileJson,
    String? cwd,
  }) => frb_api.cliAgentTestConnection(profileJson: profileJson, cwd: cwd);

  @override
  Future<String> mcpBuildClientConfig({
    required String appDataDir,
    String? projectDir,
    required bool readOnly,
  }) => frb_api.mcpBuildClientConfig(
    appDataDir: appDataDir,
    projectDir: projectDir,
    readOnly: readOnly,
  );

  @override
  Future<List<AgentTurnChangeSummary>> agentListTurnSnapshots({
    required String appDataDir,
    required AgentProjectTarget target,
  }) => frb_api.agentListTurnSnapshots(appDataDir: appDataDir, target: target);

  @override
  Future<AgentRollbackResult> agentRollbackTurn({
    required String appDataDir,
    required AgentProjectTarget target,
    required String snapshotId,
  }) => frb_api.agentRollbackTurn(
    appDataDir: appDataDir,
    target: target,
    snapshotId: snapshotId,
  );

  @override
  Future<String> agentExtensionsOverview({required String appDataDir}) =>
      frb_api.agentExtensionsOverview(appDataDir: appDataDir);

  @override
  Future<String> agentReadSkillFile({
    required String appDataDir,
    required String skillId,
    String? referencePath,
    bool officialOnly = false,
  }) => frb_api.agentReadSkillFile(
    appDataDir: appDataDir,
    skillId: skillId,
    referencePath: referencePath,
    officialOnly: officialOnly,
  );

  @override
  Future<String> agentSaveCustomSkillFile({
    required String appDataDir,
    required String skillId,
    required String relPath,
    required String content,
  }) => frb_api.agentSaveCustomSkillFile(
    appDataDir: appDataDir,
    skillId: skillId,
    relPath: relPath,
    content: content,
  );

  @override
  Future<void> agentDeleteCustomSkill({
    required String appDataDir,
    required String skillId,
  }) =>
      frb_api.agentDeleteCustomSkill(appDataDir: appDataDir, skillId: skillId);

  @override
  Future<void> agentDeleteCustomSkillReference({
    required String appDataDir,
    required String skillId,
    required String referencePath,
  }) => frb_api.agentDeleteCustomSkillReference(
    appDataDir: appDataDir,
    skillId: skillId,
    referencePath: referencePath,
  );

  @override
  Future<String> agentImportCustomSkill({
    required String appDataDir,
    String? sourcePath,
    String? fileName,
    Uint8List? bytes,
    String? skillIdOverride,
    bool overwrite = false,
  }) => frb_api.agentImportCustomSkill(
    appDataDir: appDataDir,
    sourcePath: sourcePath,
    fileName: fileName,
    bytes: bytes,
    skillIdOverride: skillIdOverride,
    overwrite: overwrite,
  );

  @override
  Future<String> agentSaveBuiltinOverrideFile({
    required String appDataDir,
    required String skillId,
    required String relPath,
    required String content,
  }) => frb_api.agentSaveBuiltinOverrideFile(
    appDataDir: appDataDir,
    skillId: skillId,
    relPath: relPath,
    content: content,
  );

  @override
  Future<void> agentResetBuiltinOverride({
    required String appDataDir,
    required String skillId,
  }) => frb_api.agentResetBuiltinOverride(
    appDataDir: appDataDir,
    skillId: skillId,
  );

  @override
  Future<String> agentLoadInstructions({
    required String appDataDir,
    AgentProjectTarget? target,
  }) => frb_api.agentLoadInstructions(appDataDir: appDataDir, target: target);

  @override
  Future<String> agentSaveInstructions({
    required String appDataDir,
    required String scope,
    AgentProjectTarget? target,
    required String content,
  }) => frb_api.agentSaveInstructions(
    appDataDir: appDataDir,
    scope: scope,
    target: target,
    content: content,
  );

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
  Future<List<String>> llmListModels({
    required String endpointUrl,
    required String apiKey,
  }) => frb_api.llmListModels(endpointUrl: endpointUrl, apiKey: apiKey);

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
  }) =>
      frb_api.storageLoadWorldSession(appDataDir: appDataDir, worldId: worldId);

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
  Future<String> storageCreateSaveWithOpening({
    required String appDataDir,
    required String worldId,
    required String saveName,
    required String openingOptionsJson,
  }) => frb_api.storageCreateSaveWithOpening(
    appDataDir: appDataDir,
    worldId: worldId,
    saveName: saveName,
    openingOptionsJson: openingOptionsJson,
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
  Future<String> storageRenameSave({
    required String appDataDir,
    required String worldId,
    required String saveId,
    required String saveName,
  }) => frb_api.storageRenameSave(
    appDataDir: appDataDir,
    worldId: worldId,
    saveId: saveId,
    saveName: saveName,
  );

  @override
  Future<String> storageDeleteSave({
    required String appDataDir,
    required String worldId,
    required String saveId,
  }) => frb_api.storageDeleteSave(
    appDataDir: appDataDir,
    worldId: worldId,
    saveId: saveId,
  );

  @override
  Future<String> storageUpdateSavePreferences({
    required String appDataDir,
    required String worldId,
    required String patchJson,
    bool? living,
  }) => frb_api.storageUpdateSavePreferences(
    appDataDir: appDataDir,
    worldId: worldId,
    patchJson: patchJson,
    living: living,
  );

  @override
  Future<String> novelUpdateNormsBinding({
    required String appDataDir,
    required String worldId,
    String? branchId,
    String? textNorms,
    String? stylePreset,
  }) => frb_api.novelUpdateNormsBinding(
    appDataDir: appDataDir,
    worldId: worldId,
    branchId: branchId,
    textNorms: textNorms,
    stylePreset: stylePreset,
  );

  @override
  Future<String> normsLoadOverview({
    required String appDataDir,
    String? worldId,
    String? localRoot,
  }) => frb_api.normsLoadOverview(
    appDataDir: appDataDir,
    worldId: worldId,
    localRoot: localRoot,
  );

  @override
  Future<String> normsSavePreset({
    required String appDataDir,
    required String scope,
    String? worldId,
    String? localRoot,
    required String category,
    required String name,
    required String metaJson,
    required String body,
  }) => frb_api.normsSavePreset(
    appDataDir: appDataDir,
    scope: scope,
    worldId: worldId,
    localRoot: localRoot,
    category: category,
    name: name,
    metaJson: metaJson,
    body: body,
  );

  @override
  Future<String> normsDeletePreset({
    required String appDataDir,
    required String scope,
    String? worldId,
    String? localRoot,
    required String category,
    required String name,
  }) => frb_api.normsDeletePreset(
    appDataDir: appDataDir,
    scope: scope,
    worldId: worldId,
    localRoot: localRoot,
    category: category,
    name: name,
  );

  @override
  Future<String> normsUpdateProjectConfig({
    required String appDataDir,
    String? worldId,
    String? localRoot,
    required String textNorms,
    required String stylePreset,
  }) => frb_api.normsUpdateProjectConfig(
    appDataDir: appDataDir,
    worldId: worldId,
    localRoot: localRoot,
    textNorms: textNorms,
    stylePreset: stylePreset,
  );

  @override
  Future<String> normsExportBuiltinMarkdown({
    required String category,
    required String nameOrId,
  }) => frb_api.normsExportBuiltinMarkdown(
    category: category,
    nameOrId: nameOrId,
  );

  @override
  Future<String> normsParseStPreset({
    String? sourcePath,
    String? fileName,
    Uint8List? rawBytes,
  }) => frb_api.normsParseStPreset(
    sourcePath: sourcePath,
    fileName: fileName,
    rawBytes: rawBytes,
  );

  @override
  Future<String> normsMergeStPresetMarkdown({required String payloadJson}) =>
      frb_api.normsMergeStPresetMarkdown(payloadJson: payloadJson);

  @override
  Future<String> normsBuildStConvertPrompt({required String payloadJson}) =>
      frb_api.normsBuildStConvertPrompt(payloadJson: payloadJson);

  @override
  Future<String> normsParseStConvertResponse({
    required String rawText,
    String optionsJson = '{}',
  }) => frb_api.normsParseStConvertResponse(
    rawText: rawText,
    optionsJson: optionsJson,
  );

  @override
  Future<String> playExtractTurnOptions({required String narration}) =>
      frb_api.playExtractTurnOptions(narration: narration);

  @override
  Future<String> storagePrepareOpeningPrompt({
    required String appDataDir,
    required String worldId,
    required String hint,
  }) => frb_api.storagePrepareOpeningPrompt(
    appDataDir: appDataDir,
    worldId: worldId,
    hint: hint,
  );

  @override
  Future<String> storageCommitOpeningNarration({
    required String appDataDir,
    required String worldId,
    required String narration,
  }) => frb_api.storageCommitOpeningNarration(
    appDataDir: appDataDir,
    worldId: worldId,
    narration: narration,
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
    bool rollbackGrowth = false,
  }) => frb_api.storageRollbackTurn(
    appDataDir: appDataDir,
    worldId: worldId,
    targetFloor: targetFloor,
    rollbackGrowth: rollbackGrowth,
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
  Future<String> storageLoadCreativePrefs({required String appDataDir}) =>
      frb_api.storageLoadCreativePrefs(appDataDir: appDataDir);

  @override
  Future<String> storageSaveCreativePrefs({
    required String appDataDir,
    required String prefsJson,
  }) => frb_api.storageSaveCreativePrefs(
    appDataDir: appDataDir,
    prefsJson: prefsJson,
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

  @override
  Future<String> novelLoadWorkspace({
    required String appDataDir,
    required String worldId,
  }) => frb_api.novelLoadWorkspace(appDataDir: appDataDir, worldId: worldId);

  @override
  Future<String> novelUpdateBookMeta({
    required String appDataDir,
    required String worldId,
    required String bookTitle,
    required String authorNote,
    required String defaultStyle,
  }) => frb_api.novelUpdateBookMeta(
    appDataDir: appDataDir,
    worldId: worldId,
    bookTitle: bookTitle,
    authorNote: authorNote,
    defaultStyle: defaultStyle,
  );

  @override
  Future<String> novelCreateChapter({
    required String appDataDir,
    required String worldId,
    required String branchId,
    required String title,
    required String anchorJson,
    required String initialContent,
    String? sourceSaveId,
    int? sourceFromFloor,
    int? sourceToFloor,
  }) => frb_api.novelCreateChapter(
    appDataDir: appDataDir,
    worldId: worldId,
    branchId: branchId,
    title: title,
    anchorJson: anchorJson,
    initialContent: initialContent,
    sourceSaveId: sourceSaveId,
    sourceFromFloor: sourceFromFloor,
    sourceToFloor: sourceToFloor,
  );

  @override
  Future<String> novelReadChapter({
    required String appDataDir,
    required String worldId,
    required String chapterId,
  }) => frb_api.novelReadChapter(
    appDataDir: appDataDir,
    worldId: worldId,
    chapterId: chapterId,
  );

  @override
  Future<String> novelSaveChapter({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    String? title,
    String? status,
    String? anchorJson,
    String? content,
  }) => frb_api.novelSaveChapter(
    appDataDir: appDataDir,
    worldId: worldId,
    chapterId: chapterId,
    title: title,
    status: status,
    anchorJson: anchorJson,
    content: content,
  );

  @override
  Future<String> novelReorderChapters({
    required String appDataDir,
    required String worldId,
    required String branchId,
    required List<String> orderedChapterIds,
  }) => frb_api.novelReorderChapters(
    appDataDir: appDataDir,
    worldId: worldId,
    branchId: branchId,
    orderedChapterIds: orderedChapterIds,
  );

  @override
  Future<String> novelDeleteChapter({
    required String appDataDir,
    required String worldId,
    required String chapterId,
  }) => frb_api.novelDeleteChapter(
    appDataDir: appDataDir,
    worldId: worldId,
    chapterId: chapterId,
  );

  @override
  Future<String> novelCreateBranch({
    required String appDataDir,
    required String worldId,
    required String title,
    String? baseWorldlineId,
    String? baseAnchorTime,
    String? baseAnchorEventId,
    required String premise,
    required String historyChoicesJson,
  }) => frb_api.novelCreateBranch(
    appDataDir: appDataDir,
    worldId: worldId,
    title: title,
    baseWorldlineId: baseWorldlineId,
    baseAnchorTime: baseAnchorTime,
    baseAnchorEventId: baseAnchorEventId,
    premise: premise,
    historyChoicesJson: historyChoicesJson,
  );

  @override
  Future<String> novelUpdateBranch({
    required String appDataDir,
    required String worldId,
    required String branchId,
    required String title,
    String? baseWorldlineId,
    String? baseAnchorTime,
    String? baseAnchorEventId,
    required String premise,
    required String historyChoicesJson,
  }) => frb_api.novelUpdateBranch(
    appDataDir: appDataDir,
    worldId: worldId,
    branchId: branchId,
    title: title,
    baseWorldlineId: baseWorldlineId,
    baseAnchorTime: baseAnchorTime,
    baseAnchorEventId: baseAnchorEventId,
    premise: premise,
    historyChoicesJson: historyChoicesJson,
  );

  @override
  Future<String> novelDeleteBranch({
    required String appDataDir,
    required String worldId,
    required String branchId,
  }) => frb_api.novelDeleteBranch(
    appDataDir: appDataDir,
    worldId: worldId,
    branchId: branchId,
  );

  @override
  Future<String> novelPreparePovContext({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    required String instruction,
  }) => frb_api.novelPreparePovContext(
    appDataDir: appDataDir,
    worldId: worldId,
    chapterId: chapterId,
    instruction: instruction,
  );

  @override
  Future<String> novelCheckChapterConsistency({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    required String chapterText,
  }) => frb_api.novelCheckChapterConsistency(
    appDataDir: appDataDir,
    worldId: worldId,
    chapterId: chapterId,
    chapterText: chapterText,
  );

  @override
  Future<String> novelPreparePlayAdaptation({
    required String appDataDir,
    required String worldId,
    String? saveId,
    int? fromFloor,
    int? toFloor,
    required String style,
    String? povGroupId,
    int? targetSectionIndex,
  }) => frb_api.novelPreparePlayAdaptation(
    appDataDir: appDataDir,
    worldId: worldId,
    saveId: saveId,
    fromFloor: fromFloor,
    toFloor: toFloor,
    style: style,
    povGroupId: povGroupId,
    targetSectionIndex: targetSectionIndex,
  );

  @override
  Future<NovelExportResult> novelExportBook({
    required String appDataDir,
    required String worldId,
    required String format,
    required String scope,
    required String outputPath,
  }) => frb_api.novelExportBook(
    appDataDir: appDataDir,
    worldId: worldId,
    format: format,
    scope: scope,
    outputPath: outputPath,
  );

  @override
  Future<String> novelPrepareSyncPrompt({
    required String appDataDir,
    required String worldId,
    required String chapterId,
  }) => frb_api.novelPrepareSyncPrompt(
    appDataDir: appDataDir,
    worldId: worldId,
    chapterId: chapterId,
  );

  @override
  Future<String> novelApplySyncProposal({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    required String proposalJson,
    required bool dryRun,
  }) => frb_api.novelApplySyncProposal(
    appDataDir: appDataDir,
    worldId: worldId,
    chapterId: chapterId,
    proposalJson: proposalJson,
    dryRun: dryRun,
  );

  @override
  Future<String> novelStartPlayFromChapter({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    String? saveName,
  }) => frb_api.novelStartPlayFromChapter(
    appDataDir: appDataDir,
    worldId: worldId,
    chapterId: chapterId,
    saveName: saveName,
  );

  @override
  Future<String> ideInspectProject({
    required String filesJson,
    String optionsJson = '{}',
  }) =>
      frb_api.ideInspectProject(filesJson: filesJson, optionsJson: optionsJson);

  @override
  Future<String> ideFormatWorldbook({
    required String filesJson,
    String optionsJson = '{}',
  }) => frb_api.ideFormatWorldbook(
    filesJson: filesJson,
    optionsJson: optionsJson,
  );

  @override
  Future<String> ideMigrateProfiles({
    required String filesJson,
    String optionsJson = '{}',
  }) => frb_api.ideMigrateProfiles(
    filesJson: filesJson,
    optionsJson: optionsJson,
  );

  @override
  Future<String> ideCreateEntityTemplate({
    required String entityKind,
    String payloadJson = '{}',
  }) => frb_api.ideCreateEntityTemplate(
    entityKind: entityKind,
    payloadJson: payloadJson,
  );

  @override
  Future<String> ideParseEntityForm({
    required String filePath,
    required String content,
    String optionsJson = '{}',
  }) => frb_api.ideParseEntityForm(
    filePath: filePath,
    content: content,
    optionsJson: optionsJson,
  );

  @override
  Future<String> ideSerializeEntityForm({
    required String filePath,
    required String formJson,
  }) => frb_api.ideSerializeEntityForm(filePath: filePath, formJson: formJson);

  @override
  Future<String> workspaceOpenLocal({
    required String appDataDir,
    required String rootPath,
  }) => frb_api.workspaceOpenLocal(appDataDir: appDataDir, rootPath: rootPath);

  @override
  Future<String> workspaceOpenSandboxWorld({
    required String appDataDir,
    required String worldId,
  }) => frb_api.workspaceOpenSandboxWorld(
    appDataDir: appDataDir,
    worldId: worldId,
  );

  @override
  Future<String> workspaceInitLocalProject({
    required String appDataDir,
    required String rootPath,
    required String title,
  }) => frb_api.workspaceInitLocalProject(
    appDataDir: appDataDir,
    rootPath: rootPath,
    title: title,
  );

  @override
  Future<String> workspaceInitLocalProjectWithOptions({
    required String appDataDir,
    required String rootPath,
    required String title,
    required String premise,
    required String protagonistName,
    required String openingGreeting,
  }) => frb_api.workspaceInitLocalProjectWithOptions(
    appDataDir: appDataDir,
    rootPath: rootPath,
    title: title,
    premise: premise,
    protagonistName: protagonistName,
    openingGreeting: openingGreeting,
  );

  @override
  Future<String> workspaceReadFile({
    required String rootPath,
    required String relPath,
  }) => frb_api.workspaceReadFile(rootPath: rootPath, relPath: relPath);

  @override
  Future<Uint8List> workspaceReadBinaryFile({
    required String rootPath,
    required String relPath,
  }) => frb_api.workspaceReadBinaryFile(rootPath: rootPath, relPath: relPath);

  @override
  Future<String> workspaceImportBasemap({
    required String rootPath,
    String? sourcePath,
    Uint8List? bytes,
    required String targetRelPath,
  }) => frb_api.workspaceImportBasemap(
    rootPath: rootPath,
    sourcePath: sourcePath,
    bytes: bytes,
    targetRelPath: targetRelPath,
  );

  @override
  Future<String> workspaceWriteFile({
    required String rootPath,
    required String relPath,
    required String content,
  }) => frb_api.workspaceWriteFile(
    rootPath: rootPath,
    relPath: relPath,
    content: content,
  );

  @override
  Future<String> workspaceCreateFile({
    required String rootPath,
    required String relPath,
    required String content,
  }) => frb_api.workspaceCreateFile(
    rootPath: rootPath,
    relPath: relPath,
    content: content,
  );

  @override
  Future<String> workspaceRenameFile({
    required String rootPath,
    required String oldRelPath,
    required String newRelPath,
  }) => frb_api.workspaceRenameFile(
    rootPath: rootPath,
    oldRelPath: oldRelPath,
    newRelPath: newRelPath,
  );

  @override
  Future<String> workspaceDeleteFile({
    required String rootPath,
    required String relPath,
  }) => frb_api.workspaceDeleteFile(rootPath: rootPath, relPath: relPath);

  @override
  Future<String> workspaceApplyBatch({
    required String rootPath,
    required String writesJson,
    required String deletesJson,
  }) => frb_api.workspaceApplyBatch(
    rootPath: rootPath,
    writesJson: writesJson,
    deletesJson: deletesJson,
  );

  @override
  Future<String> workspacePollChanges({
    required String rootPath,
    required String knownFingerprintMapJson,
  }) => frb_api.workspacePollChanges(
    rootPath: rootPath,
    knownFingerprintMapJson: knownFingerprintMapJson,
  );

  @override
  Future<ExportPackageResult> workspaceExportCardPng({
    required String rootPath,
    required String outputPath,
  }) => frb_api.workspaceExportCardPng(
    rootPath: rootPath,
    outputPath: outputPath,
  );

  @override
  Future<ExportPackageResult> workspaceExportZip({
    required String rootPath,
    required String outputPath,
  }) => frb_api.workspaceExportZip(rootPath: rootPath, outputPath: outputPath);

  @override
  Future<String> workspacePreviewCardImport({
    required String appDataDir,
    required String cardPath,
    required String targetDir,
    String? worldId,
  }) => frb_api.workspacePreviewCardImport(
    appDataDir: appDataDir,
    cardPath: cardPath,
    targetDir: targetDir,
    worldId: worldId,
  );

  @override
  Future<String> workspaceImportCardWithMode({
    required String cardPath,
    required String targetDir,
    String optionsJson = '{}',
  }) => frb_api.workspaceImportCardWithMode(
    cardPath: cardPath,
    targetDir: targetDir,
    optionsJson: optionsJson,
  );

  @override
  Future<String> workspaceImportCardIntoDir({
    required String cardPath,
    required String targetDir,
  }) => frb_api.workspaceImportCardIntoDir(
    cardPath: cardPath,
    targetDir: targetDir,
  );

  @override
  Future<String> workspacePrepareLocalPlaySession({
    required String appDataDir,
    required String rootPath,
    bool reloadWorldbook = false,
  }) => frb_api.workspacePrepareLocalPlaySession(
    appDataDir: appDataDir,
    rootPath: rootPath,
    reloadWorldbook: reloadWorldbook,
  );

  @override
  Future<String> ideBuildWorldVisuals({
    required String filesJson,
    String optionsJson = '{}',
  }) => frb_api.ideBuildWorldVisuals(
    filesJson: filesJson,
    optionsJson: optionsJson,
  );

  @override
  Future<String> ideRunWhatIf({
    required String filesJson,
    String optionsJson = '{}',
  }) => frb_api.ideRunWhatIf(filesJson: filesJson, optionsJson: optionsJson);

  @override
  Future<String> idePreviewContext({
    required String filesJson,
    String optionsJson = '{}',
  }) =>
      frb_api.idePreviewContext(filesJson: filesJson, optionsJson: optionsJson);

  @override
  Future<String> ideQuerySpatialDistance({
    required String filesJson,
    required String fromId,
    required String toId,
    String optionsJson = '{}',
  }) => frb_api.ideQuerySpatialDistance(
    filesJson: filesJson,
    fromId: fromId,
    toId: toId,
    optionsJson: optionsJson,
  );

  @override
  Future<String> ideRenderLocationSlice({
    required String filesJson,
    required String focusId,
    String optionsJson = '{}',
  }) => frb_api.ideRenderLocationSlice(
    filesJson: filesJson,
    focusId: focusId,
    optionsJson: optionsJson,
  );

  @override
  Future<String> ideUpdateLocationSpatial({
    required String filesJson,
    required String payloadJson,
  }) => frb_api.ideUpdateLocationSpatial(
    filesJson: filesJson,
    payloadJson: payloadJson,
  );

  @override
  Future<String> ideMapBasemapCanvas({
    required String filesJson,
    String optionsJson = '{}',
  }) => frb_api.ideMapBasemapCanvas(
    filesJson: filesJson,
    optionsJson: optionsJson,
  );

  @override
  Future<String> ideValidateSafeSvg({required String svgText}) =>
      frb_api.ideValidateSafeSvg(svgText: svgText);

  @override
  Future<String> ideCalibrateBasemapBounds({required String payloadJson}) =>
      frb_api.ideCalibrateBasemapBounds(payloadJson: payloadJson);

  @override
  Stream<TerminalOutputEvent> terminalSpawn({
    required String sessionId,
    required String cwd,
    required int cols,
    required int rows,
    String? shellOverride,
  }) => frb_api.terminalSpawn(
    sessionId: sessionId,
    cwd: cwd,
    cols: cols,
    rows: rows,
    shellOverride: shellOverride,
  );

  @override
  Future<void> terminalWrite({
    required String sessionId,
    required String data,
  }) => frb_api.terminalWrite(sessionId: sessionId, data: data);

  @override
  Future<void> terminalResize({
    required String sessionId,
    required int cols,
    required int rows,
  }) => frb_api.terminalResize(sessionId: sessionId, cols: cols, rows: rows);

  @override
  Future<bool> terminalKill({required String sessionId}) =>
      frb_api.terminalKill(sessionId: sessionId);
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
    throw StateError(
      'Sandbox init failed: ${sandboxMap['errors'] ?? sandboxRaw}',
    );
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
