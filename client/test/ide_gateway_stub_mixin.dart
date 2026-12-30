import 'dart:convert';
import 'dart:typed_data';

import 'package:yggdrasill_client/bridge/ygg_bridge.dart';
import 'package:yggdrasill_client/models/agent_extensions_models.dart';

/// 为非 IDE 测试替身提供的 IDE / 本地工作区方法默认空实现。
mixin IdeGatewayStubMixin implements YggEngineGateway {
  @override
  Future<List<String>> llmListModels({
    required String endpointUrl,
    required String apiKey,
  }) async => const <String>[];

  @override
  Future<AgentSkillsCatalog> agentSkillsCatalog() async =>
      throw UnimplementedError();

  @override
  Future<AgentSkillDoc> agentLoadSkillDoc(
    String skillId, {
    String? referencePath,
  }) async => throw UnimplementedError();

  @override
  Stream<AgentStreamEvent> agentRunTurn(AgentRunRequest request) =>
      const Stream.empty();

  @override
  Future<bool> agentCancelRun(String runId) async => false;

  @override
  Future<bool> agentRespondApproval({
    required String runId,
    required String approvalId,
    required String optionId,
  }) async => false;

  @override
  Future<bool> agentRespondUserInput({
    required String runId,
    required String requestId,
    required String responseJson,
  }) async => false;

  @override
  Future<String> agentListSessions({
    required String appDataDir,
    required AgentProjectTarget target,
    String? query,
    String? backendFilter,
  }) async => '[]';

  @override
  Future<String> agentCreateSession({
    required String appDataDir,
    required AgentProjectTarget target,
    String? optionsJson,
  }) async =>
      '{"session_id":"sess-stub","title":"新对话","title_customized":false,"backend":"api","created_at":"","updated_at":"","turn_count":0,"snapshot_ids":[],"is_running":false}';

  @override
  Future<String> agentLoadSession({
    required String appDataDir,
    required AgentProjectTarget target,
    required String sessionId,
  }) async =>
      '{"session":{"session_id":"$sessionId","title":"新对话","title_customized":false,"backend":"api","created_at":"","updated_at":"","turn_count":0,"snapshot_ids":[],"is_running":false},"turns":[],"truncated":false}';

  @override
  Future<String> agentRenameSession({
    required String appDataDir,
    required AgentProjectTarget target,
    required String sessionId,
    required String title,
  }) async =>
      '{"session_id":"$sessionId","title":"$title","title_customized":true,"backend":"api","created_at":"","updated_at":"","turn_count":0,"snapshot_ids":[],"is_running":false}';

  @override
  Future<String> agentDeleteSession({
    required String appDataDir,
    required AgentProjectTarget target,
    required String sessionId,
    required bool deleteSnapshots,
  }) async =>
      '{"deleted_session_ids":["$sessionId"],"skipped_running_session_ids":[],"deleted_snapshot_ids":[],"retained_shared_snapshot_ids":[]}';

  @override
  Future<String> agentClearFinishedSessions({
    required String appDataDir,
    required AgentProjectTarget target,
    required bool deleteSnapshots,
  }) async =>
      '{"deleted_session_ids":[],"skipped_running_session_ids":[],"deleted_snapshot_ids":[],"retained_shared_snapshot_ids":[]}';

  @override
  Future<String> cliAgentLoadConfig({required String appDataDir}) async =>
      '{"primary_backend":"api","bookkeeper_backend":"api","permission_mode":"auto_approve","primary_cli":{"preset_id":"agy","adapter":"acp","command":"","args":[],"model":"","thought_level":"","proxy_mode":"follow","proxy_url":"","cached_models":[],"cached_thought_levels":[]},"bookkeeper_cli":{"preset_id":"omp","adapter":"acp","command":"","args":[],"model":"","thought_level":"","proxy_mode":"follow","proxy_url":"","cached_models":[],"cached_thought_levels":[]}}';

  @override
  Future<void> cliAgentSaveConfig({
    required String appDataDir,
    required String configJson,
  }) async {}

  @override
  Future<String> storageLoadCreativePrefs({required String appDataDir}) async =>
      '{"auto_approve_growth":false,"default_living":true,"default_turn_options":true}';

  @override
  Future<String> storageSaveCreativePrefs({
    required String appDataDir,
    required String prefsJson,
  }) async => prefsJson;

  @override
  Future<String> cliAgentDiscoverPresets() async => '[]';

  @override
  Future<String> cliAgentTestConnection({
    required String profileJson,
    String? cwd,
  }) async =>
      '{"ok":false,"elapsed_ms":0,"adapter":"acp","server_name":null,"server_version":null,"models":[],"current_model_id":null,"thought_levels":[],"current_thought_level_id":null,"error":"stub"}';

  @override
  Future<String> mcpBuildClientConfig({
    required String appDataDir,
    String? projectDir,
    required bool readOnly,
  }) async =>
      '{"ok":true,"source":"ygg_cli","command":"ygg","args":["mcp"],"config_json":"{}","mcpServers":{}}';

  @override
  Future<List<AgentTurnChangeSummary>> agentListTurnSnapshots({
    required String appDataDir,
    required AgentProjectTarget target,
  }) async => [];

  @override
  Future<AgentRollbackResult> agentRollbackTurn({
    required String appDataDir,
    required AgentProjectTarget target,
    required String snapshotId,
  }) async => throw UnimplementedError();

  @override
  Future<String> agentExtensionsOverview({required String appDataDir}) async {
    final catalog = await agentSkillsCatalog();
    return AgentExtensionsOverview.fromBuiltinCatalog(catalog).toJson();
  }

  @override
  Future<String> agentReadSkillFile({
    required String appDataDir,
    required String skillId,
    String? referencePath,
    bool officialOnly = false,
  }) async =>
      '{"skill_id":"$skillId","source":"builtin","path":"SKILL.md","reference_path":null,"content":"","references":[],"overridden":false,"override_active":false,"official_updated":false,"allow_edit_builtin_skills":false,"is_official_view":true,"base_tag":null}';

  @override
  Future<String> agentSaveCustomSkillFile({
    required String appDataDir,
    required String skillId,
    required String relPath,
    required String content,
  }) async =>
      '{"ok":true,"skill_id":"$skillId","path":"$relPath","references":[]}';

  @override
  Future<void> agentDeleteCustomSkill({
    required String appDataDir,
    required String skillId,
  }) async {}

  @override
  Future<void> agentDeleteCustomSkillReference({
    required String appDataDir,
    required String skillId,
    required String referencePath,
  }) async {}

  @override
  Future<String> agentImportCustomSkill({
    required String appDataDir,
    String? sourcePath,
    String? fileName,
    Uint8List? bytes,
    String? skillIdOverride,
    bool overwrite = false,
  }) async =>
      '{"skill_id":"imported-skill","display_name":"imported-skill","summary":"","file_count":1,"references_count":0,"skipped_count":0,"skipped_files":[],"overwritten":false}';

  @override
  Future<String> agentSaveBuiltinOverrideFile({
    required String appDataDir,
    required String skillId,
    required String relPath,
    required String content,
  }) async =>
      '{"ok":true,"skill_id":"$skillId","path":"$relPath","base_tag":"v0.2.1"}';

  @override
  Future<void> agentResetBuiltinOverride({
    required String appDataDir,
    required String skillId,
  }) async {}

  @override
  Future<String> agentLoadInstructions({
    required String appDataDir,
    AgentProjectTarget? target,
  }) async =>
      '{"global_content":"","global_bytes":0,"project_content":"","project_bytes":0,"max_prompt_bytes":16384}';

  @override
  Future<String> agentSaveInstructions({
    required String appDataDir,
    required String scope,
    AgentProjectTarget? target,
    required String content,
  }) async => '{"ok":true,"scope":"$scope","bytes":0,"max_prompt_bytes":16384}';

  @override
  Future<String> ideInspectProject({
    required String filesJson,
    String optionsJson = '{}',
  }) async =>
      '{"ok":true,"diagnostics":[],"symbols":[],"references":[],"summary":{}}';

  @override
  Future<String> ideFormatWorldbook({
    required String filesJson,
    String optionsJson = '{}',
  }) async =>
      '{"ok":true,"dryRun":true,"summary":{"totalFiles":0,"changedFiles":0,"errorCount":0},"files":[],"updatedFiles":{}}';

  @override
  Future<String> ideMigrateProfiles({
    required String filesJson,
    String optionsJson = '{}',
  }) async =>
      '{"ok":true,"dryRun":true,"summary":{},"groups":[],"diffs":[],"updatedFiles":{},"deletedFiles":[]}';

  @override
  Future<String> ideCreateEntityTemplate({
    required String entityKind,
    String payloadJson = '{}',
  }) async =>
      '{"ok":true,"entityKind":"","primaryPath":"","content":"","files":{}}';

  @override
  Future<String> ideParseEntityForm({
    required String filePath,
    required String content,
    String optionsJson = '{}',
  }) async => '{"ok":false,"supported":false,"error":"stub"}';

  @override
  Future<String> ideSerializeEntityForm({
    required String filePath,
    required String formJson,
  }) async => '{"ok":true,"yaml":""}';

  @override
  Future<String> workspaceOpenLocal({
    required String appDataDir,
    required String rootPath,
  }) async =>
      '{"ok":true,"rootPath":"","title":"","fileCount":0,"nodes":[],"files":{},"fingerprints":{},"recentProjects":[]}';

  @override
  Future<String> workspaceOpenSandboxWorld({
    required String appDataDir,
    required String worldId,
  }) async =>
      '{"ok":true,"rootPath":"","title":"","fileCount":0,"nodes":[],"files":{},"fingerprints":{},"recentProjects":[]}';

  @override
  Future<String> storageCreateSaveWithOpening({
    required String appDataDir,
    required String worldId,
    required String saveName,
    required String openingOptionsJson,
  }) => storageCreateSave(
    appDataDir: appDataDir,
    worldId: worldId,
    saveName: saveName,
  );

  @override
  Future<String> storageRenameSave({
    required String appDataDir,
    required String worldId,
    required String saveId,
    required String saveName,
  }) => storageLoadWorldSession(appDataDir: appDataDir, worldId: worldId);

  @override
  Future<String> storageDeleteSave({
    required String appDataDir,
    required String worldId,
    required String saveId,
  }) => storageLoadWorldSession(appDataDir: appDataDir, worldId: worldId);

  @override
  Future<String> workspaceInitLocalProject({
    required String appDataDir,
    required String rootPath,
    required String title,
  }) async =>
      '{"ok":true,"rootPath":"","title":"","fileCount":0,"nodes":[],"files":{},"fingerprints":{},"recentProjects":[]}';

  @override
  Future<String> workspaceInitLocalProjectWithOptions({
    required String appDataDir,
    required String rootPath,
    required String title,
    required String premise,
    required String protagonistName,
    required String openingGreeting,
  }) => workspaceInitLocalProject(
    appDataDir: appDataDir,
    rootPath: rootPath,
    title: title,
  );

  @override
  Future<String> workspaceReadFile({
    required String rootPath,
    required String relPath,
  }) async => '{"ok":true,"path":"","content":"","bytes":0,"fingerprint":""}';

  @override
  Future<Uint8List> workspaceReadBinaryFile({
    required String rootPath,
    required String relPath,
  }) async => Uint8List(0);

  @override
  Future<String> workspaceImportBasemap({
    required String rootPath,
    String? sourcePath,
    Uint8List? bytes,
    required String targetRelPath,
  }) async {
    final mapFile = targetRelPath.startsWith('地图/')
        ? targetRelPath.substring(3)
        : targetRelPath;
    final kind = mapFile.toLowerCase().endsWith('.svg') ? 'svg' : 'bitmap';
    return '{"ok":true,"path":"$targetRelPath","mapFile":"$mapFile","bytes":${bytes?.length ?? 0},"fingerprint":"stub","kind":"$kind"}';
  }

  @override
  Future<String> workspaceWriteFile({
    required String rootPath,
    required String relPath,
    required String content,
  }) async => '{"ok":true,"path":"","bytes":0,"fingerprint":""}';

  @override
  Future<String> workspaceCreateFile({
    required String rootPath,
    required String relPath,
    required String content,
  }) async => '{"ok":true,"path":"","bytes":0,"fingerprint":""}';

  @override
  Future<String> workspaceRenameFile({
    required String rootPath,
    required String oldRelPath,
    required String newRelPath,
  }) async => '{"ok":true,"oldPath":"","newPath":"","fingerprint":""}';

  @override
  Future<String> workspaceDeleteFile({
    required String rootPath,
    required String relPath,
  }) async => '{"ok":true,"path":""}';

  @override
  Future<String> workspaceApplyBatch({
    required String rootPath,
    required String writesJson,
    required String deletesJson,
  }) async => '{"ok":true,"written":[],"deleted":[],"fingerprints":{}}';

  @override
  Future<String> workspacePollChanges({
    required String rootPath,
    required String knownFingerprintMapJson,
  }) async =>
      '{"ok":true,"hasChanges":false,"created":[],"modified":[],"deleted":[],"fingerprints":{},"nodes":[]}';

  @override
  Future<ExportPackageResult> workspaceExportCardPng({
    required String rootPath,
    required String outputPath,
  }) async => ExportPackageResult(
    outputPath: outputPath,
    bytes: BigInt.from(1024),
    sourceKind: 'local_workspace',
  );

  @override
  Future<ExportPackageResult> workspaceExportZip({
    required String rootPath,
    required String outputPath,
  }) async => ExportPackageResult(
    outputPath: outputPath,
    bytes: BigInt.from(1024),
    sourceKind: 'local_workspace_zip',
  );

  @override
  Future<String> workspacePreviewCardImport({
    required String appDataDir,
    required String cardPath,
    required String targetDir,
    String? worldId,
  }) async =>
      '{"ok":true,"cardTitle":"","cardForm":"single_character","isEmptyTarget":true,"saveCount":0,"hasProgressSave":false,"archivePrefix":"来源资料/原卡拆包","incoming":{"roles":[],"entries":[],"settings":[],"presets":[],"counts":{"roles":0,"entries":0,"settings":0,"presets":0,"total":0}},"conflicts":{"roles":[],"entries":[],"settings":[],"presets":[],"total":0},"writes":{},"deletes":[],"stats":{"writtenCount":0,"skippedCount":0,"renamedCount":0,"overwrittenCount":0}}';

  @override
  Future<String> workspaceImportCardWithMode({
    required String cardPath,
    required String targetDir,
    String optionsJson = '{}',
  }) async =>
      '{"ok":true,"rootPath":"","title":"","cardForm":"single_character","mode":"merge_skip","archivePrefix":"来源资料/原卡拆包","fileCount":0,"deletedCount":0,"stats":{"writtenCount":0,"skippedCount":0,"renamedCount":0,"overwrittenCount":0}}';

  @override
  Future<String> workspaceImportCardIntoDir({
    required String cardPath,
    required String targetDir,
  }) async => '{"ok":true,"rootPath":"","title":"","fileCount":0}';

  @override
  Future<String> workspacePrepareLocalPlaySession({
    required String appDataDir,
    required String rootPath,
    bool reloadWorldbook = false,
  }) async =>
      '{"ok":true,"worldId":"local-stub","rootPath":"","reloaded":false,"fileCount":0,"title":"","session":{}}';

  @override
  Future<String> ideBuildWorldVisuals({
    required String filesJson,
    String optionsJson = '{}',
  }) async =>
      '{"ok":true,"meta":{"defaultWorldlineId":"","worldlines":[],"openingPlans":[],"locations":[]},"worldTree":{"worldlines":[],"chains":[],"nodes":[],"edges":[],"maxColumn":0,"maxRow":0,"totalNodes":0,"totalEdges":0},"relationGraph":{"nodes":[],"edges":[],"totalNodes":0,"totalEdges":0},"characterProfiles":[]}';

  @override
  Future<String> ideRunWhatIf({
    required String filesJson,
    String optionsJson = '{}',
  }) async =>
      '{"ok":true,"input":{"worldline":"","plan":"","axisEnd":"","excludedEvents":[],"branches":[],"disabledGroups":[]},"summary":{"removedCount":0,"addedCount":0,"branchChangedCount":0,"stoppedChainCount":0,"affectedCharacterCount":0,"anomalyCount":0},"removed":[],"added":[],"branchChanged":[],"statusChanged":[],"affectedCharacters":[],"anomalies":[]}';

  @override
  Future<String> idePreviewContext({
    required String filesJson,
    String optionsJson = '{}',
  }) async =>
      '{"ok":true,"input":{"worldline":"","plan":"","time":"","location":"","scene":"","presentGroups":[],"bookkeeping":false,"messages":[]},"totalChars":0,"sections":[],"budget":{},"hitEvents":{"experienced":[],"candidates":[]},"hitCharacters":[],"hitEntries":[],"mentions":[],"anomalies":[],"rendered":""}';

  @override
  Future<String> ideQuerySpatialDistance({
    required String filesJson,
    required String fromId,
    required String toId,
    String optionsJson = '{}',
  }) async =>
      '{"ok":true,"from":"$fromId","to":"$toId","sameSpace":true,"straight":null,"route":{"reachable":false,"path":[],"via":[],"crossSpace":false,"measured":false,"hasUnmeasuredSegment":false,"physicalDistanceBase":null,"physicalDistanceText":null,"effectiveDistanceBase":null,"effectiveDistanceText":null,"travelTimes":[],"segments":[],"summary":"通道不可达"},"summary":"直线：无法测距\\n通道：通道不可达"}';

  @override
  Future<String> ideRenderLocationSlice({
    required String filesJson,
    required String focusId,
    String optionsJson = '{}',
  }) async =>
      '{"ok":true,"focusId":"$focusId","slice":{"当前位置链":"$focusId","邻近与出口":[],"下级区域":[],"角色分布":[]},"text":"当前位置链：$focusId"}';

  @override
  Future<String> ideUpdateLocationSpatial({
    required String filesJson,
    required String payloadJson,
  }) async => '{"ok":true,"file":"","content":"","formattedCoord":[]}';

  @override
  Future<String> ideMapBasemapCanvas({
    required String filesJson,
    String optionsJson = '{}',
  }) async =>
      '{"ok":true,"targetLocationId":null,"targetFile":"地点/地点.txt","spaceId":"__world__","hasSpatialConfig":false,"hasPositionedNodes":false,"existingBasemap":null,"recommendedBasemapFile":"天下.svg","boundsBase":[-100,-100,100,100],"boundsFormatted":[-100,-100,100,100],"viewBox":{"minX":0,"minY":0,"width":1000,"height":1000,"attr":"0 0 1000 1000"},"scale":{"pxPerBaseUnitX":5,"pxPerBaseUnitY":5,"physicalWidthText":"200","physicalHeightText":"200"},"nodes":[],"edges":[],"themeTokens":{}}';

  @override
  Future<String> ideValidateSafeSvg({required String svgText}) async =>
      '{"ok":true,"errors":[]}';

  @override
  Future<String> ideCalibrateBasemapBounds({
    required String payloadJson,
  }) async =>
      '{"ok":true,"mode":"two_points","boundsBase":[-100,-100,100,100],"boundsFormatted":[-100,-100,100,100],"scaleBasePerPx":0.2,"maxErrorBase":0}';

  @override
  Stream<TerminalOutputEvent> terminalSpawn({
    required String sessionId,
    required String cwd,
    required int cols,
    required int rows,
    String? shellOverride,
  }) => const Stream<TerminalOutputEvent>.empty();

  @override
  Future<void> terminalWrite({
    required String sessionId,
    required String data,
  }) async {}

  @override
  Future<void> terminalResize({
    required String sessionId,
    required int cols,
    required int rows,
  }) async {}

  @override
  Future<bool> terminalKill({required String sessionId}) async => true;

  @override
  Future<String> novelPrepareSyncPrompt({
    required String appDataDir,
    required String worldId,
    required String chapterId,
  }) async => '{"ok":true,"chapterPath":"","messages":[],"schema":{}}';

  @override
  Future<String> novelApplySyncProposal({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    required String proposalJson,
    required bool dryRun,
  }) async =>
      '{"ok":true,"dryRun":true,"applied":{"newRoles":[],"newEntries":[],"dynamicEvents":[],"confirmEvents":[]},"writtenFiles":{},"deletedFiles":[],"movedFiles":[],"checkSummary":{"错误":0}}';

  @override
  Future<String> novelStartPlayFromChapter({
    required String appDataDir,
    required String worldId,
    required String chapterId,
    String? saveName,
  }) async =>
      '{"ok":true,"save_id":"save-stub","save_name":"试戏存档","chapter_path":"","seed":{"time":"","worldline":"","roleplay":""}}';

  @override
  Future<String> storageUpdateSavePreferences({
    required String appDataDir,
    required String worldId,
    required String patchJson,
    bool? living,
  }) async => '{"ok":false}';

  @override
  Future<String> novelUpdateNormsBinding({
    required String appDataDir,
    required String worldId,
    String? branchId,
    String? textNorms,
    String? stylePreset,
  }) async => '{"ok":false}';

  @override
  Future<String> normsLoadOverview({
    required String appDataDir,
    String? worldId,
    String? localRoot,
  }) async =>
      '{"ok":true,"config":{"文本规范":"关闭","文风":"不限定"},"projectConfig":{"文本规范":"关闭","文风":"不限定"},"hasConfig":false,"hasNormsDir":false,"projectScopeAvailable":true,"globalRoot":"","presets":{"文本规范":[{"id":"builtin","name":"内置默认","category":"文本规范","source":"builtin","readonly":true,"meta":{"标题":"内置默认","简介":"标点、套话禁区与视角收束规范。"},"body":"不用破折号；不用八股微表情。"}],"文风":[{"id":"冷峻简练","name":"冷峻简练","category":"文风","source":"builtin","readonly":true,"meta":{"标题":"冷峻简练","简介":"短句白描。"},"body":"以短句驱动叙事。"},{"id":"轻对话感","name":"轻对话感","category":"文风","source":"builtin","readonly":true,"meta":{"标题":"轻对话感","简介":"提高对白占比。"},"body":"以对白推进节奏。"},{"id":"电影感慢节奏","name":"电影感慢节奏","category":"文风","source":"builtin","readonly":true,"meta":{"标题":"电影感慢节奏","简介":"景别光影留白。"},"body":"按镜头远近推进。"},{"id":"古风古典","name":"古风古典","category":"文风","source":"builtin","readonly":true,"meta":{"标题":"古风古典","简介":"半文半白。"},"body":"行文端雅沉稳。"},{"id":"克制悬疑","name":"克制悬疑","category":"文风","source":"builtin","readonly":true,"meta":{"标题":"克制悬疑","简介":"控速放线索。"},"body":"保持叙述冷静克制。"},{"id":"轻松群像","name":"轻松群像","category":"文风","source":"builtin","readonly":true,"meta":{"标题":"轻松群像","简介":"多角色互动鲜活。"},"body":"突出不同性格。"}],"旁白":[{"id":"客观史官","name":"客观史官","category":"旁白","source":"builtin","readonly":true,"meta":{"称呼":"史官","身份":"旁观史官","性格立场":"冷静克制","口吻":"平实雅正"},"body":"冷静交代局势背景。"},{"id":"场外吐槽役","name":"场外吐槽役","category":"旁白","source":"builtin","readonly":true,"meta":{"称呼":"场外解说","身份":"局外观众","性格立场":"敏锐机灵","口吻":"口语轻快"},"body":"简短插科打诨。"}]}}';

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
  }) async => normsLoadOverview(
    appDataDir: appDataDir,
    worldId: worldId,
    localRoot: localRoot,
  );

  @override
  Future<String> normsDeletePreset({
    required String appDataDir,
    required String scope,
    String? worldId,
    String? localRoot,
    required String category,
    required String name,
  }) async => normsLoadOverview(
    appDataDir: appDataDir,
    worldId: worldId,
    localRoot: localRoot,
  );

  @override
  Future<String> normsUpdateProjectConfig({
    required String appDataDir,
    String? worldId,
    String? localRoot,
    required String textNorms,
    required String stylePreset,
  }) async => normsLoadOverview(
    appDataDir: appDataDir,
    worldId: worldId,
    localRoot: localRoot,
  );

  @override
  Future<String> normsExportBuiltinMarkdown({
    required String category,
    required String nameOrId,
  }) async =>
      '{"ok":true,"category":"$category","name":"$nameOrId","markdown":"---\\n标题: $nameOrId\\n---\\n\\n示例正文\\n"}';

  @override
  Future<String> normsParseStPreset({
    String? sourcePath,
    String? fileName,
    Uint8List? rawBytes,
  }) async =>
      '{"ok":true,"enabledEntries":[],"disabledEntries":[],"filteredEntries":[],"filteredBreakdown":{},"sampling":{},"summary":{"sourceName":"stub","totalPrompts":0,"enabledCount":0,"disabledCount":0,"filteredCount":0,"enabledTotalChars":0,"unwrappedVarCount":0,"hasExtensions":false,"regexScriptCount":0,"strippedExtensionsBytes":0,"warnings":[]}}';

  @override
  Future<String> normsMergeStPresetMarkdown({
    required String payloadJson,
  }) async =>
      '{"ok":true,"category":"文本规范","name":"stub","meta":{},"body":"","markdown":"","selectedCount":0,"selectedIds":[],"charCount":0,"warnings":[]}';

  @override
  Future<String> normsBuildStConvertPrompt({
    required String payloadJson,
  }) async =>
      '{"ok":true,"messages":[{"role":"system","content":""},{"role":"user","content":""}],"schema":{},"selectedCount":0,"inputChars":0,"warnings":[]}';

  @override
  Future<String> normsParseStConvertResponse({
    required String rawText,
    String optionsJson = '{}',
  }) async =>
      '{"ok":true,"drafts":{"textNorms":{"enabled":false,"name":"t","title":"t","summary":"","body":"","markdown":""},"style":{"enabled":false,"name":"s","title":"s","summary":"","pov":"","length":"","body":"","markdown":""},"narrator":{"enabled":false,"name":"n","title":"n","role":"","traits":"","voice":"","body":"","markdown":""}},"droppedNotes":[],"warnings":[]}';

  @override
  Future<String> storagePrepareOpeningPrompt({
    required String appDataDir,
    required String worldId,
    required String hint,
  }) async => '{"system":"","user":""}';

  @override
  Future<String> storageCommitOpeningNarration({
    required String appDataDir,
    required String worldId,
    required String narration,
  }) => storageLoadWorldSession(appDataDir: appDataDir, worldId: worldId);

  @override
  Future<String> playExtractTurnOptions({required String narration}) async =>
      jsonEncode(<String, dynamic>{
        'cleanNarration': narration,
        'options': const <String>[],
        'extracted': false,
      });
}
