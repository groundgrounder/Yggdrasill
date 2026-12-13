import 'package:flutter/widgets.dart';

import '../ide/visuals/ide_visuals_hub.dart';

/// 全平权工作台标签页类型：小说、游玩、六大世界观可视化与受管文件彻底平权，可置入任意窗格。
enum WorkbenchTabKind { novel, play, visual, file }

/// 拖拽标签落入目标窗格时的 5 向落区判定（中部合入，四周 25% 边缘触发拆分）。
enum WorkbenchDropZone { center, left, right, top, bottom }

/// 工作台单枚全平权标签页。
@immutable
class WorkbenchTab {
  const WorkbenchTab._({
    required this.id,
    required this.kind,
    this.visualTab,
    this.filePath,
  });

  factory WorkbenchTab.novel() =>
      const WorkbenchTab._(id: 'novel', kind: WorkbenchTabKind.novel);

  factory WorkbenchTab.play() =>
      const WorkbenchTab._(id: 'play', kind: WorkbenchTabKind.play);

  factory WorkbenchTab.visual(IdeVisualTab visualTab) => WorkbenchTab._(
    id: 'visual:${visualTab.name}',
    kind: WorkbenchTabKind.visual,
    visualTab: visualTab,
  );

  factory WorkbenchTab.file(String filePath) => WorkbenchTab._(
    id: 'file:$filePath',
    kind: WorkbenchTabKind.file,
    filePath: filePath,
  );

  final String id;
  final WorkbenchTabKind kind;
  final IdeVisualTab? visualTab;
  final String? filePath;

  /// 小说写作与沉浸游玩作为单实例托管视图，跨窗格移动时保持全局唯一以防止控制器冲突。
  bool get isSingletonView =>
      kind == WorkbenchTabKind.novel || kind == WorkbenchTabKind.play;

  @override
  bool operator ==(Object other) => other is WorkbenchTab && other.id == id;

  @override
  int get hashCode => id.hashCode;
}

/// 递归自由多窗格布局树节点。
@immutable
sealed class WorkbenchPaneNode {
  const WorkbenchPaneNode();
}

/// 叶子窗格：持有一组全平权标签与当前激活标签 ID。
@immutable
class PaneLeaf extends WorkbenchPaneNode {
  const PaneLeaf({
    required this.paneId,
    required this.tabs,
    required this.activeTabId,
  });

  final String paneId;
  final List<WorkbenchTab> tabs;
  final String? activeTabId;

  WorkbenchTab? get activeTab {
    if (activeTabId == null) return tabs.isEmpty ? null : tabs.first;
    for (final t in tabs) {
      if (t.id == activeTabId) return t;
    }
    return tabs.isEmpty ? null : tabs.first;
  }

  PaneLeaf copyWith({
    List<WorkbenchTab>? tabs,
    String? activeTabId,
    bool clearActiveTab = false,
  }) {
    return PaneLeaf(
      paneId: paneId,
      tabs: tabs ?? this.tabs,
      activeTabId: clearActiveTab ? null : (activeTabId ?? this.activeTabId),
    );
  }
}

/// 拆分节点：按水平或垂直方向将父空间切分为两个子窗格树。
@immutable
class PaneSplit extends WorkbenchPaneNode {
  const PaneSplit({
    required this.splitId,
    required this.axis,
    required this.ratio,
    required this.first,
    required this.second,
  });

  final String splitId;
  final Axis axis;
  final double ratio;
  final WorkbenchPaneNode first;
  final WorkbenchPaneNode second;

  PaneSplit copyWith({
    double? ratio,
    WorkbenchPaneNode? first,
    WorkbenchPaneNode? second,
  }) {
    return PaneSplit(
      splitId: splitId,
      axis: axis,
      ratio: (ratio ?? this.ratio).clamp(0.18, 0.82),
      first: first ?? this.first,
      second: second ?? this.second,
    );
  }
}

/// 拖拽跨窗格载荷。
@immutable
class WorkbenchTabDragData {
  const WorkbenchTabDragData({required this.sourcePaneId, required this.tab});

  final String sourcePaneId;
  final WorkbenchTab tab;
}

