import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';

import '../../../theme/ygg_tokens.dart';

/// 离线静态安全 SVG 解析错误码（由调用方映射至本地化文案）。
enum SvgValidationErrorCode {
  emptySource,
  invalidRootSvg,
  forbiddenActiveOrDeclaration,
  forbiddenEventAttribute,
  forbiddenExternalOrUnsafeUri,
  malformedXml,
}

/// 静态安全校验结果。
@immutable
class SvgValidationResult {
  const SvgValidationResult({required this.ok, required this.errors});

  final bool ok;
  final List<SvgValidationErrorCode> errors;
}

/// 解析后的离线安全 SVG 文档。
@immutable
class SvgDocument {
  const SvgDocument({
    required this.contentHash,
    required this.viewBox,
    required this.width,
    required this.height,
    required this.preserveAspectRatio,
    required this.root,
    required this.elementsById,
    required this.cssRules,
    required this.rootCssVars,
  });

  final int contentHash;
  final Rect viewBox;
  final double width;
  final double height;
  final String preserveAspectRatio;
  final SvgNode root;
  final Map<String, SvgNode> elementsById;
  final List<SvgCssRule> cssRules;
  final Map<String, String> rootCssVars;
}

/// 解析入口返回结果（绝不向外抛出未捕获异常）。
@immutable
class SvgParseResult {
  const SvgParseResult.success(this.document)
    : ok = true,
      errors = const <SvgValidationErrorCode>[];

  const SvgParseResult.failure(this.errors) : ok = false, document = null;

  final bool ok;
  final SvgDocument? document;
  final List<SvgValidationErrorCode> errors;
}

/// 主题语义色板，将 `var(--ygg-...)` 绑定至当前亮/暗 `YggThemeTokens`。
@immutable
class SvgThemePalette {
  const SvgThemePalette({
    required this.isDark,
    required this.paper,
    required this.ink,
    required this.inkMuted,
    required this.water,
    required this.land,
    required this.accent,
    required this.border,
  });

  factory SvgThemePalette.fromTokens(
    YggThemeTokens tokens, {
    required bool isDark,
  }) {
    return SvgThemePalette(
      isDark: isDark,
      paper: tokens.canvas,
      ink: tokens.inkPrimary,
      inkMuted: tokens.inkSecondary,
      water: tokens.mapWater,
      land: tokens.mapLand,
      accent: tokens.semanticWarning,
      border: tokens.mapBorder,
    );
  }

  final bool isDark;
  final Color paper;
  final Color ink;
  final Color inkMuted;
  final Color water;
  final Color land;
  final Color accent;
  final Color border;

  Color? resolveVar(String name) {
    switch (name) {
      case '--ygg-paper':
        return paper;
      case '--ygg-ink':
        return ink;
      case '--ygg-ink-muted':
        return inkMuted;
      case '--ygg-water':
        return water;
      case '--ygg-land':
        return land;
      case '--ygg-accent':
        return accent;
      case '--ygg-border':
        return border;
      default:
        return null;
    }
  }

  @override
  bool operator ==(Object other) =>
      other is SvgThemePalette &&
      other.isDark == isDark &&
      other.paper == paper &&
      other.ink == ink &&
      other.inkMuted == inkMuted &&
      other.water == water &&
      other.land == land &&
      other.accent == accent &&
      other.border == border;

  @override
  int get hashCode =>
      Object.hash(isDark, paper, ink, inkMuted, water, land, accent, border);
}

/// XML 节点。
class SvgNode {
  SvgNode({
    required this.tag,
    required this.attributes,
    this.text = '',
    List<SvgNode>? children,
  }) : children = children ?? <SvgNode>[],
       trimmedId = attributes['id']?.trim() ?? '',
       classSet = _parseClassSet(attributes['class']);

  /// 文本节点以 `#text` 标识；元素节点为去命名空间前缀的小写标签名。
  final String tag;
  final Map<String, String> attributes;
  final String text;
  final List<SvgNode> children;
  final String trimmedId;
  final Set<String> classSet;

  bool _basePathComputed = false;
  Path? _cachedBasePath;
  bool _transformComputed = false;
  Float64List? _cachedTransform;

  bool get isText => tag == '#text';
  String? get id => attributes['id'];

  String? attr(String name) => attributes[name];

  String? hrefAttr() {
    final h = attributes['href'] ?? attributes['xlink:href'];
    return h?.trim();
  }

  Path? getOrBuildBasePath(Path? Function() builder) {
    if (!_basePathComputed) {
      _cachedBasePath = builder();
      _basePathComputed = true;
    }
    return _cachedBasePath;
  }

  Float64List? getOrBuildTransformMatrix() {
    if (!_transformComputed) {
      final raw = attributes['transform'];
      if (raw != null && raw.trim().isNotEmpty) {
        _cachedTransform = _parseTransformMatrix(raw);
      }
      _transformComputed = true;
    }
    return _cachedTransform;
  }
}

/// 简化 CSS 规则项。
@immutable
class SvgCssRule {
  SvgCssRule({
    required this.selector,
    required this.specificity,
    required this.order,
    required this.declarations,
    List<List<String>>? selectorParts,
  }) : selectorParts = selectorParts ?? _compileSelectorParts(selector);

  final String selector;
  final int specificity;
  final int order;
  final Map<String, String> declarations;
  final List<List<String>> selectorParts;
}

final RegExp _svgWsRe = RegExp(r'\s+');
final RegExp _svgCssCommentRe = RegExp(r'/\*[\s\S]*?\*/');
final RegExp _svgCssBlockRe = RegExp(r'([^{}]+)\{([^{}]*)\}');
final RegExp _svgImportantRe = RegExp(r'\s*!important\s*$');
final RegExp _svgSelectorSepRe = RegExp(r'[#.]');
final RegExp _svgSimpleTokenRe = RegExp(r'([#.]?[A-Za-z0-9_-]+)');
final RegExp _svgTransformFnRe = RegExp(r'([a-zA-Z]+)\s*\(([^)]*)\)');
final RegExp _svgNumberListRe = RegExp(
  r'[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?',
);
final RegExp _svgUrlFragmentRe = RegExp(
  r'''url\(\s*['"]?#([^'"\s)]+)['"]?\s*\)''',
  caseSensitive: false,
);
final RegExp _svgColorSplitRe = RegExp(r'[\s,]+');

Set<String> _parseClassSet(String? rawClass) {
  if (rawClass == null || rawClass.isEmpty) return const <String>{};
  final result = <String>{};
  for (final token in rawClass.split(_svgWsRe)) {
    if (token.isNotEmpty) result.add(token);
  }
  return result.isEmpty ? const <String>{} : result;
}

List<List<String>> _compileSelectorParts(String selector) {
  final parts = <List<String>>[];
  for (final rawPart in selector.split(_svgWsRe)) {
    if (rawPart.isEmpty) continue;
    if (rawPart == '*' || rawPart == ':root') {
      parts.add(<String>[rawPart]);
      continue;
    }
    final tokens = <String>[];
    for (final m in _svgSimpleTokenRe.allMatches(rawPart)) {
      final tok = m.group(1)!;
      if (tok.startsWith('#') || tok.startsWith('.')) {
        tokens.add(tok);
      } else {
        tokens.add(tok.toLowerCase());
      }
    }
    if (tokens.isNotEmpty) parts.add(tokens);
  }
  return parts;
}

bool _stringListEquals(List<String>? a, List<String>? b) {
  if (identical(a, b)) return true;
  if (a == null || b == null || a.length != b.length) return false;
  for (var i = 0; i < a.length; i++) {
    if (a[i] != b[i]) return false;
  }
  return true;
}

/// 与 `core/spatial.mjs::validateSafeSvg` 同口径的静态安全子集校验。
SvgValidationResult validateSafeSvgStatic(String source) {
  final errors = <SvgValidationErrorCode>[];
  if (source.trim().isEmpty) {
    return const SvgValidationResult(
      ok: false,
      errors: <SvgValidationErrorCode>[
        SvgValidationErrorCode.emptySource,
        SvgValidationErrorCode.invalidRootSvg,
      ],
    );
  }

  final body = source
      .replaceFirst(RegExp(r'^\s*<\?xml\s[^?]*\?>', caseSensitive: false), '')
      .replaceAll(RegExp(r'<!--[\s\S]*?-->'), '')
      .trim();

  final startsSvg = RegExp(
    r'^<svg(?=[\s/>])[^>]*>',
    caseSensitive: false,
  ).hasMatch(body);
  final endsSvg = RegExp(
    r'(?:</svg\s*>|^<svg[^>]*/>)$',
    caseSensitive: false,
  ).hasMatch(body);
  if (!startsSvg || !endsSvg) {
    errors.add(SvgValidationErrorCode.invalidRootSvg);
  }

  final forbiddenActive = RegExp(
    r'<(?:[^\s<>:]+:)?(?:script|foreignObject|iframe|object|embed|animate\w*|set|discard)\b|<!\s*(?:ENTITY|DOCTYPE)|<\?xml-stylesheet',
    caseSensitive: false,
  );
  if (forbiddenActive.hasMatch(source)) {
    errors.add(SvgValidationErrorCode.forbiddenActiveOrDeclaration);
  }

  if (RegExp(r'\bon[a-z]+\s*=', caseSensitive: false).hasMatch(source)) {
    errors.add(SvgValidationErrorCode.forbiddenEventAttribute);
  }

  final externalRef = RegExp(
    r'''\b(?:href|src)\s*=(?!\s*["']#)|url\((?!\s*["']?#)''',
    caseSensitive: false,
  );
  final markupRe = RegExp(
    r'''<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<[a-zA-Z_:](?:[^<>"']|"[^"<]*"|'[^'<]*')*>''',
  );
  final nsAttrRe = RegExp(
    r'''"[^"]*"|'[^']*'|\sxmlns(?::[a-z0-9_-]+)?\s*=\s*(["'])http://www\.w3\.org/(?:2000/svg|1999/xlink)\1(?=[\s/>])''',
  );
  final scanSource = source.replaceAllMapped(markupRe, (Match m) {
    final tag = m.group(0)!;
    if (tag.startsWith('<!') || tag.startsWith('<?')) return tag;
    return tag.replaceAllMapped(nsAttrRe, (Match am) {
      return am.group(1) != null ? ' ' : am.group(0)!;
    });
  });

  final unsafeRe = RegExp(
    r'https?://|(?:java|vb)script\s*:|data\s*:\s*(?:text/html|image/svg\+xml)|@import|\\|&#|xml:base\s*=|(?:^|[^\w-])(?:-webkit-)?image-set\s*\(',
    caseSensitive: false,
  );
  if (unsafeRe.hasMatch(scanSource) || externalRef.hasMatch(source)) {
    errors.add(SvgValidationErrorCode.forbiddenExternalOrUnsafeUri);
  }

  return SvgValidationResult(ok: errors.isEmpty, errors: errors);
}

/// 纯 Dart SVG 文档解析器与轻量 LRU 缓存（按内容哈希缓存解析树与无损矢量 Picture）。
class SvgEngine {
  static final Map<int, _CachedParseEntry> _cache = <int, _CachedParseEntry>{};
  static final Map<_PictureCacheKey, _CachedPictureEntry> _pictureCache =
      <_PictureCacheKey, _CachedPictureEntry>{};
  static const int _maxCacheEntries = 24;
  static const int _maxPictureCacheEntries = 24;
  static int _debugPictureRecordCount = 0;

  /// 测试用：累计实际录制的 `ui.Picture` 次数（`clearCache` 时归零）。
  @visibleForTesting
  static int get debugPictureRecordCount => _debugPictureRecordCount;

  static int _fnv1aHash(String text) {
    var hash = 0x811c9dc5;
    for (var i = 0; i < text.length; i++) {
      hash ^= text.codeUnitAt(i);
      hash = (hash * 0x01000193) & 0x7fffffff;
    }
    return hash ^ text.length;
  }

  static void clearCache() {
    _cache.clear();
    for (final entry in _pictureCache.values) {
      entry.picture.dispose();
    }
    _pictureCache.clear();
    _debugPictureRecordCount = 0;
  }

  static SvgParseResult parse(String source) {
    final key = _fnv1aHash(source);
    final cached = _cache[key];
    if (cached != null && cached.source == source) {
      // 刷新 LRU 顺序
      _cache.remove(key);
      _cache[key] = cached;
      return cached.result;
    }

    final result = _parseUncached(source, key);
    if (_cache.length >= _maxCacheEntries) {
      _cache.remove(_cache.keys.first);
    }
    _cache[key] = _CachedParseEntry(source: source, result: result);
    return result;
  }

  /// 获取或按 `viewBox` 空间录制无损矢量 `ui.Picture`（有界 LRU，淘汰时自动 `dispose`）。
  static ui.Picture getOrRecordPicture({
    required SvgDocument document,
    required SvgThemePalette palette,
    String? fontFamily,
    List<String>? fontFamilyFallback,
  }) {
    final key = _PictureCacheKey(
      contentHash: document.contentHash,
      palette: palette,
      fontFamily: fontFamily,
      fontFamilyFallback: fontFamilyFallback == null
          ? null
          : List<String>.unmodifiable(fontFamilyFallback),
    );
    final existing = _pictureCache[key];
    if (existing != null) {
      if (identical(existing.document, document)) {
        // 命中：移至 LRU 尾部
        _pictureCache.remove(key);
        _pictureCache[key] = existing;
        return existing.picture;
      }
      // 哈希冲突或文档实例替换：移除并释放旧 Picture
      _pictureCache.remove(key);
      existing.picture.dispose();
    }

    final recorder = ui.PictureRecorder();
    final recordCanvas = Canvas(recorder);
    final renderer = _SvgCanvasRenderer(
      document: document,
      palette: palette,
      fontFamily: fontFamily,
      fontFamilyFallback: fontFamilyFallback,
    );
    renderer.renderDocumentContent(recordCanvas);
    final picture = recorder.endRecording();
    _debugPictureRecordCount++;

    while (_pictureCache.length >= _maxPictureCacheEntries) {
      final evicted = _pictureCache.remove(_pictureCache.keys.first);
      evicted?.picture.dispose();
    }
    _pictureCache[key] = _CachedPictureEntry(
      document: document,
      picture: picture,
    );
    return picture;
  }

