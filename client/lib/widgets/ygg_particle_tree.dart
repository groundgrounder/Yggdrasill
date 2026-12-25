import 'package:flutter/material.dart';

import '../theme/ygg_tokens.dart';

/// 从仓库 `docs/assets/hero-light.svg` 提取的像素世界树坐标三元组 `(col, row, opacityLevel)`。
/// 原始视口 `900×320`，网格步进 `6.0`，偏置 `0.7`，方块尺寸 `4.6×4.6`，不透明度分四档。
const List<int> _kHeroTreeRects = <int>[
  8, 3, 1, 15, 3, 1, 108, 3, 2, 5, 4, 0, 17, 4, 1, 21, 4, 1, 28, 4, 0, 106, 4, 2,
  113, 4, 2, 40, 6, 0, 87, 6, 2, 110, 6, 2, 111, 6, 0, 118, 6, 2, 3, 7, 1, 5, 7, 1,
  28, 7, 1, 31, 7, 0, 33, 7, 1, 36, 7, 1, 45, 7, 0, 47, 7, 0, 48, 7, 1, 96, 7, 0,
  128, 7, 2, 9, 8, 0, 28, 8, 0, 50, 8, 1, 92, 8, 0, 96, 8, 1, 101, 8, 2, 106, 8, 2,
  112, 8, 1, 21, 9, 0, 28, 9, 1, 40, 9, 0, 47, 9, 1, 53, 9, 0, 61, 9, 0, 62, 9, 1,
  65, 9, 1, 97, 9, 1, 98, 9, 2, 100, 9, 2, 102, 9, 0, 103, 9, 0, 104, 9, 1, 105, 9, 2,
  107, 9, 2, 113, 9, 1, 114, 9, 1, 12, 10, 1, 22, 10, 1, 35, 10, 0, 38, 10, 1, 42, 10, 0,
  51, 10, 0, 64, 10, 0, 95, 10, 0, 96, 10, 0, 101, 10, 0, 103, 10, 1, 105, 10, 2, 112, 10, 2,
  113, 10, 0, 115, 10, 0, 116, 10, 0, 118, 10, 2, 126, 10, 0, 13, 11, 0, 17, 11, 1, 18, 11, 1,
  19, 11, 1, 30, 11, 1, 32, 11, 1, 37, 11, 1, 40, 11, 0, 43, 11, 1, 45, 11, 1, 48, 11, 0,
  49, 11, 0, 50, 11, 0, 59, 11, 1, 96, 11, 2, 97, 11, 1, 98, 11, 2, 99, 11, 1, 100, 11, 0,
  105, 11, 2, 106, 11, 2, 108, 11, 2, 112, 11, 2, 113, 11, 2, 114, 11, 2, 116, 11, 2, 117, 11, 2,
  118, 11, 1, 121, 11, 0, 10, 12, 0, 14, 12, 0, 21, 12, 0, 29, 12, 1, 31, 12, 1, 35, 12, 1,
  36, 12, 0, 37, 12, 1, 39, 12, 0, 41, 12, 0, 43, 12, 0, 50, 12, 0, 56, 12, 0, 58, 12, 0,
  69, 12, 1, 93, 12, 2, 96, 12, 2, 97, 12, 0, 98, 12, 1, 99, 12, 0, 100, 12, 3, 101, 12, 1,
  102, 12, 0, 103, 12, 1, 111, 12, 2, 113, 12, 0, 114, 12, 3, 115, 12, 1, 116, 12, 1, 117, 12, 2,
  118, 12, 1, 119, 12, 2, 123, 12, 0, 126, 12, 2, 5, 13, 1, 7, 13, 1, 11, 13, 1, 12, 13, 1,
  27, 13, 0, 34, 13, 0, 51, 13, 1, 54, 13, 1, 58, 13, 0, 60, 13, 1, 62, 13, 0, 66, 13, 1,
  71, 13, 1, 72, 13, 0, 80, 13, 0, 90, 13, 2, 95, 13, 0, 96, 13, 2, 99, 13, 0, 101, 13, 3,
  102, 13, 2, 104, 13, 2, 106, 13, 0, 108, 13, 3, 110, 13, 1, 113, 13, 2, 114, 13, 0, 115, 13, 3,
  117, 13, 2, 118, 13, 2, 26, 14, 1, 37, 14, 0, 47, 14, 0, 50, 14, 0, 55, 14, 1, 57, 14, 1,
  60, 14, 0, 62, 14, 1, 66, 14, 1, 69, 14, 0, 70, 14, 1, 74, 14, 1, 75, 14, 0, 79, 14, 0,
  91, 14, 0, 95, 14, 2, 98, 14, 2, 99, 14, 2, 100, 14, 1, 102, 14, 3, 103, 14, 0, 105, 14, 1,
  106, 14, 0, 108, 14, 3, 112, 14, 1, 113, 14, 1, 114, 14, 3, 117, 14, 0, 125, 14, 2, 4, 15, 0,
  40, 15, 0, 51, 15, 0, 60, 15, 0, 67, 15, 0, 72, 15, 1, 88, 15, 2, 91, 15, 1, 93, 15, 2,
  97, 15, 1, 101, 15, 0, 103, 15, 3, 105, 15, 3, 107, 15, 3, 108, 15, 3, 109, 15, 3, 111, 15, 1,
  112, 15, 1, 113, 15, 3, 116, 15, 1, 117, 15, 2, 119, 15, 2, 120, 15, 2, 121, 15, 3, 28, 16, 0,
  50, 16, 0, 61, 16, 1, 74, 16, 1, 75, 16, 0, 77, 16, 1, 83, 16, 0, 84, 16, 0, 93, 16, 2,
  96, 16, 2, 101, 16, 3, 102, 16, 3, 103, 16, 2, 104, 16, 2, 105, 16, 3, 107, 16, 1, 108, 16, 3,
  109, 16, 3, 110, 16, 1, 111, 16, 3, 113, 16, 2, 114, 16, 2, 118, 16, 1, 122, 16, 0, 129, 16, 1,
  55, 17, 1, 67, 17, 0, 77, 17, 2, 86, 17, 1, 87, 17, 0, 88, 17, 2, 89, 17, 0, 95, 17, 3,
  97, 17, 0, 99, 17, 1, 102, 17, 1, 104, 17, 3, 105, 17, 3, 106, 17, 1, 107, 17, 1, 108, 17, 2,
  109, 17, 1, 110, 17, 3, 111, 17, 3, 112, 17, 3, 113, 17, 3, 114, 17, 0, 119, 17, 2, 120, 17, 3,
  127, 17, 1, 28, 18, 1, 35, 18, 0, 36, 18, 0, 45, 18, 0, 46, 18, 1, 47, 18, 0, 51, 18, 0,
  56, 18, 0, 72, 18, 0, 77, 18, 2, 79, 18, 0, 83, 18, 0, 91, 18, 0, 94, 18, 2, 95, 18, 1,
  96, 18, 3, 97, 18, 2, 99, 18, 0, 100, 18, 1, 101, 18, 3, 103, 18, 0, 104, 18, 3, 105, 18, 3,
  106, 18, 1, 108, 18, 1, 109, 18, 3, 110, 18, 3, 112, 18, 3, 115, 18, 1, 116, 18, 2, 117, 18, 2,
  119, 18, 3, 120, 18, 2, 122, 18, 2, 123, 18, 1, 125, 18, 1, 126, 18, 0, 87, 19, 2, 94, 19, 0,
  95, 19, 1, 97, 19, 3, 98, 19, 0, 99, 19, 1, 100, 19, 2, 105, 19, 3, 106, 19, 1, 109, 19, 3,
  111, 19, 3, 112, 19, 2, 113, 19, 2, 116, 19, 1, 118, 19, 3, 119, 19, 2, 123, 19, 1, 125, 19, 2,
  126, 19, 3, 131, 19, 0, 66, 20, 0, 74, 20, 1, 78, 20, 2, 85, 20, 1, 88, 20, 2, 90, 20, 2,
  94, 20, 3, 96, 20, 3, 97, 20, 2, 98, 20, 2, 99, 20, 1, 100, 20, 2, 101, 20, 1, 102, 20, 1,
  104, 20, 2, 106, 20, 3, 107, 20, 1, 108, 20, 2, 109, 20, 2, 110, 20, 0, 111, 20, 3, 112, 20, 0,
  115, 20, 2, 116, 20, 2, 117, 20, 2, 118, 20, 3, 122, 20, 1, 123, 20, 3, 124, 20, 3, 127, 20, 2,
  84, 21, 2, 87, 21, 2, 88, 21, 0, 89, 21, 2, 90, 21, 3, 91, 21, 3, 92, 21, 2, 93, 21, 1,
  97, 21, 2, 98, 21, 3, 100, 21, 0, 101, 21, 0, 106, 21, 3, 107, 21, 3, 108, 21, 2, 109, 21, 2,
  110, 21, 3, 111, 21, 1, 113, 21, 2, 116, 21, 2, 117, 21, 3, 119, 21, 3, 120, 21, 3, 121, 21, 3,
  122, 21, 1, 126, 21, 1, 128, 21, 1, 89, 22, 1, 94, 22, 3, 95, 22, 3, 96, 22, 1, 97, 22, 1,
  99, 22, 3, 100, 22, 2, 107, 22, 3, 110, 22, 3, 113, 22, 2, 116, 22, 3, 117, 22, 3, 118, 22, 3,
  89, 23, 1, 92, 23, 2, 93, 23, 2, 95, 23, 0, 96, 23, 2, 97, 23, 3, 98, 23, 3, 99, 23, 2,
  100, 23, 3, 103, 23, 2, 105, 23, 1, 107, 23, 2, 108, 23, 3, 109, 23, 3, 110, 23, 3, 112, 23, 2,
  113, 23, 2, 114, 23, 2, 115, 23, 3, 116, 23, 3, 120, 23, 2, 122, 23, 2, 92, 24, 2, 99, 24, 2,
  100, 24, 3, 101, 24, 3, 103, 24, 1, 106, 24, 2, 108, 24, 3, 109, 24, 3, 114, 24, 3, 115, 24, 1,
  96, 25, 2, 101, 25, 3, 102, 25, 3, 104, 25, 2, 108, 25, 3, 109, 25, 3, 111, 25, 1, 112, 25, 3,
  113, 25, 3, 102, 26, 3, 103, 26, 3, 108, 26, 3, 109, 26, 3, 110, 26, 3, 111, 26, 3, 112, 26, 2,
  103, 27, 3, 104, 27, 3, 105, 27, 2, 108, 27, 3, 109, 27, 3, 110, 27, 3, 104, 28, 1, 105, 28, 3,
  106, 28, 3, 108, 28, 3, 109, 28, 3, 106, 29, 3, 107, 29, 3, 108, 29, 3, 109, 29, 3, 107, 30, 3,
  108, 30, 3, 109, 30, 1, 107, 31, 1, 108, 31, 3, 109, 31, 2, 107, 32, 1, 108, 32, 3, 109, 32, 2,
  107, 33, 2, 108, 33, 3, 109, 33, 1, 107, 34, 2, 108, 34, 3, 109, 34, 3, 107, 35, 2, 108, 35, 3,
  109, 35, 3, 107, 36, 1, 108, 36, 3, 109, 36, 3, 108, 37, 3, 109, 37, 3, 107, 38, 2, 108, 38, 3,
  109, 38, 3, 107, 39, 2, 108, 39, 3, 109, 39, 3, 107, 40, 2, 108, 40, 3, 109, 40, 3, 110, 40, 2,
  107, 41, 2, 108, 41, 3, 109, 41, 3, 107, 42, 2, 108, 42, 3, 109, 42, 3, 110, 42, 1, 107, 43, 2,
  108, 43, 3, 109, 43, 3, 110, 43, 3, 107, 44, 2, 108, 44, 3, 109, 44, 3, 110, 44, 3, 107, 45, 1,
  108, 45, 3, 109, 45, 3, 110, 45, 3, 103, 46, 2, 104, 46, 3, 105, 46, 3, 106, 46, 3, 107, 46, 3,
  108, 46, 3, 109, 46, 3, 110, 46, 3, 111, 46, 3, 112, 46, 3, 113, 46, 2, 88, 47, 0, 91, 47, 0,
  94, 47, 0, 98, 47, 3, 99, 47, 3, 100, 47, 3, 101, 47, 3, 102, 47, 3, 103, 47, 2, 104, 47, 3,
  105, 47, 3, 106, 47, 3, 107, 47, 3, 108, 47, 3, 109, 47, 3, 110, 47, 3, 111, 47, 3, 112, 47, 3,
  113, 47, 3, 114, 47, 3, 115, 47, 3, 116, 47, 3, 117, 47, 3, 118, 47, 3, 119, 47, 2, 121, 47, 1,
  124, 47, 0, 101, 48, 3, 102, 48, 3, 103, 48, 2, 104, 48, 1, 105, 48, 2, 108, 48, 3, 109, 48, 3,
  110, 48, 3, 111, 48, 2, 115, 48, 1, 116, 48, 2, 117, 48, 2, 120, 48, 2, 121, 48, 3, 110, 49, 2,
];

