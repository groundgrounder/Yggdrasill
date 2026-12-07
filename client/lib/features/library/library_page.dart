import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';
import '../../utils/filename_utils.dart';
import '../novel/world_workspace_page.dart';
import '../settings/settings_page.dart';

/// 移动端首页 · 世界书架（纯游玩 ⇄ 写作双态入口，零 IDE / 零终端暴露）：
/// - 启动自动装入随包体验世界《三国演义》；
/// - 支持「一句开世界（零预设热生长）」、「导入世界（.png / .json / .zip）」、导出成品卡/世界包、删除与主题切换。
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
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final AppSettings settings;
  final ValueChanged<AppSettings> onSettingsUpdated;
  final ThemeMode themeMode;
  final VoidCallback onToggleTheme;
  final List<WorldMeta>? initialWorlds;

  @override
  State<LibraryPage> createState() => _LibraryPageState();
}

class _LibraryPageState extends State<LibraryPage> {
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

  Future<void> _reloadWorlds() async {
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
      await _reloadWorlds();
    } finally {
      if (mounted) setState(() => _loading = false);
    }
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
          settings: widget.settings,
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
          initialSettings: widget.settings,
          onSettingsUpdated: widget.onSettingsUpdated,
          themeMode: widget.themeMode,
          onToggleTheme: widget.onToggleTheme,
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
    await _reloadWorlds();
  }

  String _sourceLabel(AppLocalizations l10n, String sourceType) {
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

  String? _coverPathFor(WorldMeta world) {
    if (world.coverPath == null || world.coverPath!.isEmpty) return null;
    final p =
        '${widget.appDataDir}${Platform.pathSeparator}worlds${Platform.pathSeparator}${world.id}${Platform.pathSeparator}${world.coverPath}';
    return p;
  }

  @override
  Widget build(BuildContext context) {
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
        title: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Container(
              width: 30,
              height: 30,
              decoration: BoxDecoration(
                color: tokens.accentForestSoft,
                borderRadius: BorderRadius.circular(YggRadii.sm),
                border: Border.all(
                  color: tokens.accentForest.withValues(alpha: 0.28),
                ),
              ),
              child: Icon(
                Icons.park_outlined,
                size: 18,
                color: tokens.accentForest,
              ),
            ),
            const SizedBox(width: YggSpacing.sm + 2),
            Flexible(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Text(
                    l10n.libraryTitle,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.titleLarge,
                  ),
                  Text(
                    l10n.appTitle,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.labelSmall,
                  ),
                ],
              ),
            ),
          ],
        ),
        actions: <Widget>[
          IconButton(
            key: const Key('theme-toggle-button'),
            tooltip: isDark ? l10n.themeSwitchToLight : l10n.themeSwitchToDark,
            onPressed: widget.onToggleTheme,
            icon: Icon(
              isDark ? Icons.wb_sunny_outlined : Icons.dark_mode_outlined,
              color: tokens.accentForest,
            ),
          ),
          IconButton(
            key: const Key('library-settings-button'),
            tooltip: l10n.libraryActionSettings,
            onPressed: _openSettings,
            icon: const Icon(Icons.tune_rounded),
          ),
          SizedBox(width: isCompact ? YggSpacing.xs : YggSpacing.sm),
        ],
      ),
      body: _loading
          ? Center(child: CircularProgressIndicator(color: tokens.accentForest))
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
                      onPressed: _initWorkspace,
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
                        child: YggCard(
                          backgroundColor: tokens.surfaceElevated,
                          child: YggResponsiveCardHeader(
                            title: Text(
                              l10n.librarySubtitle,
                              style: Theme.of(context).textTheme.titleMedium,
                            ),
                            trailing: Wrap(
                              spacing: YggSpacing.sm,
                              runSpacing: YggSpacing.sm,
                              children: <Widget>[
                                FilledButton.icon(
                                  key: const Key('library-new-world-button'),
                                  onPressed: _showCreateSandboxDialog,
                                  icon: const Icon(
                                    Icons.auto_stories_outlined,
                                    size: 17,
                                  ),
                                  label: Text(l10n.libraryActionNewWorld),
                                ),
                                OutlinedButton.icon(
                                  key: const Key('library-import-button'),
                                  onPressed: _importWorldFile,
                                  icon: const Icon(
                                    Icons.file_open_outlined,
                                    size: 17,
                                  ),
                                  label: Text(l10n.libraryActionImport),
                                ),
                              ],
                            ),
                          ),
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
                                Icons.menu_book_outlined,
                                size: 36,
                                color: tokens.accentAmber,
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
                              const SizedBox(height: YggSpacing.lg),
                              OutlinedButton.icon(
                                key: const Key('library-restore-bundled-button'),
                                onPressed: _restoreBundledWorld,
                                icon: const Icon(Icons.auto_stories_outlined),
                                label: Text(l10n.libraryRestoreBundled),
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
                                              sourceLabel: _sourceLabel(
                                                l10n,
                                                world.sourceType,
                                              ),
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

/// 一句开世界（热生长）通用弹窗：供移动端书架与桌面欢迎页共享。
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
              Text(
                l10n.libraryNewDialogSubtitle,
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: YggSpacing.md),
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
    required this.sourceLabel,
    required this.coverAbsPath,
    required this.onTap,
    required this.onEnterNovel,
    required this.onExportPng,
    required this.onExportZip,
    required this.onDelete,
    this.compactCard = false,
  });

  final WorldMeta world;
  final String sourceLabel;
  final String? coverAbsPath;
  final VoidCallback onTap;
  final VoidCallback onEnterNovel;
  final VoidCallback onExportPng;
  final VoidCallback onExportZip;
  final VoidCallback onDelete;
  final bool compactCard;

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
            border: Border.all(color: tokens.borderSubtle),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              YggBookSpineCover(
                title: world.title,
                sourceLabel: sourceLabel,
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
                        case 'delete':
                          onDelete();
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
                          Icons.more_vert_rounded,
                          size: 18,
                          color: tokens.inkSecondary,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: YggSpacing.xs),
              Wrap(
                spacing: 6,
                runSpacing: 4,
                children: <Widget>[
                  YggPill(
                    label: sourceLabel,
                    foreground: world.sourceType == 'bundled'
                        ? tokens.accentAmber
                        : tokens.accentForest,
                    background: world.sourceType == 'bundled'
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
                  if (world.pendingGrowthCount > 0)
                    YggPill(
                      label: l10n.libraryPendingGrowthBadge(
                        world.pendingGrowthCount,
                      ),
                      foreground: tokens.accentAmber,
                      background: tokens.accentAmberSoft,
                    ),
                ],
              ),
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
