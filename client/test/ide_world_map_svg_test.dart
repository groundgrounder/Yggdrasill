import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:yggdrasill_client/features/ide/visuals/ide_world_map_svg.dart';
import 'package:yggdrasill_client/theme/ygg_tokens.dart';

Future<Uint8List> _rasterizeSvg(
  SvgDocument doc,
  SvgThemePalette palette, {
  int width = 120,
  int height = 80,
  double opacity = 1.0,
}) async {
  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder);
  final painter = WorldMapSvgBasemapPainter(
    document: doc,
    palette: palette,
    targetRect: Rect.fromLTWH(0, 0, width.toDouble(), height.toDouble()),
    opacity: opacity,
    stretchToBounds: true,
  );
  painter.paint(canvas, Size(width.toDouble(), height.toDouble()));
  final picture = recorder.endRecording();
  final image = await picture.toImage(width, height);
  final byteData = await image.toByteData(format: ui.ImageByteFormat.rawRgba);
  image.dispose();
  picture.dispose();
  return byteData!.buffer.asUint8List();
}

Color _pixelAt(Uint8List rgba, int width, int x, int y) {
  final idx = (y * width + x) * 4;
  return Color.fromARGB(rgba[idx + 3], rgba[idx], rgba[idx + 1], rgba[idx + 2]);
}