const List<double> _kHeroOpacityLevels = <double>[0.14, 0.32, 0.62, 0.95];

/// 与仓库 README 同源的像素粒子世界树题头绘制组件。
/// 采用纯静态确定性绘制与左侧渐隐遮罩，不创建周期 Ticker。
class YggParticleTreeMasthead extends StatelessWidget {
  const YggParticleTreeMasthead({super.key, this.color});

  final Color? color;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final ink = color ?? tokens.inkPrimary;
    return IgnorePointer(
      child: RepaintBoundary(
        child: ShaderMask(
          blendMode: BlendMode.dstIn,
          shaderCallback: (Rect bounds) {
            return const LinearGradient(
              begin: Alignment.centerLeft,
              end: Alignment.centerRight,
              colors: <Color>[
                Color.fromRGBO(0, 0, 0, 0),
                Color.fromRGBO(0, 0, 0, 0.25),
                Color.fromRGBO(0, 0, 0, 1),
              ],
              stops: <double>[0.0, 0.28, 0.56],
            ).createShader(bounds);
          },
          child: CustomPaint(
            painter: _YggParticleTreePainter(ink: ink),
            size: Size.infinite,
          ),
        ),
      ),
    );
  }
}

class _YggParticleTreePainter extends CustomPainter {
  const _YggParticleTreePainter({required this.ink});

