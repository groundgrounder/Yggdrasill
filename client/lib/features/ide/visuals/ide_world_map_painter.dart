import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import '../../../models/ide_visual_models.dart';
import '../../../theme/ygg_tokens.dart';
import 'ide_world_map_layout.dart';
import 'ide_world_map_svg.dart';

class _GridPointsCacheKey {
  const _GridPointsCacheKey({
    required this.width,
    required this.height,
    required this.step,
  });

  final double width;
  final double height;
  final double step;

  @override
  bool operator ==(Object other) =>
      other is _GridPointsCacheKey &&
      other.width == width &&
      other.height == height &&
      other.step == step;

  @override
  int get hashCode => Object.hash(width, height, step);
}

final Map<_GridPointsCacheKey, Float32List> _gridPointsCache =
    <_GridPointsCacheKey, Float32List>{};
const int _maxGridPointsCacheEntries = 8;

Float32List _getOrBuildGridPoints(Size size, double step) {
  final key = _GridPointsCacheKey(
    width: size.width,
    height: size.height,
    step: step,
  );
  final cached = _gridPointsCache[key];
  if (cached != null) {
    _gridPointsCache.remove(key);
    _gridPointsCache[key] = cached;
    return cached;
  }

  final cols = size.width > step ? ((size.width - 1e-6) / step).floor() : 0;
  final rows = size.height > step ? ((size.height - 1e-6) / step).floor() : 0;
  final data = Float32List(cols * rows * 2);
  var idx = 0;
  for (var c = 1; c <= cols; c++) {
    final x = c * step;
    for (var r = 1; r <= rows; r++) {
      data[idx++] = x;
      data[idx++] = r * step;
    }
  }

  if (_gridPointsCache.length >= _maxGridPointsCacheEntries) {
    _gridPointsCache.remove(_gridPointsCache.keys.first);
  }
  _gridPointsCache[key] = data;
  return data;
}

bool _fontFallbackEquals(List<String>? a, List<String>? b) {
  if (identical(a, b)) return true;
  if (a == null || b == null || a.length != b.length) return false;
  for (var i = 0; i < a.length; i++) {
    if (a[i] != b[i]) return false;
  }
  return true;
}

void _paintBasemapLayer(
  Canvas canvas,
  Size size, {
  required Rect? basemapRect,
  required SvgDocument? basemapSvg,
  required ui.Image? basemapBitmap,
  required SvgThemePalette? basemapPalette,
  required double basemapOpacity,
  required bool basemapVisible,
  required String? basemapFontFamily,
  required List<String>? basemapFontFallback,
}) {
  if (!basemapVisible || basemapOpacity <= 0.001) return;
  final rect = basemapRect;
  if (rect == null || rect.width <= 0 || rect.height <= 0) return;

  if (basemapSvg != null && basemapPalette != null) {
    WorldMapSvgBasemapPainter(
      document: basemapSvg,
      palette: basemapPalette,
      targetRect: rect,
      opacity: basemapOpacity.clamp(0.0, 1.0),
      stretchToBounds: true,
      fontFamily: basemapFontFamily,
      fontFamilyFallback: basemapFontFallback,
    ).paint(canvas, size);
  } else if (basemapBitmap != null) {
    final src = Rect.fromLTWH(
      0,
      0,
      basemapBitmap.width.toDouble(),
      basemapBitmap.height.toDouble(),
    );
    final paint = Paint()
      ..filterQuality = FilterQuality.medium
      ..color = Color.fromRGBO(255, 255, 255, basemapOpacity.clamp(0.0, 1.0));
    canvas.drawImageRect(basemapBitmap, src, rect, paint);
  }
}

void _paintPaperGridLayer(
  Canvas canvas,
  Size size,
  WorldMapLayerLayout layout,
  YggThemeTokens tokens,
) {
  if (tokens.isGallery) {
    const step = 16.0;
    final dotPaint = Paint()
      ..color = tokens.dotGrid
      ..strokeWidth = 2.0
      ..strokeCap = StrokeCap.round;
    final points = _getOrBuildGridPoints(size, step);
    if (points.isNotEmpty) {
      canvas.drawRawPoints(ui.PointMode.points, points, dotPaint);
    }
  } else {
    const step = 48.0;
    final dotPaint = Paint()
      ..color = tokens.inkTertiary.withValues(alpha: 0.22)
      ..strokeWidth = 2.2
      ..strokeCap = StrokeCap.round;
    final linePaint = Paint()
      ..color = tokens.borderSubtle.withValues(alpha: 0.55)
      ..strokeWidth = 0.7;

    // 极简经纬主参考线（每 4 格一条细线）
    for (double x = 0; x <= size.width; x += step * 4) {
      canvas.drawLine(Offset(x, 0), Offset(x, size.height), linePaint);
    }
    for (double y = 0; y <= size.height; y += step * 4) {
      canvas.drawLine(Offset(0, y), Offset(size.width, y), linePaint);
    }

    // 暖纸点阵底纹（单次批量绘制）
    final points = _getOrBuildGridPoints(size, step);
    if (points.isNotEmpty) {
      canvas.drawRawPoints(ui.PointMode.points, points, dotPaint);
    }
  }

  // 原点十字微标（相对父原点 (0, 0)）
  final origin = layout.worldToCanvas(Offset.zero);
  if (origin.dx >= 0 &&
      origin.dx <= size.width &&
      origin.dy >= 0 &&
      origin.dy <= size.height) {
    final axisPaint = Paint()
      ..color = tokens.borderStrong.withValues(alpha: 0.45)
      ..strokeWidth = 1.0;
    canvas.drawLine(
      Offset(origin.dx - 10, origin.dy),
      Offset(origin.dx + 10, origin.dy),
      axisPaint,
    );
    canvas.drawLine(
      Offset(origin.dx, origin.dy - 10),
      Offset(origin.dx, origin.dy + 10),
      axisPaint,
    );
  }
}

