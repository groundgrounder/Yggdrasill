import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../models/novel_models.dart';
import '../../models/play_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';
import '../ide/visuals/ide_visuals_hub.dart';
import '../novel/novel_drawer.dart';
import '../novel/novel_page.dart';
import '../play/play_page.dart';

/// 左侧常驻面板承载的五类区域（小说 / 游玩 / 世界 / 文件 / 工具）。
enum WorkbenchSidebarSection { novel, play, world, files, tools }

/// 56px 左侧主导航轨（统一线性图标 + 2 字中文短标签，5 项行为完全一致）：
/// `小说` / `游玩` / `世界` / `文件` / `工具`
class WorkbenchNavRail extends StatelessWidget {
  const WorkbenchNavRail({
    super.key,
    required this.activeSidebarSection,
    required this.sidebarExpanded,
    required this.onSelectSidebarSection,
  });

  final WorkbenchSidebarSection activeSidebarSection;
  final bool sidebarExpanded;
  final ValueChanged<WorkbenchSidebarSection> onSelectSidebarSection;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    return Container(
      key: const Key('wb-nav-rail'),
      width: 56,
      padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 4),
      decoration: BoxDecoration(
        color: tokens.surfaceElevated,
        border: Border(right: BorderSide(color: tokens.borderSubtle)),
      ),
      child: Column(
        children: <Widget>[
          _RailItem(
            itemKey: const Key('wb-rail-novel'),
            icon: YggIcons.novel,
            label: l10n.wbRailNovel,
            active:
                sidebarExpanded &&
                activeSidebarSection == WorkbenchSidebarSection.novel,
            onTap: () => onSelectSidebarSection(WorkbenchSidebarSection.novel),
          ),
          const SizedBox(height: 4),
          _RailItem(
            itemKey: const Key('wb-rail-play'),
            icon: YggIcons.play,
            label: l10n.wbRailPlay,
            active:
                sidebarExpanded &&
                activeSidebarSection == WorkbenchSidebarSection.play,
            onTap: () => onSelectSidebarSection(WorkbenchSidebarSection.play),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            child: Divider(height: 1, color: tokens.borderSubtle),
          ),
          _RailItem(
            itemKey: const Key('wb-rail-world'),
            icon: YggIcons.world,
            label: l10n.wbRailWorld,
            active:
                sidebarExpanded &&
                activeSidebarSection == WorkbenchSidebarSection.world,
            onTap: () => onSelectSidebarSection(WorkbenchSidebarSection.world),
          ),
          const SizedBox(height: 4),
          _RailItem(
            itemKey: const Key('wb-rail-files'),
            icon: YggIcons.files,
            label: l10n.wbRailFiles,
            active:
                sidebarExpanded &&
                activeSidebarSection == WorkbenchSidebarSection.files,
            onTap: () => onSelectSidebarSection(WorkbenchSidebarSection.files),
          ),
          const SizedBox(height: 4),
          _RailItem(
            itemKey: const Key('wb-rail-tools'),
            icon: YggIcons.tools,
            label: l10n.wbRailTools,
            active:
                sidebarExpanded &&
                activeSidebarSection == WorkbenchSidebarSection.tools,
            onTap: () => onSelectSidebarSection(WorkbenchSidebarSection.tools),
          ),
        ],
      ),
    );
  }
}

class _RailItem extends StatelessWidget {
  const _RailItem({
    required this.itemKey,
    required this.icon,
    required this.label,
    required this.active,
    required this.onTap,
  });

