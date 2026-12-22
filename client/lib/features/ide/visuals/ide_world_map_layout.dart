import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../../models/ide_visual_models.dart';

/// 地图单层内每个可见地点的确定性逻辑坐标与是否采用自动排布标记。
@immutable
class WorldMapNodePlacement {
  const WorldMapNodePlacement({
    required this.nodeId,
    required this.worldPos,
    required this.isAutoLayout,
  });

  final String nodeId;

  /// 相对当前层原点的二维物理坐标（`dx` 东正、`dy` 北正）。
  final Offset worldPos;
  final bool isAutoLayout;
}

/// 地图单层逻辑布局结果（确定性、无随机数）。
@immutable
class WorldMapLayerLayout {
  const WorldMapLayerLayout({
    required this.placements,
    required this.minX,
    required this.maxX,
    required this.minY,
    required this.maxY,
    required this.basePxPerWorldUnit,
    required this.canvasSize,
    required this.hasAutoLayoutNodes,
    this.primaryFocusRect,
    this.expandLeftPx = 0.0,
    this.expandTopPx = 0.0,
  });

  final Map<String, WorldMapNodePlacement> placements;
  final double minX;
  final double maxX;
  final double minY;
  final double maxY;
  final double basePxPerWorldUnit;
  final Size canvasSize;
  final bool hasAutoLayoutNodes;

  /// 有有效底图时，底图与已定位节点并集在画布像素坐标系中外扩 48 px 的聚焦矩形。
  final Rect? primaryFocusRect;

  /// 锁定坐标系下因节点越界向西/北静默扩边产生的画布像素偏移量，供视图层同步平移补偿。
  final double expandLeftPx;
  final double expandTopPx;

  static const double padX = 128.0;
  static const double padY = 104.0;

  /// 将逻辑世界坐标（`x` 东正、`y` 北正）映射到画布屏幕像素坐标（`y` 向下）。
  Offset worldToCanvas(Offset world) {
    final cx = padX + (world.dx - minX) * basePxPerWorldUnit;
    final cy = padY + (maxY - world.dy) * basePxPerWorldUnit;
    return Offset(cx, cy);
  }

  /// 将画布屏幕像素位移换算为世界坐标位移（注意 Y 轴取反以保证向上为北）。
  Offset canvasDeltaToWorldDelta(Offset canvasDelta, double zoomScale) {
    final denom = math.max(1e-9, basePxPerWorldUnit * zoomScale);
    return Offset(canvasDelta.dx / denom, -canvasDelta.dy / denom);
  }

  /// 清除已补偿完毕的扩边位移量，返回锚定快照。
  WorldMapLayerLayout withoutExpandDelta() {
    if (expandLeftPx == 0.0 && expandTopPx == 0.0) return this;
    return WorldMapLayerLayout(
      placements: placements,
      minX: minX,
      maxX: maxX,
      minY: minY,
      maxY: maxY,
      basePxPerWorldUnit: basePxPerWorldUnit,
      canvasSize: canvasSize,
      hasAutoLayoutNodes: hasAutoLayoutNodes,
      primaryFocusRect: primaryFocusRect,
    );
  }

  /// 对锁定坐标系执行等比尺度逆变换：所有物理边界与逻辑坐标乘以 `scaleFactor`，
  /// `basePxPerWorldUnit` 同步除以 `scaleFactor`，保证每个节点的 `worldToCanvas`
  /// 像素位置 100% 恒等（0 像素跳动）。
  WorldMapLayerLayout scaledBy(double scaleFactor) {
    if (!scaleFactor.isFinite ||
        scaleFactor <= 0 ||
        (scaleFactor - 1.0).abs() < 1e-12) {
      return this;
    }
    return WorldMapLayerLayout(
      placements: <String, WorldMapNodePlacement>{
        for (final entry in placements.entries)
          entry.key: WorldMapNodePlacement(
            nodeId: entry.value.nodeId,
            worldPos: Offset(
              entry.value.worldPos.dx * scaleFactor,
              entry.value.worldPos.dy * scaleFactor,
            ),
            isAutoLayout: entry.value.isAutoLayout,
          ),
      },
      minX: minX * scaleFactor,
      maxX: maxX * scaleFactor,
      minY: minY * scaleFactor,
      maxY: maxY * scaleFactor,
      basePxPerWorldUnit: basePxPerWorldUnit / scaleFactor,
      canvasSize: canvasSize,
      hasAutoLayoutNodes: hasAutoLayoutNodes,
      primaryFocusRect: primaryFocusRect,
    );
  }
}

/// 无坐标旧世界书首次初始化空间设定预设时的确定性平滑尺度因子：
/// 将旧自动排布基准视觉步长 `100` 自然映射为新预设的一格典型邻距。
double spatialPresetScaleFactor(String? preset) {
  switch (preset) {
    case 'ancient':
      return 300.0; // 100 -> 100 里 = 30000 步
    case 'modern':
      return 100.0; // 100 -> 10 公里 = 10000 米
    case 'scifi':
      return 632.41; // 100 -> 1 光年 = 63241 天文单位
    default:
      return 1.0;
  }
}

/// 跨层或跨独立空间的画布边界「出口锚点」。
@immutable
class WorldMapExitAnchor {
  const WorldMapExitAnchor({
    required this.fromNodeId,
    required this.targetNodeId,
    required this.targetNodeName,
    required this.targetParentId,
    required this.targetSpaceId,
    required this.crossSpace,
    required this.canvasPosition,
    this.terrain,
    this.method,
    this.distanceText,
  });

  final String fromNodeId;
  final String targetNodeId;
  final String targetNodeName;
  final String? targetParentId;
  final String targetSpaceId;
  final bool crossSpace;
  final Offset canvasPosition;
  final String? terrain;
  final String? method;
  final String? distanceText;
}

/// 节点在当前时间点下本地与下级聚合后的人物与事件快照。
@immutable
class WorldMapAggregatedCharacter {
  const WorldMapAggregatedCharacter({
    required this.character,
    required this.locationId,
    required this.locationName,
    required this.isDirect,
  });

  final IdeWorldMapCharacter character;
  final String locationId;
  final String locationName;
  final bool isDirect;
}

@immutable
class WorldMapAggregatedEvent {
  const WorldMapAggregatedEvent({
    required this.event,
    required this.locationId,
    required this.locationName,
    required this.isDirect,
    required this.isExactTimeMatch,
  });

  final IdeWorldMapDirectEvent event;
  final String locationId;
  final String locationName;
  final bool isDirect;
  final bool isExactTimeMatch;
}

