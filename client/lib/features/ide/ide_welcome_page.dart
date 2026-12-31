import 'dart:async';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app.dart';
import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../utils/export_file_helper.dart';
import '../../utils/filename_utils.dart';
import '../../widgets/desktop_title_bar.dart';
import '../../widgets/ygg_particle_tree.dart';
import '../onboarding/onboarding_dialog.dart';
import '../settings/settings_page.dart';
import '../settings/webdav_controller.dart';
import '../settings/webdav_controls.dart';
import '../workbench/workbench_pane_tree.dart';
import 'ide_shell_page.dart';

/// 桌面端欢迎页（单主列聚焦布局 + 无边框平面书页风）：
/// - 42px 一体式顶栏（macOS 左侧 78px 交通灯安全区 + 空白区拖拽/双击缩放 + 主题/设置按钮）；
/// - 顶部区：应用名 `Yggdrasill` + 3 枚主操作按钮（新建作品 / 打开目录 / 导入）；
/// - 主体区：单一平权「我的作品」列表，融合本地目录作品与示例/快速开局作品，单击直入工作台。
class IdeWelcomePage extends StatefulWidget {
  const IdeWelcomePage({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.settings,
    required this.onSettingsUpdated,
    required this.themeMode,
    required this.onToggleTheme,
    this.initialWorlds,
    this.onWorkspaceReady,
    this.showOnboardingOnReady = false,
    this.onOnboardingHandled,
    this.onRevealFolderOverride,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final AppSettings settings;
  final ValueChanged<AppSettings> onSettingsUpdated;
  final ThemeMode themeMode;
  final VoidCallback onToggleTheme;
  final List<WorldMeta>? initialWorlds;
  final Future<void> Function()? onWorkspaceReady;
  final bool showOnboardingOnReady;
  final VoidCallback? onOnboardingHandled;
  @visibleForTesting
  final ValueChanged<String>? onRevealFolderOverride;

  @override
  State<IdeWelcomePage> createState() => _IdeWelcomePageState();
}

sealed class _UnifiedWorkEntry {
  const _UnifiedWorkEntry(this.sortTimestamp);

  final String sortTimestamp;
}

class _LocalDirWorkEntry extends _UnifiedWorkEntry {
  _LocalDirWorkEntry(this.project) : super(project.lastOpenedAt);

  final RecentLocalProject project;
}

class _ManagedWorldWorkEntry extends _UnifiedWorkEntry {
  _ManagedWorldWorkEntry(this.world) : super(world.updatedAt);

  final WorldMeta world;
}

class _IdeWelcomePageState extends State<IdeWelcomePage> {
  static const String _bundledSanguoWorldId = 'sanguo-bundled';
  static const String _bundledCamelotWorldId = 'camelot-bundled';
  static const String _bundledSanguoAsset =
      'assets/bundled/sanguo.generated.zip';
  static const String _bundledCamelotAsset =
      'assets/bundled/camelot.generated.zip';

  List<WorldMeta> _worlds = <WorldMeta>[];
  bool _loading = true;
  String? _error;
  bool _onboardingPresented = false;
  bool _initStarted = false;
  int _cloudRevision = 0;
  Future<void>? _initFuture;

  AppSettings get _currentSettings =>
      YggSettingsScope.maybeOf(context) ?? widget.settings;

  bool _isChineseLocale(BuildContext context) =>
      Localizations.localeOf(context).languageCode.toLowerCase() == 'zh';

  String _preferredBundledWorldId(BuildContext context) =>
      _isChineseLocale(context)
      ? _bundledSanguoWorldId
      : _bundledCamelotWorldId;

  String _bundledAssetForWorldId(String worldId) =>
      worldId == _bundledCamelotWorldId
      ? _bundledCamelotAsset
      : _bundledSanguoAsset;

  String _bundledDisplayName(AppLocalizations l10n, String worldId) =>
      worldId == _bundledCamelotWorldId
      ? l10n.librarySampleCamelotTitle
      : l10n.librarySampleSanguoTitle;

  @override
  void initState() {
    super.initState();
    if (widget.initialWorlds != null) {
      _worlds = List<WorldMeta>.from(widget.initialWorlds!);
      _loading = false;
      _initStarted = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _workspaceReady();
      });
    }
    _maybeScheduleOnboarding();
  }