  static SvgParseResult _parseUncached(String source, int hash) {
    final validation = validateSafeSvgStatic(source);
    if (!validation.ok) {
      return SvgParseResult.failure(validation.errors);
    }
    try {
      final parser = _SvgXmlParser(source);
      final root = parser.parseRoot();
      if (root == null || root.tag != 'svg') {
        return const SvgParseResult.failure(<SvgValidationErrorCode>[
          SvgValidationErrorCode.malformedXml,
        ]);
      }

      final elementsById = <String, SvgNode>{};
      final cssBuffer = StringBuffer();
      void collectMeta(SvgNode node, int depth) {
        if (depth > 64) return;
        final id = node.id?.trim();
        if (id != null && id.isNotEmpty) {
          elementsById.putIfAbsent(id, () => node);
        }
        if (node.tag == 'style') {
          for (final child in node.children) {
            if (child.isText) cssBuffer.writeln(child.text);
          }
          return;
        }
        for (final child in node.children) {
          if (!child.isText) collectMeta(child, depth + 1);
        }
      }

      collectMeta(root, 0);
      final cssParsed = _parseStylesheet(cssBuffer.toString());

      final rawW = _parseSvgLength(root.attr('width'));
      final rawH = _parseSvgLength(root.attr('height'));
      final vb = _parseViewBox(root.attr('viewBox'));
      final viewBox =
          vb ??
          Rect.fromLTWH(
            0,
            0,
            (rawW != null && rawW > 0) ? rawW : 1000.0,
            (rawH != null && rawH > 0) ? rawH : 1000.0,
          );
      final width = (rawW != null && rawW > 0) ? rawW : viewBox.width;
      final height = (rawH != null && rawH > 0) ? rawH : viewBox.height;
      final par = (root.attr('preserveAspectRatio') ?? 'xMidYMid meet').trim();

      return SvgParseResult.success(
        SvgDocument(
          contentHash: hash,
          viewBox: viewBox,
          width: width,
          height: height,
          preserveAspectRatio: par,
          root: root,
          elementsById: elementsById,
          cssRules: cssParsed.rules,
          rootCssVars: cssParsed.rootVars,
        ),
      );
    } catch (_) {
      return const SvgParseResult.failure(<SvgValidationErrorCode>[
        SvgValidationErrorCode.malformedXml,
      ]);
    }
  }
}

class _CachedParseEntry {
  const _CachedParseEntry({required this.source, required this.result});
  final String source;
  final SvgParseResult result;
}

class _PictureCacheKey {
  const _PictureCacheKey({
    required this.contentHash,
    required this.palette,
    required this.fontFamily,
    required this.fontFamilyFallback,
  });

  final int contentHash;
  final SvgThemePalette palette;
  final String? fontFamily;
  final List<String>? fontFamilyFallback;

  @override
  bool operator ==(Object other) =>
      other is _PictureCacheKey &&
      other.contentHash == contentHash &&
      other.palette == palette &&
      other.fontFamily == fontFamily &&
      _stringListEquals(other.fontFamilyFallback, fontFamilyFallback);

  @override
  int get hashCode => Object.hash(
    contentHash,
    palette,
    fontFamily,
    fontFamilyFallback == null ? null : Object.hashAll(fontFamilyFallback!),
  );
}

class _CachedPictureEntry {
  const _CachedPictureEntry({required this.document, required this.picture});
  final SvgDocument document;
  final ui.Picture picture;
}

/// 地图底图矢量绘制器（支持任意倍率 20%–800% 无损渲染、亮/暗语义主题自动适配）。
class WorldMapSvgBasemapPainter extends CustomPainter {
  const WorldMapSvgBasemapPainter({
    required this.document,
    required this.palette,
    required this.targetRect,
    this.opacity = 1.0,
    this.stretchToBounds = true,
    this.fontFamily,
    this.fontFamilyFallback,
  });

  final SvgDocument document;
  final SvgThemePalette palette;
  final Rect targetRect;
  final double opacity;
  final bool stretchToBounds;
  final String? fontFamily;
  final List<String>? fontFamilyFallback;

  @override
  void paint(Canvas canvas, Size size) {
    final vb = document.viewBox;
    if (targetRect.width <= 0 ||
        targetRect.height <= 0 ||
        opacity <= 0 ||
        vb.width <= 0 ||
        vb.height <= 0) {
      return;
    }

    final picture = SvgEngine.getOrRecordPicture(
      document: document,
      palette: palette,
      fontFamily: fontFamily,
      fontFamilyFallback: fontFamilyFallback,
    );

    canvas.save();
    canvas.clipRect(targetRect);

    final hasOpacityLayer = opacity < 0.999;
    if (hasOpacityLayer) {
      canvas.saveLayer(
        targetRect,
        Paint()..color = Color.fromRGBO(0, 0, 0, opacity.clamp(0.0, 1.0)),
      );
    }

    final fit = _computeViewportTransform(
      vb: vb,
      target: targetRect,
      preserveAspectRatio: stretchToBounds
          ? 'none'
          : document.preserveAspectRatio,
    );
    canvas.translate(fit.tx, fit.ty);
    canvas.scale(fit.sx, fit.sy);
    canvas.drawPicture(picture);

    if (hasOpacityLayer) {
      canvas.restore();
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant WorldMapSvgBasemapPainter oldDelegate) {
    return oldDelegate.document.contentHash != document.contentHash ||
        !identical(oldDelegate.document, document) ||
        oldDelegate.palette != palette ||
        oldDelegate.targetRect != targetRect ||
        (oldDelegate.opacity - opacity).abs() > 1e-4 ||
        oldDelegate.stretchToBounds != stretchToBounds ||
        oldDelegate.fontFamily != fontFamily ||
        !_stringListEquals(oldDelegate.fontFamilyFallback, fontFamilyFallback);
  }
}

// =============================================================================
// XML 解析器
// =============================================================================

class _SvgXmlParseException implements Exception {
  const _SvgXmlParseException(this.reason);
  final String reason;
}

class _SvgXmlParser {
  _SvgXmlParser(this.input);

  final String input;
  int _pos = 0;
  int _nodeCount = 0;

  static const int _maxDepth = 64;
  static const int _maxNodes = 50000;

  static const Set<String> _ignoredSubtrees = <String>{
    'title',
    'desc',
    'metadata',
  };

  bool get _eof => _pos >= input.length;

  void _consumeNodeBudget() {
    _nodeCount++;
    if (_nodeCount > _maxNodes) {
      throw const _SvgXmlParseException('XML node count limit exceeded');
    }
  }

  void _skipWs() {
    while (!_eof) {
      final c = input.codeUnitAt(_pos);
      if (c == 0x20 || c == 0x09 || c == 0x0A || c == 0x0D) {
        _pos++;
      } else {
        break;
      }
    }
  }

  bool _startsWith(String s) => input.startsWith(s, _pos);

  SvgNode? parseRoot() {
    while (!_eof) {
      final beforePos = _pos;
      _skipWs();
      if (_eof) break;
      if (_startsWith('<?')) {
        final end = input.indexOf('?>', _pos + 2);
        if (end < 0) {
          throw const _SvgXmlParseException('Unclosed processing instruction');
        }
        _pos = end + 2;
      } else if (_startsWith('<!--')) {
        final end = input.indexOf('-->', _pos + 4);
        if (end < 0) {
          throw const _SvgXmlParseException('Unclosed comment');
        }
        _pos = end + 3;
      } else if (_startsWith('<')) {
        return _parseElement(0);
      } else {
        _pos++;
      }
      if (_pos <= beforePos) {
        throw const _SvgXmlParseException('XML root parser stalled');
      }
    }
    return null;
  }

  SvgNode? _parseElement(int depth) {
    if (depth > _maxDepth) {
      throw const _SvgXmlParseException('XML nesting depth limit exceeded');
    }
    if (_eof || input.codeUnitAt(_pos) != 0x3C /* < */ ) {
      return null;
    }
    _consumeNodeBudget();
    _pos++; // skip '<'
    final rawTag = _readName();
    if (rawTag.isEmpty) return null;
    final tag = _stripNamespacePrefix(rawTag).toLowerCase();

    final attrs = <String, String>{};
    var closedOpenTag = false;
    while (!_eof) {
      final beforePos = _pos;
      _skipWs();
      if (_eof) return null;
      if (_startsWith('/>')) {
        _pos += 2;
        return SvgNode(tag: tag, attributes: attrs);
      }
      if (input.codeUnitAt(_pos) == 0x3E /* > */ ) {
        _pos++;
        closedOpenTag = true;
        break;
      }
      final attrName = _readName();
      if (attrName.isEmpty) {
        _pos++;
        continue;
      }
      _skipWs();
      String attrVal = '';
      if (!_eof && input.codeUnitAt(_pos) == 0x3D /* = */ ) {
        _pos++;
        _skipWs();
        attrVal = _readAttrValue();
      }
      final normalizedAttr = attrName.contains(':')
          ? attrName.toLowerCase()
          : attrName;
      attrs[normalizedAttr] = _decodeXmlEntities(attrVal);
      if (_pos <= beforePos) {
        throw const _SvgXmlParseException('XML attribute parser stalled');
      }
    }
    if (!closedOpenTag) return null;

    final children = <SvgNode>[];
    final skipSubtree = _ignoredSubtrees.contains(tag);

    while (!_eof) {
      final beforePos = _pos;
      if (_startsWith('</')) {
        _pos += 2;
        final closeRaw = _readName();
        _skipWs();
        final gt = input.indexOf('>', _pos);
        if (gt < 0) {
          throw const _SvgXmlParseException('Unclosed closing tag');
        }
        _pos = gt + 1;
        final closeTag = _stripNamespacePrefix(closeRaw).toLowerCase();
        if (closeTag == tag || closeTag.isEmpty) {
          break;
        }
        // 容错：遇到不匹配闭合标签直接退出当前节点
        break;
      } else if (_startsWith('<!--')) {
        final end = input.indexOf('-->', _pos + 4);
        if (end < 0) {
          throw const _SvgXmlParseException('Unclosed comment');
        }
        _pos = end + 3;
      } else if (_startsWith('<![CDATA[')) {
        final end = input.indexOf(']]>', _pos + 9);
        if (end < 0) {
          throw const _SvgXmlParseException('Unclosed CDATA section');
        }
        if (!skipSubtree) {
          _consumeNodeBudget();
          children.add(
            SvgNode(
              tag: '#text',
              attributes: const <String, String>{},
              text: input.substring(_pos + 9, end),
            ),
          );
        }
        _pos = end + 3;
      } else if (_startsWith('<?')) {
        final end = input.indexOf('?>', _pos + 2);
        if (end < 0) {
          throw const _SvgXmlParseException('Unclosed processing instruction');
        }
        _pos = end + 2;
      } else if (input.codeUnitAt(_pos) == 0x3C /* < */ ) {
        final child = _parseElement(depth + 1);
        if (child != null && !skipSubtree) {
          children.add(child);
        }
      } else {
        final nextLt = input.indexOf('<', _pos);
        final rawText = nextLt < 0
            ? input.substring(_pos)
            : input.substring(_pos, nextLt);
        _pos = nextLt < 0 ? input.length : nextLt;
        if (!skipSubtree && rawText.isNotEmpty) {
          _consumeNodeBudget();
          children.add(
            SvgNode(
              tag: '#text',
              attributes: const <String, String>{},
              text: _decodeXmlEntities(rawText),
            ),
          );
        }
      }
      if (_pos <= beforePos) {
        throw const _SvgXmlParseException('XML child parser stalled');
      }
    }

    return SvgNode(tag: tag, attributes: attrs, children: children);
  }

  String _readName() {
    final start = _pos;
    while (!_eof) {
      final c = input.codeUnitAt(_pos);
      final isNameChar =
          (c >= 0x41 && c <= 0x5A) ||
          (c >= 0x61 && c <= 0x7A) ||
          (c >= 0x30 && c <= 0x39) ||
          c == 0x2D ||
          c == 0x5F ||
          c == 0x3A ||
          c == 0x2E;
      if (!isNameChar) break;
      _pos++;
    }
    return input.substring(start, _pos);
  }

  String _readAttrValue() {
    if (_eof) return '';
    final quote = input.codeUnitAt(_pos);
    if (quote == 0x22 /* " */ || quote == 0x27 /* ' */ ) {
      _pos++;
      final start = _pos;
      final end = input.indexOf(String.fromCharCode(quote), start);
      if (end < 0) {
        _pos = input.length;
        return input.substring(start);
      }
      _pos = end + 1;
      return input.substring(start, end);
    }
    final start = _pos;
    while (!_eof) {
      final c = input.codeUnitAt(_pos);
      if (c == 0x20 ||
          c == 0x09 ||
          c == 0x0A ||
          c == 0x0D ||
          c == 0x3E ||
          c == 0x2F) {
        break;
      }
      _pos++;
    }
    return input.substring(start, _pos);
  }

  static String _stripNamespacePrefix(String raw) {
    final idx = raw.indexOf(':');
    return idx >= 0 ? raw.substring(idx + 1) : raw;
  }

