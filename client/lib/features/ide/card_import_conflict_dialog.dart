import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';

/// 用户在冲突预检弹窗中选定的角色卡导入动作。
enum CardImportActionMode { newWork, mergeSkip, mergeRename, overwrite }

/// 预检返回的分组条目清单（待导入项或同名冲突项）。
@immutable
class CardImportGroupList {
  const CardImportGroupList({
    this.roles = const <String>[],
    this.entries = const <String>[],
    this.settings = const <String>[],
    this.presets = const <String>[],
    this.totalOverride,
  });

  factory CardImportGroupList.fromJson(Object? raw) {
    if (raw is! Map) return const CardImportGroupList();
    List<String> asList(Object? value) {
      if (value is! List) return const <String>[];
      return value
          .map((item) => item?.toString().trim() ?? '')
          .where((s) => s.isNotEmpty)
          .toList(growable: false);
    }

    final counts = raw['counts'];
    final total = raw['total'] is num
        ? (raw['total'] as num).toInt()
        : (counts is Map && counts['total'] is num
              ? (counts['total'] as num).toInt()
              : null);
    return CardImportGroupList(
      roles: asList(raw['roles']),
      entries: asList(raw['entries']),
      settings: asList(raw['settings']),
      presets: asList(raw['presets']),
      totalOverride: total,
    );
  }

  final List<String> roles;
  final List<String> entries;
  final List<String> settings;
  final List<String> presets;
  final int? totalOverride;

  int get total =>
      totalOverride ??
      (roles.length + entries.length + settings.length + presets.length);

  bool get isEmpty => total == 0;
}

/// `workspacePreviewCardImport` 返回的结构化冲突预检结果。
@immutable
class CardImportPreview {
  const CardImportPreview({
    required this.cardTitle,
    required this.cardForm,
    required this.isEmptyTarget,
    required this.saveCount,
    required this.hasProgressSave,
    required this.incoming,
    required this.conflicts,
  });

  factory CardImportPreview.fromJson(Map<String, dynamic> map) {
    final title = (map['cardTitle']?.toString() ?? '').trim();
    return CardImportPreview(
      cardTitle: title,
      cardForm: (map['cardForm']?.toString() ?? 'single_character').trim(),
      isEmptyTarget: map['isEmptyTarget'] == true,
      saveCount: (map['saveCount'] as num?)?.toInt() ?? 0,
      hasProgressSave: map['hasProgressSave'] == true,
      incoming: CardImportGroupList.fromJson(map['incoming']),
      conflicts: CardImportGroupList.fromJson(map['conflicts']),
    );
  }

  final String cardTitle;
  final String cardForm;
  final bool isEmptyTarget;
  final int saveCount;
  final bool hasProgressSave;
  final CardImportGroupList incoming;
  final CardImportGroupList conflicts;
}

enum _PrimaryImportChoice { newWork, merge, overwrite }

enum _MergeConflictStrategy { skip, rename }

/// 非空或已有存档作品导入角色卡时的单层冲突预检确认弹窗。
class CardImportConflictDialog extends StatefulWidget {
  const CardImportConflictDialog({super.key, required this.preview});

  final CardImportPreview preview;

  static Future<CardImportActionMode?> show(
    BuildContext context, {
    required CardImportPreview preview,
  }) {
    return showDialog<CardImportActionMode>(
      context: context,
      barrierDismissible: true,
      builder: (_) => CardImportConflictDialog(preview: preview),
    );
  }

  @override
  State<CardImportConflictDialog> createState() =>
      _CardImportConflictDialogState();
}

class _CardImportConflictDialogState extends State<CardImportConflictDialog> {
  _PrimaryImportChoice _choice = _PrimaryImportChoice.merge;
  _MergeConflictStrategy _strategy = _MergeConflictStrategy.skip;
  bool _conflictsExpanded = true;

