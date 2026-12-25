import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import 'workbench_pane_tree.dart';

/// 递归自由多窗格渲染容器：
/// - `PaneSplit`：水平/垂直分屏 + 流畅可拖拽分隔条；
/// - `PaneLeaf`：34px 极简标签栏（拆分 ▾ / 关闭窗格）+ 拖拽落区高亮 + 右键上下文菜单（活跃窗格通过标签视觉对比表达，无顶部强调色横线）。
class WorkbenchPaneTreeView extends StatelessWidget {
  const WorkbenchPaneTreeView({
    super.key,
    required this.layout,
    required this.tabTitleBuilder,
    required this.tabIconBuilder,
    required this.isTabDirty,
    required this.contentBuilder,
    required this.onFocusPane,
    required this.onSelectTab,
    required this.onCloseTab,
    required this.onCloseOtherTabs,
    required this.onSplitPane,
    required this.onClosePane,
    required this.onMoveTab,
    required this.onUpdateSplitRatio,
  });

  final WorkbenchLayoutState layout;
  final String Function(WorkbenchTab tab) tabTitleBuilder;
  final IconData Function(WorkbenchTab tab) tabIconBuilder;
  final bool Function(WorkbenchTab tab) isTabDirty;
  final Widget Function(BuildContext context, PaneLeaf pane, WorkbenchTab tab)
  contentBuilder;
  final ValueChanged<String> onFocusPane;
  final void Function(String paneId, String tabId) onSelectTab;
  final void Function(String paneId, String tabId) onCloseTab;
  final void Function(String paneId, String keepTabId) onCloseOtherTabs;
  final void Function(String paneId, Axis axis, {String? tabId}) onSplitPane;
  final ValueChanged<String> onClosePane;
  final void Function(
    String fromPaneId,
    String tabId,
    String toPaneId,
    WorkbenchDropZone zone,
  )
  onMoveTab;
  final void Function(String splitId, double nextRatio) onUpdateSplitRatio;

  @override
  Widget build(BuildContext context) {
    return _buildNode(context, layout.root);
  }

  Widget _buildNode(BuildContext context, WorkbenchPaneNode node) {
    switch (node) {
      case PaneLeaf():
        return _WorkbenchLeafPaneView(
          key: ValueKey<String>('wb-leaf-${node.paneId}'),
          pane: node,
          isActivePane: node.paneId == layout.activePaneId,
          totalPaneCount: layout.paneCount,
          otherPaneId: layout.findOtherPaneId(node.paneId),
          tabTitleBuilder: tabTitleBuilder,
          tabIconBuilder: tabIconBuilder,
          isTabDirty: isTabDirty,
          contentBuilder: contentBuilder,
          onFocusPane: () => onFocusPane(node.paneId),
          onSelectTab: (String tabId) => onSelectTab(node.paneId, tabId),
          onCloseTab: (String tabId) => onCloseTab(node.paneId, tabId),
          onCloseOtherTabs: (String keepTabId) =>
              onCloseOtherTabs(node.paneId, keepTabId),
          onSplitPane: (Axis axis, {String? tabId}) =>
              onSplitPane(node.paneId, axis, tabId: tabId),
          onClosePane: () => onClosePane(node.paneId),
          onMoveTab: onMoveTab,
        );
      case PaneSplit():
        return _WorkbenchSplitView(
          key: ValueKey<String>('wb-split-${node.splitId}'),
          split: node,
          firstChild: _buildNode(context, node.first),
          secondChild: _buildNode(context, node.second),
          onRatioChanged: (double r) => onUpdateSplitRatio(node.splitId, r),
        );
    }
  }
}

class _WorkbenchSplitView extends StatelessWidget {
  const _WorkbenchSplitView({
    super.key,
    required this.split,
    required this.firstChild,
    required this.secondChild,
    required this.onRatioChanged,
  });

  final PaneSplit split;
  final Widget firstChild;
  final Widget secondChild;
  final ValueChanged<double> onRatioChanged;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final isHorizontal = split.axis == Axis.horizontal;

