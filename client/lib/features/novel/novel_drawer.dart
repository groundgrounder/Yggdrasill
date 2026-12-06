import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../models/novel_models.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';

/// 章节树与 What-If 平行番外侧边目录（移动端 Drawer / 宽屏左侧常驻栏共用）。
class NovelChapterDrawerContent extends StatelessWidget {
  const NovelChapterDrawerContent({
    super.key,
    required this.workspace,
    required this.activeChapterId,
    required this.onSelectChapter,
    required this.onCreateChapter,
    required this.onRenameChapter,
    required this.onMoveChapter,
    required this.onChangeStatus,
    required this.onDeleteChapter,
    required this.onCreateBranch,
    required this.onEditBranch,
    required this.onDeleteBranch,
    required this.onOpenBookMeta,
    required this.onOpenPlayAdapt,
  });

  final NovelWorkspaceModel workspace;
  final String? activeChapterId;
  final ValueChanged<String> onSelectChapter;
  final ValueChanged<String> onCreateChapter;
  final ValueChanged<NovelChapterMetaModel> onRenameChapter;
  final void Function(NovelChapterMetaModel chapter, int delta) onMoveChapter;
  final void Function(NovelChapterMetaModel chapter, String status)
  onChangeStatus;
  final ValueChanged<NovelChapterMetaModel> onDeleteChapter;
  final VoidCallback onCreateBranch;
  final ValueChanged<NovelWhatIfBranchModel> onEditBranch;
  final ValueChanged<NovelWhatIfBranchModel> onDeleteBranch;
  final VoidCallback onOpenBookMeta;
  final VoidCallback onOpenPlayAdapt;

