import 'dart:async';

import 'package:flutter/material.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/cli_agent_models.dart';
import '../../models/novel_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';

/// 章末记账审阅弹窗：
/// 1. 调用 `novelPrepareSyncPrompt` 生成提炼提示词与 Schema；
/// 2. 优先使用独立记账轻量模型（未分离时回退主力模型）提取提案 JSON；
/// 3. 调用 `novelApplySyncProposal(..., dryRun: true)` 展示待写文件清单与校验结果；
/// 4. 用户确认后调用 `novelApplySyncProposal(..., dryRun: false)` 写入世界书并标记 `已记账: true`。
class NovelSyncSheet extends StatefulWidget {
  const NovelSyncSheet({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.worldId,
    required this.chapter,
    required this.settings,
    required this.onOpenSettings,
    required this.onApplied,
    this.initialProposalJson,
    this.initialPreview,
    this.asDialog = false,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final String worldId;
  final NovelChapterMetaModel chapter;
  final AppSettings settings;
  final VoidCallback onOpenSettings;
  final VoidCallback onApplied;
  @visibleForTesting
  final String? initialProposalJson;
  @visibleForTesting
  final NovelSyncProposalResultModel? initialPreview;
  final bool asDialog;

  @override
  State<NovelSyncSheet> createState() => _NovelSyncSheetState();
}

enum _SyncPhase { idle, extracting, validating, preview, applying }

class _NovelSyncSheetState extends State<NovelSyncSheet> {
  _SyncPhase _phase = _SyncPhase.idle;
  String _proposalJson = '';
  NovelSyncProposalResultModel? _preview;
  String? _error;
  NovelJsonResponseStream? _responseStream;
  CliAgentsConfigModel _cliConfig = CliAgentsConfigModel.defaults();
  ChangeNotifier? _cliNotifier;

  bool get _hasConfiguredModel => isRoleModelConfigured(
    settings: widget.settings,
    cliConfig: _cliConfig,
    role: CliRoleSlot.bookkeeper,
    isDesktop: mounted ? isCliAgentDesktopContext(context) : isCliAgentDesktopSupported(),
  );

  String _effectiveModelLabel() => roleModelDisplayLabel(
    settings: widget.settings,
    cliConfig: _cliConfig,
    role: CliRoleSlot.bookkeeper,
    isDesktop: mounted ? isCliAgentDesktopContext(context) : isCliAgentDesktopSupported(),
  );

  @override
  void initState() {
    super.initState();
    _cliNotifier = CliAgentsConfigStore.notifierFor(widget.gateway);
    _cliNotifier!.addListener(_onCliConfigChanged);
    _cliConfig =
        CliAgentsConfigStore.peek(widget.gateway, widget.appDataDir) ??
        CliAgentsConfigModel.defaults();
    unawaited(_loadCliConfig());
    if (widget.initialPreview != null) {
      _preview = widget.initialPreview;
      _proposalJson = widget.initialProposalJson ?? '{}';
      _phase = _SyncPhase.preview;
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

  Future<void> _extractAndPreview() async {
    if (!_hasConfiguredModel || _responseStream != null) return;
    final l10n = AppLocalizations.of(context)!;
    setState(() {
      _phase = _SyncPhase.extracting;
      _error = null;
      _preview = null;
    });

    try {
      final promptRaw = await widget.gateway.novelPrepareSyncPrompt(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        chapterId: widget.chapter.id,
      );
      final prompt = NovelSyncPromptModel.parse(promptRaw);
      final responseMode =
          widget.settings.bookkeeperResponseMode == 'json_schema'
          ? LlmResponseMode.jsonSchema
          : LlmResponseMode.promptJson;
      if (!mounted) return;
      var messages = prompt.messages;
      var sawTruncation = false;
      var allBusinessFailures = true;
      NovelSyncProposalResultModel? lastPreview;
      const maxAttempts = 3;
      final runSessionId =
          'novel-sync:${widget.worldId}:${DateTime.now().microsecondsSinceEpoch}';
      for (var attempt = 0; attempt < maxAttempts; attempt++) {
        setState(() => _phase = _SyncPhase.extracting);
        final stream = NovelJsonResponseStream(
          widget.gateway,
          buildRoleLlmStreamRequest(
            requestId:
                'novel-sync-${DateTime.now().microsecondsSinceEpoch}-$attempt',
            settings: widget.settings,
            cliConfig: _cliConfig,
            appDataDir: widget.appDataDir,
            role: CliRoleSlot.bookkeeper,
            isDesktop: isCliAgentDesktopContext(context),
            messages: messages,
            temperature: 0.0,
            responseMode: responseMode,
            jsonSchemaName: 'novel_sync_proposal',
            jsonSchemaJson: prompt.schemaJson,
            sessionId: runSessionId,
          ),
        );
        _responseStream = stream;
        final response = await stream.read();
        _responseStream = null;
        if (!mounted) return;

        sawTruncation |= response.truncated;
        final proposalJson = response.truncated
            ? null
            : extractBalancedJsonObject(response.raw);
        var errorDetail = 'Expected a complete JSON object.';
        if (proposalJson == null) {
          allBusinessFailures = false;
        } else {
          setState(() => _phase = _SyncPhase.validating);
          final dryRaw = await widget.gateway.novelApplySyncProposal(
            appDataDir: widget.appDataDir,
            worldId: widget.worldId,
            chapterId: widget.chapter.id,
            proposalJson: proposalJson,
            dryRun: true,
          );
          if (!mounted) return;
          final parsed = NovelSyncProposalResultModel.parse(dryRaw);
          if (parsed.ok) {
            setState(() {
              _proposalJson = proposalJson;
              _preview = parsed;
              _phase = _SyncPhase.preview;
            });
            return;
          }
          lastPreview = parsed;
          errorDetail = parsed.errors.join('\n');
        }

        if (attempt + 1 < maxAttempts) {
          messages = buildNovelSyncRepairPrompt(
            baseMessages: prompt.messages,
            invalidOutput: response.raw,
            errorDetail: errorDetail,
            truncated: response.truncated,
          );
        }
      }
      setState(() {
        _phase = _SyncPhase.preview;
        if (allBusinessFailures) {
          _preview = lastPreview;
        } else {
          _error = sawTruncation
              ? l10n.novelSyncTruncatedNotice
              : l10n.novelSyncExtractFailedNotice;
        }
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _error = err is FormatException
            ? l10n.novelSyncExtractFailedNotice
            : err.toString();
        _phase = _SyncPhase.preview;
      });
    } finally {
      await _responseStream?.cancel();
      _responseStream = null;
    }
  }

  Future<void> _applyProposal() async {
    final l10n = AppLocalizations.of(context)!;
    setState(() {
      _phase = _SyncPhase.applying;
      _error = null;
    });
    try {
      final raw = await widget.gateway.novelApplySyncProposal(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        chapterId: widget.chapter.id,
        proposalJson: _proposalJson,
        dryRun: false,
      );
      final result = NovelSyncProposalResultModel.parse(raw);
      if (!mounted) return;
      if (!result.ok) {
        setState(() {
          _preview = result;
          _phase = _SyncPhase.preview;
        });
        return;
      }
      widget.onApplied();
      final writtenCount = result.writtenFiles.length;
      Navigator.of(context).pop(true);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.novelSyncAppliedToast(writtenCount))),
      );
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _error = err is FormatException
            ? l10n.novelSyncExtractFailedNotice
            : err.toString();
        _phase = _SyncPhase.preview;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    final content = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Padding(
          padding: const EdgeInsets.fromLTRB(
            YggSpacing.lg,
            YggSpacing.md,
            YggSpacing.sm + 4,
            YggSpacing.sm + 4,
          ),
          child: Row(
            children: <Widget>[
              Icon(YggIcons.bookCheck, size: 19, color: tokens.inkPrimary),
              const SizedBox(width: YggSpacing.sm),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      l10n.novelSyncSheetTitle,
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                    Text(
                      widget.chapter.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.labelSmall
                          ?.copyWith(color: tokens.inkSecondary),
                    ),
                  ],
                ),
              ),
              YggChromeIconButton(
                icon: YggIcons.close,
                tooltip: l10n.wbTabMenuClose,
                onPressed: () => Navigator.of(context).pop(),
              ),
            ],
          ),
        ),
        Divider(height: 1, color: tokens.borderSubtle),
        Flexible(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(YggSpacing.lg),
            child: _buildBody(context, l10n, tokens),
          ),
        ),
        if (_phase == _SyncPhase.preview && _preview != null) ...<Widget>[
          Divider(height: 1, color: tokens.borderSubtle),
          Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: YggSpacing.lg,
              vertical: YggSpacing.sm + 4,
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: <Widget>[
                TextButton(
                  key: const Key('novel-sync-retry-button'),
                  onPressed: _hasConfiguredModel ? _extractAndPreview : null,
                  child: Text(l10n.novelSyncRetryExtract),
                ),
                const SizedBox(width: YggSpacing.sm),
                FilledButton.icon(
                  key: const Key('novel-sync-apply-button'),
                  onPressed: _preview!.ok ? _applyProposal : null,
                  icon: const Icon(YggIcons.check, size: 15),
                  label: Text(l10n.novelSyncApplyAction),
                ),
              ],
            ),
          ),
        ],
      ],
    );

    if (widget.asDialog) {
      return Dialog(
        key: const Key('novel-sync-sheet'),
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
        key: const Key('novel-sync-sheet'),
        constraints: BoxConstraints(
          maxHeight: MediaQuery.sizeOf(context).height * 0.84,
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

  Widget _buildBody(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    if (!_hasConfiguredModel && widget.initialPreview == null) {
      return YggCard(
        backgroundColor: tokens.surfaceElevated,
        borderColor: tokens.borderSubtle,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text(
              l10n.playModelNotConfiguredTitle,
              style: Theme.of(context).textTheme.titleSmall,
            ),
            const SizedBox(height: 6),
            Text(
              l10n.novelSyncNoModelNotice,
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: 12),
            FilledButton.icon(
              onPressed: () {
                Navigator.of(context).pop();
                widget.onOpenSettings();
              },
              icon: const Icon(YggIcons.sliders, size: 15),
              label: Text(l10n.playGoConfigureModel),
            ),
          ],
        ),
      );
    }

    if (_phase == _SyncPhase.extracting ||
        _phase == _SyncPhase.validating ||
        _phase == _SyncPhase.applying) {
      final statusLabel = switch (_phase) {
        _SyncPhase.extracting => l10n.novelSyncExtracting,
        _SyncPhase.validating => l10n.novelSyncValidating,
        _SyncPhase.applying => l10n.novelSyncApplying,
        _ => l10n.novelSyncExtracting,
      };
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: YggSpacing.xl),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            CircularProgressIndicator(color: tokens.accentPrimary),
            const SizedBox(height: YggSpacing.md),
            Text(
              statusLabel,
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: tokens.inkSecondary),
            ),
          ],
        ),
      );
    }

    if (_error != null) {
      return YggCard(
        borderColor: tokens.semanticError.withValues(alpha: 0.4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text(
              _error!,
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: tokens.semanticError),
            ),
            const SizedBox(height: 12),
            OutlinedButton(
              onPressed: _extractAndPreview,
              child: Text(l10n.commonRetry),
            ),
          ],
        ),
      );
    }

    final preview = _preview;
    if (_phase == _SyncPhase.idle && preview == null) {
      return YggCard(
        key: const Key('novel-sync-ready-card'),
        backgroundColor: tokens.surfaceElevated,
        borderColor: tokens.borderSubtle,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            Text(
              l10n.novelSyncReadyNotice(_effectiveModelLabel()),
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: tokens.inkPrimary,
                height: 1.55,
              ),
            ),
            const SizedBox(height: 14),
            FilledButton.icon(
              key: const Key('novel-sync-start-button'),
              onPressed: _extractAndPreview,
              icon: const Icon(YggIcons.syncSettings, size: 15),
              label: Text(l10n.novelSyncStartAction),
            ),
          ],
        ),
      );
    }
    if (preview == null) {
      return const SizedBox.shrink();
    }

    if (!preview.ok) {
      return YggCard(
        borderColor: tokens.semanticError.withValues(alpha: 0.4),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: <Widget>[
            for (final err in preview.errors)
              Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Icon(YggIcons.error, size: 15, color: tokens.semanticError),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        err,
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          color: tokens.semanticError,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        if (preview.warnings.isNotEmpty) ...<Widget>[
          YggCard(
            key: const Key('novel-sync-warnings-card'),
            backgroundColor: tokens.surfaceSubtle,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Text(
                  l10n.novelSyncWarningsTitle(preview.warnings.length),
                  style: Theme.of(context).textTheme.titleSmall,
                ),
                for (final warning in preview.warnings)
                  Padding(
                    padding: const EdgeInsets.only(top: YggSpacing.sm),
                    child: Text(warning),
                  ),
              ],
            ),
          ),
          const SizedBox(height: YggSpacing.md),
        ],
        if (preview.isEmptyProposal)
          YggCard(
            backgroundColor: tokens.surfaceSubtle,
            child: Text(
              l10n.novelSyncEmptyProposal,
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: tokens.inkSecondary),
            ),
          )
        else ...<Widget>[
          Wrap(
            spacing: 8,
            runSpacing: 6,
            children: <Widget>[
              YggPill(
                icon: YggIcons.success,
                label: l10n.novelSyncCheckPassedBadge,
                foreground: tokens.inkPrimary,
                background: tokens.surfaceSubtle,
              ),
            ],
          ),
          const SizedBox(height: YggSpacing.md),
          if (preview.newRoles.isNotEmpty)
            _SyncGroupBlock(
              title: l10n.novelSyncSectionRoles,
              icon: YggIcons.character,
              items: preview.newRoles,
            ),
          if (preview.newEntries.isNotEmpty)
            _SyncGroupBlock(
              title: l10n.novelSyncSectionEntries,
              icon: YggIcons.location,
              items: preview.newEntries,
            ),
          if (preview.dynamicEvents.isNotEmpty)
            _SyncGroupBlock(
              title: l10n.novelSyncSectionEvents,
              icon: YggIcons.event,
              items: preview.dynamicEvents,
            ),
          if (preview.confirmEvents.isNotEmpty)
            _SyncGroupBlock(
              title: l10n.novelSyncSectionConfirm,
              icon: YggIcons.check,
              items: preview.confirmEvents,
            ),
          if (preview.writtenFiles.isNotEmpty) ...<Widget>[
            Text(
              l10n.novelSyncSectionFiles(preview.writtenFiles.length),
              style: Theme.of(context).textTheme.labelMedium?.copyWith(
                color: tokens.inkSecondary,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 6),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: tokens.surface,
                borderRadius: BorderRadius.circular(YggRadii.sm),
                border: Border.all(color: tokens.borderSubtle),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  for (final path in preview.writtenFiles)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 3),
                      child: Row(
                        children: <Widget>[
                          Icon(
                            YggIcons.filePlus,
                            size: 13,
                            color: tokens.semanticSuccess,
                          ),
                          const SizedBox(width: 6),
                          Expanded(
                            child: Text(
                              path,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: yggMonoTextStyle(
                                base: Theme.of(context).textTheme.labelSmall,
                                platform: Theme.of(context).platform,
                                color: tokens.inkPrimary,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
          ],
        ],
      ],
    );
  }
}

class _SyncGroupBlock extends StatelessWidget {
  const _SyncGroupBlock({
    required this.title,
    required this.icon,
    required this.items,
  });

  final String title;
  final IconData icon;
  final List<String> items;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Padding(
      padding: const EdgeInsets.only(bottom: YggSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(icon, size: 14, color: tokens.inkSecondary),
              const SizedBox(width: 6),
              Text(
                title,
                style: Theme.of(context).textTheme.labelMedium?.copyWith(
                  color: tokens.inkSecondary,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: <Widget>[
              for (final item in items)
                YggPill(
                  label: item.replaceFirstMapped(
                    RegExp(r'^([\u4e00-\u9fff]+):\s*'),
                    (Match m) => '${m.group(1)}：',
                  ),
                  foreground: tokens.inkPrimary,
                  background: tokens.surfaceSubtle,
                ),
            ],
          ),
        ],
      ),
    );
  }
}
