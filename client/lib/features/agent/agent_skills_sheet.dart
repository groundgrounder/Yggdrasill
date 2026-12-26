import 'package:file_picker/file_picker.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import '../../app.dart';
import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/agent_extensions_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';
import 'agent_instructions_view.dart';
import 'agent_skill_detail_view.dart';

enum AgentSkillsSheetTab { skills, instructions }

/// 导入源选择结果（便于桌面/移动端文件选择器与测试替身复用）。
class AgentImportPickResult {
  const AgentImportPickResult({
    this.sourcePath,
    this.fileName,
    this.bytes,
  });

  final String? sourcePath;
  final String? fileName;
  final Uint8List? bytes;
}

/// 助手技能与双层 `AGENTS.md` 管理弹窗：
/// - 顶部采用紧凑分段控件切换「技能」与「指令」单点视图；
/// - 「技能」视图支持自定义技能新建/导入/编辑/删除及内置技能查看/高级覆写/恢复默认；
/// - 「指令」视图支持编辑全局与当前作品 `AGENTS.md`。
class AgentSkillsSheet extends StatefulWidget {
  const AgentSkillsSheet({
    super.key,
    required this.gateway,
    this.appDataDir = '',
    this.target,
    this.initialCatalog,
    this.initialTab = AgentSkillsSheetTab.skills,
    this.onWorkspaceMutated,
    this.forceDesktopImport,
    this.onPickImportSource,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final AgentProjectTarget? target;
  @visibleForTesting
  final AgentSkillsCatalog? initialCatalog;
  @visibleForTesting
  final AgentSkillsSheetTab initialTab;
  final VoidCallback? onWorkspaceMutated;
  @visibleForTesting
  final bool? forceDesktopImport;
  @visibleForTesting
  final Future<AgentImportPickResult?> Function({required bool pickDirectory})?
  onPickImportSource;

  @override
  State<AgentSkillsSheet> createState() => _AgentSkillsSheetState();
}

class _AgentSkillsSheetState extends State<AgentSkillsSheet> {
  final ScrollController _listScrollCtrl = ScrollController();
  late AgentSkillsSheetTab _tab;
  AgentExtensionsOverview? _overview;
  AgentExtensionSkillItem? _selectedSkill;
  bool _loading = true;
  bool _importing = false;
  String? _error;
  String? _bannerNotice;

  bool get _isDesktop =>
      isDesktopPlatform(forceDesktopShell: widget.forceDesktopImport);

  @override
  void initState() {
    super.initState();
    _tab = widget.initialTab;
    if (widget.initialCatalog != null) {
      _overview = AgentExtensionsOverview.fromBuiltinCatalog(
        widget.initialCatalog!,
      );
      _loading = false;
    } else {
      _load();
    }
  }

  @override
  void didUpdateWidget(covariant AgentSkillsSheet oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.gateway != widget.gateway ||
        oldWidget.appDataDir != widget.appDataDir) {
      _selectedSkill = null;
      _error = null;
      _bannerNotice = null;
      _load();
    }
  }

  @override
  void dispose() {
    _listScrollCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      AgentExtensionsOverview overview;
      try {
        final raw = await widget.gateway.agentExtensionsOverview(
          appDataDir: widget.appDataDir,
        );
        overview = AgentExtensionsOverview.fromJson(raw);
      } on UnimplementedError {
        final cat = await widget.gateway.agentSkillsCatalog();
        overview = AgentExtensionsOverview.fromBuiltinCatalog(cat);
      }
      if (!mounted) return;
      setState(() {
        _overview = overview;
        if (_selectedSkill != null) {
          _selectedSkill = overview.skills
              .where((s) => s.id == _selectedSkill!.id)
              .firstOrNull;
        }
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

  Future<AgentImportPickResult?> _pickSource({
    required bool pickDirectory,
  }) async {
    if (widget.onPickImportSource != null) {
      return widget.onPickImportSource!(pickDirectory: pickDirectory);
    }
    if (pickDirectory) {
      final pickedUri = await FilePicker.pickDirectory();
      if (pickedUri == null) return null;
      final dirPath = pickedUri.scheme == 'file'
          ? pickedUri.toFilePath()
          : pickedUri.toString();
      if (dirPath.trim().isEmpty) return null;
      return AgentImportPickResult(sourcePath: dirPath.trim());
    }
    final picked = await FilePicker.pickFiles(
      type: FileType.custom,
      allowedExtensions: const <String>['md', 'zip'],
    );
    if (picked.isEmpty) return null;
    final file = picked.first;
    final path = file.path;
    final bytes = path == null ? await file.xFile.readAsBytes() : null;
    return AgentImportPickResult(
      sourcePath: path,
      fileName: file.name,
      bytes: bytes,
    );
  }

  Future<void> _runImport({required bool pickDirectory}) async {
    if (_importing) return;
    final l10n = AppLocalizations.of(context)!;
    final picked = await _pickSource(pickDirectory: pickDirectory);
    if (picked == null || !mounted) return;

    setState(() {
      _importing = true;
      _error = null;
      _bannerNotice = null;
    });
    try {
      await _executeImport(picked, overwrite: false, l10n: l10n);
    } catch (err) {
      if (!mounted) return;
      final message = err.toString();
      if (message.contains('skill_already_exists')) {
        final allowOverwrite = await showDialog<bool>(
          context: context,
          builder: (BuildContext ctx) => AlertDialog(
            title: Text(l10n.agentExtOverwriteOption),
            content: Text(message),
            actions: <Widget>[
              TextButton(
                onPressed: () => Navigator.of(ctx).pop(false),
                child: Text(l10n.commonCancel),
              ),
              FilledButton(
                key: const Key('agent-ext-overwrite-confirm'),
                onPressed: () => Navigator.of(ctx).pop(true),
                child: Text(l10n.commonConfirm),
              ),
            ],
          ),
        );
        if (allowOverwrite == true && mounted) {
          try {
            await _executeImport(picked, overwrite: true, l10n: l10n);
            return;
          } catch (retryErr) {
            if (!mounted) return;
            setState(() {
              _error = retryErr.toString();
              _importing = false;
            });
            return;
          }
        }
      }
      if (mounted) {
        setState(() {
          _error = message;
          _importing = false;
        });
      }
    }
  }

  Future<void> _executeImport(
    AgentImportPickResult picked, {
    required bool overwrite,
    required AppLocalizations l10n,
  }) async {
    final raw = await widget.gateway.agentImportCustomSkill(
      appDataDir: widget.appDataDir,
      sourcePath: picked.sourcePath,
      fileName: picked.fileName,
      bytes: picked.bytes,
      overwrite: overwrite,
    );
    final res = AgentSkillImportResult.fromJson(raw);
    if (!mounted) return;
    setState(() {
      _importing = false;
      _bannerNotice = l10n.agentExtImportSummaryToast(
        res.skillId,
        res.fileCount,
        res.skippedCount,
      );
    });
    await _load();
  }

  Future<void> _openNewSkillDialog() async {
    final created =
        await showDialog<({String id, String name, String summary})>(
          context: context,
          builder: (BuildContext ctx) => const _NewSkillDialog(),
        );
    if (created == null || created.id.isEmpty || !mounted) return;

    final displayName = created.name.isEmpty ? created.id : created.name;
    final descLine = created.summary.isEmpty
        ? ''
        : 'description: ${created.summary}\n';
    final template =
        '---\nname: $displayName\n$descLine---\n\n# $displayName\n\n';
    try {
      await widget.gateway.agentSaveCustomSkillFile(
        appDataDir: widget.appDataDir,
        skillId: created.id,
        relPath: 'SKILL.md',
        content: template,
      );
      if (!mounted) return;
      await _load();
      if (!mounted) return;
      final added = _overview?.skills
          .where((s) => s.id == created.id)
          .firstOrNull;
      if (added != null) {
        setState(() => _selectedSkill = added);
      }
    } catch (err) {
      if (!mounted) return;
      setState(() => _error = err.toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final overview = _overview;
    final size = MediaQuery.sizeOf(context);
    final dialogWidth = (size.width - 32).clamp(300.0, 740.0);
    final dialogHeight = (size.height - 48).clamp(380.0, 660.0);

    return Dialog(
      key: const Key('agent-skills-dialog'),
      backgroundColor: tokens.canvas,
      surfaceTintColor: Colors.transparent,
      insetPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 20),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(YggRadii.lg),
        side: BorderSide(color: tokens.borderSubtle),
      ),
      child: SizedBox(
        width: dialogWidth,
        height: dialogHeight,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            _buildHeader(context, l10n, tokens, overview),
            Divider(height: 1, color: tokens.borderSubtle),
            Expanded(
              child: _tab == AgentSkillsSheetTab.instructions
                  ? AgentInstructionsView(
                      gateway: widget.gateway,
                      appDataDir: widget.appDataDir,
                      target: widget.target,
                      onWorkspaceMutated: widget.onWorkspaceMutated,
                    )
                  : _selectedSkill != null
                  ? AgentSkillDetailView(
                      gateway: widget.gateway,
                      appDataDir: widget.appDataDir,
                      skill: _selectedSkill!,
                      displayTitle: _selectedSkill!.isBuiltin
                          ? localizedSkillDisplayName(
                              l10n,
                              _selectedSkill!.id,
                              fallback: _selectedSkill!.displayName,
                            )
                          : _selectedSkill!.displayName,
                      allowEditBuiltinSkills:
                          overview?.allowEditBuiltinSkills ?? false,
                      onBack: () => setState(() => _selectedSkill = null),
                      onChanged: _load,
                    )
                  : _buildSkillsListBody(context, l10n, tokens, overview),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildHeader(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    AgentExtensionsOverview? overview,
  ) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        YggSpacing.lg,
        YggSpacing.md,
        YggSpacing.sm + 4,
        YggSpacing.sm + 4,
      ),
      child: Row(
        children: <Widget>[
          Icon(
            _tab == AgentSkillsSheetTab.skills
                ? YggIcons.skills
                : YggIcons.instructions,
            size: 18,
            color: tokens.inkPrimary,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  _tab == AgentSkillsSheetTab.skills
                      ? l10n.agentSkillsSheetTitle
                      : l10n.agentExtTabInstructions,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                if (overview != null &&
                    _tab == AgentSkillsSheetTab.skills) ...<Widget>[
                  const SizedBox(height: 2),
                  Text(
                    l10n.agentSkillsVersionBadge(
                      overview.tag,
                      overview.skills.length,
                    ),
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: tokens.inkSecondary,
                    ),
                  ),
                ],
              ],
            ),
          ),
          YggSegmentedControl<AgentSkillsSheetTab>(
            compact: true,
            value: _tab,
            onChanged: (AgentSkillsSheetTab next) {
              setState(() {
                _tab = next;
                _error = null;
              });
            },
            options: <YggSegmentedOption<AgentSkillsSheetTab>>[
              YggSegmentedOption<AgentSkillsSheetTab>(
                value: AgentSkillsSheetTab.skills,
                label: l10n.agentExtTabSkills,
                itemKey: const Key('agent-ext-tab-skills'),
              ),
              YggSegmentedOption<AgentSkillsSheetTab>(
                value: AgentSkillsSheetTab.instructions,
                label: l10n.agentExtTabInstructions,
                itemKey: const Key('agent-ext-tab-instructions'),
              ),
            ],
          ),
          const SizedBox(width: 6),
          YggChromeIconButton(
            key: const Key('agent-skills-close-btn'),
            icon: YggIcons.close,
            tooltip: l10n.wbTabMenuClose,
            onPressed: () => Navigator.of(context).pop(),
          ),
        ],
      ),
    );
  }

  Widget _buildSkillsListBody(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    AgentExtensionsOverview? overview,
  ) {
    if (_loading) {
      return Center(
        child: CircularProgressIndicator(color: tokens.accentPrimary),
      );
    }
    if (overview == null && _error != null) {
      return Padding(
        padding: const EdgeInsets.all(YggSpacing.lg),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Text(
              _error!,
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: tokens.semanticError),
            ),
            const SizedBox(height: 12),
            OutlinedButton(onPressed: _load, child: Text(l10n.commonRetry)),
          ],
        ),
      );
    }
    final data = overview!;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 6),
          child: Wrap(
            spacing: 8,
            runSpacing: 8,
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: <Widget>[
              Wrap(
                spacing: 8,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: <Widget>[
                  if (_isDesktop)
                    PopupMenuButton<bool>(
                      key: const Key('agent-ext-import-btn'),
                      enabled: !_importing,
                      tooltip: l10n.agentExtImportAction,
                      color: tokens.surface,
                      surfaceTintColor: Colors.transparent,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(YggRadii.md),
                        side: BorderSide(color: tokens.borderSubtle),
                      ),
                      onSelected: (bool pickDir) =>
                          _runImport(pickDirectory: pickDir),
                      itemBuilder: (BuildContext ctx) =>
                          <PopupMenuEntry<bool>>[
                            PopupMenuItem<bool>(
                              key: const Key('agent-ext-import-folder'),
                              value: true,
                              child: Row(
                                children: <Widget>[
                                  const Icon(YggIcons.folder, size: 15),
                                  const SizedBox(width: 8),
                                  Text(l10n.agentExtImportFolderAction),
                                ],
                              ),
                            ),
                            PopupMenuItem<bool>(
                              key: const Key('agent-ext-import-file'),
                              value: false,
                              child: Row(
                                children: <Widget>[
                                  const Icon(YggIcons.fileText, size: 15),
                                  const SizedBox(width: 8),
                                  Text(l10n.agentExtImportFileAction),
                                ],
                              ),
                            ),
                          ],
                      child: Container(
                        height: 36,
                        padding: const EdgeInsets.symmetric(horizontal: 12),
                        decoration: BoxDecoration(
                          color: tokens.surfaceSubtle,
                          borderRadius: BorderRadius.circular(YggRadii.sm),
                          border: Border.all(color: tokens.borderSubtle),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            Icon(
                              YggIcons.importFile,
                              size: 14,
                              color: tokens.inkPrimary,
                            ),
                            const SizedBox(width: 6),
                            Text(
                              l10n.agentExtImportAction,
                              style: Theme.of(context).textTheme.labelMedium
                                  ?.copyWith(color: tokens.inkPrimary),
                            ),
                            const SizedBox(width: 4),
                            Icon(
                              YggIcons.chevronDown,
                              size: 13,
                              color: tokens.inkSecondary,
                            ),
                          ],
                        ),
                      ),
                    )
                  else
                    OutlinedButton.icon(
                      key: const Key('agent-ext-import-btn'),
                      style: OutlinedButton.styleFrom(
                        minimumSize: const Size(0, 36),
                        padding: const EdgeInsets.symmetric(horizontal: 12),
                      ),
                      onPressed: _importing
                          ? null
                          : () => _runImport(pickDirectory: false),
                      icon: const Icon(YggIcons.importFile, size: 14),
                      label: Text(l10n.agentExtImportAction),
                    ),
                  FilledButton.icon(
                    key: const Key('agent-ext-new-skill-btn'),
                    style: FilledButton.styleFrom(
                      minimumSize: const Size(0, 36),
                      padding: const EdgeInsets.symmetric(horizontal: 14),
                    ),
                    onPressed: _importing ? null : _openNewSkillDialog,
                    icon: const Icon(YggIcons.plus, size: 14),
                    label: Text(l10n.agentExtNewSkillAction),
                  ),
                ],
              ),
              YggChromeIconButton(
                key: const Key('agent-ext-skills-refresh'),
                icon: YggIcons.refresh,
                tooltip: l10n.ideExplorerRefreshTooltip,
                size: 28,
                iconSize: 14,
                onPressed: _load,
              ),
            ],
          ),
        ),
        if (_bannerNotice != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 4),
            child: Container(
              key: const Key('agent-ext-import-banner'),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
              decoration: BoxDecoration(
                color: tokens.accentPrimarySoft,
                borderRadius: BorderRadius.circular(YggRadii.sm),
              ),
              child: Text(
                _bannerNotice!,
                style: Theme.of(
                  context,
                ).textTheme.labelSmall?.copyWith(color: tokens.inkPrimary),
              ),
            ),
          ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 4),
            child: Text(
              _error!,
              style: Theme.of(
                context,
              ).textTheme.labelSmall?.copyWith(color: tokens.semanticError),
            ),
          ),
        Expanded(
          child: Scrollbar(
            controller: _listScrollCtrl,
            child: ScrollConfiguration(
              behavior: ScrollConfiguration.of(
                context,
              ).copyWith(scrollbars: false),
              child: SingleChildScrollView(
                controller: _listScrollCtrl,
                primary: false,
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    for (final cat in data.categories) ...<Widget>[
                      _SkillCategorySection(
                        category: cat,
                        skills: data.skills
                            .where((s) => s.category == cat.id)
                            .toList(),
                        onSelect: (AgentExtensionSkillItem item) {
                          setState(() {
                            _selectedSkill = item;
                            _error = null;
                          });
                        },
                      ),
                      const SizedBox(height: YggSpacing.md),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

(String title, String desc) _localizedCategoryCopy(
  AppLocalizations l10n,
  AgentSkillCategory category,
) {
  switch (category.id) {
    case 'custom':
      return (l10n.agentSkillCatCustomTitle, l10n.agentSkillCatCustomDesc);
    case 'worldbuilding':
      return (
        l10n.agentSkillCatWorldbuildingTitle,
        l10n.agentSkillCatWorldbuildingDesc,
      );
    case 'play':
      return (l10n.agentSkillCatPlayTitle, l10n.agentSkillCatPlayDesc);
    case 'novel':
      return (l10n.agentSkillCatNovelTitle, l10n.agentSkillCatNovelDesc);
    case 'sillytavern':
      return (
        l10n.agentSkillCatCardExportTitle,
        l10n.agentSkillCatCardExportDesc,
      );
    default:
      return (category.displayName, category.description);
  }
}

/// 将内置技能 ID 映射为通俗中文显示名（未知 ID 回退 fallback 或原 ID）。
String localizedSkillDisplayName(
  AppLocalizations l10n,
  String skillId, {
  String? fallback,
}) {
  switch (skillId) {
    case 'ygg-guide':
      return l10n.agentSkillGuideName;
    case 'ygg-read':
      return l10n.agentSkillReadName;
    case 'ygg-foundation':
      return l10n.agentSkillFoundationName;
    case 'ygg-entries':
      return l10n.agentSkillEntriesName;
    case 'ygg-skeleton':
      return l10n.agentSkillSkeletonName;
    case 'ygg-profile':
      return l10n.agentSkillProfileName;
    case 'ygg-scenes':
      return l10n.agentSkillScenesName;
    case 'ygg-edit':
      return l10n.agentSkillEditName;
    case 'ygg-play':
      return l10n.agentSkillPlayName;
    case 'ygg-novel':
      return l10n.agentSkillNovelName;
    case 'ygg-migrate':
      return l10n.agentSkillMigrateName;
    case 'ygg-theme':
      return l10n.agentSkillThemeName;
    case 'ygg-pack':
      return l10n.agentSkillPackName;
    case 'ygg-playtest':
      return l10n.agentSkillPlaytestName;
    case 'ygg-canonize':
      return l10n.agentSkillCanonizeName;
    default:
      return fallback ?? skillId;
  }
}

(String name, String summary) _localizedSkillCopy(
  AppLocalizations l10n,
  AgentExtensionSkillItem skill,
) {
  if (skill.isCustom) {
    return (skill.displayName, skill.summary);
  }
  final name = localizedSkillDisplayName(
    l10n,
    skill.id,
    fallback: skill.displayName,
  );
  if (skill.overrideActive && skill.summary.trim().isNotEmpty) {
    return (name, skill.summary);
  }
  switch (skill.id) {
    case 'ygg-guide':
      return (name, l10n.agentSkillGuideSummary);
    case 'ygg-read':
      return (name, l10n.agentSkillReadSummary);
    case 'ygg-foundation':
      return (name, l10n.agentSkillFoundationSummary);
    case 'ygg-entries':
      return (name, l10n.agentSkillEntriesSummary);
    case 'ygg-skeleton':
      return (name, l10n.agentSkillSkeletonSummary);
    case 'ygg-profile':
      return (name, l10n.agentSkillProfileSummary);
    case 'ygg-scenes':
      return (name, l10n.agentSkillScenesSummary);
    case 'ygg-edit':
      return (name, l10n.agentSkillEditSummary);
    case 'ygg-play':
      return (name, l10n.agentSkillPlaySummary);
    case 'ygg-novel':
      return (name, l10n.agentSkillNovelSummary);
    case 'ygg-migrate':
      return (name, l10n.agentSkillMigrateSummary);
    case 'ygg-theme':
      return (name, l10n.agentSkillThemeSummary);
    case 'ygg-pack':
      return (name, l10n.agentSkillPackSummary);
    case 'ygg-playtest':
      return (name, l10n.agentSkillPlaytestSummary);
    case 'ygg-canonize':
      return (name, l10n.agentSkillCanonizeSummary);
    default:
      return (name, skill.summary);
  }
}

class _SkillCategorySection extends StatelessWidget {
  const _SkillCategorySection({
    required this.category,
    required this.skills,
    required this.onSelect,
  });

  final AgentSkillCategory category;
  final List<AgentExtensionSkillItem> skills;
  final ValueChanged<AgentExtensionSkillItem> onSelect;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final (catTitle, catDesc) = _localizedCategoryCopy(l10n, category);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            Expanded(
              child: Text(
                catTitle,
                style: Theme.of(context).textTheme.titleSmall?.copyWith(
                  color: tokens.inkPrimary,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            if (category.optional)
              YggPill(
                label: l10n.agentSkillsOptionalTag,
                foreground: tokens.inkSecondary,
                background: tokens.surfaceSubtle,
              ),
          ],
        ),
        if (catDesc.trim().isNotEmpty) ...<Widget>[
          const SizedBox(height: 2),
          Text(
            catDesc,
            style: Theme.of(
              context,
            ).textTheme.labelSmall?.copyWith(color: tokens.inkSecondary),
          ),
        ],
        const SizedBox(height: 8),
        if (category.id == 'custom' && skills.isEmpty)
          Container(
            key: const Key('agent-ext-custom-empty'),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(
              color: tokens.surfaceSubtle,
              borderRadius: BorderRadius.circular(YggRadii.sm),
            ),
            child: Text(
              l10n.agentExtCustomEmpty,
              style: Theme.of(
                context,
              ).textTheme.labelSmall?.copyWith(color: tokens.inkSecondary),
            ),
          ),
        for (final skill in skills)
          Builder(
            builder: (BuildContext ctx) {
              final (skillName, skillSummary) = _localizedSkillCopy(
                l10n,
                skill,
              );
              return Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Material(
                  color: tokens.surface,
                  borderRadius: BorderRadius.circular(YggRadii.sm),
                  child: InkWell(
                    key: Key('agent-skill-item-${skill.id}'),
                    borderRadius: BorderRadius.circular(YggRadii.sm),
                    hoverColor: tokens.surfaceElevated,
                    onTap: () => onSelect(skill),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 9,
                      ),
                      child: Row(
                        children: <Widget>[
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
                                      skillName,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: Theme.of(ctx).textTheme.bodySmall
                                          ?.copyWith(
                                            color: tokens.inkPrimary,
                                            fontWeight: FontWeight.w600,
                                          ),
                                    ),
                                    if (skill.isCustom &&
                                        skill.displayName != skill.id)
                                      Text(
                                        skill.id,
                                        style: yggMonoTextStyle(
                                          base: Theme.of(
                                            ctx,
                                          ).textTheme.labelSmall,
                                          platform: Theme.of(ctx).platform,
                                          fontSize: 10.5,
                                          color: tokens.inkTertiary,
                                        ),
                                      ),
                                    if (skill.isBuiltin &&
                                        skill.officialUpdated)
                                      YggPill(
                                        key: Key(
                                          'agent-skill-badge-updated-${skill.id}',
                                        ),
                                        compact: true,
                                        label:
                                            l10n.agentExtOfficialUpdatedBadge,
                                        foreground: tokens.semanticWarning,
                                        background: tokens.semanticWarningSoft,
                                      )
                                    else if (skill.isBuiltin &&
                                        skill.overrideActive)
                                      YggPill(
                                        key: Key(
                                          'agent-skill-badge-overridden-${skill.id}',
                                        ),
                                        compact: true,
                                        label: l10n.agentExtOverriddenBadge,
                                        foreground: tokens.inkPrimary,
                                        background: tokens.accentPrimarySoft,
                                      ),
                                  ],
                                ),
                                if (skillSummary.trim().isNotEmpty) ...<Widget>[
                                  const SizedBox(height: 3),
                                  Text(
                                    skillSummary,
                                    style: Theme.of(ctx).textTheme.labelSmall
                                        ?.copyWith(
                                          color: tokens.inkSecondary,
                                          height: 1.4,
                                        ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                          const SizedBox(width: 8),
                          Icon(
                            YggIcons.chevronRight,
                            size: 14,
                            color: tokens.inkTertiary,
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              );
            },
          ),
      ],
    );
  }
}

class _NewSkillDialog extends StatefulWidget {
  const _NewSkillDialog();

  @override
  State<_NewSkillDialog> createState() => _NewSkillDialogState();
}

class _NewSkillDialogState extends State<_NewSkillDialog> {
  final TextEditingController _idCtrl = TextEditingController();
  final TextEditingController _nameCtrl = TextEditingController();
  final TextEditingController _summaryCtrl = TextEditingController();
  final ScrollController _contentScrollCtrl = ScrollController();

  @override
  void dispose() {
    _idCtrl.dispose();
    _nameCtrl.dispose();
    _summaryCtrl.dispose();
    _contentScrollCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    return AlertDialog(
      title: Text(l10n.agentExtNewSkillTitle),
      content: Scrollbar(
        controller: _contentScrollCtrl,
        child: ScrollConfiguration(
          behavior: ScrollConfiguration.of(context).copyWith(scrollbars: false),
          child: SingleChildScrollView(
            controller: _contentScrollCtrl,
            primary: false,
            child: SizedBox(
              width: 380,
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  TextField(
                    key: const Key('agent-ext-new-skill-id'),
                    controller: _idCtrl,
                    autofocus: true,
                    decoration: InputDecoration(
                      labelText: l10n.agentExtSkillIdLabel,
                      hintText: l10n.agentExtSkillIdHint,
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    key: const Key('agent-ext-new-skill-name'),
                    controller: _nameCtrl,
                    decoration: InputDecoration(
                      labelText: l10n.agentExtSkillNameLabel,
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    key: const Key('agent-ext-new-skill-summary'),
                    controller: _summaryCtrl,
                    maxLines: 2,
                    decoration: InputDecoration(
                      labelText: l10n.agentExtSkillSummaryLabel,
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
      actions: <Widget>[
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: Text(l10n.commonCancel),
        ),
        FilledButton(
          key: const Key('agent-ext-new-skill-confirm'),
          onPressed: () => Navigator.of(context).pop((
            id: _idCtrl.text.trim(),
            name: _nameCtrl.text.trim(),
            summary: _summaryCtrl.text.trim(),
          )),
          child: Text(l10n.commonConfirm),
        ),
      ],
    );
  }
}
