import 'package:flutter/material.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';

/// 单轮文件改动审阅与撤销卡片（用于对话流内联展示与历史改动面板复用）。
class AgentChangeReviewCard extends StatefulWidget {
  const AgentChangeReviewCard({
    super.key,
    required this.summary,
    required this.onRollback,
    this.onOpenFile,
    this.rollingBack = false,
    this.showPromptPreview = false,
    this.collapsible = true,
    this.initiallyExpanded = false,
  });

  final AgentTurnChangeSummary summary;
  final VoidCallback? onRollback;
  final ValueChanged<String>? onOpenFile;
  final bool rollingBack;
  final bool showPromptPreview;
  final bool collapsible;
  final bool initiallyExpanded;

  @override
  State<AgentChangeReviewCard> createState() => _AgentChangeReviewCardState();
}

class _AgentChangeReviewCardState extends State<AgentChangeReviewCard> {
  late bool _expanded;

  @override
  void initState() {
    super.initState();
    _expanded = widget.initiallyExpanded;
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final summary = widget.summary;
    final canToggle = widget.collapsible && summary.files.isNotEmpty;
    final showDetails =
        (!widget.collapsible || _expanded) && summary.files.isNotEmpty;
    final showTimestamp =
        widget.showPromptPreview && summary.createdAt.isNotEmpty;

    return Container(
      key: Key('agent-change-card-${summary.snapshotId}'),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: BoxDecoration(
        color: tokens.surface,
        borderRadius: BorderRadius.circular(YggRadii.md),
        border: Border.all(color: tokens.borderSubtle),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(
                child: InkWell(
                  key: Key('agent-change-toggle-${summary.snapshotId}'),
                  borderRadius: BorderRadius.circular(YggRadii.sm),
                  onTap: canToggle
                      ? () => setState(() => _expanded = !_expanded)
                      : null,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 2),
                    child: Row(
                      children: <Widget>[
                        if (canToggle) ...<Widget>[
                          Icon(
                            _expanded
                                ? YggIcons.chevronDown
                                : YggIcons.chevronRight,
                            size: 13.5,
                            color: tokens.inkTertiary,
                          ),
                          const SizedBox(width: 4),
                        ],
                        Icon(
                          YggIcons.diff,
                          size: 14,
                          color: tokens.inkSecondary,
                        ),
                        const SizedBox(width: 6),
                        Expanded(
                          child: Text(
                            widget.showPromptPreview &&
                                    summary.userPromptPreview.trim().isNotEmpty
                                ? summary.userPromptPreview.trim()
                                : l10n.agentChangesCardTitle,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: Theme.of(context).textTheme.titleSmall
                                ?.copyWith(
                                  fontSize: 12.5,
                                  fontWeight: FontWeight.w600,
                                  color: tokens.inkPrimary,
                                ),
                          ),
                        ),
                        const SizedBox(width: 6),
                        YggPill(
                          label: l10n.agentChangesCountBadge(
                            summary.files.length,
                          ),
                          foreground: tokens.inkSecondary,
                          background: tokens.surfaceSubtle,
                          compact: true,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 8),
              if (summary.rolledBack)
                YggPill(
                  key: Key('agent-rolled-back-badge-${summary.snapshotId}'),
                  label: l10n.agentRolledBackBadge,
                  foreground: tokens.inkTertiary,
                  background: tokens.surfaceSubtle,
                  compact: true,
                )
              else
                TextButton.icon(
                  key: Key('agent-rollback-btn-${summary.snapshotId}'),
                  style: TextButton.styleFrom(
                    foregroundColor: tokens.inkPrimary,
                    backgroundColor: tokens.surfaceSubtle,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 5,
                    ),
                    minimumSize: Size.zero,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(YggRadii.sm),
                    ),
                  ),
                  onPressed: widget.rollingBack ? null : widget.onRollback,
                  icon: widget.rollingBack
                      ? SizedBox(
                          width: 12,
                          height: 12,
                          child: CircularProgressIndicator(
                            strokeWidth: 1.6,
                            color: tokens.inkPrimary,
                          ),
                        )
                      : const Icon(YggIcons.undo, size: 13),
                  label: Text(
                    l10n.agentRollbackAction,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      fontSize: 11.5,
                      color: tokens.inkPrimary,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ),
            ],
          ),
          if (showDetails) ...<Widget>[
            const SizedBox(height: 6),
            Divider(height: 1, color: tokens.borderSubtle),
            const SizedBox(height: 6),
            for (final file in summary.files)
              _AgentFileChangeRow(
                file: file,
                onTap: widget.onOpenFile != null &&
                        file.kind != AgentFileChangeKind.deleted
                    ? () => widget.onOpenFile!(file.path)
                    : null,
              ),
            if (showTimestamp) ...<Widget>[
              const SizedBox(height: 4),
              Text(
                _formatShortTimestamp(summary.createdAt),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  fontSize: 10.5,
                  color: tokens.inkTertiary,
                ),
              ),
            ],
          ],
        ],
      ),
    );
  }

  String _formatShortTimestamp(String iso) {
    final cleaned = iso.replaceFirst('T', ' ').replaceFirst('Z', '');
    return cleaned.length > 16 ? cleaned.substring(0, 16) : cleaned;
  }
}