  static String _decodeXmlEntities(String raw) {
    if (!raw.contains('&')) return raw;
    return raw
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll('&quot;', '"')
        .replaceAll('&apos;', "'")
        .replaceAll('&amp;', '&');
  }
}

// =============================================================================
// CSS 解析与级联
// =============================================================================

({List<SvgCssRule> rules, Map<String, String> rootVars}) _parseStylesheet(
  String rawCss,
) {
  final cleaned = rawCss.replaceAll(_svgCssCommentRe, ' ');
  final rules = <SvgCssRule>[];
  final rootVars = <String, String>{};
  var order = 0;

  for (final m in _svgCssBlockRe.allMatches(cleaned)) {
    final selectorGroup = m.group(1)?.trim() ?? '';
    final declBody = m.group(2)?.trim() ?? '';
    if (selectorGroup.isEmpty || declBody.isEmpty) continue;
    final decls = _parseInlineStyle(declBody);
    if (decls.isEmpty) continue;
    for (final rawSel in selectorGroup.split(',')) {
      final sel = rawSel.trim();
      if (sel.isEmpty) continue;
      if (sel == ':root' || sel == 'svg') {
        for (final entry in decls.entries) {
          if (entry.key.startsWith('--')) {
            rootVars[entry.key] = entry.value;
          }
        }
      }
      rules.add(
        SvgCssRule(
          selector: sel,
          specificity: _selectorSpecificity(sel),
          order: order++,
          declarations: decls,
        ),
      );
    }
  }
  rules.sort((a, b) {
    final sp = a.specificity.compareTo(b.specificity);
    return sp != 0 ? sp : a.order.compareTo(b.order);
  });
  return (rules: rules, rootVars: rootVars);
}

Map<String, String> _parseInlineStyle(String raw) {
  final out = <String, String>{};
  for (final part in raw.split(';')) {
    final idx = part.indexOf(':');
    if (idx <= 0) continue;
    final k = part.substring(0, idx).trim().toLowerCase();
    final v = part.substring(idx + 1).trim();
    if (k.isNotEmpty && v.isNotEmpty) {
      out[k] = v.replaceFirst(_svgImportantRe, '');
    }
  }
  return out;
}

int _selectorSpecificity(String selector) {
  var score = 0;
  for (final part in selector.split(_svgWsRe)) {
    if (part.isEmpty) continue;
    score += '#'.allMatches(part).length * 100;
    score += '.'.allMatches(part).length * 10;
    final head = part.split(_svgSelectorSepRe).first;
    if (head.isNotEmpty && head != '*' && !head.startsWith(':')) {
      score += 1;
    }
  }
  return score;
}

bool _matchesSimpleTokens(List<String> tokens, SvgNode node) {
  if (tokens.isEmpty) return false;
  if (tokens.length == 1) {
    final single = tokens[0];
    if (single == '*') return true;
    if (single == ':root') return node.tag == 'svg';
  }
  for (final tok in tokens) {
    final first = tok.codeUnitAt(0);
    if (first == 0x23 /* # */ ) {
      if (node.trimmedId != tok.substring(1)) return false;
    } else if (first == 0x2E /* . */ ) {
      if (!node.classSet.contains(tok.substring(1))) return false;
    } else {
      if (node.tag != tok) return false;
    }
  }
  return true;
}

bool _matchesCompiledSelector(
  List<List<String>> parts,
  List<SvgNode> ancestorStack,
) {
  if (parts.isEmpty || ancestorStack.isEmpty) return false;
  if (!_matchesSimpleTokens(parts.last, ancestorStack.last)) return false;
  var partIdx = parts.length - 2;
  for (var i = ancestorStack.length - 2; i >= 0 && partIdx >= 0; i--) {
    if (_matchesSimpleTokens(parts[partIdx], ancestorStack[i])) {
      partIdx--;
    }
  }
  return partIdx < 0;
}

// =============================================================================
// 样式计算与颜色 / 变量解析
// =============================================================================

@immutable
class _ComputedSvgStyle {
  const _ComputedSvgStyle({
    this.fill = 'black',
    this.fillOpacity = 1.0,
    this.fillRule = PathFillType.nonZero,
    this.stroke = 'none',
    this.strokeOpacity = 1.0,
    this.strokeWidth = 1.0,
    this.strokeLineCap = StrokeCap.butt,
    this.strokeLineJoin = StrokeJoin.miter,
    this.strokeMiterLimit = 4.0,
    this.strokeDashArray,
    this.strokeDashOffset = 0.0,
    this.opacity = 1.0,
    this.color = const Color(0xFF000000),
    this.fontSize = 14.0,
    this.fontWeight = FontWeight.w400,
    this.fontStyle = FontStyle.normal,
    this.fontFamily,
    this.letterSpacing = 0.0,
    this.textAnchor = 'start',
    this.dominantBaseline = 'auto',
    this.clipPathRef,
    this.filterRef,
    this.display = true,
    this.visible = true,
  });

  final String fill;
  final double fillOpacity;
  final PathFillType fillRule;
  final String stroke;
  final double strokeOpacity;
  final double strokeWidth;
  final StrokeCap strokeLineCap;
  final StrokeJoin strokeLineJoin;
  final double strokeMiterLimit;
  final List<double>? strokeDashArray;
  final double strokeDashOffset;
  final double opacity;
  final Color color;
  final double fontSize;
  final FontWeight fontWeight;
  final FontStyle fontStyle;
  final String? fontFamily;
  final double letterSpacing;
  final String textAnchor;
  final String dominantBaseline;
  final String? clipPathRef;
  final String? filterRef;
  final bool display;
  final bool visible;
}

const Set<String> _presentationAttrs = <String>{
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-opacity',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  'stroke-dashoffset',
  'opacity',
  'color',
  'font-size',
  'font-weight',
  'font-style',
  'font-family',
  'letter-spacing',
  'text-anchor',
  'dominant-baseline',
  'clip-path',
  'filter',
  'display',
  'visibility',
};

// =============================================================================
// Canvas 矢量渲染引擎
// =============================================================================

({double tx, double ty, double sx, double sy}) _computeViewportTransform({
  required Rect vb,
  required Rect target,
  required String preserveAspectRatio,
}) {
  final tokens = preserveAspectRatio
      .trim()
      .split(_svgWsRe)
      .where((s) => s.isNotEmpty)
      .toList();
  final align = tokens.isNotEmpty ? tokens.first : 'xMidYMid';
  final meetOrSlice = tokens.length >= 2 ? tokens[1] : 'meet';

  if (align == 'none') {
    final sx = target.width / vb.width;
    final sy = target.height / vb.height;
    return (
      tx: target.left - vb.left * sx,
      ty: target.top - vb.top * sy,
      sx: sx,
      sy: sy,
    );
  }

  final rawSx = target.width / vb.width;
  final rawSy = target.height / vb.height;
  final scale = meetOrSlice == 'slice'
      ? math.max(rawSx, rawSy)
      : math.min(rawSx, rawSy);
  final drawW = vb.width * scale;
  final drawH = vb.height * scale;

  double extraX;
  if (align.startsWith('xMin')) {
    extraX = 0;
  } else if (align.startsWith('xMax')) {
    extraX = target.width - drawW;
  } else {
    extraX = (target.width - drawW) / 2;
  }

  double extraY;
  if (align.endsWith('YMin')) {
    extraY = 0;
  } else if (align.endsWith('YMax')) {
    extraY = target.height - drawH;
  } else {
    extraY = (target.height - drawH) / 2;
  }

  return (
    tx: target.left + extraX - vb.left * scale,
    ty: target.top + extraY - vb.top * scale,
    sx: scale,
    sy: scale,
  );
}

class _SvgCanvasRenderer {
  _SvgCanvasRenderer({
    required this.document,
    required this.palette,
    this.fontFamily,
    this.fontFamilyFallback,
  });

  final SvgDocument document;
  final SvgThemePalette palette;
  final String? fontFamily;
  final List<String>? fontFamilyFallback;

  static const int _maxUseDepth = 16;
  static const int _maxRenderOps = 20000;
  static const double _maxFilterBlurSigma = 64.0;
  int _renderOps = 0;

  bool get _budgetExhausted => _renderOps >= _maxRenderOps;

  bool _consumeRenderOp() {
    if (_renderOps >= _maxRenderOps) return false;
    _renderOps++;
    return true;
  }

  void renderDocumentContent(Canvas canvas) {
    _renderOps = 0;
    final vb = document.viewBox;
    if (vb.width <= 0 || vb.height <= 0) return;

    final baseStyle = _ComputedSvgStyle(color: palette.ink);
    final stack = <SvgNode>[document.root];
    final rootStyle = _resolveStyle(document.root, baseStyle, stack);
    _renderChildren(
      canvas,
      document.root,
      rootStyle,
      stack,
      activeUseIds: <String>{},
      useDepth: 0,
    );
  }

  _ComputedSvgStyle _resolveStyle(
    SvgNode node,
    _ComputedSvgStyle parent,
    List<SvgNode> stack,
  ) {
    final map = <String, String>{};
    for (final entry in node.attributes.entries) {
      final k = entry.key.toLowerCase();
      if (_presentationAttrs.contains(k)) {
        map[k] = entry.value.trim();
      }
    }

    // 匹配预排序后的 <style> CSS 规则并按 (specificity, order) 升序覆盖
    for (final rule in document.cssRules) {
      if (_matchesCompiledSelector(rule.selectorParts, stack)) {
        for (final entry in rule.declarations.entries) {
          if (_presentationAttrs.contains(entry.key)) {
            map[entry.key] = entry.value;
          }
        }
      }
    }

    final inlineRaw = node.attr('style');
    if (inlineRaw != null && inlineRaw.trim().isNotEmpty) {
      final inlineDecls = _parseInlineStyle(inlineRaw);
      for (final entry in inlineDecls.entries) {
        if (_presentationAttrs.contains(entry.key)) {
          map[entry.key] = entry.value;
        }
      }
    }

    String pick(String key, String inherited) {
      final v = map[key];
      if (v == null || v.isEmpty || v == 'inherit') return inherited;
      return v;
    }

    final nextColor = map['color'] != null && map['color'] != 'inherit'
        ? (_parseColor(map['color']!, parent.color) ?? parent.color)
        : parent.color;

    final nextFill = pick('fill', parent.fill);
    final nextFillOpacity = _parseOpacity(
      map['fill-opacity'],
      parent.fillOpacity,
    );
    final nextFillRule = switch (map['fill-rule']?.toLowerCase()) {
      'evenodd' => PathFillType.evenOdd,
      'nonzero' => PathFillType.nonZero,
      _ => parent.fillRule,
    };

    final nextStroke = pick('stroke', parent.stroke);
    final nextStrokeOpacity = _parseOpacity(
      map['stroke-opacity'],
      parent.strokeOpacity,
    );
    final nextStrokeWidth =
        _parseSvgLength(map['stroke-width']) ?? parent.strokeWidth;
    final nextCap = switch (map['stroke-linecap']?.toLowerCase()) {
      'round' => StrokeCap.round,
      'square' => StrokeCap.square,
      'butt' => StrokeCap.butt,
      _ => parent.strokeLineCap,
    };
    final nextJoin = switch (map['stroke-linejoin']?.toLowerCase()) {
      'round' => StrokeJoin.round,
      'bevel' => StrokeJoin.bevel,
      'miter' => StrokeJoin.miter,
      _ => parent.strokeLineJoin,
    };
    final nextMiter =
        _tryParseFiniteDouble(map['stroke-miterlimit']) ??
        parent.strokeMiterLimit;

    List<double>? nextDash = parent.strokeDashArray;
    if (map.containsKey('stroke-dasharray')) {
      final rawDash = map['stroke-dasharray']!.toLowerCase();
      if (rawDash == 'none') {
        nextDash = null;
      } else if (rawDash != 'inherit') {
        final nums = _parseNumberList(rawDash).where((v) => v >= 0).toList();
        nextDash = nums.isEmpty ? null : nums;
      }
    }
    final nextDashOffset =
        _parseSvgLength(map['stroke-dashoffset']) ?? parent.strokeDashOffset;

    final elemOpacity = _parseOpacity(map['opacity'], 1.0);
    final nextFontSize =
        _parseSvgLength(map['font-size'], base: parent.fontSize) ??
        parent.fontSize;
    final nextFontWeight = _parseFontWeight(
      map['font-weight'],
      parent.fontWeight,
    );
    final nextFontStyle = switch (map['font-style']?.toLowerCase()) {
      'italic' || 'oblique' => FontStyle.italic,
      'normal' => FontStyle.normal,
      _ => parent.fontStyle,
    };
    final nextFontFamily =
        map['font-family'] != null && map['font-family'] != 'inherit'
        ? map['font-family']
        : parent.fontFamily;
    final nextLetterSpacing =
        _parseSvgLength(map['letter-spacing']) ?? parent.letterSpacing;
    final nextTextAnchor = pick('text-anchor', parent.textAnchor).toLowerCase();
    final nextBaseline = pick(
      'dominant-baseline',
      parent.dominantBaseline,
    ).toLowerCase();

    final display = (map['display']?.toLowerCase() ?? '') != 'none';
    final visible = switch (map['visibility']?.toLowerCase()) {
      'hidden' || 'collapse' => false,
      'visible' => true,
      _ => parent.visible,
    };

    return _ComputedSvgStyle(
      fill: nextFill,
      fillOpacity: nextFillOpacity,
      fillRule: nextFillRule,
      stroke: nextStroke,
      strokeOpacity: nextStrokeOpacity,
      strokeWidth: nextStrokeWidth,
      strokeLineCap: nextCap,
      strokeLineJoin: nextJoin,
      strokeMiterLimit: nextMiter,
      strokeDashArray: nextDash,
      strokeDashOffset: nextDashOffset,
      opacity: elemOpacity,
      color: nextColor,
      fontSize: nextFontSize,
      fontWeight: nextFontWeight,
      fontStyle: nextFontStyle,
      fontFamily: nextFontFamily,
      letterSpacing: nextLetterSpacing,
      textAnchor: nextTextAnchor,
      dominantBaseline: nextBaseline,
      clipPathRef: _extractUrlFragment(map['clip-path']),
      filterRef: _extractUrlFragment(map['filter']),
      display: parent.display && display,
      visible: visible,
    );
  }

