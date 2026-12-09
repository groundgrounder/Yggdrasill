import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';
import 'agent_change_review_card.dart';
import 'agent_skills_sheet.dart';

/// 单条工具调用或子调用执行记录（折叠态仅展示友好名称与状态）。
class AgentActivityRecord {
  AgentActivityRecord({
    required this.id,
    required this.kind,
    required this.name,
    this.referencePath,
    this.completed = false,
    this.ok = true,
    this.outputPreview = '',
  });

  final String id;
  final AgentActivityKind kind;
  final String name;
  final String? referencePath;
  bool completed;
  bool ok;
  String outputPreview;
}

enum AgentActivityKind { tool, skill, subcall }

/// 一轮用户指令与内置 AI 助手的响应聚合。
class AgentChatTurn {
  AgentChatTurn({
    required this.id,
    required this.userPrompt,
    this.assistantText = '',
    List<AgentActivityRecord>? activities,
    this.changeSummary,
    this.steps,
    this.stepLimitReached = false,
    this.cancelled = false,
    this.errorMessage,
    this.isRunning = false,
  }) : activities = activities ?? <AgentActivityRecord>[];

  final String id;
  final String userPrompt;
  String assistantText;
  final List<AgentActivityRecord> activities;
  AgentTurnChangeSummary? changeSummary;
  int? steps;
  bool stepLimitReached;
  bool cancelled;
  String? errorMessage;
  bool isRunning;
}

