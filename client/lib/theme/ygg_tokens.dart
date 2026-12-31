import 'dart:ui' show lerpDouble;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

/// 4/8pt 统一间距网格。
abstract final class YggSpacing {
  static const double xs = 4;
  static const double sm = 8;
  static const double md = 16;
  static const double lg = 24;
  static const double xl = 32;
}

/// 克制圆角刻度。
abstract final class YggRadii {
  static const double sm = 6;
  static const double md = 10;
  static const double lg = 14;
  static const double pill = 999;
}

/// 面向长篇叙事与小说阅读的正文排版预设。
@immutable
class YggReadingTypography {
  const YggReadingTypography({
    this.baseFontSize = 16.0,
    this.lineHeight = 1.75,
    this.maxLineWidth = 680.0,
    this.paragraphSpacing = 14.0,
    this.minTextScale = 0.85,
    this.maxTextScale = 1.45,
  });

  final double baseFontSize;
  final double lineHeight;
  final double maxLineWidth;
  final double paragraphSpacing;
  final double minTextScale;
  final double maxTextScale;

  TextStyle bodyStyle(
    Color color, {
    double scale = 1.0,
    TargetPlatform? platform,
  }) {
    final clamped = scale.clamp(minTextScale, maxTextScale);
    return TextStyle(
      locale: kYggSimplifiedChineseLocale,
      fontFamily: yggUiFontFamily(platform: platform),
      fontFamilyFallback: yggUiFontFallback(platform: platform),
      fontSize: baseFontSize * clamped,
      fontWeight: FontWeight.w400,
      height: lineHeight,
      color: color,
      letterSpacing: 0.2,
    );
  }

  YggReadingTypography copyWith({
    double? baseFontSize,
    double? lineHeight,
    double? maxLineWidth,
    double? paragraphSpacing,
  }) {
    return YggReadingTypography(
      baseFontSize: baseFontSize ?? this.baseFontSize,
      lineHeight: lineHeight ?? this.lineHeight,
      maxLineWidth: maxLineWidth ?? this.maxLineWidth,
      paragraphSpacing: paragraphSpacing ?? this.paragraphSpacing,
      minTextScale: minTextScale,
      maxTextScale: maxTextScale,
    );
  }
}

/// 主题风格预设：`gallery`（素白，默认）与 `paper`（暖纸，保留第二套）。
enum YggThemePreset { gallery, paper }

/// 解析持久化的主题风格键，缺省或未知值回退为 [YggThemePreset.gallery]。
YggThemePreset parseYggThemePreset(String? raw) =>
    raw == 'paper' ? YggThemePreset.paper : YggThemePreset.gallery;

/// Yggdrasill 双主题预设（素白 / 暖纸 · 明暗四色阶）语义化设计令牌（90 / 9 / 1 用色纪律）。
@immutable
class YggThemeTokens extends ThemeExtension<YggThemeTokens> {
  const YggThemeTokens({
    required this.preset,
    required this.canvas,
    required this.surface,
    required this.surfaceSubtle,
    required this.surfaceElevated,
    required this.tagBackground,
    required this.inkPrimary,
    required this.inkSecondary,
    required this.inkTertiary,
    required this.borderSubtle,
    required this.borderStrong,
    required this.accentPrimary,
    required this.accentPrimarySoft,
    required this.semanticSuccess,
    required this.semanticSuccessSoft,
    required this.semanticWarning,
    required this.semanticWarningSoft,
    required this.semanticError,
    required this.semanticErrorSoft,
    required this.semanticInfo,
    required this.semanticInfoSoft,
    required this.yamlKey,
    required this.yamlNumber,
    required this.mapLand,
    required this.mapWater,
    required this.mapBorder,
    required this.dotGrid,
    required this.terminalBackground,
    required this.scrim,
    required this.radiusXs,
    required this.radiusTag,
    required this.radiusSm,
    required this.radiusMd,
    required this.radiusLg,
    this.reading = const YggReadingTypography(),
    this.borderWidth = 1.0,
  });