@immutable
class WorldMapNodeAggregation {
  const WorldMapNodeAggregation({
    required this.directCharacters,
    required this.subCharacters,
    required this.directEvents,
    required this.subEvents,
    required this.hasExactTimeEvent,
  });

  final List<WorldMapAggregatedCharacter> directCharacters;
  final List<WorldMapAggregatedCharacter> subCharacters;
  final List<WorldMapAggregatedEvent> directEvents;
  final List<WorldMapAggregatedEvent> subEvents;
  final bool hasExactTimeEvent;

  int get totalCharacters => directCharacters.length + subCharacters.length;
  int get totalEvents => directEvents.length + subEvents.length;
}

/// 动态物理比例尺计算结果。
@immutable
class WorldMapScaleBarSpec {
  const WorldMapScaleBarSpec({
    required this.barPixels,
    required this.numericValue,
    required this.unitName,
    required this.hasSpatialUnit,
  });

  final double barPixels;
  final String numericValue;
  final String unitName;
  final bool hasSpatialUnit;
}

int _codepointCompare(String a, String b) {
  final minLen = math.min(a.length, b.length);
  for (var i = 0; i < minLen; i++) {
    final diff = a.codeUnitAt(i) - b.codeUnitAt(i);
    if (diff != 0) return diff;
  }
  return a.length - b.length;
}

/// 计算任意二维偏移的八方位索引（与 `core/spatial.mjs::compassBearing` 保持完全一致）：
/// -1 = 同点；0 = 正东；1 = 东北；2 = 正北；3 = 西北；4 = 正西；5 = 西南；6 = 正南；7 = 东南。
int computeCompassBearingIndex(double dx, double dy) {
  if (dx.abs() < 1e-9 && dy.abs() < 1e-9) return -1;
  final sector = (math.atan2(dy, dx) * 4 / math.pi).round();
  return (sector % 8 + 8) % 8;
}

