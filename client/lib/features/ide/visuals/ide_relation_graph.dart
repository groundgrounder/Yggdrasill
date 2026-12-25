import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../../l10n/app_localizations.dart';
import '../../../models/ide_visual_models.dart';
import '../../../theme/ygg_controls.dart';
import '../../../theme/ygg_icons.dart';
import '../../../theme/ygg_tokens.dart';

/// 高中心度关系图边标签防重叠策略：
/// 当聚焦节点邻接边超过 10 条且画布缩放比例低于 1.15 时，自动隐藏密集边中点标签；
/// 仅在放大至 ≥ 1.15 或悬停/选中某条具体边时高亮绘制该边标签，避免中心枢纽文字叠压。
bool shouldPaintRelationEdgeLabel({
  required int adjacentEdgeCount,
  required double scale,
  required bool isEdgeHighlighted,
}) {
  if (isEdgeHighlighted) return true;
  if (adjacentEdgeCount > 10 && scale < 1.15) return false;
  return true;
}

/// 桌面宽屏交互式关系图画布：
/// - 区分角色组 / 势力 / 核心事件 / 地点四类实体节点与柔和贝塞尔曲线连线
/// - 支持拖拽平移缩放、点击任意实体聚焦高亮其一跳邻接并淡化无关节点、按关系类型筛选与「打开源码」
class IdeRelationGraphView extends StatefulWidget {
  const IdeRelationGraphView({
    super.key,
    required this.graph,
    required this.onOpenSource,
    this.initialFocusedNodeId,
  });

  final IdeRelationGraphModel graph;
  final void Function(String file, int line) onOpenSource;
  @visibleForTesting
  final String? initialFocusedNodeId;

  @override
  State<IdeRelationGraphView> createState() => _IdeRelationGraphViewState();
}

class _IdeRelationGraphViewState extends State<IdeRelationGraphView> {
  final TransformationController _transformCtrl = TransformationController();
  final TextEditingController _searchCtrl = TextEditingController();

  String _relationFilter = 'all';
  String _searchQuery = '';
  String? _focusedNodeId;
  String? _hoveredEdgeId;
  String? _selectedEdgeId;
  double _currentScale = 1.0;
  bool _initialPositioned = false;

  static const Size _canvasSize = Size(1600, 1120);

  @override
  void initState() {
    super.initState();
    _focusedNodeId = widget.initialFocusedNodeId;
    _transformCtrl.addListener(_onTransformChanged);
  }

  @override
  void dispose() {
    _transformCtrl.removeListener(_onTransformChanged);
    _transformCtrl.dispose();
    _searchCtrl.dispose();
    super.dispose();
  }

  void _onTransformChanged() {
    final next = _transformCtrl.value.getMaxScaleOnAxis();
    if ((next - _currentScale).abs() > 0.01 && mounted) {
      setState(() => _currentScale = next);
    }
  }

  List<IdeRelationEdge> get _filteredEdges {
    return widget.graph.edges.where((e) {
      if (_relationFilter == 'all') return true;
      return e.relationType == _relationFilter;
    }).toList();
  }

  Set<String> _oneHopNeighborIds(String focusId, List<IdeRelationEdge> edges) {
    final set = <String>{focusId};
    for (final e in edges) {
      if (e.from == focusId) set.add(e.to);
      if (e.to == focusId) set.add(e.from);
    }
    return set;
  }

  String _typeLabel(AppLocalizations l10n, String type) {
    switch (type) {
      case 'group':
        return l10n.ideVisRelTypeGroup;
      case 'faction':
        return l10n.ideVisRelTypeFaction;
      case 'event':
        return l10n.ideVisRelTypeEvent;
      default:
        return l10n.ideVisRelTypeLocation;
    }
  }

  Color _typeColor(YggThemeTokens tokens, String type) {
    switch (type) {
      case 'group':
        return tokens.accentPrimary;
      case 'faction':
        return tokens.semanticWarning;
      case 'event':
        return tokens.semanticInfo;
      default:
        return tokens.inkSecondary;
    }
  }

  IconData _typeIcon(String type) {
    switch (type) {
      case 'group':
        return YggIcons.character;
      case 'faction':
        return YggIcons.faction;
      case 'event':
        return YggIcons.event;
      default:
        return YggIcons.location;
    }
  }

