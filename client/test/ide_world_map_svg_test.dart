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

  group('安全边界与 DoS 防护回归', () {
    test('65 层合法嵌套 <g> 与超限节点数 SVG 在毫秒级返回 malformedXml 而不死循环', () {
      SvgEngine.clearCache();
      final deepSvg =
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'
          '${'<g>' * 65}<rect width="10" height="10"/>${'</g>' * 65}'
          '</svg>';
      expect(validateSafeSvgStatic(deepSvg).ok, isTrue);

      final sw = Stopwatch()..start();
      final deepResult = SvgEngine.parse(deepSvg);
      sw.stop();
      expect(deepResult.ok, isFalse);
      expect(deepResult.document, isNull);
      expect(deepResult.errors, contains(SvgValidationErrorCode.malformedXml));
      expect(sw.elapsedMilliseconds, lessThan(100));

      // 超限总节点数（> 50000）也快速返回 malformedXml 失败
      SvgEngine.clearCache();
      final hugeNodesSvg =
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">'
          '${'<g/>' * 50001}'
          '</svg>';
      final nodeSw = Stopwatch()..start();
      final hugeResult = SvgEngine.parse(hugeNodesSvg);
      nodeSw.stop();
      expect(hugeResult.ok, isFalse);
      expect(hugeResult.document, isNull);
      expect(hugeResult.errors, contains(SvgValidationErrorCode.malformedXml));
      expect(nodeSw.elapsedMilliseconds, lessThan(1000));

      // 畸形未闭合注释/标签等边界片段均安全返回且不挂死
      for (final malformed in const <String>[
        '<svg xmlns="http://www.w3.org/2000/svg">< ></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><rect x="1</svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><g><!-- unclosed</g></svg>',
        '<svg xmlns="http://www.w3.org/2000/svg"><g><![CDATA[unclosed</g></svg>',
      ]) {
        SvgEngine.clearCache();
        expect(() => SvgEngine.parse(malformed), returnsNormally);
      }
    });

    testWidgets(
      '15 层 × 4 扇出 <use> 与嵌套 <pattern> 受单帧渲染操作预算约束快速早停',
      (WidgetTester tester) async {
        SvgEngine.clearCache();
        final useBuf = StringBuffer(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs>'
          '<g id="u0"><rect width="6" height="6" fill="#a36a2b"/></g>',
        );
        for (var level = 1; level <= 15; level++) {
          useBuf.write('<g id="u$level">');
          for (var fan = 0; fan < 4; fan++) {
            useBuf.write('<use href="#u${level - 1}" x="$fan" y="$fan"/>');
          }
          useBuf.write('</g>');
        }
        useBuf.write('</defs><use href="#u15"/></svg>');
        final fanoutSvg = useBuf.toString();

        expect(validateSafeSvgStatic(fanoutSvg).ok, isTrue);
        final parsed = SvgEngine.parse(fanoutSvg);
        expect(parsed.ok, isTrue);

        final palette = SvgThemePalette.fromTokens(
          YggThemeTokens.paperLight,
          isDark: false,
        );
        final sw = Stopwatch()..start();
        final pixels = await tester.runAsync(
          () => _rasterizeSvg(parsed.document!, palette, width: 80, height: 80),
        );
        sw.stop();
        expect(pixels, isNotNull);
        expect(pixels!.length, 80 * 80 * 4);
        expect(sw.elapsedMilliseconds, lessThan(2000));

        // 嵌套 <pattern> 同样受操作预算约束快速完成
        SvgEngine.clearCache();
        const nestedPatternSvg = '''
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <defs>
    <pattern id="p1" width="2" height="2" patternUnits="userSpaceOnUse">
      <rect width="2" height="2" fill="url(#p2)"/>
    </pattern>
    <pattern id="p2" width="1" height="1" patternUnits="userSpaceOnUse">
      <rect width="1" height="1" fill="#273847"/>
    </pattern>
  </defs>
  <rect width="100" height="100" fill="url(#p1)"/>
</svg>''';
        final patParsed = SvgEngine.parse(nestedPatternSvg);
        expect(patParsed.ok, isTrue);
        final patSw = Stopwatch()..start();
        final patPixels = await tester.runAsync(
          () => _rasterizeSvg(
            patParsed.document!,
            palette,
            width: 80,
            height: 80,
          ),
        );
        patSw.stop();
        expect(patPixels, isNotNull);
        expect(patSw.elapsedMilliseconds, lessThan(2000));
      },
    );

    testWidgets(
      '溢出路径数值与超大 feGaussianBlur stdDeviation 均零异常安全渲染',
      (WidgetTester tester) async {
        for (final d in const <String>[
          'M 1e400 10 L 20 20',
          'M 10 10 L 1e400 20',
          'M 1e308 1e308 m 1e308 1e308 L 10 10',
          'M 10 10 A 1e400 1e400 0 1 0 50 50',
          'M 10 10 A 1e200 1e200 0 1 1 50 50',
        ]) {
          final path = parseSvgPathData(d);
          final bounds = path.getBounds();
          expect(bounds.left.isFinite, isTrue, reason: '路径 $d 边界 left 应有限');
          expect(bounds.top.isFinite, isTrue, reason: '路径 $d 边界 top 应有限');
          expect(bounds.right.isFinite, isTrue, reason: '路径 $d 边界 right 应有限');
          expect(bounds.bottom.isFinite, isTrue, reason: '路径 $d 边界 bottom 应有限');
        }

        SvgEngine.clearCache();
        const extremeSvg = '''
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <defs>
    <filter id="hugeBlur"><feGaussianBlur stdDeviation="999999"/></filter>
    <filter id="infBlur"><feGaussianBlur stdDeviation="1e400"/></filter>
  </defs>
  <rect x="10" y="10" width="40" height="40" fill="#a36a2b" filter="url(#hugeBlur)"/>
  <circle cx="60" cy="60" r="15" fill="#273847" filter="url(#infBlur)"/>
  <path d="M 10 10 L 1e400 20 Z" stroke="#22201d" stroke-width="2" stroke-dasharray="4 2" stroke-dashoffset="1e400"/>
  <rect x="0" y="0" width="1e400" height="20" fill="#c8d8e4"/>
</svg>''';

        final parsed = SvgEngine.parse(extremeSvg);
        expect(parsed.ok, isTrue);

        final palette = SvgThemePalette.fromTokens(
          YggThemeTokens.paperLight,
          isDark: false,
        );
        final pixels = await tester.runAsync(
          () => _rasterizeSvg(parsed.document!, palette, width: 100, height: 100),
        );
        expect(pixels, isNotNull);
        expect(pixels!.length, 100 * 100 * 4);
      },
    );
  });

  group('矢量 ui.Picture LRU 缓存与像素一致性', () {
    testWidgets(
      '同文档同色板跨缩放尺寸与透明度仅录制 1 次，切换暗色板递增，clearCache 释放后可重录且 LRU 有界淘汰',
      (WidgetTester tester) async {
        SvgEngine.clearCache();
        expect(SvgEngine.debugPictureRecordCount, 0);

        const sampleSvg = '''
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80">
  <rect width="120" height="80" fill="var(--ygg-water, #c8d8e4)"/>
  <circle cx="60" cy="40" r="18" fill="var(--ygg-accent, #a36a2b)"/>
</svg>''';
        final parsed = SvgEngine.parse(sampleSvg);
        expect(parsed.ok, isTrue);
        final doc = parsed.document!;

        final lightPalette = SvgThemePalette.fromTokens(
          YggThemeTokens.paperLight,
          isDark: false,
        );
        final darkPalette = SvgThemePalette.fromTokens(
          YggThemeTokens.charcoalDark,
          isDark: true,
        );

        await tester.runAsync(() async {
          // 模拟 50% / 100% / 300% targetRect 与不同透明度连续绘制
          await _rasterizeSvg(doc, lightPalette, width: 60, height: 40, opacity: 0.5);
          await _rasterizeSvg(doc, lightPalette, width: 120, height: 80, opacity: 1.0);
          await _rasterizeSvg(doc, lightPalette, width: 360, height: 240, opacity: 0.92);
          expect(SvgEngine.debugPictureRecordCount, 1);

          // 切换暗色语义色板：分桶新增 1 次录制
          await _rasterizeSvg(doc, darkPalette, width: 120, height: 80, opacity: 1.0);
          expect(SvgEngine.debugPictureRecordCount, 2);

          // 再次绘制亮色与暗色：均命中缓存
          await _rasterizeSvg(doc, lightPalette, width: 240, height: 160, opacity: 0.8);
          await _rasterizeSvg(doc, darkPalette, width: 240, height: 160, opacity: 0.6);
          expect(SvgEngine.debugPictureRecordCount, 2);

          // 清空缓存后归零，重新绘制可正常重录
          SvgEngine.clearCache();
          expect(SvgEngine.debugPictureRecordCount, 0);
          final freshDoc = SvgEngine.parse(sampleSvg).document!;
          await _rasterizeSvg(freshDoc, lightPalette, width: 120, height: 80);
          expect(SvgEngine.debugPictureRecordCount, 1);

          // 验证 LRU 上限（24 条）：写入 25 个不同文档会淘汰最旧条目，再次访问旧文档需重录
          SvgEngine.clearCache();
          final docs = <SvgDocument>[];
          for (var i = 0; i < 25; i++) {
            final s =
                '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">'
                '<rect width="20" height="20" fill="#${(i * 9 + 16).toRadixString(16).padLeft(2, '0')}4466"/></svg>';
            docs.add(SvgEngine.parse(s).document!);
            await _rasterizeSvg(docs.last, lightPalette, width: 20, height: 20);
          }
          expect(SvgEngine.debugPictureRecordCount, 25);
          // docs[1] 仍在缓存内（不新增录制）
          await _rasterizeSvg(docs[1], lightPalette, width: 20, height: 20);
          expect(SvgEngine.debugPictureRecordCount, 25);
          // docs[0] 已被 LRU 淘汰，再次绘制触发重录（同时淘汰并 dispose 当前最旧条目）
          await _rasterizeSvg(docs[0], lightPalette, width: 20, height: 20);
          expect(SvgEngine.debugPictureRecordCount, 26);
        });
      },
    );

    testWidgets(
      '含 evenodd、渐变、裁剪、图案、文本与 var(--ygg-...) 的 SVG 缓存回放像素完全一致',
      (WidgetTester tester) async {
        SvgEngine.clearCache();
        const complexSvg = '''
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 120">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="var(--ygg-water, #c8d8e4)"/>
      <stop offset="100%" stop-color="var(--ygg-land, #eae3d2)"/>
    </linearGradient>
    <clipPath id="frameClip">
      <rect x="6" y="6" width="148" height="108" rx="6"/>
    </clipPath>
    <pattern id="dotPat" width="12" height="12" patternUnits="userSpaceOnUse">
      <circle cx="6" cy="6" r="1.5" fill="var(--ygg-border, #d8d1c4)"/>
    </pattern>
  </defs>
  <g clip-path="url(#frameClip)">
    <rect x="0" y="0" width="160" height="120" fill="url(#bgGrad)"/>
    <rect x="0" y="0" width="160" height="120" fill="url(#dotPat)"/>
    <path fill="var(--ygg-accent, #a36a2b)" fill-rule="evenodd"
      d="M 40 20 L 120 20 L 120 100 L 40 100 Z M 60 40 L 100 40 L 100 80 L 60 80 Z"/>
    <text x="80" y="18" text-anchor="middle" font-size="10" fill="var(--ygg-ink, #22201d)">雾港</text>
  </g>
</svg>''';

        final parsed = SvgEngine.parse(complexSvg);
        expect(parsed.ok, isTrue);
        final doc = parsed.document!;
        final lightPalette = SvgThemePalette.fromTokens(
          YggThemeTokens.paperLight,
          isDark: false,
        );

        final first = await tester.runAsync(
          () => _rasterizeSvg(doc, lightPalette, width: 160, height: 120),
        );
        final second = await tester.runAsync(
          () => _rasterizeSvg(doc, lightPalette, width: 160, height: 120),
        );
        expect(SvgEngine.debugPictureRecordCount, 1);
        expect(first, isNotNull);
        expect(second, isNotNull);
        expect(second, orderedEquals(first!));

        // evenodd 镂空验证：环形实体区 (50, 60) 应为 accent 色，中心洞 (80, 60) 应露出底色而非 accent
        final ringPixel = _pixelAt(first, 160, 50, 60);
        final holePixel = _pixelAt(first, 160, 80, 60);
        expect(ringPixel.toARGB32(), lightPalette.accent.toARGB32());
        expect(holePixel.toARGB32(), isNot(equals(lightPalette.accent.toARGB32())));
      },
    );
  });
}