/// 为当前地图层的所有可见地点计算 100% 确定性的逻辑排布与画布映射。
///
/// - 已标注坐标的地点严格保留真实相对坐标（`x` 东正、`y` 北正）；
/// - 缺坐标地点（含无 `设定/空间.yaml` 的旧世界书）按层级与通道拓扑确定性自动排布，
///   不依赖任何随机数，保证相同输入多次打开结果 100% 一致；
/// - 当传入 `lockedLayout` 时保持本层 `basePxPerWorldUnit` 严格不变，未定位节点优先复用
///   `frozenUnpositionedCoords`（绝不因其他节点定位而重排），若新位置越出当前边界则仅向超出
///   方向静默扩边并返回 `(expandLeftPx, expandTopPx)` 供视图层执行零跳动平移补偿。
WorldMapLayerLayout computeWorldMapLayerLayout({
  required IdeWorldMapModel worldMap,
  required List<IdeWorldMapNode> visibleNodes,
  required IdeWorldMapNode? parentNode,
  IdeWorldMapBasemapModel? activeBasemap,
  WorldMapLayerLayout? lockedLayout,
  Map<String, Offset>? frozenUnpositionedCoords,
  Map<String, List<double>>? optimisticOffsets,
}) {
  final validBasemap =
      activeBasemap != null &&
      activeBasemap.valid &&
      activeBasemap.boundsBase != null &&
      activeBasemap.boundsBase!.length == 4;
  if (visibleNodes.isEmpty) {
    if (validBasemap && lockedLayout == null) {
      final b = activeBasemap.boundsBase!;
      final spanX = math.max(1e-6, b[2] - b[0]);
      final spanY = math.max(1e-6, b[3] - b[1]);
      final maxSpan = math.max(spanX, spanY);
      final padWorld = maxSpan * 0.08;
      final minX = b[0] - padWorld;
      final maxX = b[2] + padWorld;
      final minY = b[1] - padWorld;
      final maxY = b[3] + padWorld;
      final worldW = math.max(1e-6, maxX - minX);
      final worldH = math.max(1e-6, maxY - minY);
      final ppu = 920.0 / maxSpan;
      final canvasW = math.max(
        760.0,
        WorldMapLayerLayout.padX * 2 + worldW * ppu,
      );
      final canvasH = math.max(
        520.0,
        WorldMapLayerLayout.padY * 2 + worldH * ppu,
      );
      final focusRect = _buildPrimaryFocusRect(
        primaryLoX: b[0],
        primaryHiX: b[2],
        primaryLoY: b[1],
        primaryHiY: b[3],
        minX: minX,
        maxY: maxY,
        ppu: ppu,
        canvasW: canvasW,
        canvasH: canvasH,
      );
      return WorldMapLayerLayout(
        placements: const <String, WorldMapNodePlacement>{},
        minX: minX,
        maxX: maxX,
        minY: minY,
        maxY: maxY,
        basePxPerWorldUnit: ppu,
        canvasSize: Size(canvasW, canvasH),
        hasAutoLayoutNodes: false,
        primaryFocusRect: focusRect,
      );
    }
    return const WorldMapLayerLayout(
      placements: <String, WorldMapNodePlacement>{},
      minX: -100,
      maxX: 100,
      minY: -100,
      maxY: 100,
      basePxPerWorldUnit: 2.0,
      canvasSize: Size(1000, 680),
      hasAutoLayoutNodes: false,
    );
  }

  final sorted = List<IdeWorldMapNode>.from(visibleNodes)
    ..sort((a, b) => _codepointCompare(a.id, b.id));
  final visibleIdSet = sorted.map((n) => n.id).toSet();

  // 将所有节点向上映射到其所属当前层代表节点，以发现下级通道带来的拓扑连通性
  final representativeOf = <String, String>{};
  for (final node in worldMap.nodes) {
    if (visibleIdSet.contains(node.id)) {
      representativeOf[node.id] = node.id;
      continue;
    }
    for (final anc in node.ancestors) {
      if (visibleIdSet.contains(anc)) {
        representativeOf[node.id] = anc;
        break;
      }
    }
  }

  final adj = <String, Set<String>>{for (final n in sorted) n.id: <String>{}};
  for (final edge in worldMap.edges) {
    final a = representativeOf[edge.from];
    final b = representativeOf[edge.to];
    if (a != null && b != null && a != b) {
      adj[a]!.add(b);
      adj[b]!.add(a);
    }
  }

  final parentOrigin = parentNode?.origin ?? const <double>[0.0, 0.0, 0.0];
  final positioned = <IdeWorldMapNode>[];
  final unpositioned = <IdeWorldMapNode>[];
  final worldCoords = <String, Offset>{};
  final autoFlags = <String, bool>{};

  for (final n in sorted) {
    final opt = optimisticOffsets?[n.id];
    if (opt != null && opt.length >= 2 && opt[0].isFinite && opt[1].isFinite) {
      worldCoords[n.id] = Offset(opt[0], opt[1]);
      positioned.add(n);
      autoFlags[n.id] = false;
      continue;
    }
    if (n.positioned) {
      final offset = n.offset;
      final global = n.globalCoord;
      if (offset != null && offset.length >= 2) {
        worldCoords[n.id] = Offset(offset[0], offset[1]);
      } else if (global != null && global.length >= 2) {
        worldCoords[n.id] = Offset(
          global[0] - parentOrigin[0],
          global[1] - parentOrigin[1],
        );
      } else {
        unpositioned.add(n);
        continue;
      }
      positioned.add(n);
      autoFlags[n.id] = false;
    } else {
      unpositioned.add(n);
    }
  }

  final frozenNodes = <IdeWorldMapNode>[];
  final freshUnpositioned = <IdeWorldMapNode>[];
  for (final n in unpositioned) {
    final frozen = frozenUnpositionedCoords?[n.id];
    if (frozen != null && frozen.dx.isFinite && frozen.dy.isFinite) {
      worldCoords[n.id] = frozen;
      frozenNodes.add(n);
    } else {
      freshUnpositioned.add(n);
    }
    autoFlags[n.id] = true;
  }

  late final double minX;
  late final double maxX;
  late final double minY;
  late final double maxY;
  late final double basePxPerWorldUnit;
  late final double canvasW;
  late final double canvasH;
  Rect? primaryFocusRect;
  double expandLeftPx = 0.0;
  double expandTopPx = 0.0;

  if (lockedLayout != null) {
    basePxPerWorldUnit = lockedLayout.basePxPerWorldUnit;
    if (freshUnpositioned.isNotEmpty) {
      final anchors = <IdeWorldMapNode>[...positioned, ...frozenNodes];
      if (!validBasemap && anchors.isEmpty) {
        final baseStep = _chooseAutoStep(
          anchors,
          worldCoords,
          worldMap.spatial,
        );
        _layoutAllUnpositioned(
          nodes: freshUnpositioned,
          adj: adj,
          step: baseStep,
          outCoords: worldCoords,
        );
      } else {
        final primary = _computePrimaryBounds(
          validBasemap: validBasemap,
          basemapBounds: validBasemap ? activeBasemap.boundsBase! : null,
          positioned: validBasemap || positioned.isNotEmpty
              ? positioned
              : frozenNodes,
          worldCoords: worldCoords,
        );
        _layoutMixedUnpositioned(
          primaryLoX: primary.loX,
          primaryHiX: primary.hiX,
          primaryLoY: primary.loY,
          basePxPerWorldUnit: basePxPerWorldUnit,
          unpositioned: freshUnpositioned,
          coords: worldCoords,
        );
      }
    }

    var nextMinX = lockedLayout.minX;
    var nextMaxX = lockedLayout.maxX;
    var nextMinY = lockedLayout.minY;
    var nextMaxY = lockedLayout.maxY;
    for (final pt in worldCoords.values) {
      if (pt.dx < nextMinX) nextMinX = pt.dx;
      if (pt.dx > nextMaxX) nextMaxX = pt.dx;
      if (pt.dy < nextMinY) nextMinY = pt.dy;
      if (pt.dy > nextMaxY) nextMaxY = pt.dy;
    }
    final rawLeftPx = (lockedLayout.minX - nextMinX) * basePxPerWorldUnit;
    final rawTopPx = (nextMaxY - lockedLayout.maxY) * basePxPerWorldUnit;
    if (rawLeftPx > 1e-9) {
      expandLeftPx = rawLeftPx;
    } else {
      nextMinX = lockedLayout.minX;
    }
    if (rawTopPx > 1e-9) {
      expandTopPx = rawTopPx;
    } else {
      nextMaxY = lockedLayout.maxY;
    }
    minX = nextMinX;
    maxX = nextMaxX;
    minY = nextMinY;
    maxY = nextMaxY;
    final worldW = math.max(1e-6, maxX - minX);
    final worldH = math.max(1e-6, maxY - minY);
    canvasW = math.max(
      lockedLayout.canvasSize.width,
      WorldMapLayerLayout.padX * 2 + worldW * basePxPerWorldUnit,
    );
    canvasH = math.max(
      lockedLayout.canvasSize.height,
      WorldMapLayerLayout.padY * 2 + worldH * basePxPerWorldUnit,
    );
    primaryFocusRect = lockedLayout.primaryFocusRect?.shift(
      Offset(expandLeftPx, expandTopPx),
    );
  } else if (validBasemap || positioned.isNotEmpty) {
    // 先依据底图与已定位节点的主区边界锚定尺度，避免大量未定位节点压缩底图或主区。
    final primary = _computePrimaryBounds(
      validBasemap: validBasemap,
      basemapBounds: validBasemap ? activeBasemap.boundsBase! : null,
      positioned: positioned,
      worldCoords: worldCoords,
    );
    final primarySpanX = primary.hiX - primary.loX;
    final primarySpanY = primary.hiY - primary.loY;
    final primaryMaxSpan = math.max(primarySpanX, primarySpanY);
    final fallbackUnit = _defaultVisualSpan(worldMap.spatial);
    final effectivePrimarySpan = primaryMaxSpan > 1e-6
        ? primaryMaxSpan
        : fallbackUnit;

    if (validBasemap) {
      basePxPerWorldUnit = 920.0 / effectivePrimarySpan;
    } else {
      final primaryPadX = primarySpanX < 1e-6
          ? effectivePrimarySpan * 0.5
          : effectivePrimarySpan * 0.14;
      final primaryPadY = primarySpanY < 1e-6
          ? effectivePrimarySpan * 0.5
          : effectivePrimarySpan * 0.14;
      final primaryWorldW = math.max(1e-6, primarySpanX + primaryPadX * 2);
      final primaryWorldH = math.max(1e-6, primarySpanY + primaryPadY * 2);
      final targetPrimaryPx = math.min(
        1160.0,
        math.max(640.0, 480.0 + positioned.length * 42.0),
      );
      basePxPerWorldUnit =
          targetPrimaryPx / math.max(primaryWorldW, primaryWorldH);
    }

    if (freshUnpositioned.isNotEmpty) {
      _layoutMixedUnpositioned(
        primaryLoX: primary.loX,
        primaryHiX: primary.hiX,
        primaryLoY: primary.loY,
        basePxPerWorldUnit: basePxPerWorldUnit,
        unpositioned: freshUnpositioned,
        coords: worldCoords,
      );
    }

    var loX = primary.loX;
    var hiX = primary.hiX;
    var loY = primary.loY;
    var hiY = primary.hiY;
    for (final pt in worldCoords.values) {
      if (pt.dx < loX) loX = pt.dx;
      if (pt.dx > hiX) hiX = pt.dx;
      if (pt.dy < loY) loY = pt.dy;
      if (pt.dy > hiY) hiY = pt.dy;
    }

    final spanX = hiX - loX;
    final spanY = hiY - loY;
    final double padWorldX;
    final double padWorldY;
    if (validBasemap) {
      padWorldX = effectivePrimarySpan * 0.08;
      padWorldY = effectivePrimarySpan * 0.08;
    } else {
      padWorldX = primarySpanX < 1e-6 && spanX < 1e-6
          ? effectivePrimarySpan * 0.5
          : effectivePrimarySpan * 0.14;
      padWorldY = primarySpanY < 1e-6 && spanY < 1e-6
          ? effectivePrimarySpan * 0.5
          : effectivePrimarySpan * 0.14;
    }
    minX = loX - padWorldX;
    maxX = hiX + padWorldX;
    minY = loY - padWorldY;
    maxY = hiY + padWorldY;

    final worldW = math.max(1e-6, maxX - minX);
    final worldH = math.max(1e-6, maxY - minY);
    canvasW = math.max(
      760.0,
      WorldMapLayerLayout.padX * 2 + worldW * basePxPerWorldUnit,
    );
    canvasH = math.max(
      520.0,
      WorldMapLayerLayout.padY * 2 + worldH * basePxPerWorldUnit,
    );
    primaryFocusRect = validBasemap
        ? _buildPrimaryFocusRect(
            primaryLoX: primary.loX,
            primaryHiX: primary.hiX,
            primaryLoY: primary.loY,
            primaryHiY: primary.hiY,
            minX: minX,
            maxY: maxY,
            ppu: basePxPerWorldUnit,
            canvasW: canvasW,
            canvasH: canvasH,
          )
        : null;
  } else {
    // 全未定位旧世界书保持原有确定性网格/连通分量排布不变
    if (freshUnpositioned.isNotEmpty) {
      final baseStep = _chooseAutoStep(
        const <IdeWorldMapNode>[],
        worldCoords,
        worldMap.spatial,
      );
      _layoutAllUnpositioned(
        nodes: freshUnpositioned,
        adj: adj,
        step: baseStep,
        outCoords: worldCoords,
      );
    }

    var loX = double.infinity;
    var hiX = double.negativeInfinity;
    var loY = double.infinity;
    var hiY = double.negativeInfinity;
    for (final pt in worldCoords.values) {
      if (pt.dx < loX) loX = pt.dx;
      if (pt.dx > hiX) hiX = pt.dx;
      if (pt.dy < loY) loY = pt.dy;
      if (pt.dy > hiY) hiY = pt.dy;
    }

    // 单节点或共线节点补充对称物理视野范围
    final spanX = hiX - loX;
    final spanY = hiY - loY;
    final maxSpan = math.max(spanX, spanY);
    final fallbackUnit = _defaultVisualSpan(worldMap.spatial);
    final effectiveSpan = maxSpan > 1e-6 ? maxSpan : fallbackUnit;
    final padWorldX = spanX < 1e-6 ? effectiveSpan * 0.5 : effectiveSpan * 0.14;
    final padWorldY = spanY < 1e-6 ? effectiveSpan * 0.5 : effectiveSpan * 0.14;
    minX = loX - padWorldX;
    maxX = hiX + padWorldX;
    minY = loY - padWorldY;
    maxY = hiY + padWorldY;

    final worldW = math.max(1e-6, maxX - minX);
    final worldH = math.max(1e-6, maxY - minY);
    // 目标内容区宽度约 640–1280 px，适配轻盈地图节点使初始适应倍率更舒展清晰
    final targetMainPx = math.min(
      1280.0,
      math.max(640.0, 480.0 + sorted.length * 38.0),
    );
    basePxPerWorldUnit = targetMainPx / math.max(worldW, worldH);
    canvasW = math.max(
      760.0,
      WorldMapLayerLayout.padX * 2 + worldW * basePxPerWorldUnit,
    );
    canvasH = math.max(
      520.0,
      WorldMapLayerLayout.padY * 2 + worldH * basePxPerWorldUnit,
    );
  }

  final placements = <String, WorldMapNodePlacement>{
    for (final n in sorted)
      n.id: WorldMapNodePlacement(
        nodeId: n.id,
        worldPos: worldCoords[n.id] ?? Offset.zero,
        isAutoLayout: autoFlags[n.id] ?? false,
      ),
  };

  return WorldMapLayerLayout(
    placements: placements,
    minX: minX,
    maxX: maxX,
    minY: minY,
    maxY: maxY,
    basePxPerWorldUnit: basePxPerWorldUnit,
    canvasSize: Size(canvasW, canvasH),
    hasAutoLayoutNodes: unpositioned.isNotEmpty,
    primaryFocusRect: primaryFocusRect,
    expandLeftPx: expandLeftPx,
    expandTopPx: expandTopPx,
  );
}

