import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';

import '../../app.dart';
import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/cli_agent_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';
import '../../widgets/model_effort_controls.dart';
import '../../widgets/ygg_markdown_view.dart';
import 'agent_change_review_card.dart';
import 'agent_sessions_sheet.dart';
import 'agent_skills_sheet.dart';
import 'agent_user_input_card.dart';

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

/// 一轮内联权限确认卡片状态。
class AgentApprovalItem {
  AgentApprovalItem({
    required this.approvalId,
    required this.title,
    required this.options,
    this.resolvedOptionId,
    this.resolvedLabel,
    this.submitting = false,
    this.cancelled = false,
  });

  final String approvalId;
  final String title;
  final List<AgentApprovalOptionModel> options;
  String? resolvedOptionId;
  String? resolvedLabel;
  bool submitting;
  bool cancelled;

  bool get isPending => resolvedOptionId == null && !cancelled;
}

/// 一轮用户指令与内置 AI 助手的响应聚合。
class AgentChatTurn {
  AgentChatTurn({
    required this.id,
    required this.userPrompt,
    this.assistantText = '',
    this.thoughtText = '',
    List<AgentActivityRecord>? activities,
    List<AgentApprovalItem>? approvals,
    List<AgentUserInputItem>? userInputs,
    this.changeSummary,
    this.steps,
    this.stepLimitReached = false,
    this.cancelled = false,
    this.errorMessage,
    this.isRunning = false,
  }) : activities = activities ?? <AgentActivityRecord>[],
       approvals = approvals ?? <AgentApprovalItem>[],
       userInputs = userInputs ?? <AgentUserInputItem>[];

  final String id;
  final String userPrompt;
  String assistantText;
  String thoughtText;
  final List<AgentActivityRecord> activities;
  final List<AgentApprovalItem> approvals;
  final List<AgentUserInputItem> userInputs;
  AgentTurnChangeSummary? changeSummary;
  int? steps;
  bool stepLimitReached;
  bool cancelled;
  String? errorMessage;
  bool isRunning;
}

/// 允许宿主工作台向内置 AI 助手输入框预填提示词（仅填入并聚焦，绝不自动发送），或转发多会话操作。
class AgentAssistantController extends ChangeNotifier {
  String? _pendingPrefill;
  String? _selectedPlainText;
  Future<void> Function()? _createNewSession;
  Future<void> Function()? _openSessionsSheet;

  String? get selectedPlainText => _selectedPlainText;

  void _setSelectedPlainText(String? text) {
    _selectedPlainText = (text != null && text.isNotEmpty) ? text : null;
  }

  void _attach({
    required Future<void> Function() createNewSession,
    required Future<void> Function() openSessionsSheet,
  }) {
    _createNewSession = createNewSession;
    _openSessionsSheet = openSessionsSheet;
  }

  void _detach() {
    _createNewSession = null;
    _openSessionsSheet = null;
    _selectedPlainText = null;
  }

  void prefillPrompt(String text) {
    _pendingPrefill = text;
    notifyListeners();
  }

  String? consumePendingPrefill() {
    final text = _pendingPrefill;
    _pendingPrefill = null;
    return text;
  }

  Future<void> createNewSession() async => _createNewSession?.call();
  Future<void> openSessionsSheet() async => _openSessionsSheet?.call();
}