  CardImportActionMode _resolvedAction() {
    return switch (_choice) {
      _PrimaryImportChoice.newWork => CardImportActionMode.newWork,
      _PrimaryImportChoice.merge =>
        _strategy == _MergeConflictStrategy.rename
            ? CardImportActionMode.mergeRename
            : CardImportActionMode.mergeSkip,
      _PrimaryImportChoice.overwrite => CardImportActionMode.overwrite,
    };
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final textTheme = Theme.of(context).textTheme;
    final preview = widget.preview;
    final hasConflicts = preview.conflicts.total > 0;
    final hasSaves = preview.saveCount > 0;
    final showNotice = hasConflicts || hasSaves;
    final isOverwrite = _choice == _PrimaryImportChoice.overwrite;

    final confirmLabel = switch (_choice) {
      _PrimaryImportChoice.newWork => l10n.cardImportConfirmNewWork,
      _PrimaryImportChoice.merge => l10n.cardImportConfirmMerge,
      _PrimaryImportChoice.overwrite => l10n.cardImportConfirmOverwrite,
    };

    return Dialog(
      key: const Key('card-import-conflict-dialog'),
      backgroundColor: tokens.surface,
      surfaceTintColor: Colors.transparent,
      insetPadding: const EdgeInsets.all(24),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(YggRadii.lg),
        side: BorderSide(color: tokens.borderSubtle),
      ),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 540, maxHeight: 700),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 18, 12, 12),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        Text(
                          l10n.cardImportDialogTitle,
                          style: textTheme.titleMedium?.copyWith(
                            color: tokens.inkPrimary,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          l10n.cardImportCardSubtitle(
                            preview.cardTitle.isNotEmpty
                                ? preview.cardTitle
                                : l10n.cardImportDialogTitle,
                          ),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: textTheme.bodySmall?.copyWith(
                            color: tokens.inkSecondary,
                          ),
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    icon: Icon(
                      YggIcons.close,
                      size: 16,
                      color: tokens.inkSecondary,
                    ),
                    tooltip: l10n.commonCancel,
                    onPressed: () => Navigator.of(context).pop(),
                  ),
                ],
              ),
            ),
            Divider(height: 1, color: tokens.borderSubtle),
            Flexible(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(20, 16, 20, 16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    if (showNotice) ...<Widget>[
                      _NoticeBanner(
                        hasConflicts: hasConflicts,
                        saveCount: preview.saveCount,
                        conflictCount: preview.conflicts.total,
                      ),
                      const SizedBox(height: 14),
                    ],
                    _IncomingSummarySection(incoming: preview.incoming),
                    if (hasConflicts) ...<Widget>[
                      const SizedBox(height: 12),
                      _ConflictsSection(
                        conflicts: preview.conflicts,
                        expanded: _conflictsExpanded,
                        onToggle: () => setState(
                          () => _conflictsExpanded = !_conflictsExpanded,
                        ),
                      ),
                    ],
                    const SizedBox(height: 16),
                    _ModeOptionCard(
                      key: const Key('card-import-mode-new-work'),
                      selected: _choice == _PrimaryImportChoice.newWork,
                      icon: YggIcons.plus,
                      title: l10n.cardImportModeNewWorkTitle,
                      description: l10n.cardImportModeNewWorkDesc,
                      onTap: () =>
                          setState(() => _choice = _PrimaryImportChoice.newWork),
                    ),
                    const SizedBox(height: 8),
                    _ModeOptionCard(
                      key: const Key('card-import-mode-merge'),
                      selected: _choice == _PrimaryImportChoice.merge,
                      icon: YggIcons.migrate,
                      title: l10n.cardImportModeMergeTitle,
                      description: l10n.cardImportModeMergeDesc,
                      onTap: () =>
                          setState(() => _choice = _PrimaryImportChoice.merge),
                      trailingContent:
                          _choice == _PrimaryImportChoice.merge && hasConflicts
                          ? Padding(
                              padding: const EdgeInsets.only(top: 10),
                              child: YggSegmentedControl<_MergeConflictStrategy>(
                                value: _strategy,
                                onChanged: (next) =>
                                    setState(() => _strategy = next),
                                options: <YggSegmentedOption<_MergeConflictStrategy>>[
                                  YggSegmentedOption<_MergeConflictStrategy>(
                                    value: _MergeConflictStrategy.skip,
                                    label: l10n.cardImportConflictSkip,
                                    itemKey: const Key(
                                      'card-import-conflict-skip',
                                    ),
                                  ),
                                  YggSegmentedOption<_MergeConflictStrategy>(
                                    value: _MergeConflictStrategy.rename,
                                    label: l10n.cardImportConflictRename,
                                    itemKey: const Key(
                                      'card-import-conflict-rename',
                                    ),
                                  ),
                                ],
                              ),
                            )
                          : null,
                    ),
                    const SizedBox(height: 8),
                    _ModeOptionCard(
                      key: const Key('card-import-mode-overwrite'),
                      selected: isOverwrite,
                      icon: YggIcons.warning,
                      title: l10n.cardImportModeOverwriteTitle,
                      description: l10n.cardImportModeOverwriteDesc,
                      destructive: true,
                      onTap: () => setState(
                        () => _choice = _PrimaryImportChoice.overwrite,
                      ),
                    ),
                  ],
                ),
              ),
            ),
            Divider(height: 1, color: tokens.borderSubtle),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 12, 20, 14),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: <Widget>[
                  OutlinedButton(
                    onPressed: () => Navigator.of(context).pop(),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: tokens.inkSecondary,
                      side: BorderSide(color: tokens.borderSubtle),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(tokens.radiusSm),
                      ),
                    ),
                    child: Text(l10n.commonCancel),
                  ),
                  const SizedBox(width: 8),
                  FilledButton(
                    key: const Key('card-import-confirm-btn'),
                    onPressed: () =>
                        Navigator.of(context).pop(_resolvedAction()),
                    style: FilledButton.styleFrom(
                      backgroundColor: isOverwrite
                          ? tokens.semanticError
                          : tokens.accentPrimary,
                      foregroundColor: tokens.surface,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(tokens.radiusSm),
                      ),
                    ),
                    child: Text(confirmLabel),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _NoticeBanner extends StatelessWidget {
  const _NoticeBanner({
    required this.hasConflicts,
    required this.saveCount,
    required this.conflictCount,
  });

  final bool hasConflicts;
  final int saveCount;
  final int conflictCount;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final text = hasConflicts && saveCount > 0
        ? l10n.cardImportNoticeBoth(saveCount, conflictCount)
        : saveCount > 0
        ? l10n.cardImportNoticeSaves(saveCount)
        : l10n.cardImportNoticeConflicts(conflictCount);
    final accent = hasConflicts ? tokens.semanticWarning : tokens.semanticInfo;
    final softBg = hasConflicts
        ? tokens.semanticWarningSoft
        : tokens.semanticInfoSoft;
    final icon = hasConflicts ? YggIcons.warning : YggIcons.info;

    return Container(
      key: const Key('card-import-notice-banner'),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: softBg,
        borderRadius: BorderRadius.circular(tokens.radiusSm),
        border: Border.all(color: accent.withValues(alpha: 0.35)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Icon(icon, size: 15, color: accent),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              text,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: tokens.inkPrimary,
                height: 1.4,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _IncomingSummarySection extends StatelessWidget {
  const _IncomingSummarySection({required this.incoming});

  final CardImportGroupList incoming;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final badges = <String>[
      if (incoming.roles.isNotEmpty)
        l10n.cardImportCountRoles(incoming.roles.length),
      if (incoming.entries.isNotEmpty)
        l10n.cardImportCountEntries(incoming.entries.length),
      if (incoming.settings.isNotEmpty)
        l10n.cardImportCountSettings(incoming.settings.length),
      if (incoming.presets.isNotEmpty)
        l10n.cardImportCountPresets(incoming.presets.length),
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Text(
          l10n.cardImportIncomingSection,
          style: Theme.of(context).textTheme.labelMedium?.copyWith(
            color: tokens.inkSecondary,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 8),
        if (badges.isEmpty)
          Text(
            l10n.cardImportEmptyIncoming,
            style: Theme.of(context).textTheme.bodySmall?.copyWith(
              color: tokens.inkTertiary,
            ),
          )
        else
          Wrap(
            spacing: 8,
            runSpacing: 6,
            children: badges
                .map(
                  (label) => Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 9,
                      vertical: 4,
                    ),
                    decoration: BoxDecoration(
                      color: tokens.tagBackground,
                      borderRadius: BorderRadius.circular(tokens.radiusTag),
                      border: Border.all(color: tokens.borderSubtle),
                    ),
                    child: Text(
                      label,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        color: tokens.inkPrimary,
                      ),
                    ),
                  ),
                )
                .toList(growable: false),
          ),
      ],
    );
  }
}

