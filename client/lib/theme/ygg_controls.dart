import 'package:flutter/material.dart';

import 'ygg_icons.dart';
import 'ygg_tokens.dart';

/// 2–3 项同类互斥选项的统一紧凑分段条（Operate 级统一词汇）。
class YggSegmentedOption<T> {
  const YggSegmentedOption({
    required this.value,
    required this.label,
    this.icon,
    this.itemKey,
  });

  final T value;
  final String label;
  final IconData? icon;
  final Key? itemKey;
}

class YggSegmentedControl<T> extends StatelessWidget {
  const YggSegmentedControl({
    super.key,
    required this.options,
    required this.value,
    required this.onChanged,
    this.compact = false,
  });

  final List<YggSegmentedOption<T>> options;
  final T value;
  final ValueChanged<T> onChanged;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Container(
      padding: const EdgeInsets.all(2),
      decoration: BoxDecoration(
        color: tokens.surfaceSubtle,
        borderRadius: BorderRadius.circular(YggRadii.sm),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: options.map((opt) {
          final selected = opt.value == value;
          return InkWell(
            key: opt.itemKey,
            borderRadius: BorderRadius.circular(YggRadii.sm - 2),
            hoverColor: tokens.inkPrimary.withValues(alpha: 0.04),
            splashColor: Colors.transparent,
            highlightColor: Colors.transparent,
            onTap: () => onChanged(opt.value),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 160),
              curve: Curves.easeOut,
              padding: EdgeInsets.symmetric(
                horizontal: compact ? 7 : 10,
                vertical: compact ? 3 : 4.5,
              ),
              decoration: BoxDecoration(
                color: selected ? tokens.surface : Colors.transparent,
                borderRadius: BorderRadius.circular(YggRadii.sm - 2),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  if (opt.icon != null) ...<Widget>[
                    Icon(
                      opt.icon,
                      size: 12.5,
                      color: selected
                          ? tokens.accentPrimary
                          : tokens.inkSecondary,
                    ),
                    const SizedBox(width: 4),
                  ],
                  Text(
                    opt.label,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      fontSize: 11.5,
                      height: 1.2,
                      color: selected
                          ? tokens.accentPrimary
                          : tokens.inkSecondary,
                      fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                    ),
                  ),
                ],
              ),
            ),
          );
        }).toList(),
      ),
    );
  }
}

/// ≥4 项同类互斥选项的统一紧凑下拉控件（如 `密度：自动 ▾`、`关系：全部 ▾`）。
/// 使用 `PopupMenuButton` 原生浮层，确保不被父容器裁剪且在 480px 窄窗格零溢出。
class YggDropdownOption<T> {
  const YggDropdownOption({
    required this.value,
    required this.label,
    this.subtitle,
    this.icon,
    this.dotColor,
    this.itemKey,
  });

  final T value;
  final String label;
  final String? subtitle;
  final IconData? icon;
  final Color? dotColor;
  final Key? itemKey;
}

class YggCompactDropdown<T> extends StatelessWidget {
  const YggCompactDropdown({
    super.key,
    required this.options,
    required this.value,
    required this.onSelected,
    this.prefixLabel,
    this.leadingIcon,
    this.tooltip,
    this.maxWidth = 180,
    this.height = 28,
  });

  final List<YggDropdownOption<T>> options;
  final T value;
  final ValueChanged<T> onSelected;
  final String? prefixLabel;
  final IconData? leadingIcon;
  final String? tooltip;
  final double maxWidth;
  final double height;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final current = options.where((o) => o.value == value).firstOrNull ??
        (options.isNotEmpty ? options.first : null);
    final displayText = current == null
        ? ''
        : (prefixLabel != null && prefixLabel!.isNotEmpty
            ? '$prefixLabel${current.label}'
            : current.label);