class _AgentFileChangeRow extends StatelessWidget {
  const _AgentFileChangeRow({
    required this.file,
    this.onTap,
  });

  final AgentFileChange file;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    final String kindLabel;
    final Color kindColor;
    final IconData kindIcon;
    switch (file.kind) {
      case AgentFileChangeKind.created:
        kindLabel = l10n.agentChangeKindCreated;
        kindColor = tokens.semanticSuccess;
        kindIcon = YggIcons.filePlus;
        break;
      case AgentFileChangeKind.deleted:
        kindLabel = l10n.agentChangeKindDeleted;
        kindColor = tokens.semanticError;
        kindIcon = YggIcons.fileMinus;
        break;
      case AgentFileChangeKind.modified:
        kindLabel = l10n.agentChangeKindModified;
        kindColor = tokens.semanticWarning;
        kindIcon = YggIcons.filePen;
        break;
    }

    final row = Padding(
      padding: const EdgeInsets.symmetric(vertical: 4, horizontal: 4),
      child: Row(
        children: <Widget>[
          Icon(kindIcon, size: 13, color: kindColor),
          const SizedBox(width: 6),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
            decoration: BoxDecoration(
              color: kindColor.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(4),
            ),
            child: Text(
              kindLabel,
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                fontSize: 10,
                color: kindColor,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          const SizedBox(width: 6),
          Expanded(
            child: Text(
              file.path,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: yggMonoTextStyle(
                base: Theme.of(context).textTheme.bodySmall,
                platform: Theme.of(context).platform,
                fontSize: 11.5,
                color: onTap != null ? tokens.inkPrimary : tokens.inkSecondary,
              ),
            ),
          ),
          const SizedBox(width: 6),
          Text(
            l10n.ideDiffStats(file.linesAdded, file.linesRemoved),
            style: yggMonoTextStyle(
              base: Theme.of(context).textTheme.labelSmall,
              platform: Theme.of(context).platform,
              fontSize: 10.5,
              color: tokens.inkTertiary,
            ),
          ),
        ],
      ),
    );

    if (onTap == null) return row;
    return Material(
      color: Colors.transparent,
      borderRadius: BorderRadius.circular(YggRadii.sm),
      child: InkWell(
        key: Key('agent-change-file-${file.path}'),
        borderRadius: BorderRadius.circular(YggRadii.sm),
        hoverColor: tokens.surfaceSubtle,
        onTap: onTap,
        child: row,
      ),
    );
  }
}

