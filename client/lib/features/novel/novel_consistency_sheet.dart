import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/cli_agent_models.dart';
import '../../models/novel_models.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';

/// 防吃书校对底部 Sheet：
/// - 第 1 层：确定性规则快检（零延迟立即展示）；
/// - 第 2 层：可选 AI 深度校对（优先复用记账轻量模型，未分离则用主力模型）。
class NovelConsistencySheet extends StatefulWidget {
  const NovelConsistencySheet({
    super.key,
    required this.gateway,
    this.appDataDir = '',
    required this.settings,
    required this.report,
    required this.onOpenSettings,
    this.asDialog = false,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final AppSettings settings;
  final NovelConsistencyReportModel report;
  final VoidCallback onOpenSettings;
  final bool asDialog;

  @override
  State<NovelConsistencySheet> createState() => _NovelConsistencySheetState();
}

class _NovelConsistencySheetState extends State<NovelConsistencySheet> {
  bool _runningDeep = false;
  String? _deepSummary;
  List<NovelConsistencyIssueModel>? _deepIssues;
  String? _deepError;
  NovelJsonResponseStream? _responseStream;
  CliAgentsConfigModel _cliConfig = CliAgentsConfigModel.defaults();
  ChangeNotifier? _cliNotifier;

  @override
  void initState() {
    super.initState();
    _cliNotifier = CliAgentsConfigStore.notifierFor(widget.gateway);
    _cliNotifier!.addListener(_onCliConfigChanged);
    _cliConfig =
        CliAgentsConfigStore.peek(widget.gateway, widget.appDataDir) ??
        CliAgentsConfigModel.defaults();
    if (widget.appDataDir.trim().isNotEmpty) {
      unawaited(_loadCliConfig());
    }
  }

  void _onCliConfigChanged() {
    final next = CliAgentsConfigStore.peek(widget.gateway, widget.appDataDir);
    if (next == null || next == _cliConfig || !mounted) return;
    setState(() => _cliConfig = next);
  }

  Future<void> _loadCliConfig() async {
    final loaded = await CliAgentsConfigStore.load(
      widget.gateway,
      widget.appDataDir,
    );
    if (!mounted || loaded == _cliConfig) return;
    setState(() => _cliConfig = loaded);
  }

  @override
  void dispose() {
    _cliNotifier?.removeListener(_onCliConfigChanged);
    unawaited(_responseStream?.cancel());
    super.dispose();
  }

  bool get _hasConfiguredModel => isRoleModelConfigured(
    settings: widget.settings,
    cliConfig: _cliConfig,
    role: CliRoleSlot.bookkeeper,
    isDesktop: mounted ? isCliAgentDesktopContext(context) : isCliAgentDesktopSupported(),
  );

  Future<void> _runDeepCheck() async {
    if (_runningDeep) return;
    if (!_hasConfiguredModel) {
      widget.onOpenSettings();
      return;
    }
    final l10n = AppLocalizations.of(context)!;
    setState(() {
      _runningDeep = true;
      _deepError = null;
    });

    final responseMode = widget.settings.bookkeeperResponseMode == 'json_schema'
        ? LlmResponseMode.jsonSchema
        : LlmResponseMode.promptJson;

    final baseMessages = widget.report.deepCheckMessages;
    var messages = baseMessages;
    var sawTruncation = false;
    const maxAttempts = 3;
    final runSessionId =
        'novel-consistency:${widget.report.worldlineId ?? ""}:${DateTime.now().microsecondsSinceEpoch}';
    try {
      for (var attempt = 0; attempt < maxAttempts; attempt++) {
        final stream = NovelJsonResponseStream(
          widget.gateway,
          buildRoleLlmStreamRequest(
            requestId:
                'novel-check-${DateTime.now().microsecondsSinceEpoch}-$attempt',
            settings: widget.settings,
            cliConfig: _cliConfig,
            appDataDir: widget.appDataDir,
            role: CliRoleSlot.bookkeeper,
            isDesktop: isCliAgentDesktopContext(context),
            messages: messages,
            temperature: 0.0,
            responseMode: responseMode,
            jsonSchemaName: 'novel_consistency_check',
            jsonSchemaJson: widget.report.deepCheckSchemaJson,
            sessionId: runSessionId,
          ),
        );
        _responseStream = stream;
        final response = await stream.read();
        _responseStream = null;
        if (!mounted) return;

        sawTruncation |= response.truncated;
        final extracted = response.truncated
            ? null
            : extractBalancedJsonObject(response.raw);
        final decoded = extracted == null
            ? null
            : jsonDecode(extracted) as Map<String, dynamic>;
        final summary = decoded?['summary'];
        final issues = decoded?['issues'];
        final validIssues =
            issues is List &&
            issues.every((item) => item is Map<String, dynamic>);
        if ((summary is String && summary.trim().isNotEmpty) || validIssues) {
          setState(() {
            _deepSummary = summary is String ? summary.trim() : '';
            _deepIssues = validIssues
                ? issues
                      .cast<Map<String, dynamic>>()
                      .map(
                        (item) => NovelConsistencyIssueModel.fromJson(
                          item,
                          defaultSource: 'ai',
                        ),
                      )
                      .toList()
                : const <NovelConsistencyIssueModel>[];
          });
          return;
        }

        if (attempt + 1 < maxAttempts) {
          messages = buildNovelDeepCheckRepairPrompt(
            baseMessages: baseMessages,
            invalidOutput: response.raw,
            errorDetail:
                'Expected a JSON object with a summary or an issues list.',
            truncated: response.truncated,
          );
        }
      }
      setState(() {
        _deepError = sawTruncation
            ? l10n.novelCheckDeepTruncatedNotice
            : l10n.novelCheckDeepFailedNotice;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _deepError = err is FormatException
            ? l10n.novelCheckDeepFailedNotice
            : err.toString();
      });
    } finally {
      await _responseStream?.cancel();
      _responseStream = null;
      if (mounted) setState(() => _runningDeep = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final issues = widget.report.deterministicIssues;

    final content = Column(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.fromLTRB(
            YggSpacing.lg,
            YggSpacing.md,
            YggSpacing.sm,
            YggSpacing.sm,
          ),
          child: Row(
            children: <Widget>[
              Icon(
                YggIcons.listChecks,
                size: 20,
                color: tokens.inkPrimary,
              ),
              const SizedBox(width: YggSpacing.sm),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      l10n.novelCheckSheetTitle,
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                    Text(
                      l10n.novelCheckStatsSummary(
                        widget.report.checkedFutureEvents,
                        widget.report.checkedCharacters,
                      ),
                      style: Theme.of(context).textTheme.labelSmall,
                    ),
                  ],
                ),
              ),
              IconButton(
                onPressed: () => Navigator.of(context).pop(),
                icon: const Icon(YggIcons.close, size: 18),
              ),
            ],
          ),
        ),
        Divider(height: 1, color: tokens.borderSubtle),
        Flexible(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(YggSpacing.lg),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Text(
                  l10n.novelCheckDeterministicHeader,
                  style: Theme.of(context).textTheme.labelLarge?.copyWith(
                    color: tokens.inkPrimary,
                  ),
                ),
                const SizedBox(height: YggSpacing.sm),
                if (issues.isEmpty)
                  YggCard(
                    backgroundColor: tokens.surfaceSubtle,
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Icon(
                          YggIcons.success,
                          size: 20,
                          color: tokens.inkPrimary,
                        ),
                        const SizedBox(width: YggSpacing.sm + 2),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: <Widget>[
                              Text(
                                l10n.novelCheckAllClearTitle,
                                style: Theme.of(context)
                                    .textTheme
                                    .titleSmall
                                    ?.copyWith(color: tokens.inkPrimary),
                              ),
                              const SizedBox(height: 4),
                              Text(
                                l10n.novelCheckAllClearBody,
                                style: Theme.of(
                                  context,
                                ).textTheme.bodySmall,
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  )
                else
                  for (final issue in issues)
                    Padding(
                      padding: const EdgeInsets.only(bottom: YggSpacing.sm),
                      child: _ConsistencyIssueCard(issue: issue),
                    ),
                const SizedBox(height: YggSpacing.lg),
                Row(
                  children: <Widget>[
                    Expanded(
                      child: Text(
                        l10n.novelCheckDeepHeader,
                        style: Theme.of(context).textTheme.labelLarge
                            ?.copyWith(color: tokens.inkPrimary),
                      ),
                    ),
                    OutlinedButton.icon(
                      key: const Key('novel-run-deep-check-button'),
                      onPressed: _runningDeep ? null : _runDeepCheck,
                      icon: _runningDeep
                          ? SizedBox(
                              width: 14,
                              height: 14,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: tokens.accentPrimary,
                              ),
                            )
                          : const Icon(YggIcons.sparkles, size: 16),
                      label: Text(
                        _runningDeep
                            ? l10n.novelCheckDeepRunning
                            : l10n.novelCheckRunDeepAction,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: YggSpacing.sm),
                if (_deepError != null)
                  YggCard(
                    borderColor: tokens.semanticError.withValues(
                      alpha: 0.4,
                    ),
                    child: Text(
                      _deepError!,
                      style: Theme.of(context).textTheme.bodySmall
                          ?.copyWith(color: tokens.semanticError),
                    ),
                  ),
                if (_deepSummary != null && _deepSummary!.isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(bottom: YggSpacing.sm),
                    child: YggCard(
                      backgroundColor: tokens.surfaceElevated,
                      child: Text(
                        _deepSummary!,
                        style: Theme.of(context).textTheme.bodyMedium,
                      ),
                    ),
                  ),
                if (_deepIssues != null && _deepIssues!.isEmpty)
                  Text(
                    l10n.novelCheckDeepEmpty,
                    style: Theme.of(context).textTheme.bodySmall,
                  )
                else if (_deepIssues != null)
                  for (final issue in _deepIssues!)
                    Padding(
                      padding: const EdgeInsets.only(bottom: YggSpacing.sm),
                      child: _ConsistencyIssueCard(issue: issue),
                    ),
              ],
            ),
          ),
        ),
      ],
    );

    if (widget.asDialog) {
      return Dialog(
        key: const Key('novel-consistency-sheet'),
        backgroundColor: tokens.canvas,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(YggRadii.lg),
          side: BorderSide(color: tokens.borderSubtle),
        ),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 580, maxHeight: 620),
          child: content,
        ),
      );
    }

    return SafeArea(
      child: Container(
        key: const Key('novel-consistency-sheet'),
        constraints: BoxConstraints(
          maxHeight: MediaQuery.sizeOf(context).height * 0.85,
        ),
        decoration: BoxDecoration(
          color: tokens.canvas,
          borderRadius: const BorderRadius.vertical(
            top: Radius.circular(YggRadii.lg),
          ),
          border: Border(top: BorderSide(color: tokens.borderSubtle)),
        ),
        child: content,
      ),
    );
  }
}