  /// 素白亮色（Gallery Light，新默认）：单平面 `#FAFAF8` 发丝网格 + 纯炭墨主强调。
  static const YggThemeTokens galleryLight = YggThemeTokens(
    preset: YggThemePreset.gallery,
    canvas: Color(0xFFFAFAF8),
    surface: Color(0xFFFAFAF8),
    surfaceSubtle: Color(0xFFF3F2EE),
    surfaceElevated: Color(0xFFFAFAF8),
    tagBackground: Color(0x0E141413),
    inkPrimary: Color(0xFF141413),
    inkSecondary: Color(0xFF575651),
    inkTertiary: Color(0xFF8C8A83),
    borderSubtle: Color(0x17141413),
    borderStrong: Color(0x38141413),
    accentPrimary: Color(0xFF141413),
    accentPrimarySoft: Color(0x0F141413),
    semanticSuccess: Color(0xFF2F6A4F),
    semanticSuccessSoft: Color(0x172F6A4F),
    semanticWarning: Color(0xFF945D20),
    semanticWarningSoft: Color(0x14945D20),
    semanticError: Color(0xFFA13A34),
    semanticErrorSoft: Color(0x17A13A34),
    semanticInfo: Color(0xFF2B506E),
    semanticInfoSoft: Color(0x172B506E),
    yamlKey: Color(0xFF234866),
    yamlNumber: Color(0xFF386360),
    mapLand: Color(0xFFFAFAF8),
    mapWater: Color(0xFFD7E3EC),
    mapBorder: Color(0xFFCFD0C9),
    dotGrid: Color(0x1A141413),
    terminalBackground: Color(0xFFF6F5F1),
    scrim: Color(0x59141413),
    radiusXs: 3.0,
    radiusTag: 3.5,
    radiusSm: 4.0,
    radiusMd: 6.0,
    radiusLg: 6.0,
  );

  /// 素白暗色（Gallery Dark，新默认）：单平面 `#0D1117` 夜墨发丝网格 + 低亮度石板线。
  static const YggThemeTokens galleryDark = YggThemeTokens(
    preset: YggThemePreset.gallery,
    canvas: Color(0xFF0D1117),
    surface: Color(0xFF0D1117),
    surfaceSubtle: Color(0xFF131921),
    surfaceElevated: Color(0xFF0D1117),
    tagBackground: Color(0x16E6EDF3),
    inkPrimary: Color(0xFFE6EDF3),
    inkSecondary: Color(0xFF9198A1),
    inkTertiary: Color(0xFF6E7681),
    borderSubtle: Color(0xFF1E2631),
    borderStrong: Color(0x42E6EDF3),
    accentPrimary: Color(0xFFE6EDF3),
    accentPrimarySoft: Color(0x17E6EDF3),
    semanticSuccess: Color(0xFF76A989),
    semanticSuccessSoft: Color(0x2476A989),
    semanticWarning: Color(0xFFCFA05E),
    semanticWarningSoft: Color(0x1FCFA05E),
    semanticError: Color(0xFFDE7670),
    semanticErrorSoft: Color(0x24DE7670),
    semanticInfo: Color(0xFF8AB0CC),
    semanticInfoSoft: Color(0x248AB0CC),
    yamlKey: Color(0xFF93B8D4),
    yamlNumber: Color(0xFF86B5B1),
    mapLand: Color(0xFF131921),
    mapWater: Color(0xFF1C2D3D),
    mapBorder: Color(0xFF2B3645),
    dotGrid: Color(0x1CE6EDF3),
    terminalBackground: Color(0xFF0A0E13),
    scrim: Color(0x8F000000),
    radiusXs: 3.0,
    radiusTag: 3.5,
    radiusSm: 4.0,
    radiusMd: 6.0,
    radiusLg: 6.0,
  );