  void _renderChildren(
    Canvas canvas,
    SvgNode parent,
    _ComputedSvgStyle parentStyle,
    List<SvgNode> stack, {
    required Set<String> activeUseIds,
    required int useDepth,
  }) {
    for (final child in parent.children) {
      if (_budgetExhausted) return;
      if (child.isText) continue;
      if (child.tag == 'defs' ||
          child.tag == 'style' ||
          child.tag == 'lineargradient' ||
          child.tag == 'radialgradient' ||
          child.tag == 'clippath' ||
          child.tag == 'pattern' ||
          child.tag == 'filter' ||
          child.tag == 'symbol') {
        continue;
      }
      _renderNode(
        canvas,
        child,
        parentStyle,
        stack,
        activeUseIds: activeUseIds,
        useDepth: useDepth,
      );
    }
  }

  void _renderNode(
    Canvas canvas,
    SvgNode node,
    _ComputedSvgStyle parentStyle,
    List<SvgNode> stack, {
    required Set<String> activeUseIds,
    required int useDepth,
  }) {
    if (!_consumeRenderOp()) return;
    stack.add(node);
    final style = _resolveStyle(node, parentStyle, stack);
    if (!style.display) {
      stack.removeLast();
      return;
    }

    canvas.save();

    final matrix = node.getOrBuildTransformMatrix();
    if (matrix != null) {
      canvas.transform(matrix);
    }

    if (style.clipPathRef != null) {
      final clip = _buildClipPath(style.clipPathRef!, activeUseIds, useDepth);
      if (clip != null) {
        canvas.clipPath(clip);
      }
    }

    final blurSigma = style.filterRef != null
        ? _resolveFilterBlurSigma(style.filterRef!)
        : null;
    final needsLayer =
        style.opacity < 0.999 || (blurSigma != null && blurSigma > 0);
    if (needsLayer) {
      final layerPaint = Paint()
        ..color = Color.fromRGBO(0, 0, 0, style.opacity.clamp(0.0, 1.0));
      if (blurSigma != null && blurSigma > 0) {
        layerPaint.imageFilter = ui.ImageFilter.blur(
          sigmaX: blurSigma,
          sigmaY: blurSigma,
        );
      }
      canvas.saveLayer(null, layerPaint);
    }

    switch (node.tag) {
      case 'g':
      case 'a':
      case 'svg':
        if (node.tag == 'svg') {
          final x = _parseSvgLength(node.attr('x')) ?? 0.0;
          final y = _parseSvgLength(node.attr('y')) ?? 0.0;
          if (x != 0 || y != 0) canvas.translate(x, y);
        }
        _renderChildren(
          canvas,
          node,
          style,
          stack,
          activeUseIds: activeUseIds,
          useDepth: useDepth,
        );
      case 'use':
        _renderUse(
          canvas,
          node,
          style,
          stack,
          activeUseIds: activeUseIds,
          useDepth: useDepth,
        );
      case 'path':
        if (style.visible) {
          final basePath = node.getOrBuildBasePath(() {
            final d = node.attr('d') ?? '';
            return d.trim().isNotEmpty ? parseSvgPathData(d) : null;
          });
          if (basePath != null) {
            final path = _pathWithFillRule(basePath, style.fillRule);
            _paintPath(canvas, path, style, activeUseIds, useDepth);
          }
        }
      case 'rect':
        if (style.visible) {
          final path = node.getOrBuildBasePath(() => _buildRectPath(node));
          if (path != null) {
            _paintPath(canvas, path, style, activeUseIds, useDepth);
          }
        }
      case 'circle':
        if (style.visible) {
          final path = node.getOrBuildBasePath(() => _buildCirclePath(node));
          if (path != null) {
            _paintPath(canvas, path, style, activeUseIds, useDepth);
          }
        }
      case 'ellipse':
        if (style.visible) {
          final path = node.getOrBuildBasePath(() => _buildEllipsePath(node));
          if (path != null) {
            _paintPath(canvas, path, style, activeUseIds, useDepth);
          }
        }
      case 'line':
        if (style.visible) {
          final path = node.getOrBuildBasePath(() => _buildLinePath(node));
          if (path != null) {
            _paintPath(
              canvas,
              path,
              style,
              activeUseIds,
              useDepth,
              allowFill: false,
            );
          }
        }
      case 'polyline':
        if (style.visible) {
          final basePath = node.getOrBuildBasePath(
            () => _buildPolyPath(node, close: false),
          );
          if (basePath != null) {
            final path = _pathWithFillRule(basePath, style.fillRule);
            _paintPath(canvas, path, style, activeUseIds, useDepth);
          }
        }
      case 'polygon':
        if (style.visible) {
          final basePath = node.getOrBuildBasePath(
            () => _buildPolyPath(node, close: true),
          );
          if (basePath != null) {
            final path = _pathWithFillRule(basePath, style.fillRule);
            _paintPath(canvas, path, style, activeUseIds, useDepth);
          }
        }
      case 'text':
        if (style.visible) {
          _renderTextNode(canvas, node, style, stack);
        }
      default:
        break;
    }

    if (needsLayer) {
      canvas.restore();
    }
    canvas.restore();
    stack.removeLast();
  }

  void _renderUse(
    Canvas canvas,
    SvgNode node,
    _ComputedSvgStyle style,
    List<SvgNode> stack, {
    required Set<String> activeUseIds,
    required int useDepth,
  }) {
    if (useDepth >= _maxUseDepth || !_consumeRenderOp()) return;
    final href = node.hrefAttr();
    if (href == null || !href.startsWith('#')) return;
    final refId = href.substring(1).trim();
    if (refId.isEmpty || activeUseIds.contains(refId)) return;
    final target = document.elementsById[refId];
    if (target == null) return;

    final x = _parseSvgLength(node.attr('x')) ?? 0.0;
    final y = _parseSvgLength(node.attr('y')) ?? 0.0;

    canvas.save();
    if (x != 0 || y != 0) canvas.translate(x, y);
    activeUseIds.add(refId);
    try {
      if (target.tag == 'symbol') {
        _renderChildren(
          canvas,
          target,
          style,
          stack,
          activeUseIds: activeUseIds,
          useDepth: useDepth + 1,
        );
      } else {
        _renderNode(
          canvas,
          target,
          style,
          stack,
          activeUseIds: activeUseIds,
          useDepth: useDepth + 1,
        );
      }
    } finally {
      activeUseIds.remove(refId);
    }
    canvas.restore();
  }

  void _paintPath(
    Canvas canvas,
    Path path,
    _ComputedSvgStyle style,
    Set<String> activeUseIds,
    int useDepth, {
    bool allowFill = true,
  }) {
    final bounds = path.getBounds();

    // 1. 填充（纯色、渐变或 pattern 平铺）
    if (allowFill && style.fill.toLowerCase() != 'none') {
      final fillFrag = _extractUrlFragment(style.fill);
      if (fillFrag != null) {
        final refNode = document.elementsById[fillFrag];
        if (refNode != null && refNode.tag == 'pattern') {
          _paintPatternFill(
            canvas,
            path,
            bounds,
            refNode,
            style,
            activeUseIds,
            useDepth,
          );
        } else if (refNode != null &&
            (refNode.tag == 'lineargradient' ||
                refNode.tag == 'radialgradient')) {
          final shader = _buildGradientShader(refNode, bounds);
          if (shader != null) {
            final paint = Paint()
              ..style = PaintingStyle.fill
              ..shader = shader
              ..color = Color.fromRGBO(
                255,
                255,
                255,
                style.fillOpacity.clamp(0.0, 1.0),
              );
            canvas.drawPath(path, paint);
          }
        }
      } else {
        final fillColor = _parseColor(style.fill, style.color);
        if (fillColor != null) {
          final alpha = (fillColor.a * style.fillOpacity).clamp(0.0, 1.0);
          if (alpha > 0) {
            final paint = Paint()
              ..style = PaintingStyle.fill
              ..color = fillColor.withValues(alpha: alpha);
            canvas.drawPath(path, paint);
          }
        }
      }
    }

    // 2. 描边（纯色或渐变，支持虚线）
    if (style.stroke.toLowerCase() != 'none' && style.strokeWidth > 0) {
      final strokePaint = Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = style.strokeWidth
        ..strokeCap = style.strokeLineCap
        ..strokeJoin = style.strokeLineJoin
        ..strokeMiterLimit = style.strokeMiterLimit;

      bool hasStrokePaint = false;
      final strokeFrag = _extractUrlFragment(style.stroke);
      if (strokeFrag != null) {
        final refNode = document.elementsById[strokeFrag];
        if (refNode != null &&
            (refNode.tag == 'lineargradient' ||
                refNode.tag == 'radialgradient')) {
          final shader = _buildGradientShader(refNode, bounds);
          if (shader != null) {
            strokePaint
              ..shader = shader
              ..color = Color.fromRGBO(
                255,
                255,
                255,
                style.strokeOpacity.clamp(0.0, 1.0),
              );
            hasStrokePaint = true;
          }
        }
      } else {
        final strokeColor = _parseColor(style.stroke, style.color);
        if (strokeColor != null) {
          final alpha = (strokeColor.a * style.strokeOpacity).clamp(0.0, 1.0);
          if (alpha > 0) {
            strokePaint.color = strokeColor.withValues(alpha: alpha);
            hasStrokePaint = true;
          }
        }
      }

      if (hasStrokePaint) {
        final drawPath =
            (style.strokeDashArray != null &&
                style.strokeDashArray!.isNotEmpty)
            ? _dashPath(path, style.strokeDashArray!, style.strokeDashOffset)
            : path;
        canvas.drawPath(drawPath, strokePaint);
      }
    }
  }

  void _paintPatternFill(
    Canvas canvas,
    Path targetPath,
    Rect targetBounds,
    SvgNode patternNode,
    _ComputedSvgStyle style,
    Set<String> activeUseIds,
    int useDepth,
  ) {
    if (useDepth >= _maxUseDepth ||
        targetBounds.isEmpty ||
        !targetBounds.isFinite ||
        _budgetExhausted) {
      return;
    }
    final patId = patternNode.id?.trim();
    if (patId != null && activeUseIds.contains(patId)) return;

    final units = (patternNode.attr('patternUnits') ?? 'objectBoundingBox')
        .trim();
    final isUserSpace = units == 'userSpaceOnUse';
    final rawW = _parseLengthOrPercent(
      patternNode.attr('width'),
      isUserSpace ? document.viewBox.width : targetBounds.width,
      defaultFraction: !isUserSpace,
    );
    final rawH = _parseLengthOrPercent(
      patternNode.attr('height'),
      isUserSpace ? document.viewBox.height : targetBounds.height,
      defaultFraction: !isUserSpace,
    );
    if (rawW == null || rawH == null || rawW <= 0.5 || rawH <= 0.5) return;

    final rawX =
        _parseLengthOrPercent(
          patternNode.attr('x'),
          isUserSpace ? document.viewBox.width : targetBounds.width,
          defaultFraction: !isUserSpace,
        ) ??
        0.0;
    final rawY =
        _parseLengthOrPercent(
          patternNode.attr('y'),
          isUserSpace ? document.viewBox.height : targetBounds.height,
          defaultFraction: !isUserSpace,
        ) ??
        0.0;

    final originX = isUserSpace ? rawX : targetBounds.left + rawX;
    final originY = isUserSpace ? rawY : targetBounds.top + rawY;
    final rawStartCol = (targetBounds.left - originX) / rawW;
    final rawEndCol = (targetBounds.right - originX) / rawW;
    final rawStartRow = (targetBounds.top - originY) / rawH;
    final rawEndRow = (targetBounds.bottom - originY) / rawH;
    if (!rawStartCol.isFinite ||
        !rawEndCol.isFinite ||
        !rawStartRow.isFinite ||
        !rawEndRow.isFinite) {
      return;
    }

    final startCol = rawStartCol.floor();
    final endCol = rawEndCol.ceil();
    final startRow = rawStartRow.floor();
    final endRow = rawEndRow.ceil();

    // 防止极端细密图案导致过多重绘
    final cols = (endCol - startCol).clamp(0, 80);
    final rows = (endRow - startRow).clamp(0, 80);
    if (cols == 0 || rows == 0) return;

    final patVb = _parseViewBox(patternNode.attr('viewBox'));
    final cellStyle = _ComputedSvgStyle(color: style.color);

    canvas.save();
    canvas.clipPath(targetPath);
    if (style.fillOpacity < 0.999) {
      canvas.saveLayer(
        targetBounds,
        Paint()
          ..color = Color.fromRGBO(0, 0, 0, style.fillOpacity.clamp(0.0, 1.0)),
      );
    }
    if (patId != null) activeUseIds.add(patId);
    try {
      for (var r = 0; r < rows && !_budgetExhausted; r++) {
        for (var c = 0; c < cols && !_budgetExhausted; c++) {
          if (!_consumeRenderOp()) break;
          final tileX = originX + (startCol + c) * rawW;
          final tileY = originY + (startRow + r) * rawH;
          canvas.save();
          canvas.translate(tileX, tileY);
          if (patVb != null && patVb.width > 0 && patVb.height > 0) {
            canvas.scale(rawW / patVb.width, rawH / patVb.height);
            canvas.translate(-patVb.left, -patVb.top);
          }
          _renderChildren(
            canvas,
            patternNode,
            cellStyle,
            <SvgNode>[patternNode],
            activeUseIds: activeUseIds,
            useDepth: useDepth + 1,
          );
          canvas.restore();
        }
      }
    } finally {
      if (patId != null) activeUseIds.remove(patId);
    }
    if (style.fillOpacity < 0.999) {
      canvas.restore();
    }
    canvas.restore();
  }