/// 根据指针在窗格内的相对坐标计算 5 向拖拽落区（四边各占 25% 边缘热区）。
WorkbenchDropZone computeWorkbenchDropZone(Offset localPosition, Size size) {
  if (size.width <= 0 || size.height <= 0) return WorkbenchDropZone.center;
  final rx = (localPosition.dx / size.width).clamp(0.0, 1.0);
  final ry = (localPosition.dy / size.height).clamp(0.0, 1.0);
  const edge = 0.25;

  final dLeft = rx;
  final dRight = 1.0 - rx;
  final dTop = ry;
  final dBottom = 1.0 - ry;
  final minEdge = <double>[
    dLeft,
    dRight,
    dTop,
    dBottom,
  ].reduce((a, b) => a < b ? a : b);
  if (minEdge > edge) return WorkbenchDropZone.center;
  if (minEdge == dLeft) return WorkbenchDropZone.left;
  if (minEdge == dRight) return WorkbenchDropZone.right;
  if (minEdge == dTop) return WorkbenchDropZone.top;
  return WorkbenchDropZone.bottom;
}

/// 自由多窗格完整不可变状态与纯树变换操作集。
@immutable
class WorkbenchLayoutState {
  const WorkbenchLayoutState({
    required this.root,
    required this.activePaneId,
    this.nextSeq = 2,
  });

  factory WorkbenchLayoutState.initial({
    List<WorkbenchTab> tabs = const <WorkbenchTab>[],
    String? activeTabId,
  }) {
    final resolvedActive =
        activeTabId ?? (tabs.isNotEmpty ? tabs.first.id : null);
    return WorkbenchLayoutState(
      root: PaneLeaf(
        paneId: 'pane-1',
        tabs: List<WorkbenchTab>.unmodifiable(tabs),
        activeTabId: resolvedActive,
      ),
      activePaneId: 'pane-1',
      nextSeq: 2,
    );
  }

  final WorkbenchPaneNode root;
  final String activePaneId;
  final int nextSeq;

  List<PaneLeaf> get leaves {
    final out = <PaneLeaf>[];
    void visit(WorkbenchPaneNode node) {
      switch (node) {
        case PaneLeaf():
          out.add(node);
        case PaneSplit(:final first, :final second):
          visit(first);
          visit(second);
      }
    }

    visit(root);
    return out;
  }

  int get paneCount => leaves.length;

  PaneLeaf get activePane => findLeaf(activePaneId) ?? leaves.first;

  WorkbenchTab? get activeTab => activePane.activeTab;

  PaneLeaf? findLeaf(String paneId) {
    for (final leaf in leaves) {
      if (leaf.paneId == paneId) return leaf;
    }
    return null;
  }

  /// 查找某标签首次出现的窗格 ID。
  String? findPaneContainingTab(String tabId) {
    for (final leaf in leaves) {
      if (leaf.tabs.any((t) => t.id == tabId)) {
        return leaf.paneId;
      }
    }
    return null;
  }

  /// 所有窗格中去重后的全部已开标签。
  List<WorkbenchTab> get allOpenTabs {
    final seen = <String>{};
    final out = <WorkbenchTab>[];
    for (final leaf in leaves) {
      for (final tab in leaf.tabs) {
        if (seen.add(tab.id)) out.add(tab);
      }
    }
    return out;
  }

  WorkbenchLayoutState focusPane(String paneId) {
    if (findLeaf(paneId) == null || paneId == activePaneId) return this;
    return WorkbenchLayoutState(
      root: root,
      activePaneId: paneId,
      nextSeq: nextSeq,
    );
  }

  WorkbenchLayoutState selectTab(String paneId, String tabId) {
    final nextRoot = _mapLeaf(root, paneId, (PaneLeaf leaf) {
      if (!leaf.tabs.any((t) => t.id == tabId)) return leaf;
      return leaf.copyWith(activeTabId: tabId);
    });
    return WorkbenchLayoutState(
      root: nextRoot,
      activePaneId: paneId,
      nextSeq: nextSeq,
    );
  }

