import 'dart:io';

import 'package:flutter/material.dart';

import 'ygg_tokens.dart';

/// 无边框平面书页风卡片容器：靠细腻表面色差与留白表达层级，零厚重阴影。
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
        borderRadius: BorderRadius.circular(tokens.radiusLg),
        side: borderColor != null
            ? BorderSide(color: borderColor!, width: tokens.borderWidth)
            : (tokens.isGallery
                  ? BorderSide(
                      color: tokens.borderSubtle,
                      width: tokens.borderWidth,
                    )
                  : BorderSide.none),
      ),
      child: Padding(padding: padding, child: child),
    );
  }
}

/// 语义微标签（素白预设下为 3.5px 方角签，暖纸预设下为 999px 胶囊）。
class YggPill extends StatelessWidget {
  const YggPill({
    super.key,
    required this.label,
    required this.foreground,
    required this.background,
    this.icon,
    this.compact = false,
  });

  final String label;
  final Color foreground;
  final Color background;
  final IconData? icon;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Container(
      padding: EdgeInsets.symmetric(
        horizontal: compact ? 6 : 8,
        vertical: compact ? 2.5 : 3,
      ),
      decoration: BoxDecoration(
        color: background,
        borderRadius: BorderRadius.circular(tokens.radiusTag),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          if (icon != null) ...<Widget>[
            Icon(icon, size: compact ? 11 : 12, color: foreground),
            SizedBox(width: compact ? 3 : 4),
          ],
          Text(
            label,
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
              fontSize: compact ? 10.5 : 11,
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

/// 书脊质感封面：有自定义封面文件时优先展示图片，否则按书名稳定映射中性书脊样式。
class YggBookSpineCover extends StatelessWidget {
  const YggBookSpineCover({
    super.key,
    required this.title,
    this.sourceLabel,
    this.coverAbsPath,
    this.height = 136,
  });

  final String title;
  final String? sourceLabel;
  final String? coverAbsPath;
  final double height;

  Color _spineColor(YggThemeTokens tokens, bool isDark) {
    final hash = title.runes.fold<int>(0, (acc, r) => (acc * 31 + r) & 0x7fff);
    final palette = isDark
        ? const <Color>[
            Color(0xFF3A3631),
            Color(0xFF47423C),
            Color(0xFF322F2B),
            Color(0xFF504A43),
          ]
        : const <Color>[
            Color(0xFF2B2824),
            Color(0xFF3E3A34),
            Color(0xFF4F4A43),
            Color(0xFF35312C),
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
                width: 1.5,
                color: tokens.borderStrong,
              ),
            ),
          ),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.all(YggSpacing.md - 2),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisAlignment:
                    sourceLabel != null && sourceLabel!.isNotEmpty
                    ? MainAxisAlignment.spaceBetween
                    : MainAxisAlignment.end,
                children: <Widget>[
                  if (sourceLabel != null && sourceLabel!.isNotEmpty)
                    Text(
                      sourceLabel!,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        color: tokens.inkSecondary,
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
                  const SizedBox(height: YggSpacing.sm + 2),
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
