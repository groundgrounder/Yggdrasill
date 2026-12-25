import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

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
        borderRadius: BorderRadius.circular(tokens.radiusSm),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: options.map((opt) {
          final selected = opt.value == value;
          return InkWell(
            key: opt.itemKey,
            borderRadius: BorderRadius.circular(tokens.radiusXs),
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
                borderRadius: BorderRadius.circular(tokens.radiusXs),
                border: selected && tokens.isGallery
                    ? Border.all(
                        color: tokens.borderSubtle,
                        width: tokens.borderWidth,
                      )
                    : null,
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
    this.ghost = false,
  });

  final List<YggDropdownOption<T>> options;
  final T value;
  final ValueChanged<T> onSelected;
  final String? prefixLabel;
  final IconData? leadingIcon;
  final String? tooltip;
  final double maxWidth;
  final double height;
  final bool ghost;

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
        borderRadius: BorderRadius.circular(tokens.radiusMd),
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
      child: _YggDropdownTrigger(
        height: height,
        maxWidth: maxWidth,
        ghost: ghost,
        leadingIcon: leadingIcon,
        dotColor: current?.dotColor,
        displayText: displayText,
      ),
    );
  }
}

class _YggDropdownTrigger extends StatefulWidget {
  const _YggDropdownTrigger({
    required this.height,
    required this.maxWidth,
    required this.ghost,
    required this.leadingIcon,
    required this.dotColor,
    required this.displayText,
  });

  final double height;
  final double maxWidth;
  final bool ghost;
  final IconData? leadingIcon;
  final Color? dotColor;
  final String displayText;

  @override
  State<_YggDropdownTrigger> createState() => _YggDropdownTriggerState();
}

class _YggDropdownTriggerState extends State<_YggDropdownTrigger> {
  bool _hovered = false;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final bg = widget.ghost
        ? (_hovered ? tokens.surfaceSubtle : Colors.transparent)
        : (_hovered ? tokens.surfaceElevated : tokens.surfaceSubtle);
    final fg = widget.ghost
        ? (_hovered ? tokens.inkPrimary : tokens.inkSecondary)
        : tokens.inkPrimary;

    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 150),
        curve: Curves.easeOut,
        height: widget.height,
        constraints: BoxConstraints(maxWidth: widget.maxWidth),
        padding: EdgeInsets.symmetric(horizontal: widget.ghost ? 6 : 8),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(tokens.radiusSm),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            if (widget.leadingIcon != null) ...<Widget>[
              Icon(widget.leadingIcon, size: 13, color: tokens.inkSecondary),
              const SizedBox(width: 5),
            ] else if (widget.dotColor != null) ...<Widget>[
              Container(
                width: 6,
                height: 6,
                decoration: BoxDecoration(
                  color: widget.dotColor,
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 5),
            ],
            Flexible(
              child: Text(
                widget.displayText,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  fontSize: widget.ghost ? 11.5 : 12,
                  color: fg,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ),
            const SizedBox(width: 3),
            Icon(
              YggIcons.chevronDown,
              size: 12.5,
              color: tokens.inkTertiary,
            ),
          ],
        ),
      ),
    );
  }
}

/// AI 助手与桌面游玩共用的单一圆角纸面一体化复合输入框（Unified Composer）：
/// - 上半区：无内框多行输入，支持 Enter 发送、Shift+Enter 换行（中文输入法组字时不误发）；
/// - 下半区：34 px 内嵌底栏，左侧放无底色微缩触发器或次要操作，右侧内嵌 28×28 纯墨白发送/停止按钮。
class YggUnifiedComposer extends StatefulWidget {
  const YggUnifiedComposer({
    super.key,
    required this.controller,
    required this.hintText,
    required this.trailingFooter,
    this.fieldKey,
    this.focusNode,
    this.enabled = true,
    this.minLines = 2,
    this.maxLines = 5,
    this.submitOnEnter = true,
    this.onSubmit,
    this.leadingFooter,
  });

  final TextEditingController controller;
  final String hintText;
  final Widget trailingFooter;
  final Key? fieldKey;
  final FocusNode? focusNode;
  final bool enabled;
  final int minLines;
  final int maxLines;
  final bool submitOnEnter;
  final VoidCallback? onSubmit;
  final Widget? leadingFooter;

  @override
  State<YggUnifiedComposer> createState() => _YggUnifiedComposerState();
}