({double loX, double hiX, double loY, double hiY}) _computePrimaryBounds({
  required bool validBasemap,
  required List<double>? basemapBounds,
  required List<IdeWorldMapNode> positioned,
  required Map<String, Offset> worldCoords,
}) {
  var loX = double.infinity;
  var hiX = double.negativeInfinity;
  var loY = double.infinity;
  var hiY = double.negativeInfinity;
  if (validBasemap && basemapBounds != null && basemapBounds.length == 4) {
    loX = basemapBounds[0];
    hiX = basemapBounds[2];
    loY = basemapBounds[1];
    hiY = basemapBounds[3];
  }
  for (final n in positioned) {
    final pt = worldCoords[n.id];
    if (pt == null) continue;
    if (pt.dx < loX) loX = pt.dx;
    if (pt.dx > hiX) hiX = pt.dx;
    if (pt.dy < loY) loY = pt.dy;
    if (pt.dy > hiY) hiY = pt.dy;
  }
  if (!loX.isFinite || !hiX.isFinite || !loY.isFinite || !hiY.isFinite) {
    return (loX: 0.0, hiX: 0.0, loY: 0.0, hiY: 0.0);
  }
  return (loX: loX, hiX: hiX, loY: loY, hiY: hiY);
}

Rect _buildPrimaryFocusRect({
  required double primaryLoX,
  required double primaryHiX,
  required double primaryLoY,
  required double primaryHiY,
  required double minX,
  required double maxY,
  required double ppu,
  required double canvasW,
  required double canvasH,
}) {
  const double marginPx = 48.0;
  final left =
      (WorldMapLayerLayout.padX + (primaryLoX - minX) * ppu - marginPx).clamp(
        0.0,
        canvasW,
      );
  final top = (WorldMapLayerLayout.padY + (maxY - primaryHiY) * ppu - marginPx)
      .clamp(0.0, canvasH);
  final right =
      (WorldMapLayerLayout.padX + (primaryHiX - minX) * ppu + marginPx).clamp(
        0.0,
        canvasW,
      );
  final bottom =
      (WorldMapLayerLayout.padY + (maxY - primaryLoY) * ppu + marginPx).clamp(
        0.0,
        canvasH,
      );
  return Rect.fromLTRB(left, top, right, bottom);
}

