import 'dart:async';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app.dart';
import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';
import '../../utils/export_file_helper.dart';
import '../../utils/filename_utils.dart';
import '../novel/world_workspace_page.dart';
import '../onboarding/onboarding_dialog.dart';
import '../settings/settings_page.dart';
import '../settings/webdav_controller.dart';
import '../settings/webdav_controls.dart';

/// 移动端首页 · 我的作品（游玩 ⇄ 写作双态入口，不暴露桌面多窗格与终端）：
/// - 首次启动按当前 UI 语言自动装入示例作品（英文/非中文 → Camelot，中文 → 三国演义）；
/// - 后续启动若本地已存在任一内置示例且未改动则平滑升级；
/// - 支持新建作品（快速开局）、导入（.png / .json / .zip）、装入/重置内置示例、导出、删除与主题切换。
class LibraryPage extends StatefulWidget {
  const LibraryPage({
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

  @override
  State<LibraryPage> createState() => _LibraryPageState();
}

class _LibraryPageState extends State<LibraryPage> {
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
        if (mounted) unawaited(_reloadWorlds());
      });
    }
  }

  @override
  void didUpdateWidget(covariant LibraryPage oldWidget) {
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
    await _openWorld(sample);
  }

  Future<void> _presentOnboarding() async {
    final outcome = await showOnboardingFlow(
      context: context,
      gateway: widget.gateway,
      appDataDir: widget.appDataDir,
      initialSettings: _currentSettings,
      onSettingsUpdated: widget.onSettingsUpdated,
      hasSampleWorldAction: true,
      preferBottomSheet: true,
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

  Future<void> _reloadWorlds() async {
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
      await _reloadWorlds();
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

  Future<void> _openWorld(
    WorldMeta world, {
    WorldWorkspaceMode initialMode = WorldWorkspaceMode.play,
  }) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => WorldWorkspacePage(
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          worldId: world.id,
          settings: _currentSettings,
          onSettingsUpdated: widget.onSettingsUpdated,
          themeMode: widget.themeMode,
          onToggleTheme: widget.onToggleTheme,
          initialMode: initialMode,
        ),
      ),
    );
    await _reloadWorlds();
  }

  Future<void> _openSettings() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => SettingsPage(
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          initialSettings: _currentSettings,
          onSettingsUpdated: widget.onSettingsUpdated,
          themeMode: widget.themeMode,
          onToggleTheme: widget.onToggleTheme,
          onOpenSampleWorld: () => unawaited(_openSampleWorld()),
        ),
      ),
    );
  }

  Future<void> _showCreateSandboxDialog() async {
    final created = await showDialog<WorldMeta>(
      context: context,
      builder: (_) => CreateSandboxWorldDialog(
        gateway: widget.gateway,
        appDataDir: widget.appDataDir,
      ),
    );
    if (created != null && mounted) {
      await _reloadWorlds();
      await _openWorld(created);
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
      await _reloadWorlds();
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.libraryImportSuccess(imported.title))),
      );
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
      await _reloadWorlds();
    } catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(err.toString())));
    }
  }

  String? _coverPathFor(WorldMeta world) {
    if (world.coverPath == null || world.coverPath!.isEmpty) return null;
    final p =
        '${widget.appDataDir}${Platform.pathSeparator}worlds${Platform.pathSeparator}${world.id}${Platform.pathSeparator}${world.coverPath}';
    return p;
  }

  @override
  Widget build(BuildContext context) {
    final cloud = WebDavScope.maybeOf(context);
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final width = MediaQuery.sizeOf(context).width;
    final isCompact = width < 520;

    return Scaffold(
      key: const Key('mobile-library-page'),
      backgroundColor: tokens.canvas,
      appBar: AppBar(
        toolbarHeight: 64,
        titleSpacing: isCompact ? YggSpacing.md : YggSpacing.lg,
        title: Text(
          l10n.libraryTitle,
          overflow: TextOverflow.ellipsis,
          style: Theme.of(context).textTheme.titleLarge,
        ),
        actions: <Widget>[
          const WebDavSyncButton(),
          IconButton(
            key: const Key('theme-toggle-button'),
            tooltip: isDark ? l10n.themeSwitchToLight : l10n.themeSwitchToDark,
            onPressed: widget.onToggleTheme,
            icon: Icon(
              isDark ? YggIcons.sun : YggIcons.moon,
              size: 19,
              color: tokens.inkPrimary,
            ),
          ),
          IconButton(
            key: const Key('library-settings-button'),
            tooltip: l10n.libraryActionSettings,
            onPressed: _openSettings,
            icon: const Icon(YggIcons.settings, size: 19),
          ),
          SizedBox(width: isCompact ? YggSpacing.xs : YggSpacing.sm),
        ],
      ),
      body: _loading
          ? Center(child: CircularProgressIndicator(color: tokens.accentPrimary))
          : _error != null
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(YggSpacing.lg),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Text(
                      _error!,
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: tokens.semanticError,
                      ),
                    ),
                    const SizedBox(height: YggSpacing.md),
                    OutlinedButton(
                      onPressed: () => _initWorkspace(notifyLoading: true),
                      child: Text(l10n.commonRetry),
                    ),
                  ],
                ),
              ),
            )
          : CustomScrollView(
              slivers: <Widget>[
                SliverToBoxAdapter(
                  child: Center(
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 1080),
                      child: Padding(
                        padding: EdgeInsets.fromLTRB(
                          isCompact ? YggSpacing.md : YggSpacing.lg,
                          YggSpacing.md + 4,
                          isCompact ? YggSpacing.md : YggSpacing.lg,
                          YggSpacing.md,
                        ),
                        child: Wrap(
                          spacing: YggSpacing.sm,
                          runSpacing: YggSpacing.sm,
                          children: <Widget>[
                            FilledButton.icon(
                              key: const Key('library-new-world-button'),
                              onPressed: _showCreateSandboxDialog,
                              icon: const Icon(YggIcons.plus, size: 16),
                              label: Text(l10n.libraryActionNewWorld),
                            ),
                            OutlinedButton.icon(
                              key: const Key('library-import-button'),
                              onPressed: _importWorldFile,
                              icon: const Icon(
                                YggIcons.importFile,
                                size: 16,
                              ),
                              label: Text(l10n.libraryActionImport),
                            ),
                            PopupMenuButton<String>(
                              key: const Key('library-samples-menu-btn'),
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
                                  final installed = _worlds.any(
                                    (w) => w.id == id,
                                  );
                                  final title = _bundledDisplayName(l10n, id);
                                  return PopupMenuItem<String>(
                                    key: Key('library-sample-install-$id'),
                                    value: id,
                                    child: Text(
                                      installed
                                          ? l10n.librarySampleRestoreAction(
                                              title,
                                            )
                                          : l10n.librarySampleInstallAction(
                                              title,
                                            ),
                                    ),
                                  );
                                }).toList();
                              },
                              child: Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 16,
                                  vertical: 9,
                                ),
                                decoration: BoxDecoration(
                                  border: Border.all(
                                    color: tokens.borderStrong,
                                  ),
                                  borderRadius: BorderRadius.circular(
                                    YggRadii.md,
                                  ),
                                ),
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: <Widget>[
                                    Icon(
                                      YggIcons.work,
                                      size: 16,
                                      color: tokens.inkPrimary,
                                    ),
                                    const SizedBox(width: 8),
                                    Text(
                                      l10n.libraryActionSamples,
                                      style: Theme.of(context)
                                          .textTheme
                                          .labelLarge
                                          ?.copyWith(
                                            color: tokens.inkPrimary,
                                          ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
                if (_worlds.isEmpty)
                  SliverFillRemaining(
                    hasScrollBody: false,
                    child: Center(
                      child: Padding(
                        padding: const EdgeInsets.all(YggSpacing.xl),
                        child: ConstrainedBox(
                          constraints: const BoxConstraints(maxWidth: 440),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: <Widget>[
                              Icon(
                                YggIcons.work,
                                size: 34,
                                color: tokens.inkSecondary,
                              ),
                              const SizedBox(height: YggSpacing.md),
                              Text(
                                l10n.libraryEmptyTitle,
                                style: Theme.of(context).textTheme.titleLarge,
                              ),
                              const SizedBox(height: YggSpacing.sm),
                              Text(
                                l10n.libraryEmptyBody,
                                textAlign: TextAlign.center,
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  )
                else
                  SliverPadding(
                    padding: EdgeInsets.fromLTRB(
                      isCompact ? YggSpacing.md : YggSpacing.lg,
                      0,
                      isCompact ? YggSpacing.md : YggSpacing.lg,
                      YggSpacing.xl,
                    ),
                    sliver: SliverToBoxAdapter(
                      child: Center(
                        child: ConstrainedBox(
                          constraints: const BoxConstraints(maxWidth: 1080),
                          child: LayoutBuilder(
                            builder:
                                (BuildContext ctx, BoxConstraints constraints) {
                                  final w = constraints.maxWidth;
                                  final crossAxisCount = w >= 920
                                      ? 4
                                      : (w >= 640 ? 3 : (w >= 340 ? 2 : 1));
                                  final spacing = YggSpacing.md;
                                  final itemWidth =
                                      (w - spacing * (crossAxisCount - 1)) /
                                      crossAxisCount;
                                  return SizedBox(
                                    width: double.infinity,
                                    child: Wrap(
                                      spacing: spacing,
                                      runSpacing: spacing,
                                      children: <Widget>[
                                        for (final world in _worlds)
                                          SizedBox(
                                            width: itemWidth,
                                            child: _WorldShelfCard(
                                              world: world,
                                              coverAbsPath: _coverPathFor(world),
                                              compactCard: itemWidth < 220,
                                              onTap: () => _openWorld(world),
                                              onEnterNovel: () => _openWorld(
                                                world,
                                                initialMode:
                                                    WorldWorkspaceMode.novel,
                                              ),
                                              onExportPng: () => _exportWorld(
                                                world,
                                                asPng: true,
                                              ),
                                              onExportZip: () => _exportWorld(
                                                world,
                                                asPng: false,
                                              ),
                                              onBackup: cloud == null
                                                  ? null
                                                  : () => backupToCloud(
                                                      context,
                                                      cloud,
                                                      workId: world.id,
                                                    ),
                                              onResetBundled:
                                                  _isBundledWorld(world)
                                                  ? () => unawaited(
                                                      _confirmResetBundledWorld(
                                                        world,
                                                      ),
                                                    )
                                                  : null,
                                              onDelete: () =>
                                                  _confirmDeleteWorld(world),
                                            ),
                                          ),
                                      ],
                                    ),
                                  );
                                },
                          ),
                        ),
                      ),
                    ),
                  ),
              ],
            ),
    );
  }
}

/// 快速开局新建作品弹窗：供移动端首页使用。
class CreateSandboxWorldDialog extends StatefulWidget {
  const CreateSandboxWorldDialog({
    super.key,
    required this.gateway,
    required this.appDataDir,
  });

  final YggEngineGateway gateway;
  final String appDataDir;

  @override
  State<CreateSandboxWorldDialog> createState() =>
      _CreateSandboxWorldDialogState();
}

class _CreateSandboxWorldDialogState extends State<CreateSandboxWorldDialog> {
  final TextEditingController _titleCtrl = TextEditingController();
  final TextEditingController _premiseCtrl = TextEditingController();
  final TextEditingController _protagonistCtrl = TextEditingController();
  final TextEditingController _openingCtrl = TextEditingController();
  String? _validationErr;
  bool _submitting = false;

  @override
  void dispose() {
    _titleCtrl.dispose();
    _premiseCtrl.dispose();
    _protagonistCtrl.dispose();
    _openingCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final l10n = AppLocalizations.of(context)!;
    final t = _titleCtrl.text.trim();
    final p = _premiseCtrl.text.trim();
    if (t.isEmpty && p.isEmpty) {
      setState(() => _validationErr = l10n.libraryNewTitleRequired);
      return;
    }
    setState(() {
      _submitting = true;
      _validationErr = null;
    });
    try {
      final meta = await widget.gateway.storageCreateSandboxWorld(
        appDataDir: widget.appDataDir,
        title: t.isEmpty ? truncateByRunes(p, 16) : t,
        premise: p,
        protagonistName: _protagonistCtrl.text.trim(),
        openingGreeting: _openingCtrl.text.trim(),
      );
      if (mounted) Navigator.of(context).pop(meta);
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
    return AlertDialog(
      title: Text(l10n.libraryNewDialogTitle),
      content: SizedBox(
        width: 440,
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
                ),
              ),
              const SizedBox(height: YggSpacing.sm + 4),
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
              const SizedBox(height: YggSpacing.sm + 4),
              TextField(
                key: const Key('new-world-protagonist-field'),
                controller: _protagonistCtrl,
                decoration: InputDecoration(
                  labelText: l10n.libraryNewFieldProtagonist,
                  hintText: l10n.libraryNewFieldProtagonistHint,
                  border: const OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: YggSpacing.sm + 4),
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
              if (_validationErr != null) ...<Widget>[
                const SizedBox(height: YggSpacing.sm),
                Text(
                  _validationErr!,
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: context.yggTokens.semanticError,
                  ),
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

class _WorldShelfCard extends StatelessWidget {
  const _WorldShelfCard({
    required this.world,
    required this.coverAbsPath,
    required this.onTap,
    required this.onEnterNovel,
    required this.onExportPng,
    required this.onExportZip,
    required this.onDelete,
    this.onBackup,
    this.onResetBundled,
    this.compactCard = false,
  });

  final WorldMeta world;
  final String? coverAbsPath;
  final VoidCallback onTap;
  final VoidCallback onEnterNovel;
  final VoidCallback onExportPng;
  final VoidCallback onExportZip;
  final VoidCallback onDelete;
  final bool compactCard;

  final VoidCallback? onBackup;
  final VoidCallback? onResetBundled;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    final footerText = compactCard
        ? (world.currentTime.isNotEmpty
              ? world.currentTime
              : world.currentLocation)
        : <String>[
            if (world.currentTime.isNotEmpty) world.currentTime,
            if (world.currentLocation.isNotEmpty) world.currentLocation,
          ].join(' · ');

    return Material(
      color: tokens.surface,
      borderRadius: BorderRadius.circular(YggRadii.lg),
      child: InkWell(
        key: Key('world-card-${world.id}'),
        onTap: onTap,
        borderRadius: BorderRadius.circular(YggRadii.lg),
        child: Container(
          padding: const EdgeInsets.all(YggSpacing.sm + 4),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(YggRadii.lg),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              YggBookSpineCover(
                title: world.title,
                coverAbsPath: coverAbsPath,
                height: 128,
              ),
              const SizedBox(height: YggSpacing.sm + 2),
              Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: <Widget>[
                  Expanded(
                    child: Text(
                      world.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                  ),
                  const SizedBox(width: 2),
                  PopupMenuButton<String>(
                    key: Key('world-card-menu-${world.id}'),
                    padding: EdgeInsets.zero,
                    onSelected: (String action) {
                      switch (action) {
                        case 'novel':
                          onEnterNovel();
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
                        case 'backup':
                          onBackup?.call();
                          break;
                      }
                    },
                    itemBuilder: (BuildContext ctx) => <PopupMenuEntry<String>>[
                      PopupMenuItem<String>(
                        key: Key('world-card-enter-novel-${world.id}'),
                        value: 'novel',
                        child: Text(l10n.libraryMenuEnterNovel),
                      ),
                      const PopupMenuDivider(),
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
                          key: Key('world-card-reset-bundled-${world.id}'),
                          value: 'reset_bundled',
                          child: Text(l10n.libraryMenuResetBundled),
                        ),
                      PopupMenuItem<String>(
                        value: 'delete',
                        child: Text(
                          l10n.libraryMenuDelete,
                          style: TextStyle(color: tokens.semanticError),
                        ),
                      ),
                    ],
                    child: SizedBox(
                      width: 28,
                      height: 28,
                      child: Center(
                        child: Icon(
                          YggIcons.more,
                          size: 17,
                          color: tokens.inkSecondary,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
              if (world.currentFloor > 0 ||
                  world.novelChapterCount > 0 ||
                  world.pendingGrowthCount > 0) ...<Widget>[
                const SizedBox(height: YggSpacing.xs),
                Wrap(
                  spacing: 8,
                  runSpacing: 4,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: <Widget>[
                    if (world.currentFloor > 0)
                      Text(
                        l10n.libraryFloorCount(world.currentFloor),
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: tokens.inkTertiary,
                        ),
                      ),
                    if (world.novelChapterCount > 0)
                      Text(
                        l10n.libraryNovelChapterBadge(world.novelChapterCount),
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: tokens.inkTertiary,
                        ),
                      ),
                    if (world.pendingGrowthCount > 0)
                      YggPill(
                        label: l10n.libraryPendingGrowthBadge(
                          world.pendingGrowthCount,
                        ),
                        foreground: tokens.semanticWarning,
                        background: tokens.semanticWarningSoft,
                      ),
                  ],
                ),
              ],
              if (footerText.isNotEmpty) ...<Widget>[
                const SizedBox(height: YggSpacing.sm),
                Text(
                  footerText,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.labelSmall,
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
