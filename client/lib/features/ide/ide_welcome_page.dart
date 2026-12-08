import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../theme/ygg_brand_mark.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';
import '../../utils/filename_utils.dart';
import '../../widgets/desktop_title_bar.dart';
import '../library/library_page.dart';
import '../settings/settings_page.dart';
import '../workbench/workbench_pane_tree.dart';
import 'ide_shell_page.dart';

/// 桌面端欢迎页（单主列聚焦布局 + 无边框平面书页风）：
/// - 42px 一体式顶栏（macOS 左侧 78px 交通灯安全区 + 空白区拖拽/双击缩放）；
/// - 顶部区：简化 `YggBrandMark` + 应用名 + 紧凑主操作按钮组（新建作品 / 打开目录 / 导入 / 一句开世界）；
/// - 主体区：单一平权「我的作品」列表，融合本地目录作品与随包/应用内作品，单击直入工作台。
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
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final AppSettings settings;
  final ValueChanged<AppSettings> onSettingsUpdated;
  final ThemeMode themeMode;
  final VoidCallback onToggleTheme;
  final List<WorldMeta>? initialWorlds;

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
  List<WorldMeta> _worlds = <WorldMeta>[];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    if (widget.initialWorlds != null) {
      _worlds = List<WorldMeta>.from(widget.initialWorlds!);
      _loading = false;
    } else {
      _initWorkspace();
    }
  }

  Future<Uint8List?> _loadBundledSanguoBytes() async {
    try {
      final data = await rootBundle.load('assets/bundled/sanguo.generated.zip');
      return data.buffer.asUint8List();
    } catch (_) {
      return null;
    }
  }

  Future<void> _initWorkspace() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final bundled = await _loadBundledSanguoBytes();
      final worlds = await widget.gateway.storageInitWorkspace(
        appDataDir: widget.appDataDir,
        bundledSanguoZip: bundled,
      );
      if (!mounted) return;
      setState(() {
        _worlds = worlds;
        _loading = false;
      });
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
    } catch (_) {
      // 忽略测试替身未持久化 settings 的情况
    }
    try {
      final worlds = await widget.gateway.storageListWorlds(widget.appDataDir);
      if (!mounted) return;
      setState(() => _worlds = worlds);
    } catch (err) {
      if (!mounted) return;
      setState(() => _error = err.toString());
    }
  }

  Future<void> _restoreBundledWorld() async {
    final bundled = await _loadBundledSanguoBytes();
    if (bundled == null || bundled.isEmpty) return;
    setState(() => _loading = true);
    try {
      await widget.gateway.storageInstallBundledWorld(
        appDataDir: widget.appDataDir,
        bundledSanguoZip: bundled,
      );
      await _refreshSettingsAndWorlds();
    } finally {
      if (mounted) setState(() => _loading = false);
    }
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
          settings: widget.settings,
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
          settings: widget.settings,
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

  Future<void> _showNewLocalProjectDialog() async {
    final l10n = AppLocalizations.of(context)!;
    final dirCtrl = TextEditingController();
    final titleCtrl = TextEditingController();
    final result = await showDialog<({String dir, String title})>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        title: Text(l10n.libraryNewLocalDialogTitle),
        content: SizedBox(
          width: 440,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Row(
                children: <Widget>[
                  Expanded(
                    child: TextField(
                      key: const Key('new-local-project-dir'),
                      controller: dirCtrl,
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
                    onPressed: () async {
                      final pickedUri = await FilePicker.pickDirectory(
                        dialogTitle: l10n.libraryOpenLocalDialogTitle,
                      );
                      if (pickedUri != null) {
                        dirCtrl.text = pickedUri.scheme == 'file'
                            ? pickedUri.toFilePath()
                            : pickedUri.toString();
                      }
                    },
                    child: Text(l10n.libraryNewLocalPickDir),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              TextField(
                key: const Key('new-local-project-title'),
                controller: titleCtrl,
                decoration: InputDecoration(
                  labelText: l10n.libraryNewLocalTitleLabel,
                  hintText: l10n.libraryNewLocalTitleHint,
                  border: const OutlineInputBorder(),
                  isDense: true,
                ),
              ),
            ],
          ),
        ),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: Text(l10n.commonCancel),
          ),
          FilledButton(
            key: const Key('new-local-project-submit'),
            onPressed: () {
              final d = dirCtrl.text.trim();
              if (d.isEmpty) return;
              Navigator.of(ctx).pop((dir: d, title: titleCtrl.text.trim()));
            },
            child: Text(l10n.libraryNewLocalCreateAction),
          ),
        ],
      ),
    );
    dirCtrl.dispose();
    titleCtrl.dispose();
    if (result == null || !mounted) return;
    try {
      await widget.gateway.workspaceInitLocalProject(
        appDataDir: widget.appDataDir,
        rootPath: result.dir,
        title: result.title,
      );
      if (!mounted) return;
      await _openLocalProjectInIde(result.dir);
    } catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.ideToastOperationError(err.toString()))),
      );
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

  Future<void> _showCreateHotGrowthDialog() async {
    final created = await showDialog<WorldMeta>(
      context: context,
      builder: (_) => CreateSandboxWorldDialog(
        gateway: widget.gateway,
        appDataDir: widget.appDataDir,
      ),
    );
    if (created != null && mounted) {
      await _refreshSettingsAndWorlds();
      if (!mounted) return;
      await _openWorldInIde(created, initialTab: WorkbenchTab.play());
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
      final res = asPng
          ? await widget.gateway.packageExportCardPng(
              appDataDir: widget.appDataDir,
              worldId: world.id,
              outputPath: stagePath,
            )
          : await widget.gateway.packageExportWorldZip(
              appDataDir: widget.appDataDir,
              worldId: world.id,
              outputPath: stagePath,
            );
      final bytes = await File(stagePath).readAsBytes();
      final savedUri = await FilePicker.saveFile(
        fileName: fileName,
        bytes: bytes,
        mimeType: asPng ? 'image/png' : 'application/zip',
      );
      if (!mounted) return;
      final destLabel = savedUri?.toString() ?? res.outputPath;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            l10n.libraryExportSuccess(
              destLabel,
              (res.bytes.toDouble() / 1024).toStringAsFixed(1),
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
    if (ok != true) return;
    await widget.gateway.storageDeleteWorld(
      appDataDir: widget.appDataDir,
      worldId: world.id,
    );
    await _refreshSettingsAndWorlds();
  }

  Future<void> _removeRecentLocalProject(RecentLocalProject project) async {
    final nextRecent = widget.settings.recentLocalProjects
        .where((p) => p.rootPath != project.rootPath)
        .toList();
    final nextSettings = AppSettings(
      themeMode: widget.settings.themeMode,
      fontSize: widget.settings.fontSize,
      lineHeight: widget.settings.lineHeight,
      primaryModel: widget.settings.primaryModel,
      separateBookkeeper: widget.settings.separateBookkeeper,
      bookkeeperModel: widget.settings.bookkeeperModel,
      bookkeeperResponseMode: widget.settings.bookkeeperResponseMode,
      recentLocalProjects: nextRecent,
    );
    widget.onSettingsUpdated(nextSettings);
    await widget.gateway
        .storageSaveSettings(
          appDataDir: widget.appDataDir,
          settings: nextSettings,
        )
        .catchError((_) {});
  }

  Future<void> _openSettings() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => SettingsPage(
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          initialSettings: widget.settings,
          onSettingsUpdated: widget.onSettingsUpdated,
          themeMode: widget.themeMode,
          onToggleTheme: widget.onToggleTheme,
        ),
      ),
    );
  }

  String _worldSourceTag(AppLocalizations l10n, String sourceType) {
    switch (sourceType) {
      case 'bundled':
        return l10n.librarySourceBundled;
      case 'imported_card':
        return l10n.librarySourceCard;
      case 'imported_zip':
        return l10n.librarySourceZip;
      default:
        return l10n.librarySourceSandbox;
    }
  }

  List<_UnifiedWorkEntry> _buildUnifiedEntries() {
    final entries = <_UnifiedWorkEntry>[
      for (final p in widget.settings.recentLocalProjects)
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
            leading: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                const YggBrandMark(
                  key: Key('ide-welcome-brand-mark'),
                  size: 22,
                  borderRadius: 6,
                ),
                const SizedBox(width: 8),
                Text(
                  l10n.appTitle,
                  style: Theme.of(context).textTheme.titleSmall?.copyWith(
                    color: tokens.inkPrimary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
            trailing: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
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
                            onPressed: _initWorkspace,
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
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: <Widget>[
            const YggBrandMark(size: 44, borderRadius: 11),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    l10n.appTitle,
                    style: Theme.of(context).textTheme.headlineMedium?.copyWith(
                      fontSize: 22,
                      color: tokens.inkPrimary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    l10n.ideWelcomeTopSubtitle,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: tokens.inkSecondary,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 20),
        Wrap(
          key: const Key('ide-welcome-action-bar'),
          spacing: 8,
          runSpacing: 8,
          children: <Widget>[
            FilledButton.icon(
              key: const Key('ide-welcome-new-local-btn'),
              onPressed: _showNewLocalProjectDialog,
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
            OutlinedButton.icon(
              key: const Key('ide-welcome-hot-growth-btn'),
              onPressed: _showCreateHotGrowthDialog,
              icon: Icon(
                YggIcons.sparkles,
                size: 15,
                color: tokens.inkSecondary,
              ),
              label: Text(l10n.ideWelcomeActionHotGrowthTitle),
            ),
          ],
        ),
      ],
    );
  }

  Widget _buildMyWorksSection(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final entries = _buildUnifiedEntries();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            Text(
              l10n.ideWelcomeProjectsTitle,
              style: Theme.of(context).textTheme.titleMedium?.copyWith(
                color: tokens.inkPrimary,
                fontWeight: FontWeight.w600,
              ),
            ),
            const Spacer(),
            if (_worlds.isEmpty)
              TextButton.icon(
                key: const Key('ide-welcome-restore-bundled-btn'),
                onPressed: _restoreBundledWorld,
                icon: Icon(
                  YggIcons.bookOpen,
                  size: 14.5,
                  color: tokens.inkPrimary,
                ),
                label: Text(
                  l10n.libraryRestoreBundled,
                  style: TextStyle(color: tokens.inkPrimary),
                ),
              ),
          ],
        ),
        const SizedBox(height: 12),
        if (entries.isEmpty)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 28),
            decoration: BoxDecoration(
              color: tokens.surface,
              borderRadius: BorderRadius.circular(YggRadii.md),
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
            decoration: BoxDecoration(
              color: tokens.surface,
              borderRadius: BorderRadius.circular(YggRadii.md),
            ),
            clipBehavior: Clip.antiAlias,
            child: Column(
              children: List<Widget>.generate(entries.length, (int i) {
                final entry = entries[i];
                final row = switch (entry) {
                  _LocalDirWorkEntry(:final project) => _LocalWorkRow(
                    project: project,
                    tagLabel: l10n.ideWelcomeTagLocalDir,
                    fileCountLabel: l10n.libraryRecentLocalFileCount(
                      project.fileCount,
                    ),
                    onOpen: () => _openLocalProjectInIde(project.rootPath),
                    onRemove: () => _removeRecentLocalProject(project),
                  ),
                  _ManagedWorldWorkEntry(:final world) => _ManagedWorkRow(
                    world: world,
                    sourceTag: _worldSourceTag(l10n, world.sourceType),
                    onOpen: () => _openWorldInIde(world),
                    onExportPng: () => _exportWorld(world, asPng: true),
                    onExportZip: () => _exportWorld(world, asPng: false),
                    onDelete: () => _confirmDeleteWorld(world),
                  ),
                };
                if (i == entries.length - 1) return row;
                return Column(
                  children: <Widget>[
                    row,
                    Divider(
                      height: 1,
                      indent: 58,
                      endIndent: 14,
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
    required this.tagLabel,
    required this.fileCountLabel,
    required this.onOpen,
    required this.onRemove,
  });

  final RecentLocalProject project;
  final String tagLabel;
  final String fileCountLabel;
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
        hoverColor: tokens.surfaceElevated,
        splashColor: Colors.transparent,
        onTap: onOpen,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          child: Row(
            children: <Widget>[
              Container(
                width: 32,
                height: 32,
                decoration: BoxDecoration(
                  color: tokens.surfaceSubtle,
                  borderRadius: BorderRadius.circular(YggRadii.sm),
                ),
                child: Icon(
                  YggIcons.folder,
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
                        YggPill(
                          label: tagLabel,
                          foreground: tokens.inkSecondary,
                          background: tokens.surfaceSubtle,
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
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        fontFamily: 'Menlo',
                        fontFamilyFallback: kYggMonoFontFallback,
                        fontSize: 11,
                        color: tokens.inkTertiary,
                      ),
                    ),
                  ],
                ),
              ),
              PopupMenuButton<String>(
                tooltip: l10n.commonMore,
                onSelected: (String value) {
                  if (value == 'remove') onRemove();
                },
                itemBuilder: (BuildContext ctx) => <PopupMenuEntry<String>>[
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
    required this.sourceTag,
    required this.onOpen,
    required this.onExportPng,
    required this.onExportZip,
    required this.onDelete,
  });

  final WorldMeta world;
  final String sourceTag;
  final VoidCallback onOpen;
  final VoidCallback onExportPng;
  final VoidCallback onExportZip;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final isBundled = world.sourceType == 'bundled';
    final metaLine = <String>[
      if (world.currentTime.isNotEmpty) world.currentTime,
      if (world.currentLocation.isNotEmpty) world.currentLocation,
    ].join(' · ');

    return Material(
      color: Colors.transparent,
      child: InkWell(
        key: Key('ide-welcome-world-${world.id}'),
        hoverColor: tokens.surfaceElevated,
        splashColor: Colors.transparent,
        onTap: onOpen,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          child: Row(
            children: <Widget>[
              Container(
                width: 32,
                height: 32,
                decoration: BoxDecoration(
                  color: tokens.surfaceSubtle,
                  borderRadius: BorderRadius.circular(YggRadii.sm),
                ),
                child: Icon(
                  isBundled ? YggIcons.bookOpen : YggIcons.world,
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
                        YggPill(
                          label: sourceTag,
                          foreground: tokens.inkSecondary,
                          background: tokens.surfaceSubtle,
                        ),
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
                                ?.copyWith(
                                  color: tokens.inkSecondary,
                                  fontWeight: FontWeight.w500,
                                ),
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
                    case 'png':
                      onExportPng();
                      break;
                    case 'zip':
                      onExportZip();
                      break;
                    case 'delete':
                      onDelete();
                      break;
                  }
                },
                itemBuilder: (BuildContext ctx) => <PopupMenuEntry<String>>[
                  PopupMenuItem<String>(
                    value: 'png',
                    child: Text(l10n.libraryMenuExportPng),
                  ),
                  PopupMenuItem<String>(
                    value: 'zip',
                    child: Text(l10n.libraryMenuExportZip),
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
