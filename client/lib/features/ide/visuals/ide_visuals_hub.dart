import 'package:flutter/material.dart';

import '../../../bridge/ygg_bridge.dart';
import '../../../l10n/app_localizations.dart';
import '../../../models/ide_models.dart';
import '../../../models/ide_visual_models.dart';
import '../../../theme/ygg_controls.dart';
import '../../../theme/ygg_icons.dart';
import '../../../theme/ygg_tokens.dart';
import 'ide_character_profiles.dart';
import 'ide_context_preview.dart';
import 'ide_relation_graph.dart';
import 'ide_what_if_panel.dart';
import 'ide_world_map_view.dart';
import 'ide_world_tree_canvas.dart';

enum IdeVisualTab {
  worldTree,
  worldMap,
  relationGraph,
  characterProfiles,
  whatIf,
  contextPreview,
}

/// 桌面 6 大可视化画布聚合工作台。
class IdeVisualsHub extends StatelessWidget {
  const IdeVisualsHub({
    super.key,
    required this.activeTab,
    required this.onTabChanged,
    required this.visuals,
    required this.loading,
    required this.error,
    required this.onRefresh,
    required this.gateway,
    required this.filesProvider,
    required this.onOpenSource,
    this.onSaveSpatialFiles,
    this.workspaceRootPath,
    this.workspaceNodes = const <IdeFileNode>[],
    this.basemapAssetRevision = 0,
    this.onWorkspaceAssetsChanged,
    this.onRequestAgentDrawBasemap,
    this.activeNovelLocationId,
    this.activeNovelTime,
    this.hasActiveNovelChapter = false,
    this.onSetNovelChapterLocation,
    this.activePlayLocationId,
    this.activePlayPresentIds = const <String>[],
    this.visitedLocations,
    this.onPlayTravelTo,
    this.initialWhatIfExcludedEvents = const <String>[],
    this.initialContextInputText = '',
    this.initialFocusedRelationNodeId,
    this.showTabBar = true,
    this.onPinToRightSplit,
    this.onClosePanel,
  });