  void _resetView(Size viewport) {
    final sx = (viewport.width - 24) / _canvasSize.width;
    final sy = (viewport.height - 24) / _canvasSize.height;
    final fit = math.min(sx, sy).clamp(0.45, 0.92);
    final tx = math.max(12.0, (viewport.width - _canvasSize.width * fit) / 2);
    final ty = math.max(12.0, (viewport.height - _canvasSize.height * fit) / 2);
    _transformCtrl.value = Matrix4.identity()
      ..storage[0] = fit
      ..storage[5] = fit
      ..storage[12] = tx
      ..storage[13] = ty;
    _currentScale = fit;
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    final edges = _filteredEdges;
    final nodeMap = <String, IdeRelationNode>{
      for (final n in widget.graph.nodes) n.id: n,
    };
    final focusedNode =
        _focusedNodeId != null ? nodeMap[_focusedNodeId!] : null;
    final focusedSet = focusedNode != null
        ? _oneHopNeighborIds(focusedNode.id, edges)
        : const <String>{};
    final adjacentEdges = focusedNode == null
        ? const <IdeRelationEdge>[]
        : edges
            .where((e) => e.from == focusedNode.id || e.to == focusedNode.id)
            .toList();

    return Container(
      key: const Key('ide-vis-relation-graph'),
      color: tokens.canvas,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          // 顶部统一收拢工具条（5 类关系筛选项收拢为单一紧凑下拉，窄分屏零溢出）
          Container(
            height: 42,
            padding: const EdgeInsets.symmetric(horizontal: 10),
            decoration: BoxDecoration(
              color: tokens.surfaceElevated,
              border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
            ),
            child: LayoutBuilder(
              builder: (BuildContext ctx, BoxConstraints barBox) {
                final narrow = barBox.maxWidth < 560;
                return Row(
                  children: <Widget>[
                    YggCompactDropdown<String>(
                      key: const Key('ide-rel-filter-dropdown'),
                      prefixLabel: narrow ? null : l10n.ideVisRelFilterPrefix,
                      maxWidth: narrow ? 112 : 168,
                      value: _relationFilter,
                      onSelected: (String v) =>
                          setState(() => _relationFilter = v),
                      options: <YggDropdownOption<String>>[
                        YggDropdownOption<String>(
                          value: 'all',
                          label: l10n.ideVisRelFilterAll,
                          itemKey: const Key('ide-rel-filter-all'),
                        ),
                        YggDropdownOption<String>(
                          value: 'character_relation',
                          label: l10n.ideVisRelFilterCharacter,
                          itemKey: const Key('ide-rel-filter-char'),
                        ),
                        YggDropdownOption<String>(
                          value: 'co_occurrence',
                          label: l10n.ideVisRelFilterCoOccur,
                          itemKey: const Key('ide-rel-filter-cooccur'),
                        ),
                        YggDropdownOption<String>(
                          value: 'event_participation',
                          label: l10n.ideVisRelFilterEvent,
                          itemKey: const Key('ide-rel-filter-event'),
                        ),
                        YggDropdownOption<String>(
                          value: 'affiliation',
                          label: l10n.ideVisRelFilterAffiliation,
                          itemKey: const Key('ide-rel-filter-aff'),
                        ),
                      ],
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: ConstrainedBox(
                        constraints: const BoxConstraints(maxWidth: 220),
                        child: SizedBox(
                          height: 28,
                          child: TextField(
                            key: const Key('ide-rel-search-input'),
                            controller: _searchCtrl,
                            onChanged: (String v) {
                              setState(() {
                                _searchQuery = v.trim().toLowerCase();
                                if (_searchQuery.isNotEmpty) {
                                  final hit = widget.graph.nodes
                                      .where(
                                        (n) =>
                                            n.label.toLowerCase().contains(
                                              _searchQuery,
                                            ) ||
                                            n.entityId.toLowerCase().contains(
                                              _searchQuery,
                                            ),
                                      )
                                      .firstOrNull;
                                  if (hit != null) {
                                    _focusedNodeId = hit.id;
                                    _selectedEdgeId = null;
                                  }
                                }
                              });
                            },
                            style: Theme.of(context).textTheme.labelSmall
                                ?.copyWith(color: tokens.inkPrimary),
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
                              hintText: l10n.ideVisRelSearchHint,
                              hintStyle: TextStyle(
                                fontSize: 11,
                                color: tokens.inkTertiary,
                              ),
                              contentPadding: const EdgeInsets.symmetric(
                                horizontal: 8,
                                vertical: 5,
                              ),
                              border: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(
                                  YggRadii.sm,
                                ),
                                borderSide: BorderSide(
                                  color: tokens.borderSubtle,
                                ),
                              ),
                              enabledBorder: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(
                                  YggRadii.sm,
                                ),
                                borderSide: BorderSide(
                                  color: tokens.borderSubtle,
                                ),
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                    if (focusedNode != null) ...<Widget>[
                      const SizedBox(width: 8),
                      if (!narrow)
                        Flexible(
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 3,
                            ),
                            decoration: BoxDecoration(
                              color: tokens.accentPrimarySoft,
                              borderRadius: BorderRadius.circular(
                                YggRadii.pill,
                              ),
                            ),
                            child: Text(
                              l10n.ideVisRelFocusHint(
                                focusedNode.label,
                                adjacentEdges.length,
                              ),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: Theme.of(context).textTheme.labelSmall
                                  ?.copyWith(
                                    color: tokens.accentPrimary,
                                    fontWeight: FontWeight.w600,
                                  ),
                            ),
                          ),
                        ),
                      const SizedBox(width: 4),
                      TextButton(
                        key: const Key('ide-rel-clear-focus-btn'),
                        style: TextButton.styleFrom(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 7,
                            vertical: 3,
                          ),
                          minimumSize: Size.zero,
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        ),
                        onPressed: () => setState(() {
                          _focusedNodeId = null;
                          _selectedEdgeId = null;
                          _hoveredEdgeId = null;
                        }),
                        child: Text(
                          l10n.ideVisRelClearFocus,
                          style: Theme.of(context).textTheme.labelSmall
                              ?.copyWith(color: tokens.inkSecondary),
                        ),
                      ),
                    ],
                  ],
                );
              },
            ),
          ),
          // 画布 + 邻接详情栏（宽窗格右侧 280px；窄分屏 <720px 自动叠到底部零溢出）
          Expanded(
            child: widget.graph.nodes.isEmpty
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
                      final showSidePanel = bodyBox.maxWidth >= 720;
                      final canvasWidget = LayoutBuilder(
                        builder: (BuildContext ctx, BoxConstraints c) {
                          final viewport = Size(c.maxWidth, c.maxHeight);
                          if (!_initialPositioned && viewport.width > 0) {
                            _initialPositioned = true;
                            WidgetsBinding.instance.addPostFrameCallback((_) {
                              if (mounted) _resetView(viewport);
                            });
                          }
                          return InteractiveViewer(
                            transformationController: _transformCtrl,
                            constrained: false,
                            boundaryMargin: const EdgeInsets.all(240),
                            minScale: 0.35,
                            maxScale: 2.2,
                            child: SizedBox(
                              width: _canvasSize.width,
                              height: _canvasSize.height,
                              child: Stack(
                                clipBehavior: Clip.none,
                                children: <Widget>[
                                  Positioned.fill(
                                    child: CustomPaint(
                                      painter: _RelationEdgePainter(
                                        nodeMap: nodeMap,
                                        edges: edges,
                                        focusedNodeId: _focusedNodeId,
                                        adjacentEdgeCount: adjacentEdges.length,
                                        scale: _currentScale,
                                        highlightedEdgeId:
                                            _hoveredEdgeId ?? _selectedEdgeId,
                                        tokens: tokens,
                                        labelFontFamily: Theme.of(
                                          context,
                                        ).textTheme.labelSmall?.fontFamily,
                                        labelFontFamilyFallback:
                                            Theme.of(context)
                                                .textTheme
                                                .labelSmall
                                                ?.fontFamilyFallback ??
                                            yggUiFontFallback(
                                              platform: Theme.of(
                                                context,
                                              ).platform,
                                            ),
                                      ),
                                    ),
                                  ),
                                  for (final node in widget.graph.nodes)
                                    _buildRelNode(
                                      context,
                                      node,
                                      tokens,
                                      isFocused: node.id == _focusedNodeId,
                                      isNeighbor:
                                          focusedNode == null ||
                                          focusedSet.contains(node.id),
                                    ),
                                ],
                              ),
                            ),
                          );
                        },
                      );

                      final detailBody = focusedNode == null
                          ? _buildLegendAndPrompt(context, l10n, tokens)
                          : _buildFocusedNodePanel(
                              context,
                              l10n,
                              tokens,
                              focusedNode,
                              adjacentEdges,
                              nodeMap,
                            );

                      if (showSidePanel) {
                        return Row(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: <Widget>[
                            Expanded(child: canvasWidget),
                            Container(
                              width: 280,
                              decoration: BoxDecoration(
                                color: tokens.surface,
                                border: Border(
                                  left: BorderSide(color: tokens.borderSubtle),
                                ),
                              ),
                              child: detailBody,
                            ),
                          ],
                        );
                      }

                      return Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: <Widget>[
                          Expanded(child: canvasWidget),
                          if (focusedNode != null)
                            Container(
                              height: 176,
                              decoration: BoxDecoration(
                                color: tokens.surface,
                                border: Border(
                                  top: BorderSide(color: tokens.borderSubtle),
                                ),
                              ),
                              child: detailBody,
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

  Widget _buildRelNode(
    BuildContext context,
    IdeRelationNode node,
    YggThemeTokens tokens, {
    required bool isFocused,
    required bool isNeighbor,
  }) {
    final accent = _typeColor(tokens, node.type);
    final opacity = isNeighbor ? 1.0 : 0.16;

    return Positioned(
      left: node.x - 56,
      top: node.y - 18,
      child: Opacity(
        opacity: opacity,
        child: GestureDetector(
          key: Key('ide-rel-node-${node.id}'),
          onTap: () {
            setState(() {
              _focusedNodeId = _focusedNodeId == node.id ? null : node.id;
            });
          },
          child: Container(
            constraints: const BoxConstraints(minWidth: 88, maxWidth: 152),
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: BoxDecoration(
              color: isFocused
                  ? accent.withValues(alpha: 0.16)
                  : tokens.surface,
              borderRadius: BorderRadius.circular(
                node.type == 'group' ? YggRadii.pill : YggRadii.md,
              ),
              border: Border.all(
                color: isFocused ? accent : accent.withValues(alpha: 0.45),
                width: isFocused ? 2.0 : 1.0,
              ),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Icon(_typeIcon(node.type), size: 13.5, color: accent),
                const SizedBox(width: 5),
                Flexible(
                  child: Text(
                    node.label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: tokens.inkPrimary,
                      fontWeight: isFocused ? FontWeight.w700 : FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildLegendAndPrompt(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final types = <String>['group', 'faction', 'event', 'location'];
    return Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            l10n.ideVisRelationGraph,
            style: Theme.of(context).textTheme.titleSmall?.copyWith(
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 8),
          Text(
            l10n.ideVisSelectNodePrompt,
            style: Theme.of(context).textTheme.bodySmall?.copyWith(
              color: tokens.inkSecondary,
              height: 1.5,
            ),
          ),
          const SizedBox(height: 16),
          for (final t in types)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Row(
                children: <Widget>[
                  Icon(_typeIcon(t), size: 15, color: _typeColor(tokens, t)),
                  const SizedBox(width: 8),
                  Text(
                    _typeLabel(l10n, t),
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: tokens.inkPrimary,
                    ),
                  ),
                  const Spacer(),
                  Text(
                    '${widget.graph.nodes.where((n) => n.type == t).length}',
                    style: yggMonoTextStyle(
                      base: Theme.of(context).textTheme.labelSmall,
                      platform: Theme.of(context).platform,
                      color: tokens.inkTertiary,
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildFocusedNodePanel(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    IdeRelationNode node,
    List<IdeRelationEdge> adjacentEdges,
    Map<String, IdeRelationNode> nodeMap,
  ) {
    final accent = _typeColor(tokens, node.type);
    return ListView(
      padding: const EdgeInsets.all(14),
      children: <Widget>[
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 7,
                      vertical: 2,
                    ),
                    decoration: BoxDecoration(
                      color: accent.withValues(alpha: 0.14),
                      borderRadius: BorderRadius.circular(4),
                    ),
                    child: Text(
                      _typeLabel(l10n, node.type),
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        color: accent,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    node.label,
                    style: Theme.of(context).textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  if (node.subtitle.isNotEmpty) ...<Widget>[
                    const SizedBox(height: 3),
                    Text(
                      node.subtitle,
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: tokens.inkSecondary,
                      ),
                    ),
                  ],
                ],
              ),
            ),
            if (node.file.isNotEmpty)
              OutlinedButton.icon(
                key: const Key('ide-rel-open-source-btn'),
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
        const SizedBox(height: 14),
        Text(
          '${l10n.ideVisRelNeighborsTitle} (${adjacentEdges.length})',
          style: Theme.of(context).textTheme.labelSmall?.copyWith(
            color: tokens.inkTertiary,
            fontWeight: FontWeight.w600,
          ),
        ),
        if (adjacentEdges.length > 10 && _currentScale < 1.15) ...<Widget>[
          const SizedBox(height: 6),
          Container(
            key: const Key('ide-rel-dense-labels-hint'),
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
            decoration: BoxDecoration(
              color: tokens.surfaceElevated,
              borderRadius: BorderRadius.circular(YggRadii.sm),
              border: Border.all(color: tokens.borderSubtle),
            ),
            child: Text(
              l10n.ideVisRelDenseLabelsHint,
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                fontSize: 10.5,
                color: tokens.inkSecondary,
                height: 1.4,
              ),
            ),
          ),
        ],
        const SizedBox(height: 8),
        for (final edge in adjacentEdges)
          Builder(
            builder: (BuildContext ctx) {
              final peerId = edge.from == node.id ? edge.to : edge.from;
              final peer = nodeMap[peerId];
              if (peer == null) return const SizedBox.shrink();
              final isHighlighted =
                  _hoveredEdgeId == edge.id || _selectedEdgeId == edge.id;
              return MouseRegion(
                onEnter: (_) => setState(() => _hoveredEdgeId = edge.id),
                onExit: (_) {
                  if (_hoveredEdgeId == edge.id) {
                    setState(() => _hoveredEdgeId = null);
                  }
                },
                child: InkWell(
                  key: Key('ide-rel-edge-row-${edge.id}'),
                  borderRadius: BorderRadius.circular(YggRadii.sm),
                  onTap: () => setState(() {
                    if (_selectedEdgeId == edge.id) {
                      _focusedNodeId = peer.id;
                      _selectedEdgeId = null;
                    } else {
                      _selectedEdgeId = edge.id;
                    }
                  }),
                  child: Container(
                    margin: const EdgeInsets.only(bottom: 6),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 9,
                      vertical: 7,
                    ),
                    decoration: BoxDecoration(
                      color: isHighlighted
                          ? tokens.accentPrimarySoft
                          : tokens.canvas,
                      borderRadius: BorderRadius.circular(YggRadii.sm),
                      border: Border.all(
                        color: isHighlighted
                            ? tokens.borderStrong
                            : tokens.borderSubtle,
                      ),
                    ),
                    child: Row(
                      children: <Widget>[
                        Icon(
                          _typeIcon(peer.type),
                          size: 13.5,
                          color: _typeColor(tokens, peer.type),
                        ),
                        const SizedBox(width: 7),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              Text(
                                peer.label,
                                style: Theme.of(context).textTheme.labelSmall
                                    ?.copyWith(
                                      color: tokens.inkPrimary,
                                      fontWeight: FontWeight.w600,
                                    ),
                              ),
                              if (edge.label.isNotEmpty)
                                Text(
                                  edge.label,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: Theme.of(context).textTheme.labelSmall
                                      ?.copyWith(
                                        fontSize: 10.5,
                                        color: tokens.inkSecondary,
                                      ),
                                ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              );
            },
          ),
      ],
    );
  }
}

class _RelationEdgePainter extends CustomPainter {
  _RelationEdgePainter({
    required this.nodeMap,
    required this.edges,
    required this.focusedNodeId,
    required this.adjacentEdgeCount,
    required this.scale,
    required this.highlightedEdgeId,
    required this.tokens,
    this.labelFontFamily,
    this.labelFontFamilyFallback,
  });

  final Map<String, IdeRelationNode> nodeMap;
  final List<IdeRelationEdge> edges;
  final String? focusedNodeId;
  final int adjacentEdgeCount;
  final double scale;
  final String? highlightedEdgeId;
  final YggThemeTokens tokens;
  final String? labelFontFamily;
  final List<String>? labelFontFamilyFallback;

  Color _edgeColor(IdeRelationEdge e, bool active, bool highlighted) {
    final alpha = highlighted
        ? 1.0
        : active
        ? 0.82
        : (focusedNodeId == null ? 0.30 : 0.08);
    switch (e.relationType) {
      case 'character_relation':
        return tokens.inkPrimary.withValues(alpha: alpha);
      case 'co_occurrence':
        return tokens.semanticWarning.withValues(alpha: alpha);
      case 'event_participation':
        return tokens.semanticInfo.withValues(alpha: alpha);
      default:
        return tokens.inkTertiary.withValues(alpha: alpha);
    }
  }

  @override
  void paint(Canvas canvas, Size size) {
    for (final edge in edges) {
      final a = nodeMap[edge.from];
      final b = nodeMap[edge.to];
      if (a == null || b == null) continue;
      final isActive =
          focusedNodeId != null &&
          (edge.from == focusedNodeId || edge.to == focusedNodeId);
      final isHighlighted =
          highlightedEdgeId != null && highlightedEdgeId == edge.id;
      final p1 = Offset(a.x, a.y);
      final p2 = Offset(b.x, b.y);
      final mid = Offset((p1.dx + p2.dx) / 2, (p1.dy + p2.dy) / 2);
      final normal = Offset(-(p2.dy - p1.dy) * 0.12, (p2.dx - p1.dx) * 0.12);
      final ctrl = mid + normal;

      final paint = Paint()
        ..color = _edgeColor(edge, isActive, isHighlighted)
        ..strokeWidth = isHighlighted
            ? 2.8
            : isActive
            ? 1.9
            : 1.0
        ..style = PaintingStyle.stroke;

      final path = Path()
        ..moveTo(p1.dx, p1.dy)
        ..quadraticBezierTo(ctrl.dx, ctrl.dy, p2.dx, p2.dy);
      canvas.drawPath(path, paint);

      // 高中心度聚焦节点按缩放阈值与悬停/选中策略防重叠绘制边标签
      if (isActive &&
          edge.label.isNotEmpty &&
          shouldPaintRelationEdgeLabel(
            adjacentEdgeCount: adjacentEdgeCount,
            scale: scale,
            isEdgeHighlighted: isHighlighted,
          )) {
        final tp = TextPainter(
          text: TextSpan(
            text: edge.label,
            style: TextStyle(
              fontSize: isHighlighted ? 11 : 10,
              fontWeight: isHighlighted ? FontWeight.w600 : FontWeight.w400,
              fontFamily: labelFontFamily,
              fontFamilyFallback: labelFontFamilyFallback,
              color: isHighlighted ? tokens.accentPrimary : tokens.inkPrimary,
              backgroundColor: tokens.surface.withValues(alpha: 0.92),
            ),
          ),
          textDirection: TextDirection.ltr,
          maxLines: 1,
        )..layout(maxWidth: 140);
        final labelPos = Offset(
          (p1.dx + 2 * ctrl.dx + p2.dx) / 4 - tp.width / 2,
          (p1.dy + 2 * ctrl.dy + p2.dy) / 4 - tp.height / 2,
        );
        tp.paint(canvas, labelPos);
      }
    }
  }

  @override
  bool shouldRepaint(covariant _RelationEdgePainter oldDelegate) {
    return oldDelegate.edges != edges ||
        oldDelegate.focusedNodeId != focusedNodeId ||
        oldDelegate.adjacentEdgeCount != adjacentEdgeCount ||
        (oldDelegate.scale - scale).abs() > 0.01 ||
        oldDelegate.highlightedEdgeId != highlightedEdgeId ||
        oldDelegate.tokens != tokens ||
        oldDelegate.labelFontFamily != labelFontFamily ||
        oldDelegate.labelFontFamilyFallback != labelFontFamilyFallback;
  }
}
