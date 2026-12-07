import 'package:flutter/material.dart';

import 'ygg_tokens.dart';

/// 构建「温润编辑部 / 现代书卷风」明暗双主题。
/// 显式装配 ColorScheme 与组件皮肤，彻底关闭默认 Material 3 紫灰底色与厚重阴影。
abstract final class YggTheme {
  static ThemeData light({YggReadingTypography? reading}) => _build(
    Brightness.light,
    reading != null
        ? YggThemeTokens.paperLight.copyWith(reading: reading)
        : YggThemeTokens.paperLight,
  );

  static ThemeData dark({YggReadingTypography? reading}) => _build(
    Brightness.dark,
    reading != null
        ? YggThemeTokens.charcoalDark.copyWith(reading: reading)
        : YggThemeTokens.charcoalDark,
  );

  static ThemeData _build(Brightness brightness, YggThemeTokens tokens) {
    final isDark = brightness == Brightness.dark;
    final onPrimary = isDark ? const Color(0xFF121815) : const Color(0xFFFCFBF8);
    final onSecondary = isDark ? const Color(0xFF1A150D) : const Color(0xFFFCFBF8);

    final colorScheme = ColorScheme(
      brightness: brightness,
      primary: tokens.accentForest,
      onPrimary: onPrimary,
      primaryContainer: tokens.accentForestSoft,
      onPrimaryContainer: tokens.accentForest,
      secondary: tokens.accentAmber,
      onSecondary: onSecondary,
      secondaryContainer: tokens.accentAmberSoft,
      onSecondaryContainer: tokens.accentAmber,
      tertiary: tokens.semanticInfo,
      onTertiary: onPrimary,
      error: tokens.semanticError,
      onError: onPrimary,
      surface: tokens.surface,
      onSurface: tokens.inkPrimary,
      surfaceContainerLowest: tokens.surface,
      surfaceContainerLow: tokens.canvas,
      surfaceContainer: tokens.surfaceElevated,
      surfaceContainerHigh: tokens.surfaceSubtle,
      surfaceContainerHighest: tokens.surfaceSubtle,
      onSurfaceVariant: tokens.inkSecondary,
      outline: tokens.borderStrong,
      outlineVariant: tokens.borderSubtle,
      shadow: Colors.transparent,
      scrim: const Color(0x66000000),
      inverseSurface: isDark
          ? YggThemeTokens.paperLight.surface
          : YggThemeTokens.charcoalDark.surface,
      onInverseSurface: isDark
          ? YggThemeTokens.paperLight.inkPrimary
          : YggThemeTokens.charcoalDark.inkPrimary,
      inversePrimary: isDark
          ? YggThemeTokens.paperLight.accentForest
          : YggThemeTokens.charcoalDark.accentForest,
      surfaceTint: Colors.transparent,
    );

    final baseTextTheme = ThemeData(brightness: brightness).textTheme;
    final textTheme = baseTextTheme.copyWith(
      headlineMedium: TextStyle(
        fontSize: 24,
        fontWeight: FontWeight.w600,
        height: 1.3,
        letterSpacing: -0.2,
        color: tokens.inkPrimary,
      ),
      titleLarge: TextStyle(
        fontSize: 18,
        fontWeight: FontWeight.w600,
        height: 1.35,
        color: tokens.inkPrimary,
      ),
      titleMedium: TextStyle(
        fontSize: 15,
        fontWeight: FontWeight.w600,
        height: 1.4,
        color: tokens.inkPrimary,
      ),
      bodyLarge: tokens.reading.bodyStyle(tokens.inkPrimary),
      bodyMedium: TextStyle(
        fontSize: 14,
        height: 1.6,
        color: tokens.inkPrimary,
      ),
      bodySmall: TextStyle(
        fontSize: 12.5,
        height: 1.5,
        color: tokens.inkSecondary,
      ),
      labelLarge: TextStyle(
        fontSize: 13.5,
        fontWeight: FontWeight.w600,
        letterSpacing: 0.2,
        color: tokens.inkPrimary,
      ),
      labelMedium: TextStyle(
        fontSize: 12,
        fontWeight: FontWeight.w500,
        color: tokens.inkSecondary,
      ),
      labelSmall: TextStyle(
        fontSize: 11,
        fontWeight: FontWeight.w500,
        letterSpacing: 0.3,
        color: tokens.inkTertiary,
      ),
    );

    return ThemeData(
      useMaterial3: true,
      brightness: brightness,
      colorScheme: colorScheme,
      scaffoldBackgroundColor: tokens.canvas,
      canvasColor: tokens.canvas,
      cardColor: tokens.surface,
      dividerColor: tokens.borderSubtle,
      shadowColor: Colors.transparent,
      textTheme: textTheme,
      extensions: <ThemeExtension<dynamic>>[tokens],
      appBarTheme: AppBarTheme(
        backgroundColor: tokens.canvas,
        foregroundColor: tokens.inkPrimary,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
        titleTextStyle: textTheme.titleLarge,
        shape: Border(
          bottom: BorderSide(color: tokens.borderSubtle, width: tokens.borderWidth),
        ),
      ),
      cardTheme: CardThemeData(
        color: tokens.surface,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(YggRadii.lg),
          side: BorderSide(color: tokens.borderSubtle, width: tokens.borderWidth),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: tokens.accentForest,
          foregroundColor: onPrimary,
          elevation: 0,
          shadowColor: Colors.transparent,
          padding: const EdgeInsets.symmetric(
            horizontal: YggSpacing.md + 4,
            vertical: 12,
          ),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(YggRadii.md),
          ),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: tokens.inkPrimary,
          backgroundColor: tokens.surface,
          elevation: 0,
          padding: const EdgeInsets.symmetric(
            horizontal: YggSpacing.md,
            vertical: 10,
          ),
          side: BorderSide(color: tokens.borderStrong, width: tokens.borderWidth),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(YggRadii.md),
          ),
        ),
      ),
      dividerTheme: DividerThemeData(
        color: tokens.borderSubtle,
        thickness: tokens.borderWidth,
        space: tokens.borderWidth,
      ),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        elevation: 0,
        backgroundColor: isDark
            ? const Color(0xFF2A2824)
            : const Color(0xFF262420),
        contentTextStyle: TextStyle(
          fontFamily: baseTextTheme.bodyMedium?.fontFamily ?? 'Roboto',
          fontSize: 13,
          height: 1.45,
          color: isDark ? const Color(0xFFEDEAE2) : const Color(0xFFFCFBF8),
          fontFamilyFallback: const <String>[
            'PingFang SC',
            'Hiragino Sans GB',
            'Microsoft YaHei',
            'Noto Sans CJK SC',
            'YggSans',
            'sans-serif',
          ],
        ),
        actionTextColor: isDark
            ? tokens.accentAmber
            : YggThemeTokens.charcoalDark.accentAmber,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(YggRadii.md),
          side: BorderSide(
            color: isDark ? tokens.borderStrong : const Color(0x33FCFBF8),
            width: tokens.borderWidth,
          ),
        ),
      ),
    );
  }
}