  static const double _viewWidth = 900.0;
  static const double _viewHeight = 320.0;
  static const double _cellStep = 6.0;
  static const double _cellInset = 0.7;
  static const double _cellSize = 4.6;

  final Color ink;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    final scale = (size.height / _viewHeight).clamp(0.25, 2.5);
    final drawnWidth = _viewWidth * scale;
    final dx = size.width - drawnWidth;
    final dy = (size.height - _viewHeight * scale) * 0.5;

    final paints = List<Paint>.generate(
      _kHeroOpacityLevels.length,
      (int level) => Paint()
        ..color = ink.withValues(alpha: _kHeroOpacityLevels[level])
        ..style = PaintingStyle.fill,
    );

    canvas.save();
    canvas.translate(dx, dy);
    canvas.scale(scale);
    for (var i = 0; i < _kHeroTreeRects.length; i += 3) {
      final col = _kHeroTreeRects[i];
      final row = _kHeroTreeRects[i + 1];
      final level = _kHeroTreeRects[i + 2];
      canvas.drawRect(
        Rect.fromLTWH(
          col * _cellStep + _cellInset,
          row * _cellStep + _cellInset,
          _cellSize,
          _cellSize,
        ),
        paints[level],
      );
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant _YggParticleTreePainter oldDelegate) =>
      oldDelegate.ink != ink;
}

