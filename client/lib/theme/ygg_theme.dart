import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import 'ygg_tokens.dart';

/// 构建「素白（默认）/ 暖纸」明暗双预设主题。
/// 显式装配 ColorScheme 与子主题皮肤，关闭默认 Material 3 紫灰底色与厚重阴影。
abstract final class YggTheme {
  static ThemeData light({
    YggThemePreset preset = YggThemePreset.gallery,
    YggReadingTypography? reading,
    TargetPlatform? platform,
  }) {
    final base = preset == YggThemePreset.paper
        ? YggThemeTokens.paperLight
        : YggThemeTokens.galleryLight;
    return _build(
      Brightness.light,
      reading != null ? base.copyWith(reading: reading) : base,
      platform: platform,
    );
  }

  static ThemeData dark({
    YggThemePreset preset = YggThemePreset.gallery,
    YggReadingTypography? reading,
    TargetPlatform? platform,
  }) {
    final base = preset == YggThemePreset.paper
        ? YggThemeTokens.charcoalDark
        : YggThemeTokens.galleryDark;
    return _build(
      Brightness.dark,
      reading != null ? base.copyWith(reading: reading) : base,
      platform: platform,
    );
  }

  static ThemeData _build(
    Brightness brightness,
    YggThemeTokens tokens, {
    TargetPlatform? platform,
  }) {
    final resolvedPlatform = platform ?? defaultTargetPlatform;
    final uiFontFamily = yggUiFontFamily(platform: resolvedPlatform);
    final uiFontFallback = yggUiFontFallback(platform: resolvedPlatform);
    final isDark = brightness == Brightness.dark;
    final onPrimary = tokens.isGallery
        ? tokens.canvas
        : (isDark ? const Color(0xFF171614) : const Color(0xFFFCFBF8));
    final inverseTokens = tokens.isGallery
        ? (isDark ? YggThemeTokens.galleryLight : YggThemeTokens.galleryDark)
        : (isDark ? YggThemeTokens.paperLight : YggThemeTokens.charcoalDark);

    final colorScheme = ColorScheme(
      brightness: brightness,
      primary: tokens.accentPrimary,
      onPrimary: onPrimary,
      primaryContainer: tokens.accentPrimarySoft,
      onPrimaryContainer: tokens.accentPrimary,
      secondary: tokens.inkSecondary,
      onSecondary: onPrimary,
      secondaryContainer: tokens.surfaceSubtle,
      onSecondaryContainer: tokens.inkPrimary,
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
      scrim: tokens.scrim,
      inverseSurface: inverseTokens.surface,
      onInverseSurface: inverseTokens.inkPrimary,
      inversePrimary: inverseTokens.accentPrimary,
      surfaceTint: Colors.transparent,
    );

    final baseTextTheme = ThemeData(
      brightness: brightness,
      platform: resolvedPlatform,
    ).textTheme;
    final textTheme = baseTextTheme.copyWith(
      headlineMedium: TextStyle(
        locale: kYggSimplifiedChineseLocale,
        fontFamily: uiFontFamily,
        fontFamilyFallback: uiFontFallback,
        fontSize: 24,
        fontWeight: FontWeight.w600,
        height: 1.3,
        letterSpacing: -0.2,
        color: tokens.inkPrimary,
      ),
      titleLarge: TextStyle(
        locale: kYggSimplifiedChineseLocale,
        fontFamily: uiFontFamily,
        fontFamilyFallback: uiFontFallback,
        fontSize: 18,
        fontWeight: FontWeight.w600,
        height: 1.35,
        color: tokens.inkPrimary,
      ),
      titleMedium: TextStyle(
        locale: kYggSimplifiedChineseLocale,
        fontFamily: uiFontFamily,
        fontFamilyFallback: uiFontFallback,
        fontSize: 15,
        fontWeight: FontWeight.w600,
        height: 1.4,
        color: tokens.inkPrimary,
      ),
      bodyLarge: tokens.reading.bodyStyle(
        tokens.inkPrimary,
        platform: resolvedPlatform,
      ),
      bodyMedium: TextStyle(
        locale: kYggSimplifiedChineseLocale,
        fontFamily: uiFontFamily,
        fontFamilyFallback: uiFontFallback,
        fontSize: 14,
        height: 1.6,
        color: tokens.inkPrimary,
      ),
      bodySmall: TextStyle(
        locale: kYggSimplifiedChineseLocale,
        fontFamily: uiFontFamily,
        fontFamilyFallback: uiFontFallback,
        fontSize: 12.5,
        height: 1.5,
        color: tokens.inkSecondary,
      ),
      labelLarge: TextStyle(
        locale: kYggSimplifiedChineseLocale,
        fontFamily: uiFontFamily,
        fontFamilyFallback: uiFontFallback,
        fontSize: 13.5,
        fontWeight: FontWeight.w600,
        letterSpacing: 0.2,
        color: tokens.inkPrimary,
      ),
      labelMedium: TextStyle(
        locale: kYggSimplifiedChineseLocale,
        fontFamily: uiFontFamily,
        fontFamilyFallback: uiFontFallback,
        fontSize: 12,
        fontWeight: FontWeight.w500,
        color: tokens.inkSecondary,
      ),
      labelSmall: TextStyle(
        locale: kYggSimplifiedChineseLocale,
        fontFamily: uiFontFamily,
        fontFamilyFallback: uiFontFallback,
        fontSize: 11,
        fontWeight: FontWeight.w500,
        letterSpacing: 0.3,
        color: tokens.inkTertiary,
      ),
    );

    return ThemeData(
      useMaterial3: true,
      platform: resolvedPlatform,
      brightness: brightness,
      fontFamily: uiFontFamily,
      fontFamilyFallback: uiFontFallback,
      colorScheme: colorScheme,
      scaffoldBackgroundColor: tokens.canvas,
      canvasColor: tokens.canvas,
      cardColor: tokens.surface,
      dividerColor: tokens.borderSubtle,
      shadowColor: Colors.transparent,
      textTheme: textTheme,
      textSelectionTheme: TextSelectionThemeData(
        cursorColor: tokens.accentPrimary,
        selectionColor: tokens.semanticInfo.withValues(
          alpha: isDark ? 0.36 : 0.24,
        ),
        selectionHandleColor: tokens.semanticInfo,
      ),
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
          borderRadius: BorderRadius.circular(tokens.radiusLg),
          side: tokens.isGallery
              ? BorderSide(color: tokens.borderSubtle, width: tokens.borderWidth)
              : BorderSide.none,
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(tokens.radiusSm),
          borderSide: BorderSide(
            color: tokens.borderSubtle,
            width: tokens.borderWidth,
          ),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(tokens.radiusSm),
          borderSide: BorderSide(
            color: tokens.borderSubtle,
            width: tokens.borderWidth,
          ),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(tokens.radiusSm),
          borderSide: BorderSide(
            color: tokens.borderStrong,
            width: tokens.borderWidth,
          ),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(tokens.radiusSm),
          borderSide: BorderSide(
            color: tokens.semanticError,
            width: tokens.borderWidth,
          ),
        ),
        focusedErrorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(tokens.radiusSm),
          borderSide: BorderSide(
            color: tokens.semanticError,
            width: tokens.borderWidth,
          ),
        ),
        disabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(tokens.radiusSm),
          borderSide: BorderSide(
            color: tokens.borderSubtle.withValues(alpha: 0.5),
            width: tokens.borderWidth,
          ),
        ),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: tokens.surface,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(tokens.radiusLg),
          side: BorderSide(
            color: tokens.borderSubtle,
            width: tokens.borderWidth,
          ),
        ),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: tokens.surface,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(
            top: Radius.circular(tokens.radiusLg),
          ),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: tokens.accentPrimary,
          foregroundColor: onPrimary,
          elevation: 0,
          shadowColor: Colors.transparent,
          padding: const EdgeInsets.symmetric(
            horizontal: YggSpacing.md + 2,
            vertical: 10,
          ),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(tokens.radiusSm),
          ),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: ButtonStyle(
          foregroundColor: WidgetStateProperty.resolveWith<Color>((states) {
            if (states.contains(WidgetState.disabled)) {
              return tokens.inkTertiary;
            }
            return tokens.inkPrimary;
          }),
          backgroundColor: WidgetStateProperty.resolveWith<Color>((states) {
            if (tokens.isGallery) {
              if (states.contains(WidgetState.pressed) ||
                  states.contains(WidgetState.hovered) ||
                  states.contains(WidgetState.focused)) {
                return tokens.accentPrimarySoft;
              }
              return Colors.transparent;
            }
            if (states.contains(WidgetState.pressed)) {
              return tokens.accentPrimarySoft;
            }
            if (states.contains(WidgetState.hovered) ||
                states.contains(WidgetState.focused)) {
              return tokens.surfaceElevated;
            }
            return tokens.surfaceSubtle;
          }),
          overlayColor: const WidgetStatePropertyAll<Color>(Colors.transparent),
          elevation: const WidgetStatePropertyAll<double>(0),
          shadowColor: const WidgetStatePropertyAll<Color>(Colors.transparent),
          side: WidgetStateProperty.resolveWith<BorderSide>((states) {
            if (!tokens.isGallery) return BorderSide.none;
            if (states.contains(WidgetState.disabled)) {
              return BorderSide(
                color: tokens.borderSubtle,
                width: tokens.borderWidth,
              );
            }
            return BorderSide(
              color: tokens.borderStrong,
              width: tokens.borderWidth,
            );
          }),
          padding: const WidgetStatePropertyAll<EdgeInsetsGeometry>(
            EdgeInsets.symmetric(horizontal: YggSpacing.md, vertical: 10),
          ),
          shape: WidgetStatePropertyAll<OutlinedBorder>(
            RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(tokens.radiusSm),
            ),
          ),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: ButtonStyle(
          foregroundColor: WidgetStateProperty.resolveWith<Color>((states) {
            if (states.contains(WidgetState.disabled)) {
              return tokens.inkTertiary;
            }
            return tokens.inkSecondary;
          }),
          backgroundColor: WidgetStateProperty.resolveWith<Color>((states) {
            if (states.contains(WidgetState.hovered) ||
                states.contains(WidgetState.focused)) {
              return tokens.surfaceSubtle;
            }
            return Colors.transparent;
          }),
          overlayColor: const WidgetStatePropertyAll<Color>(Colors.transparent),
          elevation: const WidgetStatePropertyAll<double>(0),
          shadowColor: const WidgetStatePropertyAll<Color>(Colors.transparent),
          shape: WidgetStatePropertyAll<OutlinedBorder>(
            RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(tokens.radiusSm),
            ),
          ),
        ),
      ),
      iconButtonTheme: IconButtonThemeData(
        style: ButtonStyle(
          overlayColor: WidgetStateProperty.resolveWith<Color>((states) {
            if (states.contains(WidgetState.hovered) ||
                states.contains(WidgetState.focused)) {
              return tokens.surfaceSubtle;
            }
            if (states.contains(WidgetState.pressed)) {
              return tokens.accentPrimarySoft;
            }
            return Colors.transparent;
          }),
          shape: WidgetStatePropertyAll<OutlinedBorder>(
            RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(tokens.radiusSm),
            ),
          ),
        ),
      ),
      chipTheme: ChipThemeData(
        backgroundColor: tokens.surfaceSubtle,
        selectedColor: tokens.accentPrimarySoft,
        disabledColor: tokens.surfaceSubtle,
        side: BorderSide.none,
        elevation: 0,
        pressElevation: 0,
        showCheckmark: false,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(tokens.radiusSm),
        ),
        labelStyle: TextStyle(
          locale: kYggSimplifiedChineseLocale,
          fontFamily: uiFontFamily,
          fontFamilyFallback: uiFontFallback,
          fontSize: 12.5,
          color: tokens.inkPrimary,
        ),
      ),
      popupMenuTheme: PopupMenuThemeData(
        color: tokens.surface,
        surfaceTintColor: Colors.transparent,
        elevation: 2,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(tokens.radiusMd),
          side: BorderSide(color: tokens.borderSubtle, width: tokens.borderWidth),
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
        backgroundColor: tokens.isGallery
            ? (isDark ? tokens.surfaceSubtle : tokens.inkPrimary)
            : (isDark ? const Color(0xFF2A2824) : const Color(0xFF262420)),
        contentTextStyle: TextStyle(
          locale: kYggSimplifiedChineseLocale,
          fontFamily: uiFontFamily,
          fontFamilyFallback: uiFontFallback,
          fontSize: 13,
          height: 1.45,
          color: tokens.isGallery
              ? (isDark ? tokens.inkPrimary : tokens.canvas)
              : (isDark ? const Color(0xFFEDEAE2) : const Color(0xFFFCFBF8)),
        ),
        actionTextColor: tokens.isGallery
            ? (isDark ? tokens.accentPrimary : tokens.canvas)
            : (isDark
                  ? tokens.accentPrimary
                  : YggThemeTokens.charcoalDark.accentPrimary),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(tokens.radiusMd),
          side: BorderSide(
            color: tokens.isGallery
                ? (isDark ? tokens.borderStrong : tokens.borderSubtle)
                : (isDark ? tokens.borderStrong : const Color(0x33FCFBF8)),
            width: tokens.borderWidth,
          ),
        ),
      ),
    );
  }
}