class _YggUnifiedComposerState extends State<YggUnifiedComposer> {
  FocusNode? _ownedFocusNode;
  bool _focused = false;

  FocusNode get _effectiveFocusNode => widget.focusNode ?? _ownedFocusNode!;

  @override
  void initState() {
    super.initState();
    if (widget.focusNode == null) {
      _ownedFocusNode = FocusNode();
    }
    _attachFocus(_effectiveFocusNode);
  }

  @override
  void didUpdateWidget(covariant YggUnifiedComposer oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.focusNode != widget.focusNode) {
      (oldWidget.focusNode ?? _ownedFocusNode)?.removeListener(_onFocusChange);
      if (widget.focusNode != null) {
        _ownedFocusNode?.dispose();
        _ownedFocusNode = null;
      } else {
        _ownedFocusNode ??= FocusNode();
      }
      _attachFocus(_effectiveFocusNode);
    }
  }

  void _attachFocus(FocusNode node) {
    node.onKeyEvent = _handleKeyEvent;
    node.addListener(_onFocusChange);
    _focused = node.hasFocus;
  }

  void _onFocusChange() {
    if (!mounted) return;
    final next = _effectiveFocusNode.hasFocus;
    if (next != _focused) {
      setState(() => _focused = next);
    }
  }

  KeyEventResult _handleKeyEvent(FocusNode node, KeyEvent event) {
    if (!widget.submitOnEnter || !widget.enabled || widget.onSubmit == null) {
      return KeyEventResult.ignored;
    }
    if (event is! KeyDownEvent) {
      return KeyEventResult.ignored;
    }
    final isEnter =
        event.logicalKey == LogicalKeyboardKey.enter ||
        event.logicalKey == LogicalKeyboardKey.numpadEnter;
    if (!isEnter) {
      return KeyEventResult.ignored;
    }
    final keys = HardwareKeyboard.instance;
    if (keys.isShiftPressed ||
        keys.isControlPressed ||
        keys.isAltPressed ||
        keys.isMetaPressed) {
      return KeyEventResult.ignored;
    }
    if (!widget.controller.value.composing.isCollapsed) {
      return KeyEventResult.ignored;
    }
    widget.onSubmit!();
    return KeyEventResult.handled;
  }

  @override
  void dispose() {
    _effectiveFocusNode.removeListener(_onFocusChange);
    if (widget.focusNode != null &&
        widget.focusNode!.onKeyEvent == _handleKeyEvent) {
      widget.focusNode!.onKeyEvent = null;
    }
    _ownedFocusNode?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;

    return AnimatedContainer(
      duration: const Duration(milliseconds: 160),
      curve: Curves.easeOut,
      decoration: BoxDecoration(
        color: tokens.surface,
        borderRadius: BorderRadius.circular(tokens.radiusMd),
        border: Border.all(
          color: _focused ? tokens.borderStrong : tokens.borderSubtle,
          width: 1,
        ),
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 10, 12, 4),
            child: TextField(
              key: widget.fieldKey,
              controller: widget.controller,
              focusNode: _effectiveFocusNode,
              enabled: widget.enabled,
              minLines: widget.minLines,
              maxLines: widget.maxLines,
              keyboardType: TextInputType.multiline,
              textInputAction: TextInputAction.newline,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: tokens.inkPrimary,
                fontSize: 13,
                height: 1.5,
              ),
              decoration: InputDecoration(
                hintText: widget.hintText,
                hintStyle: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: tokens.inkTertiary,
                  fontSize: 13,
                ),
                isDense: true,
                border: InputBorder.none,
                enabledBorder: InputBorder.none,
                focusedBorder: InputBorder.none,
                disabledBorder: InputBorder.none,
                contentPadding: EdgeInsets.zero,
              ),
            ),
          ),
          Container(
            height: 36,
            padding: const EdgeInsets.fromLTRB(6, 0, 6, 4),
            child: Row(
              children: <Widget>[
                Expanded(child: widget.leadingFooter ?? const SizedBox.shrink()),
                const SizedBox(width: 6),
                widget.trailingFooter,
              ],
            ),
          ),
        ],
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
        borderRadius: BorderRadius.circular(tokens.radiusSm),
        child: InkWell(
          borderRadius: BorderRadius.circular(tokens.radiusSm),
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
