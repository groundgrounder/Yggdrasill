import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/play_models.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';

/// 只读世界树与角色档案浏览页：「事件树」/「角色档案」/「世界设定」三段式只读浏览。
class WorldViewerPage extends StatefulWidget {
  const WorldViewerPage({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.worldId,
    required this.worldTitle,
    this.initialGraph,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final String worldId;
  final String worldTitle;
  final WorldGraphModel? initialGraph;

  @override
  State<WorldViewerPage> createState() => _WorldViewerPageState();
}

class _WorldViewerPageState extends State<WorldViewerPage> {
  final TransformationController _transformCtrl = TransformationController();
  final TextEditingController _searchCtrl = TextEditingController();

  WorldGraphModel? _graph;
  String? _error;
  bool _loading = true;
  int _selectedTab = 0; // 0: 事件树, 1: 角色档案, 2: 世界设定
  String? _selectedWorldline;
  String _searchQuery = '';
  bool _initialFitApplied = false;
  double _lastFitScale = 1.0;

  @override
  void initState() {
    super.initState();
    if (widget.initialGraph != null) {
      _graph = widget.initialGraph;
      _loading = false;
    } else {
      _loadGraph();
    }
  }

  @override
  void dispose() {
    _transformCtrl.dispose();
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadGraph() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final raw = await widget.gateway.storageInspectWorldGraph(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
      );
      final parsed = WorldGraphModel.parse(raw);
      if (!mounted) return;
      setState(() {
        _graph = parsed;
        _loading = false;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _error = err.toString();
        _loading = false;
      });
    }
  }

  void _resetZoom() {
    _transformCtrl.value = Matrix4.diagonal3Values(
      _lastFitScale,
      _lastFitScale,
      1.0,
    );
  }

  void _applyInitialFitIfNeeded(Size viewport, _TreeLayout layout) {
    if (_initialFitApplied || viewport.width <= 0 || viewport.height <= 0) {
      return;
    }
    _initialFitApplied = true;
    final fitX = viewport.width / layout.canvasWidth;
    final fitY = viewport.height / layout.canvasHeight;
    final computed = math.min(fitX, fitY).clamp(0.62, 1.0);
    _lastFitScale = computed;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      _transformCtrl.value = Matrix4.diagonal3Values(computed, computed, 1.0);
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    return Scaffold(
      backgroundColor: tokens.canvas,
      appBar: AppBar(
        title: Row(
          children: <Widget>[
            Flexible(
              child: Text(
                widget.worldTitle,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.titleMedium,
              ),
            ),
            const SizedBox(width: YggSpacing.sm),
            YggPill(
              label: l10n.viewerReadonlyBadge,
              foreground: tokens.accentForest,
              background: tokens.accentForestSoft,
            ),
          ],
        ),
        actions: <Widget>[
          if (_selectedTab == 0 && _graph != null)
            IconButton(
              key: const Key('viewer-reset-zoom-button'),
              tooltip: l10n.viewerResetZoom,
              onPressed: _resetZoom,
              icon: const Icon(Icons.center_focus_strong_outlined, size: 20),
            ),
        ],
      ),
      body: Column(
        children: <Widget>[
          Padding(
            padding: const EdgeInsets.fromLTRB(
              YggSpacing.md,
              YggSpacing.sm + 4,
              YggSpacing.md,
              YggSpacing.sm,
            ),
            child: SegmentedButton<int>(
              key: const Key('viewer-tab-selector'),
              segments: <ButtonSegment<int>>[
                ButtonSegment<int>(
                  value: 0,
                  icon: const Icon(Icons.account_tree_outlined, size: 16),
                  label: Text(l10n.viewerTabTree),
                ),
                ButtonSegment<int>(
                  value: 1,
                  icon: const Icon(Icons.people_outline_rounded, size: 16),
                  label: Text(l10n.viewerTabCharacters),
                ),
                ButtonSegment<int>(
                  value: 2,
                  icon: const Icon(Icons.public_outlined, size: 16),
                  label: Text(l10n.viewerTabWorld),
                ),
              ],
              selected: <int>{_selectedTab},
              onSelectionChanged: (Set<int> next) {
                setState(() => _selectedTab = next.first);
              },
            ),
          ),
          Expanded(
            child: _loading
                ? Center(
                    child: CircularProgressIndicator(
                      color: tokens.accentForest,
                    ),
                  )
                : _error != null
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(YggSpacing.lg),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: <Widget>[
                          Text(
                            _error!,
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(color: tokens.semanticError),
                          ),
                          const SizedBox(height: YggSpacing.md),
                          OutlinedButton(
                            onPressed: _loadGraph,
                            child: Text(l10n.commonRetry),
                          ),
                        ],
                      ),
                    ),
                  )
                : _buildTabContent(context, l10n, tokens, _graph!),
          ),
        ],
      ),
    );
  }

  Widget _buildTabContent(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    WorldGraphModel graph,
  ) {
    switch (_selectedTab) {
      case 0:
        return _buildEventTreeTab(context, l10n, tokens, graph);
      case 1:
        return _buildCharactersTab(context, l10n, tokens, graph);
      default:
        return _buildWorldSettingsTab(context, l10n, tokens, graph);
    }
  }

  Widget _buildEventTreeTab(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    WorldGraphModel graph,
  ) {
    final visibleEvents = _selectedWorldline == null
        ? graph.events
        : graph.events
              .where(
                (ev) =>
                    ev.worldlines.isEmpty ||
                    ev.worldlines.contains(_selectedWorldline),
              )
              .toList();

    if (visibleEvents.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(YggSpacing.xl),
          child: Text(
            l10n.viewerEmptyTree,
            textAlign: TextAlign.center,
            style: Theme.of(context).textTheme.bodySmall,
          ),
        ),
      );
    }

    final layout = _computeTreeLayout(visibleEvents, graph.edges);

    return Column(
      children: <Widget>[
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(
            horizontal: YggSpacing.md,
            vertical: YggSpacing.xs,
          ),
          child: Row(
            children: <Widget>[
              if (graph.worldlines.isNotEmpty) ...<Widget>[
                ChoiceChip(
                  label: Text(l10n.viewerAllWorldlines),
                  selected: _selectedWorldline == null,
                  onSelected: (_) => setState(() {
                    _selectedWorldline = null;
                    _initialFitApplied = false;
                  }),
                ),
                const SizedBox(width: YggSpacing.xs + 2),
                for (final wl in graph.worldlines) ...<Widget>[
                  ChoiceChip(
                    label: Text(wl.name),
                    selected: _selectedWorldline == wl.id,
                    onSelected: (_) => setState(() {
                      _selectedWorldline = wl.id;
                      _initialFitApplied = false;
                    }),
                  ),
                  const SizedBox(width: YggSpacing.xs + 2),
                ],
                const SizedBox(width: YggSpacing.sm),
              ],
              _LegendDot(
                color: tokens.accentAmber,
                label: l10n.viewerLegendCurrent,
              ),
              const SizedBox(width: YggSpacing.sm + 2),
              _LegendDot(
                color: tokens.accentForest,
                label: l10n.viewerLegendOccurred,
              ),
              const SizedBox(width: YggSpacing.sm + 2),
              _LegendDot(
                color: tokens.borderStrong,
                label: l10n.viewerLegendUpcoming,
              ),
              const SizedBox(width: YggSpacing.sm + 2),
              _LegendDot(
                color: tokens.semanticInfo,
                label: l10n.viewerLegendDynamic,
              ),
            ],
          ),
        ),
        Expanded(
          child: Container(
            margin: const EdgeInsets.all(YggSpacing.md),
            decoration: BoxDecoration(
              color: tokens.surfaceElevated,
              borderRadius: BorderRadius.circular(YggRadii.lg),
              border: Border.all(color: tokens.borderSubtle),
            ),
            child: ClipRRect(
              borderRadius: BorderRadius.circular(YggRadii.lg),
              child: LayoutBuilder(
                builder: (BuildContext ctx, BoxConstraints constraints) {
                  _applyInitialFitIfNeeded(constraints.biggest, layout);
                  return InteractiveViewer(
                    key: const Key('world-tree-interactive-viewer'),
                    transformationController: _transformCtrl,
                    constrained: false,
                    boundaryMargin: const EdgeInsets.all(140),
                    minScale: 0.35,
                    maxScale: 2.4,
                    child: SizedBox(
                      width: layout.canvasWidth,
                      height: layout.canvasHeight,
                      child: Stack(
                        children: <Widget>[
                          CustomPaint(
                            size: Size(layout.canvasWidth, layout.canvasHeight),
                            painter: _EventTreeEdgePainter(
                              edges: layout.edges,
                              nodePositions: layout.positions,
                              nodeWidth: _TreeLayout.nodeWidth,
                              nodeHeight: _TreeLayout.nodeHeight,
                              lineColor: tokens.borderStrong,
                              highlightColor: tokens.accentForest.withValues(
                                alpha: 0.65,
                              ),
                              occurredIds: visibleEvents
                                  .where(
                                    (e) =>
                                        e.status == 'occurred' ||
                                        e.status == 'current' ||
                                        e.status == 'dynamic',
                                  )
                                  .map((e) => e.id)
                                  .toSet(),
                            ),
                          ),
                          for (final ev in visibleEvents)
                            Positioned(
                              left: layout.positions[ev.id]!.dx,
                              top: layout.positions[ev.id]!.dy,
                              width: _TreeLayout.nodeWidth,
                              height: _TreeLayout.nodeHeight,
                              child: _EventNodeCard(
                                event: ev,
                                onTap: () =>
                                    _showEventDetail(context, l10n, ev),
                              ),
                            ),
                        ],
                      ),
                    ),
                  );
                },
              ),
            ),
          ),
        ),
      ],
    );
  }

  void _showEventDetail(
    BuildContext context,
    AppLocalizations l10n,
    WorldEventNode ev,
  ) {
    final tokens = context.yggTokens;
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: Colors.transparent,
      builder: (BuildContext ctx) {
        return SafeArea(
          child: Container(
            padding: const EdgeInsets.all(YggSpacing.lg),
            decoration: BoxDecoration(
              color: tokens.canvas,
              borderRadius: const BorderRadius.vertical(
                top: Radius.circular(YggRadii.lg),
              ),
              border: Border(top: BorderSide(color: tokens.borderSubtle)),
            ),
            child: SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Row(
                    children: <Widget>[
                      Expanded(
                        child: Text(
                          ev.title,
                          style: Theme.of(context).textTheme.titleLarge,
                        ),
                      ),
                      IconButton(
                        onPressed: () => Navigator.of(ctx).pop(),
                        icon: const Icon(Icons.close_rounded),
                      ),
                    ],
                  ),
                  const SizedBox(height: YggSpacing.sm),
                  _DetailLine(
                    label: l10n.viewerEventTime,
                    value: ev.actualTime ?? ev.earliestTime,
                  ),
                  if (ev.branch != null && ev.branch!.isNotEmpty)
                    _DetailLine(
                      label: l10n.viewerEventBranch,
                      value: ev.branch!,
                    ),
                  if (ev.participants.isNotEmpty)
                    _DetailLine(
                      label: l10n.viewerEventParticipants,
                      value: ev.participants.join('、'),
                    ),
                  if (ev.locations.isNotEmpty)
                    _DetailLine(
                      label: l10n.viewerEventLocations,
                      value: ev.locations.join('、'),
                    ),
                  if (ev.preconditions.isNotEmpty)
                    _DetailLine(
                      label: l10n.viewerEventPreconditions,
                      value: ev.preconditions.join('、'),
                    ),
                  if (ev.summary.isNotEmpty) ...<Widget>[
                    const SizedBox(height: YggSpacing.sm),
                    Text(
                      l10n.viewerEventSummary,
                      style: Theme.of(context).textTheme.labelMedium,
                    ),
                    const SizedBox(height: YggSpacing.xs),
                    Text(
                      ev.summary,
                      style: tokens.reading.bodyStyle(tokens.inkPrimary),
                    ),
                  ],
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _buildSearchBar(AppLocalizations l10n) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        YggSpacing.md,
        YggSpacing.xs,
        YggSpacing.md,
        YggSpacing.sm,
      ),
      child: TextField(
        key: const Key('viewer-search-field'),
        controller: _searchCtrl,
        onChanged: (String v) =>
            setState(() => _searchQuery = v.trim().toLowerCase()),
        decoration: InputDecoration(
          hintText: l10n.viewerSearchHint,
          prefixIcon: const Icon(Icons.search_rounded, size: 18),
          suffixIcon: _searchQuery.isEmpty
              ? null
              : IconButton(
                  onPressed: () {
                    _searchCtrl.clear();
                    setState(() => _searchQuery = '');
                  },
                  icon: const Icon(Icons.clear_rounded, size: 16),
                ),
          isDense: true,
          border: const OutlineInputBorder(),
        ),
      ),
    );
  }

  Widget _buildCharactersTab(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    WorldGraphModel graph,
  ) {
    final filtered = graph.characters.where((ch) {
      if (_searchQuery.isEmpty) return true;
      final hay = <String>[
        ch.id,
        ch.displayName,
        ch.category,
        ...ch.aliases,
      ].join(' ').toLowerCase();
      return hay.contains(_searchQuery);
    }).toList();

    return Column(
      children: <Widget>[
        _buildSearchBar(l10n),
        Expanded(
          child: filtered.isEmpty
              ? Center(
                  child: Text(
                    l10n.viewerEmptyCharacters,
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                )
              : ListView.separated(
                  padding: const EdgeInsets.all(YggSpacing.md),
                  itemCount: filtered.length,
                  separatorBuilder: (_, _) =>
                      const SizedBox(height: YggSpacing.sm + 4),
                  itemBuilder: (BuildContext ctx, int idx) {
                    final ch = filtered[idx];
                    return YggCard(
                      padding: EdgeInsets.zero,
                      child: Theme(
                        data: Theme.of(
                          context,
                        ).copyWith(dividerColor: Colors.transparent),
                        child: ExpansionTile(
                          tilePadding: const EdgeInsets.symmetric(
                            horizontal: YggSpacing.md,
                            vertical: YggSpacing.xs,
                          ),
                          childrenPadding: const EdgeInsets.fromLTRB(
                            YggSpacing.md,
                            0,
                            YggSpacing.md,
                            YggSpacing.md,
                          ),
                          title: Wrap(
                            spacing: 6,
                            runSpacing: 4,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: <Widget>[
                              Text(
                                ch.displayName,
                                style: Theme.of(context).textTheme.titleMedium,
                              ),
                              if (ch.present)
                                YggPill(
                                  label: l10n.statePresentTag,
                                  foreground: tokens.accentForest,
                                  background: tokens.accentForestSoft,
                                ),
                              if (ch.category.isNotEmpty)
                                YggPill(
                                  label: ch.category,
                                  foreground: tokens.inkSecondary,
                                  background: tokens.surfaceSubtle,
                                  borderColor: tokens.borderSubtle,
                                ),
                            ],
                          ),
                          subtitle: ch.aliases.isNotEmpty
                              ? Text(
                                  ch.aliases.join(' · '),
                                  style: Theme.of(context).textTheme.bodySmall,
                                )
                              : null,
                          children: <Widget>[
                            for (final prof in ch.profiles) ...<Widget>[
                              const Divider(),
                              const SizedBox(height: YggSpacing.sm),
                              Row(
                                children: <Widget>[
                                  Text(
                                    prof.id,
                                    style: Theme.of(
                                      context,
                                    ).textTheme.labelLarge,
                                  ),
                                  if (prof.isActive) ...<Widget>[
                                    const SizedBox(width: 6),
                                    YggPill(
                                      label: l10n.viewerProfileActiveTag,
                                      foreground: tokens.accentAmber,
                                      background: tokens.accentAmberSoft,
                                    ),
                                  ],
                                ],
                              ),
                              const SizedBox(height: YggSpacing.xs + 2),
                              _MapFieldsBlock(
                                title: l10n.viewerProfileBasicInfo,
                                fields: prof.basicInfo,
                              ),
                              if (prof.impression.isNotEmpty) ...<Widget>[
                                const SizedBox(height: YggSpacing.sm),
                                _MapFieldsBlock(
                                  title: l10n.viewerProfileImpression,
                                  fields: prof.impression,
                                ),
                              ],
                            ],
                          ],
                        ),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }

  Widget _buildWorldSettingsTab(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    WorldGraphModel graph,
  ) {
    bool matchEntry(WorldLibraryEntry e) {
      if (_searchQuery.isEmpty) return true;
      return '${e.id} ${e.name} ${e.type} ${e.parent ?? ''} ${e.summary}'
          .toLowerCase()
          .contains(_searchQuery);
    }

    bool matchText(WorldTextEntry t) {
      if (_searchQuery.isEmpty) return true;
      return '${t.title} ${t.summary}'.toLowerCase().contains(_searchQuery);
    }

    final locs = graph.locations.where(matchEntry).toList();
    final facs = graph.factions.where(matchEntry).toList();
    final equips = graph.equipments.where(matchEntry).toList();
    final texts = graph.worldTexts.where(matchText).toList();
    final allEmpty =
        locs.isEmpty && facs.isEmpty && equips.isEmpty && texts.isEmpty;

    return Column(
      children: <Widget>[
        _buildSearchBar(l10n),
        Expanded(
          child: allEmpty
              ? Center(
                  child: Text(
                    l10n.viewerEmptySettings,
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                )
              : ListView(
                  padding: const EdgeInsets.all(YggSpacing.md),
                  children: <Widget>[
                    if (texts.isNotEmpty) ...<Widget>[
                      _SectionHeading(title: l10n.viewerSectionOverview),
                      for (final t in texts) ...<Widget>[
                        YggCard(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              Text(
                                t.title,
                                style: Theme.of(context).textTheme.titleMedium,
                              ),
                              const SizedBox(height: YggSpacing.xs + 2),
                              Text(
                                t.summary,
                                style: tokens.reading.bodyStyle(
                                  tokens.inkSecondary,
                                  scale: 0.92,
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: YggSpacing.sm + 2),
                      ],
                    ],
                    if (locs.isNotEmpty) ...<Widget>[
                      _SectionHeading(title: l10n.viewerSectionLocations),
                      for (final e in locs) _LibraryEntryTile(entry: e),
                    ],
                    if (facs.isNotEmpty) ...<Widget>[
                      _SectionHeading(title: l10n.viewerSectionFactions),
                      for (final e in facs) _LibraryEntryTile(entry: e),
                    ],
                    if (equips.isNotEmpty) ...<Widget>[
                      _SectionHeading(title: l10n.viewerSectionEquipments),
                      for (final e in equips) _LibraryEntryTile(entry: e),
                    ],
                  ],
                ),
        ),
      ],
    );
  }
}

class _TreeLayout {
  const _TreeLayout({
    required this.positions,
    required this.edges,
    required this.canvasWidth,
    required this.canvasHeight,
  });

  static const double nodeWidth = 186;
  static const double nodeHeight = 72;
  static const double hGap = 48;
  static const double vGap = 20;
  static const double pad = 24;

  final Map<String, Offset> positions;
  final List<WorldEventEdge> edges;
  final double canvasWidth;
  final double canvasHeight;
}

_TreeLayout _computeTreeLayout(
  List<WorldEventNode> events,
  List<WorldEventEdge> allEdges,
) {
  final ids = events.map((e) => e.id).toSet();
  final validEdges = allEdges
      .where((e) => ids.contains(e.from) && ids.contains(e.to))
      .toList();

  final parents = <String, List<String>>{
    for (final ev in events) ev.id: <String>[],
  };
  for (final edge in validEdges) {
    parents[edge.to]!.add(edge.from);
  }

  final depth = <String, int>{};
  int resolveDepth(String id, Set<String> visiting) {
    if (depth.containsKey(id)) return depth[id]!;
    if (visiting.contains(id)) return 0;
    visiting.add(id);
    var d = 0;
    for (final p in parents[id] ?? const <String>[]) {
      d = math.max(d, resolveDepth(p, visiting) + 1);
    }
    visiting.remove(id);
    depth[id] = d;
    return d;
  }

  for (final ev in events) {
    resolveDepth(ev.id, <String>{});
  }

  // 若图完全扁平无前置边，按时间顺序每列排 4 个以便紧凑浏览
  final maxDepth = depth.values.fold<int>(0, math.max);
  final columns = <int, List<WorldEventNode>>{};
  if (maxDepth == 0 && events.length > 6) {
    for (var i = 0; i < events.length; i++) {
      final col = i ~/ 4;
      columns.putIfAbsent(col, () => <WorldEventNode>[]).add(events[i]);
    }
  } else {
    for (final ev in events) {
      final col = depth[ev.id] ?? 0;
      columns.putIfAbsent(col, () => <WorldEventNode>[]).add(ev);
    }
  }

  final positions = <String, Offset>{};
  var maxRows = 1;
  final sortedCols = columns.keys.toList()..sort();
  for (var colIdx = 0; colIdx < sortedCols.length; colIdx++) {
    final nodes = columns[sortedCols[colIdx]]!;
    maxRows = math.max(maxRows, nodes.length);
    for (var rowIdx = 0; rowIdx < nodes.length; rowIdx++) {
      final x =
          _TreeLayout.pad +
          colIdx * (_TreeLayout.nodeWidth + _TreeLayout.hGap);
      final y =
          _TreeLayout.pad +
          rowIdx * (_TreeLayout.nodeHeight + _TreeLayout.vGap);
      positions[nodes[rowIdx].id] = Offset(x, y);
    }
  }

  final width = math.max(
    420.0,
    _TreeLayout.pad * 2 +
        sortedCols.length * _TreeLayout.nodeWidth +
        math.max(0, sortedCols.length - 1) * _TreeLayout.hGap,
  );
  final height = math.max(
    360.0,
    _TreeLayout.pad * 2 +
        maxRows * _TreeLayout.nodeHeight +
        math.max(0, maxRows - 1) * _TreeLayout.vGap,
  );

  return _TreeLayout(
    positions: positions,
    edges: validEdges,
    canvasWidth: width,
    canvasHeight: height,
  );
}

class _EventTreeEdgePainter extends CustomPainter {
  const _EventTreeEdgePainter({
    required this.edges,
    required this.nodePositions,
    required this.nodeWidth,
    required this.nodeHeight,
    required this.lineColor,
    required this.highlightColor,
    required this.occurredIds,
  });

  final List<WorldEventEdge> edges;
  final Map<String, Offset> nodePositions;
  final double nodeWidth;
  final double nodeHeight;
  final Color lineColor;
  final Color highlightColor;
  final Set<String> occurredIds;

  @override
  void paint(Canvas canvas, Size size) {
    final defaultPaint = Paint()
      ..color = lineColor
      ..strokeWidth = 1.4
      ..style = PaintingStyle.stroke;
    final activePaint = Paint()
      ..color = highlightColor
      ..strokeWidth = 2.0
      ..style = PaintingStyle.stroke;

    for (final edge in edges) {
      final fromPos = nodePositions[edge.from];
      final toPos = nodePositions[edge.to];
      if (fromPos == null || toPos == null) continue;
      final start = Offset(fromPos.dx + nodeWidth, fromPos.dy + nodeHeight / 2);
      final end = Offset(toPos.dx, toPos.dy + nodeHeight / 2);
      final midX = (start.dx + end.dx) / 2;
      final path = Path()
        ..moveTo(start.dx, start.dy)
        ..cubicTo(midX, start.dy, midX, end.dy, end.dx, end.dy);
      final isOccurred =
          occurredIds.contains(edge.from) && occurredIds.contains(edge.to);
      canvas.drawPath(path, isOccurred ? activePaint : defaultPaint);
    }
  }

  @override
  bool shouldRepaint(covariant _EventTreeEdgePainter oldDelegate) =>
      oldDelegate.edges != edges || oldDelegate.nodePositions != nodePositions;
}

class _EventNodeCard extends StatelessWidget {
  const _EventNodeCard({required this.event, required this.onTap});

  final WorldEventNode event;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final Color accent;
    final Color bg;
    switch (event.status) {
      case 'current':
        accent = tokens.accentAmber;
        bg = tokens.accentAmberSoft;
        break;
      case 'occurred':
        accent = tokens.accentForest;
        bg = tokens.accentForestSoft;
        break;
      case 'dynamic':
        accent = tokens.semanticInfo;
        bg = tokens.semanticInfo.withValues(alpha: 0.12);
        break;
      default:
        accent = tokens.borderStrong;
        bg = tokens.surface;
    }

    return Material(
      color: bg,
      borderRadius: BorderRadius.circular(YggRadii.md),
      child: InkWell(
        key: Key('event-node-${event.id}'),
        onTap: onTap,
        borderRadius: BorderRadius.circular(YggRadii.md),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(YggRadii.md),
            border: Border.all(
              color: event.status == 'current'
                  ? accent
                  : accent.withValues(alpha: 0.55),
              width: event.status == 'current' ? 1.8 : 1.0,
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.center,
            children: <Widget>[
              Text(
                event.actualTime ?? event.earliestTime,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: event.status == 'upcoming'
                      ? tokens.inkTertiary
                      : accent,
                ),
              ),
              const SizedBox(height: 3),
              Text(
                event.title,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.labelLarge?.copyWith(
                  fontSize: 13,
                  height: 1.25,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _LegendDot extends StatelessWidget {
  const _LegendDot({required this.color, required this.label});

  final Color color;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Container(
          width: 8,
          height: 8,
          decoration: BoxDecoration(color: color, shape: BoxShape.circle),
        ),
        const SizedBox(width: 4),
        Text(label, style: Theme.of(context).textTheme.labelSmall),
      ],
    );
  }
}

class _DetailLine extends StatelessWidget {
  const _DetailLine({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    if (value.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          SizedBox(
            width: 72,
            child: Text(label, style: Theme.of(context).textTheme.bodySmall),
          ),
          const SizedBox(width: YggSpacing.sm),
          Expanded(
            child: Text(value, style: Theme.of(context).textTheme.bodyMedium),
          ),
        ],
      ),
    );
  }
}

class _SectionHeading extends StatelessWidget {
  const _SectionHeading({required this.title});

  final String title;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Padding(
      padding: const EdgeInsets.only(top: YggSpacing.sm, bottom: YggSpacing.sm),
      child: Text(
        title,
        style: Theme.of(
          context,
        ).textTheme.labelLarge?.copyWith(color: tokens.accentForest),
      ),
    );
  }
}

class _LibraryEntryTile extends StatelessWidget {
  const _LibraryEntryTile({required this.entry});

  final WorldLibraryEntry entry;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    return Padding(
      padding: const EdgeInsets.only(bottom: YggSpacing.sm + 2),
      child: YggCard(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Wrap(
              spacing: 6,
              runSpacing: 4,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: <Widget>[
                Text(
                  entry.name,
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                if (entry.type.isNotEmpty)
                  YggPill(
                    label: entry.type,
                    foreground: tokens.accentForest,
                    background: tokens.accentForestSoft,
                  ),
                if (entry.parent != null && entry.parent!.isNotEmpty)
                  YggPill(
                    label: l10n.viewerParentLocation(entry.parent!),
                    foreground: tokens.inkSecondary,
                    background: tokens.surfaceSubtle,
                    borderColor: tokens.borderSubtle,
                  ),
              ],
            ),
            if (entry.summary.isNotEmpty) ...<Widget>[
              const SizedBox(height: YggSpacing.xs + 2),
              Text(
                entry.summary,
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _MapFieldsBlock extends StatelessWidget {
  const _MapFieldsBlock({required this.title, required this.fields});

  final String title;
  final Map<String, dynamic> fields;

  String _formatVal(dynamic v) {
    if (v == null) return '';
    if (v is String) return v;
    if (v is List) return v.map(_formatVal).where((s) => s.isNotEmpty).join('、');
    if (v is Map) {
      return v.entries
          .map((e) => '${e.key}：${_formatVal(e.value)}')
          .where((s) => s.isNotEmpty)
          .join('；');
    }
    return v.toString();
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Text(
          title,
          style: Theme.of(
            context,
          ).textTheme.labelMedium?.copyWith(color: tokens.accentForest),
        ),
        const SizedBox(height: 4),
        for (final entry in fields.entries)
          if (_formatVal(entry.value).isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: Text(
                '${entry.key}：${_formatVal(entry.value)}',
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ),
      ],
    );
  }
}
