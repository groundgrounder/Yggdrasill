import 'dart:convert';

import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../models/play_models.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';

typedef GrowthActionCallback =
    Future<void> Function(
      GrowthInboxItemModel item,
      String action,
      String editsJson,
    );

/// 热生长收件箱审阅抽屉：逐条展示后台生长的新人物/地点/事件/状态变更，支持「接受 / 轻改 / 丢弃」。
class GrowthInboxSheet extends StatefulWidget {
  const GrowthInboxSheet({
    super.key,
    required this.items,
    required this.onResolve,
    this.onAcceptAll,
    this.autoApproveGrowth,
    this.onAutoApproveChanged,
    this.asDialog = false,
  });

  final List<GrowthInboxItemModel> items;
  final GrowthActionCallback onResolve;
  final Future<void> Function()? onAcceptAll;
  final bool? autoApproveGrowth;
  final Future<void> Function(bool next)? onAutoApproveChanged;
  final bool asDialog;

  @override
  State<GrowthInboxSheet> createState() => _GrowthInboxSheetState();
}

class _GrowthInboxSheetState extends State<GrowthInboxSheet> {
  String? _busyItemId;
  bool _busyAutoApprove = false;
  String? _errorMessage;

  String _kindLabel(AppLocalizations l10n, String kind) {
    switch (kind) {
      case 'role':
        return l10n.growthKindRole;
      case 'location':
        return l10n.growthKindLocation;
      case 'faction':
        return l10n.growthKindFaction;
      case 'equipment':
        return l10n.growthKindEquipment;
      case 'state_change':
        return l10n.growthKindStateChange;
      default:
        return l10n.growthKindEvent;
    }
  }

  String _statusLabel(AppLocalizations l10n, String status) {
    switch (status) {
      case 'accepted':
        return l10n.growthStatusAccepted;
      case 'edited':
        return l10n.growthStatusEdited;
      case 'discarded':
        return l10n.growthStatusDiscarded;
      default:
        return l10n.growthStatusPending;
    }
  }

  Future<void> _handleAction(
    GrowthInboxItemModel item,
    String action, {
    String editsJson = '',
  }) async {
    if (_busyItemId != null) return;
    setState(() {
      _busyItemId = item.id;
      _errorMessage = null;
    });
    try {
      await widget.onResolve(item, action, editsJson);
    } catch (err) {
      if (mounted) {
        setState(() => _errorMessage = err.toString());
      }
    } finally {
      if (mounted) {
        setState(() => _busyItemId = null);
      }
    }
  }

  Future<void> _handleAcceptAll() async {
    if (_busyItemId != null) return;
    setState(() {
      _busyItemId = '*';
      _errorMessage = null;
    });
    try {
      final cb = widget.onAcceptAll;
      if (cb != null) {
        await cb();
      } else {
        final fallback = widget.items.firstWhere(
          (GrowthInboxItemModel i) => i.isPending,
        );
        await widget.onResolve(fallback, 'accept_all', '');
      }
    } catch (err) {
      if (mounted) {
        setState(() => _errorMessage = err.toString());
      }
    } finally {
      if (mounted) {
        setState(() => _busyItemId = null);
      }
    }
  }

  Future<void> _handleAutoApproveChanged(bool next) async {
    final cb = widget.onAutoApproveChanged;
    if (cb == null || _busyAutoApprove) return;
    setState(() {
      _busyAutoApprove = true;
      _errorMessage = null;
    });
    try {
      await cb(next);
    } catch (err) {
      if (mounted) {
        setState(() => _errorMessage = err.toString());
      }
    } finally {
      if (mounted) {
        setState(() => _busyAutoApprove = false);
      }
    }
  }