/// 历史轮次改动清单与回退面板（调用 `agentListTurnSnapshots` 与 `agentRollbackTurn`）。
class AgentHistorySheet extends StatefulWidget {
  const AgentHistorySheet({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.target,
    this.onOpenFile,
    this.onRolledBack,
    this.asDialog = false,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final AgentProjectTarget target;
  final ValueChanged<String>? onOpenFile;
  final ValueChanged<AgentRollbackResult>? onRolledBack;
  final bool asDialog;

  @override
  State<AgentHistorySheet> createState() => _AgentHistorySheetState();
}

class _AgentHistorySheetState extends State<AgentHistorySheet> {
  final ScrollController _listScrollCtrl = ScrollController();
  List<AgentTurnChangeSummary> _snapshots = const <AgentTurnChangeSummary>[];
  bool _loading = true;
  String? _error;
  String? _rollingSnapshotId;

  @override
  void initState() {
    super.initState();
    _load();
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
      final list = await widget.gateway.agentListTurnSnapshots(
        appDataDir: widget.appDataDir,
        target: widget.target,
      );
      if (!mounted) return;
      setState(() {
        _snapshots = list;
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

  Future<void> _confirmAndRollback(AgentTurnChangeSummary summary) async {
    final l10n = AppLocalizations.of(context)!;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        title: Text(l10n.agentRollbackConfirmTitle),
        content: Text(l10n.agentRollbackConfirmBody(summary.files.length)),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(l10n.commonCancel),
          ),
          FilledButton(
            key: const Key('agent-rollback-confirm-btn'),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(l10n.commonConfirm),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    setState(() => _rollingSnapshotId = summary.snapshotId);
    try {
      final res = await widget.gateway.agentRollbackTurn(
        appDataDir: widget.appDataDir,
        target: widget.target,
        snapshotId: summary.snapshotId,
      );
      if (!mounted) return;
      setState(() {
        _rollingSnapshotId = null;
        _snapshots = _snapshots
            .map(
              (s) => s.snapshotId == summary.snapshotId
                  ? AgentTurnChangeSummary(
                      snapshotId: s.snapshotId,
                      createdAt: s.createdAt,
                      userPromptPreview: s.userPromptPreview,
                      files: s.files,
                      rolledBack: true,
                    )
                  : s,
            )
            .toList();
      });
      widget.onRolledBack?.call(res);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            l10n.agentRollbackSuccessToast(res.restoredPaths.length),
          ),
        ),
      );
    } catch (err) {
      if (!mounted) return;
      setState(() => _rollingSnapshotId = null);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.ideToastOperationError(err.toString()))),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    final content = Column(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.fromLTRB(
            YggSpacing.md + 4,
            YggSpacing.sm + 4,
            YggSpacing.sm,
            YggSpacing.sm,
          ),
          child: Row(
            children: <Widget>[
              Icon(YggIcons.diff, size: 18, color: tokens.inkPrimary),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  l10n.agentHistorySheetTitle,
                  style: Theme.of(context).textTheme.titleMedium,
                ),
              ),
              YggChromeIconButton(
                icon: YggIcons.refresh,
                tooltip: l10n.commonRetry,
                onPressed: _load,
              ),
              const SizedBox(width: 2),
              YggChromeIconButton(
                icon: YggIcons.close,
                tooltip: l10n.wbTabMenuClose,
                onPressed: () => Navigator.of(context).pop(),
              ),
            ],
          ),
        ),
        Divider(height: 1, color: tokens.borderSubtle),
        Flexible(
          child: _loading
              ? Padding(
                  padding: const EdgeInsets.all(YggSpacing.xl),
                  child: Center(
                    child: CircularProgressIndicator(
                      color: tokens.accentPrimary,
                    ),
                  ),
                )
              : _error != null
              ? Padding(
                  padding: const EdgeInsets.all(YggSpacing.lg),
                  child: Text(
                    _error!,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: tokens.semanticError,
                    ),
                  ),
                )
              : _snapshots.isEmpty
              ? Padding(
                  padding: const EdgeInsets.all(YggSpacing.xl),
                  child: Text(
                    l10n.agentHistoryEmpty,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: tokens.inkSecondary,
                    ),
                    textAlign: TextAlign.center,
                  ),
                )
              : Scrollbar(
                  controller: _listScrollCtrl,
                  child: ScrollConfiguration(
                    behavior: ScrollConfiguration.of(
                      context,
                    ).copyWith(scrollbars: false),
                    child: ListView.separated(
                      controller: _listScrollCtrl,
                      primary: false,
                      padding: const EdgeInsets.all(YggSpacing.md),
                      itemCount: _snapshots.length,
                      separatorBuilder: (_, _) => const SizedBox(height: 10),
                      itemBuilder: (BuildContext ctx, int idx) {
                        final item = _snapshots[idx];
                        return AgentChangeReviewCard(
                          summary: item,
                          showPromptPreview: true,
                          collapsible: true,
                          initiallyExpanded: true,
                          rollingBack: _rollingSnapshotId == item.snapshotId,
                          onOpenFile: widget.onOpenFile != null
                              ? (String path) {
                                  Navigator.of(context).pop();
                                  widget.onOpenFile!(path);
                                }
                              : null,
                          onRollback: () => _confirmAndRollback(item),
                        );
                      },
                    ),
                  ),
                ),
        ),
      ],
    );

    if (widget.asDialog) {
      return Dialog(
        key: const Key('agent-history-sheet'),
        backgroundColor: tokens.canvas,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(YggRadii.lg),
          side: BorderSide(color: tokens.borderSubtle),
        ),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 560, maxHeight: 580),
          child: content,
        ),
      );
    }

    return SafeArea(
      child: Container(
        key: const Key('agent-history-sheet'),
        constraints: BoxConstraints(
          maxHeight: MediaQuery.sizeOf(context).height * 0.78,
        ),
        decoration: BoxDecoration(
          color: tokens.canvas,
          borderRadius: const BorderRadius.vertical(
            top: Radius.circular(YggRadii.lg),
          ),
          border: Border(top: BorderSide(color: tokens.borderSubtle)),
        ),
        child: content,
      ),
    );
  }
}