  /// 暖纸亮色（Paper Light）：暖米纸底色 + 纯炭墨主强调 + 低饱和克制语义色。
  static const YggThemeTokens paperLight = YggThemeTokens(
    preset: YggThemePreset.paper,
    canvas: Color(0xFFF7F4EE),
    surface: Color(0xFFFCFBF8),
    surfaceSubtle: Color(0xFFEFECE4),
    surfaceElevated: Color(0xFFF3EFE6),
    tagBackground: Color(0xFFEFECE4),
    inkPrimary: Color(0xFF22201D),
    inkSecondary: Color(0xFF6A655D),
    inkTertiary: Color(0xFF8F897F),
    borderSubtle: Color(0x1A22201D),
    borderStrong: Color(0x3322201D),
    accentPrimary: Color(0xFF22201D),
    accentPrimarySoft: Color(0x1422201D),
    semanticSuccess: Color(0xFF566E59),
    semanticSuccessSoft: Color(0x17566E59),
    semanticWarning: Color(0xFFA36A2B),
    semanticWarningSoft: Color(0x16A36A2B),
    semanticError: Color(0xFF9E3E37),
    semanticErrorSoft: Color(0x1E9E3E37),
    semanticInfo: Color(0xFF476278),
    semanticInfoSoft: Color(0x17476278),
    yamlKey: Color(0xFF8E5C38),
    yamlNumber: Color(0xFF476278),
    mapLand: Color(0xFFEAE3D2),
    mapWater: Color(0xFFC8D8E4),
    mapBorder: Color(0xFFD8D1C4),
    dotGrid: Color(0x2222201D),
    terminalBackground: Color(0xFFFAF7F0),
    scrim: Color(0x66000000),
    radiusXs: 4.0,
    radiusTag: 999.0,
    radiusSm: 6.0,
    radiusMd: 10.0,
    radiusLg: 14.0,
  );

  /// 深炭暗色（Charcoal Dark）：深炭暖黑底色 + 象牙白主强调 + 低饱和克制语义色。
  static const YggThemeTokens charcoalDark = YggThemeTokens(
    preset: YggThemePreset.paper,
    canvas: Color(0xFF171614),
    surface: Color(0xFF1F1E1B),
    surfaceSubtle: Color(0xFF282622),
    surfaceElevated: Color(0xFF2F2C27),
    tagBackground: Color(0xFF282622),
    inkPrimary: Color(0xFFEDEAE2),
    inkSecondary: Color(0xFF9C968B),
    inkTertiary: Color(0xFF767066),
    borderSubtle: Color(0xFF2B2925),
    borderStrong: Color(0x38EDEAE2),
    accentPrimary: Color(0xFFEDEAE2),
    accentPrimarySoft: Color(0x1FEDEAE2),
    semanticSuccess: Color(0xFF88A38B),
    semanticSuccessSoft: Color(0x2488A38B),
    semanticWarning: Color(0xFFCFA05E),
    semanticWarningSoft: Color(0x22CFA05E),
    semanticError: Color(0xFFD97A73),
    semanticErrorSoft: Color(0x30D97A73),
    semanticInfo: Color(0xFF8CA8BC),
    semanticInfoSoft: Color(0x248CA8BC),
    yamlKey: Color(0xFFC99D72),
    yamlNumber: Color(0xFF93AFC4),
    mapLand: Color(0xFF24221E),
    mapWater: Color(0xFF273847),
    mapBorder: Color(0xFF3A362F),
    dotGrid: Color(0x24EDEAE2),
    terminalBackground: Color(0xFF171614),
    scrim: Color(0x66000000),
    radiusXs: 4.0,
    radiusTag: 999.0,
    radiusSm: 6.0,
    radiusMd: 10.0,
    radiusLg: 14.0,
  );

  bool get isGallery => preset == YggThemePreset.gallery;