double _defaultVisualSpan(IdeSpatialConfigModel? spatial) {
  if (spatial == null) return 200.0;
  final maxFactor = spatial.units.values.fold<double>(
    1.0,
    (acc, v) => v > acc ? v : acc,
  );
  return maxFactor * 20.0;
}

double _chooseAutoStep(
  List<IdeWorldMapNode> positioned,
  Map<String, Offset> worldCoords,
  IdeSpatialConfigModel? spatial,
) {
  if (positioned.length >= 2) {
    var minX = double.infinity;
    var maxX = double.negativeInfinity;
    var minY = double.infinity;
    var maxY = double.negativeInfinity;
    for (final n in positioned) {
      final p = worldCoords[n.id]!;
      minX = math.min(minX, p.dx);
      maxX = math.max(maxX, p.dx);
      minY = math.min(minY, p.dy);
      maxY = math.max(maxY, p.dy);
    }
    final span = math.max(maxX - minX, maxY - minY);
    if (span > 1e-6) {
      return math.max(
        span / math.max(3.0, math.sqrt(positioned.length) + 1),
        1.0,
      );
    }
  }
  if (spatial != null) {
    final maxFactor = spatial.units.values.fold<double>(
      1.0,
      (acc, v) => v > acc ? v : acc,
    );
    return maxFactor * 10.0;
  }
  return 100.0;
}

void _layoutAllUnpositioned({
  required List<IdeWorldMapNode> nodes,
  required Map<String, Set<String>> adj,
  required double step,
  required Map<String, Offset> outCoords,
}) {
  final idSet = nodes.map((n) => n.id).toSet();
  final visited = <String>{};
  final components = <List<String>>[];

  for (final n in nodes) {
    if (visited.contains(n.id)) continue;
    final comp = <String>[];
    final queue = <String>[n.id];
    visited.add(n.id);
    while (queue.isNotEmpty) {
      final cur = queue.removeAt(0);
      comp.add(cur);
      final neighbors =
          (adj[cur] ?? const <String>{})
              .where((nb) => idSet.contains(nb) && !visited.contains(nb))
              .toList()
            ..sort(_codepointCompare);
      for (final nb in neighbors) {
        visited.add(nb);
        queue.add(nb);
      }
    }
    comp.sort(_codepointCompare);
    components.add(comp);
  }

  // 按连通分量大小降序、最小 ID 升序稳定排序
  components.sort((a, b) {
    if (b.length != a.length) return b.length - a.length;
    return _codepointCompare(a.first, b.first);
  });

  // 若全部是单节点（旧世界书无显式通道），直接按确定性网格均布，视觉最规整
  final allSingletons = components.every((c) => c.length == 1);
  if (allSingletons) {
    final cols = math.max(1, math.sqrt(nodes.length).ceil());
    final rows = (nodes.length / cols).ceil();
    for (var i = 0; i < nodes.length; i++) {
      final col = i % cols;
      final row = i ~/ cols;
      final x = (col - (cols - 1) / 2.0) * step * 1.45;
      final y = ((rows - 1) / 2.0 - row) * step * 1.15;
      outCoords[nodes[i].id] = Offset(x, y);
    }
    return;
  }

  // 每个连通分量先做 BFS 同心环初始化 + 确定性弹簧排斥微调，再按网格摆放各分量
  final compBoxes =
      <({List<String> ids, Map<String, Offset> pos, double w, double h})>[];
  for (final comp in components) {
    final pos = <String, Offset>{};
    if (comp.length == 1) {
      pos[comp.first] = Offset.zero;
    } else {
      // 选度数最大、ID 最小的枢纽作为中心
      final hub = comp.reduce((best, cand) {
        final db = (adj[best] ?? const <String>{}).where(comp.contains).length;
        final dc = (adj[cand] ?? const <String>{}).where(comp.contains).length;
        if (dc != db) return dc > db ? cand : best;
        return _codepointCompare(cand, best) < 0 ? cand : best;
      });
      final depth = <String, int>{hub: 0};
      final q = <String>[hub];
      final byDepth = <int, List<String>>{
        0: <String>[hub],
      };
      while (q.isNotEmpty) {
        final u = q.removeAt(0);
        final d = depth[u]!;
        final nbs =
            (adj[u] ?? const <String>{})
                .where((v) => comp.contains(v) && !depth.containsKey(v))
                .toList()
              ..sort(_codepointCompare);
        for (final v in nbs) {
          depth[v] = d + 1;
          byDepth.putIfAbsent(d + 1, () => <String>[]).add(v);
          q.add(v);
        }
      }
      pos[hub] = Offset.zero;
      for (final entry in byDepth.entries) {
        if (entry.key == 0) continue;
        final ring = entry.value;
        final radius = entry.key * step * 1.25;
        for (var i = 0; i < ring.length; i++) {
          final angle = (math.pi / 2) - (2 * math.pi * i) / ring.length;
          pos[ring[i]] = Offset(
            math.cos(angle) * radius,
            math.sin(angle) * radius,
          );
        }
      }
      // 36 轮确定性斥力 + 通道引力松弛（零随机、稳定收敛）
      final ideal = step * 1.2;
      for (var iter = 0; iter < 36; iter++) {
        final disp = <String, Offset>{for (final id in comp) id: Offset.zero};
        for (var i = 0; i < comp.length; i++) {
          for (var j = i + 1; j < comp.length; j++) {
            final u = comp[i];
            final v = comp[j];
            var delta = pos[u]! - pos[v]!;
            var dist = delta.distance;
            if (dist < 1e-3) {
              delta = Offset(0.01 * (i + 1), -0.01 * (j + 1));
              dist = delta.distance;
            }
            final rep = (ideal * ideal) / dist;
            final push = Offset(delta.dx / dist * rep, delta.dy / dist * rep);
            disp[u] = disp[u]! + push;
            disp[v] = disp[v]! - push;
          }
        }
        for (final u in comp) {
          for (final v in adj[u] ?? const <String>{}) {
            if (!comp.contains(v) || _codepointCompare(u, v) >= 0) continue;
            final delta = pos[u]! - pos[v]!;
            final dist = math.max(1e-3, delta.distance);
            final attr = (dist * dist) / ideal;
            final pull = Offset(delta.dx / dist * attr, delta.dy / dist * attr);
            disp[u] = disp[u]! - pull;
            disp[v] = disp[v]! + pull;
          }
        }
        final temp = step * 0.35 * (1.0 - iter / 36.0);
        for (final id in comp) {
          final d = disp[id]!;
          final mag = d.distance;
          if (mag > 1e-6) {
            final capped = math.min(mag, temp);
            pos[id] =
                pos[id]! + Offset(d.dx / mag * capped, d.dy / mag * capped);
          }
        }
      }
    }

    var loX = double.infinity;
    var hiX = double.negativeInfinity;
    var loY = double.infinity;
    var hiY = double.negativeInfinity;
    for (final p in pos.values) {
      loX = math.min(loX, p.dx);
      hiX = math.max(hiX, p.dx);
      loY = math.min(loY, p.dy);
      hiY = math.max(hiY, p.dy);
    }
    final cx = (loX + hiX) / 2;
    final cy = (loY + hiY) / 2;
    final centered = <String, Offset>{
      for (final e in pos.entries)
        e.key: Offset(e.value.dx - cx, e.value.dy - cy),
    };
    compBoxes.add((
      ids: comp,
      pos: centered,
      w: math.max(step, hiX - loX + step * 1.1),
      h: math.max(step, hiY - loY + step * 1.1),
    ));
  }

  final cols = math.max(1, math.sqrt(compBoxes.length).ceil());
  final gap = step * 0.9;
  var cursorX = 0.0;
  var cursorY = 0.0;
  var rowHeight = 0.0;
  for (var i = 0; i < compBoxes.length; i++) {
    final box = compBoxes[i];
    if (i > 0 && i % cols == 0) {
      cursorX = 0.0;
      cursorY -= rowHeight + gap;
      rowHeight = 0.0;
    }
    final originX = cursorX + box.w / 2;
    final originY = cursorY - box.h / 2;
    for (final e in box.pos.entries) {
      outCoords[e.key] = Offset(originX + e.value.dx, originY + e.value.dy);
    }
    cursorX += box.w + gap;
    rowHeight = math.max(rowHeight, box.h);
  }
}