  Future<void> _openEditDialog(GrowthInboxItemModel item) async {
    final editsJson = await showDialog<String>(
      context: context,
      builder: (_) => _GrowthLightEditDialog(item: item),
    );
    if (editsJson != null) {
      await _handleAction(item, 'edit', editsJson: editsJson);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final pendingCount = widget.items.where((i) => i.isPending).length;
    final ordered = <GrowthInboxItemModel>[
      ...widget.items.where((i) => i.isPending),
      ...widget.items.where((i) => !i.isPending).toList().reversed,
    ];

    final content = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        if (!widget.asDialog)
          Center(
            child: Container(
              width: 36,
              height: 4,
              margin: const EdgeInsets.only(bottom: YggSpacing.sm + 4),
              decoration: BoxDecoration(
                color: tokens.borderStrong,
                borderRadius: BorderRadius.circular(YggRadii.pill),
              ),
            ),
          ),
        Row(
          children: <Widget>[
            Expanded(
              child: Row(
                children: <Widget>[
                  Flexible(
                    child: Text(
                      l10n.growthSheetTitle,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                  ),
                  const SizedBox(width: YggSpacing.sm),
                  YggPill(
                    label: l10n.growthPendingCountLabel(pendingCount),
                    foreground: pendingCount > 0
                        ? tokens.semanticWarning
                        : tokens.inkSecondary,
                    background: pendingCount > 0
                        ? tokens.semanticWarningSoft
                        : tokens.surfaceSubtle,
                  ),
                ],
              ),
            ),
            if (pendingCount > 0) ...<Widget>[
              TextButton.icon(
                key: const Key('growth-accept-all-button'),
                onPressed: _busyItemId != null ? null : _handleAcceptAll,
                icon: const Icon(YggIcons.check, size: 15),
                label: Text(l10n.growthAcceptAllAction),
              ),
              const SizedBox(width: YggSpacing.xs),
            ],
            IconButton(
              onPressed: () => Navigator.of(context).pop(),
              icon: const Icon(YggIcons.close, size: 18),
            ),
          ],
        ),
        if (widget.autoApproveGrowth != null &&
            widget.onAutoApproveChanged != null) ...<Widget>[
          const SizedBox(height: YggSpacing.xs),
          Material(
            color: tokens.surfaceSubtle,
            clipBehavior: Clip.antiAlias,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(YggRadii.sm),
              side: BorderSide(color: tokens.borderSubtle),
            ),
            child: Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: YggSpacing.sm + 2,
                vertical: 2,
              ),
              child: SwitchListTile.adaptive(
                key: const Key('growth-auto-approve-switch'),
                contentPadding: EdgeInsets.zero,
                dense: true,
                visualDensity: VisualDensity.compact,
                title: Text(
                  l10n.growthAutoApproveSwitchLabel,
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: tokens.inkPrimary,
                    fontWeight: FontWeight.w500,
                  ),
                ),
                value: widget.autoApproveGrowth!,
                onChanged: _busyAutoApprove || _busyItemId != null
                    ? null
                    : _handleAutoApproveChanged,
              ),
            ),
          ),
        ],
        if (_errorMessage != null) ...<Widget>[
          const SizedBox(height: YggSpacing.sm),
          Container(
            padding: const EdgeInsets.all(YggSpacing.sm),
            decoration: BoxDecoration(
              color: tokens.semanticError.withValues(alpha: 0.1),
              borderRadius: BorderRadius.circular(YggRadii.sm),
            ),
            child: Text(
              _errorMessage!,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: tokens.semanticError,
              ),
            ),
          ),
        ],
        const SizedBox(height: YggSpacing.md),
        if (ordered.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: YggSpacing.xl),
            child: Text(
              l10n.growthSheetEmpty,
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.bodySmall,
            ),
          )
        else
          Flexible(
            child: ListView.separated(
              shrinkWrap: true,
              itemCount: ordered.length,
              separatorBuilder: (_, _) =>
                  const SizedBox(height: YggSpacing.sm + 4),
              itemBuilder: (BuildContext ctx, int index) {
                final item = ordered[index];
                final busy = _busyItemId == item.id || _busyItemId == '*';
                final accent = item.isPending
                    ? tokens.semanticWarning
                    : (item.status == 'discarded'
                          ? tokens.inkTertiary
                          : tokens.inkPrimary);
                return YggCard(
                  key: Key('growth-card-${item.id}'),
                  borderColor: item.isPending
                      ? tokens.semanticWarning.withValues(alpha: 0.45)
                      : tokens.borderSubtle,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Wrap(
                        spacing: YggSpacing.sm,
                        runSpacing: YggSpacing.xs,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: <Widget>[
                          YggPill(
                            label: _kindLabel(l10n, item.kind),
                            foreground: accent,
                            background: item.isPending
                                ? tokens.semanticWarningSoft
                                : tokens.surfaceSubtle,
                          ),
                          YggPill(
                            label: l10n.playFloorTag(item.floor),
                            foreground: tokens.inkSecondary,
                            background: tokens.surfaceSubtle,
                          ),
                          YggPill(
                            label: _statusLabel(l10n, item.status),
                            foreground: item.isPending
                                ? tokens.semanticWarning
                                : tokens.inkSecondary,
                            background: tokens.surfaceElevated,
                          ),
                        ],
                      ),
                      const SizedBox(height: YggSpacing.sm),
                      Text(
                        item.title,
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      if (item.summary.isNotEmpty) ...<Widget>[
                        const SizedBox(height: YggSpacing.xs),
                        Text(
                          item.summary,
                          style: Theme.of(context).textTheme.bodyMedium
                              ?.copyWith(color: tokens.inkSecondary),
                        ),
                      ],
                      if (item.status != 'discarded') ...<Widget>[
                        const SizedBox(height: YggSpacing.sm + 4),
                        Wrap(
                          spacing: YggSpacing.sm,
                          runSpacing: YggSpacing.sm,
                          children: <Widget>[
                            if (item.isPending)
                              FilledButton.icon(
                                key: Key('growth-accept-${item.id}'),
                                onPressed: busy
                                    ? null
                                    : () => _handleAction(item, 'accept'),
                                icon: const Icon(YggIcons.check, size: 15),
                                label: Text(l10n.growthActionAccept),
                              ),
                            OutlinedButton.icon(
                              key: Key('growth-edit-${item.id}'),
                              onPressed: busy
                                  ? null
                                  : () => _openEditDialog(item),
                              icon: const Icon(YggIcons.edit, size: 15),
                              label: Text(l10n.growthActionEdit),
                            ),
                            OutlinedButton.icon(
                              key: Key('growth-discard-${item.id}'),
                              onPressed: busy
                                  ? null
                                  : () => _handleAction(item, 'discard'),
                              style: OutlinedButton.styleFrom(
                                foregroundColor: tokens.semanticError,
                              ),
                              icon: const Icon(YggIcons.trash, size: 15),
                              label: Text(l10n.growthActionDiscard),
                            ),
                          ],
                        ),
                      ],
                    ],
                  ),
                );
              },
            ),
          ),
      ],
    );

    if (widget.asDialog) {
      return Dialog(
        key: const Key('growth-inbox-dialog'),
        backgroundColor: tokens.canvas,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(YggRadii.lg),
          side: BorderSide(color: tokens.borderSubtle),
        ),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 560, maxHeight: 600),
          child: Padding(
            padding: const EdgeInsets.all(YggSpacing.lg),
            child: content,
          ),
        ),
      );
    }

    return SafeArea(
      child: Container(
        constraints: BoxConstraints(
          maxHeight: MediaQuery.sizeOf(context).height * 0.82,
        ),
        padding: const EdgeInsets.fromLTRB(
          YggSpacing.md,
          YggSpacing.sm,
          YggSpacing.md,
          YggSpacing.md,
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

class _GrowthLightEditDialog extends StatefulWidget {
  const _GrowthLightEditDialog({required this.item});

  final GrowthInboxItemModel item;

  @override
  State<_GrowthLightEditDialog> createState() => _GrowthLightEditDialogState();
}

class _GrowthLightEditDialogState extends State<_GrowthLightEditDialog> {
  late final TextEditingController _titleCtrl;
  late final TextEditingController _summaryCtrl;
  late final Map<String, TextEditingController> _fieldCtrls;

  @override
  void initState() {
    super.initState();
    _titleCtrl = TextEditingController(text: widget.item.title);
    _summaryCtrl = TextEditingController(text: widget.item.summary);
    _fieldCtrls = <String, TextEditingController>{
      for (final entry in widget.item.editableFields.entries)
        entry.key: TextEditingController(text: entry.value?.toString() ?? ''),
    };
  }

  @override
  void dispose() {
    _titleCtrl.dispose();
    _summaryCtrl.dispose();
    for (final c in _fieldCtrls.values) {
      c.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    return AlertDialog(
      title: Text(l10n.growthEditDialogTitle),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            if (widget.item.kind != 'state_change') ...<Widget>[
              TextField(
                key: const Key('growth-edit-title-field'),
                controller: _titleCtrl,
                decoration: InputDecoration(
                  labelText: l10n.growthEditFieldTitle,
                  border: const OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: YggSpacing.md),
            ],
            TextField(
              key: const Key('growth-edit-summary-field'),
              controller: _summaryCtrl,
              maxLines: 3,
              decoration: InputDecoration(
                labelText: l10n.growthEditFieldSummary,
                border: const OutlineInputBorder(),
              ),
            ),
            for (final entry in _fieldCtrls.entries) ...<Widget>[
              const SizedBox(height: YggSpacing.sm + 4),
              TextField(
                controller: entry.value,
                decoration: InputDecoration(
                  labelText: entry.key,
                  border: const OutlineInputBorder(),
                ),
              ),
            ],
          ],
        ),
      ),
      actions: <Widget>[
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: Text(l10n.commonCancel),
        ),
        FilledButton(
          key: const Key('growth-edit-save-button'),
          onPressed: () {
            final editsMap = <String, Object?>{
              'title': _titleCtrl.text.trim(),
              'summary': _summaryCtrl.text.trim(),
              'fields': <String, Object?>{
                for (final entry in _fieldCtrls.entries)
                  entry.key: entry.value.text.trim(),
              },
            };
            Navigator.of(context).pop(jsonEncode(editsMap));
          },
          child: Text(l10n.commonSave),
        ),
      ],
    );
  }
}
