import 'package:yggdrasill_client/bridge/ygg_bridge.dart';

/// 为非 IDE 测试替身提供的 IDE / 本地工作区方法默认空实现。
mixin IdeGatewayStubMixin implements YggEngineGateway {
  @override
  Future<String> ideInspectProject({
    required String filesJson,
    String optionsJson = '{}',
  }) async => '{"ok":true,"diagnostics":[],"symbols":[],"references":[],"summary":{}}';

  @override
  Future<String> ideFormatWorldbook({
    required String filesJson,
    String optionsJson = '{}',
  }) async => '{"ok":true,"dryRun":true,"summary":{"totalFiles":0,"changedFiles":0,"errorCount":0},"files":[],"updatedFiles":{}}';

  @override
  Future<String> ideMigrateProfiles({
    required String filesJson,
    String optionsJson = '{}',
  }) async => '{"ok":true,"dryRun":true,"summary":{},"groups":[],"diffs":[],"updatedFiles":{},"deletedFiles":[]}';

  @override
  Future<String> ideCreateEntityTemplate({
    required String entityKind,
    String payloadJson = '{}',
  }) async => '{"ok":true,"entityKind":"","primaryPath":"","content":"","files":{}}';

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
  }) async => '{"ok":true,"rootPath":"","title":"","fileCount":0,"nodes":[],"files":{},"fingerprints":{},"recentProjects":[]}';

  @override
  Future<String> workspaceOpenSandboxWorld({
    required String appDataDir,
    required String worldId,
  }) async => '{"ok":true,"rootPath":"","title":"","fileCount":0,"nodes":[],"files":{},"fingerprints":{},"recentProjects":[]}';

  @override
  Future<String> workspaceInitLocalProject({
    required String appDataDir,
    required String rootPath,
    required String title,
  }) async => '{"ok":true,"rootPath":"","title":"","fileCount":0,"nodes":[],"files":{},"fingerprints":{},"recentProjects":[]}';

  @override
  Future<String> workspaceReadFile({
    required String rootPath,
    required String relPath,
  }) async => '{"ok":true,"path":"","content":"","bytes":0,"fingerprint":""}';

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
  }) async => '{"ok":true,"hasChanges":false,"created":[],"modified":[],"deleted":[],"fingerprints":{},"nodes":[]}';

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
  Future<String> workspaceImportCardIntoDir({
    required String cardPath,
    required String targetDir,
  }) async => '{"ok":true,"rootPath":"","title":"","fileCount":0}';
}