  Shader? _buildGradientShader(SvgNode gradNode, Rect bounds) {
    if (!bounds.isFinite) return null;
    final stops = _collectGradientStops(gradNode);
    if (stops.isEmpty) return null;

    final colors = stops.map((s) => s.color).toList();
    final offsets = stops.map((s) => s.offset).toList();
    final units = (gradNode.attr('gradientUnits') ?? 'objectBoundingBox')
        .trim();
    final isUserSpace = units == 'userSpaceOnUse';
    final tileMode = switch ((gradNode.attr('spreadMethod') ?? 'pad')
        .trim()
        .toLowerCase()) {
      'reflect' => TileMode.mirror,
      'repeat' => TileMode.repeated,
      _ => TileMode.clamp,
    };
    final gradMatrix = gradNode.attr('gradientTransform') != null
        ? _parseTransformMatrix(gradNode.attr('gradientTransform')!)
        : null;

    if (gradNode.tag == 'lineargradient') {
      final refRect = isUserSpace ? document.viewBox : bounds;
      final x1 = _parseGradientCoord(
        gradNode.attr('x1'),
        refRect.left,
        refRect.width,
        defaultFrac: 0.0,
        isUserSpace: isUserSpace,
      );
      final y1 = _parseGradientCoord(
        gradNode.attr('y1'),
        refRect.top,
        refRect.height,
        defaultFrac: 0.0,
        isUserSpace: isUserSpace,
      );
      final x2 = _parseGradientCoord(
        gradNode.attr('x2'),
        refRect.left,
        refRect.width,
        defaultFrac: 1.0,
        isUserSpace: isUserSpace,
      );
      final y2 = _parseGradientCoord(
        gradNode.attr('y2'),
        refRect.top,
        refRect.height,
        defaultFrac: 0.0,
        isUserSpace: isUserSpace,
      );
      return ui.Gradient.linear(
        Offset(x1, y1),
        Offset(x2, y2),
        colors,
        offsets,
        tileMode,
        gradMatrix,
      );
    }

    if (gradNode.tag == 'radialgradient') {
      final refRect = isUserSpace ? document.viewBox : bounds;
      final cx = _parseGradientCoord(
        gradNode.attr('cx'),
        refRect.left,
        refRect.width,
        defaultFrac: 0.5,
        isUserSpace: isUserSpace,
      );
      final cy = _parseGradientCoord(
        gradNode.attr('cy'),
        refRect.top,
        refRect.height,
        defaultFrac: 0.5,
        isUserSpace: isUserSpace,
      );
      final refR = math.max(refRect.width, refRect.height);
      final r = _parseGradientRadius(
        gradNode.attr('r'),
        refR,
        defaultFrac: 0.5,
        isUserSpace: isUserSpace,
      );
      final fx = gradNode.attr('fx') != null
          ? _parseGradientCoord(
              gradNode.attr('fx'),
              refRect.left,
              refRect.width,
              defaultFrac: 0.5,
              isUserSpace: isUserSpace,
            )
          : cx;
      final fy = gradNode.attr('fy') != null
          ? _parseGradientCoord(
              gradNode.attr('fy'),
              refRect.top,
              refRect.height,
              defaultFrac: 0.5,
              isUserSpace: isUserSpace,
            )
          : cy;
      return ui.Gradient.radial(
        Offset(cx, cy),
        math.max(0.001, r),
        colors,
        offsets,
        tileMode,
        gradMatrix,
        (fx != cx || fy != cy) ? Offset(fx, fy) : null,
        0.0,
      );
    }
    return null;
  }

  List<({double offset, Color color})> _collectGradientStops(
    SvgNode gradNode, [
    Set<String>? seen,
  ]) {
    final visited = seen ?? <String>{};
    if (gradNode.id != null) visited.add(gradNode.id!);
    final out = <({double offset, Color color})>[];
    for (final child in gradNode.children) {
      if (child.tag != 'stop') continue;
      final inline = child.attr('style') != null
          ? _parseInlineStyle(child.attr('style')!)
          : const <String, String>{};
      final rawOffset = (child.attr('offset') ?? '0').trim();
      double offset;
      if (rawOffset.endsWith('%')) {
        offset =
            (double.tryParse(rawOffset.substring(0, rawOffset.length - 1)) ??
                0.0) /
            100.0;
      } else {
        offset = double.tryParse(rawOffset) ?? 0.0;
      }
      offset = offset.clamp(0.0, 1.0);
      final rawColor = inline['stop-color'] ?? child.attr('stop-color') ?? '';
      final stopOpacity = _parseOpacity(
        inline['stop-opacity'] ?? child.attr('stop-opacity'),
        1.0,
      );
      final baseColor = _parseColor(rawColor, palette.ink) ?? palette.ink;
      out.add((
        offset: offset,
        color: baseColor.withValues(
          alpha: (baseColor.a * stopOpacity).clamp(0.0, 1.0),
        ),
      ));
    }
    if (out.isEmpty) {
      final href = gradNode.hrefAttr();
      if (href != null && href.startsWith('#')) {
        final parentId = href.substring(1).trim();
        if (!visited.contains(parentId)) {
          final parentNode = document.elementsById[parentId];
          if (parentNode != null) {
            return _collectGradientStops(parentNode, visited);
          }
        }
      }
    }
    return out;
  }

  Path? _buildClipPath(String clipId, Set<String> activeUseIds, int useDepth) {
    final clipNode = document.elementsById[clipId];
    if (clipNode == null || clipNode.tag != 'clippath') return null;
    final combined = Path();
    var hasShape = false;

    void collectClipChild(SvgNode child, int depth) {
      if (depth > _maxUseDepth || !_consumeRenderOp()) return;
      Path? p;
      switch (child.tag) {
        case 'path':
          p = child.getOrBuildBasePath(() {
            final d = child.attr('d') ?? '';
            return d.trim().isNotEmpty ? parseSvgPathData(d) : null;
          });
        case 'rect':
          p = child.getOrBuildBasePath(() => _buildRectPath(child));
        case 'circle':
          p = child.getOrBuildBasePath(() => _buildCirclePath(child));
        case 'ellipse':
          p = child.getOrBuildBasePath(() => _buildEllipsePath(child));
        case 'polygon':
          p = child.getOrBuildBasePath(
            () => _buildPolyPath(child, close: true),
          );
        case 'use':
          final href = child.hrefAttr();
          if (href != null && href.startsWith('#')) {
            final refId = href.substring(1).trim();
            if (!activeUseIds.contains(refId)) {
              final target = document.elementsById[refId];
              if (target != null) {
                activeUseIds.add(refId);
                try {
                  collectClipChild(target, depth + 1);
                } finally {
                  activeUseIds.remove(refId);
                }
              }
            }
          }
      }
      if (p != null) {
        final mat = child.getOrBuildTransformMatrix();
        if (mat != null) p = p.transform(mat);
        combined.addPath(p, Offset.zero);
        hasShape = true;
      }
    }

    for (final child in clipNode.children) {
      if (!child.isText) collectClipChild(child, useDepth);
    }
    return hasShape ? combined : null;
  }

  double? _resolveFilterBlurSigma(String filterId) {
    final filterNode = document.elementsById[filterId];
    if (filterNode == null || filterNode.tag != 'filter') return null;
    for (final child in filterNode.children) {
      if (child.tag == 'fegaussianblur') {
        final nums = _parseNumberList(child.attr('stdDeviation') ?? '');
        if (nums.isNotEmpty && nums.first.isFinite && nums.first > 0) {
          return nums.first.clamp(0.0, _maxFilterBlurSigma);
        }
      }
    }
    return null;
  }

  void _renderTextNode(
    Canvas canvas,
    SvgNode node,
    _ComputedSvgStyle style,
    List<SvgNode> stack,
  ) {
    final baseX = _parseFirstNumber(node.attr('x')) ?? 0.0;
    final baseY = _parseFirstNumber(node.attr('y')) ?? 0.0;
    final baseDx = _parseFirstNumber(node.attr('dx')) ?? 0.0;
    final baseDy = _parseFirstNumber(node.attr('dy')) ?? 0.0;

    final runs = <_TextRun>[];
    var curX = baseX + baseDx;
    var curY = baseY + baseDy;

    void collectText(SvgNode n, _ComputedSvgStyle curStyle) {
      for (final child in n.children) {
        if (child.isText) {
          final collapsed = child.text.replaceAll(_svgWsRe, ' ');
          if (collapsed.trim().isEmpty) continue;
          runs.add(
            _TextRun(
              text: collapsed.trim(),
              style: curStyle,
              x: curX,
              y: curY,
              explicitPos: false,
            ),
          );
        } else if (child.tag == 'tspan') {
          stack.add(child);
          final spanStyle = _resolveStyle(child, curStyle, stack);
          final sx = _parseFirstNumber(child.attr('x'));
          final sy = _parseFirstNumber(child.attr('y'));
          final sdx = _parseFirstNumber(child.attr('dx')) ?? 0.0;
          final sdy = _parseFirstNumber(child.attr('dy')) ?? 0.0;
          final hasExplicit = sx != null || sy != null || sdx != 0 || sdy != 0;
          if (sx != null) curX = sx;
          if (sy != null) curY = sy;
          curX += sdx;
          curY += sdy;
          final buf = StringBuffer();
          for (final tc in child.children) {
            if (tc.isText) buf.write(tc.text);
          }
          final text = buf.toString().replaceAll(_svgWsRe, ' ').trim();
          if (text.isNotEmpty) {
            runs.add(
              _TextRun(
                text: text,
                style: spanStyle,
                x: curX,
                y: curY,
                explicitPos: hasExplicit,
              ),
            );
          }
          stack.removeLast();
        }
      }
    }

    collectText(node, style);
    if (runs.isEmpty) return;

    // 若全部为连续流式片段（无独立 x/y 换行），合并到同一行以精确应用 text-anchor
    final hasPositionedBreak = runs.skip(1).any((r) => r.explicitPos);
    if (!hasPositionedBreak) {
      final spans = <InlineSpan>[];
      for (final run in runs) {
        spans.add(TextSpan(text: run.text, style: _toTextStyle(run.style)));
      }
      _paintTextSpan(
        canvas,
        TextSpan(children: spans),
        runs.first.style,
        runs.first.x,
        runs.first.y,
      );
      return;
    }

    for (final run in runs) {
      _paintTextSpan(
        canvas,
        TextSpan(text: run.text, style: _toTextStyle(run.style)),
        run.style,
        run.x,
        run.y,
      );
    }
  }

  TextStyle _toTextStyle(_ComputedSvgStyle style, {Paint? foreground}) {
    final fillColor = _parseColor(style.fill, style.color);
    final effectiveColor = fillColor != null
        ? fillColor.withValues(
            alpha: (fillColor.a * style.fillOpacity).clamp(0.0, 1.0),
          )
        : Colors.transparent;
    return TextStyle(
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      fontStyle: style.fontStyle,
      fontFamily: fontFamily,
      fontFamilyFallback: fontFamilyFallback,
      letterSpacing: style.letterSpacing != 0 ? style.letterSpacing : null,
      color: foreground == null ? effectiveColor : null,
      foreground: foreground,
      height: 1.15,
    );
  }

  void _paintTextSpan(
    Canvas canvas,
    TextSpan span,
    _ComputedSvgStyle style,
    double x,
    double y,
  ) {
    final painter = TextPainter(text: span, textDirection: TextDirection.ltr)
      ..layout();

    final double dx;
    switch (style.textAnchor) {
      case 'middle':
        dx = x - painter.width / 2;
      case 'end':
        dx = x - painter.width;
      default:
        dx = x;
    }

    final baselineOffset = painter.computeDistanceToActualBaseline(
      TextBaseline.alphabetic,
    );
    final double dy;
    switch (style.dominantBaseline) {
      case 'middle':
      case 'central':
        dy = y - painter.height / 2;
      case 'hanging':
      case 'text-before-edge':
        dy = y;
      case 'text-after-edge':
        dy = y - painter.height;
      default:
        dy = y - baselineOffset;
    }

    // 若指定描边（如地图地名纸色外描边），先绘描边再绘填充
    if (style.stroke.toLowerCase() != 'none' && style.strokeWidth > 0) {
      final strokeColor = _parseColor(style.stroke, style.color);
      if (strokeColor != null) {
        final alpha = (strokeColor.a * style.strokeOpacity).clamp(0.0, 1.0);
        if (alpha > 0) {
          final strokePaint = Paint()
            ..style = PaintingStyle.stroke
            ..strokeWidth = style.strokeWidth
            ..strokeJoin = StrokeJoin.round
            ..color = strokeColor.withValues(alpha: alpha);
          final outlinePainter = TextPainter(
            text: _cloneWithForeground(span, style, strokePaint),
            textDirection: TextDirection.ltr,
          )..layout();
          outlinePainter.paint(canvas, Offset(dx, dy));
        }
      }
    }

    if (style.fill.toLowerCase() != 'none') {
      painter.paint(canvas, Offset(dx, dy));
    }
  }

  TextSpan _cloneWithForeground(
    TextSpan span,
    _ComputedSvgStyle style,
    Paint fg,
  ) {
    return TextSpan(
      text: span.text,
      style: span.style != null
          ? span.style!.copyWith(color: null, foreground: fg)
          : _toTextStyle(style, foreground: fg),
      children: span.children
          ?.whereType<TextSpan>()
          .map((c) => _cloneWithForeground(c, style, fg))
          .toList(),
    );
  }

