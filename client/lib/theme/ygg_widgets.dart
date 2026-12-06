import 'dart:io';

import 'package:flutter/material.dart';

import 'ygg_tokens.dart';

/// 温润编辑部卡片容器：1px 低透明细线 + 细腻表面差 + 零厚重阴影。
class YggCard extends StatelessWidget {
  const YggCard({
    super.key,
    required this.child,
    this.backgroundColor,
    this.borderColor,
    this.padding = const EdgeInsets.all(YggSpacing.md),
  });

  final Widget child;
  final Color? backgroundColor;
  final Color? borderColor;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Material(
      color: backgroundColor ?? tokens.surface,
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(YggRadii.lg),
        side: BorderSide(
          color: borderColor ?? tokens.borderSubtle,
          width: tokens.borderWidth,
        ),
      ),
      child: Padding(padding: padding, child: child),
    );
  }
}

/// 克制编辑部徽章胶囊。
class YggPill extends StatelessWidget {
  const YggPill({
    super.key,
    required this.label,
    required this.foreground,
    required this.background,
    this.borderColor,
    this.icon,
  });

  final String label;
  final Color foreground;
  final Color background;
  final Color? borderColor;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: background,
        borderRadius: BorderRadius.circular(YggRadii.pill),
        border: Border.all(
          color: borderColor ?? foreground.withValues(alpha: 0.28),
          width: 1,
        ),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          if (icon != null) ...<Widget>[
            Icon(icon, size: 12, color: foreground),
            const SizedBox(width: 4),
          ],
          Text(
            label,
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
              fontSize: 11,
              fontWeight: FontWeight.w600,
              color: foreground,
              height: 1.25,
            ),
          ),
        ],
      ),
    );
  }
}

/// 窄屏自适应卡片头部：宽度 < 460px 时自动纵向排布，避免说明文案被挤成过窄短行。
class YggResponsiveCardHeader extends StatelessWidget {
  const YggResponsiveCardHeader({
    super.key,
    required this.title,
    this.subtitle,
    this.trailing,
    this.breakpoint = 460,
  });

  final Widget title;
  final Widget? subtitle;
  final Widget? trailing;
  final double breakpoint;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (BuildContext context, BoxConstraints constraints) {
        final isNarrow =
            constraints.maxWidth < breakpoint ||
            MediaQuery.sizeOf(context).width < breakpoint;
        final textBlock = Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            title,
            if (subtitle != null) ...<Widget>[
              const SizedBox(height: YggSpacing.xs),
              subtitle!,
            ],
          ],
        );

        if (trailing == null) return textBlock;
        if (isNarrow) {
          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              textBlock,
              const SizedBox(height: YggSpacing.sm + 4),
              Align(alignment: Alignment.centerLeft, child: trailing!),
            ],
          );
        }
        return Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Expanded(child: textBlock),
            const SizedBox(width: YggSpacing.md),
            trailing!,
          ],
        );
      },
    );
  }
}

/// 精致书脊质感封面：有自定义封面文件时优先展示图片，否则按书名稳定映射克制编辑部书脊样式。
class YggBookSpineCover extends StatelessWidget {
  const YggBookSpineCover({
    super.key,
    required this.title,
    required this.sourceLabel,
    this.coverAbsPath,
    this.height = 136,
  });

  final String title;
  final String sourceLabel;
  final String? coverAbsPath;
  final double height;

  Color _spineColor(YggThemeTokens tokens, bool isDark) {
    final hash = title.runes.fold<int>(0, (acc, r) => (acc * 31 + r) & 0x7fff);
    final palette = isDark
        ? <Color>[
            const Color(0xFF3A5A4C),
            const Color(0xFF5D4B3A),
            const Color(0xFF3E4E5E),
            const Color(0xFF57444E),
          ]
        : <Color>[
            tokens.accentForest,
            const Color(0xFF6B533B),
            const Color(0xFF385064),
            const Color(0xFF5E424B),
          ];
    return palette[hash % palette.length];
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final isDark = Theme.of(context).brightness == Brightness.dark;

    if (coverAbsPath != null && coverAbsPath!.isNotEmpty) {
      final file = File(coverAbsPath!);
      if (file.existsSync()) {
        return ClipRRect(
          borderRadius: BorderRadius.circular(YggRadii.md),
          child: SizedBox(
            height: height,
            width: double.infinity,
            child: Image.file(file, fit: BoxFit.cover),
          ),
        );
      }
    }

    final spineColor = _spineColor(tokens, isDark);
    return Container(
      height: height,
      width: double.infinity,
      decoration: BoxDecoration(
        color: tokens.surfaceElevated,
        borderRadius: BorderRadius.circular(YggRadii.md),
        border: Border.all(
          color: tokens.borderSubtle,
          width: tokens.borderWidth,
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Container(
            width: 18,
            decoration: BoxDecoration(
              color: spineColor,
              borderRadius: const BorderRadius.only(
                topLeft: Radius.circular(YggRadii.md - 1),
                bottomLeft: Radius.circular(YggRadii.md - 1),
              ),
            ),
            child: Align(
              alignment: Alignment.centerRight,
              child: Container(
                width: 2,
                color: tokens.accentAmber.withValues(alpha: 0.72),
              ),
            ),
          ),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.all(YggSpacing.md - 2),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: <Widget>[
                  Text(
                    sourceLabel,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: tokens.accentAmber,
                      letterSpacing: 0.6,
                    ),
                  ),
                  Text(
                    title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      fontSize: 16,
                      height: 1.35,
                    ),
                  ),
                  Container(
                    height: 1,
                    width: 44,
                    color: tokens.borderStrong,
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