/// 静态底图层绘制器（仅绘制点阵、经纬参考线、原点十字与 SVG/位图底图）。
/// 对缩放倍率、悬停/选中态、节点坐标微调、通道边与测距状态完全免疫。
class WorldMapStaticLayerPainter extends CustomPainter {
  const WorldMapStaticLayerPainter({
    required this.layout,
    required this.tokens,
    this.basemapRect,
    this.basemapSvg,
    this.basemapBitmap,
    this.basemapPalette,
    this.basemapOpacity = 0.92,
    this.basemapVisible = true,
    this.basemapFontFamily,
    this.basemapFontFallback,
  });

  final WorldMapLayerLayout layout;
  final YggThemeTokens tokens;
  final Rect? basemapRect;
  final SvgDocument? basemapSvg;
  final ui.Image? basemapBitmap;
  final SvgThemePalette? basemapPalette;
  final double basemapOpacity;
  final bool basemapVisible;
  final String? basemapFontFamily;
  final List<String>? basemapFontFallback;

  @override
  void paint(Canvas canvas, Size size) {
    _paintPaperGridLayer(canvas, size, layout, tokens);
    _paintBasemapLayer(
      canvas,
      size,
      basemapRect: basemapRect,
      basemapSvg: basemapSvg,
      basemapBitmap: basemapBitmap,
      basemapPalette: basemapPalette,
      basemapOpacity: basemapOpacity,
      basemapVisible: basemapVisible,
      basemapFontFamily: basemapFontFamily,
      basemapFontFallback: basemapFontFallback,
    );
  }

  @override
  bool shouldRepaint(covariant WorldMapStaticLayerPainter oldDelegate) {
    return oldDelegate.layout.canvasSize != layout.canvasSize ||
        oldDelegate.layout.worldToCanvas(Offset.zero) !=
            layout.worldToCanvas(Offset.zero) ||
        oldDelegate.tokens != tokens ||
        oldDelegate.basemapRect != basemapRect ||
        oldDelegate.basemapSvg?.contentHash != basemapSvg?.contentHash ||
        !identical(oldDelegate.basemapSvg, basemapSvg) ||
        oldDelegate.basemapBitmap != basemapBitmap ||
        oldDelegate.basemapPalette != basemapPalette ||
        (oldDelegate.basemapOpacity - basemapOpacity).abs() > 0.005 ||
        oldDelegate.basemapVisible != basemapVisible ||
        oldDelegate.basemapFontFamily != basemapFontFamily ||
        !_fontFallbackEquals(
          oldDelegate.basemapFontFallback,
          basemapFontFallback,
        );
  }
}

/// 暖纸/深炭书页风地图画布绘制器：
/// - 可选静态点阵与离线安全 SVG / 位图底图层（默认 `paintStaticBackground = true`；双层隔离模式下置为 `false`）
/// - 同层通道线型（普通实线 / 特殊方式虚线 / 单向箭头）与轻墨标注
/// - 跨层/跨独立空间出口引导虚线
/// - 两点测距高亮（直线虚线 + 通道最短路实线）
class WorldMapCanvasPainter extends CustomPainter {
  const WorldMapCanvasPainter({
    required this.layout,
    required this.inLayerEdges,
    required this.exitAnchors,
    required this.nodePositions,
    required this.nodeZLevels,
    required this.tokens,
    required this.scale,
    this.labelStyle,
    this.selectedZLevel,
    this.selectedNodeId,
    this.hoveredNodeId,
    this.measureFromId,
    this.measureToId,
    this.measureResult,
    this.basemapRect,
    this.basemapSvg,
    this.basemapBitmap,
    this.basemapPalette,
    this.basemapOpacity = 0.92,
    this.basemapVisible = true,
    this.basemapFontFamily,
    this.basemapFontFallback,
    this.paintStaticBackground = true,
  });