  Path? _buildRectPath(SvgNode node) {
    final x = _parseSvgLength(node.attr('x')) ?? 0.0;
    final y = _parseSvgLength(node.attr('y')) ?? 0.0;
    final w = _parseSvgLength(node.attr('width')) ?? 0.0;
    final h = _parseSvgLength(node.attr('height')) ?? 0.0;
    if (w <= 0 || h <= 0) return null;
    var rx = _parseSvgLength(node.attr('rx'));
    var ry = _parseSvgLength(node.attr('ry'));
    if (rx == null && ry == null) {
      return Path()..addRect(Rect.fromLTWH(x, y, w, h));
    }
    rx = (rx ?? ry ?? 0.0).clamp(0.0, w / 2);
    ry = (ry ?? rx).clamp(0.0, h / 2);
    return Path()..addRRect(
      RRect.fromRectXY(Rect.fromLTWH(x, y, w, h), rx, ry),
    );
  }

  Path? _buildCirclePath(SvgNode node) {
    final cx = _parseSvgLength(node.attr('cx')) ?? 0.0;
    final cy = _parseSvgLength(node.attr('cy')) ?? 0.0;
    final r = _parseSvgLength(node.attr('r')) ?? 0.0;
    if (r <= 0) return null;
    return Path()..addOval(Rect.fromCircle(center: Offset(cx, cy), radius: r));
  }

  Path? _buildEllipsePath(SvgNode node) {
    final cx = _parseSvgLength(node.attr('cx')) ?? 0.0;
    final cy = _parseSvgLength(node.attr('cy')) ?? 0.0;
    final rx = _parseSvgLength(node.attr('rx')) ?? 0.0;
    final ry = _parseSvgLength(node.attr('ry')) ?? 0.0;
    if (rx <= 0 || ry <= 0 || !(rx * 2).isFinite || !(ry * 2).isFinite) {
      return null;
    }
    return Path()..addOval(
      Rect.fromCenter(center: Offset(cx, cy), width: rx * 2, height: ry * 2),
    );
  }

  Path? _buildLinePath(SvgNode node) {
    final x1 = _parseSvgLength(node.attr('x1')) ?? 0.0;
    final y1 = _parseSvgLength(node.attr('y1')) ?? 0.0;
    final x2 = _parseSvgLength(node.attr('x2')) ?? 0.0;
    final y2 = _parseSvgLength(node.attr('y2')) ?? 0.0;
    return Path()
      ..moveTo(x1, y1)
      ..lineTo(x2, y2);
  }

  Path? _buildPolyPath(SvgNode node, {required bool close}) {
    final nums = _parseNumberList(node.attr('points') ?? '');
    if (nums.length < 4) return null;
    final p = Path()..moveTo(nums[0], nums[1]);
    for (var i = 2; i + 1 < nums.length; i += 2) {
      p.lineTo(nums[i], nums[i + 1]);
    }
    if (close) p.close();
    return p;
  }

  Color? _parseColor(String raw, Color currentColor, [int depth = 0]) {
    if (depth > 8) return null;
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return null;
    final lower = trimmed.toLowerCase();
    if (lower == 'none') return null;
    if (lower == 'transparent') return const Color(0x00000000);
    if (lower == 'currentcolor') return currentColor;

    // var(--name[, fallback])
    if (lower.startsWith('var(') && trimmed.endsWith(')')) {
      final inner = trimmed.substring(4, trimmed.length - 1).trim();
      final commaIdx = _findTopLevelComma(inner);
      final varName = (commaIdx >= 0 ? inner.substring(0, commaIdx) : inner)
          .trim();
      final fallback = commaIdx >= 0 ? inner.substring(commaIdx + 1).trim() : '';

      final themeColor = palette.resolveVar(varName);
      if (themeColor != null) return themeColor;
      final cssVarVal = document.rootCssVars[varName];
      if (cssVarVal != null) {
        final resolved = _parseColor(cssVarVal, currentColor, depth + 1);
        if (resolved != null) return resolved;
      }
      if (fallback.isNotEmpty) {
        return _parseColor(fallback, currentColor, depth + 1);
      }
      return null;
    }

    // #rgb / #rgba / #rrggbb / #rrggbbaa
    if (lower.startsWith('#')) {
      final hex = lower.substring(1);
      if (hex.length == 3) {
        final r = int.tryParse(hex[0] * 2, radix: 16);
        final g = int.tryParse(hex[1] * 2, radix: 16);
        final b = int.tryParse(hex[2] * 2, radix: 16);
        if (r != null && g != null && b != null) {
          return Color.fromARGB(255, r, g, b);
        }
      } else if (hex.length == 4) {
        final r = int.tryParse(hex[0] * 2, radix: 16);
        final g = int.tryParse(hex[1] * 2, radix: 16);
        final b = int.tryParse(hex[2] * 2, radix: 16);
        final a = int.tryParse(hex[3] * 2, radix: 16);
        if (r != null && g != null && b != null && a != null) {
          return Color.fromARGB(a, r, g, b);
        }
      } else if (hex.length == 6) {
        final rgb = int.tryParse(hex, radix: 16);
        if (rgb != null) return Color(0xFF000000 | rgb);
      } else if (hex.length == 8) {
        final rgba = int.tryParse(hex, radix: 16);
        if (rgba != null) {
          final r = (rgba >> 24) & 0xFF;
          final g = (rgba >> 16) & 0xFF;
          final b = (rgba >> 8) & 0xFF;
          final a = rgba & 0xFF;
          return Color.fromARGB(a, r, g, b);
        }
      }
      return null;
    }

    // rgb(...) / rgba(...)
    if ((lower.startsWith('rgb(') || lower.startsWith('rgba(')) &&
        lower.endsWith(')')) {
      final inner = lower.substring(lower.indexOf('(') + 1, lower.length - 1);
      final parts = inner
          .replaceAll('/', ' ')
          .split(_svgColorSplitRe)
          .where((s) => s.isNotEmpty)
          .toList();
      if (parts.length >= 3) {
        final r = _parseRgbChannel(parts[0]);
        final g = _parseRgbChannel(parts[1]);
        final b = _parseRgbChannel(parts[2]);
        final a = parts.length >= 4 ? _parseAlphaChannel(parts[3]) : 1.0;
        if (r != null && g != null && b != null && a != null) {
          return Color.fromRGBO(r, g, b, a.clamp(0.0, 1.0));
        }
      }
      return null;
    }

    // hsl(...) / hsla(...)
    if ((lower.startsWith('hsl(') || lower.startsWith('hsla(')) &&
        lower.endsWith(')')) {
      final inner = lower.substring(lower.indexOf('(') + 1, lower.length - 1);
      final parts = inner
          .replaceAll('/', ' ')
          .split(_svgColorSplitRe)
          .where((s) => s.isNotEmpty)
          .toList();
      if (parts.length >= 3) {
        final h = _tryParseFiniteDouble(parts[0].replaceAll('deg', ''));
        final s = _parsePercent01(parts[1]);
        final l = _parsePercent01(parts[2]);
        final a = parts.length >= 4 ? _parseAlphaChannel(parts[3]) : 1.0;
        if (h != null && s != null && l != null && a != null) {
          return HSLColor.fromAHSL(
            a.clamp(0.0, 1.0),
            ((h % 360) + 360) % 360,
            s.clamp(0.0, 1.0),
            l.clamp(0.0, 1.0),
          ).toColor();
        }
      }
      return null;
    }

    final named = _w3cNamedColors[lower];
    if (named != null) return Color(named);
    return null;
  }
}

class _TextRun {
  const _TextRun({
    required this.text,
    required this.style,
    required this.x,
    required this.y,
    required this.explicitPos,
  });

