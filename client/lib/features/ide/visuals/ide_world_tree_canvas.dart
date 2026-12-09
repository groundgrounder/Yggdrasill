import 'dart:math' as math;

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../../models/ide_visual_models.dart';
import '../../../theme/ygg_controls.dart';
import '../../../theme/ygg_icons.dart';
import '../../../theme/ygg_tokens.dart';

/// 4 档世界主树微缩密度模式（自动跟随缩放，或支持手动锁定）。
enum WorldTreeDensity { microDot, compactBlock, standardNode, detailCard }

WorldTreeDensity resolveAutoWorldTreeDensity(double scale) {
  if (scale < 0.28) return WorldTreeDensity.microDot;
  if (scale < 0.52) return WorldTreeDensity.compactBlock;
  if (scale < 0.85) return WorldTreeDensity.standardNode;
  return WorldTreeDensity.detailCard;
}

/// 桌面宽屏世界主树全景画布：
/// - 无级缩放（动态计算全览 fitScale 下限、一键全览、对数缩放滑块、鼠标滚轮以指针为锚点缩放）
/// - 4 档微缩密度自动/手动切换（744 文件《三国演义》零卡顿高帧率渲染）
/// - 顶部世界线筛选 + 关键词搜索高亮定位 + 右侧精炼详情卡一键「打开源码」
class IdeWorldTreeCanvas extends StatefulWidget {
  const IdeWorldTreeCanvas({
    super.key,
    required this.worldTree,
    required this.onOpenSource,
    this.initialSelectedNodeId,
    this.initialDensityOverride,
  });

  final IdeWorldTreeModel worldTree;
  final void Function(String file, int line) onOpenSource;
  final String? initialSelectedNodeId;
  final WorldTreeDensity? initialDensityOverride;

  @override
  State<IdeWorldTreeCanvas> createState() => _IdeWorldTreeCanvasState();
}

class _IdeWorldTreeCanvasState extends State<IdeWorldTreeCanvas> {
  final TransformationController _transformCtrl = TransformationController();
  final TextEditingController _searchCtrl = TextEditingController();

  String _selectedWorldline = '';
  String _searchQuery = '';
  String? _selectedNodeId;
  WorldTreeDensity? _manualDensity;
  double _currentScale = 0.72;
  double _fitScale = 0.22;
  bool _initialFitApplied = false;
  Size _lastViewport = Size.zero;

  static const double _colSpacing = 272.0;
  static const double _rowSpacing = 126.0;
  static const double _padX = 80.0;
  static const double _padY = 72.0;
  static const double _maxScale = 2.4;

  @override
  void initState() {
    super.initState();
    _manualDensity = widget.initialDensityOverride;
    _selectedNodeId =
        widget.initialSelectedNodeId ??
        (widget.worldTree.nodes.isNotEmpty
            ? widget.worldTree.nodes.first.id
            : null);
    _transformCtrl.addListener(_onTransformChanged);
  }

