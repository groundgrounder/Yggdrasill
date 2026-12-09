import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../models/novel_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';

/// 平权「故事线」与章节目录抽屉（移动端 Drawer / 宽屏左侧常驻栏共用）：
/// 所有故事线（含默认初始故事线与新建分支故事线）地位完全相等，无高低层级区分。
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
    this.onStartPlayFromChapter,
    this.embeddedInSidebar = false,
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
  final ValueChanged<NovelChapterMetaModel>? onStartPlayFromChapter;
  final bool embeddedInSidebar;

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

    final storylines = <_EqualStorylineEntry>[
      _EqualStorylineEntry(
        id: 'main',
        title: l10n.novelStorylineDefault,
        premise: '',
        addChapterKey: const Key('novel-new-main-chapter-button'),
        chapters: workspace.chaptersForBranch('main'),
      ),
      for (final br in workspace.branches)
        _EqualStorylineEntry(
          id: br.id,
          title: br.title,
          premise: br.premise,
          addChapterKey: Key('branch-add-chapter-${br.id}'),
          chapters: workspace.chaptersForBranch(br.id),
          customBranch: br,
        ),
    ];

    final activeBranchId = workspace.chapterById(activeChapterId)?.branchId;

    final column = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Padding(
          padding: EdgeInsets.fromLTRB(
            embeddedInSidebar ? 10 : YggSpacing.md,
            embeddedInSidebar ? 10 : YggSpacing.md,
            YggSpacing.sm,
            YggSpacing.sm,
          ),
          child: Row(
            children: <Widget>[
              if (!embeddedInSidebar) ...<Widget>[
                Icon(
                  YggIcons.novel,
                  size: 18,
                  color: tokens.inkPrimary,
                ),
                const SizedBox(width: YggSpacing.sm),
              ],
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      workspace.bookTitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: embeddedInSidebar
                          ? Theme.of(context).textTheme.titleSmall?.copyWith(
                              fontWeight: FontWeight.w600,
                              color: tokens.inkPrimary,
                            )
                          : Theme.of(context).textTheme.titleMedium,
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
              YggChromeIconButton(
                key: const Key('novel-book-meta-button'),
                tooltip: l10n.novelDrawerHeaderBookMeta,
                onPressed: onOpenBookMeta,
                icon: YggIcons.edit,
                size: 26,
                iconSize: 15,
              ),
            ],
          ),
        ),
        Padding(
          padding: EdgeInsets.fromLTRB(
            embeddedInSidebar ? 10 : YggSpacing.md,
            0,
            embeddedInSidebar ? 10 : YggSpacing.md,
            YggSpacing.sm,
          ),
          child: OutlinedButton.icon(
            key: const Key('novel-drawer-adapt-play-button'),
            onPressed: onOpenPlayAdapt,
            icon: const Icon(YggIcons.bookOpen, size: 14.5),
            label: Text(l10n.novelDrawerAdaptFromPlay),
          ),
        ),
        Divider(height: 1, color: tokens.borderSubtle),
        Expanded(
          child: ListView(
            padding: EdgeInsets.symmetric(
              horizontal: embeddedInSidebar ? 8 : YggSpacing.sm + 4,
              vertical: YggSpacing.sm,
            ),
            children: <Widget>[
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Row(
                  children: <Widget>[
                    Expanded(
                      child: Text(
                        l10n.novelDrawerStorylinesSection,
                        style: Theme.of(context).textTheme.labelLarge
                            ?.copyWith(color: tokens.inkSecondary),
                      ),
                    ),
                    TextButton.icon(
                      key: const Key('novel-new-branch-button'),
                      style: TextButton.styleFrom(
                        foregroundColor: tokens.inkPrimary,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 4,
                        ),
                        minimumSize: Size.zero,
                        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      ),
                      onPressed: onCreateBranch,
                      icon: const Icon(YggIcons.plus, size: 14),
                      label: Text(l10n.novelDrawerNewBranch),
                    ),
                  ],
                ),
              ),
              for (final storyline in storylines) ...<Widget>[
                _StorylineGroupHeader(
                  entry: storyline,
                  isActiveStoryline: storyline.id == activeBranchId,
                  onAddChapter: () => onCreateChapter(storyline.id),
                  onEditBranch: storyline.customBranch != null
                      ? () => onEditBranch(storyline.customBranch!)
                      : null,
                  onDeleteBranch: storyline.customBranch != null
                      ? () => onDeleteBranch(storyline.customBranch!)
                      : null,
                ),
                if (storyline.chapters.isEmpty)
                  Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: YggSpacing.sm + 2,
                      vertical: YggSpacing.xs + 2,
                    ),
                    child: Text(
                      l10n.novelDrawerEmptyBranch,
                      style: Theme.of(context).textTheme.labelSmall
                          ?.copyWith(color: tokens.inkTertiary),
                    ),
                  )
                else
                  for (var i = 0; i < storyline.chapters.length; i++)
                    _ChapterTreeTile(
                      chapter: storyline.chapters[i],
                      selected: storyline.chapters[i].id == activeChapterId,
                      canMoveUp: i > 0,
                      canMoveDown: i < storyline.chapters.length - 1,
                      statusLabel: _statusLabel(
                        l10n,
                        storyline.chapters[i].status,
                      ),
                      onTap: () =>
                          onSelectChapter(storyline.chapters[i].id),
                      onRename: () =>
                          onRenameChapter(storyline.chapters[i]),
                      onMoveUp: () =>
                          onMoveChapter(storyline.chapters[i], -1),
                      onMoveDown: () =>
                          onMoveChapter(storyline.chapters[i], 1),
                      onChangeStatus: (String s) =>
                          onChangeStatus(storyline.chapters[i], s),
                      onStartPlay: onStartPlayFromChapter != null
                          ? () =>
                                onStartPlayFromChapter!(
                                  storyline.chapters[i],
                                )
                          : null,
                      onDelete: () =>
                          onDeleteChapter(storyline.chapters[i]),
                    ),
                const SizedBox(height: YggSpacing.sm + 2),
              ],
            ],
          ),
        ),
      ],
    );

    return Container(
      key: const Key('novel-chapter-drawer'),
      color: embeddedInSidebar ? tokens.surfaceSubtle : tokens.canvas,
      child: embeddedInSidebar ? column : SafeArea(child: column),
    );
  }
}

