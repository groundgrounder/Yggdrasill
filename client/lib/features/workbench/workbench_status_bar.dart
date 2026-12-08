import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';

/// 24px 极静底部状态栏（全局遥测唯一落点）：
/// - 左：项目校验状态（`0 错 · N 提示`，点击开关底部诊断）+ 未保存文件数；
/// - 右：当前活跃窗格模式/上下文信息 + 终端状态快捷入口（点击开关底部终端）。
class WorkbenchStatusBar extends StatelessWidget {
  const WorkbenchStatusBar({
    super.key,
    required this.errorCount,
    required this.hintCount,
    required this.inspecting,
    required this.dirtyCount,
    required this.activeContextText,
    required this.terminalCount,
    required this.terminalVisible,
    required this.onTapDiagnostics,
    required this.onTapTerminal,
  });

  final int errorCount;
  final int hintCount;
  final bool inspecting;
  final int dirtyCount;
  final String activeContextText;
  final int terminalCount;
  final bool terminalVisible;
  final VoidCallback onTapDiagnostics;
  final VoidCallback onTapTerminal;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    final statusColor = inspecting
        ? tokens.semanticWarning
        : errorCount > 0
        ? tokens.semanticError
        : tokens.inkTertiary;

    return Container(
      key: const Key('wb-status-bar'),
      height: 24,
      padding: const EdgeInsets.symmetric(horizontal: 10),
      decoration: BoxDecoration(
        color: tokens.surfaceElevated,
        border: Border(top: BorderSide(color: tokens.borderSubtle)),
      ),
      child: Row(
        children: <Widget>[
          // 诊断遥测入口
          InkWell(
            key: const Key('wb-status-diagnostics'),
            borderRadius: BorderRadius.circular(4),
            onTap: onTapDiagnostics,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Container(
                    width: 6,
                    height: 6,
                    decoration: BoxDecoration(
                      color: statusColor,
                      shape: BoxShape.circle,
                    ),
                  ),
                  const SizedBox(width: 6),
                  Text(
                    errorCount == 0
                        ? l10n.wbStatusClean(hintCount)
                        : l10n.wbStatusErrors(errorCount, hintCount),
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      fontSize: 11,
                      color: errorCount > 0
                          ? tokens.semanticError
                          : tokens.inkSecondary,
                      fontWeight: errorCount > 0
                          ? FontWeight.w600
                          : FontWeight.w500,
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (dirtyCount > 0) ...<Widget>[
            const SizedBox(width: 8),
            Container(
              key: const Key('wb-status-unsaved'),
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
              decoration: BoxDecoration(
                color: tokens.semanticWarningSoft,
                borderRadius: BorderRadius.circular(YggRadii.pill),
              ),
              child: Text(
                l10n.wbStatusUnsaved(dirtyCount),
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  fontSize: 10.5,
                  color: tokens.semanticWarning,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ],
          const SizedBox(width: 12),
          // 中/右：当前活跃窗格上下文状态
          Expanded(
            child: Align(
              alignment: Alignment.centerRight,
              child: Text(
                activeContextText,
                key: const Key('wb-status-active-context'),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  fontSize: 11,
                  color: tokens.inkTertiary,
                ),
              ),
            ),
          ),
          const SizedBox(width: 10),
          // 终端快捷状态入口
          InkWell(
            key: const Key('wb-status-terminal'),
            borderRadius: BorderRadius.circular(4),
            onTap: onTapTerminal,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Icon(
                    YggIcons.terminal,
                    size: 12,
                    color: terminalVisible
                        ? tokens.accentPrimary
                        : tokens.inkSecondary,
                  ),
                  const SizedBox(width: 5),
                  Text(
                    terminalCount > 0
                        ? l10n.wbStatusTerminalCount(terminalCount)
                        : l10n.wbStatusTerminal,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      fontSize: 11,
                      color: terminalVisible
                          ? tokens.accentPrimary
                          : tokens.inkSecondary,
                      fontWeight: terminalVisible
                          ? FontWeight.w600
                          : FontWeight.w500,
                    ),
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