  final WorldMapLayerLayout layout;
  final List<IdeWorldMapEdge> inLayerEdges;
  final List<WorldMapExitAnchor> exitAnchors;
  final Map<String, Offset> nodePositions;
  final Map<String, double> nodeZLevels;
  final YggThemeTokens tokens;
  final double scale;
  final TextStyle? labelStyle;
  final double? selectedZLevel;
  final String? selectedNodeId;
  final String? hoveredNodeId;
  final String? measureFromId;
  final String? measureToId;
  final IdeSpatialDistanceResultModel? measureResult;
  final Rect? basemapRect;
  final SvgDocument? basemapSvg;
  final ui.Image? basemapBitmap;
  final SvgThemePalette? basemapPalette;
  final double basemapOpacity;
  final bool basemapVisible;
  final String? basemapFontFamily;
  final List<String>? basemapFontFallback;
  final bool paintStaticBackground;

  bool _isNodeOnActiveFloor(String nodeId) {
    if (selectedZLevel == null) return true;
    final z = nodeZLevels[nodeId] ?? 0.0;
    return (z - selectedZLevel!).abs() < 1e-6;
  }

  @override
  void paint(Canvas canvas, Size size) {
    if (paintStaticBackground) {
      _paintPaperGridLayer(canvas, size, layout, tokens);
      _paintBasemapLayer(
        canvas,
        size,
        basemapRect: basemapRect,
        basemapSvg: basemapSvg,
        basemapBitmap: basemapBitmap,
        basemapPalette: basemapPalette,
        basemapOpacity: basemapOpacity,
        basemapVisible: basemapVisible,
        basemapFontFamily: basemapFontFamily,
        basemapFontFallback: basemapFontFallback,
      );
    }
    _paintExitConnectors(canvas);
    _paintChannels(canvas);
    _paintMeasureOverlay(canvas);
  }

  void _paintExitConnectors(Canvas canvas) {
    for (final anchor in exitAnchors) {
      final start = nodePositions[anchor.fromNodeId];
      if (start == null) continue;
      final onFloor = _isNodeOnActiveFloor(anchor.fromNodeId);
      final paint = Paint()
        ..color =
            (anchor.crossSpace ? tokens.semanticInfo : tokens.inkSecondary)
                .withValues(alpha: onFloor ? 0.55 : 0.16)
        ..strokeWidth = 1.3
        ..style = PaintingStyle.stroke;
      _drawDashedLine(canvas, start, anchor.canvasPosition, paint, 5.5, 4.5);
    }
  }

  bool _isEdgeHighlighted(IdeWorldMapEdge edge) {
    final sel = selectedNodeId;
    final hov = hoveredNodeId;
    return (sel != null && (edge.from == sel || edge.to == sel)) ||
        (hov != null && (edge.from == hov || edge.to == hov));
  }

  bool _isEdgeOnMeasureRoute(IdeWorldMapEdge edge) {
    final path = measureResult?.route.path;
    if (path == null || path.length < 2) return false;
    for (var i = 0; i < path.length - 1; i++) {
      final u = path[i];
      final v = path[i + 1];
      if ((edge.from == u && edge.to == v) ||
          (edge.from == v && edge.to == u)) {
        return true;
      }
    }
    return false;
  }

  static final RegExp _waterTerrainPattern = RegExp(
    r'[\u6C34\u6CB3\u6C5F\u6D77\u6E21]',
  );
  static final RegExp _mountainTerrainPattern = RegExp(
    r'[\u5C71\u5CAD\u6808\u9669]',
  );

  bool _isWaterTerrain(String? terrain) {
    if (terrain == null || terrain.isEmpty) return false;
    return _waterTerrainPattern.hasMatch(terrain);
  }

  bool _isMountainTerrain(String? terrain) {
    if (terrain == null || terrain.isEmpty) return false;
    return _mountainTerrainPattern.hasMatch(terrain);
  }

