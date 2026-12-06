import 'package:flutter/material.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../theme/ygg_tokens.dart';

/// 第 1 波底座自检诊断页：
/// 呈现「温润编辑部 / 现代书卷风」明暗双主题视觉质感，并真实连通 FRB → QuickJS 内核。
class BootstrapPage extends StatefulWidget {
  const BootstrapPage({
    super.key,
    required this.gateway,
    required this.themeMode,
    required this.onToggleTheme,
    this.autoLoadEngine = true,
  });

  final YggEngineGateway gateway;
  final ThemeMode themeMode;
  final VoidCallback onToggleTheme;
  final bool autoLoadEngine;

  @override
  State<BootstrapPage> createState() => _BootstrapPageState();
}

class _BootstrapPageState extends State<BootstrapPage> {
  EngineInfo? _engineInfo;
  String? _engineError;
  bool _loadingEngine = false;

  BootstrapSelfCheckReport? _selfCheckReport;
  String? _selfCheckError;
  bool _runningSelfCheck = false;

  @override
  void initState() {
    super.initState();
    if (widget.autoLoadEngine) {
      _loadEngineInfo();
    }
  }

  Future<void> _loadEngineInfo() async {
    setState(() {
      _loadingEngine = true;
      _engineError = null;
    });
    try {
      final info = await widget.gateway.getEngineInfo();
      if (!mounted) return;
      setState(() {
        _engineInfo = info;
        _loadingEngine = false;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _engineError = err.toString();
        _loadingEngine = false;
      });
    }
  }

