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
  static const double xxl = 48;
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

/// Yggdrasill「暖纸亮 / 深炭暗 · 纯墨白无彩色」显式语义化设计令牌（90 / 9 / 1 用色纪律）。
@immutable
class YggThemeTokens extends ThemeExtension<YggThemeTokens> {
  const YggThemeTokens({
    required this.canvas,
    required this.surface,
    required this.surfaceSubtle,
    required this.surfaceElevated,
    required this.inkPrimary,
    required this.inkSecondary,
    required this.inkTertiary,
    required this.borderSubtle,
    required this.borderStrong,
    required this.accentPrimary,
    required this.accentPrimarySoft,
    required this.semanticSuccess,
    required this.semanticWarning,
    required this.semanticWarningSoft,
    required this.semanticError,
    required this.semanticInfo,
    this.reading = const YggReadingTypography(),
    this.borderWidth = 1.0,
  });

  /// 暖纸亮色（Paper Light）：暖米纸底色 + 纯炭墨主强调 + 低饱和克制语义色。
  static const YggThemeTokens paperLight = YggThemeTokens(
    canvas: Color(0xFFF7F4EE),
    surface: Color(0xFFFCFBF8),
    surfaceSubtle: Color(0xFFEFECE4),
    surfaceElevated: Color(0xFFF3EFE6),
    inkPrimary: Color(0xFF22201D),
    inkSecondary: Color(0xFF6A655D),
    inkTertiary: Color(0xFF8F897F),
    borderSubtle: Color(0x1A22201D),
    borderStrong: Color(0x3322201D),
    accentPrimary: Color(0xFF22201D),
    accentPrimarySoft: Color(0x1422201D),
    semanticSuccess: Color(0xFF566E59),
    semanticWarning: Color(0xFFA36A2B),
    semanticWarningSoft: Color(0x16A36A2B),
    semanticError: Color(0xFF9E3E37),
    semanticInfo: Color(0xFF476278),
  );

  /// 深炭暗色（Charcoal Dark）：深炭暖黑底色 + 象牙白主强调 + 低饱和克制语义色。
  static const YggThemeTokens charcoalDark = YggThemeTokens(
    canvas: Color(0xFF171614),
    surface: Color(0xFF1F1E1B),
    surfaceSubtle: Color(0xFF282622),
    surfaceElevated: Color(0xFF2F2C27),
    inkPrimary: Color(0xFFEDEAE2),
    inkSecondary: Color(0xFF9C968B),
    inkTertiary: Color(0xFF767066),
    borderSubtle: Color(0xFF2B2925),
    borderStrong: Color(0x38EDEAE2),
    accentPrimary: Color(0xFFEDEAE2),
    accentPrimarySoft: Color(0x1FEDEAE2),
    semanticSuccess: Color(0xFF88A38B),
    semanticWarning: Color(0xFFCFA05E),
    semanticWarningSoft: Color(0x22CFA05E),
    semanticError: Color(0xFFD97A73),
    semanticInfo: Color(0xFF8CA8BC),
  );

  final Color canvas;
  final Color surface;
  final Color surfaceSubtle;
  final Color surfaceElevated;
  final Color inkPrimary;
  final Color inkSecondary;
  final Color inkTertiary;
  final Color borderSubtle;
  final Color borderStrong;
  final Color accentPrimary;
  final Color accentPrimarySoft;
  final Color semanticSuccess;
  final Color semanticWarning;
  final Color semanticWarningSoft;
  final Color semanticError;
  final Color semanticInfo;
  final YggReadingTypography reading;
  final double borderWidth;

