import 'dart:ui' show lerpDouble;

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

  TextStyle bodyStyle(Color color, {double scale = 1.0}) {
    final clamped = scale.clamp(minTextScale, maxTextScale);
    return TextStyle(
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

/// Yggdrasill「温润编辑部 / 现代书卷风」显式语义化设计令牌。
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
    required this.accentForest,
    required this.accentForestSoft,
    required this.accentAmber,
    required this.accentAmberSoft,
    required this.semanticSuccess,
    required this.semanticWarning,
    required this.semanticError,
    required this.semanticInfo,
    this.reading = const YggReadingTypography(),
    this.borderWidth = 1.0,
  });

  /// 暖纸亮色（Paper Light）：暖米纸底色、深墨炭主字色、低饱和深林绿与暖琥珀金点缀。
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
    accentForest: Color(0xFF2F5D4B),
    accentForestSoft: Color(0x142F5D4B),
    accentAmber: Color(0xFFB07B32),
    accentAmberSoft: Color(0x18B07B32),
    semanticSuccess: Color(0xFF2E664C),
    semanticWarning: Color(0xFFA66D24),
    semanticError: Color(0xFF9E3E37),
    semanticInfo: Color(0xFF3B5F7A),
  );

  /// 深炭暗色（Charcoal Dark）：温润石墨炭黑底色、柔和米白主字色、苔藓绿与琥珀金点缀。
  static const YggThemeTokens charcoalDark = YggThemeTokens(
    canvas: Color(0xFF171614),
    surface: Color(0xFF1F1E1B),
    surfaceSubtle: Color(0xFF282622),
    surfaceElevated: Color(0xFF2F2C27),
    inkPrimary: Color(0xFFEDEAE2),
    inkSecondary: Color(0xFF9C968B),
    inkTertiary: Color(0xFF767066),
    borderSubtle: Color(0x1FEDEAE2),
    borderStrong: Color(0x38EDEAE2),
    accentForest: Color(0xFF6EA48C),
    accentForestSoft: Color(0x226EA48C),
    accentAmber: Color(0xFFD6A45A),
    accentAmberSoft: Color(0x24D6A45A),
    semanticSuccess: Color(0xFF6AA889),
    semanticWarning: Color(0xFFD69F54),
    semanticError: Color(0xFFD97A73),
    semanticInfo: Color(0xFF7FA7C4),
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
  final Color accentForest;
  final Color accentForestSoft;
  final Color accentAmber;
  final Color accentAmberSoft;
  final Color semanticSuccess;
  final Color semanticWarning;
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
    Color? accentForest,
    Color? accentForestSoft,
    Color? accentAmber,
    Color? accentAmberSoft,
    Color? semanticSuccess,
    Color? semanticWarning,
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
      accentForest: accentForest ?? this.accentForest,
      accentForestSoft: accentForestSoft ?? this.accentForestSoft,
      accentAmber: accentAmber ?? this.accentAmber,
      accentAmberSoft: accentAmberSoft ?? this.accentAmberSoft,
      semanticSuccess: semanticSuccess ?? this.semanticSuccess,
      semanticWarning: semanticWarning ?? this.semanticWarning,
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
      accentForest:
          Color.lerp(accentForest, other.accentForest, t) ?? accentForest,
      accentForestSoft:
          Color.lerp(accentForestSoft, other.accentForestSoft, t) ??
          accentForestSoft,
      accentAmber: Color.lerp(accentAmber, other.accentAmber, t) ?? accentAmber,
      accentAmberSoft:
          Color.lerp(accentAmberSoft, other.accentAmberSoft, t) ??
          accentAmberSoft,
      semanticSuccess:
          Color.lerp(semanticSuccess, other.semanticSuccess, t) ??
          semanticSuccess,
      semanticWarning:
          Color.lerp(semanticWarning, other.semanticWarning, t) ??
          semanticWarning,
      semanticError:
          Color.lerp(semanticError, other.semanticError, t) ?? semanticError,
      semanticInfo:
          Color.lerp(semanticInfo, other.semanticInfo, t) ?? semanticInfo,
      reading: t < 0.5 ? reading : other.reading,
      borderWidth: lerpDouble(borderWidth, other.borderWidth, t) ?? borderWidth,
    );
  }
}

/// 等宽字体跨平台回退链（确保中英混排代码、路径、日期与终端零缺字）。
const List<String> kYggMonoFontFallback = <String>[
  'SF Mono',
  'Consolas',
  'PingFang SC',
  'Hiragino Sans GB',
  'Microsoft YaHei',
  'Noto Sans CJK SC',
  'YggSans',
  'monospace',
  'sans-serif',
];

extension YggThemeContextX on BuildContext {
  YggThemeTokens get yggTokens {
    final ext = Theme.of(this).extension<YggThemeTokens>();
    if (ext != null) return ext;
    return Theme.of(this).brightness == Brightness.dark
        ? YggThemeTokens.charcoalDark
        : YggThemeTokens.paperLight;
  }
}