class _ConflictsSection extends StatelessWidget {
  const _ConflictsSection({
    required this.conflicts,
    required this.expanded,
    required this.onToggle,
  });

  final CardImportGroupList conflicts;
  final bool expanded;
  final VoidCallback onToggle;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final groups = <(String, List<String>)>[
      if (conflicts.roles.isNotEmpty)
        (l10n.cardImportGroupRoles, conflicts.roles),
      if (conflicts.entries.isNotEmpty)
        (l10n.cardImportGroupEntries, conflicts.entries),
      if (conflicts.settings.isNotEmpty)
        (l10n.cardImportGroupSettings, conflicts.settings),
      if (conflicts.presets.isNotEmpty)
        (l10n.cardImportGroupPresets, conflicts.presets),
    ];

    return Container(
      decoration: BoxDecoration(
        color: tokens.surfaceSubtle,
        borderRadius: BorderRadius.circular(tokens.radiusSm),
        border: Border.all(color: tokens.borderSubtle),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          InkWell(
            borderRadius: BorderRadius.circular(tokens.radiusSm),
            onTap: onToggle,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              child: Row(
                children: <Widget>[
                  Icon(
                    expanded ? YggIcons.chevronDown : YggIcons.chevronRight,
                    size: 14,
                    color: tokens.inkSecondary,
                  ),
                  const SizedBox(width: 6),
                  Text(
                    l10n.cardImportConflictsSection(conflicts.total),
                    style: Theme.of(context).textTheme.labelMedium?.copyWith(
                      color: tokens.inkPrimary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (expanded) ...<Widget>[
            Divider(height: 1, color: tokens.borderSubtle),
            ConstrainedBox(
              constraints: const BoxConstraints(maxHeight: 148),
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(12, 8, 12, 10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: groups
                      .map(
                        (group) => Padding(
                          padding: const EdgeInsets.only(bottom: 6),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              SizedBox(
                                width: 64,
                                child: Text(
                                  group.$1,
                                  style: Theme.of(context).textTheme.labelSmall
                                      ?.copyWith(
                                        color: tokens.inkTertiary,
                                        fontWeight: FontWeight.w600,
                                      ),
                                ),
                              ),
                              Expanded(
                                child: Wrap(
                                  spacing: 6,
                                  runSpacing: 4,
                                  children: group.$2
                                      .map(
                                        (name) => Container(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 6,
                                            vertical: 2,
                                          ),
                                          decoration: BoxDecoration(
                                            color: tokens.surface,
                                            borderRadius: BorderRadius.circular(
                                              tokens.radiusXs,
                                            ),
                                            border: Border.all(
                                              color: tokens.borderSubtle,
                                            ),
                                          ),
                                          child: Text(
                                            name,
                                            style: Theme.of(context)
                                                .textTheme
                                                .labelSmall
                                                ?.copyWith(
                                                  color: tokens.inkPrimary,
                                                ),
                                          ),
                                        ),
                                      )
                                      .toList(growable: false),
                                ),
                              ),
                            ],
                          ),
                        ),
                      )
                      .toList(growable: false),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _ModeOptionCard extends StatelessWidget {
  const _ModeOptionCard({
    super.key,
    required this.selected,
    required this.icon,
    required this.title,
    required this.description,
    required this.onTap,
    this.destructive = false,
    this.trailingContent,
  });

  final bool selected;
  final IconData icon;
  final String title;
  final String description;
  final VoidCallback onTap;
  final bool destructive;
  final Widget? trailingContent;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final activeColor = destructive
        ? tokens.semanticError
        : tokens.accentPrimary;
    final borderColor = selected
        ? (destructive ? tokens.semanticError : tokens.borderStrong)
        : tokens.borderSubtle;
    final bgColor = selected
        ? (destructive ? tokens.semanticErrorSoft : tokens.surfaceSubtle)
        : tokens.surface;

    return Material(
      color: Colors.transparent,
      child: InkWell(
        borderRadius: BorderRadius.circular(tokens.radiusMd),
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 140),
          curve: Curves.easeOut,
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: bgColor,
            borderRadius: BorderRadius.circular(tokens.radiusMd),
            border: Border.all(
              color: borderColor,
              width: selected ? 1.2 : tokens.borderWidth,
            ),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Padding(
                padding: const EdgeInsets.only(top: 1),
                child: Icon(
                  selected ? YggIcons.success : icon,
                  size: 16,
                  color: selected ? activeColor : tokens.inkSecondary,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Text(
                      title,
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        fontSize: 13,
                        color: selected && destructive
                            ? tokens.semanticError
                            : tokens.inkPrimary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      description,
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: tokens.inkSecondary,
                        height: 1.35,
                      ),
                    ),
                    ?trailingContent,
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