/// 桌面右侧可收折面板与移动端呼出页共用的内置 AI 助手核心组件。
///
/// 严格落实：
/// - 暖纸亮 / 深炭暗无边框平面书页风 + 纯墨白主强调；
/// - 点击停止、切换作品或组件 `dispose()` 时显式调用 `gateway.agentCancelRun(runId)`；
/// - 内置技能只读目录（4 板块 15 项 + `v0.2.0`）、轮次文件改动审阅卡片与撤销。
class AgentAssistantPanel extends StatefulWidget {
  const AgentAssistantPanel({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.target,
    required this.settings,
    required this.onOpenSettings,
    this.onSettingsUpdated,
    this.projectContextSummaryBuilder,
    this.onOpenFile,
    this.onWorkspaceMutated,
    this.onCollapse,
    this.showHeader = true,
    this.initialTurns,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final AgentProjectTarget target;
  final AppSettings settings;
  final VoidCallback onOpenSettings;
  final ValueChanged<AppSettings>? onSettingsUpdated;
  final String? Function()? projectContextSummaryBuilder;
  final ValueChanged<String>? onOpenFile;
  final VoidCallback? onWorkspaceMutated;
  final VoidCallback? onCollapse;
  final bool showHeader;
  final List<AgentChatTurn>? initialTurns;

  @override
  State<AgentAssistantPanel> createState() => _AgentAssistantPanelState();
}

class _AgentAssistantPanelState extends State<AgentAssistantPanel> {
  final TextEditingController _inputCtrl = TextEditingController();
  final FocusNode _inputFocus = FocusNode();
  final ScrollController _scrollCtrl = ScrollController();

  late AppSettings _settings;
  late List<AgentChatTurn> _turns;
  String? _activeRunId;
  StreamSubscription<AgentStreamEvent>? _runSub;
  String? _rollingSnapshotId;
  int _runSeq = 0;
  bool _refreshingModels = false;
  String _autoFetchedSignature = '';

  bool get _isRunning => _activeRunId != null;

  bool get _isPrimaryModelConfigured =>
      _settings.primaryModel.baseUrl.trim().isNotEmpty &&
      _settings.primaryModel.model.trim().isNotEmpty;

  @override
  void initState() {
    super.initState();
    _settings = widget.settings;
    _turns = widget.initialTurns != null
        ? List<AgentChatTurn>.from(widget.initialTurns!)
        : <AgentChatTurn>[];
    _maybeAutoFetchModels();
  }

  @override
  void didUpdateWidget(covariant AgentAssistantPanel oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.settings != widget.settings) {
      _settings = widget.settings;
      _maybeAutoFetchModels();
    }
    if (!_sameTarget(oldWidget.target, widget.target)) {
      _cancelActiveRunSilently();
      setState(() {
        _turns = <AgentChatTurn>[];
        _rollingSnapshotId = null;
      });
    }
  }

  void _maybeAutoFetchModels() {
    final p = _settings.primaryModel;
    final url = p.baseUrl.trim();
    final key = p.apiKey.trim();
    if (url.isEmpty || key.isEmpty || p.availableModels.isNotEmpty) {
      return;
    }
    final sig = '$url|$key';
    if (sig == _autoFetchedSignature) return;
    _autoFetchedSignature = sig;
    unawaited(_refreshAvailableModels(silent: true));
  }

  String? _normalizeEffort(String? raw) {
    final trimmed = raw?.trim().toLowerCase() ?? '';
    if (trimmed == 'low' || trimmed == 'medium' || trimmed == 'high') {
      return trimmed;
    }
    return null;
  }

  void _updatePrimaryModel({
    String? model,
    String? reasoningEffort,
    bool updateEffort = false,
    List<String>? availableModels,
  }) {
    final p = _settings.primaryModel;
    final nextPrimary = ModelProfile(
      baseUrl: p.baseUrl,
      apiKey: p.apiKey,
      model: model ?? p.model,
      temperature: p.temperature,
      maxTokens: p.maxTokens,
      reasoningEffort: updateEffort
          ? _normalizeEffort(reasoningEffort)
          : p.reasoningEffort,
      availableModels: availableModels ?? p.availableModels,
    );
    final next = AppSettings(
      themeMode: _settings.themeMode,
      fontSize: _settings.fontSize,
      lineHeight: _settings.lineHeight,
      primaryModel: nextPrimary,
      separateBookkeeper: _settings.separateBookkeeper,
      bookkeeperModel: _settings.bookkeeperModel,
      bookkeeperResponseMode: _settings.bookkeeperResponseMode,
      recentLocalProjects: _settings.recentLocalProjects,
    );
    setState(() => _settings = next);
    widget.onSettingsUpdated?.call(next);
    unawaited(
      widget.gateway
          .storageSaveSettings(appDataDir: widget.appDataDir, settings: next)
          .catchError((_) {}),
    );
  }

  Future<void> _refreshAvailableModels({bool silent = false}) async {
    final url = _settings.primaryModel.baseUrl.trim();
    final key = _settings.primaryModel.apiKey.trim();
    if (url.isEmpty || _refreshingModels) return;
    setState(() => _refreshingModels = true);
    try {
      final models = await widget.gateway.llmListModels(
        endpointUrl: url,
        apiKey: key,
      );
      if (!mounted) return;
      setState(() => _refreshingModels = false);
      _updatePrimaryModel(availableModels: models);
    } catch (err) {
      if (!mounted) return;
      setState(() => _refreshingModels = false);
      if (!silent) {
        final l10n = AppLocalizations.of(context)!;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(l10n.settingsModelsFetchFailed(err.toString())),
          ),
        );
      }
    }
  }

  @override
  void dispose() {
    _cancelActiveRunSilently();
    _inputCtrl.dispose();
    _inputFocus.dispose();
    _scrollCtrl.dispose();
    super.dispose();
  }

  bool _sameTarget(AgentProjectTarget a, AgentProjectTarget b) {
    if (a is AgentProjectTargetLocalDirectory &&
        b is AgentProjectTargetLocalDirectory) {
      return a.rootPath == b.rootPath;
    }
    if (a is AgentProjectTargetManagedWorld &&
        b is AgentProjectTargetManagedWorld) {
      return a.appDataDir == b.appDataDir && a.worldId == b.worldId;
    }
    return false;
  }

  void _cancelActiveRunSilently() {
    final runId = _activeRunId;
    _activeRunId = null;
    if (runId != null) {
      unawaited(widget.gateway.agentCancelRun(runId));
    }
    final sub = _runSub;
    _runSub = null;
    if (sub != null) {
      unawaited(sub.cancel());
    }
  }

  void _finalizePendingActivities(AgentChatTurn turn, {required bool ok}) {
    for (final act in turn.activities) {
      if (!act.completed) {
        act.completed = true;
        act.ok = ok;
      }
    }
  }

  Future<void> _stopActiveRun() async {
    final runId = _activeRunId;
    if (runId == null) return;
    _activeRunId = null;
    await widget.gateway.agentCancelRun(runId);
    await _runSub?.cancel();
    _runSub = null;
    if (!mounted) return;
    setState(() {
      if (_turns.isNotEmpty && _turns.last.isRunning) {
        _turns.last.isRunning = false;
        _turns.last.cancelled = true;
        _finalizePendingActivities(_turns.last, ok: false);
      }
    });
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !_scrollCtrl.hasClients) return;
      _scrollCtrl.animateTo(
        _scrollCtrl.position.maxScrollExtent,
        duration: const Duration(milliseconds: 160),
        curve: Curves.easeOut,
      );
    });
  }

  List<LlmMessage> _buildHistoryMessages() {
    final out = <LlmMessage>[];
    for (final turn in _turns) {
      if (turn.isRunning) continue;
      out.add(LlmMessage(role: 'user', content: turn.userPrompt));
      final reply = turn.assistantText.trim();
      if (reply.isNotEmpty) {
        out.add(LlmMessage(role: 'assistant', content: reply));
      }
    }
    return out;
  }

  Future<void> _sendPrompt([String? overridePrompt]) async {
    final prompt = (overridePrompt ?? _inputCtrl.text).trim();
    if (prompt.isEmpty || _isRunning) return;
    if (!_isPrimaryModelConfigured) {
      widget.onOpenSettings();
      return;
    }

    final history = _buildHistoryMessages();
    final runId =
        'agent-${DateTime.now().microsecondsSinceEpoch}-${++_runSeq}';
    final turn = AgentChatTurn(
      id: runId,
      userPrompt: prompt,
      isRunning: true,
    );

    _inputCtrl.clear();
    setState(() {
      _activeRunId = runId;
      _turns.add(turn);
    });
    _scrollToBottom();

    final request = AgentRunRequest(
      runId: runId,
      appDataDir: widget.appDataDir,
      target: widget.target,
      userPrompt: prompt,
      history: history,
      projectContextSummary: widget.projectContextSummaryBuilder?.call(),
      primaryModel: _settings.primaryModel,
      bookkeeperModel: _settings.bookkeeperModel,
      separateBookkeeper: _settings.separateBookkeeper,
      protocol: AgentToolProtocol.auto,
    );

    _runSub = widget.gateway.agentRunTurn(request).listen(
      (AgentStreamEvent event) {
        if (!mounted) return;
        _handleStreamEvent(turn, runId, event);
      },
      onError: (Object err) {
        if (!mounted) return;
        setState(() {
          if (_activeRunId == runId) _activeRunId = null;
          turn.isRunning = false;
          turn.errorMessage = err.toString();
          _finalizePendingActivities(turn, ok: false);
        });
        _scrollToBottom();
      },
      onDone: () {
        if (!mounted) return;
        setState(() {
          if (_activeRunId == runId) _activeRunId = null;
          turn.isRunning = false;
          _finalizePendingActivities(turn, ok: !turn.cancelled && turn.errorMessage == null);
        });
      },
    );
  }

  void _handleStreamEvent(
    AgentChatTurn turn,
    String runId,
    AgentStreamEvent event,
  ) {
    bool mutated = false;
    setState(() {
      switch (event) {
        case AgentStreamEventAssistantDelta(:final delta):
          turn.assistantText += delta;
          break;
        case AgentStreamEventToolCallStarted(:final callId, :final name):
          turn.activities.add(
            AgentActivityRecord(
              id: callId,
              kind: AgentActivityKind.tool,
              name: name,
            ),
          );
          break;
        case AgentStreamEventToolCallFinished(
          :final callId,
          :final name,
          :final ok,
          :final outputJson,
        ):
          final existing = turn.activities
              .where((a) => a.id == callId && a.kind == AgentActivityKind.tool)
              .firstOrNull;
          final preview = _summarizeToolOutput(outputJson);
          if (existing != null) {
            existing.completed = true;
            existing.ok = ok;
            existing.outputPreview = preview;
          } else {
            turn.activities.add(
              AgentActivityRecord(
                id: callId,
                kind: AgentActivityKind.tool,
                name: name,
                completed: true,
                ok: ok,
                outputPreview: preview,
              ),
            );
          }
          break;
        case AgentStreamEventSkillLoaded(:final skillId, :final referencePath):
          turn.activities.add(
            AgentActivityRecord(
              id: 'skill-$skillId-${turn.activities.length}',
              kind: AgentActivityKind.skill,
              name: skillId,
              referencePath: referencePath,
              completed: true,
              ok: true,
            ),
          );
          break;
        case AgentStreamEventSubcallStarted(:final model):
          turn.activities.add(
            AgentActivityRecord(
              id: 'subcall-${turn.activities.length}',
              kind: AgentActivityKind.subcall,
              name: model,
            ),
          );
          break;
        case AgentStreamEventSubcallFinished(:final model, :final ok):
          final pending = turn.activities.reversed
              .where(
                (a) =>
                    a.kind == AgentActivityKind.subcall &&
                    !a.completed &&
                    a.name == model,
              )
              .firstOrNull;
          if (pending != null) {
            pending.completed = true;
            pending.ok = ok;
          } else {
            turn.activities.add(
              AgentActivityRecord(
                id: 'subcall-done-${turn.activities.length}',
                kind: AgentActivityKind.subcall,
                name: model,
                completed: true,
                ok: ok,
              ),
            );
          }
          break;
        case AgentStreamEventTurnChangesReady(:final summary):
          turn.changeSummary = summary;
          if (summary.files.isNotEmpty) {
            mutated = true;
          }
          break;
        case AgentStreamEventDone(
          :final summary,
          :final steps,
          :final stepLimitReached,
        ):
          if (turn.assistantText.trim().isEmpty && summary.trim().isNotEmpty) {
            turn.assistantText = summary;
          }
          turn.steps = steps;
          turn.stepLimitReached = stepLimitReached;
          turn.isRunning = false;
          _finalizePendingActivities(turn, ok: true);
          if (_activeRunId == runId) _activeRunId = null;
          break;
        case AgentStreamEventCancelled():
          turn.cancelled = true;
          turn.isRunning = false;
          _finalizePendingActivities(turn, ok: false);
          if (_activeRunId == runId) _activeRunId = null;
          break;
        case AgentStreamEventError(:final message):
          turn.errorMessage = message;
          turn.isRunning = false;
          _finalizePendingActivities(turn, ok: false);
          if (_activeRunId == runId) _activeRunId = null;
          break;
      }
    });
    if (mutated) {
      widget.onWorkspaceMutated?.call();
    }
    _scrollToBottom();
  }

  String _summarizeToolOutput(String outputJson) {
    final trimmed = outputJson.trim();
    if (trimmed.isEmpty) return '';
    try {
      final decoded = jsonDecode(trimmed);
      if (decoded is Map) {
        final parts = <String>[];
        for (final key in const <String>[
          'path',
          'output_path',
          'skill_id',
          'error',
          'message',
          'chapterPath',
        ]) {
          final v = decoded[key];
          if (v is String && v.trim().isNotEmpty) {
            parts.add(v.trim());
          }
        }
        if (decoded['files'] is List) {
          parts.add('${(decoded['files'] as List).length}');
        }
        if (parts.isNotEmpty) {
          return parts.join(' · ');
        }
      }
    } catch (_) {
      // 非 JSON 输出直接截断展示
    }
    return trimmed.length > 140 ? '${trimmed.substring(0, 140)}…' : trimmed;
  }

  Future<void> _rollbackTurnSummary(AgentTurnChangeSummary summary) async {
    final l10n = AppLocalizations.of(context)!;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        title: Text(l10n.agentRollbackConfirmTitle),
        content: Text(l10n.agentRollbackConfirmBody(summary.files.length)),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(l10n.commonCancel),
          ),
          FilledButton(
            key: const Key('agent-rollback-confirm-btn'),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(l10n.commonConfirm),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    setState(() => _rollingSnapshotId = summary.snapshotId);
    try {
      final res = await widget.gateway.agentRollbackTurn(
        appDataDir: widget.appDataDir,
        target: widget.target,
        snapshotId: summary.snapshotId,
      );
      if (!mounted) return;
      _markSnapshotRolledBack(summary.snapshotId);
      setState(() => _rollingSnapshotId = null);
      widget.onWorkspaceMutated?.call();
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            l10n.agentRollbackSuccessToast(res.restoredPaths.length),
          ),
        ),
      );
    } catch (err) {
      if (!mounted) return;
      setState(() => _rollingSnapshotId = null);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.ideToastOperationError(err.toString()))),
      );
    }
  }

  void _markSnapshotRolledBack(String snapshotId) {
    setState(() {
      for (final turn in _turns) {
        final s = turn.changeSummary;
        if (s != null && s.snapshotId == snapshotId) {
          turn.changeSummary = AgentTurnChangeSummary(
            snapshotId: s.snapshotId,
            createdAt: s.createdAt,
            userPromptPreview: s.userPromptPreview,
            files: s.files,
            rolledBack: true,
          );
        }
      }
    });
  }

  Future<void> _openSkillsSheet() async {
    await showDialog<void>(
      context: context,
      builder: (_) => AgentSkillsSheet(gateway: widget.gateway),
    );
  }

  Future<void> _openHistorySheet() async {
    if (widget.showHeader) {
      await showDialog<void>(
        context: context,
        builder: (_) => AgentHistorySheet(
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          target: widget.target,
          onOpenFile: widget.onOpenFile,
          asDialog: true,
          onRolledBack: (AgentRollbackResult res) {
            _markSnapshotRolledBack(res.snapshotId);
            widget.onWorkspaceMutated?.call();
          },
        ),
      );
      return;
    }
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => AgentHistorySheet(
        gateway: widget.gateway,
        appDataDir: widget.appDataDir,
        target: widget.target,
        onOpenFile: widget.onOpenFile,
        onRolledBack: (AgentRollbackResult res) {
          _markSnapshotRolledBack(res.snapshotId);
          widget.onWorkspaceMutated?.call();
        },
      ),
    );
  }

  void _clearConversation() {
    _cancelActiveRunSilently();
    setState(() => _turns = <AgentChatTurn>[]);
  }

  void _fillQuickPrompt(String text) {
    _inputCtrl.text = text;
    _inputCtrl.selection = TextSelection.collapsed(offset: text.length);
    _inputFocus.requestFocus();
  }

  String _friendlyToolName(AppLocalizations l10n, String rawName) {
    switch (rawName) {
      case 'read_file':
        return l10n.agentToolNameReadFile;
      case 'write_file':
        return l10n.agentToolNameWriteFile;
      case 'edit_file':
        return l10n.agentToolNameEditFile;
      case 'delete_file':
        return l10n.agentToolNameDeleteFile;
      case 'list_files':
        return l10n.agentToolNameListFiles;
      case 'search_files':
        return l10n.agentToolNameSearchFiles;
      case 'list_skills':
        return l10n.agentToolNameListSkills;
      case 'load_skill':
      case 'load_skill_reference':
        return l10n.agentToolNameLoadSkill;
      case 'ygg_check':
        return l10n.agentToolNameCheck;
      case 'ygg_status':
        return l10n.agentToolNameStatus;
      case 'ygg_context':
        return l10n.agentToolNameContext;
      case 'ygg_what_if':
        return l10n.agentToolNameWhatIf;
      case 'ygg_tree':
        return l10n.agentToolNameTree;
      case 'ygg_format':
        return l10n.agentToolNameFormat;
      case 'ygg_migrate':
        return l10n.agentToolNameMigrate;
      case 'ygg_pack':
      case 'ygg_pack_preview':
        return l10n.agentToolNamePack;
      case 'run_isolated_subcall':
        return l10n.agentToolNameSubcall;
      default:
        if (rawName.startsWith('ygg_play_')) return l10n.agentToolNamePlay;
        if (rawName.startsWith('ygg_novel_')) return l10n.agentToolNameNovel;
        return rawName;
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    return Container(
      key: const Key('agent-assistant-panel'),
      color: tokens.canvas,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (widget.showHeader) _buildPanelHeader(context, l10n, tokens),
          Expanded(
            child: ListView(
              controller: _scrollCtrl,
              padding: const EdgeInsets.fromLTRB(12, 12, 12, 16),
              children: <Widget>[
                if (!_isPrimaryModelConfigured) ...<Widget>[
                  _buildModelConfigCard(context, l10n, tokens),
                  const SizedBox(height: 12),
                ],
                if (_turns.isEmpty)
                  _buildQuickStartSection(context, l10n, tokens)
                else
                  for (final turn in _turns) ...<Widget>[
                    _buildTurnBlock(context, l10n, tokens, turn),
                    const SizedBox(height: 14),
                  ],
              ],
            ),
          ),
          _buildComposer(context, l10n, tokens),
        ],
      ),
    );
  }

  Widget _buildPanelHeader(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    return Container(
      height: 36,
      padding: const EdgeInsets.symmetric(horizontal: 10),
      decoration: BoxDecoration(
        color: tokens.surfaceElevated,
        border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
      ),
      child: Row(
        children: <Widget>[
          Icon(YggIcons.bot, size: 15, color: tokens.inkPrimary),
          const SizedBox(width: 6),
          Expanded(
            child: Text(
              l10n.agentPanelTitle,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.titleSmall?.copyWith(
                fontSize: 12.5,
                color: tokens.inkPrimary,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          YggChromeIconButton(
            key: const Key('agent-skills-button'),
            icon: YggIcons.bookOpen,
            tooltip: l10n.agentSkillsBtn,
            size: 26,
            iconSize: 14.5,
            onPressed: _openSkillsSheet,
          ),
          YggChromeIconButton(
            key: const Key('agent-history-button'),
            icon: YggIcons.history,
            tooltip: l10n.agentHistoryBtn,
            size: 26,
            iconSize: 14.5,
            onPressed: _openHistorySheet,
          ),
          if (_turns.isNotEmpty)
            YggChromeIconButton(
              key: const Key('agent-clear-chat-button'),
              icon: YggIcons.trash,
              tooltip: l10n.agentClearChatTooltip,
              size: 26,
              iconSize: 14,
              onPressed: _clearConversation,
            ),
          if (widget.onCollapse != null)
            YggChromeIconButton(
              key: const Key('agent-collapse-button'),
              icon: YggIcons.close,
              tooltip: l10n.agentCollapseTooltip,
              size: 26,
              iconSize: 14.5,
              onPressed: widget.onCollapse,
            ),
        ],
      ),
    );
  }

  Widget _buildModelConfigCard(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    return YggCard(
      backgroundColor: tokens.surfaceElevated,
      borderColor: tokens.borderSubtle,
      padding: const EdgeInsets.all(12),
      child: Column(
        key: const Key('agent-model-config-card'),
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            l10n.playModelNotConfiguredTitle,
            style: Theme.of(context).textTheme.titleSmall?.copyWith(
              color: tokens.inkPrimary,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            l10n.agentModelNotConfiguredBody,
            style: Theme.of(context).textTheme.bodySmall?.copyWith(
              color: tokens.inkSecondary,
            ),
          ),
          const SizedBox(height: 10),
          FilledButton.icon(
            key: const Key('agent-configure-model-btn'),
            onPressed: widget.onOpenSettings,
            icon: const Icon(YggIcons.sliders, size: 14.5),
            label: Text(l10n.playGoConfigureModel),
          ),
        ],
      ),
    );
  }

  Widget _buildQuickStartSection(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final groups = <({String title, IconData icon, List<String> prompts})>[
      (
        title: l10n.agentQuickGroupWorld,
        icon: YggIcons.world,
        prompts: <String>[
          l10n.agentQuickPromptWorldCheck,
          l10n.agentQuickPromptWorldRole,
        ],
      ),
      (
        title: l10n.agentQuickGroupNovel,
        icon: YggIcons.novel,
        prompts: <String>[
          l10n.agentQuickPromptNovelOutline,
          l10n.agentQuickPromptNovelReview,
        ],
      ),
      (
        title: l10n.agentQuickGroupPlay,
        icon: YggIcons.play,
        prompts: <String>[
          l10n.agentQuickPromptPlayStatus,
          l10n.agentQuickPromptPlayAdapt,
        ],
      ),
    ];

    return Column(
      key: const Key('agent-quick-start'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Text(
          l10n.agentQuickStartHeading,
          style: Theme.of(context).textTheme.labelMedium?.copyWith(
            color: tokens.inkSecondary,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 10),
        for (final group in groups) ...<Widget>[
          Row(
            children: <Widget>[
              Icon(group.icon, size: 13.5, color: tokens.inkSecondary),
              const SizedBox(width: 6),
              Text(
                group.title,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: tokens.inkSecondary,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          for (final prompt in group.prompts)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Material(
                color: tokens.surface,
                borderRadius: BorderRadius.circular(YggRadii.sm),
                child: InkWell(
                  borderRadius: BorderRadius.circular(YggRadii.sm),
                  hoverColor: tokens.surfaceElevated,
                  onTap: () => _fillQuickPrompt(prompt),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 8,
                    ),
                    child: Text(
                      prompt,
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: tokens.inkPrimary,
                        height: 1.4,
                      ),
                    ),
                  ),
                ),
              ),
            ),
          const SizedBox(height: 8),
        ],
      ],
    );
  }

  Widget _buildTurnBlock(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    AgentChatTurn turn,
  ) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        // 用户输入引用块
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          decoration: BoxDecoration(
            color: tokens.surfaceSubtle,
            borderRadius: BorderRadius.circular(YggRadii.sm),
            border: Border(
              left: BorderSide(color: tokens.accentPrimary, width: 2),
            ),
          ),
          child: Text(
            turn.userPrompt,
            style: Theme.of(context).textTheme.bodySmall?.copyWith(
              color: tokens.inkPrimary,
              height: 1.5,
            ),
          ),
        ),
        if (turn.activities.isNotEmpty) ...<Widget>[
          const SizedBox(height: 8),
          for (final act in turn.activities)
            Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: _AgentActivityRow(
                record: act,
                friendlyToolName: act.kind == AgentActivityKind.tool
                    ? _friendlyToolName(l10n, act.name)
                    : act.name,
              ),
            ),
        ],
        if (turn.assistantText.isNotEmpty) ...<Widget>[
          const SizedBox(height: 8),
          SelectableText(
            turn.assistantText,
            style: Theme.of(context).textTheme.bodyMedium?.copyWith(
              color: tokens.inkPrimary,
              fontSize: 13.5,
              height: 1.65,
            ),
          ),
        ] else if (turn.isRunning) ...<Widget>[
          const SizedBox(height: 8),
          Row(
            children: <Widget>[
              SizedBox(
                width: 13,
                height: 13,
                child: CircularProgressIndicator(
                  strokeWidth: 1.8,
                  color: tokens.inkSecondary,
                ),
              ),
              const SizedBox(width: 8),
              Text(
                l10n.agentRunningStatus,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: tokens.inkSecondary,
                ),
              ),
            ],
          ),
        ],
        if (turn.changeSummary != null &&
            turn.changeSummary!.files.isNotEmpty) ...<Widget>[
          const SizedBox(height: 10),
          AgentChangeReviewCard(
            summary: turn.changeSummary!,
            rollingBack: _rollingSnapshotId == turn.changeSummary!.snapshotId,
            onOpenFile: widget.onOpenFile,
            onRollback: () => _rollbackTurnSummary(turn.changeSummary!),
          ),
        ],
        if (turn.errorMessage != null) ...<Widget>[
          const SizedBox(height: 8),
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: tokens.semanticError.withValues(alpha: 0.08),
              borderRadius: BorderRadius.circular(YggRadii.sm),
            ),
            child: Text(
              turn.errorMessage!,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: tokens.semanticError,
              ),
            ),
          ),
        ],
        if (turn.cancelled) ...<Widget>[
          const SizedBox(height: 6),
          Text(
            l10n.agentCancelledNotice,
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
              color: tokens.inkTertiary,
            ),
          ),
        ] else if (!turn.isRunning && turn.steps != null) ...<Widget>[
          const SizedBox(height: 6),
          Wrap(
            spacing: 8,
            runSpacing: 4,
            children: <Widget>[
              Text(
                l10n.agentStepSummary(turn.steps!),
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  fontSize: 10.5,
                  color: tokens.inkTertiary,
                ),
              ),
              if (turn.stepLimitReached)
                Text(
                  l10n.agentStepLimitReached,
                  style: Theme.of(context).textTheme.labelSmall?.copyWith(
                    fontSize: 10.5,
                    color: tokens.semanticWarning,
                  ),
                ),
            ],
          ),
        ],
      ],
    );
  }

  Widget _buildComposerFooterLeading(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final p = _settings.primaryModel;
    final currentModel = p.model.trim();
    final canRefresh = p.baseUrl.trim().isNotEmpty;
    final modelIds = <String>[
      if (currentModel.isNotEmpty && !p.availableModels.contains(currentModel))
        currentModel,
      ...p.availableModels,
    ];

    final modelOptions = <YggDropdownOption<String>>[
      if (modelIds.isEmpty)
        YggDropdownOption<String>(
          value: '',
          label: l10n.agentModelUnset,
          itemKey: const Key('agent-model-opt-unset'),
        )
      else
        for (final id in modelIds)
          YggDropdownOption<String>(
            value: id,
            label: id,
            itemKey: Key('agent-model-opt-$id'),
          ),
      if (canRefresh)
        YggDropdownOption<String>(
          value: '__refresh__',
          label: l10n.agentModelRefreshAction,
          icon: YggIcons.refresh,
          itemKey: const Key('agent-model-opt-refresh'),
        ),
    ];

    final effortValue = _normalizeEffort(p.reasoningEffort) ?? '';

    return Row(
      children: <Widget>[
        Flexible(
          child: YggCompactDropdown<String>(
            key: const Key('agent-model-dropdown'),
            ghost: true,
            value: currentModel.isNotEmpty
                ? currentModel
                : (modelIds.isNotEmpty ? modelIds.first : ''),
            tooltip: l10n.agentModelDropdownTooltip,
            maxWidth: 168,
            height: 26,
            options: modelOptions,
            onSelected: (String value) {
              if (value == '__refresh__') {
                unawaited(_refreshAvailableModels(silent: false));
                return;
              }
              if (value.isEmpty) {
                widget.onOpenSettings();
                return;
              }
              _updatePrimaryModel(model: value);
            },
          ),
        ),
        const SizedBox(width: 2),
        YggCompactDropdown<String>(
          key: const Key('agent-effort-dropdown'),
          ghost: true,
          value: effortValue,
          tooltip: l10n.agentEffortDropdownTooltip,
          maxWidth: 72,
          height: 26,
          options: <YggDropdownOption<String>>[
            YggDropdownOption<String>(
              value: '',
              label: l10n.reasoningEffortDefault,
              itemKey: const Key('agent-effort-opt-default'),
            ),
            YggDropdownOption<String>(
              value: 'low',
              label: l10n.reasoningEffortLow,
              itemKey: const Key('agent-effort-opt-low'),
            ),
            YggDropdownOption<String>(
              value: 'medium',
              label: l10n.reasoningEffortMedium,
              itemKey: const Key('agent-effort-opt-medium'),
            ),
            YggDropdownOption<String>(
              value: 'high',
              label: l10n.reasoningEffortHigh,
              itemKey: const Key('agent-effort-opt-high'),
            ),
          ],
          onSelected: (String value) {
            _updatePrimaryModel(
              reasoningEffort: value.isEmpty ? null : value,
              updateEffort: true,
            );
          },
        ),
        if (_refreshingModels) ...<Widget>[
          const SizedBox(width: 6),
          SizedBox(
            width: 12,
            height: 12,
            child: CircularProgressIndicator(
              strokeWidth: 1.6,
              color: tokens.inkSecondary,
            ),
          ),
        ],
      ],
    );
  }

  Widget _buildComposer(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final onPrimary = Theme.of(context).colorScheme.onPrimary;
    final actionButton = _isRunning
        ? Tooltip(
            message: l10n.agentStopAction,
            child: Material(
              color: tokens.semanticError,
              borderRadius: BorderRadius.circular(YggRadii.sm),
              child: InkWell(
                key: const Key('agent-stop-button'),
                borderRadius: BorderRadius.circular(YggRadii.sm),
                onTap: _stopActiveRun,
                child: SizedBox(
                  width: 28,
                  height: 28,
                  child: Icon(YggIcons.stop, size: 13, color: onPrimary),
                ),
              ),
            ),
          )
        : Tooltip(
            message: l10n.agentSendTooltip,
            child: Material(
              color: tokens.accentPrimary,
              borderRadius: BorderRadius.circular(YggRadii.sm),
              child: InkWell(
                key: const Key('agent-send-button'),
                borderRadius: BorderRadius.circular(YggRadii.sm),
                onTap: _sendPrompt,
                child: SizedBox(
                  width: 28,
                  height: 28,
                  child: Icon(YggIcons.arrowUp, size: 15, color: onPrimary),
                ),
              ),
            ),
          );

    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(10, 6, 10, 10),
        child: YggUnifiedComposer(
          key: const Key('agent-unified-composer'),
          fieldKey: const Key('agent-prompt-input'),
          controller: _inputCtrl,
          focusNode: _inputFocus,
          hintText: l10n.agentInputHint,
          minLines: 2,
          maxLines: 5,
          onSubmit: _sendPrompt,
          leadingFooter: _buildComposerFooterLeading(context, l10n, tokens),
          trailingFooter: actionButton,
        ),
      ),
    );
  }
}