/// 桌面右侧可收折面板与移动端呼出页共用的内置 AI 助手核心组件。
///
/// 严格落实：
/// - 暖纸亮 / 深炭暗无边框平面书页风 + 纯墨白主强调；
/// - 点击停止、切换作品或组件 `dispose()` 时显式调用 `gateway.agentCancelRun(runId)`；
/// - 内置技能只读目录（3 板块 15 项）、轮次文件改动审阅卡片与撤销。
class AgentAssistantPanel extends StatefulWidget {
  const AgentAssistantPanel({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.target,
    required this.settings,
    required this.onOpenSettings,
    this.controller,
    this.onSettingsUpdated,
    this.projectContextSummaryBuilder,
    this.onOpenFile,
    this.onWorkspaceMutated,
    this.onCollapse,
    this.showHeader = true,
    this.isVisible = true,
    this.initialTurns,
    this.cliDesktopOverride,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final AgentProjectTarget target;
  final AppSettings settings;
  final VoidCallback onOpenSettings;
  final AgentAssistantController? controller;
  final ValueChanged<AppSettings>? onSettingsUpdated;
  final String? Function()? projectContextSummaryBuilder;
  final ValueChanged<String>? onOpenFile;
  final VoidCallback? onWorkspaceMutated;
  final VoidCallback? onCollapse;
  final bool showHeader;
  final bool isVisible;
  final List<AgentChatTurn>? initialTurns;
  final bool? cliDesktopOverride;

  @override
  State<AgentAssistantPanel> createState() => _AgentAssistantPanelState();
}

class _AgentAssistantPanelState extends State<AgentAssistantPanel> {
  final TextEditingController _inputCtrl = TextEditingController();
  final FocusNode _inputFocus = FocusNode();
  final GlobalKey<SelectionAreaState> _selectionAreaKey =
      GlobalKey<SelectionAreaState>();
  final FocusNode _selectionFocus = FocusNode();
  final ScrollController _scrollCtrl = ScrollController();
  String? _selectedPlainText;

  bool _stickToBottom = true;
  bool _isProgrammaticScroll = false;
  bool _scrollFrameScheduled = false;
  bool _scrollFrameForce = false;

  late AppSettings _settings;
  CliAgentsConfigModel _cliConfig = CliAgentsConfigModel.defaults();
  ChangeNotifier? _cliNotifier;
  late List<AgentChatTurn> _turns;
  String? _activeSessionId;
  String? _activeRunId;
  String? _stoppingRunId;
  AgentChatTurn? _activeTurn;
  StreamSubscription<AgentStreamEvent>? _runSub;
  StreamSubscription<AgentStreamEvent>? _drainingSub;
  String? _rollingSnapshotId;
  int _runSeq = 0;
  int _sessionLoadSeq = 0;

  bool get _isRunning => _activeRunId != null || _stoppingRunId != null;

  bool get _isDesktopCliSupported => isCliAgentDesktopSupported(
    override: widget.cliDesktopOverride,
    targetPlatform: mounted ? Theme.of(context).platform : null,
  );

  bool get _isPrimaryModelConfigured => isRoleModelConfigured(
    settings: _settings,
    cliConfig: _cliConfig,
    role: CliRoleSlot.primary,
    isDesktop: _isDesktopCliSupported,
  );

  bool get _useCliBackend => _isDesktopCliSupported && _cliConfig.isPrimaryCli;

  @override
  void initState() {
    super.initState();
    _scrollCtrl.addListener(_onScrollChanged);
    _settings = widget.settings;
    _bindCliNotifier();
    _cliConfig =
        CliAgentsConfigStore.peek(widget.gateway, widget.appDataDir) ??
        CliAgentsConfigModel.defaults();
    unawaited(_loadCliConfig());
    _turns = widget.initialTurns != null
        ? List<AgentChatTurn>.from(widget.initialTurns!)
        : <AgentChatTurn>[];
    if (widget.initialTurns == null) {
      unawaited(_bootstrapLatestSession());
    }
    widget.controller?.addListener(_onControllerUpdated);
    widget.controller?._attach(
      createNewSession: _createNewSession,
      openSessionsSheet: _openSessionsSheet,
    );
    final pending = widget.controller?.consumePendingPrefill();
    if (pending != null && pending.isNotEmpty) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _fillQuickPrompt(pending);
      });
    }
  }

  @override
  void didUpdateWidget(covariant AgentAssistantPanel oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!identical(oldWidget.gateway, widget.gateway)) {
      _cliNotifier?.removeListener(_onCliConfigChanged);
      _bindCliNotifier();
      _cliConfig =
          CliAgentsConfigStore.peek(widget.gateway, widget.appDataDir) ??
          CliAgentsConfigModel.defaults();
      unawaited(_loadCliConfig());
    } else if (oldWidget.appDataDir != widget.appDataDir) {
      _cliConfig =
          CliAgentsConfigStore.peek(widget.gateway, widget.appDataDir) ??
          CliAgentsConfigModel.defaults();
      unawaited(_loadCliConfig());
    }
    if (oldWidget.controller != widget.controller) {
      oldWidget.controller?.removeListener(_onControllerUpdated);
      oldWidget.controller?._detach();
      widget.controller?.addListener(_onControllerUpdated);
      widget.controller?._attach(
        createNewSession: _createNewSession,
        openSessionsSheet: _openSessionsSheet,
      );
      widget.controller?._setSelectedPlainText(_selectedPlainText);
      _onControllerUpdated();
    }
    if (oldWidget.settings != widget.settings) {
      _settings = widget.settings;
    }
    if (!oldWidget.isVisible && widget.isVisible && _stickToBottom) {
      _scheduleScrollToBottom(force: true);
    }
    if (!_sameTarget(oldWidget.target, widget.target)) {
      _cancelActiveRunSilently();
      _clearTrackedSelection();
      _sessionLoadSeq++;
      setState(() {
        _activeSessionId = null;
        _turns = <AgentChatTurn>[];
        _rollingSnapshotId = null;
      });
      _scheduleScrollToBottom(force: true);
      unawaited(_bootstrapLatestSession());
    }
  }

  void _bindCliNotifier() {
    final next = CliAgentsConfigStore.notifierFor(widget.gateway);
    _cliNotifier = next;
    next.addListener(_onCliConfigChanged);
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

  Future<void> _bootstrapLatestSession() async {
    final seq = ++_sessionLoadSeq;
    try {
      final raw = await widget.gateway.agentListSessions(
        appDataDir: widget.appDataDir,
        target: widget.target,
      );
      if (!mounted ||
          seq != _sessionLoadSeq ||
          _activeSessionId != null ||
          _turns.isNotEmpty ||
          _isRunning) {
        return;
      }
      final list = AgentSessionSummaryModel.parseList(raw);
      if (list.isEmpty) return;
      await _loadSessionById(list.first.sessionId, expectedSeq: seq);
    } catch (_) {
      // 无历史会话或读取失败时保持当前空白起步态
    }
  }

  Future<void> _loadSessionById(String sessionId, {int? expectedSeq}) async {
    final seq = expectedSeq ?? ++_sessionLoadSeq;
    try {
      final raw = await widget.gateway.agentLoadSession(
        appDataDir: widget.appDataDir,
        target: widget.target,
        sessionId: sessionId,
      );
      if (!mounted || seq != _sessionLoadSeq) return;
      if (expectedSeq != null &&
          (_activeSessionId != null || _turns.isNotEmpty || _isRunning)) {
        return;
      }
      final transcript = AgentSessionTranscriptModel.fromJsonString(raw);
      final restoredTurns = transcript.turns.map(_turnFromSaved).toList();
      _clearTrackedSelection();
      setState(() {
        _activeSessionId = transcript.session.sessionId;
        _turns = restoredTurns;
      });
      _scheduleScrollToBottom(force: true);
    } catch (err) {
      if (!mounted || expectedSeq != null) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(err.toString())),
      );
    }
  }

  AgentChatTurn _turnFromSaved(AgentSavedTurnModel saved) {
    final activities = saved.activities
        .map(
          (AgentSavedActivityModel a) => AgentActivityRecord(
            id: a.id,
            kind: switch (a.kind) {
              'skill' => AgentActivityKind.skill,
              'subcall' => AgentActivityKind.subcall,
              _ => AgentActivityKind.tool,
            },
            name: a.name,
            referencePath: a.referencePath,
            completed: a.completed,
            ok: a.ok,
            outputPreview: a.outputPreview,
          ),
        )
        .toList();
    return AgentChatTurn(
      id: saved.turnId,
      userPrompt: saved.userPrompt,
      assistantText: saved.assistantText,
      thoughtText: saved.thoughtText,
      activities: activities,
      changeSummary: saved.changeSummary,
      steps: saved.steps,
      stepLimitReached: saved.stepLimitReached,
      cancelled: saved.cancelled,
      errorMessage: saved.errorMessage,
      isRunning: false,
    );
  }

  Future<void> _createNewSession() async {
    _cancelActiveRunSilently();
    _clearTrackedSelection();
    _sessionLoadSeq++;
    setState(() {
      _activeSessionId = null;
      _turns = <AgentChatTurn>[];
    });
    _scheduleScrollToBottom(force: true);
    try {
      final useCli = _useCliBackend;
      final options = <String, dynamic>{
        'backend': useCli ? kCliBackendCli : kCliBackendApi,
        if (useCli) 'cli_preset_id': _cliConfig.primaryCli.presetId,
        if (useCli) 'cli_adapter': _cliConfig.primaryCli.adapter,
        if (useCli && _cliConfig.primaryCli.model.trim().isNotEmpty)
          'model': _cliConfig.primaryCli.model.trim(),
        if (!useCli && _settings.primaryModel.model.trim().isNotEmpty)
          'model': _settings.primaryModel.model.trim(),
        if (useCli && _cliConfig.primaryCli.thoughtLevel.trim().isNotEmpty)
          'thought_level': _cliConfig.primaryCli.thoughtLevel.trim(),
        if (useCli) 'permission_mode': _cliConfig.permissionMode,
      };
      final raw = await widget.gateway.agentCreateSession(
        appDataDir: widget.appDataDir,
        target: widget.target,
        optionsJson: jsonEncode(options),
      );
      if (!mounted) return;
      final created = AgentSessionSummaryModel.fromJsonString(raw);
      if (_turns.isEmpty && _activeSessionId == null) {
        setState(() => _activeSessionId = created.sessionId);
      }
    } catch (_) {
      // 发送首条消息时会按需自动创建会话
    }
  }

  Future<void> _openSessionsSheet() async {
    final selected = widget.showHeader
        ? await showDialog<AgentSessionSummaryModel>(
            context: context,
            builder: (_) => AgentSessionsSheet(
              gateway: widget.gateway,
              appDataDir: widget.appDataDir,
              target: widget.target,
              activeSessionId: _activeSessionId,
              asDialog: true,
              onCreateSession: _createNewSession,
              onSessionsDeleted: _handleSessionsDeleted,
            ),
          )
        : await showModalBottomSheet<AgentSessionSummaryModel>(
            context: context,
            isScrollControlled: true,
            backgroundColor: Colors.transparent,
            builder: (_) => AgentSessionsSheet(
              gateway: widget.gateway,
              appDataDir: widget.appDataDir,
              target: widget.target,
              activeSessionId: _activeSessionId,
              onCreateSession: _createNewSession,
              onSessionsDeleted: _handleSessionsDeleted,
            ),
          );
    if (selected == null || !mounted) return;
    _cancelActiveRunSilently();
    await _loadSessionById(selected.sessionId);
  }

  void _handleSessionsDeleted(List<String> deletedIds) {
    if (_activeSessionId != null && deletedIds.contains(_activeSessionId)) {
      _cancelActiveRunSilently();
      _clearTrackedSelection();
      _sessionLoadSeq++;
      setState(() {
        _activeSessionId = null;
        _turns = <AgentChatTurn>[];
      });
      _scheduleScrollToBottom(force: true);
    }
  }

  void _onControllerUpdated() {
    final pending = widget.controller?.consumePendingPrefill();
    if (pending == null || pending.isEmpty || !mounted) return;
    _fillQuickPrompt(pending);
  }

  void _handleSettingsUpdated(AppSettings next) {
    setState(() => _settings = next);
    widget.onSettingsUpdated?.call(next);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final globalSettings = YggSettingsScope.maybeOf(context);
    if (globalSettings != null) {
      _settings = globalSettings;
    }
  }

  @override
  void dispose() {
    _cliNotifier?.removeListener(_onCliConfigChanged);
    widget.controller?.removeListener(_onControllerUpdated);
    widget.controller?._detach();
    _cancelActiveRunSilently();
    _scrollCtrl.removeListener(_onScrollChanged);
    _inputCtrl.dispose();
    _inputFocus.dispose();
    _selectionFocus.dispose();
    _scrollCtrl.dispose();
    super.dispose();
  }

  void _clearTrackedSelection() {
    _selectedPlainText = null;
    widget.controller?._setSelectedPlainText(null);
  }

  void _handleSelectionChanged(SelectedContent? content) {
    final next = content?.plainText;
    final normalized = (next != null && next.isNotEmpty) ? next : null;
    if (_selectedPlainText == normalized) return;
    if (mounted) {
      setState(() => _selectedPlainText = normalized);
    } else {
      _selectedPlainText = normalized;
    }
    widget.controller?._setSelectedPlainText(normalized);
  }

  Future<void> _handleSelectionSecondaryTapDown(TapDownDetails details) async {
    final captured = _selectedPlainText;
    if (captured == null || captured.isEmpty) return;
    final l10n = AppLocalizations.of(context)!;
    final overlay =
        Overlay.of(context).context.findRenderObject() as RenderBox?;
    if (overlay == null) return;
    final pos = details.globalPosition;
    final choice = await showMenu<String>(
      context: context,
      position: RelativeRect.fromRect(
        Rect.fromPoints(pos, pos),
        Offset.zero & overlay.size,
      ),
      items: <PopupMenuEntry<String>>[
        PopupMenuItem<String>(
          key: const Key('agent-selection-menu-copy'),
          value: 'copy',
          child: Text(l10n.menuEditCopy),
        ),
        PopupMenuItem<String>(
          key: const Key('agent-selection-menu-select-all'),
          value: 'select_all',
          child: Text(l10n.menuEditSelectAll),
        ),
      ],
    );
    if (!mounted || choice == null) return;
    if (choice == 'copy') {
      await Clipboard.setData(ClipboardData(text: captured));
    } else if (choice == 'select_all') {
      _selectionAreaKey.currentState?.selectableRegion.selectAll(
        SelectionChangedCause.toolbar,
      );
    }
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
    final runId = _activeRunId ?? _stoppingRunId;
    _activeRunId = null;
    _stoppingRunId = null;
    _activeTurn = null;
    if (runId != null) {
      unawaited(widget.gateway.agentCancelRun(runId).catchError((_) => false));
    }
    final sub = _runSub;
    _runSub = null;
    if (sub != null) {
      unawaited(sub.cancel());
    }
    final draining = _drainingSub;
    _drainingSub = null;
    if (draining != null) {
      unawaited(draining.cancel());
    }
  }

  void _finalizePendingActivities(AgentChatTurn turn, {required bool ok}) {
    for (final act in turn.activities) {
      if (!act.completed) {
        act.completed = true;
        act.ok = ok;
      }
    }
    for (final approval in turn.approvals) {
      if (approval.isPending) {
        approval.cancelled = true;
        approval.submitting = false;
      }
    }
    for (final input in turn.userInputs) {
      if (input.isPending || input.isSubmitting) {
        input.status = AgentUserInputStatus.cancelled;
      }
    }
  }

  Future<void> _stopActiveRun() async {
    final runId = _activeRunId;
    final turn = _activeTurn;
    final sub = _runSub;
    if (runId == null || _stoppingRunId == runId) return;
    _stoppingRunId = runId;
    if (mounted) setState(() {});
    try {
      await widget.gateway.agentCancelRun(runId);
    } catch (_) {
      // 忽略已自然结束的 run 取消异常
    } finally {
      if (_runSub == sub) {
        _runSub = null;
        // 若后台流尚未关闭，暂留为仅接收本轮 TurnChangesReady 尾包的排空订阅，下一次发送或销毁时清理
        if (sub != null && turn != null) {
          final prevDraining = _drainingSub;
          _drainingSub = sub;
          if (prevDraining != null && !identical(prevDraining, sub)) {
            unawaited(prevDraining.cancel());
          }
        }
      }
      if (_activeRunId == runId) _activeRunId = null;
      if (_activeTurn == turn) _activeTurn = null;
      if (_stoppingRunId == runId) _stoppingRunId = null;
      if (mounted) {
        setState(() {
          if (turn != null && turn.isRunning) {
            turn.isRunning = false;
            turn.cancelled = true;
            _finalizePendingActivities(turn, ok: false);
          }
        });
      }
    }
  }

  void _onScrollChanged() {
    if (_isProgrammaticScroll || !_scrollCtrl.hasClients) return;
    final position = _scrollCtrl.position;
    if (!position.hasContentDimensions || !position.hasPixels) return;
    _stickToBottom = (position.maxScrollExtent - position.pixels) <= 36.0;
  }

  void _scheduleScrollToBottom({bool force = false}) {
    if (force) {
      _stickToBottom = true;
    } else if (!_stickToBottom) {
      return;
    }
    _scrollFrameForce = _scrollFrameForce || force;
    if (_scrollFrameScheduled) return;
    _scrollFrameScheduled = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _scrollFrameScheduled = false;
      final forceFrame = _scrollFrameForce;
      _scrollFrameForce = false;
      if (!mounted || !_scrollCtrl.hasClients) return;
      final position = _scrollCtrl.position;
      if (!position.hasContentDimensions || !position.hasPixels) return;
      if (!forceFrame && !_stickToBottom) return;
      _isProgrammaticScroll = true;
      try {
        _scrollCtrl.jumpTo(position.maxScrollExtent);
      } finally {
        _isProgrammaticScroll = false;
      }
    });
  }

  List<LlmMessage> _buildHistoryMessages() {
    final out = <LlmMessage>[];
    for (final turn in _turns) {
      if (turn.isRunning) continue;
      out.add(LlmMessage(role: 'user', content: turn.userPrompt));
      final reply = turn.assistantText.trim();
      final tools = <String>{
        for (final activity in turn.activities)
          if (activity.kind == AgentActivityKind.tool)
            Uri.encodeComponent(activity.name),
      };
      final files = <String>{
        for (final file
            in turn.changeSummary?.files ?? const <AgentFileChange>[])
          Uri.encodeFull(file.path),
      };
      final activitySummary = <String>[
        if (tools.isNotEmpty) 'Tools executed: ${tools.join(', ')}',
        if (files.isNotEmpty) 'files modified: ${files.join(', ')}',
      ];
      final content = <String>[
        if (reply.isNotEmpty) reply,
        if (activitySummary.isNotEmpty) '[${activitySummary.join('; ')}]',
      ];
      out.add(
        LlmMessage(
          role: 'assistant',
          content: content.isEmpty
              ? '[No assistant response.]'
              : content.join('\n\n'),
        ),
      );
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
    final runSeq = ++_runSeq;
    final runId = 'agent-${DateTime.now().microsecondsSinceEpoch}-$runSeq';
    final sessionId =
        _activeSessionId ??
        'sess-${DateTime.now().microsecondsSinceEpoch}-$runSeq';
    final useCli = _useCliBackend;
    final turn = AgentChatTurn(
      id: runId,
      userPrompt: prompt,
      isRunning: true,
    );

    final prevDraining = _drainingSub;
    _drainingSub = null;
    if (prevDraining != null) {
      unawaited(prevDraining.cancel());
    }
    _inputCtrl.clear();
    _sessionLoadSeq++;
    setState(() {
      _activeSessionId = sessionId;
      _activeRunId = runId;
      _activeTurn = turn;
      _turns.add(turn);
    });
    _scheduleScrollToBottom(force: true);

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
      sessionId: sessionId,
      backend: useCli ? kCliBackendCli : kCliBackendApi,
      cliProfileJson: useCli ? _cliConfig.primaryCli.toJsonString() : null,
      permissionMode: useCli ? _cliConfig.permissionMode : null,
    );

    late final StreamSubscription<AgentStreamEvent> sub;
    sub = widget.gateway.agentRunTurn(request).listen(
      (AgentStreamEvent event) {
        if (!mounted) return;
        final isActive = _activeRunId == runId || _stoppingRunId == runId;
        if (!isActive) {
          // 已停止的旧流仅允许接收其自身的改动摘要用于展示回滚卡片，并在终止事件后自动清理
          if (event is AgentStreamEventTurnChangesReady) {
            setState(() => turn.changeSummary = event.summary);
            if (event.summary.files.isNotEmpty) {
              widget.onWorkspaceMutated?.call();
            }
          } else if (event is AgentStreamEventCancelled ||
              event is AgentStreamEventDone ||
              event is AgentStreamEventError) {
            if (identical(_drainingSub, sub)) {
              _drainingSub = null;
              unawaited(sub.cancel());
            }
          }
          return;
        }
        _handleStreamEvent(turn, runId, event);
      },
      onError: (Object err) {
        if (identical(_drainingSub, sub)) _drainingSub = null;
        if (!mounted) return;
        if (_activeRunId != runId && _stoppingRunId != runId) return;
        setState(() {
          if (_activeRunId == runId) _activeRunId = null;
          if (_activeTurn == turn) _activeTurn = null;
          turn.isRunning = false;
          turn.errorMessage = err.toString();
          _finalizePendingActivities(turn, ok: false);
        });
        _scheduleScrollToBottom();
      },
      onDone: () {
        if (identical(_drainingSub, sub)) _drainingSub = null;
        if (!mounted) return;
        if (_activeRunId != runId && _stoppingRunId != runId) return;
        setState(() {
          if (_activeRunId == runId) _activeRunId = null;
          if (_activeTurn == turn) _activeTurn = null;
          turn.isRunning = false;
          _finalizePendingActivities(
            turn,
            ok: !turn.cancelled && turn.errorMessage == null,
          );
        });
      },
    );
    _runSub = sub;
  }

  void _handleStreamEvent(
    AgentChatTurn turn,
    String runId,
    AgentStreamEvent event,
  ) {
    bool mutated = false;
    final followsContent = event is! AgentStreamEventControlsUpdated;
    setState(() {
      switch (event) {
        case AgentStreamEventAssistantDelta(:final delta):
          turn.assistantText += delta;
          break;
        case AgentStreamEventThoughtDelta(:final delta):
          turn.thoughtText += delta;
          break;
        case AgentStreamEventApprovalRequested(
          :final approvalId,
          :final title,
          :final optionsJson,
        ):
          final parsedOptions = AgentApprovalOptionModel.parseList(optionsJson);
          final alreadyExists = turn.approvals.any(
            (a) => a.approvalId == approvalId,
          );
          if (!alreadyExists) {
            turn.approvals.add(
              AgentApprovalItem(
                approvalId: approvalId,
                title: title,
                options: parsedOptions,
              ),
            );
          }
          break;
        case AgentStreamEventUserInputRequested(
          :final requestId,
          :final title,
          :final fieldsJson,
        ):
          final parsedFields = AgentUserInputFieldModel.parseList(fieldsJson);
          final alreadyExists = turn.userInputs.any(
            (u) => u.requestId == requestId,
          );
          if (!alreadyExists && parsedFields.isNotEmpty) {
            turn.userInputs.add(
              AgentUserInputItem(
                requestId: requestId,
                title: title,
                fields: parsedFields,
              ),
            );
          }
          break;
        case AgentStreamEventControlsUpdated(:final controlsJson):
          unawaited(_handleControlsUpdated(controlsJson));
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
    if (followsContent) {
      _scheduleScrollToBottom();
    }
  }

  Future<void> _handleControlsUpdated(String controlsJson) async {
    if (!_isDesktopCliSupported) return;
    try {
      final parsed = CliControlsUpdateModel.fromJsonString(controlsJson);
      if (parsed.modelIds.isEmpty && parsed.thoughtLevelIds.isEmpty) return;
      final updated = await CliAgentsConfigStore.mergeCachedControls(
        widget.gateway,
        widget.appDataDir,
        slot: CliRoleSlot.primary,
        modelIds: parsed.modelIds,
        thoughtLevelIds: parsed.thoughtLevelIds,
      );
      if (mounted && updated != _cliConfig) {
        setState(() => _cliConfig = updated);
      }
    } catch (_) {
      // 忽略异常 controls JSON，避免影响正常流接收
    }
  }

  Future<void> _respondApproval(
    AgentChatTurn turn,
    AgentApprovalItem approval,
    AgentApprovalOptionModel option,
    String displayLabel,
  ) async {
    if (!approval.isPending || approval.submitting) return;
    setState(() => approval.submitting = true);
    try {
      await widget.gateway.agentRespondApproval(
        runId: turn.id,
        approvalId: approval.approvalId,
        optionId: option.optionId,
      );
      if (!mounted) return;
      setState(() {
        approval.submitting = false;
        approval.resolvedOptionId = option.optionId;
        approval.resolvedLabel = displayLabel;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() => approval.submitting = false);
      final l10n = AppLocalizations.of(context)!;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l10n.agentApprovalFailedToast(err.toString())),
        ),
      );
    }
  }

  Future<void> _submitUserInput(
    AgentChatTurn turn,
    AgentUserInputItem item,
    List<AgentUserInputAnswerModel> answers,
  ) async {
    if (!item.isPending) return;
    setState(() => item.status = AgentUserInputStatus.submitting);
    try {
      await widget.gateway.agentRespondUserInput(
        runId: turn.id,
        requestId: item.requestId,
        responseJson: encodeUserInputSubmitResponse(answers),
      );
      if (!mounted) return;
      final secretIds = item.fields
          .where((f) => f.isSecret)
          .map((f) => f.id)
          .toSet();
      final redactedAnswers = answers
          .map(
            (a) => secretIds.contains(a.fieldId)
                ? AgentUserInputAnswerModel(fieldId: a.fieldId)
                : a,
          )
          .toList(growable: false);
      setState(() {
        item.status = AgentUserInputStatus.submitted;
        item.submittedAnswers = redactedAnswers;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() => item.status = AgentUserInputStatus.pending);
      final l10n = AppLocalizations.of(context)!;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l10n.agentUserInputFailedToast(err.toString())),
        ),
      );
    }
  }

  Future<void> _skipUserInput(
    AgentChatTurn turn,
    AgentUserInputItem item,
  ) async {
    if (!item.isPending) return;
    setState(() => item.status = AgentUserInputStatus.submitting);
    try {
      await widget.gateway.agentRespondUserInput(
        runId: turn.id,
        requestId: item.requestId,
        responseJson: kUserInputDeclineResponseJson,
      );
      if (!mounted) return;
      setState(() {
        item.status = AgentUserInputStatus.skipped;
        item.submittedAnswers = const <AgentUserInputAnswerModel>[];
      });
    } catch (err) {
      if (!mounted) return;
      setState(() => item.status = AgentUserInputStatus.pending);
      final l10n = AppLocalizations.of(context)!;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l10n.agentUserInputFailedToast(err.toString())),
        ),
      );
    }
  }

  void _updateCliBackend(String nextBackend) {
    if (!_isDesktopCliSupported || nextBackend == _cliConfig.primaryBackend) {
      return;
    }
    final next = _cliConfig.copyWith(primaryBackend: nextBackend);
    setState(() => _cliConfig = next);
    unawaited(
      CliAgentsConfigStore.save(
        widget.gateway,
        widget.appDataDir,
        next,
      ).catchError((_) {}),
    );
  }

  void _updatePermissionMode(String nextMode) {
    if (!_isDesktopCliSupported || nextMode == _cliConfig.permissionMode) {
      return;
    }
    final next = _cliConfig.copyWith(permissionMode: nextMode);
    setState(() => _cliConfig = next);
    unawaited(
      CliAgentsConfigStore.save(
        widget.gateway,
        widget.appDataDir,
        next,
      ).catchError((_) {}),
    );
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
    final target = widget.target;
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
    if (confirmed != true || !mounted || !_sameTarget(target, widget.target)) {
      return;
    }

    setState(() => _rollingSnapshotId = summary.snapshotId);
    try {
      final res = await widget.gateway.agentRollbackTurn(
        appDataDir: widget.appDataDir,
        target: target,
        snapshotId: summary.snapshotId,
      );
      if (!mounted || !_sameTarget(target, widget.target)) return;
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
      builder: (_) => AgentSkillsSheet(
        gateway: widget.gateway,
        appDataDir: widget.appDataDir,
        target: widget.target,
        onWorkspaceMutated: widget.onWorkspaceMutated,
      ),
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
    _clearTrackedSelection();
    setState(() => _turns = <AgentChatTurn>[]);
    _scheduleScrollToBottom(force: true);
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
      case 'ygg_map_tree':
        return l10n.agentToolNameMapTree;
      case 'ygg_map_distance':
        return l10n.agentToolNameMapDistance;
      case 'ygg_map_slice':
        return l10n.agentToolNameMapSlice;
      case 'ygg_map_canvas':
        return l10n.agentToolNameMapCanvas;
      case 'ygg_map_save_svg_basemap':
        return l10n.agentToolNameMapSaveBasemap;
      case 'run_isolated_subcall':
        return l10n.agentToolNameSubcall;
      default:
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
            child: Scrollbar(
              controller: _scrollCtrl,
              child: ScrollConfiguration(
                behavior: ScrollConfiguration.of(
                  context,
                ).copyWith(scrollbars: false),
                child: SelectionArea(
                  key: _selectionAreaKey,
                  focusNode: _selectionFocus,
                  onSelectionChanged: _handleSelectionChanged,
                  child: GestureDetector(
                    behavior: HitTestBehavior.translucent,
                    onSecondaryTapDown:
                        (_selectedPlainText != null &&
                            _selectedPlainText!.isNotEmpty)
                        ? _handleSelectionSecondaryTapDown
                        : null,
                    child: SingleChildScrollView(
                      key: const Key('agent-chat-scroll-view'),
                      controller: _scrollCtrl,
                      primary: false,
                      padding: const EdgeInsets.fromLTRB(12, 12, 12, 16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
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
                  ),
                ),
              ),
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
            key: const Key('agent-new-session-button'),
            icon: YggIcons.plus,
            tooltip: l10n.agentNewSessionTooltip,
            size: 26,
            iconSize: 14.5,
            onPressed: _createNewSession,
          ),
          YggChromeIconButton(
            key: const Key('agent-sessions-button'),
            icon: YggIcons.layoutList,
            tooltip: l10n.agentSessionsBtn,
            size: 26,
            iconSize: 14.5,
            onPressed: _openSessionsSheet,
          ),
          YggChromeIconButton(
            key: const Key('agent-skills-button'),
            icon: YggIcons.skills,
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
            _useCliBackend
                ? l10n.agentCliNotConfiguredBody
                : l10n.agentModelNotConfiguredBody,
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
        title: l10n.agentQuickGroupMap,
        icon: YggIcons.worldMap,
        prompts: <String>[
          l10n.agentQuickPromptMapCheck,
          l10n.agentQuickPromptMapBasemap,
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
        if (turn.thoughtText.trim().isNotEmpty) ...<Widget>[
          const SizedBox(height: 8),
          _AgentThoughtBlock(
            thoughtText: turn.thoughtText,
            onOpenFile: widget.onOpenFile,
          ),
        ],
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
        if (turn.approvals.isNotEmpty) ...<Widget>[
          const SizedBox(height: 8),
          for (final approval in turn.approvals)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: _AgentApprovalCard(
                approval: approval,
                onSelect: (AgentApprovalOptionModel opt, String label) =>
                    unawaited(_respondApproval(turn, approval, opt, label)),
              ),
            ),
        ],
        if (turn.userInputs.isNotEmpty) ...<Widget>[
          const SizedBox(height: 8),
          for (final item in turn.userInputs)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: AgentUserInputCard(
                item: item,
                onSubmit: (List<AgentUserInputAnswerModel> answers) =>
                    unawaited(_submitUserInput(turn, item, answers)),
                onSkip: () => unawaited(_skipUserInput(turn, item)),
              ),
            ),
        ],
        if (turn.assistantText.isNotEmpty) ...<Widget>[
          const SizedBox(height: 8),
          YggMarkdownView(
            text: turn.assistantText,
            mode: YggMarkdownMode.agent,
            onOpenWorkspaceFile: widget.onOpenFile,
            baseStyle: Theme.of(context).textTheme.bodyMedium?.copyWith(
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
          Row(
            children: <Widget>[
              Expanded(
                child: Text(
                  l10n.agentCancelledNotice,
                  style: Theme.of(context).textTheme.labelSmall?.copyWith(
                    color: tokens.inkTertiary,
                  ),
                ),
              ),
              if (turn.assistantText.trim().isNotEmpty)
                _AgentCopyReplyButton(
                  buttonKey: Key('agent-copy-turn-${turn.id}'),
                  text: turn.assistantText,
                ),
            ],
          ),
        ] else if (!turn.isRunning &&
            (turn.steps != null || turn.assistantText.trim().isNotEmpty)) ...<Widget>[
          const SizedBox(height: 6),
          Row(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: <Widget>[
              Expanded(
                child: turn.steps != null
                    ? Wrap(
                        spacing: 8,
                        runSpacing: 4,
                        children: <Widget>[
                          Text(
                            l10n.agentStepSummary(turn.steps!),
                            style: Theme.of(context).textTheme.labelSmall
                                ?.copyWith(
                                  fontSize: 10.5,
                                  color: tokens.inkTertiary,
                                ),
                          ),
                          if (turn.stepLimitReached)
                            Text(
                              l10n.agentStepLimitReached,
                              style: Theme.of(context).textTheme.labelSmall
                                  ?.copyWith(
                                    fontSize: 10.5,
                                    color: tokens.semanticWarning,
                                  ),
                            ),
                        ],
                      )
                    : const SizedBox.shrink(),
              ),
              if (turn.assistantText.trim().isNotEmpty)
                _AgentCopyReplyButton(
                  buttonKey: Key('agent-copy-turn-${turn.id}'),
                  text: turn.assistantText,
                ),
            ],
          ),
        ],
      ],
    );
  }

  Widget _buildComposerFooterLeading() {
    return Align(
      alignment: Alignment.centerLeft,
      child: ModelEffortControls(
        gateway: widget.gateway,
        appDataDir: widget.appDataDir,
        settings: _settings,
        onSettingsUpdated: _handleSettingsUpdated,
        onOpenSettings: widget.onOpenSettings,
        keyPrefix: 'agent',
        cliDesktopOverride: widget.cliDesktopOverride,
      ),
    );
  }

  Widget _buildDesktopCliToolbar(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(10, 4, 10, 2),
      child: Wrap(
        spacing: 8,
        runSpacing: 4,
        alignment: WrapAlignment.spaceBetween,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: <Widget>[
          YggSegmentedControl<String>(
            key: const Key('agent-backend-segmented'),
            compact: true,
            value: _cliConfig.primaryBackend,
            onChanged: _updateCliBackend,
            options: <YggSegmentedOption<String>>[
              YggSegmentedOption<String>(
                value: kCliBackendApi,
                label: l10n.agentBackendApiShort,
                itemKey: const Key('agent-backend-api'),
              ),
              YggSegmentedOption<String>(
                value: kCliBackendCli,
                label: l10n.agentBackendCliShort,
                itemKey: const Key('agent-backend-cli'),
              ),
            ],
          ),
          if (_cliConfig.isPrimaryCli)
            YggCompactDropdown<String>(
              key: const Key('agent-permission-dropdown'),
              ghost: true,
              height: 24,
              maxWidth: 112,
              value: _cliConfig.permissionMode,
              tooltip: l10n.agentPermissionTooltip,
              onSelected: _updatePermissionMode,
              options: <YggDropdownOption<String>>[
                YggDropdownOption<String>(
                  value: kCliPermAutoApprove,
                  label: l10n.agentPermissionAutoApprove,
                  itemKey: const Key('agent-perm-opt-auto_approve'),
                ),
                YggDropdownOption<String>(
                  value: kCliPermInteractive,
                  label: l10n.agentPermissionInteractive,
                  itemKey: const Key('agent-perm-opt-interactive'),
                ),
                YggDropdownOption<String>(
                  value: kCliPermReadOnly,
                  label: l10n.agentPermissionReadOnly,
                  itemKey: const Key('agent-perm-opt-read_only'),
                ),
              ],
            ),
        ],
      ),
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
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (_isDesktopCliSupported)
            _buildDesktopCliToolbar(context, l10n, tokens),
          Padding(
            padding: EdgeInsets.fromLTRB(
              10,
              _isDesktopCliSupported ? 2 : 6,
              10,
              10,
            ),
            child: YggUnifiedComposer(
              key: const Key('agent-unified-composer'),
              fieldKey: const Key('agent-prompt-input'),
              controller: _inputCtrl,
              focusNode: _inputFocus,
              hintText: l10n.agentInputHint,
              minLines: 2,
              maxLines: 5,
              onSubmit: _sendPrompt,
              leadingFooter: _buildComposerFooterLeading(),
              trailingFooter: actionButton,
            ),
          ),
        ],
      ),
    );
  }
}

