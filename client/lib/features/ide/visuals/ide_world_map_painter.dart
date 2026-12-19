import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import '../../../models/ide_visual_models.dart';
import '../../../theme/ygg_tokens.dart';
import 'ide_world_map_layout.dart';
import 'ide_world_map_svg.dart';

/// 暖纸/深炭书页风地图画布绘制器：
/// - 极简点阵与经纬参考底纹
/// - 可选离线安全 SVG / 位图底图层（严格对齐 `[西, 南, 东, 北]`，位于点阵之上、通道与节点之下）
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

  bool _isNodeOnActiveFloor(String nodeId) {
    if (selectedZLevel == null) return true;
    final z = nodeZLevels[nodeId] ?? 0.0;
    return (z - selectedZLevel!).abs() < 1e-6;
  }

  @override
  void paint(Canvas canvas, Size size) {
    _paintPaperGrid(canvas, size);
    _paintBasemap(canvas, size);
    _paintExitConnectors(canvas);
    _paintChannels(canvas);
    _paintMeasureOverlay(canvas);
  }

  void _paintBasemap(Canvas canvas, Size size) {
    if (!basemapVisible || basemapOpacity <= 0.001) return;
    final rect = basemapRect;
    if (rect == null || rect.width <= 0 || rect.height <= 0) return;

    if (basemapSvg != null && basemapPalette != null) {
      WorldMapSvgBasemapPainter(
        document: basemapSvg!,
        palette: basemapPalette!,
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
        basemapBitmap!.width.toDouble(),
        basemapBitmap!.height.toDouble(),
      );
      final paint = Paint()
        ..filterQuality = FilterQuality.medium
        ..color = Color.fromRGBO(255, 255, 255, basemapOpacity.clamp(0.0, 1.0));
      canvas.drawImageRect(basemapBitmap!, src, rect, paint);
    }
  }

  void _paintPaperGrid(Canvas canvas, Size size) {
    const step = 48.0;
    final dotPaint = Paint()
      ..color = tokens.inkTertiary.withValues(alpha: 0.22)
      ..style = PaintingStyle.fill;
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

    // 暖纸点阵底纹
    for (double x = step; x < size.width; x += step) {
      for (double y = step; y < size.height; y += step) {
        canvas.drawCircle(Offset(x, y), 1.1, dotPaint);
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

  void _paintChannels(Canvas canvas) {
    for (final edge in inLayerEdges) {
      final a = nodePositions[edge.from];
      final b = nodePositions[edge.to];
      if (a == null || b == null) continue;

      final bothOnFloor =
          _isNodeOnActiveFloor(edge.from) && _isNodeOnActiveFloor(edge.to);
      final alpha = bothOnFloor ? 0.72 : 0.16;
      final isSpecial =
          (edge.method != null && edge.method!.isNotEmpty) || !edge.measured;
      final paint = Paint()
        ..color = (edge.crossSpace ? tokens.semanticInfo : tokens.inkSecondary)
            .withValues(alpha: alpha)
        ..strokeWidth = edge.terrain != null ? 1.8 : 1.4
        ..style = PaintingStyle.stroke
        ..strokeCap = StrokeCap.round;

      if (isSpecial) {
        _drawDashedLine(canvas, a, b, paint, 7.0, 5.0);
      } else {
        canvas.drawLine(a, b, paint);
      }

      if (!edge.bidirectional) {
        _drawDirectionArrow(canvas, a, b, paint);
      }

      if (bothOnFloor && scale >= 0.42) {
        final labelParts = <String>[
          if (edge.terrain != null && edge.terrain!.isNotEmpty) edge.terrain!,
          if (edge.method != null && edge.method!.isNotEmpty) edge.method!,
          if (edge.physicalDistanceText != null &&
              edge.physicalDistanceText!.isNotEmpty)
            edge.physicalDistanceText!,
        ];
        if (labelParts.isNotEmpty) {
          final mid = Offset((a.dx + b.dx) / 2, (a.dy + b.dy) / 2);
          _drawEdgeLabel(canvas, mid, labelParts.join(' · '));
        }
      }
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

  void _drawEdgeLabel(Canvas canvas, Offset center, String text) {
    final painter = TextPainter(
      text: TextSpan(
        text: text,
        style: (labelStyle ?? const TextStyle()).copyWith(
          fontSize: 10.5,
          color: tokens.inkSecondary,
          fontWeight: FontWeight.w500,
        ),
      ),
      textDirection: TextDirection.ltr,
      maxLines: 1,
    )..layout(maxWidth: 160);

    final rect = RRect.fromRectAndRadius(
      Rect.fromCenter(
        center: center,
        width: painter.width + 10,
        height: painter.height + 4,
      ),
      const Radius.circular(4),
    );
    canvas.drawRRect(
      rect,
      Paint()..color = tokens.canvas.withValues(alpha: 0.90),
    );
    painter.paint(
      canvas,
      Offset(center.dx - painter.width / 2, center.dy - painter.height / 2),
    );
  }

  @override
  bool shouldRepaint(covariant WorldMapCanvasPainter oldDelegate) {
    return oldDelegate.layout != layout ||
        oldDelegate.inLayerEdges != inLayerEdges ||
        oldDelegate.exitAnchors != exitAnchors ||
        oldDelegate.nodePositions != nodePositions ||
        oldDelegate.tokens != tokens ||
        (oldDelegate.scale - scale).abs() > 0.01 ||
        oldDelegate.labelStyle != labelStyle ||
        oldDelegate.selectedZLevel != selectedZLevel ||
        oldDelegate.measureFromId != measureFromId ||
        oldDelegate.measureToId != measureToId ||
        oldDelegate.measureResult != measureResult ||
        oldDelegate.basemapRect != basemapRect ||
        oldDelegate.basemapSvg?.contentHash != basemapSvg?.contentHash ||
        oldDelegate.basemapBitmap != basemapBitmap ||
        oldDelegate.basemapPalette != basemapPalette ||
        (oldDelegate.basemapOpacity - basemapOpacity).abs() > 0.005 ||
        oldDelegate.basemapVisible != basemapVisible;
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
    if (shape == WorldMapNodeShape.unpositioned) return tokens.inkSecondary;
    return tokens.inkPrimary.withValues(alpha: 0.78);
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
        final haloHalf = hasChildren ? 15.0 : 14.0;
        final haloPath = _diamondPath(center, haloHalf);
        canvas.drawPath(haloPath, haloFill);
        canvas.drawPath(haloPath, haloStroke);
      } else {
        final double haloRadius = switch (shape) {
          WorldMapNodeShape.compound => 15.0,
          WorldMapNodeShape.unpositioned => hasChildren ? 14.8 : 13.6,
          _ => 13.0,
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
      final moatHalf = hasChildren ? 11.4 : 10.4;
      canvas.drawPath(_diamondPath(center, moatHalf), moatPaint);
    } else {
      final double moatRadius = switch (shape) {
        WorldMapNodeShape.compound => 11.6,
        WorldMapNodeShape.unpositioned => hasChildren ? 11.2 : 10.0,
        _ => 9.0,
      };
      canvas.drawCircle(center, moatRadius, moatPaint);
    }

    // 3. 4 种基础地标形态主体
    final fillPaint = Paint()
      ..color = coreColor
      ..style = PaintingStyle.fill;
    final strokePaint = Paint()
      ..color = coreColor
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.8
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;

    switch (shape) {
      case WorldMapNodeShape.standard:
        canvas.drawCircle(center, 7.0, fillPaint);
      case WorldMapNodeShape.compound:
        canvas.drawCircle(center, 9.2, strokePaint);
        canvas.drawCircle(center, 4.4, fillPaint);
      case WorldMapNodeShape.independent:
        if (isAutoLayout) {
          _drawDashedDiamond(canvas, center, 8.6, strokePaint);
          if (hasChildren) {
            canvas.drawPath(
              _diamondPath(center, 3.6),
              Paint()
                ..color = coreColor.withValues(alpha: 0.65)
                ..style = PaintingStyle.fill,
            );
          }
        } else if (hasChildren) {
          canvas.drawPath(_diamondPath(center, 9.4), strokePaint);
          canvas.drawPath(_diamondPath(center, 4.6), fillPaint);
        } else {
          canvas.drawPath(_diamondPath(center, 8.2), fillPaint);
        }
      case WorldMapNodeShape.unpositioned:
        if (hasChildren) {
          _drawDashedCircle(canvas, center, 9.0, strokePaint, 10);
          canvas.drawCircle(
            center,
            3.2,
            Paint()
              ..color = coreColor.withValues(alpha: 0.65)
              ..style = PaintingStyle.fill,
          );
        } else {
          _drawDashedCircle(canvas, center, 7.5, strokePaint, 8);
        }
    }
  }

  @override
  bool shouldRepaint(covariant _WorldMapNodeMarkerPainter oldDelegate) {
    return oldDelegate.shape != shape ||
        oldDelegate.hasChildren != hasChildren ||
        oldDelegate.isAutoLayout != isAutoLayout ||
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