  /// 在指定窗格（默认活跃窗格）打开或聚焦某标签；
  /// 若为单实例视图（小说/游玩）且已在其他窗格打开，且目标窗格非空时直接聚焦原窗格，
  /// 若目标窗格为空则迁移至该空窗格，避免冲突又顺手满足“先拆窗再点小说/游玩”。
  WorkbenchLayoutState openTab(WorkbenchTab tab, {String? targetPaneId}) {
    final paneId = targetPaneId ?? activePaneId;
    final targetLeaf = findLeaf(paneId) ?? leaves.first;

    if (tab.isSingletonView) {
      final existingPaneId = findPaneContainingTab(tab.id);
      if (existingPaneId != null && existingPaneId != targetLeaf.paneId) {
        if (targetLeaf.tabs.isEmpty) {
          return moveTab(
            fromPaneId: existingPaneId,
            tabId: tab.id,
            toPaneId: targetLeaf.paneId,
            zone: WorkbenchDropZone.center,
          );
        }
        return selectTab(existingPaneId, tab.id);
      }
    }

    final nextRoot = _mapLeaf(root, targetLeaf.paneId, (PaneLeaf leaf) {
      final exists = leaf.tabs.any((t) => t.id == tab.id);
      final nextTabs = exists
          ? leaf.tabs
          : List<WorkbenchTab>.unmodifiable(<WorkbenchTab>[...leaf.tabs, tab]);
      return leaf.copyWith(tabs: nextTabs, activeTabId: tab.id);
    });
    return WorkbenchLayoutState(
      root: nextRoot,
      activePaneId: targetLeaf.paneId,
      nextSeq: nextSeq,
    );
  }

  /// 将某标签直接拆分到指定窗格的右侧或下方新窗格打开。
  WorkbenchLayoutState openTabInSplit(
    WorkbenchTab tab, {
    required Axis axis,
    String? sourcePaneId,
    bool insertBefore = false,
  }) {
    final paneId = sourcePaneId ?? activePaneId;
    final sourceLeaf = findLeaf(paneId) ?? leaves.first;

    // 若为单实例视图且此前已在别的窗格打开，先从旧窗格移出（空叶将自动折叠）
    var working = this;
    if (tab.isSingletonView) {
      final existing = working.findPaneContainingTab(tab.id);
      if (existing != null) {
        final existingLeaf = working.findLeaf(existing)!;
        if (existingLeaf.paneId == sourceLeaf.paneId &&
            existingLeaf.tabs.length <= 1) {
          // 唯一标签就是它自身，拆分出一个空新窗格供用户接着放入其他页
          return working.splitPane(paneId, axis: axis);
        }
        working = working._removeTabKeepPaneIfTarget(
          existing,
          tab.id,
          keepPaneId: sourceLeaf.paneId,
        );
      }
    }

    final newPaneId = 'pane-${working.nextSeq}';
    final newSplitId = 'split-${working.nextSeq}';
    final newLeaf = PaneLeaf(
      paneId: newPaneId,
      tabs: List<WorkbenchTab>.unmodifiable(<WorkbenchTab>[tab]),
      activeTabId: tab.id,
    );

    final actualTargetId =
        working.findLeaf(paneId)?.paneId ?? working.leaves.first.paneId;

    final nextRoot = _replaceNode(working.root, actualTargetId, (PaneLeaf cur) {
      return PaneSplit(
        splitId: newSplitId,
        axis: axis,
        ratio: 0.5,
        first: insertBefore ? newLeaf : cur,
        second: insertBefore ? cur : newLeaf,
      );
    });

    return WorkbenchLayoutState(
      root: nextRoot,
      activePaneId: newPaneId,
      nextSeq: working.nextSeq + 1,
    );
  }