    return PopupMenuButton<int>(
      tooltip: tooltip ?? '',
      padding: EdgeInsets.zero,
      color: tokens.surface,
      surfaceTintColor: Colors.transparent,
      elevation: 2,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(YggRadii.md),
        side: BorderSide(color: tokens.borderSubtle),
      ),
      onSelected: (int idx) {
        if (idx >= 0 && idx < options.length) {
          onSelected(options[idx].value);
        }
      },
      itemBuilder: (BuildContext ctx) {
        return List<PopupMenuEntry<int>>.generate(options.length, (int i) {
          final opt = options[i];
          final selected = opt.value == value;
          return PopupMenuItem<int>(
            key: opt.itemKey,
            value: i,
            height: opt.subtitle != null ? 44 : 34,
            child: Row(
              children: <Widget>[
                SizedBox(
                  width: 16,
                  child: selected
                      ? Icon(
                          YggIcons.check,
                          size: 13.5,
                          color: tokens.accentPrimary,
                        )
                      : opt.dotColor != null
                      ? Center(
                          child: Container(
                            width: 6,
                            height: 6,
                            decoration: BoxDecoration(
                              color: opt.dotColor,
                              shape: BoxShape.circle,
                            ),
                          ),
                        )
                      : opt.icon != null
                      ? Icon(opt.icon, size: 13.5, color: tokens.inkSecondary)
                      : null,
                ),
                const SizedBox(width: 6),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      Text(
                        opt.label,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          fontSize: 12.5,
                          color: selected
                              ? tokens.accentPrimary
                              : tokens.inkPrimary,
                          fontWeight: selected
                              ? FontWeight.w600
                              : FontWeight.w400,
                        ),
                      ),
                      if (opt.subtitle != null && opt.subtitle!.isNotEmpty)
                        Text(
                          opt.subtitle!,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.labelSmall
                              ?.copyWith(
                                fontSize: 10.5,
                                color: tokens.inkTertiary,
                              ),
                        ),
                    ],
                  ),
                ),
              ],
            ),
          );
        });
      },
      child: Container(
        height: height,
        constraints: BoxConstraints(maxWidth: maxWidth),
        padding: const EdgeInsets.symmetric(horizontal: 8),
        decoration: BoxDecoration(
          color: tokens.surfaceSubtle,
          borderRadius: BorderRadius.circular(YggRadii.sm),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            if (leadingIcon != null) ...<Widget>[
              Icon(leadingIcon, size: 13, color: tokens.inkSecondary),
              const SizedBox(width: 5),
            ] else if (current?.dotColor != null) ...<Widget>[
              Container(
                width: 6,
                height: 6,
                decoration: BoxDecoration(
                  color: current!.dotColor,
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 5),
            ],
            Flexible(
              child: Text(
                displayText,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  fontSize: 11.5,
                  color: tokens.inkPrimary,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ),
            const SizedBox(width: 3),
            Icon(
              YggIcons.chevronDown,
              size: 13,
              color: tokens.inkTertiary,
            ),
          ],
        ),
      ),
    );
  }
}

/// 顶栏与窗格头统一形态轻量图标按钮（28×28，悬停淡底，激活纯墨白）。
class YggChromeIconButton extends StatelessWidget {
  const YggChromeIconButton({
    super.key,
    required this.icon,
    required this.tooltip,
    required this.onPressed,
    this.active = false,
    this.size = 28,
    this.iconSize = 15.5,
    this.iconColor,
  });

  final IconData icon;
  final String tooltip;
  final VoidCallback? onPressed;
  final bool active;
  final double size;
  final double iconSize;
  final Color? iconColor;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final resolvedColor = onPressed == null
        ? tokens.inkTertiary
        : iconColor ?? (active ? tokens.accentPrimary : tokens.inkSecondary);
    return Tooltip(
      message: tooltip,
      waitDuration: const Duration(milliseconds: 380),
      child: Material(
        color: active ? tokens.accentPrimarySoft : Colors.transparent,
        borderRadius: BorderRadius.circular(YggRadii.sm),
        child: InkWell(
          borderRadius: BorderRadius.circular(YggRadii.sm),
          hoverColor: tokens.inkPrimary.withValues(alpha: 0.05),
          splashColor: Colors.transparent,
          onTap: onPressed,
          child: SizedBox(
            width: size,
            height: size,
            child: Icon(icon, size: iconSize, color: resolvedColor),
          ),
        ),
      ),
    );
  }
}