void main() {
  group('离线静态安全 SVG 校验矩阵', () {
    test('拒绝全部危险活动标签、外部声明、事件属性与外部/转义 URI', () {
      const dangerousSamples = <String, String>{
        'empty': '   ',
        'non-svg-root': '<div><svg></svg></div>',
        'script': '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
        'namespaced-script':
            '<svg xmlns="http://www.w3.org/2000/svg"><x:script>alert(1)</x:script></svg>',
        'foreignObject':
            '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div/></foreignObject></svg>',
        'iframe': '<svg xmlns="http://www.w3.org/2000/svg"><iframe/></svg>',
        'object': '<svg xmlns="http://www.w3.org/2000/svg"><object/></svg>',
        'embed': '<svg xmlns="http://www.w3.org/2000/svg"><embed/></svg>',
        'animate':
            '<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"><animate attributeName="x" to="20"/></rect></svg>',
        'animateTransform':
            '<svg xmlns="http://www.w3.org/2000/svg"><animateTransform/></svg>',
        'set': '<svg xmlns="http://www.w3.org/2000/svg"><set/></svg>',
        'discard': '<svg xmlns="http://www.w3.org/2000/svg"><discard/></svg>',
        'doctype':
            '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd"><svg xmlns="http://www.w3.org/2000/svg"/>',
        'entity':
            '<!ENTITY xxe "boom"><svg xmlns="http://www.w3.org/2000/svg"/>',
        'xml-stylesheet':
            '<?xml-stylesheet type="text/css" href="evil.css"?><svg xmlns="http://www.w3.org/2000/svg"/>',
        'onclick':
            '<svg xmlns="http://www.w3.org/2000/svg"><rect onclick="alert(1)" width="10" height="10"/></svg>',
        'onload':
            '<svg xmlns="http://www.w3.org/2000/svg" onload="evil()"/>',
        'external-href-https':
            '<svg xmlns="http://www.w3.org/2000/svg"><use href="https://evil.example/a.svg#x"/></svg>',
        'external-href-proto-rel':
            '<svg xmlns="http://www.w3.org/2000/svg"><use href="//evil.example/a.svg#x"/></svg>',
        'external-url':
            '<svg xmlns="http://www.w3.org/2000/svg"><rect fill="url(https://evil.example/a.png)" width="10" height="10"/></svg>',
        'data-html':
            '<svg xmlns="http://www.w3.org/2000/svg"><a href="data:text/html,<script/>"/></svg>',
        'data-svg':
            '<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/svg+xml,<svg/>"/></svg>',
        'javascript-uri':
            '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"/></svg>',
        'css-import':
            '<svg xmlns="http://www.w3.org/2000/svg"><style>@import url(evil.css);</style></svg>',
        'image-set':
            '<svg xmlns="http://www.w3.org/2000/svg"><style>.a{background:image-set("//evil.example/a.png" 1x)}</style></svg>',
        'xml-base':
            '<svg xmlns="http://www.w3.org/2000/svg" xml:base="https://evil.example/"/>',
        'numeric-entity':
            '<svg xmlns="http://www.w3.org/2000/svg"><text>&#x3c;script&#x3e;</text></svg>',
        'non-svg-xmlns':
            '<svg xmlns="http://www.w3.org/1999/xhtml"><rect width="10" height="10"/></svg>',
      };

      for (final entry in dangerousSamples.entries) {
        final v = validateSafeSvgStatic(entry.value);
        expect(v.ok, isFalse, reason: '样本 ${entry.key} 应被安全校验拒绝');
        final parsed = SvgEngine.parse(entry.value);
        expect(parsed.ok, isFalse, reason: '样本 ${entry.key} 解析应返回失败而非抛异常');
        expect(parsed.document, isNull);
      }
    });

    test('放行标准 SVG/xlink 命名空间与本地片段引用且缓存按哈希命中', () {
      SvgEngine.clearCache();
      const validSvg = '''<?xml version="1.0" encoding="UTF-8"?>
<!-- 雾港矢量底图 -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 200 100">
  <title>雾港地形</title>
  <desc>静态安全矢量测试</desc>
  <defs>
    <linearGradient id="sea" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="var(--ygg-water, #c8d8e4)"/>
      <stop offset="100%" stop-color="#9cb7cc"/>
    </linearGradient>
    <circle id="mark" cx="0" cy="0" r="6" fill="var(--ygg-accent, #a36a2b)"/>
  </defs>
  <rect width="200" height="100" fill="url(#sea)"/>
  <use xlink:href="#mark" x="100" y="50"/>
</svg>''';

      expect(validateSafeSvgStatic(validSvg).ok, isTrue);
      final p1 = SvgEngine.parse(validSvg);
      final p2 = SvgEngine.parse(validSvg);
      expect(p1.ok, isTrue);
      expect(p1.document, isNotNull);
      expect(p1.document!.viewBox, const Rect.fromLTWH(0, 0, 200, 100));
      expect(identical(p1.document, p2.document), isTrue);
    });
  });

  group('SVG 路径解析与几何能力', () {
    test('完整支持全部 20 条 path 指令（含相对指令、隐式重复坐标与椭圆弧 A/a）', () {
      const d =
          'M 10 10 L 40 10 40 30 l 10 5 H 60 h -5 V 50 v -5 '
          'C 65 45 70 55 80 50 c 5 -5 10 5 15 0 '
          'S 105 60 110 50 s 5 -10 10 0 '
          'Q 125 40 130 50 q 5 10 10 0 '
          'T 150 50 t 10 0 '
          'A 18 12 25 1 0 180 65 a 10 10 0 0 1 -20 10 Z '
          'm 5 5 l 8 0 z';
      final path = parseSvgPathData(d);
      final bounds = path.getBounds();
      expect(bounds.width, greaterThan(150));
      expect(bounds.height, greaterThan(50));
      expect(bounds.left, lessThanOrEqualTo(11));
    });
  });

  group('矢量渲染、主题语义色、defs 与环路保护', () {
    testWidgets('var(--ygg-...) 在暖纸亮色与深炭暗色间实时切换像素颜色', (WidgetTester tester) async {
      const themeSvg = '''
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80">
  <style>
    .bg { fill: var(--ygg-paper, #f7f4ee); }
    #sea { fill: var(--ygg-water, #c8d8e4); }
    rect.land { fill: var(--ygg-land, #eae3d2); stroke: var(--ygg-border, #d8d1c4); stroke-width: 2; }
  </style>
  <rect class="bg" width="120" height="80"/>
  <rect id="sea" x="0" y="0" width="60" height="80"/>
  <rect class="land" x="60" y="0" width="60" height="80" rx="4" ry="4"/>
</svg>''';

      final parsed = SvgEngine.parse(themeSvg);
      expect(parsed.ok, isTrue);

      final lightPalette = SvgThemePalette.fromTokens(
        YggThemeTokens.paperLight,
        isDark: false,
      );
      final darkPalette = SvgThemePalette.fromTokens(
        YggThemeTokens.charcoalDark,
        isDark: true,
      );

      final lightPixels = await tester.runAsync(
        () => _rasterizeSvg(parsed.document!, lightPalette),
      );
      final darkPixels = await tester.runAsync(
        () => _rasterizeSvg(parsed.document!, darkPalette),
      );

      final lightWater = _pixelAt(lightPixels!, 120, 20, 40);
      final darkWater = _pixelAt(darkPixels!, 120, 20, 40);
      final lightLand = _pixelAt(lightPixels, 120, 90, 40);
      final darkLand = _pixelAt(darkPixels, 120, 90, 40);

      expect(lightWater.toARGB32(), lightPalette.water.toARGB32());
      expect(darkWater.toARGB32(), darkPalette.water.toARGB32());
      expect(lightLand.toARGB32(), lightPalette.land.toARGB32());
      expect(darkLand.toARGB32(), darkPalette.land.toARGB32());
      expect(lightWater, isNot(equals(darkWater)));
    });

    testWidgets(
      '完整渲染渐变、裁剪、图案、高斯模糊、基础图元、transform 嵌套、中文字体与 use 环路保护',
      (WidgetTester tester) async {
        const richSvg = '''
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 160">
  <defs>
    <linearGradient id="lg" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="hsl(35, 30%, 88%)"/>
      <stop offset="100%" stop-color="rgba(163, 106, 43, 0.7)"/>
    </linearGradient>
    <radialGradient id="rg" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#fff8e8" stop-opacity="0.9"/>
      <stop offset="100%" stop-color="steelblue" stop-opacity="0.4"/>
    </radialGradient>
    <clipPath id="cp">
      <rect x="10" y="10" width="220" height="140" rx="8"/>
    </clipPath>
    <pattern id="pat" width="16" height="16" patternUnits="userSpaceOnUse">
      <circle cx="8" cy="8" r="2" fill="rgb(106, 101, 93)" opacity="0.35"/>
    </pattern>
    <filter id="inkBlur">
      <feGaussianBlur stdDeviation="2.5"/>
    </filter>
    <g id="cycleA"><use href="#cycleB" x="2" y="2"/></g>
    <g id="cycleB"><use href="#cycleA" x="2" y="2"/><circle cx="10" cy="10" r="3" fill="crimson"/></g>
  </defs>
  <g clip-path="url(#cp)">
    <rect x="0" y="0" width="240" height="160" fill="url(#lg)"/>
    <rect x="0" y="0" width="240" height="160" fill="url(#pat)"/>
    <ellipse cx="120" cy="80" rx="50" ry="30" fill="url(#rg)" filter="url(#inkBlur)"/>
    <g transform="translate(20, 20) rotate(12 30 30) scale(0.95)">
      <polygon points="10,40 35,12 60,40" fill="#8b7d6b" fill-opacity="0.5" stroke="#22201d" stroke-width="1.5" stroke-dasharray="4 2"/>
      <polyline points="5,55 25,45 45,58 70,48" fill="none" stroke="navy" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="10" y1="68" x2="80" y2="68" stroke="currentColor" stroke-width="1"/>
    </g>
    <use href="#cycleA" x="5" y="5"/>
    <text x="120" y="136" text-anchor="middle" font-size="14" font-weight="600" fill="var(--ygg-ink, #22201d)">
      雾港山川<tspan dx="4" dy="0" font-style="italic">总图</tspan>
    </text>
  </g>
</svg>''';

        final parsed = SvgEngine.parse(richSvg);
        expect(parsed.ok, isTrue);

        final palette = SvgThemePalette.fromTokens(
          YggThemeTokens.paperLight,
          isDark: false,
        );
        final pixels = await tester.runAsync(
          () => _rasterizeSvg(parsed.document!, palette, width: 240, height: 160),
        );
        expect(pixels, isNotNull);
        expect(pixels!.length, 240 * 160 * 4);
        // 确认画布中心确实有非透明矢量像素落墨且无无限递归崩溃
        final center = _pixelAt(pixels, 240, 120, 80);
        expect(center.a, greaterThan(0.5));
      },
    );
  });
}
