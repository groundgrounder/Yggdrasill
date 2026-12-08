import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../ide/visuals/ide_visuals_hub.dart';

/// 左侧抽屉承载的三类面板（世界 / 文件 / 工具）。
enum WorkbenchSidebarSection { world, files, tools }

/// 56px 左侧主导航轨（统一线性图标 + 2 字中文短标签，全局唯一入口）：
/// `小说` / `游玩` / `世界` / `文件` / `工具`
class WorkbenchNavRail extends StatelessWidget {
  const WorkbenchNavRail({
    super.key,
    required this.activeSidebarSection,
    required this.sidebarExpanded,
    required this.novelActive,
    required this.playActive,
    required this.onTapNovel,
    required this.onTapPlay,
    required this.onSelectSidebarSection,
  });

  final WorkbenchSidebarSection activeSidebarSection;
  final bool sidebarExpanded;
  final bool novelActive;
  final bool playActive;
  final VoidCallback onTapNovel;
  final VoidCallback onTapPlay;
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
            active: novelActive,
            onTap: onTapNovel,
          ),
          const SizedBox(height: 4),
          _RailItem(
            itemKey: const Key('wb-rail-play'),
            icon: YggIcons.play,
            label: l10n.wbRailPlay,
            active: playActive,
            onTap: onTapPlay,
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

/// 左侧抽屉 — 「世界」面板：5 大可视化入口（单击在活跃窗格打开 + 右侧小图标「向右分屏打开」）。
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
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 10, 12, 6),
            child: Text(
              l10n.wbDrawerWorldLead,
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                color: tokens.inkTertiary,
                height: 1.4,
              ),
            ),
          ),
          Expanded(
            child: ListView(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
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
                _ToolActionRow(
                  actionKey: const Key('wb-tool-import-card'),
                  icon: YggIcons.importFile,
                  label: l10n.ideToolImportCard,
                  onTap: onImportCard,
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