  void _paintChannels(Canvas canvas) {
    final visualScale = computeMapNodeVisualScale(scale);
    final placedEdgeLabelRects = <Rect>[];
    final nodeAvoidRects = <Rect>[
      for (final pos in nodePositions.values) ...<Rect>[
        Rect.fromCircle(center: pos, radius: 16.0 * visualScale),
        // 避开节点正下方的地名底框，避免通道文字标签钻到地名标签后方被裁切
        Rect.fromLTRB(
          pos.dx - 44.0 * visualScale,
          pos.dy + 12.0 * visualScale,
          pos.dx + 44.0 * visualScale,
          pos.dy + 38.0 * visualScale,
        ),
      ],
    ];

    // 先绘制普通通道，再绘制选中/悬停关联通道，确保高亮连线不被邻居覆盖
    final orderedEdges = List<IdeWorldMapEdge>.from(inLayerEdges)
      ..sort((ea, eb) {
        final ha = _isEdgeHighlighted(ea) ? 1 : 0;
        final hb = _isEdgeHighlighted(eb) ? 1 : 0;
        return ha - hb;
      });

    for (final edge in orderedEdges) {
      final a = nodePositions[edge.from];
      final b = nodePositions[edge.to];
      if (a == null || b == null) continue;

      final bothOnFloor =
          _isNodeOnActiveFloor(edge.from) && _isNodeOnActiveFloor(edge.to);
      final highlighted = _isEdgeHighlighted(edge);
      final onMeasure = _isEdgeOnMeasureRoute(edge);
      final isWater = _isWaterTerrain(edge.terrain);
      final isMountain = _isMountainTerrain(edge.terrain);
      final isSpecial =
          (edge.method != null && edge.method!.isNotEmpty) || !edge.measured;

      final alpha = !bothOnFloor ? 0.16 : (highlighted ? 0.88 : 0.45);
      final baseColor = edge.crossSpace || isWater
          ? tokens.semanticInfo
          : (highlighted ? tokens.accentPrimary : tokens.inkSecondary);
      final strokeWidth = highlighted ? 2.2 : 1.5;

      final paint = Paint()
        ..color = baseColor.withValues(alpha: alpha)
        ..strokeWidth = strokeWidth
        ..style = PaintingStyle.stroke
        ..strokeCap = StrokeCap.round;

      if (isSpecial) {
        _drawDashedLine(canvas, a, b, paint, 7.0, 5.0);
      } else if (isMountain && !isWater) {
        _drawDashedLine(canvas, a, b, paint, 4.5, 3.5);
      } else {
        canvas.drawLine(a, b, paint);
      }

      if (!edge.bidirectional) {
        _drawDirectionArrow(canvas, a, b, paint);
      }

      if (!bothOnFloor) continue;
      final forceLabel = highlighted || onMeasure;
      final screenLen = (b - a).distance * scale;
      if (!forceLabel && (scale < 0.85 || screenLen < 120.0)) continue;

      final labelParts = <String>[
        if (edge.terrain != null && edge.terrain!.isNotEmpty) edge.terrain!,
        if (edge.method != null && edge.method!.isNotEmpty) edge.method!,
        if (edge.physicalDistanceText != null &&
            edge.physicalDistanceText!.isNotEmpty)
          edge.physicalDistanceText!,
      ];
      if (labelParts.isEmpty) continue;

      final text = labelParts.join(' · ');
      final painter = TextPainter(
        text: TextSpan(
          text: text,
          style: (labelStyle ?? const TextStyle()).copyWith(
            fontSize: 10.5 * visualScale,
            color: highlighted ? tokens.inkPrimary : tokens.inkSecondary,
            fontWeight: highlighted ? FontWeight.w600 : FontWeight.w500,
          ),
        ),
        textDirection: TextDirection.ltr,
        maxLines: 1,
      )..layout(maxWidth: 160 * visualScale);

      final mid = Offset((a.dx + b.dx) / 2, (a.dy + b.dy) / 2);
      final halfW = (painter.width + 10 * visualScale) / 2;
      final halfH = (painter.height + 4 * visualScale) / 2;

      Rect rectAt(Offset center) => Rect.fromCenter(
        center: center,
        width: halfW * 2,
        height: halfH * 2,
      );

      final isHoveredEdge =
          hoveredNodeId != null &&
          (edge.from == hoveredNodeId || edge.to == hoveredNodeId);
      bool collides(Rect rect) =>
          placedEdgeLabelRects.any((r) => r.overlaps(rect)) ||
          nodeAvoidRects.any((r) => r.overlaps(rect));

      Offset? chosenCenter;
      if (!collides(rectAt(mid))) {
        chosenCenter = mid;
      } else if (forceLabel) {
        // 选中/悬停/测距通道优先沿线段微调避让端点圆心与相邻标签，避免堆叠压盖
        for (final t in const <double>[0.36, 0.64, 0.28, 0.72, 0.20, 0.80]) {
          final cand = Offset.lerp(a, b, t)!;
          if (!collides(rectAt(cand))) {
            chosenCenter = cand;
            break;
          }
        }
        // 仅悬停或测距端点在极短线段无空位时强制居中兜底
        if (chosenCenter == null && (isHoveredEdge || onMeasure)) {
          chosenCenter = mid;
        }
      }
      if (chosenCenter == null) continue;
      placedEdgeLabelRects.add(rectAt(chosenCenter));
      _drawEdgeLabel(canvas, chosenCenter, painter, visualScale, highlighted);
    }
  }

  void _paintMeasureOverlay(Canvas canvas) {
    final fromId = measureFromId;
    final toId = measureToId;
    if (fromId == null || toId == null) return;

    final fromPos = nodePositions[fromId];
    final toPos = nodePositions[toId];
    final res = measureResult;

    // 1. 直线测距虚线（柔和灰蓝 semanticInfo）
    if (fromPos != null && toPos != null && (res == null || res.sameSpace)) {
      final straightPaint = Paint()
        ..color = tokens.semanticInfo
        ..strokeWidth = 1.8
        ..style = PaintingStyle.stroke;
      _drawDashedLine(canvas, fromPos, toPos, straightPaint, 8.0, 5.0);
    }

    // 2. 通道最短路高亮折线（暖茶琥珀 semanticWarning）
    if (res != null && res.route.reachable && res.route.path.length >= 2) {
      final routePaint = Paint()
        ..color = tokens.semanticWarning
        ..strokeWidth = 2.8
        ..style = PaintingStyle.stroke
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round;
      for (var i = 0; i < res.route.path.length - 1; i++) {
        final p1 = nodePositions[res.route.path[i]];
        final p2 = nodePositions[res.route.path[i + 1]];
        if (p1 != null && p2 != null) {
          canvas.drawLine(p1, p2, routePaint);
        }
      }
    }
  }