void _layoutMixedUnpositioned({
  required double primaryLoX,
  required double primaryHiX,
  required double primaryLoY,
  required double basePxPerWorldUnit,
  required List<IdeWorldMapNode> unpositioned,
  required Map<String, Offset> coords,
}) {
  if (unpositioned.isEmpty) return;
  const double colStepPx = 136.0;
  const double rowStepPx = 78.0;
  const double southGapPx = 96.0;
  final ppu = math.max(1e-9, basePxPerWorldUnit);
  final primaryWidthPx = math.max(0.0, (primaryHiX - primaryLoX) * ppu);
  final maxCols = (primaryWidthPx / 132.0).floor().clamp(4, 8);
  final cols = math.min(unpositioned.length, maxCols);
  final colStepW = colStepPx / ppu;
  final rowStepW = rowStepPx / ppu;
  final centerX = (primaryLoX + primaryHiX) / 2.0;
  final startY = primaryLoY - math.max(southGapPx / ppu, rowStepW * 1.15);

  var slot = 0;
  for (final node in unpositioned) {
    late Offset candidate;
    while (true) {
      final col = slot % cols;
      final row = slot ~/ cols;
      final x = centerX + (col - (cols - 1) / 2.0) * colStepW;
      final y = startY - row * rowStepW;
      candidate = Offset(x, y);
      slot++;
      final collides = coords.values.any(
        (existing) =>
            (existing.dx - candidate.dx).abs() < colStepW * 0.85 &&
            (existing.dy - candidate.dy).abs() < rowStepW * 0.85,
      );
      if (!collides) break;
    }
    coords[node.id] = candidate;
  }
}

/// 根据当前缩放倍率计算整洁的 `1 / 2 / 5 × 10^n` 物理比例尺规格。
WorldMapScaleBarSpec computeNiceScaleBar({
  required double pixelsPerBaseUnit,
  required IdeSpatialConfigModel? spatial,
  double targetPixels = 96.0,
}) {
  final safePpu = math.max(1e-9, pixelsPerBaseUnit);
  final rawBase = targetPixels / safePpu;

  final unitChoice = spatial?.pickUnitForMagnitude(rawBase);
  final unitName = unitChoice?.unit ?? '';
  final factor = unitChoice?.factor ?? 1.0;
  final rawInUnit = math.max(1e-9, rawBase / factor);

  final exp = (math.log(rawInUnit) / math.ln10).floor();
  final pow10 = math.pow(10.0, exp).toDouble();
  final normalized = rawInUnit / pow10;
  final double niceMantissa;
  if (normalized < 1.5) {
    niceMantissa = 1.0;
  } else if (normalized < 3.5) {
    niceMantissa = 2.0;
  } else if (normalized < 7.5) {
    niceMantissa = 5.0;
  } else {
    niceMantissa = 10.0;
  }
  final niceInUnit = niceMantissa * pow10;
  final barPixels = (niceInUnit * factor * safePpu).clamp(44.0, 180.0);

  final formattedNumber =
      niceInUnit >= 1.0 &&
          (niceInUnit - niceInUnit.roundToDouble()).abs() < 1e-6
      ? niceInUnit.round().toString()
      : double.parse(niceInUnit.toStringAsPrecision(3)).toString();

  return WorldMapScaleBarSpec(
    barPixels: barPixels,
    numericValue: formattedNumber,
    unitName: unitName,
    hasSpatialUnit: spatial != null && unitName.isNotEmpty,
  );
}