  Future<void> _runSelfCheck() async {
    if (_runningSelfCheck) return;
    setState(() {
      _runningSelfCheck = true;
      _selfCheckError = null;
    });
    try {
      final report = await runBootstrapSelfCheck(widget.gateway);
      if (!mounted) return;
      setState(() {
        _selfCheckReport = report;
        _runningSelfCheck = false;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _selfCheckError = err.toString();
        _runningSelfCheck = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final isDark = Theme.of(context).brightness == Brightness.dark;

    final isCompact = MediaQuery.sizeOf(context).width < 540;

    return Scaffold(
      backgroundColor: tokens.canvas,
      appBar: AppBar(
        toolbarHeight: 64,
        titleSpacing: isCompact ? YggSpacing.md : YggSpacing.lg,
        title: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Container(
              width: 30,
              height: 30,
              decoration: BoxDecoration(
                color: tokens.accentForestSoft,
                borderRadius: BorderRadius.circular(YggRadii.sm),
                border: Border.all(
                  color: tokens.accentForest.withValues(alpha: 0.28),
                  width: tokens.borderWidth,
                ),
              ),
              child: Icon(
                Icons.park_outlined,
                size: 18,
                color: tokens.accentForest,
              ),
            ),
            const SizedBox(width: YggSpacing.sm + 4),
            Flexible(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      Flexible(
                        child: Text(
                          l10n.appTitle,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.titleLarge,
                        ),
                      ),
                      if (!isCompact) ...<Widget>[
                        const SizedBox(width: YggSpacing.sm),
                        _EditorialPill(
                          label: l10n.bootstrapEditionBadge,
                          foreground: tokens.accentAmber,
                          background: tokens.accentAmberSoft,
                          borderColor: tokens.accentAmber.withValues(
                            alpha: 0.30,
                          ),
                        ),
                      ],
                    ],
                  ),
                  Text(
                    l10n.bootstrapSubtitle,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ],
              ),
            ),
          ],
        ),
        actions: <Widget>[
          Padding(
            padding: EdgeInsets.only(
              right: isCompact ? YggSpacing.md : YggSpacing.lg,
            ),
            child: OutlinedButton.icon(
              key: const Key('theme-toggle-button'),
              onPressed: widget.onToggleTheme,
              icon: Icon(
                isDark ? Icons.wb_sunny_outlined : Icons.dark_mode_outlined,
                size: 16,
                color: tokens.accentForest,
              ),
              label: Text(
                isDark ? l10n.themeLabelLight : l10n.themeLabelDark,
              ),
            ),
          ),
        ],
      ),
      body: LayoutBuilder(
        builder: (BuildContext context, BoxConstraints constraints) {
          final isWide = constraints.maxWidth >= 820;
          final horizontalPadding = isWide ? YggSpacing.xl : YggSpacing.md;
          return SingleChildScrollView(
            padding: EdgeInsets.symmetric(
              horizontal: horizontalPadding,
              vertical: YggSpacing.lg,
            ),
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 1080),
                child: isWide
                    ? Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Expanded(
                            flex: 5,
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: <Widget>[
                                _buildEngineCard(context, l10n, tokens),
                                const SizedBox(height: YggSpacing.md),
                                _buildReadingSpecimenCard(
                                  context,
                                  l10n,
                                  tokens,
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(width: YggSpacing.lg),
                          Expanded(
                            flex: 7,
                            child: _buildSelfCheckCard(context, l10n, tokens),
                          ),
                        ],
                      )
                    : Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: <Widget>[
                          _buildEngineCard(context, l10n, tokens),
                          const SizedBox(height: YggSpacing.md),
                          _buildSelfCheckCard(context, l10n, tokens),
                          const SizedBox(height: YggSpacing.md),
                          _buildReadingSpecimenCard(context, l10n, tokens),
                        ],
                      ),
              ),
            ),
          );
        },
      ),
    );
  }

  Widget _buildEngineCard(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final info = _engineInfo;
    final statusColor = _engineError != null
        ? tokens.semanticError
        : (_loadingEngine
              ? tokens.accentAmber
              : (info?.quickjsReady == true
                    ? tokens.semanticSuccess
                    : tokens.inkTertiary));
    final statusLabel = _engineError != null
        ? l10n.engineStatusError
        : (_loadingEngine
              ? l10n.engineStatusLoading
              : (info?.quickjsReady == true
                    ? l10n.engineStatusReady
                    : l10n.engineStatusLoading));

    return _EditorialCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      l10n.engineCardTitle,
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    const SizedBox(height: YggSpacing.xs),
                    Text(
                      l10n.engineCardSubtitle,
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
              _StatusIndicatorBadge(label: statusLabel, color: statusColor),
            ],
          ),
          const SizedBox(height: YggSpacing.md),
          const Divider(),
          const SizedBox(height: YggSpacing.md),
          if (_engineError != null)
            _InlineNoticeBox(
              icon: Icons.error_outline,
              accent: tokens.semanticError,
              title: l10n.engineStatusError,
              body: _engineError!,
              action: OutlinedButton(
                onPressed: _loadEngineInfo,
                child: Text(l10n.engineRetryAction),
              ),
            )
          else if (_loadingEngine || info == null)
            Row(
              children: <Widget>[
                SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: tokens.accentForest,
                  ),
                ),
                const SizedBox(width: YggSpacing.sm + 4),
                Text(
                  l10n.engineStatusLoading,
                  style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: tokens.inkSecondary,
                  ),
                ),
              ],
            )
          else
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                _MetricRow(
                  label: l10n.engineMetricVersion,
                  value: 'v${info.engineVersion}',
                  highlight: true,
                ),
                const SizedBox(height: YggSpacing.sm + 2),
                _MetricRow(
                  label: l10n.engineMetricRuntime,
                  value: l10n.engineMetricRuntimeValue,
                ),
                const SizedBox(height: YggSpacing.sm + 2),
                _MetricRow(
                  label: l10n.engineMetricBundleSize,
                  value: l10n.bundleBytesFormat(
                    (info.bundleBytes.toDouble() / 1024).toStringAsFixed(1),
                  ),
                ),
                const SizedBox(height: YggSpacing.md),
                Text(
                  l10n.engineMetricFingerprint,
                  style: Theme.of(context).textTheme.labelMedium,
                ),
                const SizedBox(height: YggSpacing.xs + 2),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(
                    horizontal: YggSpacing.sm + 4,
                    vertical: YggSpacing.sm + 2,
                  ),
                  decoration: BoxDecoration(
                    color: tokens.surfaceSubtle,
                    borderRadius: BorderRadius.circular(YggRadii.sm),
                    border: Border.all(
                      color: tokens.borderSubtle,
                      width: tokens.borderWidth,
                    ),
                  ),
                  child: SelectableText(
                    info.bundleSha256,
                    style: TextStyle(
                      fontFamily: 'monospace',
                      fontSize: 11.5,
                      height: 1.45,
                      color: tokens.inkSecondary,
                    ),
                  ),
                ),
              ],
            ),
        ],
      ),
    );
  }

  Widget _buildSelfCheckCard(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final report = _selfCheckReport;

    return _EditorialCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      l10n.selfCheckSectionTitle,
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    const SizedBox(height: YggSpacing.xs + 2),
                    Text(
                      l10n.selfCheckSectionLead,
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
              const SizedBox(width: YggSpacing.md),
              FilledButton.icon(
                key: const Key('run-self-check-button'),
                onPressed: _runningSelfCheck ? null : _runSelfCheck,
                icon: _runningSelfCheck
                    ? SizedBox(
                        width: 14,
                        height: 14,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Theme.of(context).colorScheme.onPrimary,
                        ),
                      )
                    : const Icon(Icons.play_arrow_rounded, size: 18),
                label: Text(
                  _runningSelfCheck
                      ? l10n.selfCheckRunningAction
                      : l10n.selfCheckRunAction,
                ),
              ),
            ],
          ),
          const SizedBox(height: YggSpacing.md),
          const Divider(),
          const SizedBox(height: YggSpacing.md),
          if (_selfCheckError != null)
            _InlineNoticeBox(
              icon: Icons.warning_amber_rounded,
              accent: tokens.semanticError,
              title: l10n.selfCheckErrorTitle,
              body: _selfCheckError!,
            )
          else if (report == null)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(YggSpacing.lg),
              decoration: BoxDecoration(
                color: tokens.surfaceSubtle,
                borderRadius: BorderRadius.circular(YggRadii.md),
                border: Border.all(
                  color: tokens.borderSubtle,
                  width: tokens.borderWidth,
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Icon(
                    Icons.auto_stories_outlined,
                    size: 22,
                    color: tokens.accentAmber,
                  ),
                  const SizedBox(height: YggSpacing.sm),
                  Text(
                    l10n.selfCheckEmptyTitle,
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                  const SizedBox(height: YggSpacing.xs),
                  Text(
                    l10n.selfCheckEmptyBody,
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ],
              ),
            )
          else
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: YggSpacing.md,
                    vertical: YggSpacing.sm + 2,
                  ),
                  decoration: BoxDecoration(
                    color: tokens.accentForestSoft,
                    borderRadius: BorderRadius.circular(YggRadii.md),
                    border: Border.all(
                      color: tokens.accentForest.withValues(alpha: 0.25),
                      width: tokens.borderWidth,
                    ),
                  ),
                  child: Row(
                    children: <Widget>[
                      Icon(
                        Icons.check_circle_outline_rounded,
                        size: 18,
                        color: tokens.accentForest,
                      ),
                      const SizedBox(width: YggSpacing.sm),
                      Expanded(
                        child: Text(
                          l10n.selfCheckSummaryPassed,
                          style: Theme.of(context).textTheme.labelLarge
                              ?.copyWith(color: tokens.accentForest),
                        ),
                      ),
                      Text(
                        l10n.selfCheckDurationMs(report.totalMs),
                        style: TextStyle(
                          fontFamily: 'monospace',
                          fontSize: 12.5,
                          fontWeight: FontWeight.w600,
                          color: tokens.accentForest,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: YggSpacing.md),
                _SelfCheckStepRow(
                  title: l10n.selfCheckStepSandbox,
                  detail: l10n.selfCheckSandboxDetail(
                    report.initialFloor,
                    report.sandboxFileCount,
                    report.currentTime,
                  ),
                  duration: l10n.selfCheckDurationMs(report.sandboxMs),
                ),
                const Divider(height: YggSpacing.lg),
                _SelfCheckStepRow(
                  title: l10n.selfCheckStepContext,
                  detail: l10n.selfCheckContextDetail(report.renderedCharCount),
                  duration: l10n.selfCheckDurationMs(report.contextMs),
                ),
                const Divider(height: YggSpacing.lg),
                _SelfCheckStepRow(
                  title: l10n.selfCheckStepCheck,
                  detail: l10n.selfCheckCheckDetail(
                    report.checkErrors,
                    report.checkHints,
                    report.checkedFileCount,
                  ),
                  duration: l10n.selfCheckDurationMs(report.checkMs),
                ),
                const SizedBox(height: YggSpacing.md),
                Text(
                  l10n.selfCheckPreviewTitle,
                  style: Theme.of(context).textTheme.labelMedium,
                ),
                const SizedBox(height: YggSpacing.sm),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(YggSpacing.md),
                  decoration: BoxDecoration(
                    color: tokens.surfaceSubtle,
                    borderRadius: BorderRadius.circular(YggRadii.md),
                    border: Border.all(
                      color: tokens.borderSubtle,
                      width: tokens.borderWidth,
                    ),
                  ),
                  child: SelectableText(
                    report.renderedExcerpt,
                    style: TextStyle(
                      fontFamily: 'monospace',
                      fontSize: 12,
                      height: 1.55,
                      color: tokens.inkSecondary,
                    ),
                  ),
                ),
              ],
            ),
        ],
      ),
    );
  }

  Widget _buildReadingSpecimenCard(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    return _EditorialCard(
      backgroundColor: tokens.surfaceElevated,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Container(
                width: 3,
                height: 16,
                decoration: BoxDecoration(
                  color: tokens.accentAmber,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
              const SizedBox(width: YggSpacing.sm),
              Text(
                l10n.readingSampleTitle,
                style: Theme.of(context).textTheme.titleMedium,
              ),
            ],
          ),
          const SizedBox(height: YggSpacing.sm + 4),
          ConstrainedBox(
            constraints: BoxConstraints(maxWidth: tokens.reading.maxLineWidth),
            child: Text(
              l10n.readingSampleBody,
              style: tokens.reading.bodyStyle(tokens.inkPrimary),
            ),
          ),
          const SizedBox(height: YggSpacing.md),
          Text(
            l10n.readingSampleMeta,
            style: Theme.of(context).textTheme.labelSmall,
          ),
        ],
      ),
    );
  }
}

