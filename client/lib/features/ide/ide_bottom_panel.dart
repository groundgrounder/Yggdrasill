import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../../models/ide_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import 'ide_terminal_dock.dart';

enum IdeBottomTab { diagnostics, toolOutput, terminal }

/// 底部可折叠面板：支持「诊断」、「输出」与单层顶栏的「终端」。
class IdeBottomPanel extends StatefulWidget {
  const IdeBottomPanel({
    super.key,
    required this.activeTab,
    required this.onTabChanged,
    required this.diagnostics,
    required this.toolRun,
    required this.onJumpToDiagnostic,
    required this.onInspectToolDiff,
    required this.onApplyToolRun,
    required this.onClearToolRun,
    required this.onCollapse,
    this.onSendToTerminal,
    this.onRefreshDiagnostics,
    this.isInspecting = false,
    this.showTerminalTab = false,
    this.terminalCount = 0,
    this.terminalChild,
    this.terminalSessions = const <IdeTerminalSession>[],
    this.activeTerminalId,
    this.onSelectTerminalSession,
    this.onCreateTerminalSession,
    this.onCloseTerminalSession,
  });

  final IdeBottomTab activeTab;
  final ValueChanged<IdeBottomTab> onTabChanged;
  final List<IdeDiagnostic> diagnostics;
  final IdeToolRunResult? toolRun;
  final ValueChanged<IdeDiagnostic> onJumpToDiagnostic;
  final ValueChanged<IdeBatchDiffItem> onInspectToolDiff;
  final VoidCallback onApplyToolRun;
  final VoidCallback onClearToolRun;
  final VoidCallback onCollapse;

  /// 诊断一键发往内置终端回调。
  final ValueChanged<IdeDiagnostic>? onSendToTerminal;

  /// 诊断页签「重新校验」回调：重扫磁盘并重跑巡检。
  final VoidCallback? onRefreshDiagnostics;

  /// 巡检进行中时禁用刷新按钮防重入。
  final bool isInspecting;
  final bool showTerminalTab;
  final int terminalCount;
  final Widget? terminalChild;
  final List<IdeTerminalSession> terminalSessions;
  final String? activeTerminalId;
  final ValueChanged<String>? onSelectTerminalSession;
  final VoidCallback? onCreateTerminalSession;
  final ValueChanged<String>? onCloseTerminalSession;

  @override
  State<IdeBottomPanel> createState() => _IdeBottomPanelState();
}

class _IdeBottomPanelState extends State<IdeBottomPanel> {
  String _severityFilter = 'all'; // all | error | warning | hint
  bool _groupByFile = true;
  final TextEditingController _filterCtrl = TextEditingController();

  @override
  void dispose() {
    _filterCtrl.dispose();
    super.dispose();
  }

  List<IdeDiagnostic> get _filteredDiagnostics {
    final kw = _filterCtrl.text.trim().toLowerCase();
    return widget.diagnostics.where((d) {
      if (_severityFilter != 'all' && d.severity != _severityFilter) {
        return false;
      }
      if (kw.isNotEmpty) {
        final text = '${d.file} ${d.rule} ${d.message} ${d.snippet}'
            .toLowerCase();
        if (!text.contains(kw)) return false;
      }
      return true;
    }).toList();
  }

  Color _severityColor(String severity, YggThemeTokens tokens) {
    switch (severity) {
      case 'error':
        return tokens.semanticError;
      case 'warning':
        return tokens.semanticWarning;
      default:
        return tokens.semanticInfo;
    }
  }

  IconData _severityIcon(String severity) {
    switch (severity) {
      case 'error':
        return YggIcons.error;
      case 'warning':
        return YggIcons.warning;
      default:
        return YggIcons.info;
    }
  }