  final Key itemKey;
  final IconData icon;
  final String label;
  final bool active;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Material(
      color: active ? tokens.accentPrimarySoft : Colors.transparent,
      borderRadius: BorderRadius.circular(YggRadii.sm),
      child: InkWell(
        key: itemKey,
        borderRadius: BorderRadius.circular(YggRadii.sm),
        onTap: onTap,
        child: Container(
          width: 48,
          padding: const EdgeInsets.symmetric(vertical: 7),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(YggRadii.sm),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(
                icon,
                size: 18,
                color: active ? tokens.accentPrimary : tokens.inkSecondary,
              ),
              const SizedBox(height: 3),
              Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  fontSize: 10.5,
                  height: 1.15,
                  color: active ? tokens.accentPrimary : tokens.inkSecondary,
                  fontWeight: active ? FontWeight.w600 : FontWeight.w500,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// 左侧面板 — 「小说目录」：嵌入复用平权故事线与章节目录，与工作区 `NovelPage` 实时联动。
class WorkbenchNovelDrawer extends StatelessWidget {
  const WorkbenchNovelDrawer({
    super.key,
    required this.controller,
    required this.onEnsureNovelTab,
    required this.onCollapse,
  });

  final NovelPageController controller;
  final VoidCallback onEnsureNovelTab;
  final VoidCallback onCollapse;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    return Container(
      key: const Key('wb-drawer-novel'),
      color: tokens.surfaceSubtle,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          _DrawerHeader(
            title: l10n.wbDrawerNovelTitle,
            actions: <Widget>[
              YggChromeIconButton(
                key: const Key('wb-drawer-collapse'),
                icon: YggIcons.chevronLeft,
                tooltip: l10n.wbToggleLeftSidebar,
                size: 26,
                iconSize: 15,
                onPressed: onCollapse,
              ),
            ],
          ),
          Expanded(
            child: ListenableBuilder(
              listenable: controller,
              builder: (BuildContext ctx, _) {
                final ws = controller.workspace;
                if (ws == null) {
                  if (controller.error != null) {
                    return Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Text(
                            controller.error!,
                            style: Theme.of(ctx).textTheme.bodySmall?.copyWith(
                              color: tokens.semanticError,
                            ),
                          ),
                          const SizedBox(height: 8),
                          OutlinedButton(
                            onPressed: () {
                              onEnsureNovelTab();
                              controller.reload();
                            },
                            child: Text(l10n.commonRetry),
                          ),
                        ],
                      ),
                    );
                  }
                  return Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: tokens.accentPrimary,
                          ),
                        ),
                        const SizedBox(height: 8),
                        Text(
                          l10n.ideLocalModePreparing,
                          style: Theme.of(ctx).textTheme.labelSmall,
                        ),
                      ],
                    ),
                  );
                }

                return NovelChapterDrawerContent(
                  embeddedInSidebar: true,
                  workspace: ws,
                  activeChapterId: controller.activeChapterId,
                  onSelectChapter: (String id) {
                    onEnsureNovelTab();
                    controller.selectChapter(id);
                  },
                  onCreateChapter: (String branchId) {
                    onEnsureNovelTab();
                    controller.createChapter(branchId);
                  },
                  onRenameChapter: (NovelChapterMetaModel ch) {
                    onEnsureNovelTab();
                    controller.renameChapter(ch);
                  },
                  onMoveChapter: (NovelChapterMetaModel ch, int delta) {
                    onEnsureNovelTab();
                    controller.moveChapter(ch, delta);
                  },
                  onChangeStatus: (NovelChapterMetaModel ch, String status) {
                    onEnsureNovelTab();
                    controller.changeStatus(ch, status);
                  },
                  onDeleteChapter: (NovelChapterMetaModel ch) {
                    onEnsureNovelTab();
                    controller.deleteChapter(ch);
                  },
                  onCreateBranch: () {
                    onEnsureNovelTab();
                    controller.createBranch();
                  },
                  onEditBranch: (NovelWhatIfBranchModel b) {
                    onEnsureNovelTab();
                    controller.editBranch(b);
                  },
                  onDeleteBranch: (NovelWhatIfBranchModel b) {
                    onEnsureNovelTab();
                    controller.deleteBranch(b);
                  },
                  onOpenBookMeta: () {
                    onEnsureNovelTab();
                    controller.openBookMeta();
                  },
                  onOpenPlayAdapt: () {
                    onEnsureNovelTab();
                    controller.openPlayAdapt();
                  },
                  onStartPlayFromChapter: (NovelChapterMetaModel ch) {
                    onEnsureNovelTab();
                    controller.startPlayFromChapter(ch);
                  },
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}

/// 左侧面板 — 「扮演」：标题栏仅保留标题、刷新与收折（与写作目录侧栏对称），下方平铺当前身份、时空、角色、变量、伏笔、记录与存档。
class WorkbenchPlayDrawer extends StatelessWidget {
  const WorkbenchPlayDrawer({
    super.key,
    required this.controller,
    required this.onEnsurePlayTab,
    required this.onCollapse,
    this.onHotReloadWorldbook,
  });