  void _drawDashedLine(
    Canvas canvas,
    Offset start,
    Offset end,
    Paint paint,
    double dashLen,
    double gapLen,
  ) {
    final delta = end - start;
    final total = delta.distance;
    if (total < 1e-3) return;
    final ux = delta.dx / total;
    final uy = delta.dy / total;
    var cursor = 0.0;
    while (cursor < total) {
      final segEnd = math.min(total, cursor + dashLen);
      canvas.drawLine(
        Offset(start.dx + ux * cursor, start.dy + uy * cursor),
        Offset(start.dx + ux * segEnd, start.dy + uy * segEnd),
        paint,
      );
      cursor += dashLen + gapLen;
    }
  }

  void _drawDirectionArrow(Canvas canvas, Offset a, Offset b, Paint paint) {
    final delta = b - a;
    final len = delta.distance;
    if (len < 24) return;
    final angle = math.atan2(delta.dy, delta.dx);
    final tip = Offset(a.dx + delta.dx * 0.62, a.dy + delta.dy * 0.62);
    const arrowLen = 7.5;
    const spread = 0.45;
    final p1 = Offset(
      tip.dx - arrowLen * math.cos(angle - spread),
      tip.dy - arrowLen * math.sin(angle - spread),
    );
    final p2 = Offset(
      tip.dx - arrowLen * math.cos(angle + spread),
      tip.dy - arrowLen * math.sin(angle + spread),
    );
    canvas.drawLine(tip, p1, paint);
    canvas.drawLine(tip, p2, paint);
  }

  void _drawEdgeLabel(
    Canvas canvas,
    Offset center,
    TextPainter painter,
    double visualScale,
    bool highlighted,
  ) {
    final rect = RRect.fromRectAndRadius(
      Rect.fromCenter(
        center: center,
        width: painter.width + 10 * visualScale,
        height: painter.height + 4 * visualScale,
      ),
      Radius.circular(4 * visualScale),
    );
    canvas.drawRRect(
      rect,
      Paint()
        ..color = tokens.canvas.withValues(alpha: highlighted ? 0.94 : 0.88),
    );
    if (highlighted) {
      canvas.drawRRect(
        rect,
        Paint()
          ..color = tokens.borderSubtle
          ..style = PaintingStyle.stroke
          ..strokeWidth = 0.8 * visualScale,
      );
    }
    painter.paint(
      canvas,
      Offset(center.dx - painter.width / 2, center.dy - painter.height / 2),
    );
  }

  @override
  bool shouldRepaint(covariant WorldMapCanvasPainter oldDelegate) {
    final staticChanged =
        oldDelegate.paintStaticBackground != paintStaticBackground ||
        (paintStaticBackground &&
            (oldDelegate.basemapRect != basemapRect ||
                oldDelegate.basemapSvg?.contentHash !=
                    basemapSvg?.contentHash ||
                !identical(oldDelegate.basemapSvg, basemapSvg) ||
                oldDelegate.basemapBitmap != basemapBitmap ||
                oldDelegate.basemapPalette != basemapPalette ||
                (oldDelegate.basemapOpacity - basemapOpacity).abs() > 0.005 ||
                oldDelegate.basemapVisible != basemapVisible ||
                oldDelegate.basemapFontFamily != basemapFontFamily ||
                !_fontFallbackEquals(
                  oldDelegate.basemapFontFallback,
                  basemapFontFallback,
                )));
    return staticChanged ||
        oldDelegate.layout != layout ||
        oldDelegate.inLayerEdges != inLayerEdges ||
        oldDelegate.exitAnchors != exitAnchors ||
        oldDelegate.nodePositions != nodePositions ||
        oldDelegate.tokens != tokens ||
        (oldDelegate.scale - scale).abs() > 0.01 ||
        oldDelegate.labelStyle != labelStyle ||
        oldDelegate.selectedZLevel != selectedZLevel ||
        oldDelegate.selectedNodeId != selectedNodeId ||
        oldDelegate.hoveredNodeId != hoveredNodeId ||
        oldDelegate.measureFromId != measureFromId ||
        oldDelegate.measureToId != measureToId ||
        oldDelegate.measureResult != measureResult;
  }
}

/// 极简书页风指北针（固定指示画布正北方向）。
class WorldMapCompassWidget extends StatelessWidget {
  const WorldMapCompassWidget({super.key, required this.northLabel});