  @override
  void didUpdateWidget(covariant IdeWorldTreeCanvas oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.worldTree != widget.worldTree) {
      _initialFitApplied = false;
      if (_selectedNodeId == null && widget.worldTree.nodes.isNotEmpty) {
        _selectedNodeId = widget.worldTree.nodes.first.id;
      }
    }
  }

  @override
  void dispose() {
    _transformCtrl.removeListener(_onTransformChanged);
    _transformCtrl.dispose();
    _searchCtrl.dispose();
    super.dispose();
  }

  void _onTransformChanged() {
    final s = _transformCtrl.value.getMaxScaleOnAxis();
    if ((s - _currentScale).abs() > 0.005 && mounted) {
      setState(() => _currentScale = s);
    }
  }

  List<IdeWorldTreeNode> get _filteredNodes {
    return widget.worldTree.nodes.where((n) {
      if (_selectedWorldline.isNotEmpty &&
          n.worldlines.isNotEmpty &&
          !n.worldlines.contains(_selectedWorldline)) {
        return false;
      }
      return true;
    }).toList();
  }

  bool _matchesSearch(IdeWorldTreeNode node) {
    final q = _searchQuery.trim().toLowerCase();
    if (q.isEmpty) return false;
    return node.title.toLowerCase().contains(q) ||
        node.id.toLowerCase().contains(q) ||
        node.chainId.toLowerCase().contains(q) ||
        node.participants.any((p) => p.toLowerCase().contains(q));
  }

  Offset _nodePosition(IdeWorldTreeNode node) {
    return Offset(
      _padX + node.column * _colSpacing,
      _padY + node.row * _rowSpacing,
    );
  }

  Size _computeCanvasSize(List<IdeWorldTreeNode> nodes) {
    if (nodes.isEmpty) return const Size(1200, 720);
    var maxCol = 0;
    var maxRow = 0;
    for (final n in nodes) {
      if (n.column > maxCol) maxCol = n.column;
      if (n.row > maxRow) maxRow = n.row;
    }
    return Size(
      math.max(1200, _padX * 2 + (maxCol + 1) * _colSpacing),
      math.max(720, _padY * 2 + (maxRow + 1) * _rowSpacing),
    );
  }

  double _computeFitScale(Size viewport, Size canvasSize) {
    if (viewport.width <= 0 || viewport.height <= 0) return 0.5;
    final sx = (viewport.width - 32) / canvasSize.width;
    final sy = (viewport.height - 32) / canvasSize.height;
    return math.min(sx, sy).clamp(0.10, 1.0);
  }

  void _applyScaleAnchored(double nextScale, {Offset? viewportFocal}) {
    final minS = math.min(_fitScale * 0.75, 0.12);
    final clamped = nextScale.clamp(minS, _maxScale);
    final current = _transformCtrl.value;
    final oldScale = current.getMaxScaleOnAxis();
    if (oldScale <= 0) return;

    final focal =
        viewportFocal ?? Offset(_lastViewport.width / 2, _lastViewport.height / 2);
    final ratio = clamped / oldScale;
    final tx = current.storage[12];
    final ty = current.storage[13];
    final newTx = focal.dx - (focal.dx - tx) * ratio;
    final newTy = focal.dy - (focal.dy - ty) * ratio;

    final m = Matrix4.identity()
      ..storage[0] = clamped
      ..storage[5] = clamped
      ..storage[12] = newTx
      ..storage[13] = newTy;
    _transformCtrl.value = m;
    setState(() => _currentScale = clamped);
  }

  void _fitAll(Size viewport, Size canvasSize) {
    final fit = _computeFitScale(viewport, canvasSize);
    final tx = math.max(16.0, (viewport.width - canvasSize.width * fit) / 2);
    final ty = math.max(16.0, (viewport.height - canvasSize.height * fit) / 2);
    final m = Matrix4.identity()
      ..storage[0] = fit
      ..storage[5] = fit
      ..storage[12] = tx
      ..storage[13] = ty;
    _transformCtrl.value = m;
    setState(() {
      _fitScale = fit;
      _currentScale = fit;
    });
  }

  void _focusOnNode(IdeWorldTreeNode node) {
    final pos = _nodePosition(node);
    final targetScale = math.max(_currentScale, 0.72).clamp(0.55, 1.15);
    final tx = _lastViewport.width / 2 - (pos.dx + 100) * targetScale;
    final ty = _lastViewport.height / 2 - (pos.dy + 40) * targetScale;
    final m = Matrix4.identity()
      ..storage[0] = targetScale
      ..storage[5] = targetScale
      ..storage[12] = tx
      ..storage[13] = ty;
    _transformCtrl.value = m;
    setState(() {
      _selectedNodeId = node.id;
      _currentScale = targetScale;
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final nodes = _filteredNodes;
    final nodeMap = <String, IdeWorldTreeNode>{
      for (final n in nodes) n.id: n,
    };
    final visibleEdges = widget.worldTree.edges
        .where((e) => nodeMap.containsKey(e.from) && nodeMap.containsKey(e.to))
        .toList();
    final canvasSize = _computeCanvasSize(nodes);
    final effectiveDensity =
        _manualDensity ?? resolveAutoWorldTreeDensity(_currentScale);
    final selectedNode =
        _selectedNodeId != null ? nodeMap[_selectedNodeId!] : null;

    return Container(
      key: const Key('ide-vis-world-tree'),
      color: tokens.canvas,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          // 顶部统一收拢工具条：单一下拉密度选择 + 紧邻缩放组（- | 72% | + | 适应），窄窗格自动折叠次要文案零溢出
          Container(
            height: 42,
            padding: const EdgeInsets.symmetric(horizontal: 10),
            decoration: BoxDecoration(
              color: tokens.surfaceElevated,
              border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
            ),
            child: LayoutBuilder(
              builder: (BuildContext ctx, BoxConstraints barBox) {
                final narrow = barBox.maxWidth < 620;
                final showStats = barBox.maxWidth >= 780;
                final searchWidth = narrow ? 116.0 : 180.0;

                return Row(
                  children: <Widget>[
                    // 世界线筛选
                    if (widget.worldTree.worldlines.isNotEmpty) ...<Widget>[
                      YggCompactDropdown<String>(
                        key: const Key('ide-tree-worldline-filter'),
                        maxWidth: narrow ? 96 : 136,
                        value: _selectedWorldline,
                        onSelected: (String v) =>
                            setState(() => _selectedWorldline = v),
                        options: <YggDropdownOption<String>>[
                          YggDropdownOption<String>(
                            value: '',
                            label: l10n.ideVisAllWorldlines,
                          ),
                          for (final wl in widget.worldTree.worldlines)
                            YggDropdownOption<String>(
                              value: wl.id,
                              label: wl.name,
                            ),
                        ],
                      ),
                      const SizedBox(width: 6),
                    ],
                    // 搜索高亮定位
                    SizedBox(
                      width: searchWidth,
                      height: 28,
                      child: TextField(
                        key: const Key('ide-tree-search-input'),
                        controller: _searchCtrl,
                        onChanged: (String v) {
                          setState(() => _searchQuery = v);
                          if (v.trim().isNotEmpty) {
                            final hit = nodes.where(_matchesSearch).firstOrNull;
                            if (hit != null) {
                              _focusOnNode(hit);
                            }
                          }
                        },
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: tokens.inkPrimary,
                        ),
                        decoration: InputDecoration(
                          isDense: true,
                          filled: true,
                          fillColor: tokens.surface,
                          prefixIcon: Icon(
                            YggIcons.search,
                            size: 13.5,
                            color: tokens.inkTertiary,
                          ),
                          prefixIconConstraints: const BoxConstraints(
                            minWidth: 26,
                            minHeight: 26,
                          ),
                          hintText: l10n.ideVisSearchEventsHint,
                          hintStyle: TextStyle(
                            fontSize: 11,
                            color: tokens.inkTertiary,
                          ),
                          contentPadding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 5,
                          ),
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(YggRadii.sm),
                            borderSide: BorderSide(color: tokens.borderSubtle),
                          ),
                          enabledBorder: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(YggRadii.sm),
                            borderSide: BorderSide(color: tokens.borderSubtle),
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 6),
                    // 密度收拢为单一紧凑下拉菜单（密度：自动 ▾）
                    YggCompactDropdown<WorldTreeDensity?>(
                      key: const Key('ide-tree-density-dropdown'),
                      prefixLabel: narrow ? null : l10n.ideVisDensityPrefix,
                      maxWidth: narrow ? 88 : 132,
                      value: _manualDensity,
                      onSelected: (WorldTreeDensity? d) =>
                          setState(() => _manualDensity = d),
                      options: <YggDropdownOption<WorldTreeDensity?>>[
                        YggDropdownOption<WorldTreeDensity?>(
                          value: null,
                          label: l10n.ideVisDensityAutoShort,
                          itemKey: const Key('ide-tree-density-opt-auto'),
                        ),
                        YggDropdownOption<WorldTreeDensity?>(
                          value: WorldTreeDensity.microDot,
                          label: l10n.ideVisDensityMicroShort,
                          itemKey: const Key('ide-tree-density-opt-micro'),
                        ),
                        YggDropdownOption<WorldTreeDensity?>(
                          value: WorldTreeDensity.compactBlock,
                          label: l10n.ideVisDensityCompactShort,
                          itemKey: const Key('ide-tree-density-opt-compact'),
                        ),
                        YggDropdownOption<WorldTreeDensity?>(
                          value: WorldTreeDensity.standardNode,
                          label: l10n.ideVisDensityStandardShort,
                          itemKey: const Key('ide-tree-density-opt-standard'),
                        ),
                        YggDropdownOption<WorldTreeDensity?>(
                          value: WorldTreeDensity.detailCard,
                          label: l10n.ideVisDensityDetailShort,
                          itemKey: const Key('ide-tree-density-opt-detail'),
                        ),
                      ],
                    ),
                    const Spacer(),
                    if (showStats) ...<Widget>[
                      Text(
                        l10n.ideVisTreeStats(
                          nodes.length,
                          visibleEdges.length,
                        ),
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: tokens.inkSecondary,
                          fontFamily: 'Menlo',
                          fontFamilyFallback: kYggMonoFontFallback,
                          fontSize: 11,
                        ),
                      ),
                      const SizedBox(width: 8),
                    ],
                    // 紧邻无边框平面缩放控制组（- | 72% | + | 适应）
                    Container(
                      key: const Key('ide-tree-zoom-group'),
                      height: 28,
                      padding: const EdgeInsets.symmetric(horizontal: 2),
                      decoration: BoxDecoration(
                        color: tokens.surfaceSubtle,
                        borderRadius: BorderRadius.circular(YggRadii.sm),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: <Widget>[
                          Tooltip(
                            message: l10n.ideVisZoomOutTooltip,
                            child: InkWell(
                              key: const Key('ide-tree-zoom-out-btn'),
                              borderRadius: BorderRadius.circular(
                                YggRadii.sm - 2,
                              ),
                              onTap: () =>
                                  _applyScaleAnchored(_currentScale * 0.82),
                              child: SizedBox(
                                width: 24,
                                height: 24,
                                child: Icon(
                                  YggIcons.zoomOut,
                                  size: 13,
                                  color: tokens.inkSecondary,
                                ),
                              ),
                            ),
                          ),
                          Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 5),
                            child: Text(
                              '${(_currentScale * 100).round()}%',
                              style: Theme.of(context).textTheme.labelSmall
                                  ?.copyWith(
                                    fontSize: 11,
                                    color: tokens.inkPrimary,
                                    fontFamily: 'Menlo',
                                    fontFamilyFallback: kYggMonoFontFallback,
                                  ),
                            ),
                          ),
                          Tooltip(
                            message: l10n.ideVisZoomInTooltip,
                            child: InkWell(
                              key: const Key('ide-tree-zoom-in-btn'),
                              borderRadius: BorderRadius.circular(
                                YggRadii.sm - 2,
                              ),
                              onTap: () =>
                                  _applyScaleAnchored(_currentScale * 1.22),
                              child: SizedBox(
                                width: 24,
                                height: 24,
                                child: Icon(
                                  YggIcons.zoomIn,
                                  size: 13,
                                  color: tokens.inkSecondary,
                                ),
                              ),
                            ),
                          ),
                          Tooltip(
                            message: l10n.ideVisZoomFitAll,
                            child: InkWell(
                              key: const Key('ide-tree-fit-all-btn'),
                              borderRadius: BorderRadius.circular(
                                YggRadii.sm - 2,
                              ),
                              onTap: () => _fitAll(_lastViewport, canvasSize),
                              child: Padding(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 7,
                                  vertical: 4,
                                ),
                                child: Text(
                                  l10n.ideVisZoomFitShort,
                                  style: Theme.of(context).textTheme.labelSmall
                                      ?.copyWith(
                                        fontSize: 11,
                                        color: tokens.inkPrimary,
                                        fontWeight: FontWeight.w600,
                                      ),
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                );
              },
            ),
          ),
          // 画布主体 + 节点详情卡（宽屏右侧 300px；右侧分屏窄宽时底部按需展开）
          Expanded(
            child: nodes.isEmpty
                ? Center(
                    child: Text(
                      l10n.ideVisEmpty,
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        color: tokens.inkSecondary,
                      ),
                    ),
                  )
                : LayoutBuilder(
                    builder: (BuildContext ctx, BoxConstraints bodyBox) {
                      final showSideDetail = bodyBox.maxWidth >= 740;
                      final canvasWidget = LayoutBuilder(
                        builder: (BuildContext ctx, BoxConstraints constraints) {
                          final viewport = Size(
                            constraints.maxWidth,
                            constraints.maxHeight,
                          );
                          _lastViewport = viewport;
                          final computedFit =
                              _computeFitScale(viewport, canvasSize);
                          if (!_initialFitApplied && viewport.width > 0) {
                            _initialFitApplied = true;
                            _fitScale = computedFit;
                            WidgetsBinding.instance.addPostFrameCallback((_) {
                              if (!mounted) return;
                              // 默认以舒适可扫读缩放比例落地（或适配全览）
                              final initialScale = math
                                  .max(computedFit, 0.56)
                                  .clamp(0.24, 0.82);
                              _transformCtrl.value = Matrix4.identity()
                                ..storage[0] = initialScale
                                ..storage[5] = initialScale
                                ..storage[12] = 28.0
                                ..storage[13] = 24.0;
                              setState(() => _currentScale = initialScale);
                            });
                          }

                          return Listener(
                            onPointerSignal: (PointerSignalEvent signal) {
                              if (signal is PointerScrollEvent) {
                                final factor =
                                    signal.scrollDelta.dy > 0 ? 0.90 : 1.11;
                                _applyScaleAnchored(
                                  _currentScale * factor,
                                  viewportFocal: signal.localPosition,
                                );
                              }
                            },
                            child: InteractiveViewer(
                              key: const Key('ide-tree-interactive-viewer'),
                              transformationController: _transformCtrl,
                              constrained: false,
                              boundaryMargin: const EdgeInsets.all(420),
                              minScale: math.min(_fitScale * 0.75, 0.12),
                              maxScale: _maxScale,
                              child: SizedBox(
                                width: canvasSize.width,
                                height: canvasSize.height,
                                child: Stack(
                                  clipBehavior: Clip.none,
                                  children: <Widget>[
                                    Positioned.fill(
                                      child: CustomPaint(
                                        painter: _WorldTreeEdgePainter(
                                          nodes: nodeMap,
                                          edges: visibleEdges,
                                          positionOf: _nodePosition,
                                          density: effectiveDensity,
                                          selectedNodeId: _selectedNodeId,
                                          tokens: tokens,
                                        ),
                                      ),
                                    ),
                                    for (final node in nodes)
                                      _buildTreeNodeWidget(
                                        context,
                                        node,
                                        tokens,
                                        effectiveDensity,
                                        selected: node.id == _selectedNodeId,
                                        highlighted: _matchesSearch(node),
                                      ),
                                  ],
                                ),
                              ),
                            ),
                          );
                        },
                      );

                      if (showSideDetail) {
                        return Row(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: <Widget>[
                            Expanded(child: canvasWidget),
                            Container(
                              width: 300,
                              decoration: BoxDecoration(
                                color: tokens.surface,
                                border: Border(
                                  left: BorderSide(color: tokens.borderSubtle),
                                ),
                              ),
                              child: selectedNode == null
                                  ? Center(
                                      child: Padding(
                                        padding: const EdgeInsets.all(20),
                                        child: Text(
                                          l10n.ideVisSelectNodePrompt,
                                          textAlign: TextAlign.center,
                                          style: Theme.of(context)
                                              .textTheme
                                              .bodySmall
                                              ?.copyWith(
                                                color: tokens.inkSecondary,
                                              ),
                                        ),
                                      ),
                                    )
                                  : _buildNodeDetailPanel(
                                      context,
                                      l10n,
                                      tokens,
                                      selectedNode,
                                    ),
                            ),
                          ],
                        );
                      }

                      return Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: <Widget>[
                          Expanded(child: canvasWidget),
                          if (selectedNode != null)
                            Container(
                              height: 176,
                              decoration: BoxDecoration(
                                color: tokens.surface,
                                border: Border(
                                  top: BorderSide(color: tokens.borderSubtle),
                                ),
                              ),
                              child: _buildNodeDetailPanel(
                                context,
                                l10n,
                                tokens,
                                selectedNode,
                              ),
                            ),
                        ],
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildTreeNodeWidget(
    BuildContext context,
    IdeWorldTreeNode node,
    YggThemeTokens tokens,
    WorldTreeDensity density, {
    required bool selected,
    required bool highlighted,
  }) {
    final pos = _nodePosition(node);
    final accent = _accentForNode(node, tokens);
    final borderColor = selected
        ? tokens.accentPrimary
        : highlighted
        ? tokens.semanticWarning
        : tokens.borderSubtle;

    Widget body;
    switch (density) {
      case WorldTreeDensity.microDot:
        body = Tooltip(
          message: '${node.title} (${node.earliest})',
          child: Container(
            width: 24,
            height: 24,
            decoration: BoxDecoration(
              color: selected || highlighted
                  ? accent
                  : accent.withValues(alpha: 0.72),
              shape: BoxShape.circle,
              border: Border.all(
                color: selected ? tokens.inkPrimary : tokens.surface,
                width: selected ? 2.2 : 1.2,
              ),
            ),
          ),
        );
        break;
      case WorldTreeDensity.compactBlock:
        body = Container(
          width: 176,
          height: 40,
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(
            color: selected ? tokens.accentPrimarySoft : tokens.surface,
            borderRadius: BorderRadius.circular(YggRadii.sm),
            border: Border.all(
              color: borderColor,
              width: selected || highlighted ? 1.6 : 1,
            ),
          ),
          child: Row(
            children: <Widget>[
              Container(
                width: 4,
                height: 22,
                decoration: BoxDecoration(
                  color: accent,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  node.title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.labelMedium?.copyWith(
                    color: tokens.inkPrimary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
        );
        break;
      case WorldTreeDensity.standardNode:
        body = Container(
          width: 212,
          height: 76,
          padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 8),
          decoration: BoxDecoration(
            color: selected ? tokens.accentPrimarySoft : tokens.surface,
            borderRadius: BorderRadius.circular(YggRadii.md),
            border: Border.all(
              color: borderColor,
              width: selected || highlighted ? 1.6 : 1,
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: <Widget>[
              Row(
                children: <Widget>[
                  Container(
                    width: 7,
                    height: 7,
                    decoration: BoxDecoration(
                      color: accent,
                      shape: BoxShape.circle,
                    ),
                  ),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      node.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.labelMedium?.copyWith(
                        color: tokens.inkPrimary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
              ),
              Text(
                node.earliest.isNotEmpty ? node.earliest : node.id,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: tokens.inkTertiary,
                  fontFamily: 'Menlo',
                  fontFamilyFallback: kYggMonoFontFallback,
                  fontSize: 10.5,
                ),
              ),
              Row(
                children: <Widget>[
                  if (node.chainId.isNotEmpty)
                    Flexible(
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 5,
                          vertical: 1,
                        ),
                        decoration: BoxDecoration(
                          color: tokens.surfaceSubtle,
                          borderRadius: BorderRadius.circular(4),
                        ),
                        child: Text(
                          node.chainId,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.labelSmall
                              ?.copyWith(
                                fontSize: 10,
                                color: tokens.inkSecondary,
                              ),
                        ),
                      ),
                    ),
                  const Spacer(),
                  if (node.branches.length > 1)
                    Text(
                      '${node.branches.length}B',
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        fontSize: 10,
                        color: tokens.inkSecondary,
                        fontFamily: 'Menlo',
                      ),
                    ),
                ],
              ),
            ],
          ),
        );
        break;
      case WorldTreeDensity.detailCard:
        body = Container(
          width: 232,
          height: 102,
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: selected ? tokens.accentPrimarySoft : tokens.surface,
            borderRadius: BorderRadius.circular(YggRadii.md),
            border: Border.all(
              color: borderColor,
              width: selected || highlighted ? 1.8 : 1,
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Row(
                children: <Widget>[
                  Container(
                    width: 8,
                    height: 8,
                    decoration: BoxDecoration(
                      color: accent,
                      shape: BoxShape.circle,
                    ),
                  ),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      node.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.labelMedium?.copyWith(
                        color: tokens.inkPrimary,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  if (node.mainType.isNotEmpty)
                    Text(
                      node.mainType,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        fontSize: 10,
                        color: accent,
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 3),
              Text(
                node.earliest,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  fontSize: 10,
                  fontFamily: 'Menlo',
                  fontFamilyFallback: kYggMonoFontFallback,
                  color: tokens.inkTertiary,
                ),
              ),
              const SizedBox(height: 4),
              Expanded(
                child: Text(
                  node.summary,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    fontSize: 11,
                    height: 1.35,
                    color: tokens.inkSecondary,
                  ),
                ),
              ),
            ],
          ),
        );
        break;
    }

    return Positioned(
      left: pos.dx,
      top: pos.dy,
      child: GestureDetector(
        key: Key('ide-tree-node-${node.id}'),
        onTap: () => setState(() => _selectedNodeId = node.id),
        child: body,
      ),
    );
  }

  Color _accentForNode(IdeWorldTreeNode node, YggThemeTokens tokens) {
    if (!node.reachable) return tokens.semanticError;
    if (node.branches.length > 1) return tokens.semanticWarning;
    return tokens.inkSecondary;
  }

  Widget _buildNodeDetailPanel(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    IdeWorldTreeNode node,
  ) {
    return ListView(
      key: const Key('ide-tree-detail-panel'),
      padding: const EdgeInsets.all(14),
      children: <Widget>[
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    node.title,
                    style: Theme.of(context).textTheme.titleSmall?.copyWith(
                      color: tokens.inkPrimary,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  if (node.id != node.title) ...<Widget>[
                    const SizedBox(height: 3),
                    Text(
                      node.id,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        color: tokens.inkTertiary,
                        fontFamily: 'Menlo',
                        fontFamilyFallback: kYggMonoFontFallback,
                      ),
                    ),
                  ],
                ],
              ),
            ),
            if (node.file.isNotEmpty)
              OutlinedButton.icon(
                key: const Key('ide-tree-open-source-btn'),
                style: OutlinedButton.styleFrom(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 6,
                  ),
                  minimumSize: Size.zero,
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                ),
                onPressed: () => widget.onOpenSource(node.file, node.line),
                icon: const Icon(YggIcons.fileCode, size: 14),
                label: Text(
                  l10n.ideVisOpenSource,
                  style: const TextStyle(fontSize: 11.5),
                ),
              ),
          ],
        ),
        if (!node.reachable) ...<Widget>[
          const SizedBox(height: 8),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
            decoration: BoxDecoration(
              color: tokens.semanticError.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(YggRadii.sm),
            ),
            child: Text(
              l10n.ideVisNodeUnreachable,
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                color: tokens.semanticError,
              ),
            ),
          ),
        ],
        const SizedBox(height: 12),
        if (node.earliest.isNotEmpty || node.latest.isNotEmpty)
          _DetailBlock(
            title: l10n.ideVisNodeTimeRange,
            child: Text(
              node.latest.isNotEmpty && node.latest != node.earliest
                  ? '${node.earliest} → ${node.latest}'
                  : node.earliest,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                fontFamily: 'Menlo',
                fontFamilyFallback: kYggMonoFontFallback,
                color: tokens.inkPrimary,
              ),
            ),
          ),
        if (node.chainId.isNotEmpty)
          _DetailBlock(
            title: l10n.ideVisNodeChain,
            child: Text(
              node.chainId,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: tokens.inkPrimary,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        if (node.summary.isNotEmpty)
          _DetailBlock(
            title: l10n.ideVisNodeSummary,
            child: Text(
              node.summary,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                height: 1.55,
                color: tokens.inkPrimary,
              ),
            ),
          ),
        if (node.participants.isNotEmpty)
          _DetailBlock(
            title: l10n.ideVisNodeParticipants,
            child: Wrap(
              spacing: 6,
              runSpacing: 6,
              children: node.participants
                  .map(
                    (p) => Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 3,
                      ),
                      decoration: BoxDecoration(
                        color: tokens.surfaceSubtle,
                        borderRadius: BorderRadius.circular(YggRadii.pill),
                        border: Border.all(color: tokens.borderSubtle),
                      ),
                      child: Text(
                        p,
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: tokens.inkPrimary,
                        ),
                      ),
                    ),
                  )
                  .toList(),
            ),
          ),
        if (node.locations.isNotEmpty)
          _DetailBlock(
            title: l10n.ideVisNodeLocations,
            child: Text(
              node.locations.join(' · '),
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: tokens.inkSecondary,
              ),
            ),
          ),
        if (node.branches.isNotEmpty)
          _DetailBlock(
            title: l10n.ideVisNodeBranches(node.branches.length),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: node.branches.map((br) {
                final isDef = br.id == node.defaultBranch;
                return Container(
                  margin: const EdgeInsets.only(bottom: 6),
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: tokens.canvas,
                    borderRadius: BorderRadius.circular(YggRadii.sm),
                    border: Border.all(
                      color: isDef
                          ? tokens.borderStrong
                          : tokens.borderSubtle,
                    ),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Row(
                        children: <Widget>[
                          Text(
                            br.id,
                            style: Theme.of(context).textTheme.labelSmall
                                ?.copyWith(
                                  fontWeight: FontWeight.w600,
                                  color: tokens.inkPrimary,
                                ),
                          ),
                          if (isDef) ...<Widget>[
                            const SizedBox(width: 6),
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 5,
                                vertical: 1,
                              ),
                              decoration: BoxDecoration(
                                color: tokens.surfaceSubtle,
                                borderRadius: BorderRadius.circular(4),
                              ),
                              child: Text(
                                l10n.ideVisNodeDefaultBranch,
                                style: Theme.of(context).textTheme.labelSmall
                                    ?.copyWith(
                                      fontSize: 9.5,
                                      color: tokens.inkSecondary,
                                    ),
                              ),
                            ),
                          ],
                        ],
                      ),
                      if (br.result.isNotEmpty) ...<Widget>[
                        const SizedBox(height: 3),
                        Text(
                          br.result,
                          style: Theme.of(context).textTheme.bodySmall
                              ?.copyWith(
                                fontSize: 11.5,
                                color: tokens.inkSecondary,
                              ),
                        ),
                      ],
                    ],
                  ),
                );
              }).toList(),
            ),
          ),
      ],
    );
  }
}