  String _severityLabel(AppLocalizations l10n, String severity) {
    switch (severity) {
      case 'error':
        return l10n.ideDiagFilterError;
      case 'warning':
        return l10n.ideDiagFilterWarning;
      default:
        return l10n.ideDiagFilterHint;
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final errCount = widget.diagnostics
        .where((d) => d.severity == 'error')
        .length;
    final warnCount = widget.diagnostics
        .where((d) => d.severity == 'warning')
        .length;
    final hintCount = widget.diagnostics
        .where((d) => d.severity == 'hint')
        .length;

    return Container(
      key: const Key('ide-bottom-panel'),
      decoration: BoxDecoration(
        color: tokens.canvas,
        border: Border(top: BorderSide(color: tokens.borderSubtle)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          // 底部面板顶栏（四区同屏下自动横向滚动，零溢出）
          Container(
            height: 34,
            padding: const EdgeInsets.symmetric(horizontal: 10),
            decoration: BoxDecoration(
              color: tokens.surfaceElevated,
              border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
            ),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: <Widget>[
                        _BottomTabButton(
                          buttonKey: const Key('ide-bottom-tab-diagnostics'),
                          selected: widget.activeTab == IdeBottomTab.diagnostics,
                          label:
                              '${l10n.ideTabDiagnostics} (${widget.diagnostics.length})',
                          onTap: () =>
                              widget.onTabChanged(IdeBottomTab.diagnostics),
                        ),
                        const SizedBox(width: 4),
                        _BottomTabButton(
                          buttonKey: const Key('ide-bottom-tab-tool-output'),
                          selected: widget.activeTab == IdeBottomTab.toolOutput,
                          label: widget.toolRun == null
                              ? l10n.ideTabToolOutput
                              : '${l10n.ideTabToolOutput} (${widget.toolRun!.diffs.length})',
                          onTap: () =>
                              widget.onTabChanged(IdeBottomTab.toolOutput),
                        ),
                        if (widget.showTerminalTab) ...<Widget>[
                          const SizedBox(width: 4),
                          _BottomTabButton(
                            buttonKey: const Key('ide-bottom-tab-terminal'),
                            selected: widget.activeTab == IdeBottomTab.terminal,
                            label: widget.terminalCount > 0
                                ? '${l10n.ideTabTerminal} (${widget.terminalCount})'
                                : l10n.ideTabTerminal,
                            onTap: () =>
                                widget.onTabChanged(IdeBottomTab.terminal),
                          ),
                        ],
                        if (widget.activeTab ==
                            IdeBottomTab.diagnostics) ...<Widget>[
                          const SizedBox(width: 10),
                          YggCompactDropdown<String>(
                            key: const Key('ide-diag-severity-dropdown'),
                            prefixLabel: l10n.ideDiagSeverityPrefix,
                            height: 24,
                            maxWidth: 148,
                            value: _severityFilter,
                            onSelected: (String v) =>
                                setState(() => _severityFilter = v),
                            options: <YggDropdownOption<String>>[
                              YggDropdownOption<String>(
                                value: 'all',
                                label: l10n.ideDiagFilterAll,
                              ),
                              YggDropdownOption<String>(
                                value: 'error',
                                label: '${l10n.ideDiagFilterError} $errCount',
                                dotColor: tokens.semanticError,
                              ),
                              if (warnCount > 0)
                                YggDropdownOption<String>(
                                  value: 'warning',
                                  label:
                                      '${l10n.ideDiagFilterWarning} $warnCount',
                                  dotColor: tokens.semanticWarning,
                                ),
                              YggDropdownOption<String>(
                                value: 'hint',
                                label: '${l10n.ideDiagFilterHint} $hintCount',
                                dotColor: tokens.semanticInfo,
                              ),
                            ],
                          ),
                          const SizedBox(width: 8),
                          YggSegmentedControl<bool>(
                            key: const Key('ide-diag-group-toggle'),
                            compact: true,
                            value: _groupByFile,
                            onChanged: (bool v) =>
                                setState(() => _groupByFile = v),
                            options: <YggSegmentedOption<bool>>[
                              YggSegmentedOption<bool>(
                                value: true,
                                label: l10n.ideDiagGroupByFile,
                              ),
                              YggSegmentedOption<bool>(
                                value: false,
                                label: l10n.ideDiagGroupBySeverity,
                              ),
                            ],
                          ),
                          const SizedBox(width: 8),
                          Container(
                            key: const Key('ide-diag-filter-container'),
                            width: 104,
                            height: 24,
                            padding: const EdgeInsets.symmetric(horizontal: 8),
                            decoration: BoxDecoration(
                              color: tokens.surfaceSubtle,
                              borderRadius: BorderRadius.circular(YggRadii.sm),
                            ),
                            alignment: Alignment.center,
                            child: TextField(
                              key: const Key('ide-diag-filter-input'),
                              controller: _filterCtrl,
                              onChanged: (_) => setState(() {}),
                              style: Theme.of(context).textTheme.labelSmall
                                  ?.copyWith(color: tokens.inkPrimary),
                              decoration: InputDecoration(
                                isDense: true,
                                isCollapsed: true,
                                filled: false,
                                hintText: l10n.ideDiagSearchHint,
                                hintStyle: TextStyle(
                                  fontSize: 11,
                                  color: tokens.inkTertiary,
                                ),
                                border: InputBorder.none,
                                enabledBorder: InputBorder.none,
                                focusedBorder: InputBorder.none,
                                contentPadding: EdgeInsets.zero,
                              ),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
                if (widget.activeTab == IdeBottomTab.terminal &&
                    widget.showTerminalTab) ...<Widget>[
                  const SizedBox(width: 6),
                  Flexible(
                    flex: 0,
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(maxWidth: 360),
                      child: SingleChildScrollView(
                        scrollDirection: Axis.horizontal,
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: <Widget>[
                            for (final s in widget.terminalSessions)
                              IdeTerminalTabChip(
                                session: s,
                                selected:
                                    (widget.activeTerminalId ??
                                        widget.terminalSessions.first.id) ==
                                    s.id,
                                label: l10n.ideTerminalSessionTitle(s.index),
                                closeTooltip: l10n.ideTerminalClose,
                                onSelect: () =>
                                    widget.onSelectTerminalSession?.call(s.id),
                                onClose: () =>
                                    widget.onCloseTerminalSession?.call(s.id),
                              ),
                          ],
                        ),
                      ),
                    ),
                  ),
                  if (widget.onCreateTerminalSession != null)
                    YggChromeIconButton(
                      key: const Key('ide-terminal-new-btn'),
                      tooltip: l10n.ideTerminalNew,
                      size: 26,
                      iconSize: 14.5,
                      onPressed: widget.onCreateTerminalSession,
                      icon: YggIcons.plus,
                    ),
                  if (widget.onCloseTerminalSession != null &&
                      widget.terminalSessions.isNotEmpty)
                    YggChromeIconButton(
                      key: const Key('ide-terminal-close-active-btn'),
                      tooltip: l10n.ideTerminalCloseActive,
                      size: 26,
                      iconSize: 14,
                      onPressed: () {
                        final targetId =
                            widget.activeTerminalId ??
                            widget.terminalSessions.first.id;
                        widget.onCloseTerminalSession!(targetId);
                      },
                      icon: YggIcons.trash,
                    ),
                ],
                if (widget.activeTab == IdeBottomTab.diagnostics &&
                    widget.onRefreshDiagnostics != null)
                  YggChromeIconButton(
                    key: const Key('ide-diag-refresh-button'),
                    tooltip: l10n.ideToolInspectNow,
                    size: 26,
                    iconSize: 14,
                    icon: YggIcons.refresh,
                    onPressed: widget.isInspecting
                        ? null
                        : widget.onRefreshDiagnostics,
                  ),
                const SizedBox(width: 4),
                YggChromeIconButton(
                  key: const Key('ide-bottom-collapse-button'),
                  tooltip: l10n.wbToggleBottomPanel,
                  size: 26,
                  iconSize: 15,
                  onPressed: widget.onCollapse,
                  icon: YggIcons.chevronDown,
                ),
              ],
            ),
          ),
          Expanded(
            child: widget.activeTab == IdeBottomTab.diagnostics
                ? _buildDiagnosticsList(context, l10n, tokens)
                : widget.activeTab == IdeBottomTab.terminal &&
                      widget.terminalChild != null
                ? widget.terminalChild!
                : _buildToolOutputView(context, l10n, tokens),
          ),
        ],
      ),
    );
  }

  Widget _buildDiagnosticsList(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final items = _filteredDiagnostics;
    if (items.isEmpty) {
      return Center(
        child: Text(
          l10n.ideDiagEmpty,
          style: Theme.of(context).textTheme.bodySmall?.copyWith(
            color: tokens.inkSecondary,
          ),
        ),
      );
    }

    final groups = <String, List<IdeDiagnostic>>{};
    for (final d in items) {
      final key = _groupByFile
          ? (d.file.isEmpty ? '.' : d.file)
          : _severityLabel(l10n, d.severity);
      groups.putIfAbsent(key, () => <IdeDiagnostic>[]).add(d);
    }
    final groupKeys = groups.keys.toList();

    return ListView.builder(
      padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 10),
      itemCount: groupKeys.length,
      itemBuilder: (BuildContext context, int gIdx) {
        final gKey = groupKeys[gIdx];
        final list = groups[gKey]!;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Padding(
              padding: const EdgeInsets.fromLTRB(4, 6, 4, 3),
              child: Row(
                children: <Widget>[
                  Text(
                    gKey,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: tokens.inkPrimary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(width: 6),
                  Text(
                    '(${list.length})',
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: tokens.inkTertiary,
                    ),
                  ),
                ],
              ),
            ),
            for (final d in list)
              InkWell(
                key: Key('ide-diag-row-${d.id}'),
                borderRadius: BorderRadius.circular(YggRadii.sm),
                onTap: () => widget.onJumpToDiagnostic(d),
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 4,
                  ),
                  child: Row(
                    children: <Widget>[
                      Icon(
                        _severityIcon(d.severity),
                        size: 14,
                        color: _severityColor(d.severity, tokens),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          d.message,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.bodySmall?.copyWith(
                            color: tokens.inkPrimary,
                            fontSize: 12,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Text(
                        d.rule,
                        style: yggMonoTextStyle(
                          base: Theme.of(context).textTheme.labelSmall,
                          platform: Theme.of(context).platform,
                          color: tokens.inkTertiary,
                          fontSize: 10.5,
                        ),
                      ),
                      const SizedBox(width: 10),
                      Text(
                        '${d.file}:${d.line}',
                        style: yggMonoTextStyle(
                          base: Theme.of(context).textTheme.labelSmall,
                          platform: Theme.of(context).platform,
                          color: tokens.inkSecondary,
                          fontSize: 10.5,
                        ),
                      ),
                      if (widget.onSendToTerminal != null) ...<Widget>[
                        const SizedBox(width: 6),
                        IconButton(
                          key: Key('ide-diag-send-term-${d.id}'),
                          tooltip: l10n.ideDiagSendToTerminal,
                          padding: EdgeInsets.zero,
                          constraints: const BoxConstraints(
                            minWidth: 22,
                            minHeight: 22,
                          ),
                          iconSize: 13,
                          onPressed: () => widget.onSendToTerminal!(d),
                          icon: Icon(
                            YggIcons.terminal,
                            color: tokens.inkSecondary,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
          ],
        );
      },
    );
  }

  Widget _buildToolOutputView(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final run = widget.toolRun;
    if (run == null) {
      return Center(
        child: Text(
          l10n.ideToolOutputEmpty,
          style: Theme.of(context).textTheme.bodySmall?.copyWith(
            color: tokens.inkSecondary,
          ),
        ),
      );
    }

    final toolTitle = run.toolKind == 'migrate'
        ? l10n.ideToolMigrateName
        : l10n.ideToolFormatName;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          decoration: BoxDecoration(
            color: tokens.surface,
            border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
          ),
          child: Row(
            children: <Widget>[
              Text(
                toolTitle,
                style: Theme.of(context).textTheme.labelMedium?.copyWith(
                  color: tokens.inkPrimary,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  l10n.ideToolSummaryLine(
                    run.totalScanned,
                    run.diffs.length,
                    run.errorCount,
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.labelSmall?.copyWith(
                    color: tokens.inkSecondary,
                  ),
                ),
              ),
              if (run.applied)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: tokens.surfaceSubtle,
                    borderRadius: BorderRadius.circular(YggRadii.pill),
                  ),
                  child: Text(
                    l10n.ideToolAppliedBadge,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: tokens.inkPrimary,
                    ),
                  ),
                )
              else if (run.diffs.isNotEmpty)
                FilledButton(
                  key: const Key('ide-tool-apply-all-button'),
                  style: FilledButton.styleFrom(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 4,
                    ),
                    minimumSize: Size.zero,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  ),
                  onPressed: widget.onApplyToolRun,
                  child: Text(
                    l10n.ideToolApplyAll,
                    style: const TextStyle(fontSize: 12),
                  ),
                ),
              const SizedBox(width: 8),
              TextButton(
                style: TextButton.styleFrom(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 4,
                  ),
                  minimumSize: Size.zero,
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                ),
                onPressed: widget.onClearToolRun,
                child: Text(
                  l10n.ideToolClear,
                  style: TextStyle(fontSize: 12, color: tokens.inkSecondary),
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: run.diffs.isEmpty
              ? Center(
                  child: Text(
                    l10n.ideDiffNoChanges,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: tokens.inkSecondary,
                    ),
                  ),
                )
              : ListView.builder(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 4,
                  ),
                  itemCount: run.diffs.length,
                  itemBuilder: (BuildContext context, int idx) {
                    final item = run.diffs[idx];
                    final badgeLabel = item.action == 'create'
                        ? l10n.ideToolActionCreate
                        : item.action == 'delete'
                        ? l10n.ideToolActionDelete
                        : l10n.ideToolActionUpdate;
                    final badgeColor = item.action == 'create'
                        ? tokens.semanticSuccess
                        : item.action == 'delete'
                        ? tokens.semanticError
                        : tokens.semanticWarning;
                    return InkWell(
                      key: Key('ide-tool-diff-item-$idx'),
                      borderRadius: BorderRadius.circular(YggRadii.sm),
                      onTap: () => widget.onInspectToolDiff(item),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 5,
                        ),
                        child: Row(
                          children: <Widget>[
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 6,
                                vertical: 1,
                              ),
                              decoration: BoxDecoration(
                                color: badgeColor.withValues(alpha: 0.14),
                                borderRadius: BorderRadius.circular(4),
                              ),
                              child: Text(
                                badgeLabel,
                                style: Theme.of(context)
                                    .textTheme
                                    .labelSmall
                                    ?.copyWith(
                                      fontSize: 10.5,
                                      color: badgeColor,
                                      fontWeight: FontWeight.w600,
                                    ),
                              ),
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                item.path,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: yggMonoTextStyle(
                                  base: Theme.of(context).textTheme.bodySmall,
                                  platform: Theme.of(context).platform,
                                  color: tokens.inkPrimary,
                                  fontSize: 12,
                                ),
                              ),
                            ),
                            Icon(
                              YggIcons.diff,
                              size: 14,
                              color: tokens.inkTertiary,
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}

class _BottomTabButton extends StatelessWidget {
  const _BottomTabButton({
    required this.buttonKey,
    required this.selected,
    required this.label,
    required this.onTap,
  });

  final Key buttonKey;
  final bool selected;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return InkWell(
      key: buttonKey,
      borderRadius: BorderRadius.circular(YggRadii.sm),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(
          color: selected ? tokens.surface : Colors.transparent,
          borderRadius: BorderRadius.circular(YggRadii.sm),
        ),
        child: Text(
          label,
          style: Theme.of(context).textTheme.labelSmall?.copyWith(
            color: selected ? tokens.inkPrimary : tokens.inkSecondary,
            fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
          ),
        ),
      ),
    );
  }
}