/// 计算当前层每个可见节点在选定时间点（或全时期）下的本地与下级聚合人物及事件。
Map<String, WorldMapNodeAggregation> computeWorldMapAggregations({
  required IdeWorldMapModel worldMap,
  required List<IdeWorldMapNode> visibleNodes,
  required int? activeTimeOrder,
}) {
  final visibleIds = visibleNodes.map((n) => n.id).toSet();
  final nodeById = <String, IdeWorldMapNode>{
    for (final n in worldMap.nodes) n.id: n,
  };

  String? ancestorInLayer(String locId) {
    if (visibleIds.contains(locId)) return locId;
    final node = nodeById[locId];
    if (node == null) return null;
    for (final anc in node.ancestors) {
      if (visibleIds.contains(anc)) return anc;
    }
    return null;
  }

  final directChars = <String, List<WorldMapAggregatedCharacter>>{
    for (final id in visibleIds) id: <WorldMapAggregatedCharacter>[],
  };
  final subChars = <String, List<WorldMapAggregatedCharacter>>{
    for (final id in visibleIds) id: <WorldMapAggregatedCharacter>[],
  };
  final directEvs = <String, List<WorldMapAggregatedEvent>>{
    for (final id in visibleIds) id: <WorldMapAggregatedEvent>[],
  };
  final subEvs = <String, List<WorldMapAggregatedEvent>>{
    for (final id in visibleIds) id: <WorldMapAggregatedEvent>[],
  };
  final exactHit = <String, bool>{for (final id in visibleIds) id: false};

  for (final ch in worldMap.characters) {
    final locId = ch.locationAtTime(activeTimeOrder);
    if (locId.isEmpty) continue;
    final repId = ancestorInLayer(locId);
    if (repId == null) continue;
    final locName = nodeById[locId]?.name ?? locId;
    final isDirect = locId == repId;
    final entry = WorldMapAggregatedCharacter(
      character: ch,
      locationId: locId,
      locationName: locName,
      isDirect: isDirect,
    );
    if (isDirect) {
      directChars[repId]!.add(entry);
    } else {
      subChars[repId]!.add(entry);
    }
  }

  for (final node in worldMap.nodes) {
    final repId = ancestorInLayer(node.id);
    if (repId == null) continue;
    final isDirect = node.id == repId;
    for (final ev in node.directEvents) {
      if (activeTimeOrder != null) {
        if (ev.timeOrder == null || ev.timeOrder! > activeTimeOrder) continue;
      }
      final isExact =
          activeTimeOrder != null && ev.timeOrder == activeTimeOrder;
      if (isExact) exactHit[repId] = true;
      final item = WorldMapAggregatedEvent(
        event: ev,
        locationId: node.id,
        locationName: node.name,
        isDirect: isDirect,
        isExactTimeMatch: isExact,
      );
      if (isDirect) {
        directEvs[repId]!.add(item);
      } else {
        subEvs[repId]!.add(item);
      }
    }
  }

  return <String, WorldMapNodeAggregation>{
    for (final id in visibleIds)
      id: WorldMapNodeAggregation(
        directCharacters: directChars[id]!,
        subCharacters: subChars[id]!,
        directEvents: directEvs[id]!,
        subEvents: subEvs[id]!,
        hasExactTimeEvent: exactHit[id] ?? false,
      ),
  };
}

/// 拆分同层直接通道与跨父层/跨独立空间出口锚点。
({List<IdeWorldMapEdge> inLayerEdges, List<WorldMapExitAnchor> exitAnchors})
computeLayerEdgesAndExits({
  required IdeWorldMapModel worldMap,
  required List<IdeWorldMapNode> visibleNodes,
  required WorldMapLayerLayout layout,
  required String currentSpaceId,
}) {
  final visibleIds = visibleNodes.map((n) => n.id).toSet();
  final nodeById = <String, IdeWorldMapNode>{
    for (final n in worldMap.nodes) n.id: n,
  };

  final inLayerEdges = <IdeWorldMapEdge>[];
  final exitDedup = <String>{};
  final rawExits =
      <({String fromId, IdeWorldMapNode target, IdeWorldMapEdge edge})>[];

  for (final edge in worldMap.edges) {
    final fromIn = visibleIds.contains(edge.from);
    final toIn = visibleIds.contains(edge.to);
    if (fromIn && toIn) {
      inLayerEdges.add(edge);
      continue;
    }
    if (fromIn && !toIn) {
      final target = nodeById[edge.to];
      if (target != null && exitDedup.add('${edge.from}->${target.id}')) {
        rawExits.add((fromId: edge.from, target: target, edge: edge));
      }
    } else if (toIn && !fromIn && edge.bidirectional) {
      final target = nodeById[edge.from];
      if (target != null && exitDedup.add('${edge.to}->${target.id}')) {
        rawExits.add((fromId: edge.to, target: target, edge: edge));
      }
    }
  }

  final exits = <WorldMapExitAnchor>[];
  final w = layout.canvasSize.width;
  final h = layout.canvasSize.height;
  const edgeMarginX = 96.0;
  const edgeMarginY = 64.0;

  for (var idx = 0; idx < rawExits.length; idx++) {
    final item = rawExits[idx];
    final fromPlacement = layout.placements[item.fromId];
    if (fromPlacement == null) continue;
    final fromCanvas = layout.worldToCanvas(fromPlacement.worldPos);
    final fromNode = nodeById[item.fromId];
    final targetNode = item.target;

    // 计算出口锚点贴靠画布边界的方向
    double dirX;
    double dirY;
    if (fromNode != null &&
        fromNode.positioned &&
        targetNode.positioned &&
        fromNode.spaceId == targetNode.spaceId &&
        fromNode.globalCoord != null &&
        targetNode.globalCoord != null) {
      dirX = targetNode.globalCoord![0] - fromNode.globalCoord![0];
      // 屏幕坐标 Y 向下，地理北正需翻转
      dirY = -(targetNode.globalCoord![1] - fromNode.globalCoord![1]);
    } else {
      final angle = -math.pi / 4 + idx * (math.pi / 3.2);
      dirX = math.cos(angle);
      dirY = math.sin(angle);
    }
    if (dirX.abs() < 1e-6 && dirY.abs() < 1e-6) {
      dirX = 1.0;
      dirY = 0.0;
    }

    // 沿射线落到画布安全边框，避免遮挡中央节点
    final tx = dirX > 0
        ? (w - edgeMarginX - fromCanvas.dx) / dirX
        : (dirX < 0 ? (edgeMarginX - fromCanvas.dx) / dirX : double.infinity);
    final ty = dirY > 0
        ? (h - edgeMarginY - fromCanvas.dy) / dirY
        : (dirY < 0 ? (edgeMarginY - fromCanvas.dy) / dirY : double.infinity);
    final t = math.min(tx.abs(), ty.abs()).clamp(80.0, 260.0);
    final norm = math.sqrt(dirX * dirX + dirY * dirY);
    var anchorPos = Offset(
      (fromCanvas.dx + (dirX / norm) * t).clamp(edgeMarginX, w - edgeMarginX),
      (fromCanvas.dy + (dirY / norm) * t).clamp(edgeMarginY, h - edgeMarginY),
    );
    // 确定性防重叠错开
    for (var bump = 0; bump < 12; bump++) {
      final collides = exits.any(
        (e) => (e.canvasPosition - anchorPos).distance < 52,
      );
      if (!collides) break;
      anchorPos = Offset(
        anchorPos.dx,
        (anchorPos.dy + 42.0 * (bump.isEven ? 1 : -1)).clamp(
          edgeMarginY,
          h - edgeMarginY,
        ),
      );
    }

    exits.add(
      WorldMapExitAnchor(
        fromNodeId: item.fromId,
        targetNodeId: targetNode.id,
        targetNodeName: targetNode.name,
        targetParentId: targetNode.parentId,
        targetSpaceId: targetNode.spaceId,
        crossSpace:
            item.edge.crossSpace || targetNode.spaceId != currentSpaceId,
        canvasPosition: anchorPos,
        terrain: item.edge.terrain,
        method: item.edge.method,
        distanceText: item.edge.physicalDistanceText,
      ),
    );
  }

  return (inLayerEdges: inLayerEdges, exitAnchors: exits);
}