  final String northLabel;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Container(
      key: const Key('ide-map-compass'),
      width: 44,
      height: 52,
      padding: const EdgeInsets.symmetric(vertical: 4),
      decoration: BoxDecoration(
        color: tokens.surface.withValues(alpha: 0.90),
        borderRadius: BorderRadius.circular(YggRadii.sm),
        border: Border.all(color: tokens.borderSubtle),
      ),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: <Widget>[
          Text(
            northLabel,
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
              fontSize: 10,
              fontWeight: FontWeight.w700,
              color: tokens.inkPrimary,
              height: 1.0,
            ),
          ),
          const SizedBox(height: 3),
          CustomPaint(
            size: const Size(16, 24),
            painter: _CompassNeedlePainter(
              northColor: tokens.accentPrimary,
              southColor: tokens.inkTertiary,
            ),
          ),
        ],
      ),
    );
  }
}

class _CompassNeedlePainter extends CustomPainter {
  const _CompassNeedlePainter({
    required this.northColor,
    required this.southColor,
  });

  final Color northColor;
  final Color southColor;

  @override
  void paint(Canvas canvas, Size size) {
    final cx = size.width / 2;
    final cy = size.height / 2;
    final northPath = Path()
      ..moveTo(cx, 1)
      ..lineTo(cx + 4.5, cy)
      ..lineTo(cx - 4.5, cy)
      ..close();
    final southPath = Path()
      ..moveTo(cx, size.height - 1)
      ..lineTo(cx + 4.5, cy)
      ..lineTo(cx - 4.5, cy)
      ..close();

    canvas.drawPath(
      northPath,
      Paint()
        ..color = northColor
        ..style = PaintingStyle.fill,
    );
    canvas.drawPath(
      southPath,
      Paint()
        ..color = southColor.withValues(alpha: 0.45)
        ..style = PaintingStyle.fill,
    );
  }

  @override
  bool shouldRepaint(covariant _CompassNeedlePainter oldDelegate) =>
      oldDelegate.northColor != northColor ||
      oldDelegate.southColor != southColor;
}

/// 实时动态物理比例尺组件（随缩放平滑切换 1/2/5 × 10^n 物理整洁长度）。
class WorldMapScaleBarWidget extends StatelessWidget {
  const WorldMapScaleBarWidget({
    super.key,
    required this.spec,
    required this.displayLabel,
  });

  final WorldMapScaleBarSpec spec;
  final String displayLabel;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Container(
      key: const Key('ide-map-scale-bar'),
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: tokens.surface.withValues(alpha: 0.90),
        borderRadius: BorderRadius.circular(YggRadii.sm),
        border: Border.all(color: tokens.borderSubtle),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            displayLabel,
            key: const Key('ide-map-scale-bar-label'),
            style: yggMonoTextStyle(
              base: Theme.of(context).textTheme.labelSmall,
              platform: Theme.of(context).platform,
              fontSize: 11,
              color: tokens.inkPrimary,
            ),
          ),
          const SizedBox(height: 3),
          SizedBox(
            width: spec.barPixels,
            height: 7,
            child: CustomPaint(
              painter: _ScaleBarTicksPainter(color: tokens.inkPrimary),
            ),
          ),
        ],
      ),
    );
  }
}

class _ScaleBarTicksPainter extends CustomPainter {
  const _ScaleBarTicksPainter({required this.color});

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..strokeWidth = 1.4
      ..strokeCap = StrokeCap.square;
    final bottom = size.height - 1;
    canvas.drawLine(Offset(0, bottom), Offset(size.width, bottom), paint);
    canvas.drawLine(Offset(0, 1), Offset(0, bottom), paint);
    canvas.drawLine(Offset(size.width, 1), Offset(size.width, bottom), paint);
    canvas.drawLine(
      Offset(size.width / 2, 3),
      Offset(size.width / 2, bottom),
      paint..strokeWidth = 1.0,
    );
  }

  @override
  bool shouldRepaint(covariant _ScaleBarTicksPainter oldDelegate) =>
      oldDelegate.color != color;
}

/// 地图地点节点视觉形态（去卡片化后的 4 种基础地标形态）。
enum WorldMapNodeShape {
  /// 普通已定位地点：实心圆点（直径约 14 px）。
  standard,

  /// 含下级地点（可双击下钻）：同心双环圆点（外环约 19 px + 实心内核）。
  compound,

  /// 独立空间入口节点：旋转 45° 菱形地标点（对角约 16–17 px）。
  independent,

  /// 未定位自动排布地点：空心虚线圆环（直径约 15 px）。
  unpositioned,
}

/// 精准对心地图节点符号：
/// 几何圆心恒位于组件正中 `(markerSize / 2, markerSize / 2)`，
/// 自带纸色（`tokens.canvas`）隔离描边以与通道连线干净分离。
class WorldMapNodeMarker extends StatelessWidget {
  const WorldMapNodeMarker({
    super.key,
    required this.shape,
    this.hasChildren = false,
    this.isAutoLayout = false,
    this.isQuietLeaf = false,
    this.isSelected = false,
    this.isHovered = false,
    this.isPlayLocation = false,
    this.isNovelLocation = false,
    this.isTimeHot = false,
    this.isMeasureEndpoint = false,
    this.isMeasureVia = false,
    this.markerSize = 36.0,
  });