    return LayoutBuilder(
      builder: (BuildContext ctx, BoxConstraints constraints) {
        final totalMain = isHorizontal
            ? constraints.maxWidth
            : constraints.maxHeight;
        final usable = math.max(2.0, totalMain - 5);
        final minPane = math.min(120.0, usable / 2.0);
        final firstSize = (usable * split.ratio).clamp(
          minPane,
          usable - minPane,
        );
        final secondSize = math.max(1.0, usable - firstSize);

        final divider = MouseRegion(
          cursor: isHorizontal
              ? SystemMouseCursors.resizeColumn
              : SystemMouseCursors.resizeRow,
          child: GestureDetector(
            key: Key('wb-splitter-${split.splitId}'),
            behavior: HitTestBehavior.translucent,
            onHorizontalDragUpdate: isHorizontal
                ? (DragUpdateDetails d) {
                    if (totalMain > 10) {
                      onRatioChanged(
                        ((firstSize + d.delta.dx) / usable).clamp(0.18, 0.82),
                      );
                    }
                  }
                : null,
            onVerticalDragUpdate: !isHorizontal
                ? (DragUpdateDetails d) {
                    if (totalMain > 10) {
                      onRatioChanged(
                        ((firstSize + d.delta.dy) / usable).clamp(0.18, 0.82),
                      );
                    }
                  }
                : null,
            child: Container(
              width: isHorizontal ? 5 : double.infinity,
              height: isHorizontal ? double.infinity : 5,
              alignment: Alignment.center,
              color: Colors.transparent,
              child: Container(
                width: isHorizontal ? 1 : double.infinity,
                height: isHorizontal ? double.infinity : 1,
                color: tokens.borderSubtle,
              ),
            ),
          ),
        );

        if (isHorizontal) {
          return Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              SizedBox(width: firstSize, child: firstChild),
              divider,
              SizedBox(width: secondSize, child: secondChild),
            ],
          );
        }
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            SizedBox(height: firstSize, child: firstChild),
            divider,
            SizedBox(height: secondSize, child: secondChild),
          ],
        );
      },
    );
  }
}

class _WorkbenchLeafPaneView extends StatefulWidget {
  const _WorkbenchLeafPaneView({
    super.key,
    required this.pane,
    required this.isActivePane,
    required this.totalPaneCount,
    required this.otherPaneId,
    required this.tabTitleBuilder,
    required this.tabIconBuilder,
    required this.isTabDirty,
    required this.contentBuilder,
    required this.onFocusPane,
    required this.onSelectTab,
    required this.onCloseTab,
    required this.onCloseOtherTabs,
    required this.onSplitPane,
    required this.onClosePane,
    required this.onMoveTab,
  });

  final PaneLeaf pane;
  final bool isActivePane;
  final int totalPaneCount;
  final String? otherPaneId;
  final String Function(WorkbenchTab tab) tabTitleBuilder;
  final IconData Function(WorkbenchTab tab) tabIconBuilder;
  final bool Function(WorkbenchTab tab) isTabDirty;
  final Widget Function(BuildContext context, PaneLeaf pane, WorkbenchTab tab)
  contentBuilder;
  final VoidCallback onFocusPane;
  final ValueChanged<String> onSelectTab;
  final ValueChanged<String> onCloseTab;
  final ValueChanged<String> onCloseOtherTabs;
  final void Function(Axis axis, {String? tabId}) onSplitPane;
  final VoidCallback onClosePane;
  final void Function(
    String fromPaneId,
    String tabId,
    String toPaneId,
    WorkbenchDropZone zone,
  )
  onMoveTab;

  @override
  State<_WorkbenchLeafPaneView> createState() => _WorkbenchLeafPaneViewState();
}

class _WorkbenchLeafPaneViewState extends State<_WorkbenchLeafPaneView> {
  WorkbenchDropZone? _hoverDropZone;
  final GlobalKey _bodyKey = GlobalKey();

  void _updateDropZone(Offset globalOffset) {
    final box = _bodyKey.currentContext?.findRenderObject() as RenderBox?;
    if (box == null || !box.hasSize) return;
    final local = box.globalToLocal(globalOffset);
    final zone = computeWorkbenchDropZone(local, box.size);
    if (zone != _hoverDropZone) {
      setState(() => _hoverDropZone = zone);
    }
  }