/// 放大超过 `1.0×` 时对节点符号与文字标签施加阻尼缩放，
/// 避免高倍率下文字膨胀遮挡，同时令相邻节点屏幕间距迅速拉开。
double computeMapNodeVisualScale(double scale) {
  if (!scale.isFinite || scale <= 1.0) return 1.0;
  return (1.0 / math.pow(scale, 0.82)).clamp(0.28, 1.0);
}

double _estimateMapLabelWidth(String text, double fontSize) {
  var width = 0.0;
  for (final rune in text.runes) {
    if (rune > 0x2E7F) {
      width += fontSize;
    } else if (rune == 0x20) {
      width += fontSize * 0.34;
    } else {
      width += fontSize * 0.58;
    }
  }
  return math.min(width, 112.0);
}

/// 确定性屏幕空间标签防碰撞与缩放浮现算法。
///
/// 优先级（降序）：
/// 1. 交互/钉选态（选中、悬停、拖拽、测距端点、扮演/写作当前地、当前时间热点）——无条件展示；
/// 2. 一级枢纽（含下级地点或独立空间入口）；
/// 3. 已定位节点；
/// 4. 更高活跃数 `activityCount`；
/// 5. 更多下级地点 `childrenIds.length`；
/// 6. 节点 ID 字典序（码点升序，保证完全确定）。
Set<String> computeVisibleMapLabelIds({
  required List<IdeWorldMapNode> nodes,
  required Map<String, Offset> nodePositions,
  required double scale,
  Map<String, int> activityCounts = const <String, int>{},
  String? selectedNodeId,
  String? hoveredNodeId,
  String? draggingNodeId,
  String? playLocationId,
  String? novelLocationId,
  Set<String> measureEndpointIds = const <String>{},
  Set<String> timeHotIds = const <String>{},
  double markerSize = 36.0,
}) {
  if (nodes.isEmpty) return const <String>{};
  final safeScale = (!scale.isFinite || scale <= 0) ? 1.0 : scale;
  final visualScale = computeMapNodeVisualScale(safeScale);
  final screenFactor = visualScale * safeScale;

  bool isPinned(IdeWorldMapNode node) {
    final id = node.id;
    return id == selectedNodeId ||
        id == hoveredNodeId ||
        id == draggingNodeId ||
        id == playLocationId ||
        id == novelLocationId ||
        measureEndpointIds.contains(id) ||
        timeHotIds.contains(id);
  }

  bool isPrimaryHub(IdeWorldMapNode node) =>
      node.childrenIds.isNotEmpty || node.independent;

  final sorted = List<IdeWorldMapNode>.from(nodes)
    ..sort((a, b) {
      final pa = isPinned(a) ? 1 : 0;
      final pb = isPinned(b) ? 1 : 0;
      if (pa != pb) return pb - pa;

      final ha = isPrimaryHub(a) ? 1 : 0;
      final hb = isPrimaryHub(b) ? 1 : 0;
      if (ha != hb) return hb - ha;

      final posA = a.positioned ? 1 : 0;
      final posB = b.positioned ? 1 : 0;
      if (posA != posB) return posB - posA;

      final actA = activityCounts[a.id] ?? 0;
      final actB = activityCounts[b.id] ?? 0;
      if (actA != actB) return actB - actA;

      if (a.childrenIds.length != b.childrenIds.length) {
        return b.childrenIds.length - a.childrenIds.length;
      }

      return _codepointCompare(a.id, b.id);
    });

  Rect labelScreenRect(IdeWorldMapNode node, Offset canvasPos) {
    final pinned = isPinned(node);
    final hub = isPrimaryHub(node);
    final activity = activityCounts[node.id] ?? 0;
    final quietLeaf = !hub && node.positioned && activity == 0 && !pinned;
    final double fontSize;
    final double padH;
    final double boxH;
    if (hub) {
      fontSize = 13.5;
      padH = 12.0;
      boxH = 20.0;
    } else if (quietLeaf || !node.positioned) {
      fontSize = 11.5;
      padH = 8.0;
      boxH = 17.0;
    } else {
      fontSize = 12.0;
      padH = 10.0;
      boxH = 18.0;
    }
    final textW = _estimateMapLabelWidth(node.name, fontSize);
    final boxW = math.min(116.0, textW + padH);
    final cx = canvasPos.dx * safeScale;
    final top = (canvasPos.dy * safeScale) + (markerSize / 2.0 + 1.0) * screenFactor;
    final halfW = (boxW * screenFactor) / 2.0;
    final h = boxH * screenFactor;
    final marginX = 4.0 * screenFactor;
    final marginY = 2.0 * screenFactor;
    return Rect.fromLTRB(
      cx - halfW - marginX,
      top - marginY,
      cx + halfW + marginX,
      top + h + marginY,
    );
  }

  Rect markerScreenRect(IdeWorldMapNode node, Offset canvasPos) {
    final radius = (isPrimaryHub(node) ? 12.0 : 8.5) * screenFactor;
    final center = Offset(canvasPos.dx * safeScale, canvasPos.dy * safeScale);
    return Rect.fromCircle(center: center, radius: radius);
  }

  final visibleIds = <String>{};
  final occupiedLabelRects = <Rect>[];
  final markerRects = <String, Rect>{
    for (final n in sorted)
      if (nodePositions[n.id] != null)
        n.id: markerScreenRect(n, nodePositions[n.id]!),
  };

  for (final node in sorted) {
    final pos = nodePositions[node.id];
    if (pos == null) continue;
    final pinned = isPinned(node);
    final rect = labelScreenRect(node, pos);
    if (pinned) {
      visibleIds.add(node.id);
      occupiedLabelRects.add(rect);
      continue;
    }

    final overlapsLabel = occupiedLabelRects.any((r) => r.overlaps(rect));
    if (overlapsLabel) continue;

    final overlapsNeighborMarker = markerRects.entries.any(
      (entry) => entry.key != node.id && entry.value.overlaps(rect),
    );
    if (overlapsNeighborMarker) continue;

    visibleIds.add(node.id);
    occupiedLabelRects.add(rect);
  }

  return visibleIds;
}
