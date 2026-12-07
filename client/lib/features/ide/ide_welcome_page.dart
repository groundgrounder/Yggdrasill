import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';
import '../../utils/filename_utils.dart';
import '../library/library_page.dart';
import '../settings/settings_page.dart';
import 'ide_shell_page.dart';

/// 桌面端 IDE 欢迎页（macOS / Linux / Windows 启动首页）：
/// - 温润编辑部 + Linear/Zed 极简双栏布局（暖纸亮 / 深炭暗双主题）
/// - 44px 极简顶栏（品牌与副标 + 主题切换 + 全局设置）
/// - 左栏：4 项清晰互不重叠的快速开始动作（打开本地目录 / 新建本地项目 / 导入角色卡或世界包 / 一句开世界热生长）
/// - 右栏：统一项目与世界列表（最近本地项目 + 应用内世界含随包体验《三国演义》），点击任一项一律进入同一 `IdeShellPage` 工作台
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
    IdeWorkspaceMode initialMode = IdeWorkspaceMode.author,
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
          initialMode: initialMode,
          availableWorlds: _worlds,
        ),
      ),
    );
    await _refreshSettingsAndWorlds();
  }

  Future<void> _openWorldInIde(
    WorldMeta world, {
    IdeWorkspaceMode initialMode = IdeWorkspaceMode.author,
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
          initialMode: initialMode,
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
      await _openWorldInIde(created, initialMode: IdeWorkspaceMode.play);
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
        return l10n.ideWelcomeTagBundled;
      case 'imported_card':
        return l10n.librarySourceCard;
      case 'imported_zip':
        return l10n.librarySourceZip;
      default:
        return l10n.ideWelcomeTagAppWorld;
    }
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
          // 44px 极简桌面顶栏
          Container(
            key: const Key('ide-welcome-top-bar'),
            height: 44,
            padding: const EdgeInsets.symmetric(horizontal: 14),
            decoration: BoxDecoration(
              color: tokens.surfaceElevated,
              border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
            ),
            child: Row(
              children: <Widget>[
                Container(
                  width: 24,
                  height: 24,
                  decoration: BoxDecoration(
                    color: tokens.accentForestSoft,
                    borderRadius: BorderRadius.circular(YggRadii.sm),
                    border: Border.all(
                      color: tokens.accentForest.withValues(alpha: 0.25),
                    ),
                  ),
                  child: Icon(
                    Icons.park_outlined,
                    size: 14,
                    color: tokens.accentForest,
                  ),
                ),
                const SizedBox(width: 9),
                Text(
                  l10n.appTitle,
                  style: Theme.of(context).textTheme.titleSmall?.copyWith(
                    color: tokens.inkPrimary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    l10n.ideWelcomeTopSubtitle,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: tokens.inkTertiary,
                    ),
                  ),
                ),
                IconButton(
                  key: const Key('ide-welcome-theme-toggle'),
                  tooltip: isDark
                      ? l10n.themeSwitchToLight
                      : l10n.themeSwitchToDark,
                  padding: EdgeInsets.zero,
                  constraints: const BoxConstraints(
                    minWidth: 28,
                    minHeight: 28,
                  ),
                  iconSize: 16,
                  onPressed: widget.onToggleTheme,
                  icon: Icon(
                    isDark ? Icons.wb_sunny_outlined : Icons.dark_mode_outlined,
                    color: tokens.accentForest,
                  ),
                ),
                const SizedBox(width: 4),
                IconButton(
                  key: const Key('ide-welcome-settings-button'),
                  tooltip: l10n.libraryActionSettings,
                  padding: EdgeInsets.zero,
                  constraints: const BoxConstraints(
                    minWidth: 28,
                    minHeight: 28,
                  ),
                  iconSize: 16,
                  onPressed: _openSettings,
                  icon: Icon(Icons.tune_rounded, color: tokens.inkSecondary),
                ),
              ],
            ),
          ),
          Expanded(
            child: _loading
                ? Center(
                    child: CircularProgressIndicator(
                      color: tokens.accentForest,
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
                      final wide = constraints.maxWidth >= 860;
                      return SingleChildScrollView(
                        padding: EdgeInsets.symmetric(
                          horizontal: wide ? 40 : 20,
                          vertical: wide ? 36 : 20,
                        ),
                        child: Center(
                          child: ConstrainedBox(
                            constraints: const BoxConstraints(maxWidth: 1100),
                            child: wide
                                ? Row(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: <Widget>[
                                      SizedBox(
                                        width: 376,
                                        child: _buildStartColumn(
                                          context,
                                          l10n,
                                          tokens,
                                        ),
                                      ),
                                      const SizedBox(width: 32),
                                      Expanded(
                                        child: _buildProjectsColumn(
                                          context,
                                          l10n,
                                          tokens,
                                        ),
                                      ),
                                    ],
                                  )
                                : Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.stretch,
                                    children: <Widget>[
                                      _buildStartColumn(context, l10n, tokens),
                                      const SizedBox(height: 24),
                                      _buildProjectsColumn(
                                        context,
                                        l10n,
                                        tokens,
                                      ),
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

  Widget _buildStartColumn(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Text(
          l10n.ideWelcomeStartTitle,
          style: Theme.of(context).textTheme.titleLarge?.copyWith(
            color: tokens.inkPrimary,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 6),
        Text(
          l10n.ideWelcomeStartLead,
          style: Theme.of(context).textTheme.bodySmall?.copyWith(
            color: tokens.inkSecondary,
            height: 1.5,
          ),
        ),
        const SizedBox(height: 18),
        _WelcomeActionTile(
          tileKey: const Key('ide-welcome-open-local-btn'),
          icon: Icons.folder_open_outlined,
          title: l10n.ideWelcomeActionOpenLocalTitle,
          subtitle: l10n.ideWelcomeActionOpenLocalDesc,
          primary: true,
          onTap: _pickAndOpenLocalProject,
        ),
        const SizedBox(height: 10),
        _WelcomeActionTile(
          tileKey: const Key('ide-welcome-new-local-btn'),
          icon: Icons.create_new_folder_outlined,
          title: l10n.ideWelcomeActionNewLocalTitle,
          subtitle: l10n.ideWelcomeActionNewLocalDesc,
          onTap: _showNewLocalProjectDialog,
        ),
        const SizedBox(height: 10),
        _WelcomeActionTile(
          tileKey: const Key('ide-welcome-import-btn'),
          icon: Icons.file_open_outlined,
          title: l10n.ideWelcomeActionImportTitle,
          subtitle: l10n.ideWelcomeActionImportDesc,
          onTap: _importWorldFile,
        ),
        const SizedBox(height: 10),
        _WelcomeActionTile(
          tileKey: const Key('ide-welcome-hot-growth-btn'),
          icon: Icons.auto_awesome_outlined,
          title: l10n.ideWelcomeActionHotGrowthTitle,
          subtitle: l10n.ideWelcomeActionHotGrowthDesc,
          amberAccent: true,
          onTap: _showCreateHotGrowthDialog,
        ),
      ],
    );
  }

  Widget _buildProjectsColumn(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final recentLocal = widget.settings.recentLocalProjects;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            Text(
              l10n.ideWelcomeProjectsTitle,
              style: Theme.of(context).textTheme.titleLarge?.copyWith(
                color: tokens.inkPrimary,
                fontWeight: FontWeight.w600,
              ),
            ),
            const Spacer(),
            if (_worlds.isEmpty)
              OutlinedButton.icon(
                key: const Key('ide-welcome-restore-bundled-btn'),
                onPressed: _restoreBundledWorld,
                icon: const Icon(Icons.auto_stories_outlined, size: 15),
                label: Text(l10n.libraryRestoreBundled),
              ),
          ],
        ),
        const SizedBox(height: 14),
        // 最近本地项目分区
        Text(
          l10n.ideWelcomeSectionRecentLocal,
          style: Theme.of(context).textTheme.labelMedium?.copyWith(
            color: tokens.inkTertiary,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 8),
        if (recentLocal.isEmpty)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
            decoration: BoxDecoration(
              color: tokens.surface,
              borderRadius: BorderRadius.circular(YggRadii.md),
              border: Border.all(color: tokens.borderSubtle),
            ),
            child: Text(
              l10n.ideWelcomeEmptyLocal,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: tokens.inkTertiary,
              ),
            ),
          )
        else
          Column(
            children: recentLocal.map((RecentLocalProject item) {
              return Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: _RecentLocalProjectRow(
                  project: item,
                  tagLabel: l10n.ideWelcomeTagLocalDir,
                  fileCountLabel: l10n.libraryRecentLocalFileCount(
                    item.fileCount,
                  ),
                  onOpen: () => _openLocalProjectInIde(item.rootPath),
                  onRemove: () => _removeRecentLocalProject(item),
                ),
              );
            }).toList(),
          ),
        const SizedBox(height: 20),
        // 应用内世界与内置体验项目分区
        Text(
          l10n.ideWelcomeSectionAppWorlds,
          style: Theme.of(context).textTheme.labelMedium?.copyWith(
            color: tokens.inkTertiary,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 8),
        if (_worlds.isEmpty)
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              color: tokens.surface,
              borderRadius: BorderRadius.circular(YggRadii.md),
              border: Border.all(color: tokens.borderSubtle),
            ),
            child: Text(
              l10n.libraryEmptyBody,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: tokens.inkSecondary,
              ),
            ),
          )
        else
          Column(
            children: _worlds.map((WorldMeta world) {
              return Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: _AppWorldProjectRow(
                  world: world,
                  sourceTag: _worldSourceTag(l10n, world.sourceType),
                  onOpen: () => _openWorldInIde(world),
                  onExportPng: () => _exportWorld(world, asPng: true),
                  onExportZip: () => _exportWorld(world, asPng: false),
                  onDelete: () => _confirmDeleteWorld(world),
                ),
              );
            }).toList(),
          ),
      ],
    );
  }
}