class _AgentActivityRow extends StatefulWidget {
  const _AgentActivityRow({
    required this.record,
    required this.friendlyToolName,
  });

  final AgentActivityRecord record;
  final String friendlyToolName;

  @override
  State<_AgentActivityRow> createState() => _AgentActivityRowState();
}

class _AgentActivityRowState extends State<_AgentActivityRow> {
  bool _expanded = false;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final rec = widget.record;

    final String label;
    final IconData icon;
    final Color iconColor;

    switch (rec.kind) {
      case AgentActivityKind.skill:
        final friendlySkill = localizedSkillDisplayName(l10n, rec.name);
        label = l10n.agentSkillLoadedTag(
          rec.referencePath != null && rec.referencePath!.isNotEmpty
              ? '$friendlySkill（${rec.referencePath}）'
              : friendlySkill,
        );
        icon = YggIcons.bookOpen;
        iconColor = tokens.inkSecondary;
        break;
      case AgentActivityKind.subcall:
        if (!rec.completed) {
          label = l10n.agentSubcallRunning(rec.name);
          icon = YggIcons.sliders;
          iconColor = tokens.inkSecondary;
        } else if (rec.ok) {
          label = l10n.agentSubcallDone(rec.name);
          icon = YggIcons.success;
          iconColor = tokens.inkSecondary;
        } else {
          label = l10n.agentSubcallFailed(rec.name);
          icon = YggIcons.error;
          iconColor = tokens.semanticError;
        }
        break;
      case AgentActivityKind.tool:
        if (!rec.completed) {
          label = l10n.agentToolRunning(widget.friendlyToolName);
          icon = YggIcons.tools;
          iconColor = tokens.inkSecondary;
        } else if (rec.ok) {
          label = l10n.agentToolSuccess(widget.friendlyToolName);
          icon = YggIcons.check;
          iconColor = tokens.inkSecondary;
        } else {
          label = l10n.agentToolFailed(widget.friendlyToolName);
          icon = YggIcons.error;
          iconColor = tokens.semanticError;
        }
        break;
    }