  String _statusLabel(AppLocalizations l10n, String status) {
    switch (status) {
      case 'polishing':
        return l10n.novelStatusPolishing;
      case 'final':
        return l10n.novelStatusFinal;
      default:
        return l10n.novelStatusDraft;
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final mainChapters = workspace.chaptersForBranch('main');

    return Container(
      key: const Key('novel-chapter-drawer'),
      color: tokens.canvas,
      child: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Padding(
              padding: const EdgeInsets.fromLTRB(
                YggSpacing.md,
                YggSpacing.md,
                YggSpacing.sm,
                YggSpacing.sm,
              ),
              child: Row(
                children: <Widget>[
                  Icon(
                    Icons.auto_stories_outlined,
                    size: 20,
                    color: tokens.accentForest,
                  ),
                  const SizedBox(width: YggSpacing.sm),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Text(
                          workspace.bookTitle,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        Text(
                          l10n.libraryNovelChapterBadge(
                            workspace.chapters.length,
                          ),
                          style: Theme.of(context).textTheme.labelSmall,
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    key: const Key('novel-book-meta-button'),
                    tooltip: l10n.novelDrawerHeaderBookMeta,
                    onPressed: onOpenBookMeta,
                    icon: const Icon(Icons.edit_note_rounded, size: 20),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(
                YggSpacing.md,
                0,
                YggSpacing.md,
                YggSpacing.sm,
              ),
              child: OutlinedButton.icon(
                key: const Key('novel-drawer-adapt-play-button'),
                onPressed: onOpenPlayAdapt,
                icon: const Icon(Icons.history_edu_outlined, size: 17),
                label: Text(l10n.novelDrawerAdaptFromPlay),
              ),
            ),
            Divider(height: 1, color: tokens.borderSubtle),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.symmetric(
                  horizontal: YggSpacing.sm + 4,
                  vertical: YggSpacing.sm,
                ),
                children: <Widget>[
                  _DrawerSectionHeader(
                    title: l10n.novelDrawerMainSection,
                    actionKey: const Key('novel-new-main-chapter-button'),
                    actionLabel: l10n.novelDrawerNewChapter,
                    onAction: () => onCreateChapter('main'),
                  ),
                  if (mainChapters.isEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: YggSpacing.sm,
                        vertical: YggSpacing.sm,
                      ),
                      child: Text(
                        l10n.novelDrawerEmptyBranch,
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    )
                  else
                    for (var i = 0; i < mainChapters.length; i++)
                      _ChapterTreeTile(
                        chapter: mainChapters[i],
                        selected: mainChapters[i].id == activeChapterId,
                        canMoveUp: i > 0,
                        canMoveDown: i < mainChapters.length - 1,
                        statusLabel: _statusLabel(l10n, mainChapters[i].status),
                        onTap: () => onSelectChapter(mainChapters[i].id),
                        onRename: () => onRenameChapter(mainChapters[i]),
                        onMoveUp: () => onMoveChapter(mainChapters[i], -1),
                        onMoveDown: () => onMoveChapter(mainChapters[i], 1),
                        onChangeStatus: (String s) =>
                            onChangeStatus(mainChapters[i], s),
                        onDelete: () => onDeleteChapter(mainChapters[i]),
                      ),
                  const SizedBox(height: YggSpacing.md),
                  _DrawerSectionHeader(
                    title: l10n.novelDrawerWhatIfSection,
                    accentAmber: true,
                    actionKey: const Key('novel-new-branch-button'),
                    actionLabel: l10n.novelDrawerNewBranch,
                    onAction: onCreateBranch,
                  ),
                  if (workspace.branches.isEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: YggSpacing.sm,
                        vertical: YggSpacing.sm,
                      ),
                      child: Text(
                        l10n.novelDrawerEmptyWhatIf,
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    )
                  else
                    for (final branch in workspace.branches) ...<Widget>[
                      _WhatIfBranchHeader(
                        branch: branch,
                        onAddChapter: () => onCreateChapter(branch.id),
                        onEditBranch: () => onEditBranch(branch),
                        onDeleteBranch: () => onDeleteBranch(branch),
                      ),
                      for (
                        var i = 0;
                        i < workspace.chaptersForBranch(branch.id).length;
                        i++
                      )
                        Builder(
                          builder: (BuildContext ctx) {
                            final list = workspace.chaptersForBranch(branch.id);
                            final ch = list[i];
                            return _ChapterTreeTile(
                              chapter: ch,
                              selected: ch.id == activeChapterId,
                              canMoveUp: i > 0,
                              canMoveDown: i < list.length - 1,
                              statusLabel: _statusLabel(l10n, ch.status),
                              isWhatIf: true,
                              onTap: () => onSelectChapter(ch.id),
                              onRename: () => onRenameChapter(ch),
                              onMoveUp: () => onMoveChapter(ch, -1),
                              onMoveDown: () => onMoveChapter(ch, 1),
                              onChangeStatus: (String s) =>
                                  onChangeStatus(ch, s),
                              onDelete: () => onDeleteChapter(ch),
                            );
                          },
                        ),
                      const SizedBox(height: YggSpacing.sm),
                    ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _DrawerSectionHeader extends StatelessWidget {
  const _DrawerSectionHeader({
    required this.title,
    required this.actionKey,
    required this.actionLabel,
    required this.onAction,
    this.accentAmber = false,
  });

  final String title;
  final Key actionKey;
  final String actionLabel;
  final VoidCallback onAction;
  final bool accentAmber;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final color = accentAmber ? tokens.accentAmber : tokens.accentForest;
    return Padding(
      padding: const EdgeInsets.only(bottom: 4),
      child: Row(
        children: <Widget>[
          Expanded(
            child: Text(
              title,
              style: Theme.of(
                context,
              ).textTheme.labelLarge?.copyWith(color: color),
            ),
          ),
          TextButton.icon(
            key: actionKey,
            style: TextButton.styleFrom(
              foregroundColor: color,
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              minimumSize: Size.zero,
              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
            ),
            onPressed: onAction,
            icon: const Icon(Icons.add_rounded, size: 16),
            label: Text(actionLabel),
          ),
        ],
      ),
    );
  }
}

class _WhatIfBranchHeader extends StatelessWidget {
  const _WhatIfBranchHeader({
    required this.branch,
    required this.onAddChapter,
    required this.onEditBranch,
    required this.onDeleteBranch,
  });

  final NovelWhatIfBranchModel branch;
  final VoidCallback onAddChapter;
  final VoidCallback onEditBranch;
  final VoidCallback onDeleteBranch;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    return Container(
      margin: const EdgeInsets.only(top: 6, bottom: 4),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
      decoration: BoxDecoration(
        color: tokens.accentAmberSoft,
        borderRadius: BorderRadius.circular(YggRadii.md),
        border: Border.all(color: tokens.accentAmber.withValues(alpha: 0.35)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(Icons.alt_route_rounded, size: 15, color: tokens.accentAmber),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  branch.title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(
                    context,
                  ).textTheme.titleSmall?.copyWith(color: tokens.inkPrimary),
                ),
              ),
              IconButton(
                key: Key('branch-add-chapter-${branch.id}'),
                tooltip: l10n.novelDrawerNewChapter,
                constraints: const BoxConstraints(minWidth: 28, minHeight: 28),
                padding: EdgeInsets.zero,
                iconSize: 16,
                onPressed: onAddChapter,
                icon: Icon(Icons.add_rounded, color: tokens.accentAmber),
              ),
              PopupMenuButton<String>(
                padding: EdgeInsets.zero,
                constraints: const BoxConstraints(minWidth: 28, minHeight: 28),
                iconSize: 16,
                onSelected: (String action) {
                  if (action == 'edit') onEditBranch();
                  if (action == 'delete') onDeleteBranch();
                },
                itemBuilder: (BuildContext ctx) => <PopupMenuEntry<String>>[
                  PopupMenuItem<String>(
                    value: 'edit',
                    child: Text(l10n.novelDialogEditBranchTitle),
                  ),
                  PopupMenuItem<String>(
                    value: 'delete',
                    child: Text(
                      l10n.novelMenuDelete,
                      style: TextStyle(color: tokens.semanticError),
                    ),
                  ),
                ],
              ),
            ],
          ),
          if (branch.premise.isNotEmpty) ...<Widget>[
            const SizedBox(height: 3),
            Text(
              branch.premise,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.labelSmall,
            ),
          ],
        ],
      ),
    );
  }
}

class _ChapterTreeTile extends StatelessWidget {
  const _ChapterTreeTile({
    required this.chapter,
    required this.selected,
    required this.canMoveUp,
    required this.canMoveDown,
    required this.statusLabel,
    required this.onTap,
    required this.onRename,
    required this.onMoveUp,
    required this.onMoveDown,
    required this.onChangeStatus,
    required this.onDelete,
    this.isWhatIf = false,
  });

  final NovelChapterMetaModel chapter;
  final bool selected;
  final bool canMoveUp;
  final bool canMoveDown;
  final String statusLabel;
  final bool isWhatIf;
  final VoidCallback onTap;
  final VoidCallback onRename;
  final VoidCallback onMoveUp;
  final VoidCallback onMoveDown;
  final ValueChanged<String> onChangeStatus;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final accent = isWhatIf ? tokens.accentAmber : tokens.accentForest;

    return Padding(
      padding: EdgeInsets.only(left: isWhatIf ? 10 : 0, bottom: 4),
      child: Material(
        color: selected ? tokens.surfaceElevated : Colors.transparent,
        borderRadius: BorderRadius.circular(YggRadii.md),
        child: InkWell(
          key: Key('novel-chapter-tile-${chapter.id}'),
          onTap: onTap,
          borderRadius: BorderRadius.circular(YggRadii.md),
          child: Container(
            padding: const EdgeInsets.fromLTRB(10, 8, 4, 8),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(YggRadii.md),
              border: Border.all(
                color: selected
                    ? accent.withValues(alpha: 0.45)
                    : Colors.transparent,
              ),
            ),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        chapter.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                          fontWeight: selected
                              ? FontWeight.w600
                              : FontWeight.w400,
                        ),
                      ),
                      const SizedBox(height: 3),
                      Wrap(
                        spacing: 6,
                        runSpacing: 2,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: <Widget>[
                          YggPill(
                            label: statusLabel,
                            foreground: chapter.status == 'final'
                                ? tokens.accentForest
                                : tokens.inkSecondary,
                            background: chapter.status == 'final'
                                ? tokens.accentForestSoft
                                : tokens.surfaceSubtle,
                            borderColor: tokens.borderSubtle,
                          ),
                          Text(
                            l10n.novelWordCount(chapter.wordCount),
                            style: Theme.of(context).textTheme.labelSmall,
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
                PopupMenuButton<String>(
                  padding: EdgeInsets.zero,
                  constraints: const BoxConstraints(
                    minWidth: 28,
                    minHeight: 28,
                  ),
                  iconSize: 16,
                  onSelected: (String action) {
                    switch (action) {
                      case 'rename':
                        onRename();
                        break;
                      case 'up':
                        onMoveUp();
                        break;
                      case 'down':
                        onMoveDown();
                        break;
                      case 'status_draft':
                        onChangeStatus('draft');
                        break;
                      case 'status_polishing':
                        onChangeStatus('polishing');
                        break;
                      case 'status_final':
                        onChangeStatus('final');
                        break;
                      case 'delete':
                        onDelete();
                        break;
                    }
                  },
                  itemBuilder: (BuildContext ctx) => <PopupMenuEntry<String>>[
                    PopupMenuItem<String>(
                      value: 'rename',
                      child: Text(l10n.novelMenuRename),
                    ),
                    if (canMoveUp)
                      PopupMenuItem<String>(
                        value: 'up',
                        child: Text(l10n.novelMenuMoveUp),
                      ),
                    if (canMoveDown)
                      PopupMenuItem<String>(
                        value: 'down',
                        child: Text(l10n.novelMenuMoveDown),
                      ),
                    const PopupMenuDivider(),
                    PopupMenuItem<String>(
                      value: 'status_draft',
                      child: Text(l10n.novelStatusDraft),
                    ),
                    PopupMenuItem<String>(
                      value: 'status_polishing',
                      child: Text(l10n.novelStatusPolishing),
                    ),
                    PopupMenuItem<String>(
                      value: 'status_final',
                      child: Text(l10n.novelStatusFinal),
                    ),
                    const PopupMenuDivider(),
                    PopupMenuItem<String>(
                      value: 'delete',
                      child: Text(
                        l10n.novelMenuDelete,
                        style: TextStyle(color: tokens.semanticError),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