  final YggThemePreset preset;
  final Color canvas;
  final Color surface;
  final Color surfaceSubtle;
  final Color surfaceElevated;
  final Color tagBackground;
  final Color inkPrimary;
  final Color inkSecondary;
  final Color inkTertiary;
  final Color borderSubtle;
  final Color borderStrong;
  final Color accentPrimary;
  final Color accentPrimarySoft;
  final Color semanticSuccess;
  final Color semanticSuccessSoft;
  final Color semanticWarning;
  final Color semanticWarningSoft;
  final Color semanticError;
  final Color semanticErrorSoft;
  final Color semanticInfo;
  final Color semanticInfoSoft;
  final Color yamlKey;
  final Color yamlNumber;
  final Color mapLand;
  final Color mapWater;
  final Color mapBorder;
  final Color dotGrid;
  final Color terminalBackground;
  final Color scrim;
  final double radiusXs;
  final double radiusTag;
  final double radiusSm;
  final double radiusMd;
  final double radiusLg;
  final YggReadingTypography reading;
  final double borderWidth;

  @override
  YggThemeTokens copyWith({
    YggThemePreset? preset,
    Color? canvas,
    Color? surface,
    Color? surfaceSubtle,
    Color? surfaceElevated,
    Color? tagBackground,
    Color? inkPrimary,
    Color? inkSecondary,
    Color? inkTertiary,
    Color? borderSubtle,
    Color? borderStrong,
    Color? accentPrimary,
    Color? accentPrimarySoft,
    Color? semanticSuccess,
    Color? semanticSuccessSoft,
    Color? semanticWarning,
    Color? semanticWarningSoft,
    Color? semanticError,
    Color? semanticErrorSoft,
    Color? semanticInfo,
    Color? semanticInfoSoft,
    Color? yamlKey,
    Color? yamlNumber,
    Color? mapLand,
    Color? mapWater,
    Color? mapBorder,
    Color? dotGrid,
    Color? terminalBackground,
    Color? scrim,
    double? radiusXs,
    double? radiusTag,
    double? radiusSm,
    double? radiusMd,
    double? radiusLg,
    YggReadingTypography? reading,
    double? borderWidth,
  }) {
    return YggThemeTokens(
      preset: preset ?? this.preset,
      canvas: canvas ?? this.canvas,
      surface: surface ?? this.surface,
      surfaceSubtle: surfaceSubtle ?? this.surfaceSubtle,
      surfaceElevated: surfaceElevated ?? this.surfaceElevated,
      tagBackground: tagBackground ?? this.tagBackground,
      inkPrimary: inkPrimary ?? this.inkPrimary,
      inkSecondary: inkSecondary ?? this.inkSecondary,
      inkTertiary: inkTertiary ?? this.inkTertiary,
      borderSubtle: borderSubtle ?? this.borderSubtle,
      borderStrong: borderStrong ?? this.borderStrong,
      accentPrimary: accentPrimary ?? this.accentPrimary,
      accentPrimarySoft: accentPrimarySoft ?? this.accentPrimarySoft,
      semanticSuccess: semanticSuccess ?? this.semanticSuccess,
      semanticSuccessSoft: semanticSuccessSoft ?? this.semanticSuccessSoft,
      semanticWarning: semanticWarning ?? this.semanticWarning,
      semanticWarningSoft: semanticWarningSoft ?? this.semanticWarningSoft,
      semanticError: semanticError ?? this.semanticError,
      semanticErrorSoft: semanticErrorSoft ?? this.semanticErrorSoft,
      semanticInfo: semanticInfo ?? this.semanticInfo,
      semanticInfoSoft: semanticInfoSoft ?? this.semanticInfoSoft,
      yamlKey: yamlKey ?? this.yamlKey,
      yamlNumber: yamlNumber ?? this.yamlNumber,
      mapLand: mapLand ?? this.mapLand,
      mapWater: mapWater ?? this.mapWater,
      mapBorder: mapBorder ?? this.mapBorder,
      dotGrid: dotGrid ?? this.dotGrid,
      terminalBackground: terminalBackground ?? this.terminalBackground,
      scrim: scrim ?? this.scrim,
      radiusXs: radiusXs ?? this.radiusXs,
      radiusTag: radiusTag ?? this.radiusTag,
      radiusSm: radiusSm ?? this.radiusSm,
      radiusMd: radiusMd ?? this.radiusMd,
      radiusLg: radiusLg ?? this.radiusLg,
      reading: reading ?? this.reading,
      borderWidth: borderWidth ?? this.borderWidth,
    );
  }