class _EditorialCard extends StatelessWidget {
  const _EditorialCard({required this.child, this.backgroundColor});

  final Widget child;
  final Color? backgroundColor;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Container(
      padding: const EdgeInsets.all(YggSpacing.lg),
      decoration: BoxDecoration(
        color: backgroundColor ?? tokens.surface,
        borderRadius: BorderRadius.circular(YggRadii.lg),
        border: Border.all(
          color: tokens.borderSubtle,
          width: tokens.borderWidth,
        ),
      ),
      child: child,
    );
  }
}

class _EditorialPill extends StatelessWidget {
  const _EditorialPill({
    required this.label,
    required this.foreground,
    required this.background,
    required this.borderColor,
  });

  final String label;
  final Color foreground;
  final Color background;
  final Color borderColor;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(
        color: background,
        borderRadius: BorderRadius.circular(YggRadii.pill),
        border: Border.all(color: borderColor, width: 1),
      ),
      child: Text(
        label,
        style: Theme.of(context).textTheme.labelSmall?.copyWith(
          fontSize: 11,
          fontWeight: FontWeight.w600,
          color: foreground,
          height: 1.3,
        ),
      ),
    );
  }
}

class _StatusIndicatorBadge extends StatelessWidget {
  const _StatusIndicatorBadge({required this.label, required this.color});

