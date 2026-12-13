import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../../models/ide_visual_models.dart';
import '../../../theme/ygg_tokens.dart';
import 'ide_world_map_layout.dart';

/// 暖纸/深炭书页风地图画布绘制器：
/// - 极简点阵与经纬参考底纹（不叠加底图）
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

  bool _isNodeOnActiveFloor(String nodeId) {
    if (selectedZLevel == null) return true;
    final z = nodeZLevels[nodeId] ?? 0.0;
    return (z - selectedZLevel!).abs() < 1e-6;
  }

  @override
  void paint(Canvas canvas, Size size) {
    _paintPaperGrid(canvas, size);
    _paintExitConnectors(canvas);
    _paintChannels(canvas);
    _paintMeasureOverlay(canvas);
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
        ..strokeWidth = 2.0
        ..style = PaintingStyle.stroke;
      _drawDashedLine(canvas, fromPos, toPos, straightPaint, 8.0, 5.0);
    }

    // 2. 通道最短路高亮折线（暖茶琥珀 semanticWarning）
    if (res != null && res.route.reachable && res.route.path.length >= 2) {
      final routePaint = Paint()
        ..color = tokens.semanticWarning
        ..strokeWidth = 3.2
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