  @override
  YggThemeTokens lerp(covariant ThemeExtension<YggThemeTokens>? other, double t) {
    if (other is! YggThemeTokens) return this;
    return YggThemeTokens(
      preset: t < 0.5 ? preset : other.preset,
      canvas: Color.lerp(canvas, other.canvas, t) ?? canvas,
      surface: Color.lerp(surface, other.surface, t) ?? surface,
      surfaceSubtle:
          Color.lerp(surfaceSubtle, other.surfaceSubtle, t) ?? surfaceSubtle,
      surfaceElevated:
          Color.lerp(surfaceElevated, other.surfaceElevated, t) ??
          surfaceElevated,
      tagBackground:
          Color.lerp(tagBackground, other.tagBackground, t) ?? tagBackground,
      inkPrimary: Color.lerp(inkPrimary, other.inkPrimary, t) ?? inkPrimary,
      inkSecondary:
          Color.lerp(inkSecondary, other.inkSecondary, t) ?? inkSecondary,
      inkTertiary: Color.lerp(inkTertiary, other.inkTertiary, t) ?? inkTertiary,
      borderSubtle:
          Color.lerp(borderSubtle, other.borderSubtle, t) ?? borderSubtle,
      borderStrong:
          Color.lerp(borderStrong, other.borderStrong, t) ?? borderStrong,
      accentPrimary:
          Color.lerp(accentPrimary, other.accentPrimary, t) ?? accentPrimary,
      accentPrimarySoft:
          Color.lerp(accentPrimarySoft, other.accentPrimarySoft, t) ??
          accentPrimarySoft,
      semanticSuccess:
          Color.lerp(semanticSuccess, other.semanticSuccess, t) ??
          semanticSuccess,
      semanticSuccessSoft:
          Color.lerp(semanticSuccessSoft, other.semanticSuccessSoft, t) ??
          semanticSuccessSoft,
      semanticWarning:
          Color.lerp(semanticWarning, other.semanticWarning, t) ??
          semanticWarning,
      semanticWarningSoft:
          Color.lerp(semanticWarningSoft, other.semanticWarningSoft, t) ??
          semanticWarningSoft,
      semanticError:
          Color.lerp(semanticError, other.semanticError, t) ?? semanticError,
      semanticErrorSoft:
          Color.lerp(semanticErrorSoft, other.semanticErrorSoft, t) ??
          semanticErrorSoft,
      semanticInfo:
          Color.lerp(semanticInfo, other.semanticInfo, t) ?? semanticInfo,
      semanticInfoSoft:
          Color.lerp(semanticInfoSoft, other.semanticInfoSoft, t) ??
          semanticInfoSoft,
      yamlKey: Color.lerp(yamlKey, other.yamlKey, t) ?? yamlKey,
      yamlNumber: Color.lerp(yamlNumber, other.yamlNumber, t) ?? yamlNumber,
      mapLand: Color.lerp(mapLand, other.mapLand, t) ?? mapLand,
      mapWater: Color.lerp(mapWater, other.mapWater, t) ?? mapWater,
      mapBorder: Color.lerp(mapBorder, other.mapBorder, t) ?? mapBorder,
      dotGrid: Color.lerp(dotGrid, other.dotGrid, t) ?? dotGrid,
      terminalBackground:
          Color.lerp(terminalBackground, other.terminalBackground, t) ??
          terminalBackground,
      scrim: Color.lerp(scrim, other.scrim, t) ?? scrim,
      radiusXs: lerpDouble(radiusXs, other.radiusXs, t) ?? radiusXs,
      radiusTag: lerpDouble(radiusTag, other.radiusTag, t) ?? radiusTag,
      radiusSm: lerpDouble(radiusSm, other.radiusSm, t) ?? radiusSm,
      radiusMd: lerpDouble(radiusMd, other.radiusMd, t) ?? radiusMd,
      radiusLg: lerpDouble(radiusLg, other.radiusLg, t) ?? radiusLg,
      reading: t < 0.5 ? reading : other.reading,
      borderWidth: lerpDouble(borderWidth, other.borderWidth, t) ?? borderWidth,
    );
  }
}