  final WorldMapNodeShape shape;
  final bool hasChildren;
  final bool isAutoLayout;
  final bool isQuietLeaf;
  final bool isSelected;
  final bool isHovered;
  final bool isPlayLocation;
  final bool isNovelLocation;
  final bool isTimeHot;
  final bool isMeasureEndpoint;
  final bool isMeasureVia;
  final double markerSize;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return SizedBox(
      width: markerSize,
      height: markerSize,
      child: CustomPaint(
        painter: _WorldMapNodeMarkerPainter(
          shape: shape,
          hasChildren: hasChildren,
          isAutoLayout: isAutoLayout,
          isQuietLeaf: isQuietLeaf,
          isSelected: isSelected,
          isHovered: isHovered,
          isPlayLocation: isPlayLocation,
          isNovelLocation: isNovelLocation,
          isTimeHot: isTimeHot,
          isMeasureEndpoint: isMeasureEndpoint,
          isMeasureVia: isMeasureVia,
          tokens: tokens,
        ),
      ),
    );
  }
}

class _WorldMapNodeMarkerPainter extends CustomPainter {
  const _WorldMapNodeMarkerPainter({
    required this.shape,
    required this.hasChildren,
    required this.isAutoLayout,
    required this.isQuietLeaf,
    required this.isSelected,
    required this.isHovered,
    required this.isPlayLocation,
    required this.isNovelLocation,
    required this.isTimeHot,
    required this.isMeasureEndpoint,
    required this.isMeasureVia,
    required this.tokens,
  });

  final WorldMapNodeShape shape;
  final bool hasChildren;
  final bool isAutoLayout;
  final bool isQuietLeaf;
  final bool isSelected;
  final bool isHovered;
  final bool isPlayLocation;
  final bool isNovelLocation;
  final bool isTimeHot;
  final bool isMeasureEndpoint;
  final bool isMeasureVia;
  final YggThemeTokens tokens;

  Color _resolveCoreColor() {
    if (isMeasureEndpoint || isMeasureVia) return tokens.semanticWarning;
    if (isPlayLocation) return tokens.semanticSuccess;
    if (isNovelLocation || isTimeHot) return tokens.semanticWarning;
    if (isSelected) return tokens.accentPrimary;
    if (shape == WorldMapNodeShape.independent) return tokens.semanticInfo;
    if (shape == WorldMapNodeShape.compound) {
      return tokens.accentPrimary.withValues(alpha: 0.88);
    }
    if (shape == WorldMapNodeShape.unpositioned) return tokens.inkSecondary;
    if (isQuietLeaf) return tokens.inkSecondary.withValues(alpha: 0.72);
    return tokens.inkPrimary.withValues(alpha: 0.82);
  }

  Color? _resolveHaloColor() {
    if (isMeasureEndpoint || isMeasureVia) return tokens.semanticWarning;
    if (isPlayLocation) return tokens.semanticSuccess;
    if (isNovelLocation || isTimeHot) return tokens.semanticWarning;
    if (isSelected) return tokens.accentPrimary;
    if (isHovered) return tokens.inkPrimary;
    return null;
  }

  Path _diamondPath(Offset center, double halfDiag) {
    return Path()
      ..moveTo(center.dx, center.dy - halfDiag)
      ..lineTo(center.dx + halfDiag, center.dy)
      ..lineTo(center.dx, center.dy + halfDiag)
      ..lineTo(center.dx - halfDiag, center.dy)
      ..close();
  }

  void _drawDashedCircle(
    Canvas canvas,
    Offset center,
    double radius,
    Paint paint,
    int dashCount,
  ) {
    final rect = Rect.fromCircle(center: center, radius: radius);
    final step = (2 * math.pi) / dashCount;
    final sweep = step * 0.58;
    for (var i = 0; i < dashCount; i++) {
      final start = -math.pi / 2 + i * step;
      canvas.drawArc(rect, start, sweep, false, paint);
    }
  }

  void _drawDashedDiamond(
    Canvas canvas,
    Offset center,
    double halfDiag,
    Paint paint,
  ) {
    final verts = <Offset>[
      Offset(center.dx, center.dy - halfDiag),
      Offset(center.dx + halfDiag, center.dy),
      Offset(center.dx, center.dy + halfDiag),
      Offset(center.dx - halfDiag, center.dy),
    ];
    for (var i = 0; i < 4; i++) {
      final a = verts[i];
      final b = verts[(i + 1) % 4];
      final p1 = Offset.lerp(a, b, 0.08)!;
      final p2 = Offset.lerp(a, b, 0.42)!;
      final p3 = Offset.lerp(a, b, 0.58)!;
      final p4 = Offset.lerp(a, b, 0.92)!;
      canvas.drawLine(p1, p2, paint);
      canvas.drawLine(p3, p4, paint);
    }
  }

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final coreColor = _resolveCoreColor();
    final haloColor = _resolveHaloColor();
    final hasSemanticStatus =
        isMeasureEndpoint ||
        isMeasureVia ||
        isPlayLocation ||
        isNovelLocation ||
        isTimeHot;
    final haloEmphasized =
        isSelected || isMeasureEndpoint || isPlayLocation || isNovelLocation;