class _WorldTreeEdgePainter extends CustomPainter {
  _WorldTreeEdgePainter({
    required this.nodes,
    required this.edges,
    required this.positionOf,
    required this.density,
    required this.selectedNodeId,
    required this.tokens,
  });

  final Map<String, IdeWorldTreeNode> nodes;
  final List<IdeWorldTreeEdge> edges;
  final Offset Function(IdeWorldTreeNode) positionOf;
  final WorldTreeDensity density;
  final String? selectedNodeId;
  final YggThemeTokens tokens;

  Size get _nodeSize {
    switch (density) {
      case WorldTreeDensity.microDot:
        return const Size(24, 24);
      case WorldTreeDensity.compactBlock:
        return const Size(176, 40);
      case WorldTreeDensity.standardNode:
        return const Size(212, 76);
      case WorldTreeDensity.detailCard:
        return const Size(232, 102);
    }
  }

  @override
  void paint(Canvas canvas, Size size) {
    final nSize = _nodeSize;
    for (final edge in edges) {
      final fromNode = nodes[edge.from];
      final toNode = nodes[edge.to];
      if (fromNode == null || toNode == null) continue;

      final p1 = positionOf(fromNode);
      final p2 = positionOf(toNode);
      final start = Offset(p1.dx + nSize.width, p1.dy + nSize.height / 2);
      final end = Offset(p2.dx, p2.dy + nSize.height / 2);

      final isAdjacent =
          selectedNodeId != null &&
          (edge.from == selectedNodeId || edge.to == selectedNodeId);

      Color strokeColor;
      if (edge.negative || edge.kind == 'mutex') {
        strokeColor = tokens.semanticError.withValues(
          alpha: isAdjacent ? 0.85 : 0.35,
        );
      } else if (edge.kind == 'branch') {
        strokeColor = tokens.semanticWarning.withValues(
          alpha: isAdjacent ? 0.85 : 0.38,
        );
      } else {
        strokeColor = tokens.inkSecondary.withValues(
          alpha: isAdjacent ? 0.85 : 0.28,
        );
      }

      final paint = Paint()
        ..color = strokeColor
        ..strokeWidth = isAdjacent ? 2.0 : 1.2
        ..style = PaintingStyle.stroke;

      final dx = (end.dx - start.dx).abs() * 0.45;
      final path = Path()
        ..moveTo(start.dx, start.dy)
        ..cubicTo(
          start.dx + dx,
          start.dy,
          end.dx - dx,
          end.dy,
          end.dx,
          end.dy,
        );
      canvas.drawPath(path, paint);
    }
  }

  @override
  bool shouldRepaint(covariant _WorldTreeEdgePainter oldDelegate) {
    return oldDelegate.edges != edges ||
        oldDelegate.density != density ||
        oldDelegate.selectedNodeId != selectedNodeId ||
        oldDelegate.tokens != tokens;
  }
}

class _DetailBlock extends StatelessWidget {
  const _DetailBlock({required this.title, required this.child});

  final String title;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            title,
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
              color: tokens.inkTertiary,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 5),
          child,
        ],
      ),
    );
  }
}