  final PlayPageController controller;
  final VoidCallback onEnsurePlayTab;
  final VoidCallback onCollapse;
  final VoidCallback? onHotReloadWorldbook;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    return Container(
      key: const Key('wb-drawer-play'),
      color: tokens.surfaceSubtle,
      child: ListenableBuilder(
        listenable: controller,
        builder: (BuildContext ctx, _) {
          final session = controller.session;
          final graph = controller.graph;

          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              _DrawerHeader(
                title: l10n.wbDrawerPlayTitle,
                actions: <Widget>[
                  if (onHotReloadWorldbook != null)
                    YggChromeIconButton(
                      key: const Key('wb-play-hot-reload-btn'),
                      icon: YggIcons.refresh,
                      tooltip: l10n.idePlayHotReloadShort,
                      size: 26,
                      iconSize: 14,
                      onPressed: onHotReloadWorldbook,
                    ),
                  YggChromeIconButton(
                    key: const Key('wb-drawer-collapse'),
                    icon: YggIcons.chevronLeft,
                    tooltip: l10n.wbToggleLeftSidebar,
                    size: 26,
                    iconSize: 15,
                    onPressed: onCollapse,
                  ),
                ],
              ),
              Expanded(
                child: session == null
                    ? Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: tokens.accentPrimary,
                              ),
                            ),
                            const SizedBox(height: 8),
                            Text(
                              l10n.ideLocalModePreparing,
                              style: Theme.of(ctx).textTheme.labelSmall,
                            ),
                          ],
                        ),
                      )
                    : _buildFlatStateAndSaves(
                        ctx,
                        l10n,
                        tokens,
                        session,
                        graph,
                      ),
              ),
            ],
          );
        },
      ),
    );
  }

  Widget _buildFlatStateAndSaves(
    BuildContext ctx,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    WorldSessionBundle session,
    WorldGraphModel? graph,
  ) {
    final rawWorldline =
        (graph?.worldline != null && graph!.worldline!.trim().isNotEmpty)
        ? graph.worldline!.trim()
        : (session.worldline?.trim() ?? '');
    final worldline = rawWorldline.isNotEmpty
        ? rawWorldline
        : l10n.stateLabelWorldlineDefault;
    final currentTime = (graph != null && graph.currentTime.trim().isNotEmpty)
        ? graph.currentTime.trim()
        : session.currentTime.trim();
    final locationParts = <String>[
      if (graph != null && graph.currentLocationChain.isNotEmpty)
        graph.currentLocationChain.join(' · '),
      if (graph != null &&
          graph.currentScene.isNotEmpty &&
          (graph.currentLocationChain.isEmpty ||
              graph.currentLocationChain.last != graph.currentScene))
        graph.currentScene,
    ];
    final locationDisplay = locationParts.isNotEmpty
        ? locationParts.join(' / ')
        : session.currentLocation.trim();
    final cast = graph?.cast ?? const <CastRoleModel>[];
    final worldVars = graph?.worldVariables ?? const <String, dynamic>{};
    final storyFlags = graph?.storyFlags ?? const <String, dynamic>{};
    final hooks = graph?.dynamicHooks ?? const <DynamicHookItem>[];
    final recentEvents = graph?.recentEvents ?? const <RecentEventItem>[];

    final identity = session.playerIdentity;
    final identityLabel = identity.isRoleplay && identity.displayName.isNotEmpty
        ? l10n.playIdentityRoleplayTag(identity.displayName)
        : (identity.displayName.isNotEmpty
              ? l10n.playIdentityCustomTag(identity.displayName)
              : l10n.playIdentityCustomUnnamed);

    return ListView(
      padding: const EdgeInsets.fromLTRB(8, 10, 8, 16),
      children: <Widget>[
        // 0. 存档列表与新建存档（置顶）
        Row(
          children: <Widget>[
            Expanded(
              child: _SectionHeader(label: l10n.wbDrawerPlaySectionSaves),
            ),
            YggChromeIconButton(
              key: const Key('wb-play-new-save-btn'),
              icon: YggIcons.plus,
              tooltip: l10n.playSavesCreateAction,
              size: 24,
              iconSize: 14,
              onPressed: () {
                onEnsurePlayTab();
                controller.openOpeningDialog(replaceActiveIfUnused: false);
              },
            ),
          ],
        ),
        if (session.saves.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
            child: Text(
              l10n.commonEmpty,
              style: Theme.of(
                ctx,
              ).textTheme.labelSmall?.copyWith(color: tokens.inkTertiary),
            ),
          )
        else
          for (final slot in session.saves)
            Padding(
              padding: const EdgeInsets.only(bottom: 3),
              child: Material(
                color: slot.isActive ? tokens.surface : Colors.transparent,
                borderRadius: BorderRadius.circular(YggRadii.sm),
                child: InkWell(
                  key: Key('wb-play-save-${slot.saveId}'),
                  borderRadius: BorderRadius.circular(YggRadii.sm),
                  hoverColor: tokens.surfaceElevated,
                  onTap: slot.isActive
                      ? onEnsurePlayTab
                      : () {
                          onEnsurePlayTab();
                          controller.switchSave(slot.saveId);
                        },
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(8, 6, 4, 6),
                    child: Row(
                      children: <Widget>[
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              Text(
                                slot.name,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: Theme.of(ctx).textTheme.bodySmall
                                    ?.copyWith(
                                      fontSize: 12.5,
                                      color: tokens.inkPrimary,
                                      fontWeight: slot.isActive
                                          ? FontWeight.w600
                                          : FontWeight.w400,
                                    ),
                              ),
                              if (slot.currentFloor > 0 ||
                                  slot.currentTime.isNotEmpty)
                                Text(
                                  <String>[
                                    if (slot.currentFloor > 0)
                                      l10n.playFloorTag(slot.currentFloor),
                                    if (slot.currentTime.isNotEmpty)
                                      slot.currentTime,
                                  ].join(' · '),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: Theme.of(ctx).textTheme.labelSmall
                                      ?.copyWith(
                                        fontSize: 10.5,
                                        color: tokens.inkTertiary,
                                      ),
                                ),
                            ],
                          ),
                        ),
                        if (slot.isActive) ...<Widget>[
                          const SizedBox(width: 4),
                          YggPill(
                            label: l10n.playSavesActiveTag,
                            foreground: tokens.inkPrimary,
                            background: tokens.surfaceSubtle,
                          ),
                        ],
                        PopupMenuButton<String>(
                          key: Key('wb-play-save-menu-${slot.saveId}'),
                          tooltip: l10n.commonMore,
                          padding: EdgeInsets.zero,
                          color: tokens.surface,
                          surfaceTintColor: Colors.transparent,
                          elevation: 2,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(YggRadii.md),
                            side: BorderSide(color: tokens.borderSubtle),
                          ),
                          onSelected: (String value) {
                            onEnsurePlayTab();
                            if (value == 'rename') {
                              controller.promptRenameSave(slot);
                            } else if (value == 'delete') {
                              controller.confirmDeleteSave(slot);
                            }
                          },
                          itemBuilder: (BuildContext menuCtx) =>
                              <PopupMenuEntry<String>>[
                                PopupMenuItem<String>(
                                  value: 'rename',
                                  child: Row(
                                    children: <Widget>[
                                      Icon(
                                        YggIcons.edit,
                                        size: 14,
                                        color: tokens.inkSecondary,
                                      ),
                                      const SizedBox(width: 8),
                                      Text(l10n.playSavesRenameAction),
                                    ],
                                  ),
                                ),
                                PopupMenuItem<String>(
                                  value: 'delete',
                                  child: Row(
                                    children: <Widget>[
                                      Icon(
                                        YggIcons.trash,
                                        size: 14,
                                        color: tokens.semanticError,
                                      ),
                                      const SizedBox(width: 8),
                                      Text(
                                        l10n.commonDelete,
                                        style: TextStyle(
                                          color: tokens.semanticError,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                          child: SizedBox(
                            width: 24,
                            height: 24,
                            child: Icon(
                              YggIcons.more,
                              size: 14,
                              color: tokens.inkSecondary,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
        const SizedBox(height: 10),
        Divider(height: 1, color: tokens.borderSubtle),
        const SizedBox(height: 12),
        // 1. 当前身份（仅第 0 轮显示调整开局按钮）
        _SectionHeader(label: l10n.playIdentitySection),
        Container(
          key: const Key('wb-play-section-identity'),
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          decoration: BoxDecoration(
            color: tokens.surface,
            borderRadius: BorderRadius.circular(YggRadii.sm),
          ),
          child: Row(
            children: <Widget>[
              Icon(YggIcons.character, size: 14, color: tokens.inkSecondary),
              const SizedBox(width: 7),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      identityLabel,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(ctx).textTheme.bodySmall?.copyWith(
                        fontWeight: FontWeight.w600,
                        color: tokens.inkPrimary,
                      ),
                    ),
                    if (identity.bio != null &&
                        identity.bio!.trim().isNotEmpty) ...<Widget>[
                      const SizedBox(height: 2),
                      Text(
                        identity.bio!.trim(),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(ctx).textTheme.labelSmall?.copyWith(
                          color: tokens.inkTertiary,
                          fontSize: 11,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              if (session.currentFloor == 0)
                YggChromeIconButton(
                  key: const Key('wb-play-switch-identity-btn'),
                  icon: YggIcons.edit,
                  tooltip: l10n.playOpeningActionTooltip,
                  size: 24,
                  iconSize: 13.5,
                  onPressed: () {
                    onEnsurePlayTab();
                    controller.openOpeningDialog(replaceActiveIfUnused: true);
                  },
                ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        // 2. 当前时空
        _SectionHeader(label: l10n.stateSectionAnchor),
        Container(
          key: const Key('wb-play-section-anchor'),
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: tokens.surface,
            borderRadius: BorderRadius.circular(YggRadii.sm),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Row(
                children: <Widget>[
                  Icon(YggIcons.whatIf, size: 13, color: tokens.inkSecondary),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      worldline,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(ctx).textTheme.bodySmall?.copyWith(
                        fontWeight: FontWeight.w600,
                        color: tokens.inkPrimary,
                      ),
                    ),
                  ),
                ],
              ),
              if (currentTime.isNotEmpty) ...<Widget>[
                const SizedBox(height: 5),
                Row(
                  children: <Widget>[
                    Icon(YggIcons.clock, size: 12.5, color: tokens.inkTertiary),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        currentTime,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(ctx).textTheme.labelSmall?.copyWith(
                          color: tokens.inkSecondary,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
              if (locationDisplay.isNotEmpty) ...<Widget>[
                const SizedBox(height: 4),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Padding(
                      padding: const EdgeInsets.only(top: 1.5),
                      child: Icon(
                        YggIcons.location,
                        size: 12.5,
                        color: tokens.inkTertiary,
                      ),
                    ),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        locationDisplay,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(ctx).textTheme.labelSmall?.copyWith(
                          color: tokens.inkSecondary,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 12),
        // 2. 出场角色
        _SectionHeader(label: l10n.stateSectionPresent),
        Container(
          key: const Key('wb-play-section-cast'),
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          decoration: BoxDecoration(
            color: tokens.surface,
            borderRadius: BorderRadius.circular(YggRadii.sm),
          ),
          child: cast.isEmpty
              ? Text(
                  l10n.commonEmpty,
                  style: Theme.of(
                    ctx,
                  ).textTheme.labelSmall?.copyWith(color: tokens.inkTertiary),
                )
              : Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    for (var i = 0; i < cast.length; i++) ...<Widget>[
                      if (i > 0)
                        Divider(height: 10, color: tokens.borderSubtle),
                      _CompactCastTile(role: cast[i]),
                    ],
                  ],
                ),
        ),
        // 3. 本局变量（非空时展示）
        if (worldVars.isNotEmpty || storyFlags.isNotEmpty) ...<Widget>[
          const SizedBox(height: 12),
          _SectionHeader(label: l10n.stateSectionVariables),
          Container(
            key: const Key('wb-play-section-variables'),
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            decoration: BoxDecoration(
              color: tokens.surface,
              borderRadius: BorderRadius.circular(YggRadii.sm),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                for (final entry in worldVars.entries)
                  _CompactKvRow(
                    label: entry.key,
                    value: entry.value.toString(),
                  ),
                for (final entry in storyFlags.entries)
                  _CompactKvRow(
                    label: entry.key,
                    value: entry.value.toString(),
                  ),
              ],
            ),
          ),
        ],
        // 4. 活跃伏笔（非空时展示）
        if (hooks.isNotEmpty) ...<Widget>[
          const SizedBox(height: 12),
          _SectionHeader(label: l10n.stateSectionHooks),
          Container(
            key: const Key('wb-play-section-hooks'),
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            decoration: BoxDecoration(
              color: tokens.surface,
              borderRadius: BorderRadius.circular(YggRadii.sm),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                for (var i = 0; i < hooks.length; i++) ...<Widget>[
                  if (i > 0) Divider(height: 10, color: tokens.borderSubtle),
                  Text(
                    hooks[i].id.isNotEmpty
                        ? '${hooks[i].id} · ${hooks[i].content}'
                        : hooks[i].content,
                    style: Theme.of(ctx).textTheme.labelSmall?.copyWith(
                      color: tokens.inkSecondary,
                      height: 1.4,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
        // 5. 近期记录（非空时展示）
        if (recentEvents.isNotEmpty) ...<Widget>[
          const SizedBox(height: 12),
          _SectionHeader(label: l10n.stateSectionReceipts),
          Container(
            key: const Key('wb-play-section-recent'),
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            decoration: BoxDecoration(
              color: tokens.surface,
              borderRadius: BorderRadius.circular(YggRadii.sm),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                for (var i = 0; i < recentEvents.length; i++) ...<Widget>[
                  if (i > 0) Divider(height: 10, color: tokens.borderSubtle),
                  Text(
                    recentEvents[i].time.isNotEmpty
                        ? '${recentEvents[i].id} · ${recentEvents[i].time}'
                        : recentEvents[i].id,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(ctx).textTheme.labelSmall?.copyWith(
                      color: tokens.inkPrimary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  if (recentEvents[i].summary.isNotEmpty) ...<Widget>[
                    const SizedBox(height: 2),
                    Text(
                      recentEvents[i].summary,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(ctx).textTheme.labelSmall?.copyWith(
                        color: tokens.inkSecondary,
                        fontSize: 11,
                        height: 1.35,
                      ),
                    ),
                  ],
                ],
              ],
            ),
          ),
        ],
      ],
    );
  }
}

class _CompactCastTile extends StatelessWidget {
  const _CompactCastTile({required this.role});

  final CastRoleModel role;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Wrap(
          spacing: 4,
          runSpacing: 3,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: <Widget>[
            Text(
              role.displayName,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
                color: tokens.inkPrimary,
              ),
            ),
            if (role.isPlayer)
              YggPill(
                label: l10n.statePlayerTag,
                foreground: tokens.inkPrimary,
                background: tokens.accentPrimarySoft,
              ),
            YggPill(
              label: role.present
                  ? l10n.statePresentTag
                  : l10n.stateAppearedTag,
              foreground: role.present
                  ? tokens.inkPrimary
                  : tokens.inkSecondary,
              background: tokens.surfaceSubtle,
            ),
          ],
        ),
        if (role.location != null &&
            role.location!.trim().isNotEmpty) ...<Widget>[
          const SizedBox(height: 2),
          Text(
            role.location!.trim(),
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
              fontSize: 11,
              color: tokens.inkTertiary,
            ),
          ),
        ],
      ],
    );
  }
}

class _CompactKvRow extends StatelessWidget {
  const _CompactKvRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 2),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Expanded(
            flex: 4,
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(
                context,
              ).textTheme.labelSmall?.copyWith(color: tokens.inkTertiary),
            ),
          ),
          const SizedBox(width: 6),
          Expanded(
            flex: 5,
            child: Text(
              value,
              textAlign: TextAlign.right,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                color: tokens.inkPrimary,
                fontWeight: FontWeight.w500,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// 左侧抽屉 — 「世界」面板：6 大可视化入口（单击在活跃窗格打开 + 右侧小图标「向右分屏打开」）。
class WorkbenchWorldDrawer extends StatelessWidget {
  const WorkbenchWorldDrawer({
    super.key,
    required this.activeVisualTab,
    required this.onOpenVisual,
    required this.onSplitVisualRight,
    required this.onRefreshVisuals,
    required this.onCollapse,
  });

  final IdeVisualTab? activeVisualTab;
  final ValueChanged<IdeVisualTab> onOpenVisual;
  final ValueChanged<IdeVisualTab> onSplitVisualRight;
  final VoidCallback onRefreshVisuals;
  final VoidCallback onCollapse;

  IconData _iconFor(IdeVisualTab tab) {
    switch (tab) {
      case IdeVisualTab.worldTree:
        return YggIcons.worldTree;
      case IdeVisualTab.worldMap:
        return YggIcons.worldMap;
      case IdeVisualTab.relationGraph:
        return YggIcons.relationGraph;
      case IdeVisualTab.characterProfiles:
        return YggIcons.characterProfiles;
      case IdeVisualTab.whatIf:
        return YggIcons.whatIf;
      case IdeVisualTab.contextPreview:
        return YggIcons.contextPreview;
    }
  }

  String _labelFor(AppLocalizations l10n, IdeVisualTab tab) {
    switch (tab) {
      case IdeVisualTab.worldTree:
        return l10n.ideVisWorldTree;
      case IdeVisualTab.worldMap:
        return l10n.ideVisWorldMap;
      case IdeVisualTab.relationGraph:
        return l10n.ideVisRelationGraph;
      case IdeVisualTab.characterProfiles:
        return l10n.ideVisCharacterProfiles;
      case IdeVisualTab.whatIf:
        return l10n.ideVisWhatIf;
      case IdeVisualTab.contextPreview:
        return l10n.ideVisContextPreview;
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    return Container(
      key: const Key('wb-drawer-world'),
      color: tokens.surfaceSubtle,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          _DrawerHeader(
            title: l10n.wbDrawerWorldTitle,
            actions: <Widget>[
              YggChromeIconButton(
                key: const Key('wb-world-refresh'),
                icon: YggIcons.refresh,
                tooltip: l10n.ideVisRefresh,
                size: 26,
                iconSize: 14,
                onPressed: onRefreshVisuals,
              ),
              YggChromeIconButton(
                key: const Key('wb-drawer-collapse'),
                icon: YggIcons.chevronLeft,
                tooltip: l10n.wbToggleLeftSidebar,
                size: 26,
                iconSize: 15,
                onPressed: onCollapse,
              ),
            ],
          ),
          Expanded(
            child: ListView(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
              children: IdeVisualTab.values.map((tab) {
                final selected = activeVisualTab == tab;
                return Padding(
                  padding: const EdgeInsets.only(bottom: 4),
                  child: Material(
                    color: selected
                        ? tokens.accentPrimarySoft
                        : Colors.transparent,
                    borderRadius: BorderRadius.circular(YggRadii.sm),
                    child: InkWell(
                      key: Key('wb-world-item-${tab.name}'),
                      borderRadius: BorderRadius.circular(YggRadii.sm),
                      onTap: () => onOpenVisual(tab),
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(10, 7, 6, 7),
                        child: Row(
                          children: <Widget>[
                            Icon(
                              _iconFor(tab),
                              size: 15.5,
                              color: selected
                                  ? tokens.accentPrimary
                                  : tokens.inkSecondary,
                            ),
                            const SizedBox(width: 9),
                            Expanded(
                              child: Text(
                                _labelFor(l10n, tab),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: Theme.of(context).textTheme.bodySmall
                                    ?.copyWith(
                                      fontSize: 12.5,
                                      color: selected
                                          ? tokens.accentPrimary
                                          : tokens.inkPrimary,
                                      fontWeight: selected
                                          ? FontWeight.w600
                                          : FontWeight.w500,
                                    ),
                              ),
                            ),
                            YggChromeIconButton(
                              key: Key('wb-world-split-${tab.name}'),
                              icon: YggIcons.splitRight,
                              tooltip: l10n.wbDrawerWorldSplitRightTooltip,
                              size: 24,
                              iconSize: 13.5,
                              onPressed: () => onSplitVisualRight(tab),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                );
              }).toList(),
            ),
          ),
        ],
      ),
    );
  }
}

/// 左侧抽屉 — 「工具」面板：统一收拢项目级维护动作与底部终端开关。
class WorkbenchToolsDrawer extends StatelessWidget {
  const WorkbenchToolsDrawer({
    super.key,
    required this.onInspectNow,
    required this.onNewEntity,
    required this.onFormatPreview,
    required this.onMigratePreview,
    required this.onImportCard,
    this.onImportStPreset,
    this.onManagePresets,
    required this.onCanonizeChat,
    required this.onExportPng,
    required this.onExportZip,
    required this.onToggleTerminal,
    required this.onCollapse,
  });

  final VoidCallback onInspectNow;
  final VoidCallback onNewEntity;
  final VoidCallback onFormatPreview;
  final VoidCallback onMigratePreview;
  final VoidCallback onImportCard;
  final VoidCallback? onImportStPreset;
  final VoidCallback? onManagePresets;
  final VoidCallback onCanonizeChat;
  final VoidCallback onExportPng;
  final VoidCallback onExportZip;
  final VoidCallback onToggleTerminal;
  final VoidCallback onCollapse;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    return Container(
      key: const Key('wb-drawer-tools'),
      color: tokens.surfaceSubtle,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          _DrawerHeader(
            title: l10n.wbDrawerToolsTitle,
            actions: <Widget>[
              YggChromeIconButton(
                key: const Key('wb-drawer-collapse'),
                icon: YggIcons.chevronLeft,
                tooltip: l10n.wbToggleLeftSidebar,
                size: 26,
                iconSize: 15,
                onPressed: onCollapse,
              ),
            ],
          ),
          Expanded(
            child: ListView(
              padding: const EdgeInsets.fromLTRB(8, 10, 8, 16),
              children: <Widget>[
                _SectionHeader(label: l10n.wbDrawerToolsSectionCheck),
                _ToolActionRow(
                  actionKey: const Key('wb-tool-inspect'),
                  icon: YggIcons.success,
                  label: l10n.ideToolInspectNow,
                  onTap: onInspectNow,
                ),
                _ToolActionRow(
                  actionKey: const Key('wb-tool-new-entity'),
                  icon: YggIcons.plus,
                  label: l10n.ideToolNewEntity,
                  onTap: onNewEntity,
                ),
                _ToolActionRow(
                  actionKey: const Key('wb-tool-format'),
                  icon: YggIcons.format,
                  label: l10n.ideToolFormatPreview,
                  onTap: onFormatPreview,
                ),
                _ToolActionRow(
                  actionKey: const Key('wb-tool-migrate'),
                  icon: YggIcons.migrate,
                  label: l10n.ideToolMigratePreview,
                  onTap: onMigratePreview,
                ),
                const SizedBox(height: 12),
                _SectionHeader(label: l10n.wbDrawerToolsSectionPackage),
                if (onImportStPreset != null)
                  _ToolActionRow(
                    actionKey: const Key('wb-tool-import-st-preset'),
                    icon: YggIcons.importFile,
                    label: l10n.normsImportStAction,
                    onTap: onImportStPreset!,
                  ),
                if (onManagePresets != null)
                  _ToolActionRow(
                    actionKey: const Key('wb-tool-manage-presets'),
                    icon: YggIcons.norms,
                    label: l10n.normsManageTitle,
                    onTap: onManagePresets!,
                  ),
                _ToolActionRow(
                  actionKey: const Key('wb-tool-import-card'),
                  icon: YggIcons.importFile,
                  label: l10n.ideToolImportCard,
                  onTap: onImportCard,
                ),
                _ToolActionRow(
                  actionKey: const Key('wb-tool-canonize'),
                  icon: YggIcons.importFile,
                  label: l10n.playMenuCanonize,
                  onTap: onCanonizeChat,
                ),
                _ToolActionRow(
                  actionKey: const Key('wb-tool-export-png'),
                  icon: YggIcons.exportPng,
                  label: l10n.ideToolExportPng,
                  onTap: onExportPng,
                ),
                _ToolActionRow(
                  actionKey: const Key('wb-tool-export-zip'),
                  icon: YggIcons.exportZip,
                  label: l10n.ideToolExportZip,
                  onTap: onExportZip,
                ),
                const SizedBox(height: 12),
                _SectionHeader(label: l10n.wbDrawerToolsSectionTerminal),
                _ToolActionRow(
                  actionKey: const Key('wb-tool-terminal'),
                  icon: YggIcons.terminal,
                  label: l10n.wbDrawerToolsOpenTerminal,
                  onTap: onToggleTerminal,
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _DrawerHeader extends StatelessWidget {
  const _DrawerHeader({required this.title, required this.actions});

  final String title;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Container(
      height: 36,
      padding: const EdgeInsets.symmetric(horizontal: 10),
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
      ),
      child: Row(
        children: <Widget>[
          Expanded(
            child: Text(
              title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.labelMedium?.copyWith(
                color: tokens.inkSecondary,
                fontWeight: FontWeight.w600,
                letterSpacing: 0.4,
              ),
            ),
          ),
          ...actions,
        ],
      ),
    );
  }
}

class _SectionHeader extends StatelessWidget {
  const _SectionHeader({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Padding(
      padding: const EdgeInsets.fromLTRB(8, 2, 8, 6),
      child: Text(
        label,
        style: Theme.of(context).textTheme.labelSmall?.copyWith(
          color: tokens.inkTertiary,
          fontSize: 10.5,
          fontWeight: FontWeight.w700,
          letterSpacing: 0.5,
        ),
      ),
    );
  }
}

class _ToolActionRow extends StatelessWidget {
  const _ToolActionRow({
    required this.actionKey,
    required this.icon,
    required this.label,
    required this.onTap,
  });

  final Key actionKey;
  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return InkWell(
      key: actionKey,
      borderRadius: BorderRadius.circular(YggRadii.sm),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 7),
        child: Row(
          children: <Widget>[
            Icon(icon, size: 15, color: tokens.inkSecondary),
            const SizedBox(width: 9),
            Expanded(
              child: Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  fontSize: 12.5,
                  color: tokens.inkPrimary,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