/// `3×3` 像素簇微标（默认 `11×11`）：按种子确定性呈现稀疏像素格。
class YggPixelClusterGlyph extends StatelessWidget {
  const YggPixelClusterGlyph({
    super.key,
    required this.seed,
    this.size = 11.0,
    this.color,
  });

  final String seed;
  final double size;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return SizedBox(
      width: size,
      height: size,
      child: CustomPaint(
        painter: _YggPixelClusterPainter(
          seed: seed,
          ink: color ?? tokens.inkPrimary,
        ),
      ),
    );
  }
}

class _YggPixelClusterPainter extends CustomPainter {
  const _YggPixelClusterPainter({required this.seed, required this.ink});

  final String seed;
  final Color ink;

  @override
  void paint(Canvas canvas, Size size) {
    if (size.isEmpty) return;
    var hash = 2166136261;
    for (final code in seed.codeUnits) {
      hash ^= code;
      hash = (hash * 16777619) & 0x7fffffff;
    }

    const grid = 3;
    const gap = 1.0;
    final cell = (size.shortestSide - gap * (grid - 1)) / grid;
    if (cell <= 0) return;

    // 保留核心中心与树形倾向格，避免稀疏过空
    final paintStrong = Paint()..color = ink.withValues(alpha: 0.92);
    final paintMid = Paint()..color = ink.withValues(alpha: 0.56);
    final paintSoft = Paint()..color = ink.withValues(alpha: 0.24);

    for (var row = 0; row < grid; row++) {
      for (var col = 0; col < grid; col++) {
        final idx = row * grid + col;
        final bit = (hash >> (idx * 3)) & 0x7;
        final isCenter = row == 1 && col == 1;
        final isAnchor = (row == 2 && col == 1) || (row == 0 && col == 1);
        final Paint? paint;
        if (isCenter) {
          paint = paintStrong;
        } else if (isAnchor) {
          paint = bit >= 2 ? paintStrong : paintMid;
        } else if (bit >= 5) {
          paint = paintStrong;
        } else if (bit >= 3) {
          paint = paintMid;
        } else if (bit >= 2) {
          paint = paintSoft;
        } else {
          paint = null;
        }
        if (paint == null) continue;
        canvas.drawRect(
          Rect.fromLTWH(col * (cell + gap), row * (cell + gap), cell, cell),
          paint,
        );
      }
    }
  }

  @override
  bool shouldRepaint(covariant _YggPixelClusterPainter oldDelegate) =>
      oldDelegate.seed != seed || oldDelegate.ink != ink;
}