  @override
  YggThemeTokens copyWith({
    Color? canvas,
    Color? surface,
    Color? surfaceSubtle,
    Color? surfaceElevated,
    Color? inkPrimary,
    Color? inkSecondary,
    Color? inkTertiary,
    Color? borderSubtle,
    Color? borderStrong,
    Color? accentPrimary,
    Color? accentPrimarySoft,
    Color? semanticSuccess,
    Color? semanticWarning,
    Color? semanticWarningSoft,
    Color? semanticError,
    Color? semanticInfo,
    YggReadingTypography? reading,
    double? borderWidth,
  }) {
    return YggThemeTokens(
      canvas: canvas ?? this.canvas,
      surface: surface ?? this.surface,
      surfaceSubtle: surfaceSubtle ?? this.surfaceSubtle,
      surfaceElevated: surfaceElevated ?? this.surfaceElevated,
      inkPrimary: inkPrimary ?? this.inkPrimary,
      inkSecondary: inkSecondary ?? this.inkSecondary,
      inkTertiary: inkTertiary ?? this.inkTertiary,
      borderSubtle: borderSubtle ?? this.borderSubtle,
      borderStrong: borderStrong ?? this.borderStrong,
      accentPrimary: accentPrimary ?? this.accentPrimary,
      accentPrimarySoft: accentPrimarySoft ?? this.accentPrimarySoft,
      semanticSuccess: semanticSuccess ?? this.semanticSuccess,
      semanticWarning: semanticWarning ?? this.semanticWarning,
      semanticWarningSoft: semanticWarningSoft ?? this.semanticWarningSoft,
      semanticError: semanticError ?? this.semanticError,
      semanticInfo: semanticInfo ?? this.semanticInfo,
      reading: reading ?? this.reading,
      borderWidth: borderWidth ?? this.borderWidth,
    );
  }

  @override
  YggThemeTokens lerp(covariant ThemeExtension<YggThemeTokens>? other, double t) {
    if (other is! YggThemeTokens) return this;
    return YggThemeTokens(
      canvas: Color.lerp(canvas, other.canvas, t) ?? canvas,
      surface: Color.lerp(surface, other.surface, t) ?? surface,
      surfaceSubtle:
          Color.lerp(surfaceSubtle, other.surfaceSubtle, t) ?? surfaceSubtle,
      surfaceElevated:
          Color.lerp(surfaceElevated, other.surfaceElevated, t) ??
          surfaceElevated,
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
      semanticWarning:
          Color.lerp(semanticWarning, other.semanticWarning, t) ??
          semanticWarning,
      semanticWarningSoft:
          Color.lerp(semanticWarningSoft, other.semanticWarningSoft, t) ??
          semanticWarningSoft,
      semanticError:
          Color.lerp(semanticError, other.semanticError, t) ?? semanticError,
      semanticInfo:
          Color.lerp(semanticInfo, other.semanticInfo, t) ?? semanticInfo,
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

/// Linux / Android 及其他平台 UI 中文回退链。
const List<String> kYggUiFontFallbackOther = <String>[
  'Noto Sans CJK SC',
  'Source Han Sans SC',
  'WenQuanYi Micro Hei',
  'PingFang SC',
  'Microsoft YaHei UI',
  'Microsoft YaHei',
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
  'Noto Sans Mono CJK SC',
  'DejaVu Sans Mono',
  'Liberation Mono',
  'Noto Sans CJK SC',
  'Source Han Sans SC',
  'sans-serif',
];

/// 兼容保留的通用等宽字体跨平台回退链（确保中英混排代码、路径、日期与终端零缺字）。
const List<String> kYggMonoFontFallback = <String>[
  'Cascadia Mono',
  'SF Mono',
  'Consolas',
  'Menlo',
  'Microsoft YaHei UI',
  'Microsoft YaHei',
  'PingFang SC',
  'Hiragino Sans GB',
  'Noto Sans Mono CJK SC',
  'Noto Sans CJK SC',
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
    _ => 'monospace',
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
  TargetPlatform? platform,
}) {
  final family = yggMonoFontFamily(platform: platform);
  final fallback = yggMonoFontFallback(platform: platform);
  if (base != null) {
    return base.copyWith(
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
        ? YggThemeTokens.charcoalDark
        : YggThemeTokens.paperLight;
  }
}