  Future<void> _showTabContextMenu(
    BuildContext context,
    Offset globalPos,
    WorkbenchTab tab,
  ) async {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final choice = await showMenu<String>(
      context: context,
      color: tokens.surface,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(YggRadii.md),
        side: BorderSide(color: tokens.borderStrong),
      ),
      position: RelativeRect.fromLTRB(
        globalPos.dx,
        globalPos.dy,
        globalPos.dx + 1,
        globalPos.dy + 1,
      ),
      items: <PopupMenuEntry<String>>[
        PopupMenuItem<String>(
          key: const Key('wb-tab-ctx-close'),
          value: 'close',
          height: 34,
          child: Text(l10n.wbTabMenuClose),
        ),
        if (widget.pane.tabs.length > 1)
          PopupMenuItem<String>(
            key: const Key('wb-tab-ctx-close-others'),
            value: 'close_others',
            height: 34,
            child: Text(l10n.wbTabMenuCloseOthers),
          ),
        const PopupMenuDivider(),
        PopupMenuItem<String>(
          key: const Key('wb-tab-ctx-split-right'),
          value: 'split_right',
          height: 34,
          child: Row(
            children: <Widget>[
              Icon(YggIcons.splitRight, size: 14, color: tokens.inkSecondary),
              const SizedBox(width: 8),
              Text(l10n.wbTabMenuSplitRight),
            ],
          ),
        ),
        PopupMenuItem<String>(
          key: const Key('wb-tab-ctx-split-down'),
          value: 'split_down',
          height: 34,
          child: Row(
            children: <Widget>[
              Icon(YggIcons.splitDown, size: 14, color: tokens.inkSecondary),
              const SizedBox(width: 8),
              Text(l10n.wbTabMenuSplitDown),
            ],
          ),
        ),
        if (widget.otherPaneId != null) ...<PopupMenuEntry<String>>[
          const PopupMenuDivider(),
          PopupMenuItem<String>(
            key: const Key('wb-tab-ctx-move-other'),
            value: 'move_other',
            height: 34,
            child: Row(
              children: <Widget>[
                Icon(YggIcons.arrowRight, size: 14, color: tokens.inkSecondary),
                const SizedBox(width: 8),
                Text(l10n.wbTabMenuMoveToOtherPane),
              ],
            ),
          ),
        ],
      ],
    );