  final String text;
  final _ComputedSvgStyle style;
  final double x;
  final double y;
  final bool explicitPos;
}

// =============================================================================
// SVG <path d="..."> 完整 20 指令解析（含椭圆弧精确换算）
// =============================================================================

/// 解析完整 SVG 路径数据字符串，覆盖全部 20 条指令（`M/m/L/l/H/h/V/v/C/c/S/s/Q/q/T/t/A/a/Z/z`）。
Path parseSvgPathData(String d) {
  final path = Path();
  final scanner = _PathScanner(d);

  var curX = 0.0;
  var curY = 0.0;
  var subStartX = 0.0;
  var subStartY = 0.0;
  var lastCtrlX = 0.0;
  var lastCtrlY = 0.0;
  var lastCmd = '';

  String? activeCmd;
  while (scanner.hasMore) {
    final nextCmd = scanner.readCommandIfPresent();
    if (nextCmd != null) {
      activeCmd = nextCmd;
    } else if (activeCmd == null) {
      break;
    } else {
      // M/m 后隐式重复对升级为 L/l
      if (activeCmd == 'M') {
        activeCmd = 'L';
      } else if (activeCmd == 'm') {
        activeCmd = 'l';
      }
    }

    switch (activeCmd) {
      case 'M':
      case 'm':
        final x = scanner.readNumber();
        final y = scanner.readNumber();
        if (x == null || y == null) return path;
        final nx = activeCmd == 'm' ? curX + x : x;
        final ny = activeCmd == 'm' ? curY + y : y;
        if (!nx.isFinite || !ny.isFinite) return path;
        curX = nx;
        curY = ny;
        subStartX = curX;
        subStartY = curY;
        path.moveTo(curX, curY);
        lastCmd = activeCmd;
      case 'L':
      case 'l':
        final x = scanner.readNumber();
        final y = scanner.readNumber();
        if (x == null || y == null) return path;
        final nx = activeCmd == 'l' ? curX + x : x;
        final ny = activeCmd == 'l' ? curY + y : y;
        if (!nx.isFinite || !ny.isFinite) return path;
        curX = nx;
        curY = ny;
        path.lineTo(curX, curY);
        lastCmd = activeCmd;
      case 'H':
      case 'h':
        final x = scanner.readNumber();
        if (x == null) return path;
        final nx = activeCmd == 'h' ? curX + x : x;
        if (!nx.isFinite) return path;
        curX = nx;
        path.lineTo(curX, curY);
        lastCmd = activeCmd;
      case 'V':
      case 'v':
        final y = scanner.readNumber();
        if (y == null) return path;
        final ny = activeCmd == 'v' ? curY + y : y;
        if (!ny.isFinite) return path;
        curY = ny;
        path.lineTo(curX, curY);
        lastCmd = activeCmd;
      case 'C':
      case 'c':
        final x1 = scanner.readNumber();
        final y1 = scanner.readNumber();
        final x2 = scanner.readNumber();
        final y2 = scanner.readNumber();
        final x = scanner.readNumber();
        final y = scanner.readNumber();
        if (x1 == null ||
            y1 == null ||
            x2 == null ||
            y2 == null ||
            x == null ||
            y == null) {
          return path;
        }
        final rel = activeCmd == 'c';
        final cx1 = rel ? curX + x1 : x1;
        final cy1 = rel ? curY + y1 : y1;
        final cx2 = rel ? curX + x2 : x2;
        final cy2 = rel ? curY + y2 : y2;
        final nx = rel ? curX + x : x;
        final ny = rel ? curY + y : y;
        if (!cx1.isFinite ||
            !cy1.isFinite ||
            !cx2.isFinite ||
            !cy2.isFinite ||
            !nx.isFinite ||
            !ny.isFinite) {
          return path;
        }
        path.cubicTo(cx1, cy1, cx2, cy2, nx, ny);
        lastCtrlX = cx2;
        lastCtrlY = cy2;
        curX = nx;
        curY = ny;
        lastCmd = activeCmd;
      case 'S':
      case 's':
        final x2 = scanner.readNumber();
        final y2 = scanner.readNumber();
        final x = scanner.readNumber();
        final y = scanner.readNumber();
        if (x2 == null || y2 == null || x == null || y == null) return path;
        final rel = activeCmd == 's';
        final hasPrevCubic =
            lastCmd == 'C' ||
            lastCmd == 'c' ||
            lastCmd == 'S' ||
            lastCmd == 's';
        final cx1 = hasPrevCubic ? 2 * curX - lastCtrlX : curX;
        final cy1 = hasPrevCubic ? 2 * curY - lastCtrlY : curY;
        final cx2 = rel ? curX + x2 : x2;
        final cy2 = rel ? curY + y2 : y2;
        final nx = rel ? curX + x : x;
        final ny = rel ? curY + y : y;
        if (!cx1.isFinite ||
            !cy1.isFinite ||
            !cx2.isFinite ||
            !cy2.isFinite ||
            !nx.isFinite ||
            !ny.isFinite) {
          return path;
        }
        path.cubicTo(cx1, cy1, cx2, cy2, nx, ny);
        lastCtrlX = cx2;
        lastCtrlY = cy2;
        curX = nx;
        curY = ny;
        lastCmd = activeCmd;
      case 'Q':
      case 'q':
        final x1 = scanner.readNumber();
        final y1 = scanner.readNumber();
        final x = scanner.readNumber();
        final y = scanner.readNumber();
        if (x1 == null || y1 == null || x == null || y == null) return path;
        final rel = activeCmd == 'q';
        final cx1 = rel ? curX + x1 : x1;
        final cy1 = rel ? curY + y1 : y1;
        final nx = rel ? curX + x : x;
        final ny = rel ? curY + y : y;
        if (!cx1.isFinite || !cy1.isFinite || !nx.isFinite || !ny.isFinite) {
          return path;
        }
        path.quadraticBezierTo(cx1, cy1, nx, ny);
        lastCtrlX = cx1;
        lastCtrlY = cy1;
        curX = nx;
        curY = ny;
        lastCmd = activeCmd;
      case 'T':
      case 't':
        final x = scanner.readNumber();
        final y = scanner.readNumber();
        if (x == null || y == null) return path;
        final rel = activeCmd == 't';
        final hasPrevQuad =
            lastCmd == 'Q' ||
            lastCmd == 'q' ||
            lastCmd == 'T' ||
            lastCmd == 't';
        final cx1 = hasPrevQuad ? 2 * curX - lastCtrlX : curX;
        final cy1 = hasPrevQuad ? 2 * curY - lastCtrlY : curY;
        final nx = rel ? curX + x : x;
        final ny = rel ? curY + y : y;
        if (!cx1.isFinite || !cy1.isFinite || !nx.isFinite || !ny.isFinite) {
          return path;
        }
        path.quadraticBezierTo(cx1, cy1, nx, ny);
        lastCtrlX = cx1;
        lastCtrlY = cy1;
        curX = nx;
        curY = ny;
        lastCmd = activeCmd;
      case 'A':
      case 'a':
        final rx = scanner.readNumber();
        final ry = scanner.readNumber();
        final xRot = scanner.readNumber();
        final largeArc = scanner.readFlag();
        final sweep = scanner.readFlag();
        final x = scanner.readNumber();
        final y = scanner.readNumber();
        if (rx == null ||
            ry == null ||
            xRot == null ||
            largeArc == null ||
            sweep == null ||
            x == null ||
            y == null) {
          return path;
        }
        final rel = activeCmd == 'a';
        final nx = rel ? curX + x : x;
        final ny = rel ? curY + y : y;
        if (!nx.isFinite || !ny.isFinite) return path;
        _appendEllipticalArc(
          path,
          x1: curX,
          y1: curY,
          rxIn: rx,
          ryIn: ry,
          xAxisRotationDeg: xRot,
          largeArcFlag: largeArc,
          sweepFlag: sweep,
          x2: nx,
          y2: ny,
        );
        curX = nx;
        curY = ny;
        lastCmd = activeCmd;
      case 'Z':
      case 'z':
        path.close();
        curX = subStartX;
        curY = subStartY;
        lastCmd = activeCmd;
        activeCmd = null;
      default:
        return path;
    }
  }
  return path;
}

/// W3C SVG 1.1 F.6.5/F.6.6 椭圆弧端点参数转中心参数并分解为精确三次贝塞尔段。
void _appendEllipticalArc(
  Path path, {
  required double x1,
  required double y1,
  required double rxIn,
  required double ryIn,
  required double xAxisRotationDeg,
  required bool largeArcFlag,
  required bool sweepFlag,
  required double x2,
  required double y2,
}) {
  if (!x1.isFinite ||
      !y1.isFinite ||
      !x2.isFinite ||
      !y2.isFinite ||
      !rxIn.isFinite ||
      !ryIn.isFinite ||
      !xAxisRotationDeg.isFinite) {
    return;
  }
  if ((x1 - x2).abs() < 1e-9 && (y1 - y2).abs() < 1e-9) return;
  var rx = rxIn.abs();
  var ry = ryIn.abs();
  if (rx < 1e-9 || ry < 1e-9) {
    path.lineTo(x2, y2);
    return;
  }

  final phi = xAxisRotationDeg * math.pi / 180.0;
  final cosPhi = math.cos(phi);
  final sinPhi = math.sin(phi);

  final dx2 = (x1 - x2) / 2.0;
  final dy2 = (y1 - y2) / 2.0;
  final x1p = cosPhi * dx2 + sinPhi * dy2;
  final y1p = -sinPhi * dx2 + cosPhi * dy2;

  var rxSq = rx * rx;
  var rySq = ry * ry;
  final x1pSq = x1p * x1p;
  final y1pSq = y1p * y1p;
  if (!rxSq.isFinite ||
      !rySq.isFinite ||
      !x1pSq.isFinite ||
      !y1pSq.isFinite) {
    path.lineTo(x2, y2);
    return;
  }

  final radiiCheck = x1pSq / rxSq + y1pSq / rySq;
  if (radiiCheck > 1.0) {
    final scale = math.sqrt(radiiCheck);
    rx *= scale;
    ry *= scale;
    rxSq = rx * rx;
    rySq = ry * ry;
    if (!rxSq.isFinite || !rySq.isFinite) {
      path.lineTo(x2, y2);
      return;
    }
  }

  final sign = (largeArcFlag == sweepFlag) ? -1.0 : 1.0;
  final num = math.max(
    0.0,
    rxSq * rySq - rxSq * y1pSq - rySq * x1pSq,
  );
  final den = rxSq * y1pSq + rySq * x1pSq;
  final coef = den > 1e-12 && num.isFinite && den.isFinite
      ? sign * math.sqrt(num / den)
      : 0.0;
  final cxp = coef * ((rx * y1p) / ry);
  final cyp = coef * (-(ry * x1p) / rx);

  final cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2.0;
  final cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2.0;
  if (!cx.isFinite || !cy.isFinite) {
    path.lineTo(x2, y2);
    return;
  }

  double vecAngle(double ux, double uy, double vx, double vy) {
    final dot = ux * vx + uy * vy;
    final len = math.sqrt((ux * ux + uy * uy) * (vx * vx + vy * vy));
    final cosA = len > 1e-12 ? (dot / len).clamp(-1.0, 1.0) : 1.0;
    final angle = math.acos(cosA);
    return (ux * vy - uy * vx < 0) ? -angle : angle;
  }

  final vx1 = (x1p - cxp) / rx;
  final vy1 = (y1p - cyp) / ry;
  final vx2 = (-x1p - cxp) / rx;
  final vy2 = (-y1p - cyp) / ry;

  final theta1 = vecAngle(1.0, 0.0, vx1, vy1);
  var deltaTheta = vecAngle(vx1, vy1, vx2, vy2);
  if (!sweepFlag && deltaTheta > 0) {
    deltaTheta -= 2 * math.pi;
  } else if (sweepFlag && deltaTheta < 0) {
    deltaTheta += 2 * math.pi;
  }

  final segCount = math.max(1, (deltaTheta.abs() / (math.pi / 2)).ceil());
  final segAngle = deltaTheta / segCount;
  final alpha = (4.0 / 3.0) * math.tan(segAngle / 4.0);

  for (var i = 0; i < segCount; i++) {
    final t1 = theta1 + i * segAngle;
    final t2 = t1 + segAngle;
    final cos1 = math.cos(t1);
    final sin1 = math.sin(t1);
    final cos2 = math.cos(t2);
    final sin2 = math.sin(t2);

    final ep1x = cos1 - alpha * sin1;
    final ep1y = sin1 + alpha * cos1;
    final ep2x = cos2 + alpha * sin2;
    final ep2y = sin2 - alpha * cos2;

    Offset mapPoint(double px, double py) {
      final sx = rx * px;
      final sy = ry * py;
      return Offset(
        cx + cosPhi * sx - sinPhi * sy,
        cy + sinPhi * sx + cosPhi * sy,
      );
    }

    final c1 = mapPoint(ep1x, ep1y);
    final c2 = mapPoint(ep2x, ep2y);
    final end = (i == segCount - 1) ? Offset(x2, y2) : mapPoint(cos2, sin2);
    if (!c1.dx.isFinite ||
        !c1.dy.isFinite ||
        !c2.dx.isFinite ||
        !c2.dy.isFinite ||
        !end.dx.isFinite ||
        !end.dy.isFinite) {
      path.lineTo(x2, y2);
      return;
    }
    path.cubicTo(c1.dx, c1.dy, c2.dx, c2.dy, end.dx, end.dy);
  }
}

class _PathScanner {
  _PathScanner(this.input);

  final String input;
  int _pos = 0;

  void _skipSeparators() {
    while (_pos < input.length) {
      final c = input.codeUnitAt(_pos);
      if (c == 0x20 ||
          c == 0x09 ||
          c == 0x0A ||
          c == 0x0D ||
          c == 0x2C /* , */ ) {
        _pos++;
      } else {
        break;
      }
    }
  }

  bool get hasMore {
    _skipSeparators();
    return _pos < input.length;
  }

  String? readCommandIfPresent() {
    _skipSeparators();
    if (_pos >= input.length) return null;
    final c = input.codeUnitAt(_pos);
    if ((c >= 0x41 && c <= 0x5A) || (c >= 0x61 && c <= 0x7A)) {
      _pos++;
      return String.fromCharCode(c);
    }
    return null;
  }

  bool? readFlag() {
    _skipSeparators();
    if (_pos >= input.length) return null;
    final c = input.codeUnitAt(_pos);
    if (c == 0x30 /* 0 */ ) {
      _pos++;
      return false;
    }
    if (c == 0x31 /* 1 */ ) {
      _pos++;
      return true;
    }
    return null;
  }