  final IdeVisualTab activeTab;
  final ValueChanged<IdeVisualTab> onTabChanged;
  final IdeWorldVisualsModel? visuals;
  final bool loading;
  final String? error;
  final VoidCallback onRefresh;
  final YggEngineGateway gateway;
  final Map<String, String> Function() filesProvider;
  final void Function(String file, int line) onOpenSource;
  final Future<void> Function(Map<String, String> updatedFiles)?
  onSaveSpatialFiles;
  final String? workspaceRootPath;
  final List<IdeFileNode> workspaceNodes;
  final int basemapAssetRevision;
  final Future<void> Function()? onWorkspaceAssetsChanged;
  final ValueChanged<String>? onRequestAgentDrawBasemap;
  final String? activeNovelLocationId;
  final String? activeNovelTime;
  final bool hasActiveNovelChapter;
  final Future<bool> Function(String locationId)? onSetNovelChapterLocation;
  final String? activePlayLocationId;
  final List<String> activePlayPresentIds;
  final Set<String>? visitedLocations;
  final void Function(String locationId, String commandText)? onPlayTravelTo;
  final List<String> initialWhatIfExcludedEvents;
  final String initialContextInputText;
  final String? initialFocusedRelationNodeId;
  final bool showTabBar;
  final VoidCallback? onPinToRightSplit;
  final VoidCallback? onClosePanel;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    return Container(
      key: const Key('ide-visuals-hub'),
      color: tokens.canvas,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          // 6 大视图子导航条（在右侧分屏时显示，在中心单视图标签页时隐藏避免叠横条）
          if (showTabBar)
            Container(
              height: 36,
              padding: const EdgeInsets.symmetric(horizontal: 10),
              decoration: BoxDecoration(
                color: tokens.surface,
                border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
              ),
              child: Row(
                children: <Widget>[
                  Expanded(
                    child: SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: Row(
                        children: <Widget>[
                          _VisualTabBtn(
                            btnKey: const Key('ide-vis-tab-world-tree'),
                            selected: activeTab == IdeVisualTab.worldTree,
                            icon: YggIcons.worldTree,
                            label: l10n.ideVisWorldTree,
                            onTap: () => onTabChanged(IdeVisualTab.worldTree),
                          ),
                          const SizedBox(width: 4),
                          _VisualTabBtn(
                            btnKey: const Key('ide-vis-tab-world-map'),
                            selected: activeTab == IdeVisualTab.worldMap,
                            icon: YggIcons.worldMap,
                            label: l10n.ideVisWorldMap,
                            onTap: () => onTabChanged(IdeVisualTab.worldMap),
                          ),
                          const SizedBox(width: 4),
                          _VisualTabBtn(
                            btnKey: const Key('ide-vis-tab-relation-graph'),
                            selected: activeTab == IdeVisualTab.relationGraph,
                            icon: YggIcons.relationGraph,
                            label: l10n.ideVisRelationGraph,
                            onTap: () =>
                                onTabChanged(IdeVisualTab.relationGraph),
                          ),
                          const SizedBox(width: 4),
                          _VisualTabBtn(
                            btnKey: const Key('ide-vis-tab-character-profiles'),
                            selected:
                                activeTab == IdeVisualTab.characterProfiles,
                            icon: YggIcons.characterProfiles,
                            label: l10n.ideVisCharacterProfiles,
                            onTap: () =>
                                onTabChanged(IdeVisualTab.characterProfiles),
                          ),
                          const SizedBox(width: 4),
                          _VisualTabBtn(
                            btnKey: const Key('ide-vis-tab-what-if'),
                            selected: activeTab == IdeVisualTab.whatIf,
                            icon: YggIcons.whatIf,
                            label: l10n.ideVisWhatIf,
                            onTap: () => onTabChanged(IdeVisualTab.whatIf),
                          ),
                          const SizedBox(width: 4),
                          _VisualTabBtn(
                            btnKey: const Key('ide-vis-tab-context-preview'),
                            selected: activeTab == IdeVisualTab.contextPreview,
                            icon: YggIcons.contextPreview,
                            label: l10n.ideVisContextPreview,
                            onTap: () =>
                                onTabChanged(IdeVisualTab.contextPreview),
                          ),
                        ],
                      ),
                    ),
                  ),
                  YggChromeIconButton(
                    key: const Key('ide-vis-refresh-btn'),
                    tooltip: l10n.ideVisRefresh,
                    size: 26,
                    iconSize: 14.5,
                    onPressed: loading ? null : onRefresh,
                    icon: YggIcons.refresh,
                  ),
                  if (onClosePanel != null)
                    YggChromeIconButton(
                      key: const Key('ide-vis-close-split-btn'),
                      tooltip: l10n.wbPaneClosePane,
                      size: 26,
                      iconSize: 14.5,
                      onPressed: onClosePanel,
                      icon: YggIcons.close,
                    ),
                ],
              ),
            ),
          Expanded(
            child: loading && visuals == null
                ? Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        const CircularProgressIndicator(strokeWidth: 2),
                        const SizedBox(height: 12),
                        Text(
                          l10n.ideVisLoading,
                          style: Theme.of(context).textTheme.bodySmall
                              ?.copyWith(color: tokens.inkSecondary),
                        ),
                      ],
                    ),
                  )
                : error != null && visuals == null
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Text(
                        error!,
                        style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                          color: tokens.semanticError,
                        ),
                      ),
                    ),
                  )
                : _buildActiveView(visuals ?? IdeWorldVisualsModel.empty()),
          ),
        ],
      ),
    );
  }

  Widget _buildActiveView(IdeWorldVisualsModel data) {
    switch (activeTab) {
      case IdeVisualTab.worldTree:
        return IdeWorldTreeCanvas(
          worldTree: data.worldTree,
          onOpenSource: onOpenSource,
        );
      case IdeVisualTab.worldMap:
        return IdeWorldMapView(
          worldMap: data.worldMap,
          gateway: gateway,
          filesProvider: filesProvider,
          onOpenSource: onOpenSource,
          onSaveSpatialFiles: onSaveSpatialFiles,
          workspaceRootPath: workspaceRootPath,
          workspaceNodes: workspaceNodes,
          basemapAssetRevision: basemapAssetRevision,
          onWorkspaceAssetsChanged: onWorkspaceAssetsChanged,
          onRequestAgentDrawBasemap: onRequestAgentDrawBasemap,
          activeNovelLocationId: activeNovelLocationId,
          activeNovelTime: activeNovelTime,
          hasActiveNovelChapter: hasActiveNovelChapter,
          onSetNovelChapterLocation: onSetNovelChapterLocation,
          activePlayLocationId: activePlayLocationId,
          activePlayPresentIds: activePlayPresentIds,
          visitedLocations: visitedLocations,
          onPlayTravelTo: onPlayTravelTo,
        );
      case IdeVisualTab.relationGraph:
        return IdeRelationGraphView(
          graph: data.relationGraph,
          onOpenSource: onOpenSource,
          initialFocusedNodeId: initialFocusedRelationNodeId,
        );
      case IdeVisualTab.characterProfiles:
        return IdeCharacterProfilesView(
          groups: data.characterProfiles,
          onOpenSource: onOpenSource,
        );
      case IdeVisualTab.whatIf:
        return IdeWhatIfPanel(
          gateway: gateway,
          filesProvider: filesProvider,
          visuals: data,
          onOpenSource: onOpenSource,
          initialExcludedEvents: initialWhatIfExcludedEvents,
        );
      case IdeVisualTab.contextPreview:
        return IdeContextPreviewPanel(
          gateway: gateway,
          filesProvider: filesProvider,
          visuals: data,
          onOpenSource: onOpenSource,
          initialInputText: initialContextInputText,
        );
    }
  }
}

class _VisualTabBtn extends StatelessWidget {
  const _VisualTabBtn({
    required this.btnKey,
    required this.selected,
    required this.icon,
    required this.label,
    required this.onTap,
  });

  final Key btnKey;
  final bool selected;
  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return InkWell(
      key: btnKey,
      borderRadius: BorderRadius.circular(YggRadii.sm),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
        decoration: BoxDecoration(
          color: selected ? tokens.accentPrimarySoft : Colors.transparent,
          borderRadius: BorderRadius.circular(YggRadii.sm),
          border: Border.all(
            color: selected ? tokens.borderStrong : Colors.transparent,
          ),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Icon(
              icon,
              size: 14,
              color: selected ? tokens.accentPrimary : tokens.inkSecondary,
            ),
            const SizedBox(width: 6),
            Text(
              label,
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                color: selected ? tokens.accentPrimary : tokens.inkSecondary,
                fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
