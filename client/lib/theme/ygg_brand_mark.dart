import 'dart:math' as math;

import 'package:flutter/material.dart';

/// Yggdrasill 方案 `2C` 同源纯数学矢量品牌徽标（`D-2026-12-09-03`）：
/// - 暖纸微渐变底板（`#F8F3E8` → `#EFE8D9`），亮/暗双背景均附克制 1px 低透明轮廓线确保边缘清晰；
/// - 笔尖分出三条渐宽直暖褐茶墨射线（`#8E5C38`，全直线零弧线）；
/// - 右上 1/4 凌厉深墨黑三角（`#1B1612`）与近尖端笔直暖白切缝（`#F6F1E5`，严格裁切在黑三角内部）；
/// 与 `client/scripts/generate-app-icons.mjs` 产出的四端 13 份原生应用图标在归一化 `[0, 100]` 画布上 100% 同源。
class YggBrandMark extends StatelessWidget {
  const YggBrandMark({super.key, this.size = 28, this.borderRadius});

  final double size;
  final double? borderRadius;

  @override
  Widget build(BuildContext context) {
    final radius = borderRadius ?? (size * 0.24);
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final outlineColor = isDark
        ? const Color(0x29EDEAE2)
        : const Color(0x2422201D);

    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(
        painter: _YggBrandMarkPainter(
          radius: radius,
          outlineColor: outlineColor,
        ),
      ),
    );
  }
}

class _YggBrandMarkPainter extends CustomPainter {
  const _YggBrandMarkPainter({
    required this.radius,
    required this.outlineColor,
  });

  final double radius;
  final Color outlineColor;

  static const Color _paperTop = Color(0xFFF8F3E8);
  static const Color _paperBottom = Color(0xFFEFE8D9);
  static const Color _teaInk = Color(0xFF8E5C38);
  static const Color _deepInk = Color(0xFF1B1612);
  static const Color _slitWhite = Color(0xFFF6F1E5);

  static Path _taperedQuadPath(
    double ax,
    double ay,
    double bx,
    double by,
    double w1,
    double w2,
    double sx,
    double sy,
  ) {
    final dx = bx - ax;
    final dy = by - ay;
    final len = math.sqrt(dx * dx + dy * dy);
    final nx = -dy / len;
    final ny = dx / len;
    final h1 = w1 * 0.5;
    final h2 = w2 * 0.5;
    return Path()
      ..moveTo((ax + nx * h1) * sx, (ay + ny * h1) * sy)
      ..lineTo((bx + nx * h2) * sx, (by + ny * h2) * sy)
      ..lineTo((bx - nx * h2) * sx, (by - ny * h2) * sy)
      ..lineTo((ax - nx * h1) * sx, (ay - ny * h1) * sy)
      ..close();
  }

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    final rrect = RRect.fromRectAndRadius(rect, Radius.circular(radius));
    final sx = size.width / 100.0;
    final sy = size.height / 100.0;

    canvas.save();
    canvas.clipRRect(rrect);

    // 1. 暖纸微渐变底板（顶部 #F8F3E8 -> 底部 #EFE8D9）
    final bgPaint = Paint()
      ..shader = const LinearGradient(
        begin: Alignment.topCenter,
        end: Alignment.bottomCenter,
        colors: <Color>[_paperTop, _paperBottom],
      ).createShader(rect);
    canvas.drawRect(rect, bgPaint);

    // 2. 渐宽直暖褐茶墨三岔射线（#8E5C38，全直线零弧线）
    final rayPaint = Paint()
      ..color = _teaInk
      ..style = PaintingStyle.fill
      ..isAntiAlias = true;
    canvas.drawPath(
      _taperedQuadPath(43.0, 59.0, 35.0, 67.0, 1.6, 3.4, sx, sy),
      rayPaint,
    );
    canvas.drawPath(
      _taperedQuadPath(35.0, 67.0, -4.0, 36.0, 2.4, 3.0, sx, sy),
      rayPaint,
    );
    canvas.drawPath(
      _taperedQuadPath(35.0, 67.0, -4.0, 78.0, 3.2, 4.4, sx, sy),
      rayPaint,
    );
    canvas.drawPath(
      _taperedQuadPath(35.0, 67.0, 15.0, 104.0, 2.6, 3.4, sx, sy),
      rayPaint,
    );

    // 3. 右上 1/4 凌厉深墨黑三角（#1B1612）
    final trianglePath = Path()
      ..moveTo(43.0 * sx, 59.0 * sy)
      ..lineTo(54.0 * sx, -2.0 * sy)
      ..lineTo(102.0 * sx, -2.0 * sy)
      ..lineTo(102.0 * sx, 46.0 * sy)
      ..close();
    canvas.drawPath(
      trianglePath,
      Paint()
        ..color = _deepInk
        ..style = PaintingStyle.fill
        ..isAntiAlias = true,
    );

    // 4. 近尖端笔直暖白切缝（#F6F1E5，严格裁切在黑三角内部，零弧线）
    canvas.save();
    canvas.clipPath(trianglePath);
    canvas.drawPath(
      _taperedQuadPath(42.0, 36.0, 65.0, 59.0, 2.3, 2.3, sx, sy),
      Paint()
        ..color = _slitWhite
        ..style = PaintingStyle.fill
        ..isAntiAlias = true,
    );
    canvas.restore();

    canvas.restore();

    // 5. 亮/暗双背景克制 1px 轮廓线，确保暖纸底板边缘清晰
    final borderRect = rect.deflate(0.5);
    final borderRRect = RRect.fromRectAndRadius(
      borderRect,
      Radius.circular(math.max(0.0, radius - 0.5)),
    );
    canvas.drawRRect(
      borderRRect,
      Paint()
        ..color = outlineColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.0
        ..isAntiAlias = true,
    );
  }

  @override
  bool shouldRepaint(covariant _YggBrandMarkPainter oldDelegate) =>
      oldDelegate.radius != radius || oldDelegate.outlineColor != outlineColor;
}