  /// 拆分指定窗格：
  /// - 若指定了 `tabId`（右键菜单拆分该标签）且原窗格有 ≥2 枚标签，则把该标签移入新窗格；
  /// - 若未指定 `tabId` 且原窗格有 ≥2 枚标签，则把当前活跃标签移入新窗格；
  /// - 若原窗格仅剩 1 枚非单实例标签（文件/可视化），则在两侧并排打开该标签便于对照；
  /// - 若原窗格为空或仅剩 1 枚单实例标签（小说/游玩），则创建并聚焦相邻新空窗格，方便立刻打开另一视图。
  WorkbenchLayoutState splitPane(
    String paneId, {
    required Axis axis,
    String? tabId,
  }) {
    final leaf = findLeaf(paneId);
    if (leaf == null) return this;

    final chosen = tabId != null
        ? leaf.tabs.where((t) => t.id == tabId).firstOrNull
        : leaf.activeTab;

    final newPaneId = 'pane-$nextSeq';
    final newSplitId = 'split-$nextSeq';

    PaneLeaf updatedSource = leaf;
    PaneLeaf newLeaf;

    if (chosen != null && leaf.tabs.length > 1) {
      final remaining = leaf.tabs.where((t) => t.id != chosen.id).toList();
      final nextSrcActive = leaf.activeTabId == chosen.id
          ? remaining.last.id
          : leaf.activeTabId;
      updatedSource = leaf.copyWith(
        tabs: List<WorkbenchTab>.unmodifiable(remaining),
        activeTabId: nextSrcActive,
      );
      newLeaf = PaneLeaf(
        paneId: newPaneId,
        tabs: List<WorkbenchTab>.unmodifiable(<WorkbenchTab>[chosen]),
        activeTabId: chosen.id,
      );
    } else if (chosen != null && !chosen.isSingletonView) {
      newLeaf = PaneLeaf(
        paneId: newPaneId,
        tabs: List<WorkbenchTab>.unmodifiable(<WorkbenchTab>[chosen]),
        activeTabId: chosen.id,
      );
    } else {
      newLeaf = PaneLeaf(
        paneId: newPaneId,
        tabs: const <WorkbenchTab>[],
        activeTabId: null,
      );
    }

    final nextRoot = _replaceNode(root, paneId, (_) {
      return PaneSplit(
        splitId: newSplitId,
        axis: axis,
        ratio: 0.5,
        first: updatedSource,
        second: newLeaf,
      );
    });

    return WorkbenchLayoutState(
      root: nextRoot,
      activePaneId: newPaneId,
      nextSeq: nextSeq + 1,
    );
  }

  /// 关闭指定窗格内的某标签；若为多窗格且关闭后窗格为空，自动收缩合并父节点。
  WorkbenchLayoutState closeTab(String paneId, String tabId) {
    final leaf = findLeaf(paneId);
    if (leaf == null) return this;
    final idx = leaf.tabs.indexWhere((t) => t.id == tabId);
    if (idx < 0) return this;

    final remaining = List<WorkbenchTab>.from(leaf.tabs)..removeAt(idx);
    if (remaining.isEmpty && paneCount > 1) {
      return closePane(paneId);
    }
    final nextActive = remaining.isEmpty
        ? null
        : (leaf.activeTabId == tabId
              ? remaining[idx > 0 ? idx - 1 : 0].id
              : leaf.activeTabId);

    final nextRoot = _mapLeaf(
      root,
      paneId,
      (PaneLeaf l) => l.copyWith(
        tabs: List<WorkbenchTab>.unmodifiable(remaining),
        activeTabId: nextActive,
        clearActiveTab: nextActive == null,
      ),
    );
    return WorkbenchLayoutState(
      root: nextRoot,
      activePaneId: activePaneId,
      nextSeq: nextSeq,
    );
  }

  /// 在所有窗格中移除指定 tabId（用于文件被删除或重命名）。
  WorkbenchLayoutState closeTabEverywhere(String tabId) {
    var state = this;
    for (final leaf in leaves) {
      if (leaf.tabs.any((t) => t.id == tabId)) {
        state = state.closeTab(leaf.paneId, tabId);
      }
    }
    return state;
  }

  WorkbenchLayoutState closeOtherTabs(String paneId, String keepTabId) {
    final leaf = findLeaf(paneId);
    if (leaf == null) return this;
    final kept = leaf.tabs.where((t) => t.id == keepTabId).toList();
    if (kept.isEmpty) return this;
    final nextRoot = _mapLeaf(
      root,
      paneId,
      (PaneLeaf l) => l.copyWith(
        tabs: List<WorkbenchTab>.unmodifiable(kept),
        activeTabId: keepTabId,
      ),
    );
    return WorkbenchLayoutState(
      root: nextRoot,
      activePaneId: paneId,
      nextSeq: nextSeq,
    );
  }