class _WelcomeActionTile extends StatelessWidget {
  const _WelcomeActionTile({
    required this.tileKey,
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.onTap,
    this.primary = false,
    this.amberAccent = false,
  });

  final Key tileKey;
  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;
  final bool primary;
  final bool amberAccent;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final accent = amberAccent ? tokens.accentAmber : tokens.accentForest;
    final softBg = amberAccent
        ? tokens.accentAmberSoft
        : tokens.accentForestSoft;

    return Material(
      color: primary ? tokens.accentForest : tokens.surface,
      borderRadius: BorderRadius.circular(YggRadii.md),
      child: InkWell(
        key: tileKey,
        borderRadius: BorderRadius.circular(YggRadii.md),
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(YggRadii.md),
            border: Border.all(
              color: primary ? tokens.accentForest : tokens.borderSubtle,
            ),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Container(
                width: 32,
                height: 32,
                decoration: BoxDecoration(
                  color: primary
                      ? Colors.white.withValues(alpha: 0.16)
                      : softBg,
                  borderRadius: BorderRadius.circular(YggRadii.sm),
                ),
                child: Icon(
                  icon,
                  size: 17,
                  color: primary ? Colors.white : accent,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      title,
                      style: Theme.of(context).textTheme.titleSmall?.copyWith(
                        color: primary ? Colors.white : tokens.inkPrimary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      subtitle,
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        fontSize: 12,
                        height: 1.45,
                        color: primary
                            ? Colors.white.withValues(alpha: 0.86)
                            : tokens.inkSecondary,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 6),
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Icon(
                  Icons.chevron_right_rounded,
                  size: 18,
                  color: primary
                      ? Colors.white.withValues(alpha: 0.85)
                      : tokens.inkTertiary,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _RecentLocalProjectRow extends StatelessWidget {
  const _RecentLocalProjectRow({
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
      color: tokens.surface,
      borderRadius: BorderRadius.circular(YggRadii.md),
      child: InkWell(
        key: Key('ide-welcome-local-${project.rootPath}'),
        borderRadius: BorderRadius.circular(YggRadii.md),
        onTap: onOpen,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(YggRadii.md),
            border: Border.all(color: tokens.borderSubtle),
          ),
          child: Row(
            children: <Widget>[
              Container(
                width: 34,
                height: 34,
                decoration: BoxDecoration(
                  color: tokens.accentForestSoft,
                  borderRadius: BorderRadius.circular(YggRadii.sm),
                ),
                child: Icon(
                  Icons.folder_outlined,
                  size: 18,
                  color: tokens.accentForest,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Wrap(
                      spacing: 6,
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
                          foreground: tokens.accentForest,
                          background: tokens.accentForestSoft,
                        ),
                        Text(
                          fileCountLabel,
                          style: Theme.of(context).textTheme.labelSmall
                              ?.copyWith(color: tokens.inkTertiary),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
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
                      l10n.libraryMenuDelete,
                      style: TextStyle(color: tokens.semanticError),
                    ),
                  ),
                ],
                icon: Icon(
                  Icons.more_vert_rounded,
                  size: 18,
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

class _AppWorldProjectRow extends StatelessWidget {
  const _AppWorldProjectRow({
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
      color: tokens.surface,
      borderRadius: BorderRadius.circular(YggRadii.md),
      child: InkWell(
        key: Key('ide-welcome-world-${world.id}'),
        borderRadius: BorderRadius.circular(YggRadii.md),
        onTap: onOpen,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(YggRadii.md),
            border: Border.all(color: tokens.borderSubtle),
          ),
          child: Row(
            children: <Widget>[
              Container(
                width: 34,
                height: 34,
                decoration: BoxDecoration(
                  color: isBundled
                      ? tokens.accentAmberSoft
                      : tokens.accentForestSoft,
                  borderRadius: BorderRadius.circular(YggRadii.sm),
                ),
                child: Icon(
                  isBundled
                      ? Icons.auto_stories_outlined
                      : Icons.park_outlined,
                  size: 18,
                  color: isBundled ? tokens.accentAmber : tokens.accentForest,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Wrap(
                      spacing: 6,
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
                          foreground: isBundled
                              ? tokens.accentAmber
                              : tokens.accentForest,
                          background: isBundled
                              ? tokens.accentAmberSoft
                              : tokens.accentForestSoft,
                        ),
                        YggPill(
                          label: l10n.libraryFloorCount(world.currentFloor),
                          foreground: tokens.inkSecondary,
                          background: tokens.surfaceSubtle,
                          borderColor: tokens.borderSubtle,
                        ),
                        if (world.novelChapterCount > 0)
                          YggPill(
                            icon: Icons.edit_note_rounded,
                            label: l10n.libraryNovelChapterBadge(
                              world.novelChapterCount,
                            ),
                            foreground: tokens.accentForest,
                            background: tokens.accentForestSoft,
                          ),
                      ],
                    ),
                    if (metaLine.isNotEmpty) ...<Widget>[
                      const SizedBox(height: 4),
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
                  Icons.more_vert_rounded,
                  size: 18,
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