    // 1. 柔和状态外光环（位于纸色隔离描边外围）
    if (haloColor != null) {
      final fillAlpha = (!hasSemanticStatus && !isSelected && isHovered)
          ? 0.09
          : (haloEmphasized ? 0.16 : 0.12);
      final ringAlpha = (!hasSemanticStatus && !isSelected && isHovered)
          ? 0.24
          : (isSelected ? 0.65 : (haloEmphasized ? 0.52 : 0.38));
      final haloFill = Paint()
        ..color = haloColor.withValues(alpha: fillAlpha)
        ..style = PaintingStyle.fill;
      final haloStroke = Paint()
        ..color = haloColor.withValues(alpha: ringAlpha)
        ..style = PaintingStyle.stroke
        ..strokeWidth = isSelected ? 1.4 : 1.15;

      if (shape == WorldMapNodeShape.independent) {
        final haloHalf = hasChildren ? 16.0 : 14.5;
        final haloPath = _diamondPath(center, haloHalf);
        canvas.drawPath(haloPath, haloFill);
        canvas.drawPath(haloPath, haloStroke);
      } else {
        final double haloRadius = switch (shape) {
          WorldMapNodeShape.compound => 16.2,
          WorldMapNodeShape.unpositioned => hasChildren ? 15.2 : 12.6,
          _ => isQuietLeaf ? 11.4 : 12.4,
        };
        canvas.drawCircle(center, haloRadius, haloFill);
        canvas.drawCircle(center, haloRadius, haloStroke);
      }
    }

    // 2. 纸色隔离描边底衬（使连线与节点干净分离）
    final moatPaint = Paint()
      ..color = tokens.canvas
      ..style = PaintingStyle.fill;
    if (shape == WorldMapNodeShape.independent) {
      final moatHalf = hasChildren ? 12.8 : 11.0;
      canvas.drawPath(_diamondPath(center, moatHalf), moatPaint);
    } else {
      final double moatRadius = switch (shape) {
        WorldMapNodeShape.compound => 13.2,
        WorldMapNodeShape.unpositioned => hasChildren ? 12.2 : 9.4,
        _ => isQuietLeaf ? 7.2 : 8.2,
      };
      canvas.drawCircle(center, moatRadius, moatPaint);
    }

    // 3. 三档分级地标形态主体
    final fillPaint = Paint()
      ..color = coreColor
      ..style = PaintingStyle.fill;
    final strokePaint = Paint()
      ..color = coreColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = shape == WorldMapNodeShape.compound ? 2.0 : 1.7
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;

    switch (shape) {
      case WorldMapNodeShape.standard:
        canvas.drawCircle(center, isQuietLeaf ? 5.2 : 6.2, fillPaint);
      case WorldMapNodeShape.compound:
        canvas.drawCircle(center, 10.6, strokePaint);
        canvas.drawCircle(center, 5.2, fillPaint);
      case WorldMapNodeShape.independent:
        if (isAutoLayout) {
          _drawDashedDiamond(canvas, center, 9.2, strokePaint);
          if (hasChildren) {
            canvas.drawPath(
              _diamondPath(center, 4.2),
              Paint()
                ..color = coreColor.withValues(alpha: 0.72)
                ..style = PaintingStyle.fill,
            );
          }
        } else if (hasChildren) {
          canvas.drawPath(_diamondPath(center, 10.6), strokePaint);
          canvas.drawPath(_diamondPath(center, 5.2), fillPaint);
        } else {
          canvas.drawPath(_diamondPath(center, 9.0), fillPaint);
        }
      case WorldMapNodeShape.unpositioned:
        if (hasChildren) {
          _drawDashedCircle(canvas, center, 10.0, strokePaint, 10);
          canvas.drawCircle(
            center,
            3.8,
            Paint()
              ..color = coreColor.withValues(alpha: 0.72)
              ..style = PaintingStyle.fill,
          );
        } else {
          _drawDashedCircle(canvas, center, 7.0, strokePaint, 8);
        }
    }
  }

  @override
  bool shouldRepaint(covariant _WorldMapNodeMarkerPainter oldDelegate) {
    return oldDelegate.shape != shape ||
        oldDelegate.hasChildren != hasChildren ||
        oldDelegate.isAutoLayout != isAutoLayout ||
        oldDelegate.isQuietLeaf != isQuietLeaf ||
        oldDelegate.isSelected != isSelected ||
        oldDelegate.isHovered != isHovered ||
        oldDelegate.isPlayLocation != isPlayLocation ||
        oldDelegate.isNovelLocation != isNovelLocation ||
        oldDelegate.isTimeHot != isTimeHot ||
        oldDelegate.isMeasureEndpoint != isMeasureEndpoint ||
        oldDelegate.isMeasureVia != isMeasureVia ||
        oldDelegate.tokens != tokens;
  }
}