  /// 关闭整个窗格并自动折叠父级 `PaneSplit`；若仅剩最后一个窗格则清空其标签。
  WorkbenchLayoutState closePane(String paneId) {
    if (paneCount <= 1) {
      return WorkbenchLayoutState(
        root: PaneLeaf(
          paneId: leaves.first.paneId,
          tabs: const <WorkbenchTab>[],
          activeTabId: null,
        ),
        activePaneId: leaves.first.paneId,
        nextSeq: nextSeq,
      );
    }
    final collapsed = _removeLeafAndCollapse(root, paneId);
    if (collapsed == null) return this;
    final nextState = WorkbenchLayoutState(
      root: collapsed,
      activePaneId: activePaneId,
      nextSeq: nextSeq,
    );
    final resolvedActive = nextState.findLeaf(activePaneId) != null
        ? activePaneId
        : nextState.leaves.first.paneId;
    return WorkbenchLayoutState(
      root: collapsed,
      activePaneId: resolvedActive,
      nextSeq: nextSeq,
    );
  }

  /// 拖拽或右键菜单移动标签：
  /// - `zone == center`：合入目标窗格标签组并激活；
  /// - `zone == left/right/top/bottom`：按方向拆分目标窗格并置入该标签；
  /// - 源窗格移空后自动折叠合并父节点。
  WorkbenchLayoutState moveTab({
    required String fromPaneId,
    required String tabId,
    required String toPaneId,
    WorkbenchDropZone zone = WorkbenchDropZone.center,
  }) {
    final sourceLeaf = findLeaf(fromPaneId);
    final targetLeaf = findLeaf(toPaneId);
    if (sourceLeaf == null || targetLeaf == null) return this;

    final tab = sourceLeaf.tabs.where((t) => t.id == tabId).firstOrNull;
    if (tab == null) return this;

    // 同一窗格：center 为无操作；边缘区则拆分为新窗格
    if (fromPaneId == toPaneId) {
      if (zone == WorkbenchDropZone.center) {
        return selectTab(fromPaneId, tabId);
      }
      if (sourceLeaf.tabs.length <= 1) {
        return this;
      }
      final axis =
          (zone == WorkbenchDropZone.left || zone == WorkbenchDropZone.right)
          ? Axis.horizontal
          : Axis.vertical;
      final insertBefore =
          zone == WorkbenchDropZone.left || zone == WorkbenchDropZone.top;
      final afterRemove = closeTab(fromPaneId, tabId);
      return afterRemove.openTabInSplit(
        tab,
        axis: axis,
        sourcePaneId: fromPaneId,
        insertBefore: insertBefore,
      );
    }

    if (zone == WorkbenchDropZone.center) {
      // 先加入目标窗格，再从源窗格移除（自动折叠空窗格）
      final addedRoot = _mapLeaf(root, toPaneId, (PaneLeaf leaf) {
        final exists = leaf.tabs.any((t) => t.id == tab.id);
        final nextTabs = exists
            ? leaf.tabs
            : List<WorkbenchTab>.unmodifiable(<WorkbenchTab>[
                ...leaf.tabs,
                tab,
              ]);
        return leaf.copyWith(tabs: nextTabs, activeTabId: tab.id);
      });
      final intermediate = WorkbenchLayoutState(
        root: addedRoot,
        activePaneId: toPaneId,
        nextSeq: nextSeq,
      );
      return intermediate.closeTab(fromPaneId, tabId).focusPane(toPaneId);
    }

    // 跨窗格边缘拆分
    final axis =
        (zone == WorkbenchDropZone.left || zone == WorkbenchDropZone.right)
        ? Axis.horizontal
        : Axis.vertical;
    final insertBefore =
        zone == WorkbenchDropZone.left || zone == WorkbenchDropZone.top;

    final newPaneId = 'pane-$nextSeq';
    final newSplitId = 'split-$nextSeq';
    final newLeaf = PaneLeaf(
      paneId: newPaneId,
      tabs: List<WorkbenchTab>.unmodifiable(<WorkbenchTab>[tab]),
      activeTabId: tab.id,
    );

    final splitRoot = _replaceNode(root, toPaneId, (PaneLeaf cur) {
      return PaneSplit(
        splitId: newSplitId,
        axis: axis,
        ratio: 0.5,
        first: insertBefore ? newLeaf : cur,
        second: insertBefore ? cur : newLeaf,
      );
    });

    final withSplit = WorkbenchLayoutState(
      root: splitRoot,
      activePaneId: newPaneId,
      nextSeq: nextSeq + 1,
    );
    return withSplit.closeTab(fromPaneId, tabId).focusPane(newPaneId);
  }