class _EqualStorylineEntry {
  const _EqualStorylineEntry({
    required this.id,
    required this.title,
    required this.premise,
    required this.addChapterKey,
    required this.chapters,
    this.customBranch,
  });

  final String id;
  final String title;
  final String premise;
  final Key addChapterKey;
  final List<NovelChapterMetaModel> chapters;
  final NovelWhatIfBranchModel? customBranch;
}

class _StorylineGroupHeader extends StatelessWidget {
  const _StorylineGroupHeader({
    required this.entry,
    required this.isActiveStoryline,
    required this.onAddChapter,
    this.onEditBranch,
    this.onDeleteBranch,
  });

  final _EqualStorylineEntry entry;
  final bool isActiveStoryline;
  final VoidCallback onAddChapter;
  final VoidCallback? onEditBranch;
  final VoidCallback? onDeleteBranch;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    return Container(
      key: Key('novel-storyline-header-${entry.id}'),
      margin: const EdgeInsets.only(top: 4, bottom: 4),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
      decoration: BoxDecoration(
        color: isActiveStoryline
            ? tokens.accentPrimarySoft
            : tokens.surfaceSubtle,
        borderRadius: BorderRadius.circular(YggRadii.sm),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(
                YggIcons.whatIf,
                size: 14,
                color: isActiveStoryline
                    ? tokens.inkPrimary
                    : tokens.inkSecondary,
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  entry.title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.titleSmall?.copyWith(
                    fontSize: 13,
                    color: tokens.inkPrimary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
              YggChromeIconButton(
                key: entry.addChapterKey,
                tooltip: l10n.novelDrawerNewChapter,
                size: 24,
                iconSize: 14,
                onPressed: onAddChapter,
                icon: YggIcons.plus,
              ),
              if (onEditBranch != null && onDeleteBranch != null)
                PopupMenuButton<String>(
                  padding: EdgeInsets.zero,
                  constraints: const BoxConstraints(
                    minWidth: 24,
                    minHeight: 24,
                  ),
                  tooltip: l10n.commonMore,
                  icon: Icon(
                    YggIcons.more,
                    size: 14,
                    color: tokens.inkTertiary,
                  ),
                  onSelected: (String action) {
                    if (action == 'edit') onEditBranch!();
                    if (action == 'delete') onDeleteBranch!();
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
          if (entry.premise.isNotEmpty) ...<Widget>[
            const SizedBox(height: 3),
            Text(
              entry.premise,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                color: tokens.inkSecondary,
              ),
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
    this.onStartPlay,
    required this.onDelete,
  });

  final NovelChapterMetaModel chapter;
  final bool selected;
  final bool canMoveUp;
  final bool canMoveDown;
  final String statusLabel;
  final VoidCallback onTap;
  final VoidCallback onRename;
  final VoidCallback onMoveUp;
  final VoidCallback onMoveDown;
  final ValueChanged<String> onChangeStatus;
  final VoidCallback? onStartPlay;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    return Padding(
      padding: const EdgeInsets.only(bottom: 3),
      child: Material(
        color: selected ? tokens.surface : Colors.transparent,
        borderRadius: BorderRadius.circular(YggRadii.sm),
        child: InkWell(
          key: Key('novel-chapter-tile-${chapter.id}'),
          hoverColor: tokens.surfaceElevated,
          splashColor: Colors.transparent,
          onTap: onTap,
          borderRadius: BorderRadius.circular(YggRadii.sm),
          child: Padding(
            padding: const EdgeInsets.fromLTRB(10, 8, 4, 8),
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
                          color: tokens.inkPrimary,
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
                                ? tokens.inkPrimary
                                : tokens.inkSecondary,
                            background: tokens.surfaceSubtle,
                          ),
                          if (chapter.accounted)
                            YggPill(
                              label: l10n.novelAccountedBadge,
                              foreground: tokens.inkSecondary,
                              background: tokens.surfaceSubtle,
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
                    minWidth: 26,
                    minHeight: 26,
                  ),
                  tooltip: l10n.commonMore,
                  icon: Icon(
                    YggIcons.more,
                    size: 14,
                    color: tokens.inkTertiary,
                  ),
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
                      case 'start_play':
                        onStartPlay?.call();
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
                    if (onStartPlay != null)
                      PopupMenuItem<String>(
                        key: Key('novel-chapter-play-menu-${chapter.id}'),
                        value: 'start_play',
                        child: Text(l10n.novelToolPlayFromChapter),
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