/// Windows UI 无衬线中文回退链（英数走 Segoe UI，中文走 Microsoft YaHei UI 对齐基线，避免回退 SimSun）。
const List<String> kYggUiFontFallbackWindows = <String>[
  'Microsoft YaHei UI',
  'Microsoft YaHei',
  'Noto Sans CJK SC',
  'sans-serif',
];

/// macOS / iOS UI 中文回退链（主字体保持原生 SF Pro）。
const List<String> kYggUiFontFallbackApple = <String>[
  'PingFang SC',
  'Hiragino Sans GB',
  'Noto Sans CJK SC',
  'sans-serif',
];

/// 锁定 OpenType `locl` 简体中文字形变体的 Locale。
const Locale kYggSimplifiedChineseLocale = Locale('zh', 'CN');

/// Linux / Android 及其他平台 UI 中文回退链。
const List<String> kYggUiFontFallbackOther = <String>[
  'Noto Sans CJK SC',
  'Source Han Sans SC',
  'Noto Sans SC',
  'WenQuanYi Micro Hei',
  'WenQuanYi Zen Hei',
  'Droid Sans Fallback',
  'PingFang SC',
  'Hiragino Sans GB',
  'Microsoft YaHei UI',
  'Microsoft YaHei',
  'MiSans',
  'DengXian',
  'SimHei',
  'sans-serif',
];

/// Windows 等宽字体回退链（主字体 Cascadia Mono，依次回退 Consolas 与微软雅黑 UI）。
const List<String> kYggMonoFontFallbackWindows = <String>[
  'Consolas',
  'Microsoft YaHei UI',
  'Microsoft YaHei',
  'Noto Sans CJK SC',
  'monospace',
  'sans-serif',
];

/// macOS / iOS 等宽字体回退链（主字体 SF Mono，依次回退 Menlo 与苹方）。
const List<String> kYggMonoFontFallbackApple = <String>[
  'Menlo',
  'PingFang SC',
  'Hiragino Sans GB',
  'Noto Sans CJK SC',
  'monospace',
  'sans-serif',
];

/// Linux / Android 及其他平台等宽字体回退链。
const List<String> kYggMonoFontFallbackOther = <String>[
  'DejaVu Sans Mono',
  'Liberation Mono',
  'Noto Sans Mono',
  'Roboto Mono',
  'Droid Sans Mono',
  'Noto Sans Mono CJK SC',
  'Source Han Mono SC',
  'Sarasa Mono SC',
  'WenQuanYi Micro Hei Mono',
  'Noto Sans CJK SC',
  'Source Han Sans SC',
  'Noto Sans SC',
  'WenQuanYi Micro Hei',
  'WenQuanYi Zen Hei',
  'Droid Sans Fallback',
  'PingFang SC',
  'Hiragino Sans GB',
  'Microsoft YaHei UI',
  'Microsoft YaHei',
  'MiSans',
  'DengXian',
  'SimHei',
  'sans-serif',
];