  /// 更新某个拆分节点的分隔比例（供用户拖拽分隔条）。
  WorkbenchLayoutState updateSplitRatio(String splitId, double nextRatio) {
    WorkbenchPaneNode visit(WorkbenchPaneNode node) {
      switch (node) {
        case PaneLeaf():
          return node;
        case PaneSplit():
          if (node.splitId == splitId) {
            return node.copyWith(ratio: nextRatio);
          }
          return node.copyWith(
            first: visit(node.first),
            second: visit(node.second),
          );
      }
    }

    return WorkbenchLayoutState(
      root: visit(root),
      activePaneId: activePaneId,
      nextSeq: nextSeq,
    );
  }

  /// 返回除 `currentPaneId` 外的另一个窗格 ID（用于标签右键「移至另一窗格」）。
  String? findOtherPaneId(String currentPaneId) {
    for (final leaf in leaves) {
      if (leaf.paneId != currentPaneId) return leaf.paneId;
    }
    return null;
  }

  WorkbenchLayoutState _removeTabKeepPaneIfTarget(
    String paneId,
    String tabId, {
    required String keepPaneId,
  }) {
    if (paneId == keepPaneId) {
      final leaf = findLeaf(paneId)!;
      final remaining = leaf.tabs.where((t) => t.id != tabId).toList();
      final nextRoot = _mapLeaf(
        root,
        paneId,
        (PaneLeaf l) => l.copyWith(
          tabs: List<WorkbenchTab>.unmodifiable(remaining),
          activeTabId: remaining.isEmpty ? null : remaining.first.id,
          clearActiveTab: remaining.isEmpty,
        ),
      );
      return WorkbenchLayoutState(
        root: nextRoot,
        activePaneId: activePaneId,
        nextSeq: nextSeq,
      );
    }
    return closeTab(paneId, tabId);
  }

  static WorkbenchPaneNode _mapLeaf(
    WorkbenchPaneNode node,
    String paneId,
    PaneLeaf Function(PaneLeaf leaf) transform,
  ) {
    switch (node) {
      case PaneLeaf():
        return node.paneId == paneId ? transform(node) : node;
      case PaneSplit():
        return node.copyWith(
          first: _mapLeaf(node.first, paneId, transform),
          second: _mapLeaf(node.second, paneId, transform),
        );
    }
  }

  static WorkbenchPaneNode _replaceNode(
    WorkbenchPaneNode node,
    String paneId,
    WorkbenchPaneNode Function(PaneLeaf leaf) replacement,
  ) {
    switch (node) {
      case PaneLeaf():
        return node.paneId == paneId ? replacement(node) : node;
      case PaneSplit():
        return node.copyWith(
          first: _replaceNode(node.first, paneId, replacement),
          second: _replaceNode(node.second, paneId, replacement),
        );
    }
  }

  static WorkbenchPaneNode? _removeLeafAndCollapse(
    WorkbenchPaneNode node,
    String paneId,
  ) {
    switch (node) {
      case PaneLeaf():
        return node.paneId == paneId ? null : node;
      case PaneSplit():
        final nextFirst = _removeLeafAndCollapse(node.first, paneId);
        final nextSecond = _removeLeafAndCollapse(node.second, paneId);
        if (nextFirst == null) return nextSecond;
        if (nextSecond == null) return nextFirst;
        return node.copyWith(first: nextFirst, second: nextSecond);
    }
  }
}