    switch (choice) {
      case 'close':
        widget.onCloseTab(tab.id);
        break;
      case 'close_others':
        widget.onCloseOtherTabs(tab.id);
        break;
      case 'split_right':
        widget.onSplitPane(Axis.horizontal, tabId: tab.id);
        break;
      case 'split_down':
        widget.onSplitPane(Axis.vertical, tabId: tab.id);
        break;
      case 'move_other':
        if (widget.otherPaneId != null) {
          widget.onMoveTab(
            widget.pane.paneId,
            tab.id,
            widget.otherPaneId!,
            WorkbenchDropZone.center,
          );
        }
        break;
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final activeTab = widget.pane.activeTab;

    return Listener(
      behavior: HitTestBehavior.translucent,
      onPointerDown: (_) => widget.onFocusPane(),
      child: Container(
        key: Key('wb-pane-${widget.pane.paneId}'),
        color: tokens.canvas,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            // 34px 极简窗格标签栏
            _buildTabBar(context, l10n, tokens, activeTab),
            // 窗格主内容区 + 实时拖拽落区高亮
            Expanded(
              child: DragTarget<WorkbenchTabDragData>(
                onWillAcceptWithDetails: (_) => true,
                onMove: (DragTargetDetails<WorkbenchTabDragData> details) {
                  _updateDropZone(details.offset);
                },
                onLeave: (_) {
                  if (_hoverDropZone != null) {
                    setState(() => _hoverDropZone = null);
                  }
                },
                onAcceptWithDetails:
                    (DragTargetDetails<WorkbenchTabDragData> details) {
                      final zone = _hoverDropZone ?? WorkbenchDropZone.center;
                      setState(() => _hoverDropZone = null);
                      widget.onMoveTab(
                        details.data.sourcePaneId,
                        details.data.tab.id,
                        widget.pane.paneId,
                        zone,
                      );
                    },
                builder:
                    (
                      BuildContext ctx,
                      List<WorkbenchTabDragData?> candidateData,
                      List<dynamic> rejectedData,
                    ) {
                      return Stack(
                        key: _bodyKey,
                        fit: StackFit.expand,
                        children: <Widget>[
                          activeTab == null
                              ? _buildEmptyPane(context, l10n, tokens)
                              : widget.contentBuilder(
                                  context,
                                  widget.pane,
                                  activeTab,
                                ),
                          if (candidateData.isNotEmpty &&
                              _hoverDropZone != null)
                            _buildDropOverlay(
                              context,
                              l10n,
                              tokens,
                              _hoverDropZone!,
                            ),
                        ],
                      );
                    },
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildTabBar(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    WorkbenchTab? activeTab,
  ) {
    return Container(
      key: Key('wb-pane-tabbar-${widget.pane.paneId}'),
      height: 34,
      decoration: BoxDecoration(
        color: tokens.canvas,
        border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
      ),
      child: LayoutBuilder(
        builder: (BuildContext context, BoxConstraints tabBarConstraints) {
          final isNarrow = tabBarConstraints.maxWidth < 140;
          final hideActions = tabBarConstraints.maxWidth < 68;
          return Row(
            children: <Widget>[
              Expanded(
                child: DragTarget<WorkbenchTabDragData>(
              onWillAcceptWithDetails: (_) => true,
              onAcceptWithDetails:
                  (DragTargetDetails<WorkbenchTabDragData> details) {
                    widget.onMoveTab(
                      details.data.sourcePaneId,
                      details.data.tab.id,
                      widget.pane.paneId,
                      WorkbenchDropZone.center,
                    );
                  },
              builder:
                  (
                    BuildContext ctx,
                    List<WorkbenchTabDragData?> candidates,
                    List<dynamic> rejected,
                  ) {
                    return Container(
                      color: candidates.isNotEmpty
                          ? tokens.accentPrimarySoft
                          : Colors.transparent,
                      child: ListView.builder(
                        scrollDirection: Axis.horizontal,
                        itemCount: widget.pane.tabs.length,
                        itemBuilder: (BuildContext ctx, int idx) {
                          final tab = widget.pane.tabs[idx];
                          final selected = activeTab?.id == tab.id;
                          final dirty = widget.isTabDirty(tab);
                          final title = widget.tabTitleBuilder(tab);
                          final icon = widget.tabIconBuilder(tab);

                          final tabChip = GestureDetector(
                            onSecondaryTapDown: (TapDownDetails d) =>
                                _showTabContextMenu(
                                  context,
                                  d.globalPosition,
                                  tab,
                                ),
                            child: InkWell(
                              key: Key(
                                'wb-tab-${widget.pane.paneId}-${tab.id}',
                              ),
                              onTap: () => widget.onSelectTab(tab.id),
                              child: Container(
                                key: Key('ide-tab-${tab.filePath ?? tab.id}'),
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                ),
                                decoration: BoxDecoration(
                                  color: tokens.isGallery
                                      ? Colors.transparent
                                      : (selected
                                            ? tokens.surface
                                            : Colors.transparent),
                                  border: tokens.isGallery
                                      ? (selected
                                            ? Border(
                                                bottom: BorderSide(
                                                  color: tokens.inkPrimary,
                                                  width: 1.5,
                                                ),
                                              )
                                            : null)
                                      : Border(
                                          right: BorderSide(
                                            color: tokens.borderSubtle,
                                          ),
                                        ),
                                ),
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: <Widget>[
                                    Icon(
                                      icon,
                                      size: 13.5,
                                      color: selected
                                          ? tokens.accentPrimary
                                          : tokens.inkSecondary,
                                    ),
                                    const SizedBox(width: 6),
                                    Text(
                                      title,
                                      style: Theme.of(context)
                                          .textTheme
                                          .labelSmall
                                          ?.copyWith(
                                            fontSize: 12,
                                            color: selected
                                                ? tokens.inkPrimary
                                                : tokens.inkSecondary,
                                            fontWeight: selected
                                                ? FontWeight.w600
                                                : FontWeight.w400,
                                          ),
                                    ),
                                    if (dirty) ...<Widget>[
                                      const SizedBox(width: 5),
                                      Container(
                                        width: 6,
                                        height: 6,
                                        decoration: BoxDecoration(
                                          color: tokens.semanticWarning,
                                          shape: BoxShape.circle,
                                        ),
                                      ),
                                    ],
                                    const SizedBox(width: 5),
                                    InkWell(
                                      key: Key(
                                        'wb-tab-close-${widget.pane.paneId}-${tab.id}',
                                      ),
                                      borderRadius: BorderRadius.circular(4),
                                      onTap: () => widget.onCloseTab(tab.id),
                                      child: Padding(
                                        padding: const EdgeInsets.all(2),
                                        child: Icon(
                                          YggIcons.close,
                                          size: 12,
                                          color: tokens.inkTertiary,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          );

                          return Draggable<WorkbenchTabDragData>(
                            data: WorkbenchTabDragData(
                              sourcePaneId: widget.pane.paneId,
                              tab: tab,
                            ),
                            dragAnchorStrategy: pointerDragAnchorStrategy,
                            feedback: Material(
                              color: Colors.transparent,
                              child: Container(
                                height: 30,
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 10,
                                ),
                                decoration: BoxDecoration(
                                  color: tokens.surface,
                                  borderRadius: BorderRadius.circular(
                                    YggRadii.sm,
                                  ),
                                  border: Border.all(
                                    color: tokens.accentPrimary,
                                  ),
                                ),
                                child: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: <Widget>[
                                    Icon(
                                      icon,
                                      size: 13,
                                      color: tokens.accentPrimary,
                                    ),
                                    const SizedBox(width: 6),
                                    Text(
                                      title,
                                      style: Theme.of(context)
                                          .textTheme
                                          .labelSmall
                                          ?.copyWith(
                                            color: tokens.inkPrimary,
                                            fontWeight: FontWeight.w600,
                                          ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                            childWhenDragging: Opacity(
                              opacity: 0.4,
                              child: tabChip,
                            ),
                            child: tabChip,
                          );
                        },
                      ),
                    );
                  },
            ),
          ),
              // 窗格标签栏右侧：仅保留统一紧凑的「拆分 ▾」与（多窗格时）「关闭窗格」
              if (!hideActions)
                Padding(
                  padding: EdgeInsets.symmetric(horizontal: isNarrow ? 2 : 6),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      PopupMenuButton<Axis>(
                        key: Key('wb-pane-split-menu-${widget.pane.paneId}'),
                        tooltip: l10n.wbPaneSplitTooltip,
                        padding: EdgeInsets.zero,
                        color: tokens.surface,
                        surfaceTintColor: Colors.transparent,
                        elevation: 2,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(YggRadii.md),
                          side: BorderSide(color: tokens.borderSubtle),
                        ),
                        onSelected: (Axis axis) => widget.onSplitPane(axis),
                        itemBuilder: (BuildContext ctx) =>
                            <PopupMenuEntry<Axis>>[
                              PopupMenuItem<Axis>(
                                key: Key(
                                  'wb-pane-split-right-${widget.pane.paneId}',
                                ),
                                value: Axis.horizontal,
                                height: 34,
                                child: Row(
                                  children: <Widget>[
                                    Icon(
                                      YggIcons.splitRight,
                                      size: 14,
                                      color: tokens.inkSecondary,
                                    ),
                                    const SizedBox(width: 8),
                                    Text(l10n.wbPaneSplitRight),
                                  ],
                                ),
                              ),
                              PopupMenuItem<Axis>(
                                key: Key(
                                  'wb-pane-split-down-${widget.pane.paneId}',
                                ),
                                value: Axis.vertical,
                                height: 34,
                                child: Row(
                                  children: <Widget>[
                                    Icon(
                                      YggIcons.splitDown,
                                      size: 14,
                                      color: tokens.inkSecondary,
                                    ),
                                    const SizedBox(width: 8),
                                    Text(l10n.wbPaneSplitDown),
                                  ],
                                ),
                              ),
                            ],
                        child: Container(
                          height: 24,
                          padding: EdgeInsets.symmetric(
                            horizontal: isNarrow ? 5 : 7,
                          ),
                          decoration: BoxDecoration(
                            color: tokens.isGallery
                                ? tokens.tagBackground
                                : tokens.surfaceSubtle,
                            borderRadius: BorderRadius.circular(tokens.radiusSm),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: <Widget>[
                              Icon(
                                YggIcons.splitRight,
                                size: 12.5,
                                color: tokens.inkSecondary,
                              ),
                              if (!isNarrow) ...<Widget>[
                                const SizedBox(width: 4),
                                Text(
                                  l10n.wbPaneSplitLabel,
                                  style: Theme.of(context).textTheme.labelSmall
                                      ?.copyWith(
                                        fontSize: 11,
                                        color: tokens.inkSecondary,
                                      ),
                                ),
                                const SizedBox(width: 2),
                                Icon(
                                  YggIcons.chevronDown,
                                  size: 11.5,
                                  color: tokens.inkTertiary,
                                ),
                              ],
                            ],
                          ),
                        ),
                      ),
                      if (widget.totalPaneCount > 1) ...<Widget>[
                        const SizedBox(width: 3),
                        YggChromeIconButton(
                          key: Key('wb-pane-close-${widget.pane.paneId}'),
                          icon: YggIcons.close,
                          tooltip: l10n.wbPaneClosePane,
                          size: 24,
                          iconSize: 13.5,
                          onPressed: widget.onClosePane,
                        ),
                      ],
                    ],
                  ),
                ),
            ],
          );
        },
      ),
    );
  }

  Widget _buildEmptyPane(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final isMac = Theme.of(context).platform == TargetPlatform.macOS;
    final shortcut = isMac
        ? l10n.ideSearchShortcutHintMac
        : l10n.ideSearchShortcutHint;
    return Container(
      color: tokens.surface,
      child: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 320),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Icon(
                  YggIcons.world,
                  size: 32,
                  color: tokens.inkTertiary,
                ),
                const SizedBox(height: 10),
                Text(
                  l10n.wbPaneEmptyTitle,
                  style: Theme.of(context).textTheme.titleSmall?.copyWith(
                    color: tokens.inkPrimary,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  l10n.wbPaneEmptyHint(shortcut),
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: tokens.inkSecondary,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildDropOverlay(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    WorkbenchDropZone zone,
  ) {
    final Alignment alignment;
    final double widthFactor;
    final double heightFactor;
    final String label;

    switch (zone) {
      case WorkbenchDropZone.left:
        alignment = Alignment.centerLeft;
        widthFactor = 0.5;
        heightFactor = 1.0;
        label = l10n.wbDropLeftHint;
        break;
      case WorkbenchDropZone.right:
        alignment = Alignment.centerRight;
        widthFactor = 0.5;
        heightFactor = 1.0;
        label = l10n.wbDropRightHint;
        break;
      case WorkbenchDropZone.top:
        alignment = Alignment.topCenter;
        widthFactor = 1.0;
        heightFactor = 0.5;
        label = l10n.wbDropTopHint;
        break;
      case WorkbenchDropZone.bottom:
        alignment = Alignment.bottomCenter;
        widthFactor = 1.0;
        heightFactor = 0.5;
        label = l10n.wbDropBottomHint;
        break;
      case WorkbenchDropZone.center:
        alignment = Alignment.center;
        widthFactor = 1.0;
        heightFactor = 1.0;
        label = l10n.wbDropCenterHint;
        break;
    }

    return IgnorePointer(
      child: Align(
        alignment: alignment,
        child: FractionallySizedBox(
          widthFactor: widthFactor,
          heightFactor: heightFactor,
          child: Container(
            key: Key('wb-drop-overlay-${zone.name}'),
            margin: const EdgeInsets.all(6),
            decoration: BoxDecoration(
              color: tokens.accentPrimarySoft,
              borderRadius: BorderRadius.circular(YggRadii.md),
              border: Border.all(color: tokens.accentPrimary, width: 1.5),
            ),
            child: Center(
              child: Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 4,
                ),
                decoration: BoxDecoration(
                  color: tokens.surface,
                  borderRadius: BorderRadius.circular(YggRadii.pill),
                  border: Border.all(color: tokens.accentPrimary),
                ),
                child: Text(
                  label,
                  style: Theme.of(context).textTheme.labelSmall?.copyWith(
                    color: tokens.accentPrimary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