    final hasDetails = rec.outputPreview.trim().isNotEmpty;

    return Container(
      decoration: BoxDecoration(
        color: tokens.surfaceSubtle,
        borderRadius: BorderRadius.circular(YggRadii.sm),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          InkWell(
            borderRadius: BorderRadius.circular(YggRadii.sm),
            onTap: hasDetails
                ? () => setState(() => _expanded = !_expanded)
                : null,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
              child: Row(
                children: <Widget>[
                  if (!rec.completed)
                    SizedBox(
                      width: 12,
                      height: 12,
                      child: CircularProgressIndicator(
                        strokeWidth: 1.6,
                        color: tokens.inkSecondary,
                      ),
                    )
                  else
                    Icon(icon, size: 13, color: iconColor),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        fontSize: 11.5,
                        color: tokens.inkSecondary,
                      ),
                    ),
                  ),
                  if (hasDetails)
                    Icon(
                      _expanded ? YggIcons.chevronDown : YggIcons.chevronRight,
                      size: 13,
                      color: tokens.inkTertiary,
                    ),
                ],
              ),
            ),
          ),
          if (_expanded && hasDetails)
            Padding(
              padding: const EdgeInsets.fromLTRB(26, 0, 8, 6),
              child: Text(
                rec.outputPreview,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  fontSize: 10.5,
                  color: tokens.inkTertiary,
                  fontFamily: 'Menlo',
                  fontFamilyFallback: kYggMonoFontFallback,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// 移动端全屏呼出式内置 AI 助手页面（绑定受管作品，不暴露终端或 YAML 源码编辑器）。
class AgentMobileAssistantPage extends StatefulWidget {
  const AgentMobileAssistantPage({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.worldId,
    required this.settings,
    required this.onOpenSettings,
    this.onSettingsUpdated,
    this.projectContextSummaryBuilder,
    this.onWorkspaceMutated,
    this.initialTurns,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final String worldId;
  final AppSettings settings;
  final VoidCallback onOpenSettings;
  final ValueChanged<AppSettings>? onSettingsUpdated;
  final String? Function()? projectContextSummaryBuilder;
  final VoidCallback? onWorkspaceMutated;
  final List<AgentChatTurn>? initialTurns;

  @override
  State<AgentMobileAssistantPage> createState() =>
      _AgentMobileAssistantPageState();
}

class _AgentMobileAssistantPageState extends State<AgentMobileAssistantPage> {
  late AppSettings _settings;

  @override
  void initState() {
    super.initState();
    _settings = widget.settings;
  }

  @override
  void didUpdateWidget(covariant AgentMobileAssistantPage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.settings != widget.settings) {
      _settings = widget.settings;
    }
  }

  void _handleSettingsUpdated(AppSettings next) {
    setState(() => _settings = next);
    widget.onSettingsUpdated?.call(next);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final target = AgentProjectTarget.managedWorld(
      appDataDir: widget.appDataDir,
      worldId: widget.worldId,
    );

    return Scaffold(
      key: const Key('agent-mobile-assistant-page'),
      backgroundColor: tokens.canvas,
      appBar: AppBar(
        titleSpacing: 0,
        title: Row(
          children: <Widget>[
            Icon(YggIcons.bot, size: 18, color: tokens.inkPrimary),
            const SizedBox(width: 8),
            Text(
              l10n.agentPanelTitle,
              style: Theme.of(context).textTheme.titleMedium,
            ),
          ],
        ),
        actions: <Widget>[
          IconButton(
            key: const Key('agent-mobile-skills-btn'),
            tooltip: l10n.agentSkillsBtn,
            onPressed: () => showDialog<void>(
              context: context,
              builder: (_) => AgentSkillsSheet(gateway: widget.gateway),
            ),
            icon: const Icon(YggIcons.bookOpen, size: 18),
          ),
          IconButton(
            key: const Key('agent-mobile-history-btn'),
            tooltip: l10n.agentHistoryBtn,
            onPressed: () => showModalBottomSheet<void>(
              context: context,
              isScrollControlled: true,
              backgroundColor: Colors.transparent,
              builder: (_) => AgentHistorySheet(
                gateway: widget.gateway,
                appDataDir: widget.appDataDir,
                target: target,
                onRolledBack: (_) => widget.onWorkspaceMutated?.call(),
              ),
            ),
            icon: const Icon(YggIcons.history, size: 18),
          ),
        ],
      ),
      body: AgentAssistantPanel(
        gateway: widget.gateway,
        appDataDir: widget.appDataDir,
        target: target,
        settings: _settings,
        onOpenSettings: widget.onOpenSettings,
        onSettingsUpdated: _handleSettingsUpdated,
        projectContextSummaryBuilder: widget.projectContextSummaryBuilder,
        onWorkspaceMutated: widget.onWorkspaceMutated,
        showHeader: false,
        initialTurns: widget.initialTurns,
      ),
    );
  }
}