  void _workspaceReady() {
    final ready = widget.onWorkspaceReady;
    if (ready != null) unawaited(ready());
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_initStarted && widget.initialWorlds == null) {
      _initStarted = true;
      _initWorkspace(preferredWorldId: _preferredBundledWorldId(context));
    }
    final controller = WebDavScope.maybeOf(context);
    final revision = controller?.worldRevision ?? 0;
    if (revision != _cloudRevision) {
      _cloudRevision = revision;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) unawaited(_refreshSettingsAndWorlds());
      });
    }
  }

  @override
  void didUpdateWidget(covariant IdeWelcomePage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.showOnboardingOnReady && !oldWidget.showOnboardingOnReady) {
      _maybeScheduleOnboarding();
    }
  }

  void _maybeScheduleOnboarding() {
    if (!widget.showOnboardingOnReady || _onboardingPresented) return;
    _onboardingPresented = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      unawaited(_presentOnboarding());
    });
  }

  Future<void> _openSampleWorld() async {
    if (_initFuture != null) {
      await _initFuture;
      if (!mounted) return;
    }
    final preferredId = _preferredBundledWorldId(context);
    WorldMeta? sample = _worlds.where((w) => w.id == preferredId).firstOrNull;
    sample ??= _worlds.where((w) => w.sourceType == 'bundled').firstOrNull;
    sample ??= _worlds.firstOrNull;
    if (sample == null) {
      await _installBundledWorld(preferredId);
      if (!mounted) return;
      sample = _worlds.where((w) => w.id == preferredId).firstOrNull;
      sample ??= _worlds.where((w) => w.sourceType == 'bundled').firstOrNull;
      sample ??= _worlds.firstOrNull;
    }
    if (sample == null || !mounted) return;
    await _openWorldInIde(sample);
  }

  Future<void> _presentOnboarding() async {
    final outcome = await showOnboardingFlow(
      context: context,
      gateway: widget.gateway,
      appDataDir: widget.appDataDir,
      initialSettings: _currentSettings,
      onSettingsUpdated: widget.onSettingsUpdated,
      hasSampleWorldAction: true,
      preferBottomSheet: false,
    );
    widget.onOnboardingHandled?.call();
    if (!mounted) return;
    if (outcome == OnboardingOutcome.openSampleWorld) {
      await _openSampleWorld();
    }
  }

  Future<Uint8List?> _loadBundledBytes(String worldId) async {
    try {
      final data = await rootBundle.load(_bundledAssetForWorldId(worldId));
      return data.buffer.asUint8List();
    } catch (_) {
      return null;
    }
  }

  Future<void> _initWorkspace({
    String? preferredWorldId,
    bool notifyLoading = false,
  }) {
    final fut = _doInitWorkspace(
      preferredWorldId: preferredWorldId,
      notifyLoading: notifyLoading,
    );
    _initFuture = fut;
    return fut;
  }

  Future<void> _doInitWorkspace({
    String? preferredWorldId,
    bool notifyLoading = false,
  }) async {
    if (notifyLoading) {
      setState(() {
        _loading = true;
        _error = null;
      });
    }
    final primaryId = preferredWorldId ?? _preferredBundledWorldId(context);
    final otherId = primaryId == _bundledCamelotWorldId
        ? _bundledSanguoWorldId
        : _bundledCamelotWorldId;
    try {
      final primaryBytes = await _loadBundledBytes(primaryId);
      var worlds = await widget.gateway.storageInitWorkspace(
        appDataDir: widget.appDataDir,
        bundledSanguoZip: primaryBytes,
      );
      if (worlds.any((w) => w.id == otherId && w.sourceType == 'bundled')) {
        final otherBytes = await _loadBundledBytes(otherId);
        if (otherBytes != null && otherBytes.isNotEmpty) {
          worlds = await widget.gateway.storageInitWorkspace(
            appDataDir: widget.appDataDir,
            bundledSanguoZip: otherBytes,
          );
        }
      }
      if (!mounted) return;
      setState(() {
        _worlds = worlds;
        _error = null;
        _loading = false;
      });
      _workspaceReady();
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _error = err.toString();
        _loading = false;
      });
    }
  }

  Future<void> _refreshSettingsAndWorlds() async {
    try {
      final loaded = await widget.gateway.storageLoadSettings(
        widget.appDataDir,
      );
      if (mounted) widget.onSettingsUpdated(loaded);
    } catch (err) {
      if (mounted) setState(() => _error = err.toString());
    }
    try {
      final worlds = await widget.gateway.storageListWorlds(widget.appDataDir);
      if (!mounted) return;
      setState(() {
        _worlds = worlds;
        _error = null;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() => _error = err.toString());
    }
  }

  bool _isBundledWorld(WorldMeta world) =>
      world.sourceType == 'bundled' ||
      world.id == _bundledSanguoWorldId ||
      world.id == _bundledCamelotWorldId;

  Future<void> _installBundledWorld(String worldId) async {
    final bundled = await _loadBundledBytes(worldId);
    if (bundled == null || bundled.isEmpty || !mounted) return;
    setState(() => _loading = true);
    try {
      await widget.gateway.storageInstallBundledWorld(
        appDataDir: widget.appDataDir,
        bundledSanguoZip: bundled,
      );
      await _refreshSettingsAndWorlds();
    } catch (err) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(err.toString())));
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _onSampleMenuSelected(String worldId) async {
    final existing = _worlds.where((w) => w.id == worldId).firstOrNull;
    if (existing != null) {
      await _confirmResetBundledWorld(existing);
    } else {
      await _installBundledWorld(worldId);
    }
  }

  Future<void> _confirmResetBundledWorld(WorldMeta world) async {
    final l10n = AppLocalizations.of(context)!;
    final sampleName = _bundledDisplayName(l10n, world.id);
    final ok = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        key: const Key('reset-bundled-confirm-dialog'),
        title: Text(l10n.libraryResetBundledTitle),
        content: Text(l10n.libraryResetBundledBody(sampleName)),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(l10n.commonCancel),
          ),
          FilledButton(
            key: const Key('reset-bundled-confirm-btn'),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(l10n.libraryResetBundledConfirm),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    await _installBundledWorld(world.id);
  }

  Future<void> _openLocalProjectInIde(
    String rootPath, {
    WorkbenchTab? initialTab,
  }) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => IdeShellPage(
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          settings: _currentSettings,
          onSettingsUpdated: widget.onSettingsUpdated,
          themeMode: widget.themeMode,
          onToggleTheme: widget.onToggleTheme,
          initialRootPath: rootPath,
          initialTab: initialTab,
          availableWorlds: _worlds,
        ),
      ),
    );
    await _refreshSettingsAndWorlds();
  }

  Future<void> _openWorldInIde(
    WorldMeta world, {
    WorkbenchTab? initialTab,
  }) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => IdeShellPage(
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          settings: _currentSettings,
          onSettingsUpdated: widget.onSettingsUpdated,
          themeMode: widget.themeMode,
          onToggleTheme: widget.onToggleTheme,
          initialSandboxWorldId: world.id,
          initialTab: initialTab,
          availableWorlds: _worlds,
        ),
      ),
    );
    await _refreshSettingsAndWorlds();
  }

  Future<void> _pickAndOpenLocalProject() async {
    final l10n = AppLocalizations.of(context)!;
    final pickedUri = await FilePicker.pickDirectory(
      dialogTitle: l10n.libraryOpenLocalDialogTitle,
    );
    if (pickedUri == null || !mounted) return;
    final dirPath = pickedUri.scheme == 'file'
        ? pickedUri.toFilePath()
        : pickedUri.toString();
    if (dirPath.trim().isEmpty) return;
    await _openLocalProjectInIde(dirPath.trim());
  }

  Future<void> _showNewWorkDialog() async {
    final l10n = AppLocalizations.of(context)!;
    final outcome = await showDialog<_NewWorkDialogResult>(
      context: context,
      builder: (_) => _NewWorkDialog(
        gateway: widget.gateway,
        appDataDir: widget.appDataDir,
      ),
    );
    if (outcome == null || !mounted) return;

    switch (outcome) {
      case _NewLocalDirOutcome(
        :final dir,
        :final title,
        :final premise,
        :final protagonistName,
        :final openingGreeting,
      ):
        try {
          await widget.gateway.workspaceInitLocalProjectWithOptions(
            appDataDir: widget.appDataDir,
            rootPath: dir,
            title: title,
            premise: premise,
            protagonistName: protagonistName,
            openingGreeting: openingGreeting,
          );
          if (!mounted) return;
          await _openLocalProjectInIde(dir);
        } catch (err) {
          if (!mounted) return;
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text(l10n.ideToastOperationError(err.toString()))),
          );
        }
      case _NewQuickStartOutcome(:final world):
        await _refreshSettingsAndWorlds();
        if (!mounted) return;
        await _openWorldInIde(world, initialTab: WorkbenchTab.play());
    }
  }

  Future<void> _importWorldFile() async {
    final l10n = AppLocalizations.of(context)!;
    final picked = await FilePicker.pickFiles(
      dialogTitle: l10n.libraryImportDialogTitle,
      type: FileType.custom,
      allowedExtensions: const <String>['png', 'json', 'zip'],
    );
    if (picked.isEmpty) return;
    final path = picked.first.path;
    if (path == null || path.isEmpty) return;

    try {
      final lower = path.toLowerCase();
      final WorldMeta imported;
      if (lower.endsWith('.zip')) {
        imported = await widget.gateway.packageImportWorldZip(
          appDataDir: widget.appDataDir,
          zipPath: path,
        );
      } else {
        imported = await widget.gateway.packageImportCard(
          appDataDir: widget.appDataDir,
          filePath: path,
        );
      }
      await _refreshSettingsAndWorlds();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.libraryImportSuccess(imported.title))),
      );
      await _openWorldInIde(imported);
    } catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.libraryImportError(err.toString()))),
      );
    }
  }

  Future<void> _exportWorld(WorldMeta world, {required bool asPng}) async {
    final l10n = AppLocalizations.of(context)!;
    final ext = asPng ? 'png' : 'zip';
    final fileName = sanitizeExportFileName(
      world.title,
      ext,
      fallback: 'yggdrasill_world',
    );
    final stagePath =
        '${widget.appDataDir}${Platform.pathSeparator}exports${Platform.pathSeparator}${world.id}.$ext';
    try {
      final exported = await exportStagedFile(
        stagePath: stagePath,
        fileName: fileName,
        mimeType: asPng ? 'image/png' : 'application/zip',
        produceStageFile: (String path) => asPng
            ? widget.gateway.packageExportCardPng(
                appDataDir: widget.appDataDir,
                worldId: world.id,
                outputPath: path,
              )
            : widget.gateway.packageExportWorldZip(
                appDataDir: widget.appDataDir,
                worldId: world.id,
                outputPath: path,
              ),
      );
      if (!mounted || exported == null) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            l10n.libraryExportSuccess(
              exported.destinationLabel,
              (exported.artifact.bytes.toDouble() / 1024).toStringAsFixed(1),
            ),
          ),
        ),
      );
    } catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.libraryExportError(err.toString()))),
      );
    }
  }

  Future<void> _confirmDeleteWorld(WorldMeta world) async {
    final l10n = AppLocalizations.of(context)!;
    final ok = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        title: Text(l10n.libraryDeleteConfirmTitle),
        content: Text(l10n.libraryDeleteConfirmBody(world.title)),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(l10n.commonCancel),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: context.yggTokens.semanticError,
            ),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(l10n.commonDelete),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      await widget.gateway.storageDeleteWorld(
        appDataDir: widget.appDataDir,
        worldId: world.id,
      );
      await _refreshSettingsAndWorlds();
    } catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(err.toString())));
    }
  }

  Future<void> _revealFolder(String dirPath) async {
    final override = widget.onRevealFolderOverride;
    if (override != null) {
      override(dirPath);
      return;
    }
    final err = await revealFolderInOs(dirPath);
    if (err != null && mounted) {
      final l10n = AppLocalizations.of(context)!;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.ideToastOperationError(err))),
      );
    }
  }

  Future<void> _removeRecentLocalProject(RecentLocalProject project) async {
    final current = _currentSettings;
    final nextRecent = current.recentLocalProjects
        .where((p) => p.rootPath != project.rootPath)
        .toList();
    final nextSettings = AppSettings(
      themeMode: current.themeMode,
      themePreset: current.themePreset,
      fontSize: current.fontSize,
      lineHeight: current.lineHeight,
      primaryModel: current.primaryModel,
      separateBookkeeper: current.separateBookkeeper,
      bookkeeperModel: current.bookkeeperModel,
      bookkeeperResponseMode: current.bookkeeperResponseMode,
      recentLocalProjects: nextRecent,
      allowEditBuiltinSkills: current.allowEditBuiltinSkills,
    );
    widget.onSettingsUpdated(nextSettings);
    await widget.gateway
        .storageSaveSettings(
          appDataDir: widget.appDataDir,
          settings: nextSettings,
        )
        .catchError((_) {});
  }

  Future<void> _convertLocalWork(
    RecentLocalProject project,
    WebDavController cloud,
  ) async {
    final l10n = AppLocalizations.of(context)!;
    try {
      final world = await cloud.convert(project.rootPath);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.webdavConverted(world.title))),
      );
    } catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(webDavError(l10n, err))));
    }
  }

  Future<void> _openSettings() async {
    await openYggSettings(
      context,
      gateway: widget.gateway,
      appDataDir: widget.appDataDir,
      initialSettings: _currentSettings,
      onSettingsUpdated: widget.onSettingsUpdated,
      themeMode: widget.themeMode,
      onToggleTheme: widget.onToggleTheme,
      onOpenSampleWorld: () => unawaited(_openSampleWorld()),
    );
  }

  List<_UnifiedWorkEntry> _buildUnifiedEntries() {
    final entries = <_UnifiedWorkEntry>[
      for (final p in _currentSettings.recentLocalProjects)
        _LocalDirWorkEntry(p),
      for (final w in _worlds) _ManagedWorldWorkEntry(w),
    ];
    entries.sort((a, b) => b.sortTimestamp.compareTo(a.sortTimestamp));
    return entries;
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Scaffold(
      key: const Key('ide-welcome-page'),
      backgroundColor: tokens.canvas,
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          DesktopTitleBar(
            barKey: const Key('ide-welcome-top-bar'),
            trailing: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                const WebDavSyncButton(desktop: true),
                YggChromeIconButton(
                  key: const Key('ide-welcome-theme-toggle'),
                  tooltip: isDark
                      ? l10n.themeSwitchToLight
                      : l10n.themeSwitchToDark,
                  icon: isDark ? YggIcons.sun : YggIcons.moon,
                  onPressed: widget.onToggleTheme,
                ),
                const SizedBox(width: 4),
                YggChromeIconButton(
                  key: const Key('ide-welcome-settings-button'),
                  tooltip: l10n.libraryActionSettings,
                  icon: YggIcons.settings,
                  onPressed: _openSettings,
                ),
              ],
            ),
          ),
          Expanded(
            child: _loading
                ? Center(
                    child: CircularProgressIndicator(
                      color: tokens.accentPrimary,
                    ),
                  )
                : _error != null
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(YggSpacing.lg),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: <Widget>[
                          Text(
                            _error!,
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(color: tokens.semanticError),
                          ),
                          const SizedBox(height: YggSpacing.md),
                          OutlinedButton(
                            onPressed: () =>
                                _initWorkspace(notifyLoading: true),
                            child: Text(l10n.commonRetry),
                          ),
                        ],
                      ),
                    ),
                  )
                : LayoutBuilder(
                    builder: (BuildContext ctx, BoxConstraints constraints) {
                      final wide = constraints.maxWidth >= 720;
                      return SingleChildScrollView(
                        padding: EdgeInsets.symmetric(
                          horizontal: wide ? 48 : 20,
                          vertical: wide ? 40 : 24,
                        ),
                        child: Center(
                          child: ConstrainedBox(
                            constraints: const BoxConstraints(maxWidth: 820),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: <Widget>[
                                _buildHeaderAndActions(context, l10n, tokens),
                                const SizedBox(height: 32),
                                _buildMyWorksSection(context, l10n, tokens),
                              ],
                            ),
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildHeaderAndActions(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final actions = Wrap(
      key: const Key('ide-welcome-action-bar'),
      spacing: 8,
      runSpacing: 8,
      children: <Widget>[
        FilledButton.icon(
          key: const Key('ide-welcome-new-local-btn'),
          onPressed: _showNewWorkDialog,
          icon: const Icon(YggIcons.plus, size: 15),
          label: Text(l10n.ideWelcomeActionNewLocalTitle),
        ),
        OutlinedButton.icon(
          key: const Key('ide-welcome-open-local-btn'),
          onPressed: _pickAndOpenLocalProject,
          icon: Icon(
            YggIcons.folderOpen,
            size: 15,
            color: tokens.inkSecondary,
          ),
          label: Text(l10n.ideWelcomeActionOpenLocalTitle),
        ),
        OutlinedButton.icon(
          key: const Key('ide-welcome-import-btn'),
          onPressed: _importWorldFile,
          icon: Icon(
            YggIcons.importFile,
            size: 15,
            color: tokens.inkSecondary,
          ),
          label: Text(l10n.ideWelcomeActionImportTitle),
        ),
        PopupMenuButton<String>(
          key: const Key('ide-welcome-samples-menu-btn'),
          tooltip: l10n.libraryActionSamples,
          onSelected: (String worldId) =>
              unawaited(_onSampleMenuSelected(worldId)),
          itemBuilder: (BuildContext ctx) {
            final orderedIds = _isChineseLocale(context)
                ? const <String>[
                    _bundledSanguoWorldId,
                    _bundledCamelotWorldId,
                  ]
                : const <String>[
                    _bundledCamelotWorldId,
                    _bundledSanguoWorldId,
                  ];
            return orderedIds.map((String id) {
              final installed = _worlds.any((w) => w.id == id);
              final title = _bundledDisplayName(l10n, id);
              return PopupMenuItem<String>(
                key: Key('ide-welcome-sample-install-$id'),
                value: id,
                child: Text(
                  installed
                      ? l10n.librarySampleRestoreAction(title)
                      : l10n.librarySampleInstallAction(title),
                ),
              );
            }).toList();
          },
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
            decoration: BoxDecoration(
              border: Border.all(
                color: tokens.borderStrong,
                width: tokens.borderWidth,
              ),
              borderRadius: BorderRadius.circular(tokens.radiusSm),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Icon(
                  YggIcons.work,
                  size: 15,
                  color: tokens.inkSecondary,
                ),
                const SizedBox(width: 8),
                Text(
                  l10n.libraryActionSamples,
                  style: Theme.of(context).textTheme.labelLarge?.copyWith(
                    color: tokens.inkPrimary,
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );

    if (tokens.isGallery) {
      return Container(
        key: const Key('ide-welcome-masthead'),
        constraints: const BoxConstraints(minHeight: 168),
        decoration: BoxDecoration(
          border: Border(
            bottom: BorderSide(
              color: tokens.borderSubtle,
              width: tokens.borderWidth,
            ),
          ),
        ),
        clipBehavior: Clip.antiAlias,
        child: Stack(
          alignment: Alignment.centerLeft,
          children: <Widget>[
            Positioned.fill(
              child: YggParticleTreeMasthead(
                color: tokens.inkPrimary,
              ),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 28),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    l10n.appTitle,
                    style: Theme.of(context).textTheme.headlineMedium?.copyWith(
                      fontSize: 36,
                      fontWeight: FontWeight.w600,
                      letterSpacing: -1.1,
                      height: 1.1,
                      color: tokens.inkPrimary,
                    ),
                  ),
                  const SizedBox(height: 22),
                  actions,
                ],
              ),
            ),
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Text(
          l10n.appTitle,
          style: Theme.of(context).textTheme.headlineMedium?.copyWith(
            fontSize: 24,
            color: tokens.inkPrimary,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 18),
        actions,
      ],
    );
  }

  Widget _buildMyWorksSection(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final entries = _buildUnifiedEntries();
    final cloud = WebDavScope.maybeOf(context);
    final isGallery = tokens.isGallery;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Container(
          padding: isGallery
              ? const EdgeInsets.only(bottom: 10)
              : EdgeInsets.zero,
          decoration: isGallery
              ? BoxDecoration(
                  border: Border(
                    bottom: BorderSide(
                      color: tokens.borderStrong,
                      width: tokens.borderWidth,
                    ),
                  ),
                )
              : null,
          child: Row(
            children: <Widget>[
              Text(
                l10n.ideWelcomeProjectsTitle,
                style: Theme.of(context).textTheme.titleMedium?.copyWith(
                  color: tokens.inkPrimary,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const Spacer(),
            ],
          ),
        ),
        SizedBox(height: isGallery ? 0 : 12),
        if (entries.isEmpty)
          Container(
            padding: EdgeInsets.symmetric(
              horizontal: isGallery ? 0 : 20,
              vertical: 28,
            ),
            decoration: isGallery
                ? BoxDecoration(
                    border: Border(
                      bottom: BorderSide(
                        color: tokens.borderSubtle,
                        width: tokens.borderWidth,
                      ),
                    ),
                  )
                : BoxDecoration(
                    color: tokens.surface,
                    borderRadius: BorderRadius.circular(tokens.radiusMd),
                  ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  l10n.libraryEmptyTitle,
                  style: Theme.of(context).textTheme.titleSmall?.copyWith(
                    color: tokens.inkPrimary,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  l10n.libraryEmptyBody,
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: tokens.inkSecondary,
                  ),
                ),
              ],
            ),
          )
        else
          Container(
            key: const Key('ide-welcome-works-list'),
            decoration: isGallery
                ? null
                : BoxDecoration(
                    color: tokens.surface,
                    borderRadius: BorderRadius.circular(tokens.radiusMd),
                  ),
            clipBehavior: isGallery ? Clip.none : Clip.antiAlias,
            child: Column(
              children: List<Widget>.generate(entries.length, (int i) {
                final entry = entries[i];
                final row = switch (entry) {
                  _LocalDirWorkEntry(:final project) => _LocalWorkRow(
                    project: project,
                    fileCountLabel: l10n.libraryRecentLocalFileCount(
                      project.fileCount,
                    ),
                    onReveal:
                        isDesktopPlatform() ||
                            widget.onRevealFolderOverride != null
                        ? () => unawaited(_revealFolder(project.rootPath))
                        : null,
                    onBackup: cloud == null
                        ? null
                        : () => backupToCloud(
                            context,
                            cloud,
                            localRoot: project.rootPath,
                          ),
                    onConvert: cloud == null
                        ? null
                        : () => _convertLocalWork(project, cloud),
                    onOpen: () => _openLocalProjectInIde(project.rootPath),
                    onRemove: () => _removeRecentLocalProject(project),
                  ),
                  _ManagedWorldWorkEntry(:final world) => _ManagedWorkRow(
                    world: world,
                    onOpen: () => _openWorldInIde(world),
                    onReveal:
                        isDesktopPlatform() ||
                            widget.onRevealFolderOverride != null
                        ? () => unawaited(
                            _revealFolder(
                              '${widget.appDataDir}${Platform.pathSeparator}worlds${Platform.pathSeparator}${world.id}${Platform.pathSeparator}files',
                            ),
                          )
                        : null,
                    onExportPng: () => _exportWorld(world, asPng: true),
                    onBackup: cloud == null
                        ? null
                        : () => backupToCloud(context, cloud, workId: world.id),
                    onExportZip: () => _exportWorld(world, asPng: false),
                    onResetBundled: _isBundledWorld(world)
                        ? () => unawaited(_confirmResetBundledWorld(world))
                        : null,
                    onDelete: () => _confirmDeleteWorld(world),
                  ),
                };
                if (!isGallery && i == entries.length - 1) return row;
                return Column(
                  children: <Widget>[
                    row,
                    Divider(
                      height: 1,
                      indent: isGallery ? 0 : 58,
                      endIndent: isGallery ? 0 : 14,
                      color: tokens.borderSubtle,
                    ),
                  ],
                );
              }),
            ),
          ),
      ],
    );
  }
}

class _LocalWorkRow extends StatelessWidget {
  const _LocalWorkRow({
    required this.project,
    required this.fileCountLabel,
    this.onReveal,
    this.onBackup,
    this.onConvert,
    required this.onOpen,
    required this.onRemove,
  });

  final RecentLocalProject project;
  final String fileCountLabel;
  final VoidCallback? onReveal;
  final VoidCallback? onBackup;
  final VoidCallback? onConvert;
  final VoidCallback onOpen;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    return Material(
      color: Colors.transparent,
      child: InkWell(
        key: Key('ide-welcome-local-${project.rootPath}'),
        hoverColor: tokens.isGallery
            ? tokens.accentPrimarySoft
            : tokens.surfaceElevated,
        splashColor: Colors.transparent,
        onTap: onOpen,
        child: Padding(
          padding: EdgeInsets.symmetric(
            horizontal: tokens.isGallery ? 4 : 14,
            vertical: 12,
          ),
          child: Row(
            children: <Widget>[
              if (tokens.isGallery)
                SizedBox(
                  width: 24,
                  height: 24,
                  child: Center(
                    child: YggPixelClusterGlyph(seed: project.title),
                  ),
                )
              else
                Container(
                  width: 32,
                  height: 32,
                  decoration: BoxDecoration(
                    color: tokens.surfaceSubtle,
                    borderRadius: BorderRadius.circular(tokens.radiusSm),
                  ),
                  child: Icon(
                    YggIcons.work,
                    size: 16,
                    color: tokens.inkSecondary,
                  ),
                ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Wrap(
                      spacing: 8,
                      runSpacing: 4,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: <Widget>[
                        Text(
                          project.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.titleSmall
                              ?.copyWith(
                                color: tokens.inkPrimary,
                                fontWeight: FontWeight.w600,
                              ),
                        ),
                        Text(
                          fileCountLabel,
                          style: Theme.of(context).textTheme.labelSmall
                              ?.copyWith(color: tokens.inkTertiary),
                        ),
                      ],
                    ),
                    const SizedBox(height: 3),
                    Text(
                      project.rootPath,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: yggMonoTextStyle(
                        base: Theme.of(context).textTheme.labelSmall,
                        platform: Theme.of(context).platform,
                        fontSize: 11,
                        color: tokens.inkTertiary,
                      ),
                    ),
                  ],
                ),
              ),
              PopupMenuButton<String>(
                key: const Key('ide-welcome-local-work-menu'),
                tooltip: l10n.commonMore,
                onSelected: (String value) {
                  switch (value) {
                    case 'reveal':
                      onReveal?.call();
                    case 'backup':
                      onBackup?.call();
                    case 'convert':
                      onConvert?.call();
                    case 'remove':
                      onRemove();
                  }
                },
                itemBuilder: (BuildContext ctx) => <PopupMenuEntry<String>>[
                  if (onReveal != null)
                    PopupMenuItem<String>(
                      value: 'reveal',
                      child: Text(l10n.ideActionRevealFolder),
                    ),
                  if (onBackup != null)
                    PopupMenuItem<String>(
                      value: 'backup',
                      child: Text(l10n.webdavBackupAction),
                    ),
                  if (onConvert != null)
                    PopupMenuItem<String>(
                      value: 'convert',
                      child: Text(l10n.webdavConvertAction),
                    ),
                  if (onBackup != null || onConvert != null)
                    const PopupMenuDivider(),
                  PopupMenuItem<String>(
                    value: 'remove',
                    child: Text(
                      l10n.ideWelcomeRemoveRecent,
                      style: TextStyle(color: tokens.semanticError),
                    ),
                  ),
                ],
                icon: Icon(
                  YggIcons.more,
                  size: 16,
                  color: tokens.inkTertiary,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ManagedWorkRow extends StatelessWidget {
  const _ManagedWorkRow({
    required this.world,
    required this.onOpen,
    required this.onExportPng,
    required this.onExportZip,
    required this.onDelete,
    this.onReveal,
    this.onBackup,
    this.onResetBundled,
  });

  final WorldMeta world;
  final VoidCallback onOpen;
  final VoidCallback onExportPng;
  final VoidCallback onExportZip;
  final VoidCallback onDelete;
  final VoidCallback? onReveal;
  final VoidCallback? onBackup;
  final VoidCallback? onResetBundled;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final metaLine = <String>[
      if (world.currentTime.isNotEmpty) world.currentTime,
      if (world.currentLocation.isNotEmpty) world.currentLocation,
    ].join(' · ');

    return Material(
      color: Colors.transparent,
      child: InkWell(
        key: Key('ide-welcome-world-${world.id}'),
        hoverColor: tokens.isGallery
            ? tokens.accentPrimarySoft
            : tokens.surfaceElevated,
        splashColor: Colors.transparent,
        onTap: onOpen,
        child: Padding(
          padding: EdgeInsets.symmetric(
            horizontal: tokens.isGallery ? 4 : 14,
            vertical: 12,
          ),
          child: Row(
            children: <Widget>[
              if (tokens.isGallery)
                SizedBox(
                  width: 24,
                  height: 24,
                  child: Center(
                    child: YggPixelClusterGlyph(seed: world.title),
                  ),
                )
              else
                Container(
                  width: 32,
                  height: 32,
                  decoration: BoxDecoration(
                    color: tokens.surfaceSubtle,
                    borderRadius: BorderRadius.circular(tokens.radiusSm),
                  ),
                  child: Icon(
                    YggIcons.work,
                    size: 16,
                    color: tokens.inkSecondary,
                  ),
                ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Wrap(
                      spacing: 8,
                      runSpacing: 4,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: <Widget>[
                        Text(
                          world.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.titleSmall
                              ?.copyWith(
                                color: tokens.inkPrimary,
                                fontWeight: FontWeight.w600,
                              ),
                        ),
                        if (world.currentFloor > 0)
                          Text(
                            l10n.libraryFloorCount(world.currentFloor),
                            style: Theme.of(context).textTheme.labelSmall
                                ?.copyWith(color: tokens.inkTertiary),
                          ),
                        if (world.novelChapterCount > 0)
                          Text(
                            l10n.libraryNovelChapterBadge(
                              world.novelChapterCount,
                            ),
                            style: Theme.of(context).textTheme.labelSmall
                                ?.copyWith(color: tokens.inkTertiary),
                          ),
                      ],
                    ),
                    if (metaLine.isNotEmpty) ...<Widget>[
                      const SizedBox(height: 3),
                      Text(
                        metaLine,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: tokens.inkTertiary,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              PopupMenuButton<String>(
                key: Key('ide-welcome-world-menu-${world.id}'),
                tooltip: l10n.commonMore,
                onSelected: (String action) {
                  switch (action) {
                    case 'reveal':
                      onReveal?.call();
                      break;
                    case 'backup':
                      onBackup?.call();
                      break;
                    case 'png':
                      onExportPng();
                      break;
                    case 'zip':
                      onExportZip();
                      break;
                    case 'reset_bundled':
                      onResetBundled?.call();
                      break;
                    case 'delete':
                      onDelete();
                      break;
                  }
                },
                itemBuilder: (BuildContext ctx) => <PopupMenuEntry<String>>[
                  if (onReveal != null)
                    PopupMenuItem<String>(
                      value: 'reveal',
                      child: Text(l10n.ideActionRevealFolder),
                    ),
                  PopupMenuItem<String>(
                    value: 'png',
                    child: Text(l10n.libraryMenuExportPng),
                  ),
                  PopupMenuItem<String>(
                    value: 'zip',
                    child: Text(l10n.libraryMenuExportZip),
                  ),
                  if (onBackup != null)
                    PopupMenuItem<String>(
                      value: 'backup',
                      child: Text(l10n.webdavBackupAction),
                    ),
                  if (onResetBundled != null)
                    PopupMenuItem<String>(
                      key: Key('ide-welcome-world-reset-bundled-${world.id}'),
                      value: 'reset_bundled',
                      child: Text(l10n.libraryMenuResetBundled),
                    ),
                  const PopupMenuDivider(),
                  PopupMenuItem<String>(
                    value: 'delete',
                    child: Text(
                      l10n.libraryMenuDelete,
                      style: TextStyle(color: tokens.semanticError),
                    ),
                  ),
                ],
                icon: Icon(
                  YggIcons.more,
                  size: 16,
                  color: tokens.inkTertiary,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

sealed class _NewWorkDialogResult {
  const _NewWorkDialogResult();
}

class _NewLocalDirOutcome extends _NewWorkDialogResult {
  const _NewLocalDirOutcome({
    required this.dir,
    required this.title,
    required this.premise,
    required this.protagonistName,
    required this.openingGreeting,
  });

  final String dir;
  final String title;
  final String premise;
  final String protagonistName;
  final String openingGreeting;
}

class _NewQuickStartOutcome extends _NewWorkDialogResult {
  const _NewQuickStartOutcome(this.world);

  final WorldMeta world;
}

class _NewWorkDialog extends StatefulWidget {
  const _NewWorkDialog({required this.gateway, required this.appDataDir});

  final YggEngineGateway gateway;
  final String appDataDir;

  @override
  State<_NewWorkDialog> createState() => _NewWorkDialogState();
}

class _NewWorkDialogState extends State<_NewWorkDialog> {
  final TextEditingController _titleCtrl = TextEditingController();
  final TextEditingController _premiseCtrl = TextEditingController();
  final TextEditingController _protagonistCtrl = TextEditingController();
  final TextEditingController _openingCtrl = TextEditingController();
  final TextEditingController _dirCtrl = TextEditingController();

  bool _advancedExpanded = false;
  String? _validationErr;
  bool _submitting = false;

  @override
  void dispose() {
    _titleCtrl.dispose();
    _premiseCtrl.dispose();
    _protagonistCtrl.dispose();
    _openingCtrl.dispose();
    _dirCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final l10n = AppLocalizations.of(context)!;
    final title = _titleCtrl.text.trim();
    final premise = _premiseCtrl.text.trim();
    final protagonist = _protagonistCtrl.text.trim();
    final opening = _openingCtrl.text.trim();
    final customDir = _dirCtrl.text.trim();

    if (title.isEmpty && premise.isEmpty) {
      setState(() => _validationErr = l10n.libraryNewTitleRequired);
      return;
    }

    final resolvedTitle = title.isEmpty ? truncateByRunes(premise, 16) : title;
    if (customDir.isNotEmpty) {
      Navigator.of(context).pop(
        _NewLocalDirOutcome(
          dir: customDir,
          title: resolvedTitle,
          premise: premise,
          protagonistName: protagonist,
          openingGreeting: opening,
        ),
      );
      return;
    }

    setState(() {
      _submitting = true;
      _validationErr = null;
    });
    try {
      final meta = await widget.gateway.storageCreateSandboxWorld(
        appDataDir: widget.appDataDir,
        title: resolvedTitle,
        premise: premise,
        protagonistName: protagonist,
        openingGreeting: opening,
      );
      if (mounted) {
        Navigator.of(context).pop(_NewQuickStartOutcome(meta));
      }
    } catch (err) {
      if (mounted) {
        setState(() {
          _submitting = false;
          _validationErr = err.toString();
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    return AlertDialog(
      key: const Key('new-work-dialog'),
      title: Text(l10n.libraryNewDialogTitle),
      content: SizedBox(
        width: 460,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              TextField(
                key: const Key('new-world-title-field'),
                controller: _titleCtrl,
                decoration: InputDecoration(
                  labelText: l10n.libraryNewFieldTitle,
                  hintText: l10n.libraryNewFieldTitleHint,
                  border: const OutlineInputBorder(),
                  isDense: true,
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                key: const Key('new-world-premise-field'),
                controller: _premiseCtrl,
                maxLines: 3,
                decoration: InputDecoration(
                  labelText: l10n.libraryNewFieldPremise,
                  hintText: l10n.libraryNewFieldPremiseHint,
                  border: const OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                key: const Key('new-world-protagonist-field'),
                controller: _protagonistCtrl,
                decoration: InputDecoration(
                  labelText: l10n.libraryNewFieldProtagonist,
                  hintText: l10n.libraryNewFieldProtagonistHint,
                  border: const OutlineInputBorder(),
                  isDense: true,
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                key: const Key('new-world-opening-field'),
                controller: _openingCtrl,
                maxLines: 2,
                decoration: InputDecoration(
                  labelText: l10n.libraryNewFieldOpening,
                  hintText: l10n.libraryNewFieldOpeningHint,
                  border: const OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 14),
              Text(
                l10n.libraryNewStorageNote,
                key: const Key('new-work-storage-note'),
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: tokens.inkTertiary,
                ),
              ),
              const SizedBox(height: 8),
              InkWell(
                key: const Key('new-work-advanced-toggle'),
                borderRadius: BorderRadius.circular(YggRadii.sm),
                onTap: _submitting
                    ? null
                    : () => setState(
                        () => _advancedExpanded = !_advancedExpanded,
                      ),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      Icon(
                        _advancedExpanded
                            ? YggIcons.chevronDown
                            : YggIcons.chevronRight,
                        size: 14,
                        color: tokens.inkSecondary,
                      ),
                      const SizedBox(width: 4),
                      Text(
                        l10n.libraryNewAdvancedToggle,
                        style: Theme.of(context).textTheme.labelMedium
                            ?.copyWith(color: tokens.inkSecondary),
                      ),
                    ],
                  ),
                ),
              ),
              if (_advancedExpanded) ...<Widget>[
                const SizedBox(height: 8),
                Row(
                  children: <Widget>[
                    Expanded(
                      child: TextField(
                        key: const Key('new-local-project-dir'),
                        controller: _dirCtrl,
                        decoration: InputDecoration(
                          labelText: l10n.libraryNewLocalDirLabel,
                          hintText: l10n.libraryNewLocalDirHint,
                          border: const OutlineInputBorder(),
                          isDense: true,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    OutlinedButton(
                      key: const Key('new-local-project-pick-dir'),
                      onPressed: _submitting
                          ? null
                          : () async {
                              final pickedUri = await FilePicker.pickDirectory(
                                dialogTitle: l10n.libraryOpenLocalDialogTitle,
                              );
                              if (pickedUri != null) {
                                _dirCtrl.text = pickedUri.scheme == 'file'
                                    ? pickedUri.toFilePath()
                                    : pickedUri.toString();
                              }
                            },
                      child: Text(l10n.libraryNewLocalPickDir),
                    ),
                  ],
                ),
              ],
              if (_validationErr != null) ...<Widget>[
                const SizedBox(height: YggSpacing.sm),
                Text(
                  _validationErr!,
                  style: Theme.of(
                    context,
                  ).textTheme.bodySmall?.copyWith(color: tokens.semanticError),
                ),
              ],
            ],
          ),
        ),
      ),
      actions: <Widget>[
        TextButton(
          onPressed: _submitting ? null : () => Navigator.of(context).pop(),
          child: Text(l10n.commonCancel),
        ),
        FilledButton(
          key: const Key('new-world-submit-button'),
          onPressed: _submitting ? null : _submit,
          child: Text(l10n.libraryNewCreateAction),
        ),
      ],
    );
  }
}