class _ConsistencyIssueCard extends StatelessWidget {
  const _ConsistencyIssueCard({required this.issue});

  final NovelConsistencyIssueModel issue;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    final Color color;
    final String badgeLabel;
    switch (issue.severity) {
      case 'error':
        color = tokens.semanticError;
        badgeLabel = l10n.novelCheckSeverityError;
        break;
      case 'info':
        color = tokens.semanticInfo;
        badgeLabel = l10n.novelCheckSeverityInfo;
        break;
      default:
        color = tokens.semanticWarning;
        badgeLabel = l10n.novelCheckSeverityWarning;
    }

    return YggCard(
      backgroundColor: tokens.surface,
      borderColor: color.withValues(alpha: 0.35),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              YggPill(
                label: badgeLabel,
                foreground: color,
                background: color.withValues(alpha: 0.12),
              ),
              const SizedBox(width: YggSpacing.sm),
              Expanded(
                child: Text(
                  issue.title,
                  style: Theme.of(context).textTheme.titleSmall,
                ),
              ),
            ],
          ),
          if (issue.excerpt.isNotEmpty) ...<Widget>[
            const SizedBox(height: YggSpacing.sm),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: BoxDecoration(
                color: tokens.surfaceSubtle,
                borderRadius: BorderRadius.circular(YggRadii.sm),
                border: Border(left: BorderSide(color: color, width: 2.5)),
              ),
              child: Text(
                issue.excerpt,
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ),
          ],
          if (issue.evidence.isNotEmpty) ...<Widget>[
            const SizedBox(height: YggSpacing.xs + 2),
            Text(
              '${l10n.novelCheckEvidenceLabel}: ${issue.evidence}',
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
          if (issue.suggestion.isNotEmpty) ...<Widget>[
            const SizedBox(height: 4),
            Text(
              '${l10n.novelCheckSuggestionLabel}: ${issue.suggestion}',
              style: Theme.of(
                context,
              ).textTheme.labelSmall?.copyWith(color: tokens.inkSecondary),
            ),
          ],
        ],
      ),
    );
  }
}
