import 'dart:async';

import 'package:flutter/material.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/cli_agent_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';

/// 作品级多会话管理弹层（桌面 Dialog / 移动 BottomSheet）：
/// 支持关键词搜索（标题与对话正文）、按后端筛选、新建、切换、行内重命名、
/// 单条删除（运行中禁删）及批量清理已结束会话（可选联动清理关联改动记录）。
class AgentSessionsSheet extends StatefulWidget {
  const AgentSessionsSheet({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.target,
    this.activeSessionId,
    this.asDialog = false,
    this.onCreateSession,
    this.onSessionRenamed,
    this.onSessionsDeleted,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final AgentProjectTarget target;
  final String? activeSessionId;
  final bool asDialog;
  final Future<void> Function()? onCreateSession;
  final ValueChanged<AgentSessionSummaryModel>? onSessionRenamed;
  final ValueChanged<List<String>>? onSessionsDeleted;

  @override
  State<AgentSessionsSheet> createState() => _AgentSessionsSheetState();
}

class _AgentSessionsSheetState extends State<AgentSessionsSheet> {
  final TextEditingController _searchCtrl = TextEditingController();
  final TextEditingController _renameCtrl = TextEditingController();
  final ScrollController _listScrollCtrl = ScrollController();

  List<AgentSessionSummaryModel> _sessions = const <AgentSessionSummaryModel>[];
  bool _loading = true;
  String? _error;
  String _backendFilter = 'all';
  String? _renamingSessionId;
  bool _busy = false;
  Timer? _searchDebounce;
  int _loadSeq = 0;

  @override
  void initState() {
    super.initState();
    _searchCtrl.addListener(_onSearchChanged);
    unawaited(_loadSessions());
  }

  @override
  void dispose() {
    _searchDebounce?.cancel();
    _searchCtrl.dispose();
    _renameCtrl.dispose();
    _listScrollCtrl.dispose();
    super.dispose();
  }

  void _onSearchChanged() {
    _searchDebounce?.cancel();
    _searchDebounce = Timer(const Duration(milliseconds: 180), () {
      if (!mounted) return;
      unawaited(_loadSessions());
    });
  }

  Future<void> _loadSessions() async {
    final seq = ++_loadSeq;
    setState(() {
      _loading = true;
      _error = null;
    });
    final query = _searchCtrl.text.trim();
    try {
      final raw = await widget.gateway.agentListSessions(
        appDataDir: widget.appDataDir,
        target: widget.target,
        query: query.isEmpty ? null : query,
        backendFilter: _backendFilter == 'all' ? null : _backendFilter,
      );
      if (!mounted || seq != _loadSeq) return;
      setState(() {
        _sessions = AgentSessionSummaryModel.parseList(raw);
        _loading = false;
      });
    } catch (err) {
      if (!mounted || seq != _loadSeq) return;
      setState(() {
        _error = err.toString();
        _loading = false;
      });
    }
  }

  void _startRename(AgentSessionSummaryModel session) {
    setState(() {
      _renamingSessionId = session.sessionId;
      _renameCtrl.text = session.title;
      _renameCtrl.selection = TextSelection(
        baseOffset: 0,
        extentOffset: session.title.length,
      );
    });
  }

  void _cancelRename() {
    setState(() => _renamingSessionId = null);
  }

  Future<void> _commitRename(AgentSessionSummaryModel session) async {
    final title = _renameCtrl.text.trim();
    if (title.isEmpty || _busy) return;
    setState(() => _busy = true);
    try {
      final raw = await widget.gateway.agentRenameSession(
        appDataDir: widget.appDataDir,
        target: widget.target,
        sessionId: session.sessionId,
        title: title,
      );
      if (!mounted) return;
      final updated = AgentSessionSummaryModel.fromJsonString(raw);
      setState(() {
        _busy = false;
        _renamingSessionId = null;
        _sessions = _sessions
            .map((s) => s.sessionId == updated.sessionId ? updated : s)
            .toList(growable: false);
      });
      widget.onSessionRenamed?.call(updated);
    } catch (err) {
      if (!mounted) return;
      setState(() => _busy = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(err.toString())),
      );
    }
  }

  Future<bool?> _confirmDeleteDialog({
    required BuildContext context,
    required AppLocalizations l10n,
    required String title,
    required String body,
    required String confirmKeyName,
    required String checkboxKeyName,
  }) async {
    bool deleteSnapshots = false;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) {
        return StatefulBuilder(
          builder: (BuildContext innerCtx, StateSetter setLocalState) {
            return AlertDialog(
              title: Text(title),
              content: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(body),
                  const SizedBox(height: 12),
                  CheckboxListTile(
                    key: Key(checkboxKeyName),
                    contentPadding: EdgeInsets.zero,
                    dense: true,
                    controlAffinity: ListTileControlAffinity.leading,
                    value: deleteSnapshots,
                    title: Text(
                      l10n.agentSessionsDeleteSnapshotsLabel,
                      style: Theme.of(innerCtx).textTheme.bodySmall,
                    ),
                    onChanged: (bool? next) =>
                        setLocalState(() => deleteSnapshots = next ?? false),
                  ),
                ],
              ),
              actions: <Widget>[
                TextButton(
                  onPressed: () => Navigator.of(ctx).pop(null),
                  child: Text(l10n.commonCancel),
                ),
                FilledButton(
                  key: Key(confirmKeyName),
                  onPressed: () => Navigator.of(ctx).pop(deleteSnapshots),
                  child: Text(l10n.commonConfirm),
                ),
              ],
            );
          },
        );
      },
    );
    return confirmed;
  }

  Future<void> _deleteSession(AgentSessionSummaryModel session) async {
    if (session.isRunning || _busy) return;
    final l10n = AppLocalizations.of(context)!;
    final deleteSnapshots = await _confirmDeleteDialog(
      context: context,
      l10n: l10n,
      title: l10n.agentSessionsDeleteTitle,
      body: l10n.agentSessionsDeleteBody(session.title),
      confirmKeyName: 'agent-session-delete-confirm-btn',
      checkboxKeyName: 'agent-session-delete-snapshots-checkbox',
    );
    if (deleteSnapshots == null || !mounted) return;
    setState(() => _busy = true);
    try {
      final raw = await widget.gateway.agentDeleteSession(
        appDataDir: widget.appDataDir,
        target: widget.target,
        sessionId: session.sessionId,
        deleteSnapshots: deleteSnapshots,
      );
      if (!mounted) return;
      final res = AgentSessionCleanupResultModel.fromJsonString(raw);
      setState(() {
        _busy = false;
        _sessions = _sessions
            .where((s) => !res.deletedSessionIds.contains(s.sessionId))
            .toList(growable: false);
      });
      if (res.deletedSessionIds.isNotEmpty) {
        widget.onSessionsDeleted?.call(res.deletedSessionIds);
      }
      if (res.skippedRunningSessionIds.isNotEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              l10n.agentSessionsSkippedRunningToast(
                res.skippedRunningSessionIds.length,
              ),
            ),
          ),
        );
      }
    } catch (err) {
      if (!mounted) return;
      setState(() => _busy = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(err.toString())),
      );
    }
  }

  Future<void> _clearFinishedSessions() async {
    if (_busy) return;
    final l10n = AppLocalizations.of(context)!;
    final deleteSnapshots = await _confirmDeleteDialog(
      context: context,
      l10n: l10n,
      title: l10n.agentSessionsClearFinishedTitle,
      body: l10n.agentSessionsClearFinishedBody,
      confirmKeyName: 'agent-sessions-clear-confirm-btn',
      checkboxKeyName: 'agent-sessions-clear-snapshots-checkbox',
    );
    if (deleteSnapshots == null || !mounted) return;
    setState(() => _busy = true);
    try {
      final raw = await widget.gateway.agentClearFinishedSessions(
        appDataDir: widget.appDataDir,
        target: widget.target,
        deleteSnapshots: deleteSnapshots,
      );
      if (!mounted) return;
      final res = AgentSessionCleanupResultModel.fromJsonString(raw);
      setState(() {
        _busy = false;
        _sessions = _sessions
            .where((s) => !res.deletedSessionIds.contains(s.sessionId))
            .toList(growable: false);
      });
      if (res.deletedSessionIds.isNotEmpty) {
        widget.onSessionsDeleted?.call(res.deletedSessionIds);
      }
      final toast = res.skippedRunningSessionIds.isNotEmpty
          ? l10n.agentSessionsSkippedRunningToast(
              res.skippedRunningSessionIds.length,
            )
          : l10n.agentSessionsClearedToast(res.deletedSessionIds.length);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(toast)));
    } catch (err) {
      if (!mounted) return;
      setState(() => _busy = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(err.toString())),
      );
    }
  }

  String _shortTime(String iso) {
    final cleaned = iso.replaceFirst('T', ' ').replaceFirst('Z', '');
    return cleaned.length > 16 ? cleaned.substring(0, 16) : cleaned;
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
            YggSpacing.md + 4,
            YggSpacing.sm + 4,
            YggSpacing.sm,
            YggSpacing.sm,
          ),
          child: Row(
            children: <Widget>[
              Icon(YggIcons.history, size: 18, color: tokens.inkPrimary),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  l10n.agentSessionsSheetTitle,
                  style: Theme.of(context).textTheme.titleMedium,
                ),
              ),
              if (widget.onCreateSession != null)
                TextButton.icon(
                  key: const Key('agent-sessions-new-btn'),
                  onPressed: _busy
                      ? null
                      : () async {
                          Navigator.of(context).pop();
                          await widget.onCreateSession!();
                        },
                  icon: const Icon(YggIcons.plus, size: 14),
                  label: Text(l10n.agentNewSessionTooltip),
                ),
              const SizedBox(width: 2),
              YggChromeIconButton(
                key: const Key('agent-sessions-close-btn'),
                icon: YggIcons.close,
                tooltip: l10n.wbTabMenuClose,
                onPressed: () => Navigator.of(context).pop(),
              ),
            ],
          ),
        ),
        Divider(height: 1, color: tokens.borderSubtle),
        Padding(
          padding: const EdgeInsets.fromLTRB(
            YggSpacing.md,
            YggSpacing.sm + 4,
            YggSpacing.md,
            YggSpacing.sm,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              TextField(
                key: const Key('agent-sessions-search-input'),
                controller: _searchCtrl,
                decoration: InputDecoration(
                  hintText: l10n.agentSessionsSearchHint,
                  isDense: true,
                  prefixIcon: Icon(
                    YggIcons.search,
                    size: 15,
                    color: tokens.inkSecondary,
                  ),
                  contentPadding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 10,
                  ),
                  border: const OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: YggSpacing.sm),
              Wrap(
                spacing: YggSpacing.sm,
                runSpacing: YggSpacing.sm,
                alignment: WrapAlignment.spaceBetween,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: <Widget>[
                  YggSegmentedControl<String>(
                    key: const Key('agent-sessions-filter-segmented'),
                    compact: true,
                    value: _backendFilter,
                    onChanged: (String next) {
                      if (next == _backendFilter) return;
                      setState(() => _backendFilter = next);
                      unawaited(_loadSessions());
                    },
                    options: <YggSegmentedOption<String>>[
                      YggSegmentedOption<String>(
                        value: 'all',
                        label: l10n.agentSessionsFilterAll,
                        itemKey: const Key('agent-sessions-filter-all'),
                      ),
                      YggSegmentedOption<String>(
                        value: kCliBackendApi,
                        label: l10n.agentSessionsFilterApi,
                        itemKey: const Key('agent-sessions-filter-api'),
                      ),
                      YggSegmentedOption<String>(
                        value: kCliBackendCli,
                        label: l10n.agentSessionsFilterCli,
                        itemKey: const Key('agent-sessions-filter-cli'),
                      ),
                    ],
                  ),
                  TextButton.icon(
                    key: const Key('agent-sessions-clear-finished-btn'),
                    onPressed: _sessions.isEmpty || _busy
                        ? null
                        : _clearFinishedSessions,
                    icon: const Icon(YggIcons.trash, size: 13.5),
                    label: Text(l10n.agentSessionsClearFinishedBtn),
                  ),
                ],
              ),
            ],
          ),
        ),
        Divider(height: 1, color: tokens.borderSubtle),
        Flexible(
          child: _loading
              ? Padding(
                  padding: const EdgeInsets.all(YggSpacing.xl),
                  child: Center(
                    child: CircularProgressIndicator(
                      color: tokens.accentPrimary,
                    ),
                  ),
                )
              : _error != null
              ? Padding(
                  padding: const EdgeInsets.all(YggSpacing.lg),
                  child: Text(
                    _error!,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: tokens.semanticError,
                    ),
                  ),
                )
              : _sessions.isEmpty
              ? Padding(
                  padding: const EdgeInsets.all(YggSpacing.xl),
                  child: Text(
                    l10n.agentSessionsEmpty,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: tokens.inkSecondary,
                    ),
                    textAlign: TextAlign.center,
                  ),
                )
              : Scrollbar(
                  controller: _listScrollCtrl,
                  child: ScrollConfiguration(
                    behavior: ScrollConfiguration.of(
                      context,
                    ).copyWith(scrollbars: false),
                    child: ListView.separated(
                      controller: _listScrollCtrl,
                      primary: false,
                      padding: const EdgeInsets.all(YggSpacing.md),
                      itemCount: _sessions.length,
                      separatorBuilder: (_, _) => const SizedBox(height: 8),
                      itemBuilder: (BuildContext ctx, int index) {
                        final session = _sessions[index];
                        return _buildSessionRow(context, l10n, tokens, session);
                      },
                    ),
                  ),
                ),
        ),
      ],
    );

    if (widget.asDialog) {
      return Dialog(
        key: const Key('agent-sessions-sheet'),
        backgroundColor: tokens.canvas,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(tokens.radiusLg),
          side: BorderSide(color: tokens.borderSubtle),
        ),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 560, maxHeight: 600),
          child: content,
        ),
      );
    }

    return SafeArea(
      child: Container(
        key: const Key('agent-sessions-sheet'),
        constraints: BoxConstraints(
          maxHeight: MediaQuery.sizeOf(context).height * 0.8,
        ),
        decoration: BoxDecoration(
          color: tokens.canvas,
          borderRadius: BorderRadius.vertical(
            top: Radius.circular(tokens.radiusLg),
          ),
          border: Border(top: BorderSide(color: tokens.borderSubtle)),
        ),
        child: content,
      ),
    );
  }

  Widget _buildSessionRow(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    AgentSessionSummaryModel session,
  ) {
    final isSelected = session.sessionId == widget.activeSessionId;
    final isRenaming = _renamingSessionId == session.sessionId;

    return Container(
      key: Key('agent-session-row-${session.sessionId}'),
      decoration: BoxDecoration(
        color: isSelected ? tokens.accentPrimarySoft : tokens.surface,
        borderRadius: BorderRadius.circular(tokens.radiusSm),
        border: Border.all(
          color: isSelected ? tokens.borderStrong : tokens.borderSubtle,
        ),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(tokens.radiusSm),
        onTap: isRenaming ? null : () => Navigator.of(context).pop(session),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          child: isRenaming
              ? Row(
                  children: <Widget>[
                    Expanded(
                      child: TextField(
                        key: Key('agent-session-rename-input-${session.sessionId}'),
                        controller: _renameCtrl,
                        autofocus: true,
                        decoration: InputDecoration(
                          labelText: l10n.agentSessionsRenameLabel,
                          isDense: true,
                          border: const OutlineInputBorder(),
                        ),
                        onSubmitted: (_) => unawaited(_commitRename(session)),
                      ),
                    ),
                    const SizedBox(width: 6),
                    YggChromeIconButton(
                      key: Key('agent-session-rename-confirm-${session.sessionId}'),
                      icon: YggIcons.check,
                      tooltip: l10n.commonConfirm,
                      onPressed: _busy ? null : () => unawaited(_commitRename(session)),
                    ),
                    YggChromeIconButton(
                      icon: YggIcons.close,
                      tooltip: l10n.commonCancel,
                      onPressed: _cancelRename,
                    ),
                  ],
                )
              : Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Text(
                            session.title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: Theme.of(context).textTheme.bodyMedium
                                ?.copyWith(
                                  fontWeight: isSelected
                                      ? FontWeight.w600
                                      : FontWeight.w500,
                                  color: tokens.inkPrimary,
                                ),
                          ),
                          const SizedBox(height: 6),
                          Wrap(
                            spacing: 6,
                            runSpacing: 4,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: <Widget>[
                              YggPill(
                                label: session.backendDisplayBadge,
                                foreground: tokens.inkSecondary,
                                background: tokens.surfaceSubtle,
                                compact: true,
                              ),
                              if (session.isRunning)
                                YggPill(
                                  label: l10n.agentSessionsRunningBadge,
                                  foreground: tokens.semanticWarning,
                                  background: tokens.semanticWarningSoft,
                                  compact: true,
                                ),
                              Text(
                                l10n.agentSessionsTurnCount(session.turnCount),
                                style: Theme.of(context).textTheme.labelSmall
                                    ?.copyWith(color: tokens.inkTertiary),
                              ),
                              if (session.updatedAt.isNotEmpty)
                                Text(
                                  _shortTime(session.updatedAt),
                                  style: Theme.of(context).textTheme.labelSmall
                                      ?.copyWith(color: tokens.inkTertiary),
                                ),
                            ],
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 4),
                    YggChromeIconButton(
                      key: Key('agent-session-rename-btn-${session.sessionId}'),
                      icon: YggIcons.edit,
                      tooltip: l10n.agentSessionsRenameTooltip,
                      size: 26,
                      iconSize: 13.5,
                      onPressed: _busy ? null : () => _startRename(session),
                    ),
                    YggChromeIconButton(
                      key: Key('agent-session-delete-btn-${session.sessionId}'),
                      icon: YggIcons.trash,
                      tooltip: session.isRunning
                          ? l10n.agentSessionsDeleteRunningTooltip
                          : l10n.agentSessionsDeleteTooltip,
                      size: 26,
                      iconSize: 13.5,
                      onPressed: session.isRunning || _busy
                          ? null
                          : () => unawaited(_deleteSession(session)),
                    ),
                  ],
                ),
        ),
      ),
    );
  }
}