/// 兼容保留的通用等宽字体跨平台回退链（确保中英混排代码、路径、日期与终端零缺字）。
const List<String> kYggMonoFontFallback = <String>[
  'Cascadia Mono',
  'SF Mono',
  'Consolas',
  'Menlo',
  'DejaVu Sans Mono',
  'Liberation Mono',
  'Noto Sans Mono',
  'Source Han Mono SC',
  'Sarasa Mono SC',
  'Microsoft YaHei UI',
  'Microsoft YaHei',
  'PingFang SC',
  'Hiragino Sans GB',
  'Noto Sans Mono CJK SC',
  'Noto Sans CJK SC',
  'Noto Sans SC',
  'WenQuanYi Micro Hei',
  'WenQuanYi Zen Hei',
  'MiSans',
  'monospace',
  'sans-serif',
];

/// 按目标平台解析 UI 主字体（Windows 显式使用 Segoe UI，macOS / iOS 与其他平台保持系统默认）。
String? yggUiFontFamily({TargetPlatform? platform}) {
  final resolved = platform ?? defaultTargetPlatform;
  return switch (resolved) {
    TargetPlatform.windows => 'Segoe UI',
    TargetPlatform.macOS || TargetPlatform.iOS => null,
    _ => null,
  };
}

/// 按目标平台解析 UI 字体回退链。
List<String> yggUiFontFallback({TargetPlatform? platform}) {
  final resolved = platform ?? defaultTargetPlatform;
  return switch (resolved) {
    TargetPlatform.windows => kYggUiFontFallbackWindows,
    TargetPlatform.macOS || TargetPlatform.iOS => kYggUiFontFallbackApple,
    _ => kYggUiFontFallbackOther,
  };
}

/// 按目标平台解析等宽主字体。
String yggMonoFontFamily({TargetPlatform? platform}) {
  final resolved = platform ?? defaultTargetPlatform;
  return switch (resolved) {
    TargetPlatform.windows => 'Cascadia Mono',
    TargetPlatform.macOS || TargetPlatform.iOS => 'SF Mono',
    TargetPlatform.android => 'Roboto Mono',
    _ => 'DejaVu Sans Mono',
  };
}

/// 按目标平台解析等宽字体回退链。
List<String> yggMonoFontFallback({TargetPlatform? platform}) {
  final resolved = platform ?? defaultTargetPlatform;
  return switch (resolved) {
    TargetPlatform.windows => kYggMonoFontFallbackWindows,
    TargetPlatform.macOS || TargetPlatform.iOS => kYggMonoFontFallbackApple,
    _ => kYggMonoFontFallbackOther,
  };
}

/// 构造跨平台等宽文本样式（可基于已有 [base] 合并，或独立创建）。
TextStyle yggMonoTextStyle({
  TextStyle? base,
  double? fontSize,
  double? height,
  FontWeight? fontWeight,
  Color? color,
  double? letterSpacing,
  Locale? locale,
  TargetPlatform? platform,
}) {
  final family = yggMonoFontFamily(platform: platform);
  final fallback = yggMonoFontFallback(platform: platform);
  if (base != null) {
    return base.copyWith(
      locale: locale ?? base.locale ?? kYggSimplifiedChineseLocale,
      fontFamily: family,
      fontFamilyFallback: fallback,
      fontSize: fontSize,
      height: height,
      fontWeight: fontWeight,
      color: color,
      letterSpacing: letterSpacing,
    );
  }
  return TextStyle(
    locale: locale ?? kYggSimplifiedChineseLocale,
    fontFamily: family,
    fontFamilyFallback: fallback,
    fontSize: fontSize,
    height: height,
    fontWeight: fontWeight,
    color: color,
    letterSpacing: letterSpacing,
  );
}

extension YggThemeContextX on BuildContext {
  YggThemeTokens get yggTokens {
    final ext = Theme.of(this).extension<YggThemeTokens>();
    if (ext != null) return ext;
    return Theme.of(this).brightness == Brightness.dark
        ? YggThemeTokens.galleryDark
        : YggThemeTokens.galleryLight;
  }
}