  final String label;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(YggRadii.pill),
        border: Border.all(color: color.withValues(alpha: 0.28), width: 1),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          Container(
            width: 7,
            height: 7,
            decoration: BoxDecoration(color: color, shape: BoxShape.circle),
          ),
          const SizedBox(width: 6),
          Text(
            label,
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: color,
            ),
          ),
        ],
      ),
    );
  }
}

class _MetricRow extends StatelessWidget {
  const _MetricRow({
    required this.label,
    required this.value,
    this.highlight = false,
  });

  final String label;
  final String value;
  final bool highlight;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Row(
      children: <Widget>[
        Text(label, style: Theme.of(context).textTheme.bodySmall),
        const Spacer(),
        Text(
          value,
          style: Theme.of(context).textTheme.bodyMedium?.copyWith(
            fontWeight: highlight ? FontWeight.w600 : FontWeight.w500,
            color: highlight ? tokens.accentForest : tokens.inkPrimary,
          ),
        ),
      ],
    );
  }
}

class _SelfCheckStepRow extends StatelessWidget {
  const _SelfCheckStepRow({
    required this.title,
    required this.detail,
    required this.duration,
  });

  final String title;
  final String detail;
  final String duration;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Text(title, style: Theme.of(context).textTheme.labelLarge),
              const SizedBox(height: YggSpacing.xs),
              Text(detail, style: Theme.of(context).textTheme.bodySmall),
            ],
          ),
        ),
        const SizedBox(width: YggSpacing.sm),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
          decoration: BoxDecoration(
            color: tokens.surfaceSubtle,
            borderRadius: BorderRadius.circular(YggRadii.sm),
            border: Border.all(
              color: tokens.borderSubtle,
              width: tokens.borderWidth,
            ),
          ),
          child: Text(
            duration,
            style: TextStyle(
              fontFamily: 'monospace',
              fontSize: 11.5,
              color: tokens.inkSecondary,
            ),
          ),
        ),
      ],
    );
  }
}

class _InlineNoticeBox extends StatelessWidget {
  const _InlineNoticeBox({
    required this.icon,
    required this.accent,
    required this.title,
    required this.body,
    this.action,
  });

  final IconData icon;
  final Color accent;
  final String title;
  final String body;
  final Widget? action;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(YggSpacing.md),
      decoration: BoxDecoration(
        color: accent.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(YggRadii.md),
        border: Border.all(color: accent.withValues(alpha: 0.30), width: 1),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(icon, size: 18, color: accent),
              const SizedBox(width: YggSpacing.sm),
              Expanded(
                child: Text(
                  title,
                  style: Theme.of(context).textTheme.labelLarge?.copyWith(
                    color: accent,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: YggSpacing.sm),
          Text(
            body,
            style: Theme.of(context).textTheme.bodySmall?.copyWith(
              color: tokens.inkPrimary,
            ),
          ),
          if (action != null) ...<Widget>[
            const SizedBox(height: YggSpacing.sm + 4),
            action!,
          ],
        ],
      ),
    );
  }
}