  double? readNumber() {
    _skipSeparators();
    if (_pos >= input.length) return null;
    final start = _pos;
    if (input.codeUnitAt(_pos) == 0x2B || input.codeUnitAt(_pos) == 0x2D) {
      _pos++;
    }
    var hasDigit = false;
    while (_pos < input.length) {
      final c = input.codeUnitAt(_pos);
      if (c >= 0x30 && c <= 0x39) {
        hasDigit = true;
        _pos++;
      } else {
        break;
      }
    }
    if (_pos < input.length && input.codeUnitAt(_pos) == 0x2E /* . */ ) {
      _pos++;
      while (_pos < input.length) {
        final c = input.codeUnitAt(_pos);
        if (c >= 0x30 && c <= 0x39) {
          hasDigit = true;
          _pos++;
        } else {
          break;
        }
      }
    }
    if (!hasDigit) {
      _pos = start;
      return null;
    }
    if (_pos < input.length &&
        (input.codeUnitAt(_pos) == 0x65 || input.codeUnitAt(_pos) == 0x45)) {
      final expPos = _pos;
      _pos++;
      if (_pos < input.length &&
          (input.codeUnitAt(_pos) == 0x2B || input.codeUnitAt(_pos) == 0x2D)) {
        _pos++;
      }
      var expDigit = false;
      while (_pos < input.length) {
        final c = input.codeUnitAt(_pos);
        if (c >= 0x30 && c <= 0x39) {
          expDigit = true;
          _pos++;
        } else {
          break;
        }
      }
      if (!expDigit) _pos = expPos;
    }
    final value = double.tryParse(input.substring(start, _pos));
    if (value == null || !value.isFinite) return null;
    return value;
  }
}

// =============================================================================
// Transform、虚线与基础数值工具
// =============================================================================

Path _pathWithFillRule(Path basePath, PathFillType fillRule) {
  if (basePath.fillType == fillRule) return basePath;
  return Path.from(basePath)..fillType = fillRule;
}

Float64List? _parseTransformMatrix(String raw) {
  final result = Matrix4.identity();
  var found = false;
  for (final m in _svgTransformFnRe.allMatches(raw)) {
    final name = m.group(1)!.toLowerCase();
    final args = _parseNumberList(m.group(2)!);
    final next = Matrix4.identity();
    switch (name) {
      case 'matrix':
        if (args.length >= 6) {
          next.storage[0] = args[0];
          next.storage[1] = args[1];
          next.storage[4] = args[2];
          next.storage[5] = args[3];
          next.storage[12] = args[4];
          next.storage[13] = args[5];
          found = true;
        }
      case 'translate':
        if (args.isNotEmpty) {
          next.storage[12] = args[0];
          next.storage[13] = args.length >= 2 ? args[1] : 0.0;
          found = true;
        }
      case 'scale':
        if (args.isNotEmpty) {
          final sx = args[0];
          final sy = args.length >= 2 ? args[1] : sx;
          next.storage[0] = sx;
          next.storage[5] = sy;
          found = true;
        }
      case 'rotate':
        if (args.isNotEmpty) {
          final rad = args[0] * math.pi / 180.0;
          final c = math.cos(rad);
          final s = math.sin(rad);
          if (args.length >= 3) {
            final cx = args[1];
            final cy = args[2];
            next.storage[0] = c;
            next.storage[1] = s;
            next.storage[4] = -s;
            next.storage[5] = c;
            next.storage[12] = cx - c * cx + s * cy;
            next.storage[13] = cy - s * cx - c * cy;
          } else {
            next.storage[0] = c;
            next.storage[1] = s;
            next.storage[4] = -s;
            next.storage[5] = c;
          }
          found = true;
        }
      case 'skewx':
        if (args.isNotEmpty) {
          next.storage[4] = math.tan(args[0] * math.pi / 180.0);
          found = true;
        }
      case 'skewy':
        if (args.isNotEmpty) {
          next.storage[1] = math.tan(args[0] * math.pi / 180.0);
          found = true;
        }
    }
    result.multiply(next);
  }
  if (!found || !result.storage.every((v) => v.isFinite)) return null;
  return result.storage;
}

Path _dashPath(Path source, List<double> pattern, double dashOffset) {
  final effective = pattern.length.isOdd
      ? <double>[...pattern, ...pattern]
      : pattern;
  final totalPattern = effective.fold<double>(0.0, (a, b) => a + b);
  if (totalPattern <= 1e-6) return source;

  final out = Path();
  for (final metric in source.computeMetrics()) {
    final len = metric.length;
    if (len <= 0) continue;
    var offset = ((dashOffset % totalPattern) + totalPattern) % totalPattern;
    var idx = 0;
    var draw = true;
    while (offset > 0 && effective[idx] <= offset) {
      offset -= effective[idx];
      idx = (idx + 1) % effective.length;
      draw = !draw;
    }
    var dist = 0.0;
    var segLen = effective[idx] - offset;
    var guard = 0;
    while (dist < len && guard < 10000) {
      guard++;
      final next = math.min(len, dist + segLen);
      if (draw && next > dist) {
        out.addPath(metric.extractPath(dist, next), Offset.zero);
      }
      dist = next;
      idx = (idx + 1) % effective.length;
      draw = !draw;
      segLen = effective[idx];
    }
  }
  return out;
}

Rect? _parseViewBox(String? raw) {
  if (raw == null || raw.trim().isEmpty) return null;
  final nums = _parseNumberList(raw);
  if (nums.length != 4 || nums[2] <= 0 || nums[3] <= 0) return null;
  return Rect.fromLTWH(nums[0], nums[1], nums[2], nums[3]);
}

List<double> _parseNumberList(String raw) {
  final out = <double>[];
  for (final m in _svgNumberListRe.allMatches(raw)) {
    final v = double.tryParse(m.group(0)!);
    if (v != null && v.isFinite) out.add(v);
  }
  return out;
}

double? _parseFirstNumber(String? raw) {
  if (raw == null || raw.trim().isEmpty) return null;
  final nums = _parseNumberList(raw);
  return nums.isEmpty ? null : nums.first;
}

double? _tryParseFiniteDouble(String? raw) {
  if (raw == null) return null;
  final v = double.tryParse(raw.trim());
  if (v == null || !v.isFinite) return null;
  return v;
}

double? _parseSvgLength(String? raw, {double base = 14.0}) {
  if (raw == null) return null;
  final s = raw.trim().toLowerCase();
  if (s.isEmpty || s == 'inherit') return null;
  if (s.endsWith('px')) {
    return _tryParseFiniteDouble(s.substring(0, s.length - 2));
  }
  if (s.endsWith('pt')) {
    final v = _tryParseFiniteDouble(s.substring(0, s.length - 2));
    final scaled = v != null ? v * 1.3333333 : null;
    return (scaled != null && scaled.isFinite) ? scaled : null;
  }
  if (s.endsWith('em')) {
    final v = _tryParseFiniteDouble(s.substring(0, s.length - 2));
    final scaled = v != null ? v * base : null;
    return (scaled != null && scaled.isFinite) ? scaled : null;
  }
  if (s.endsWith('%')) {
    final v = _tryParseFiniteDouble(s.substring(0, s.length - 1));
    final scaled = v != null ? (v / 100.0) * base : null;
    return (scaled != null && scaled.isFinite) ? scaled : null;
  }
  return _tryParseFiniteDouble(s);
}

double? _parseLengthOrPercent(
  String? raw,
  double reference, {
  bool defaultFraction = false,
}) {
  if (raw == null) return null;
  final s = raw.trim();
  if (s.isEmpty) return null;
  if (s.endsWith('%')) {
    final pct = _tryParseFiniteDouble(s.substring(0, s.length - 1));
    final scaled = pct != null ? (pct / 100.0) * reference : null;
    return (scaled != null && scaled.isFinite) ? scaled : null;
  }
  final v = _parseSvgLength(s);
  if (v == null) return null;
  final result = defaultFraction ? v * reference : v;
  return result.isFinite ? result : null;
}

double _parseGradientCoord(
  String? raw,
  double origin,
  double span, {
  required double defaultFrac,
  required bool isUserSpace,
}) {
  if (raw == null || raw.trim().isEmpty) {
    return origin + span * defaultFrac;
  }
  final s = raw.trim();
  if (s.endsWith('%')) {
    final pct = _tryParseFiniteDouble(s.substring(0, s.length - 1));
    final frac = pct != null ? pct / 100.0 : defaultFrac;
    final out = origin + span * frac;
    return out.isFinite ? out : origin + span * defaultFrac;
  }
  final val = _tryParseFiniteDouble(s);
  if (val == null) return origin + span * defaultFrac;
  final out = isUserSpace ? val : origin + span * val;
  return out.isFinite ? out : origin + span * defaultFrac;
}

double _parseGradientRadius(
  String? raw,
  double span, {
  required double defaultFrac,
  required bool isUserSpace,
}) {
  if (raw == null || raw.trim().isEmpty) {
    return span * defaultFrac;
  }
  final s = raw.trim();
  if (s.endsWith('%')) {
    final pct = _tryParseFiniteDouble(s.substring(0, s.length - 1));
    final out = span * (pct != null ? pct / 100.0 : defaultFrac);
    return out.isFinite ? out : span * defaultFrac;
  }
  final val = _tryParseFiniteDouble(s);
  if (val == null) return span * defaultFrac;
  final out = isUserSpace ? val : span * val;
  return out.isFinite ? out : span * defaultFrac;
}

double _parseOpacity(String? raw, double fallback) {
  if (raw == null || raw.trim().isEmpty || raw.trim() == 'inherit') {
    return fallback;
  }
  final v = double.tryParse(raw.trim());
  if (v == null || !v.isFinite) return fallback;
  return v.clamp(0.0, 1.0);
}

FontWeight _parseFontWeight(String? raw, FontWeight fallback) {
  if (raw == null) return fallback;
  switch (raw.trim().toLowerCase()) {
    case 'normal':
    case '400':
      return FontWeight.w400;
    case 'bold':
    case '700':
      return FontWeight.w700;
    case '100':
      return FontWeight.w100;
    case '200':
      return FontWeight.w200;
    case '300':
      return FontWeight.w300;
    case '500':
      return FontWeight.w500;
    case '600':
      return FontWeight.w600;
    case '800':
      return FontWeight.w800;
    case '900':
      return FontWeight.w900;
    default:
      return fallback;
  }
}

String? _extractUrlFragment(String? raw) {
  if (raw == null) return null;
  final m = _svgUrlFragmentRe.firstMatch(raw.trim());
  return m?.group(1)?.trim();
}

int _findTopLevelComma(String s) {
  var depth = 0;
  for (var i = 0; i < s.length; i++) {
    final c = s.codeUnitAt(i);
    if (c == 0x28) {
      depth++;
    } else if (c == 0x29) {
      depth--;
    } else if (c == 0x2C && depth == 0) {
      return i;
    }
  }
  return -1;
}

int? _parseRgbChannel(String raw) {
  final s = raw.trim();
  if (s.endsWith('%')) {
    final pct = _tryParseFiniteDouble(s.substring(0, s.length - 1));
    return pct != null ? (pct * 2.55).round().clamp(0, 255) : null;
  }
  final v = _tryParseFiniteDouble(s);
  return v?.round().clamp(0, 255);
}

double? _parseAlphaChannel(String raw) {
  final s = raw.trim();
  if (s.endsWith('%')) {
    final pct = _tryParseFiniteDouble(s.substring(0, s.length - 1));
    return pct != null ? (pct / 100.0).clamp(0.0, 1.0) : null;
  }
  return _tryParseFiniteDouble(s)?.clamp(0.0, 1.0);
}

double? _parsePercent01(String raw) {
  final s = raw.trim();
  if (s.endsWith('%')) {
    final pct = _tryParseFiniteDouble(s.substring(0, s.length - 1));
    return pct != null ? (pct / 100.0) : null;
  }
  return _tryParseFiniteDouble(s);
}

// 完整 W3C SVG / CSS 148 标准命名色表
const Map<String, int> _w3cNamedColors = <String, int>{
  'aliceblue': 0xFFF0F8FF,
  'antiquewhite': 0xFFFAEBD7,
  'aqua': 0xFF00FFFF,
  'aquamarine': 0xFF7FFFD4,
  'azure': 0xFFF0FFFF,
  'beige': 0xFFF5F5DC,
  'bisque': 0xFFFFE4C4,
  'black': 0xFF000000,
  'blanchedalmond': 0xFFFFEBCD,
  'blue': 0xFF0000FF,
  'blueviolet': 0xFF8A2BE2,
  'brown': 0xFFA52A2A,
  'burlywood': 0xFFDEB887,
  'cadetblue': 0xFF5F9EA0,
  'chartreuse': 0xFF7FFF00,
  'chocolate': 0xFFD2691E,
  'coral': 0xFFFF7F50,
  'cornflowerblue': 0xFF6495ED,
  'cornsilk': 0xFFFFF8DC,
  'crimson': 0xFFDC143C,
  'cyan': 0xFF00FFFF,
  'darkblue': 0xFF00008B,
  'darkcyan': 0xFF008B8B,
  'darkgoldenrod': 0xFFB8860B,
  'darkgray': 0xFFA9A9A9,
  'darkgreen': 0xFF006400,
  'darkgrey': 0xFFA9A9A9,
  'darkkhaki': 0xFFBDB76B,
  'darkmagenta': 0xFF8B008B,
  'darkolivegreen': 0xFF556B2F,
  'darkorange': 0xFFFF8C00,
  'darkorchid': 0xFF9932CC,
  'darkred': 0xFF8B0000,
  'darksalmon': 0xFFE9967A,
  'darkseagreen': 0xFF8FBC8F,
  'darkslateblue': 0xFF483D8B,
  'darkslategray': 0xFF2F4F4F,
  'darkslategrey': 0xFF2F4F4F,
  'darkturquoise': 0xFF00CED1,
  'darkviolet': 0xFF9400D3,
  'deeppink': 0xFFFF1493,
  'deepskyblue': 0xFF00BFFF,
  'dimgray': 0xFF696969,
  'dimgrey': 0xFF696969,
  'dodgerblue': 0xFF1E90FF,
  'firebrick': 0xFFB22222,
  'floralwhite': 0xFFFFFAF0,
  'forestgreen': 0xFF228B22,
  'fuchsia': 0xFFFF00FF,
  'gainsboro': 0xFFDCDCDC,
  'ghostwhite': 0xFFF8F8FF,
  'gold': 0xFFFFD700,
  'goldenrod': 0xFFDAA520,
  'gray': 0xFF808080,
  'green': 0xFF008000,
  'greenyellow': 0xFFADFF2F,
  'grey': 0xFF808080,
  'honeydew': 0xFFF0FFF0,
  'hotpink': 0xFFFF69B4,
  'indianred': 0xFFCD5C5C,
  'indigo': 0xFF4B0082,
  'ivory': 0xFFFFFFF0,
  'khaki': 0xFFF0E68C,
  'lavender': 0xFFE6E6FA,
  'lavenderblush': 0xFFFFF0F5,
  'lawngreen': 0xFF7CFC00,
  'lemonchiffon': 0xFFFFFACD,
  'lightblue': 0xFFADD8E6,
  'lightcoral': 0xFFF08080,
  'lightcyan': 0xFFE0FFFF,
  'lightgoldenrodyellow': 0xFFFAFAD2,
  'lightgray': 0xFFD3D3D3,
  'lightgreen': 0xFF90EE90,
  'lightgrey': 0xFFD3D3D3,
  'lightpink': 0xFFFFB6C1,
  'lightsalmon': 0xFFFFA07A,
  'lightseagreen': 0xFF20B2AA,
  'lightskyblue': 0xFF87CEFA,
  'lightslategray': 0xFF778899,
  'lightslategrey': 0xFF778899,
  'lightsteelblue': 0xFFB0C4DE,
  'lightyellow': 0xFFFFFFE0,
  'lime': 0xFF00FF00,
  'limegreen': 0xFF32CD32,
  'linen': 0xFFFAF0E6,
  'magenta': 0xFFFF00FF,
  'maroon': 0xFF800000,
  'mediumaquamarine': 0xFF66CDAA,
  'mediumblue': 0xFF0000CD,
  'mediumorchid': 0xFFBA55D3,
  'mediumpurple': 0xFF9370DB,
  'mediumseagreen': 0xFF3CB371,
  'mediumslateblue': 0xFF7B68EE,
  'mediumspringgreen': 0xFF00FA9A,
  'mediumturquoise': 0xFF48D1CC,
  'mediumvioletred': 0xFFC71585,
  'midnightblue': 0xFF191970,
  'mintcream': 0xFFF5FFFA,
  'mistyrose': 0xFFFFE4E1,
  'moccasin': 0xFFFFE4B5,
  'navajowhite': 0xFFFFDEAD,
  'navy': 0xFF000080,
  'oldlace': 0xFFFDF5E6,
  'olive': 0xFF808000,
  'olivedrab': 0xFF6B8E23,
  'orange': 0xFFFFA500,
  'orangered': 0xFFFF4500,
  'orchid': 0xFFDA70D6,
  'palegoldenrod': 0xFFEEE8AA,
  'palegreen': 0xFF98FB98,
  'paleturquoise': 0xFFAFEEEE,
  'palevioletred': 0xFFDB7093,
  'papayawhip': 0xFFFFEFD5,
  'peachpuff': 0xFFFFDAB9,
  'peru': 0xFFCD853F,
  'pink': 0xFFFFC0CB,
  'plum': 0xFFDDA0DD,
  'powderblue': 0xFFB0E0E6,
  'purple': 0xFF800080,
  'rebeccapurple': 0xFF663399,
  'red': 0xFFFF0000,
  'rosybrown': 0xFFBC8F8F,
  'royalblue': 0xFF4169E1,
  'saddlebrown': 0xFF8B4513,
  'salmon': 0xFFFA8072,
  'sandybrown': 0xFFF4A460,
  'seagreen': 0xFF2E8B57,
  'seashell': 0xFFFFF5EE,
  'sienna': 0xFFA0522D,
  'silver': 0xFFC0C0C0,
  'skyblue': 0xFF87CEEB,
  'slateblue': 0xFF6A5ACD,
  'slategray': 0xFF708090,
  'slategrey': 0xFF708090,
  'snow': 0xFFFFFAFA,
  'springgreen': 0xFF00FF7F,
  'steelblue': 0xFF4682B4,
  'tan': 0xFFD2B48C,
  'teal': 0xFF008080,
  'thistle': 0xFFD8BFD8,
  'tomato': 0xFFFF6347,
  'turquoise': 0xFF40E0D0,
  'violet': 0xFFEE82EE,
  'wheat': 0xFFF5DEB3,
  'white': 0xFFFFFFFF,
  'whitesmoke': 0xFFF5F5F5,
  'yellow': 0xFFFFFF00,
  'yellowgreen': 0xFF9ACD32,
};