class _AgentCopyReplyButton extends StatefulWidget {
  const _AgentCopyReplyButton({
    required this.buttonKey,
    required this.text,
  });

  final Key buttonKey;
  final String text;

  @override
  State<_AgentCopyReplyButton> createState() => _AgentCopyReplyButtonState();
}

class _AgentCopyReplyButtonState extends State<_AgentCopyReplyButton> {
  bool _copied = false;
  Timer? _resetTimer;

  @override
  void dispose() {
    _resetTimer?.cancel();
    super.dispose();
  }

  Future<void> _copyReply() async {
    await Clipboard.setData(ClipboardData(text: widget.text));
    if (!mounted) return;
    _resetTimer?.cancel();
    setState(() => _copied = true);
    _resetTimer = Timer(const Duration(milliseconds: 1600), () {
      if (mounted) setState(() => _copied = false);
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    return Tooltip(
      message: _copied
          ? l10n.markdownCodeCopiedTooltip
          : l10n.agentCopyReplyTooltip,
      child: InkWell(
        key: widget.buttonKey,
        borderRadius: BorderRadius.circular(tokens.radiusXs),
        onTap: _copyReply,
        child: Padding(
          padding: const EdgeInsets.all(3),
          child: Icon(
            _copied ? YggIcons.check : YggIcons.copy,
            size: 13,
            color: _copied ? tokens.semanticSuccess : tokens.inkSecondary,
          ),
        ),
      ),
    );
  }
}

class _AgentThoughtBlock extends StatefulWidget {
  const _AgentThoughtBlock({
    required this.thoughtText,
    this.onOpenFile,
  });

  final String thoughtText;
  final ValueChanged<String>? onOpenFile;

  @override
  State<_AgentThoughtBlock> createState() => _AgentThoughtBlockState();
}

class _AgentThoughtBlockState extends State<_AgentThoughtBlock> {
  bool _expanded = false;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    return Container(
      key: const Key('agent-thought-block'),
      decoration: BoxDecoration(
        color: tokens.surfaceSubtle,
        borderRadius: BorderRadius.circular(tokens.radiusSm),
        border: Border.all(color: tokens.borderSubtle),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          InkWell(
            key: const Key('agent-thought-toggle'),
            borderRadius: BorderRadius.circular(tokens.radiusSm),
            onTap: () => setState(() => _expanded = !_expanded),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
              child: Row(
                children: <Widget>[
                  Icon(
                    _expanded ? YggIcons.chevronDown : YggIcons.chevronRight,
                    size: 13,
                    color: tokens.inkTertiary,
                  ),
                  const SizedBox(width: 4),
                  Text(
                    l10n.agentThoughtHeader,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      fontSize: 11.5,
                      color: tokens.inkSecondary,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (_expanded)
            Padding(
              padding: const EdgeInsets.fromLTRB(10, 0, 10, 8),
              child: YggMarkdownView(
                key: const Key('agent-thought-text'),
                text: widget.thoughtText.trim(),
                mode: YggMarkdownMode.agent,
                onOpenWorkspaceFile: widget.onOpenFile,
                baseStyle: Theme.of(context).textTheme.bodySmall?.copyWith(
                  fontSize: 12,
                  color: tokens.inkSecondary,
                  height: 1.5,
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _AgentApprovalCard extends StatelessWidget {
  const _AgentApprovalCard({
    required this.approval,
    required this.onSelect,
  });

  final AgentApprovalItem approval;
  final void Function(AgentApprovalOptionModel option, String label) onSelect;

  String _resolveLabel(AppLocalizations l10n, AgentApprovalOptionModel opt) {
    final trimmed = opt.label.trim();
    if (trimmed.isNotEmpty) return trimmed;
    return switch (opt.kind) {
      'allow_once' => l10n.agentApprovalAllowOnce,
      'allow_always' => l10n.agentApprovalAllowAlways,
      _ => l10n.agentApprovalReject,
    };
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    return Container(
      key: Key('agent-approval-card-${approval.approvalId}'),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: tokens.surface,
        borderRadius: BorderRadius.circular(tokens.radiusSm),
        border: Border.all(
          color: approval.isPending
              ? tokens.semanticWarning
              : tokens.borderSubtle,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Icon(
                YggIcons.warning,
                size: 14,
                color: approval.isPending
                    ? tokens.semanticWarning
                    : tokens.inkTertiary,
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  approval.title.trim().isNotEmpty
                      ? approval.title.trim()
                      : l10n.agentApprovalTitle,
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: tokens.inkPrimary,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          if (approval.resolvedOptionId != null)
            YggPill(
              key: Key('agent-approval-resolved-${approval.approvalId}'),
              label: l10n.agentApprovalResolvedTag(
                approval.resolvedLabel ?? approval.resolvedOptionId!,
              ),
              foreground: tokens.inkSecondary,
              background: tokens.surfaceSubtle,
              compact: true,
            )
          else if (approval.cancelled)
            YggPill(
              label: l10n.agentCancelledNotice,
              foreground: tokens.inkTertiary,
              background: tokens.surfaceSubtle,
              compact: true,
            )
          else
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: <Widget>[
                for (final opt in approval.options)
                  if (opt.isReject)
                    OutlinedButton(
                      key: Key(
                        'agent-approval-opt-${approval.approvalId}-${opt.optionId}',
                      ),
                      onPressed: approval.submitting
                          ? null
                          : () => onSelect(opt, _resolveLabel(l10n, opt)),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: tokens.semanticError,
                        side: BorderSide(
                          color: tokens.semanticError.withValues(alpha: 0.45),
                        ),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 6,
                        ),
                        minimumSize: Size.zero,
                        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      ),
                      child: Text(
                        _resolveLabel(l10n, opt),
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: tokens.semanticError,
                        ),
                      ),
                    )
                  else
                    FilledButton(
                      key: Key(
                        'agent-approval-opt-${approval.approvalId}-${opt.optionId}',
                      ),
                      onPressed: approval.submitting
                          ? null
                          : () => onSelect(opt, _resolveLabel(l10n, opt)),
                      style: FilledButton.styleFrom(
                        backgroundColor: opt.isAllowAlways
                            ? tokens.surfaceSubtle
                            : tokens.accentPrimary,
                        foregroundColor: opt.isAllowAlways
                            ? tokens.inkPrimary
                            : Theme.of(context).colorScheme.onPrimary,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 6,
                        ),
                        minimumSize: Size.zero,
                        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      ),
                      child: Text(
                        _resolveLabel(l10n, opt),
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: opt.isAllowAlways
                              ? tokens.inkPrimary
                              : Theme.of(context).colorScheme.onPrimary,
                        ),
                      ),
                    ),
              ],
            ),
        ],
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
        icon = YggIcons.skills;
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
                style: yggMonoTextStyle(
                  base: Theme.of(context).textTheme.labelSmall,
                  platform: Theme.of(context).platform,
                  fontSize: 10.5,
                  color: tokens.inkTertiary,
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
  final AgentAssistantController _assistantCtrl = AgentAssistantController();
  late AppSettings _settings;

  @override
  void initState() {
    super.initState();
    _settings = widget.settings;
  }

  @override
  void dispose() {
    _assistantCtrl.dispose();
    super.dispose();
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
            key: const Key('agent-mobile-new-session-btn'),
            tooltip: l10n.agentNewSessionTooltip,
            onPressed: () => unawaited(_assistantCtrl.createNewSession()),
            icon: const Icon(YggIcons.plus, size: 18),
          ),
          IconButton(
            key: const Key('agent-mobile-sessions-btn'),
            tooltip: l10n.agentSessionsBtn,
            onPressed: () => unawaited(_assistantCtrl.openSessionsSheet()),
            icon: const Icon(YggIcons.layoutList, size: 18),
          ),
          IconButton(
            key: const Key('agent-mobile-skills-btn'),
            tooltip: l10n.agentSkillsBtn,
            onPressed: () => showDialog<void>(
              context: context,
              builder: (_) => AgentSkillsSheet(
                gateway: widget.gateway,
                appDataDir: widget.appDataDir,
                target: target,
                onWorkspaceMutated: widget.onWorkspaceMutated,
              ),
            ),
            icon: const Icon(YggIcons.skills, size: 18),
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
        controller: _assistantCtrl,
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
