import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';

import '../../app.dart';
import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/cli_agent_models.dart';
import '../../models/creative_prefs_models.dart';
import '../../models/norms_models.dart';
import '../../models/play_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';
import '../../utils/export_file_helper.dart';
import '../../utils/filename_utils.dart';
import '../../widgets/model_effort_controls.dart';
import '../../widgets/ygg_markdown_view.dart';
import '../settings/settings_page.dart';
import '../world_viewer/world_viewer_page.dart';
import 'canonize_dialog.dart';
import 'growth_inbox_sheet.dart';
import 'play_preferences_sheet.dart';
import 'roleplay_opening_dialog.dart';
import 'state_drawer.dart';

/// 嵌入桌面 IDE 时同步给顶栏的游玩态只读元信息。
@immutable
class PlayHeaderState {
  const PlayHeaderState({
    this.currentTime = '',
    this.currentLocation = '',
    this.worldline = '',
    this.pendingGrowthCount = 0,
  });

  final String currentTime;
  final String currentLocation;
  final String worldline;
  final int pendingGrowthCount;

  @override
  bool operator ==(Object other) {
    return other is PlayHeaderState &&
        other.currentTime == currentTime &&
        other.currentLocation == currentLocation &&
        other.worldline == worldline &&
        other.pendingGrowthCount == pendingGrowthCount;
  }

  @override
  int get hashCode =>
      Object.hash(currentTime, currentLocation, worldline, pendingGrowthCount);
}

/// 嵌入桌面工作台时，将游玩状态、存档与操作同步至左侧「游玩」常驻面板的控制器。
class PlayPageController extends ChangeNotifier {
  Object? _owner;
  Future<void> Function()? _openGrowthInbox;
  Future<void> Function()? _openPreferencesSheet;
  Future<void> Function()? _openStateDrawer;
  Future<void> Function()? _openWorldViewer;
  Future<void> Function()? _openCanonizeDialog;
  Future<void> Function()? _exportPng;
  Future<void> Function()? _exportZip;
  Future<void> Function()? _openSavesSheet;
  Future<void> Function({bool replaceActiveIfUnused})? _openOpeningDialog;
  Future<void> Function(String saveId)? _switchSave;
  Future<void> Function(String saveName)? _createSave;
  Future<void> Function(SaveSlotItem slot)? _promptRenameSave;
  Future<void> Function(SaveSlotItem slot)? _confirmDeleteSave;
  void Function(String text, {bool focus})? _prefillInput;

  WorldSessionBundle? _session;
  WorldGraphModel? _graph;
  bool _loading = true;
  String? _error;
  VoidCallback? _pendingAction;

  WorldSessionBundle? get session => _session;
  WorldGraphModel? get graph => _graph;
  String? get activeLocationId {
    final chain = _graph?.currentLocationChain;
    if (chain != null && chain.isNotEmpty) {
      final leaf = chain.last.trim();
      if (leaf.isNotEmpty) return leaf;
    }
    final loc = _session?.currentLocation.trim();
    return (loc == null || loc.isEmpty) ? null : loc;
  }

  List<String> get presentCharacterIds {
    final cast = _graph?.cast;
    if (cast == null || cast.isEmpty) return const <String>[];
    return cast
        .where((CastRoleModel c) => c.present && c.id.trim().isNotEmpty)
        .map((CastRoleModel c) => c.id.trim())
        .toList(growable: false);
  }

  bool get loading => _loading;
  String? get error => _error;
  bool get isAttached => _openGrowthInbox != null;

  void _runOrQueue(VoidCallback action) {
    if (isAttached) {
      action();
    } else {
      _pendingAction = action;
    }
  }

  /// 切换作品或重置工作区时清空旧游玩状态与待执行队列，避免左侧面板短暂展示上一作品存档。
  void reset() {
    _session = null;
    _graph = null;
    _loading = true;
    _error = null;
    _pendingAction = null;
    notifyListeners();
  }

  void openGrowthInbox() => _runOrQueue(() => _openGrowthInbox?.call());
  void openPreferencesSheet() =>
      _runOrQueue(() => _openPreferencesSheet?.call());
  void openStateDrawer() => _runOrQueue(() => _openStateDrawer?.call());
  void openWorldViewer() => _runOrQueue(() => _openWorldViewer?.call());
  void openCanonizeDialog() => _runOrQueue(() => _openCanonizeDialog?.call());
  void exportPng() => _runOrQueue(() => _exportPng?.call());
  void exportZip() => _runOrQueue(() => _exportZip?.call());
  void openSavesSheet() => _runOrQueue(() => _openSavesSheet?.call());
  void openOpeningDialog({bool replaceActiveIfUnused = false}) => _runOrQueue(
    () =>
        _openOpeningDialog?.call(replaceActiveIfUnused: replaceActiveIfUnused),
  );
  void switchSave(String saveId) =>
      _runOrQueue(() => _switchSave?.call(saveId));
  void createSave(String saveName) =>
      _runOrQueue(() => _createSave?.call(saveName));
  void promptRenameSave(SaveSlotItem slot) =>
      _runOrQueue(() => _promptRenameSave?.call(slot));
  void confirmDeleteSave(SaveSlotItem slot) =>
      _runOrQueue(() => _confirmDeleteSave?.call(slot));

  /// 在扮演输入框预填文本并聚焦，严禁自动发送（将发送权留给用户）。
  void prefillInput(String text, {bool focus = true}) =>
      _runOrQueue(() => _prefillInput?.call(text, focus: focus));

  void _updateState({
    required WorldSessionBundle? session,
    required WorldGraphModel? graph,
    required bool loading,
    required String? error,
  }) {
    _session = session;
    _graph = graph;
    _loading = loading;
    _error = error;
    notifyListeners();
  }

  void _attach(
    Object owner, {
    required Future<void> Function() openGrowthInbox,
    required Future<void> Function() openPreferencesSheet,
    required Future<void> Function() openStateDrawer,
    required Future<void> Function() openWorldViewer,
    required Future<void> Function() openCanonizeDialog,
    required Future<void> Function() exportPng,
    required Future<void> Function() exportZip,
    required Future<void> Function() openSavesSheet,
    required Future<void> Function({bool replaceActiveIfUnused})
    openOpeningDialog,
    required Future<void> Function(String saveId) switchSave,
    required Future<void> Function(String saveName) createSave,
    required Future<void> Function(SaveSlotItem slot) promptRenameSave,
    required Future<void> Function(SaveSlotItem slot) confirmDeleteSave,
    required void Function(String text, {bool focus}) prefillInput,
  }) {
    _owner = owner;
    _openGrowthInbox = openGrowthInbox;
    _openPreferencesSheet = openPreferencesSheet;
    _openStateDrawer = openStateDrawer;
    _openWorldViewer = openWorldViewer;
    _openCanonizeDialog = openCanonizeDialog;
    _exportPng = exportPng;
    _exportZip = exportZip;
    _openSavesSheet = openSavesSheet;
    _openOpeningDialog = openOpeningDialog;
    _switchSave = switchSave;
    _createSave = createSave;
    _promptRenameSave = promptRenameSave;
    _confirmDeleteSave = confirmDeleteSave;
    _prefillInput = prefillInput;
    final pending = _pendingAction;
    _pendingAction = null;
    if (pending != null) {
      Future<void>.microtask(pending);
    }
  }

  void _detach(Object owner) {
    if (!identical(_owner, owner)) return;
    _owner = null;
    _openGrowthInbox = null;
    _openPreferencesSheet = null;
    _openStateDrawer = null;
    _openWorldViewer = null;
    _openCanonizeDialog = null;
    _exportPng = null;
    _exportZip = null;
    _openSavesSheet = null;
    _openOpeningDialog = null;
    _switchSave = null;
    _createSave = null;
    _promptRenameSave = null;
    _confirmDeleteSave = null;
    _prefillInput = null;
  }
}

/// 沉浸游玩态主界面：
/// - 无气泡通栏段落阅读流（FontWeight.w400、行高 1.75、玩家行动用左侧细竖线引用块区分）；
/// - 双模型协同（主力模型流式叙事 + 后台独立记账不带聊天历史）；
/// - 轻量设定变更角标卡片（接受 / 编辑 / 丢弃）、只读状态面板与只读世界浏览入口。
class PlayPage extends StatefulWidget {
  const PlayPage({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.worldId,
    required this.settings,
    required this.onSettingsUpdated,
    required this.themeMode,
    required this.onToggleTheme,
    this.modeSwitcher,
    this.initialSession,
    this.initialStreamingText,
    this.embeddedInIde = false,
    this.controller,
    this.onHeaderStateChanged,
    this.onHotReloadWorldbook,
    this.onOpenAgentAssistant,
    this.onFocusPlaySidebar,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final String worldId;
  final AppSettings settings;
  final ValueChanged<AppSettings> onSettingsUpdated;
  final ThemeMode themeMode;
  final VoidCallback onToggleTheme;
  final Widget? modeSwitcher;
  final WorldSessionBundle? initialSession;
  final String? initialStreamingText;
  final bool embeddedInIde;
  final PlayPageController? controller;
  final ValueChanged<PlayHeaderState>? onHeaderStateChanged;
  final VoidCallback? onHotReloadWorldbook;
  final VoidCallback? onOpenAgentAssistant;
  final VoidCallback? onFocusPlaySidebar;

  @override
  State<PlayPage> createState() => _PlayPageState();
}

class _PlayPageState extends State<PlayPage> {
  final TextEditingController _inputCtrl = TextEditingController();
  final FocusNode _inputFocusNode = FocusNode();
  final ScrollController _scrollCtrl = ScrollController();
  bool _pendingFocusInput = false;

  WorldSessionBundle? _session;
  WorldGraphModel? _graph;
  String? _loadError;
  bool _loading = true;

  bool _isStreaming = false;
  bool _isStreamingOpening = false;
  bool _isBookkeeping = false;
  String _streamingInput = '';
  String _streamingText = '';
  String _streamingReasoningText = '';
  bool _streamingThoughtExpanded = false;
  String? _activeRequestId;
  String? _activeBookkeeperRequestId;
  int? _bookkeeperCancelledEpoch;
  Completer<void>? _bookkeeperCompletion;
  StreamSubscription<LlmStreamEvent>? _streamSub;
  StreamSubscription<LlmStreamEvent>? _bookkeeperSub;
  int _turnEpoch = 0;
  bool _showConfigPrompt = false;
  String? _turnWarning;
  List<String> _turnOptionChips = const <String>[];
  late AppSettings _settings;
  CliAgentsConfigModel _cliConfig = CliAgentsConfigModel.defaults();
  ChangeNotifier? _cliNotifier;
  CreativePrefsModel _creativePrefs = CreativePrefsModel.defaults();
  ChangeNotifier? _creativePrefsNotifier;
  bool _creativePrefsLoaded = false;
  String? _busyInlineGrowthId;

  @override
  void initState() {
    super.initState();
    _settings = widget.settings;
    _bindCliNotifier();
    _bindCreativePrefsNotifier();
    _cliConfig =
        CliAgentsConfigStore.peek(widget.gateway, widget.appDataDir) ??
        CliAgentsConfigModel.defaults();
    _creativePrefs =
        CreativePrefsStore.peek(widget.gateway, widget.appDataDir) ??
        CreativePrefsModel.defaults();
    unawaited(_loadCliConfig());
    unawaited(_loadCreativePrefs());
    _attachController(widget.controller);
    if (widget.initialSession != null) {
      _session = widget.initialSession;
      _loading = false;
      if (widget.initialStreamingText != null &&
          widget.initialStreamingText!.isNotEmpty) {
        _isStreaming = true;
        _streamingText = widget.initialStreamingText!;
      }
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          _emitHeaderState();
          if (widget.embeddedInIde) {
            unawaited(_refreshGraphQuietly());
          }
        }
      });
    } else {
      _loadSession();
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final globalSettings = YggSettingsScope.maybeOf(context);
    if (globalSettings != null) {
      _settings = globalSettings;
      if (_isPrimaryModelConfigured) _showConfigPrompt = false;
    }
  }

  @override
  void didUpdateWidget(covariant PlayPage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!identical(oldWidget.gateway, widget.gateway)) {
      _cliNotifier?.removeListener(_onCliConfigChanged);
      _creativePrefsNotifier?.removeListener(_onCreativePrefsChanged);
      _bindCliNotifier();
      _bindCreativePrefsNotifier();
      _cliConfig =
          CliAgentsConfigStore.peek(widget.gateway, widget.appDataDir) ??
          CliAgentsConfigModel.defaults();
      _creativePrefs =
          CreativePrefsStore.peek(widget.gateway, widget.appDataDir) ??
          CreativePrefsModel.defaults();
      _creativePrefsLoaded = false;
      unawaited(_loadCliConfig());
      unawaited(_loadCreativePrefs());
    } else if (oldWidget.appDataDir != widget.appDataDir) {
      _cliConfig =
          CliAgentsConfigStore.peek(widget.gateway, widget.appDataDir) ??
          CliAgentsConfigModel.defaults();
      _creativePrefs =
          CreativePrefsStore.peek(widget.gateway, widget.appDataDir) ??
          CreativePrefsModel.defaults();
      _creativePrefsLoaded = false;
      unawaited(_loadCliConfig());
      unawaited(_loadCreativePrefs());
    }
    if (oldWidget.settings != widget.settings) {
      _settings = widget.settings;
      if (_isPrimaryModelConfigured) _showConfigPrompt = false;
    }
    if (oldWidget.controller != widget.controller) {
      oldWidget.controller?._detach(this);
      _attachController(widget.controller);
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
    setState(() {
      _cliConfig = next;
      if (_isPrimaryModelConfigured) _showConfigPrompt = false;
    });
  }

  Future<void> _loadCliConfig() async {
    final loaded = await CliAgentsConfigStore.load(
      widget.gateway,
      widget.appDataDir,
    );
    if (!mounted || loaded == _cliConfig) return;
    setState(() {
      _cliConfig = loaded;
      if (_isPrimaryModelConfigured) _showConfigPrompt = false;
    });
  }

  void _bindCreativePrefsNotifier() {
    final next = CreativePrefsStore.notifierFor(widget.gateway);
    _creativePrefsNotifier = next;
    next.addListener(_onCreativePrefsChanged);
  }

  Future<void> _loadCreativePrefs() async {
    final loaded = await CreativePrefsStore.load(
      widget.gateway,
      widget.appDataDir,
      notify: false,
    );
    if (!mounted) return;
    _creativePrefs = loaded;
    _creativePrefsLoaded = true;
  }

  void _onCreativePrefsChanged() {
    final next = CreativePrefsStore.peek(widget.gateway, widget.appDataDir);
    if (next == null || next == _creativePrefs || !mounted) return;
    final prev = _creativePrefs;
    setState(() {
      _creativePrefs = next;
      if (!next.defaultTurnOptions) {
        _turnOptionChips = const <String>[];
      }
    });
    if (!_creativePrefsLoaded) return;
    final session = _session;
    if (session == null) return;
    final livingChanged =
        next.defaultLiving != prev.defaultLiving &&
        session.living != next.defaultLiving;
    final turnOptsChanged =
        next.defaultTurnOptions != prev.defaultTurnOptions &&
        session.preferences.turnOptions != next.defaultTurnOptions;
    if (livingChanged || turnOptsChanged) {
      unawaited(
        _syncSessionCreativePrefs(
          living: livingChanged ? next.defaultLiving : null,
          turnOptions: turnOptsChanged ? next.defaultTurnOptions : null,
        ),
      );
    }
    if (!prev.autoApproveGrowth &&
        next.autoApproveGrowth &&
        session.pendingGrowthCount > 0) {
      unawaited(_acceptAllGrowth());
    }
  }

  Future<void> _syncSessionCreativePrefs({
    bool? living,
    bool? turnOptions,
  }) async {
    final patch = <String, dynamic>{'turnOptions': ?turnOptions};
    try {
      final raw = await widget.gateway.storageUpdateSavePreferences(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        patchJson: jsonEncode(patch),
        living: living,
      );
      if (!mounted) return;
      setState(() {
        _session = WorldSessionBundle.parse(raw);
        if (turnOptions == false) {
          _turnOptionChips = const <String>[];
        }
      });
      _emitHeaderState();
    } catch (_) {
      // 同步失败时保持界面可继续操作，下次变更或手动刷新会重试。
    }
  }

  void _handleSettingsUpdated(AppSettings next) {
    setState(() {
      _settings = next;
      if (_isPrimaryModelConfigured) _showConfigPrompt = false;
    });
    widget.onSettingsUpdated(next);
  }

  @override
  void dispose() {
    _cliNotifier?.removeListener(_onCliConfigChanged);
    _creativePrefsNotifier?.removeListener(_onCreativePrefsChanged);
    _turnEpoch++;
    widget.controller?._detach(this);
    final reqId = _activeRequestId;
    _activeRequestId = null;
    if (reqId != null) {
      unawaited(widget.gateway.llmCancelStream(reqId).catchError((_) => false));
    }
    final keepReqId = _activeBookkeeperRequestId;
    _activeBookkeeperRequestId = null;
    if (keepReqId != null) {
      unawaited(
        widget.gateway.llmCancelStream(keepReqId).catchError((_) => false),
      );
    }
    _streamSub?.cancel();
    _bookkeeperSub?.cancel();
    final completion = _bookkeeperCompletion;
    if (completion != null && !completion.isCompleted) completion.complete();
    _inputCtrl.dispose();
    _inputFocusNode.dispose();
    _scrollCtrl.dispose();
    super.dispose();
  }

  void _prefillInput(String text, {bool focus = true}) {
    if (!mounted) return;
    _inputCtrl.value = TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
    if (focus) {
      if (_session == null) {
        _pendingFocusInput = true;
      } else {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) {
            _inputFocusNode.requestFocus();
          }
        });
      }
    }
  }

  void _attachController(PlayPageController? ctrl) {
    ctrl?._attach(
      this,
      openGrowthInbox: _openGrowthInbox,
      openPreferencesSheet: _openPreferencesSheet,
      openStateDrawer: _openStateDrawer,
      openWorldViewer: _openWorldViewer,
      openCanonizeDialog: _openCanonizeDialog,
      exportPng: () => _exportPackage(asPng: true),
      exportZip: () => _exportPackage(asPng: false),
      openSavesSheet: _openSavesSheet,
      openOpeningDialog: _openOpeningDialog,
      switchSave: _switchSaveById,
      createSave: _createSaveByName,
      promptRenameSave: _promptRenameSave,
      confirmDeleteSave: _confirmDeleteSave,
      prefillInput: _prefillInput,
    );
  }

  void _syncControllerState() {
    widget.controller?._updateState(
      session: _session,
      graph: _graph,
      loading: _loading,
      error: _loadError,
    );
  }

  Future<void> _refreshGraphQuietly() async {
    try {
      final raw = await widget.gateway.storageInspectWorldGraph(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
      );
      if (!mounted) return;
      _graph = WorldGraphModel.parse(raw);
      _syncControllerState();
    } catch (err) {
      if (mounted) {
        ScaffoldMessenger.maybeOf(
          context,
        )?.showSnackBar(SnackBar(content: Text(err.toString())));
      }
    }
  }

  void _emitHeaderState() {
    _syncControllerState();
    final cb = widget.onHeaderStateChanged;
    final s = _session;
    if (cb == null || s == null) return;
    cb(
      PlayHeaderState(
        currentTime: s.currentTime,
        currentLocation: s.currentLocation,
        worldline: s.worldline ?? '',
        pendingGrowthCount: s.pendingGrowthCount,
      ),
    );
  }

  bool get _isPrimaryModelConfigured => isRoleModelConfigured(
    settings: _settings,
    cliConfig: _cliConfig,
    role: CliRoleSlot.primary,
    isDesktop: mounted ? isCliAgentDesktopContext(context) : isCliAgentDesktopSupported(),
  );

  Future<void> _loadSession() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final raw = await widget.gateway.storageLoadWorldSession(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
      );
      if (!mounted) return;
      setState(() {
        _session = WorldSessionBundle.parse(raw);
        _loading = false;
      });
      _emitHeaderState();
      if (_pendingFocusInput) {
        _pendingFocusInput = false;
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) {
            _inputFocusNode.requestFocus();
          }
        });
      }
      if (widget.embeddedInIde) {
        unawaited(_refreshGraphQuietly());
      }
      _scrollToBottom();
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _loadError = err.toString();
        _loading = false;
      });
      _syncControllerState();
    }
  }

  void _scrollToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_scrollCtrl.hasClients) return;
      _scrollCtrl.animateTo(
        _scrollCtrl.position.maxScrollExtent,
        duration: const Duration(milliseconds: 220),
        curve: Curves.easeOut,
      );
    });
  }

  Future<void> _openSettings({
    YggSettingsSection initialSection = YggSettingsSection.models,
  }) async {
    await openYggSettings(
      context,
      gateway: widget.gateway,
      appDataDir: widget.appDataDir,
      initialSettings: _settings,
      onSettingsUpdated: _handleSettingsUpdated,
      themeMode: widget.themeMode,
      onToggleTheme: widget.onToggleTheme,
      initialSection: initialSection,
    );
  }

  Future<void> _sendAction({String? overrideInput}) async {
    if (_isStreaming || _isBookkeeping) return;
    final text = (overrideInput ?? _inputCtrl.text).trim();
    if (text.isEmpty) return;

    if (!_isPrimaryModelConfigured) {
      setState(() => _showConfigPrompt = true);
      return;
    }

    if (overrideInput == null) {
      _inputCtrl.clear();
    }
    final epoch = ++_turnEpoch;
    final targetSaveId = _session?.activeSaveId;
    var enteredBookkeeping = false;
    setState(() {
      _showConfigPrompt = false;
      _turnWarning = null;
      _turnOptionChips = const <String>[];
      _isStreaming = true;
      _streamingInput = text;
      _streamingText = '';
      _streamingReasoningText = '';
      _streamingThoughtExpanded = false;
    });
    _scrollToBottom();

    try {
      // 1. 通过 QuickJS 单源内核确定性组装上下文
      final ctxRaw = await widget.gateway.storagePrepareTurnContext(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        input: text,
      );
      if (!mounted ||
          epoch != _turnEpoch ||
          _session?.activeSaveId != targetSaveId) {
        return;
      }
      final ctxMap = jsonDecode(ctxRaw) as Map<String, dynamic>;
      final renderedSystem = (ctxMap['rendered'] as String?) ?? '';

      // 2. 流式调用主力模型生成叙事正文
      final reqId = 'narr-${DateTime.now().microsecondsSinceEpoch}';
      _activeRequestId = reqId;
      final messages = <LlmMessage>[
        LlmMessage(role: 'system', content: renderedSystem),
        ..._recentHistoryMessages(),
        LlmMessage(role: 'user', content: text),
      ];

      final completer = Completer<String>();
      final buffer = StringBuffer();
      var cancelled = false;
      String? streamErr;

      final isDesktop = isCliAgentDesktopContext(context);
      _streamSub = widget.gateway
          .llmStreamChat(
            buildRoleLlmStreamRequest(
              requestId: reqId,
              settings: _settings,
              cliConfig: _cliConfig,
              appDataDir: widget.appDataDir,
              role: CliRoleSlot.primary,
              isDesktop: isDesktop,
              messages: messages,
              responseMode: LlmResponseMode.text,
              sessionId: 'play:${widget.worldId}:${_session?.activeSaveId ?? ""}',
            ),
          )
          .listen(
            (LlmStreamEvent ev) {
              if (!mounted || epoch != _turnEpoch) return;
              if (ev.kind == LlmStreamEventKind.reasoningDelta &&
                  ev.delta.isNotEmpty) {
                setState(() => _streamingReasoningText += ev.delta);
                _scrollToBottom();
              } else if (ev.kind == LlmStreamEventKind.delta &&
                  ev.delta.isNotEmpty) {
                buffer.write(ev.delta);
                setState(() => _streamingText = buffer.toString());
                _scrollToBottom();
              } else if (ev.kind == LlmStreamEventKind.cancelled) {
                cancelled = true;
                if (!completer.isCompleted) {
                  completer.complete(buffer.toString());
                }
              } else if (ev.kind == LlmStreamEventKind.error) {
                streamErr = ev.error ?? 'Stream error';
                if (!completer.isCompleted) {
                  completer.complete(buffer.toString());
                }
              } else if (ev.kind == LlmStreamEventKind.done) {
                if (!completer.isCompleted) {
                  completer.complete(buffer.toString());
                }
              }
            },
            onError: (Object err) {
              streamErr = err.toString();
              if (!completer.isCompleted) completer.complete(buffer.toString());
            },
            onDone: () {
              if (!completer.isCompleted) completer.complete(buffer.toString());
            },
          );

      final narration = (await completer.future).trim();
      await _streamSub?.cancel();
      _streamSub = null;
      if (_activeRequestId == reqId) _activeRequestId = null;

      if (!mounted ||
          epoch != _turnEpoch ||
          _session?.activeSaveId != targetSaveId) {
        return;
      }
      if (narration.isEmpty) {
        if (overrideInput == null &&
            streamErr != null &&
            _inputCtrl.text.trim().isEmpty) {
          _inputCtrl.value = TextEditingValue(
            text: text,
            selection: TextSelection.collapsed(offset: text.length),
          );
        }
        setState(() {
          _isStreaming = false;
          _streamingInput = '';
          _streamingText = '';
          _streamingReasoningText = '';
          _streamingThoughtExpanded = false;
          if (streamErr != null) _turnWarning = streamErr;
        });
        return;
      }

      if (cancelled || streamErr != null) {
        // 中途停止或上游异常时绝不将截断正文送入记账，仅保守落盘已生成正文
        await widget.gateway.storageCommitNarrationOnly(
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
          input: text,
          narration: narration,
          warning: streamErr ?? '',
        );
        if (mounted && streamErr != null) {
          setState(() => _turnWarning = streamErr);
        }
        await _refreshSessionAfterTurn(
          epoch: epoch,
          targetSaveId: targetSaveId,
        );
        return;
      }

      // 2.5 若开启结尾行动选项，确定性剥离分隔线后编号参考，仅将纯净正文送交后台与存档。
      var cleanNarration = narration;
      var extractedOptions = const <String>[];
      if (_session?.preferences.turnOptions ?? true) {
        try {
          final extRaw = await widget.gateway.playExtractTurnOptions(
            narration: narration,
          );
          if (!mounted ||
              epoch != _turnEpoch ||
              _session?.activeSaveId != targetSaveId) {
            return;
          }
          final ext = PlayExtractedTurnOptions.parse(extRaw);
          if (ext.extracted &&
              ext.cleanNarration.trim().isNotEmpty &&
              ext.options.isNotEmpty) {
            cleanNarration = ext.cleanNarration.trim();
            extractedOptions = ext.options.take(4).toList(growable: false);
          }
        } catch (_) {
          // 剥离异常时保留原正文，不阻断正常回合提交。
        }
      }

      // 3. 后台独立记账与热生长推演（不带聊天历史）
      enteredBookkeeping = true;
      setState(() {
        _isStreaming = false;
        _isBookkeeping = true;
        _streamingText = cleanNarration;
        _streamingReasoningText = '';
        _streamingThoughtExpanded = false;
        _turnOptionChips = extractedOptions;
      });
      await _runBookkeeperAndCommit(
        text,
        cleanNarration,
        epoch: epoch,
        targetSaveId: targetSaveId,
      );
    } catch (err) {
      if (!mounted || epoch != _turnEpoch) return;
      if (overrideInput == null &&
          !enteredBookkeeping &&
          _inputCtrl.text.trim().isEmpty) {
        _inputCtrl.value = TextEditingValue(
          text: text,
          selection: TextSelection.collapsed(offset: text.length),
        );
      }
      setState(() {
        _isStreaming = false;
        _isStreamingOpening = false;
        _isBookkeeping = false;
        _streamingInput = '';
        _streamingText = '';
        _streamingReasoningText = '';
        _streamingThoughtExpanded = false;
        _turnWarning = err.toString();
      });
    }
  }

  Future<void> _generateOpeningNarration({String hint = ''}) async {
    final session = _session;
    if (session == null ||
        session.currentFloor != 0 ||
        _isStreaming ||
        _isBookkeeping) {
      return;
    }
    if (!_isPrimaryModelConfigured) {
      setState(() => _showConfigPrompt = true);
      return;
    }

    final epoch = ++_turnEpoch;
    final targetSaveId = session.activeSaveId;
    setState(() {
      _showConfigPrompt = false;
      _turnWarning = null;
      _turnOptionChips = const <String>[];
      _isStreaming = true;
      _isStreamingOpening = true;
      _streamingInput = '';
      _streamingText = '';
      _streamingReasoningText = '';
      _streamingThoughtExpanded = false;
    });
    _scrollToBottom();

    try {
      final promptRaw = await widget.gateway.storagePrepareOpeningPrompt(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        hint: hint,
      );
      if (!mounted ||
          epoch != _turnEpoch ||
          _session?.activeSaveId != targetSaveId) {
        return;
      }
      final promptMap = jsonDecode(promptRaw) as Map<String, dynamic>;
      final systemPrompt = (promptMap['system'] as String?) ?? '';
      final userPrompt = (promptMap['user'] as String?) ?? '';

      final reqId = 'open-${DateTime.now().microsecondsSinceEpoch}';
      _activeRequestId = reqId;
      final isDesktop = isCliAgentDesktopContext(context);
      final completer = Completer<String>();
      final buffer = StringBuffer();
      var cancelled = false;
      String? streamErr;

      _streamSub = widget.gateway
          .llmStreamChat(
            buildRoleLlmStreamRequest(
              requestId: reqId,
              settings: _settings,
              cliConfig: _cliConfig,
              appDataDir: widget.appDataDir,
              role: CliRoleSlot.primary,
              isDesktop: isDesktop,
              messages: <LlmMessage>[
                LlmMessage(role: 'system', content: systemPrompt),
                LlmMessage(role: 'user', content: userPrompt),
              ],
              responseMode: LlmResponseMode.text,
              sessionId: 'play:${widget.worldId}:${_session?.activeSaveId ?? ""}',
            ),
          )
          .listen(
            (LlmStreamEvent ev) {
              if (!mounted || epoch != _turnEpoch) return;
              if (ev.kind == LlmStreamEventKind.reasoningDelta &&
                  ev.delta.isNotEmpty) {
                setState(() => _streamingReasoningText += ev.delta);
                _scrollToBottom();
              } else if (ev.kind == LlmStreamEventKind.delta &&
                  ev.delta.isNotEmpty) {
                buffer.write(ev.delta);
                setState(() => _streamingText = buffer.toString());
                _scrollToBottom();
              } else if (ev.kind == LlmStreamEventKind.cancelled) {
                cancelled = true;
                if (!completer.isCompleted) {
                  completer.complete(buffer.toString());
                }
              } else if (ev.kind == LlmStreamEventKind.error) {
                streamErr = ev.error ?? 'Stream error';
                if (!completer.isCompleted) {
                  completer.complete(buffer.toString());
                }
              } else if (ev.kind == LlmStreamEventKind.done) {
                if (!completer.isCompleted) {
                  completer.complete(buffer.toString());
                }
              }
            },
            onError: (Object err) {
              streamErr = err.toString();
              if (!completer.isCompleted) completer.complete(buffer.toString());
            },
            onDone: () {
              if (!completer.isCompleted) completer.complete(buffer.toString());
            },
          );

      final narration = (await completer.future).trim();
      await _streamSub?.cancel();
      _streamSub = null;
      if (_activeRequestId == reqId) _activeRequestId = null;

      if (!mounted ||
          epoch != _turnEpoch ||
          _session?.activeSaveId != targetSaveId) {
        return;
      }
      if (narration.isEmpty) {
        setState(() {
          _isStreaming = false;
          _isStreamingOpening = false;
          _streamingInput = '';
          _streamingText = '';
          _streamingReasoningText = '';
          _streamingThoughtExpanded = false;
          if (streamErr != null) _turnWarning = streamErr;
        });
        return;
      }

      var cleanNarration = narration;
      var extractedOptions = const <String>[];
      if (!cancelled &&
          streamErr == null &&
          (_session?.preferences.turnOptions ?? true)) {
        try {
          final extRaw = await widget.gateway.playExtractTurnOptions(
            narration: narration,
          );
          if (!mounted ||
              epoch != _turnEpoch ||
              _session?.activeSaveId != targetSaveId) {
            return;
          }
          final ext = PlayExtractedTurnOptions.parse(extRaw);
          if (ext.extracted &&
              ext.cleanNarration.trim().isNotEmpty &&
              ext.options.isNotEmpty) {
            cleanNarration = ext.cleanNarration.trim();
            extractedOptions = ext.options.take(4).toList(growable: false);
          }
        } catch (_) {
          // 剥离异常时保留原正文。
        }
      }

      final committedRaw = await widget.gateway.storageCommitOpeningNarration(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        narration: cleanNarration,
      );
      if (!mounted ||
          epoch != _turnEpoch ||
          _session?.activeSaveId != targetSaveId) {
        return;
      }
      setState(() {
        _session = WorldSessionBundle.parse(committedRaw);
        _isStreaming = false;
        _isStreamingOpening = false;
        _streamingInput = '';
        _streamingText = '';
        _streamingReasoningText = '';
        _streamingThoughtExpanded = false;
        _turnOptionChips = extractedOptions;
        if (streamErr != null) _turnWarning = streamErr;
      });
      _emitHeaderState();
      if (widget.embeddedInIde) {
        unawaited(_refreshGraphQuietly());
      }
      _scrollToBottom();
    } catch (err) {
      if (!mounted || epoch != _turnEpoch) return;
      setState(() {
        _isStreaming = false;
        _isStreamingOpening = false;
        _streamingInput = '';
        _streamingText = '';
        _streamingReasoningText = '';
        _streamingThoughtExpanded = false;
        _turnWarning = err.toString();
      });
    }
  }

  List<LlmMessage> _recentHistoryMessages() {
    final floors = _session?.floors ?? const <FloorRecordModel>[];
    final recent = floors.length > 6
        ? floors.sublist(floors.length - 6)
        : floors;
    final out = <LlmMessage>[];
    for (final f in recent) {
      if (f.input.trim().isNotEmpty) {
        out.add(LlmMessage(role: 'user', content: f.input));
      }
      if (f.narration.trim().isNotEmpty) {
        out.add(LlmMessage(role: 'assistant', content: f.narration));
      }
    }
    return out;
  }

  Future<void> _runBookkeeperAndCommit(
    String input,
    String narration, {
    required int epoch,
    required String? targetSaveId,
  }) async {
    const maxAttempts = 3;
    bool isCurrent() =>
        mounted &&
        epoch == _turnEpoch &&
        _session?.activeSaveId == targetSaveId;
    bool wasStopped() => _bookkeeperCancelledEpoch == epoch;
    final isDesktop = isCliAgentDesktopContext(context);

    var committed = false;
    var cancelled = false;
    Object? lastError;
    try {
      final keeperRaw = await widget.gateway.storagePrepareBookkeeperPrompt(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        input: input,
        narration: narration,
      );
      if (!isCurrent()) return;
      final keeperMap = jsonDecode(keeperRaw) as Map<String, dynamic>;
      final systemPrompt = (keeperMap['system'] as String?) ?? '';
      final baseUserPrompt = (keeperMap['user'] as String?) ?? '';
      final schemaJson = jsonEncode(keeperMap['schema']);
      final promptGuide = (keeperMap['promptGuide'] as String?)?.trim() ?? '';

      final responseMode = _settings.bookkeeperResponseMode == 'json_schema'
          ? LlmResponseMode.jsonSchema
          : LlmResponseMode.promptJson;
      final useGuide =
          responseMode == LlmResponseMode.promptJson && promptGuide.isNotEmpty;
      final effectiveSystemPrompt = useGuide
          ? '$systemPrompt\n\n$promptGuide'
          : systemPrompt;

      var attemptUserPrompt = baseUserPrompt;
      for (var attempt = 1; attempt <= maxAttempts; attempt++) {
        if (!isCurrent()) return;
        if (wasStopped()) break;
        final buffer = StringBuffer();
        final reqId = 'keep-$attempt-${DateTime.now().microsecondsSinceEpoch}';
        final completion = Completer<void>();
        _bookkeeperCompletion = completion;
        _activeBookkeeperRequestId = reqId;
        try {
          _bookkeeperSub = widget.gateway
              .llmStreamChat(
                buildRoleLlmStreamRequest(
                  requestId: reqId,
                  settings: _settings,
                  cliConfig: _cliConfig,
                  appDataDir: widget.appDataDir,
                  role: CliRoleSlot.bookkeeper,
                  isDesktop: isDesktop,
                  messages: <LlmMessage>[
                    LlmMessage(role: 'system', content: effectiveSystemPrompt),
                    LlmMessage(role: 'user', content: attemptUserPrompt),
                  ],
                  temperature: 0.0,
                  responseMode: responseMode,
                  jsonSchemaName: 'ygg_bookkeeper',
                  jsonSchemaJson: useGuide ? null : schemaJson,
                  sessionId:
                      'play-bk:${widget.worldId}:${_session?.activeSaveId ?? ""}',
                ),
              )
              .listen(
                (event) {
                  if (completion.isCompleted) return;
                  switch (event.kind) {
                    case LlmStreamEventKind.delta:
                      buffer.write(event.delta);
                    case LlmStreamEventKind.reasoningDelta:
                      break;
                    case LlmStreamEventKind.cancelled:
                      cancelled = true;
                      completion.complete();
                    case LlmStreamEventKind.error:
                      completion.completeError(
                        StateError(event.error ?? 'Bookkeeper stream error'),
                      );
                    case LlmStreamEventKind.done:
                      completion.complete();
                  }
                },
                onError: (Object err) {
                  if (!completion.isCompleted) completion.completeError(err);
                },
                onDone: () {
                  if (!completion.isCompleted) completion.complete();
                },
              );
          await completion.future;
        } catch (err) {
          lastError = err;
        } finally {
          final subscription = _bookkeeperSub;
          _bookkeeperSub = null;
          _bookkeeperCompletion = null;
          if (_activeBookkeeperRequestId == reqId) {
            _activeBookkeeperRequestId = null;
          }
          if (subscription != null) {
            unawaited(subscription.cancel().catchError((_) {}));
          }
        }

        if (!isCurrent()) return;
        if (cancelled || wasStopped()) break;
        final output = buffer.toString().trim();
        if (lastError == null) {
          try {
            if (output.isEmpty) throw StateError('Empty bookkeeper response');
            await widget.gateway.storageCommitTurn(
              appDataDir: widget.appDataDir,
              worldId: widget.worldId,
              input: input,
              narration: narration,
              keepJsonText: output,
              allowPartial: true,
            );
            committed = true;
            break;
          } catch (err) {
            lastError = err;
          }
        }
        if (attempt < maxAttempts && !wasStopped()) {
          attemptUserPrompt = buildBookkeeperRepairPrompt(
            baseUserPrompt,
            lastOutput: output,
            errorMessage: lastError.toString(),
          );
          lastError = null;
        }
      }
    } catch (err) {
      lastError = err;
    }

    if (!isCurrent()) return;
    if (!committed) {
      final warning = cancelled || wasStopped() ? '' : lastError.toString();
      await widget.gateway.storageCommitNarrationOnly(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        input: input,
        narration: narration,
        warning: warning,
      );
      if (!mounted || !isCurrent()) return;
      if (warning.isNotEmpty) {
        final l10n = AppLocalizations.of(context)!;
        setState(
          () => _turnWarning = '${l10n.playBookkeeperWarningPrefix}$warning',
        );
      }
    }
    await _refreshSessionAfterTurn(epoch: epoch, targetSaveId: targetSaveId);
  }

  Future<void> _refreshSessionAfterTurn({
    required int epoch,
    required String? targetSaveId,
  }) async {
    final raw = await widget.gateway.storageLoadWorldSession(
      appDataDir: widget.appDataDir,
      worldId: widget.worldId,
    );
    if (!mounted ||
        epoch != _turnEpoch ||
        _session?.activeSaveId != targetSaveId) {
      return;
    }
    setState(() {
      _session = WorldSessionBundle.parse(raw);
      _isStreaming = false;
      _isStreamingOpening = false;
      _isBookkeeping = false;
      _streamingInput = '';
      _streamingText = '';
      _streamingReasoningText = '';
      _streamingThoughtExpanded = false;
    });
    _emitHeaderState();
    if (widget.embeddedInIde) {
      unawaited(_refreshGraphQuietly());
    }
    _scrollToBottom();
  }

  Future<void> _stopGeneration() async {
    if (_isBookkeeping) _bookkeeperCancelledEpoch = _turnEpoch;
    final reqId = _activeRequestId;
    if (reqId != null) {
      await widget.gateway.llmCancelStream(reqId).catchError((_) => false);
    }
    final keepReqId = _activeBookkeeperRequestId;
    if (keepReqId != null) {
      final completion = _bookkeeperCompletion;
      if (completion != null && !completion.isCompleted) completion.complete();
      await widget.gateway.llmCancelStream(keepReqId).catchError((_) => false);
    }
  }

  Future<void> _confirmRollback() async {
    final session = _session;
    if (session == null || session.currentFloor <= 0) return;
    final l10n = AppLocalizations.of(context)!;
    final targetFloor = session.currentFloor - 1;
    final growthCount = session.growthInbox
        .where(
          (GrowthInboxItemModel it) =>
              it.floor > targetFloor &&
              it.kind != 'event' &&
              it.status != 'discarded',
        )
        .length;
    bool rollbackGrowth = false;
    final confirmedRollbackGrowth = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => StatefulBuilder(
        builder: (BuildContext innerCtx, StateSetter setLocalState) =>
            AlertDialog(
              title: Text(l10n.playRollbackConfirmTitle),
              content: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(l10n.playRollbackConfirmBody(session.currentFloor)),
                  const SizedBox(height: 12),
                  CheckboxListTile(
                    key: const Key('play-rollback-growth-checkbox'),
                    contentPadding: EdgeInsets.zero,
                    dense: true,
                    controlAffinity: ListTileControlAffinity.leading,
                    value: rollbackGrowth,
                    title: Text(
                      growthCount > 0
                          ? l10n.playRollbackWithGrowthCountLabel(growthCount)
                          : l10n.playRollbackWithGrowthLabel,
                      style: Theme.of(innerCtx).textTheme.bodySmall,
                    ),
                    onChanged: (bool? next) =>
                        setLocalState(() => rollbackGrowth = next ?? false),
                  ),
                ],
              ),
              actions: <Widget>[
                TextButton(
                  onPressed: () => Navigator.of(ctx).pop(null),
                  child: Text(l10n.commonCancel),
                ),
                FilledButton(
                  key: const Key('play-confirm-rollback-button'),
                  onPressed: () => Navigator.of(ctx).pop(rollbackGrowth),
                  child: Text(l10n.commonConfirm),
                ),
              ],
            ),
      ),
    );
    if (confirmedRollbackGrowth == null) return;
    final raw = await widget.gateway.storageRollbackTurn(
      appDataDir: widget.appDataDir,
      worldId: widget.worldId,
      targetFloor: targetFloor,
      rollbackGrowth: confirmedRollbackGrowth,
    );
    if (!mounted) return;
    setState(() {
      _session = WorldSessionBundle.parse(raw);
      _turnOptionChips = const <String>[];
    });
    _emitHeaderState();
    if (widget.embeddedInIde) {
      unawaited(_refreshGraphQuietly());
    }
  }

  Future<void> _regenerateLastFloor() async {
    if (_isStreaming || _isBookkeeping) return;
    final session = _session;
    if (session == null || session.currentFloor <= 0) return;
    if (!_isPrimaryModelConfigured) {
      setState(() => _showConfigPrompt = true);
      return;
    }
    final lastFloor = session.floors.last;
    final lastInput = lastFloor.input.trim();
    if (lastInput.isEmpty) return;

    final hasReviewedGrowth = session.growthInbox.any(
      (GrowthInboxItemModel it) =>
          it.floor == session.currentFloor &&
          it.kind != 'event' &&
          ((!it.autoApproved && it.status == 'accepted') ||
              it.status == 'edited'),
    );
    final raw = await widget.gateway.storageRollbackTurn(
      appDataDir: widget.appDataDir,
      worldId: widget.worldId,
      targetFloor: session.currentFloor - 1,
      rollbackGrowth: !hasReviewedGrowth,
    );
    if (!mounted) return;
    setState(() {
      _session = WorldSessionBundle.parse(raw);
      _turnOptionChips = const <String>[];
    });
    await _sendAction(overrideInput: lastInput);
  }

  Future<void> _resolveGrowthItem(
    String itemId,
    String action,
    String editsJson,
  ) async {
    final raw = await widget.gateway.storageResolveGrowthItem(
      appDataDir: widget.appDataDir,
      worldId: widget.worldId,
      itemId: itemId,
      action: action,
      editsJson: editsJson,
    );
    if (!mounted) return;
    setState(() => _session = WorldSessionBundle.parse(raw));
    _emitHeaderState();
    if (widget.embeddedInIde) {
      unawaited(_refreshGraphQuietly());
    }
  }

  Future<void> _acceptAllGrowth() async {
    await _resolveGrowthItem('*', 'accept_all', '');
  }

  Future<void> _handleInlineGrowthAction(String itemId, String action) async {
    if (_busyInlineGrowthId != null) return;
    setState(() => _busyInlineGrowthId = itemId);
    try {
      await _resolveGrowthItem(itemId, action, '');
    } catch (err) {
      if (mounted) {
        ScaffoldMessenger.maybeOf(
          context,
        )?.showSnackBar(SnackBar(content: Text(err.toString())));
      }
    } finally {
      if (mounted) {
        setState(() => _busyInlineGrowthId = null);
      }
    }
  }

  Future<void> _setAutoApproveGrowth(bool next) async {
    final updated = _creativePrefs.copyWith(autoApproveGrowth: next);
    _creativePrefs = updated;
    if (mounted) setState(() {});
    final saved = await CreativePrefsStore.save(
      widget.gateway,
      widget.appDataDir,
      updated,
    );
    if (!mounted) return;
    setState(() => _creativePrefs = saved);
    if (saved.autoApproveGrowth && (_session?.pendingGrowthCount ?? 0) > 0) {
      await _acceptAllGrowth();
    }
  }

  String _growthKindLabel(AppLocalizations l10n, String kind) {
    switch (kind) {
      case 'role':
        return l10n.growthKindRole;
      case 'location':
        return l10n.growthKindLocation;
      case 'faction':
        return l10n.growthKindFaction;
      case 'equipment':
        return l10n.growthKindEquipment;
      case 'state_change':
        return l10n.growthKindStateChange;
      default:
        return l10n.growthKindEvent;
    }
  }

  Future<void> _openGrowthInbox() async {
    final session = _session;
    if (session == null) return;
    Widget buildContent(BuildContext sheetContext) {
      return StatefulBuilder(
        builder: (BuildContext ctx, StateSetter setSheetState) {
          final currentItems = _session?.growthInbox ?? session.growthInbox;
          return GrowthInboxSheet(
            items: currentItems,
            asDialog: widget.embeddedInIde,
            autoApproveGrowth: _creativePrefs.autoApproveGrowth,
            onAcceptAll: () async {
              await _acceptAllGrowth();
              if (ctx.mounted) setSheetState(() {});
            },
            onAutoApproveChanged: (bool next) async {
              await _setAutoApproveGrowth(next);
              if (ctx.mounted) setSheetState(() {});
            },
            onResolve:
                (
                  GrowthInboxItemModel item,
                  String action,
                  String editsJson,
                ) async {
                  await _resolveGrowthItem(item.id, action, editsJson);
                  if (ctx.mounted) setSheetState(() {});
                },
          );
        },
      );
    }

    if (widget.embeddedInIde) {
      await showDialog<void>(context: context, builder: buildContent);
      return;
    }
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: buildContent,
    );
  }

  Future<void> _openStateDrawer() async {
    try {
      final raw = await widget.gateway.storageInspectWorldGraph(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
      );
      final graph = WorldGraphModel.parse(raw);
      _graph = graph;
      _syncControllerState();
      if (!mounted) return;
      if (widget.embeddedInIde) {
        await showDialog<void>(
          context: context,
          builder: (_) => ReadonlyStateDrawer(graph: graph, asDialog: true),
        );
        return;
      }
      final isWide = MediaQuery.sizeOf(context).width >= 820;
      if (isWide) {
        await showGeneralDialog<void>(
          context: context,
          barrierDismissible: true,
          barrierLabel: 'state-drawer',
          barrierColor: Theme.of(context).colorScheme.scrim,
          pageBuilder: (BuildContext ctx, _, _) {
            return Align(
              alignment: Alignment.centerRight,
              child: Material(
                color: Colors.transparent,
                child: SizedBox(
                  width: 400,
                  height: double.infinity,
                  child: ReadonlyStateDrawer(graph: graph, isSideSheet: true),
                ),
              ),
            );
          },
        );
      } else {
        await showModalBottomSheet<void>(
          context: context,
          isScrollControlled: true,
          backgroundColor: Colors.transparent,
          builder: (_) => ReadonlyStateDrawer(graph: graph),
        );
      }
    } catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(err.toString())));
    }
  }

  void _focusPlayStateSurface() {
    if (widget.embeddedInIde && widget.onFocusPlaySidebar != null) {
      widget.onFocusPlaySidebar!();
      return;
    }
    unawaited(_openStateDrawer());
  }

  Future<void> _openWorldViewer() async {
    final session = _session;
    if (session == null) return;
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => WorldViewerPage(
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
          worldTitle: session.title,
        ),
      ),
    );
  }

  Future<void> _openCanonizeDialog() async {
    final l10n = AppLocalizations.of(context)!;
    final applied = await showDialog<CanonizeResultModel>(
      context: context,
      builder: (_) => CanonizeChatDialog(
        gateway: widget.gateway,
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
      ),
    );
    if (applied != null && applied.ok && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(l10n.canonizeAppliedSuccess(applied.planId ?? '')),
        ),
      );
    }
  }

  Future<void> _exportPackage({required bool asPng}) async {
    final l10n = AppLocalizations.of(context)!;
    final session = _session;
    if (session == null) return;
    final ext = asPng ? 'png' : 'zip';
    final fileName = sanitizeExportFileName(
      session.title,
      ext,
      fallback: 'yggdrasill_world',
    );
    final stagePath =
        '${widget.appDataDir}${Platform.pathSeparator}exports${Platform.pathSeparator}${widget.worldId}.$ext';
    try {
      final exported = await exportStagedFile(
        stagePath: stagePath,
        fileName: fileName,
        mimeType: asPng ? 'image/png' : 'application/zip',
        produceStageFile: (String path) => asPng
            ? widget.gateway.packageExportCardPng(
                appDataDir: widget.appDataDir,
                worldId: widget.worldId,
                outputPath: path,
              )
            : widget.gateway.packageExportWorldZip(
                appDataDir: widget.appDataDir,
                worldId: widget.worldId,
                outputPath: path,
              ),
      );
      if (!mounted || exported == null) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            l10n.libraryExportSuccess(
              exported.destinationLabel,
              (exported.artifact.bytes.toDouble() / 1024).toStringAsFixed(1),
            ),
          ),
        ),
      );
    } catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.libraryExportError(err.toString()))),
      );
    }
  }

  bool _blockSaveSwitchIfBusy() {
    if (!_isStreaming && !_isBookkeeping) return false;
    if (mounted) {
      final l10n = AppLocalizations.of(context)!;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(l10n.playBusySwitchSaveBlocked)));
    }
    return true;
  }

  Future<void> _switchSaveById(String saveId) async {
    if (_blockSaveSwitchIfBusy()) return;
    final raw = await widget.gateway.storageSwitchSave(
      appDataDir: widget.appDataDir,
      worldId: widget.worldId,
      saveId: saveId,
    );
    if (!mounted) return;
    setState(() {
      _session = WorldSessionBundle.parse(raw);
      _streamingReasoningText = '';
      _streamingThoughtExpanded = false;
      _turnOptionChips = const <String>[];
    });
    _emitHeaderState();
    if (widget.embeddedInIde) {
      unawaited(_refreshGraphQuietly());
    }
    _scrollToBottom();
  }

  Future<void> _createSaveByName(String saveName) async {
    if (_blockSaveSwitchIfBusy()) return;
    final raw = await widget.gateway.storageCreateSave(
      appDataDir: widget.appDataDir,
      worldId: widget.worldId,
      saveName: saveName,
    );
    if (!mounted) return;
    setState(() {
      _session = WorldSessionBundle.parse(raw);
      _streamingReasoningText = '';
      _streamingThoughtExpanded = false;
      _turnOptionChips = const <String>[];
    });
    _emitHeaderState();
    if (widget.embeddedInIde) {
      unawaited(_refreshGraphQuietly());
    }
    _scrollToBottom();
  }

  Future<List<SaveSlotItem>?> _renameSaveById(
    String saveId,
    String saveName,
  ) async {
    if (_blockSaveSwitchIfBusy()) return null;
    try {
      final raw = await widget.gateway.storageRenameSave(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        saveId: saveId,
        saveName: saveName,
      );
      if (!mounted) return null;
      final next = WorldSessionBundle.parse(raw);
      setState(() => _session = next);
      _emitHeaderState();
      return next.saves;
    } catch (err) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(err.toString())));
      }
      return null;
    }
  }

  Future<List<SaveSlotItem>?> _deleteSaveById(String saveId) async {
    if (_blockSaveSwitchIfBusy()) return null;
    try {
      final raw = await widget.gateway.storageDeleteSave(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        saveId: saveId,
      );
      if (!mounted) return null;
      final next = WorldSessionBundle.parse(raw);
      setState(() {
        _session = next;
        _streamingReasoningText = '';
        _streamingThoughtExpanded = false;
        _turnOptionChips = const <String>[];
      });
      _emitHeaderState();
      if (widget.embeddedInIde) {
        unawaited(_refreshGraphQuietly());
      }
      _scrollToBottom();
      return next.saves;
    } catch (err) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(err.toString())));
      }
      return null;
    }
  }

  Future<List<SaveSlotItem>?> _promptRenameSave(SaveSlotItem slot) async {
    if (_blockSaveSwitchIfBusy()) return null;
    final nextName = await showDialog<String>(
      context: context,
      builder: (_) => _RenameSaveDialog(initialName: slot.name),
    );
    if (nextName == null || !mounted) return null;
    return _renameSaveById(slot.saveId, nextName);
  }

  Future<List<SaveSlotItem>?> _confirmDeleteSave(SaveSlotItem slot) async {
    if (_blockSaveSwitchIfBusy()) return null;
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final isOnlySave = (_session?.saves.length ?? 0) <= 1;
    final body = isOnlySave
        ? l10n.playSavesResetConfirmBody(slot.name)
        : l10n.playSavesDeleteConfirmBody(slot.name);
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        title: Text(l10n.playSavesDeleteConfirmTitle),
        content: Text(body),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(l10n.commonCancel),
          ),
          FilledButton(
            key: const Key('play-save-delete-confirm'),
            style: FilledButton.styleFrom(
              backgroundColor: tokens.semanticError,
              foregroundColor: Theme.of(ctx).colorScheme.onPrimary,
            ),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(l10n.commonDelete),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return null;
    return _deleteSaveById(slot.saveId);
  }

  Future<void> _openPreferencesSheet() async {
    final session = _session;
    if (session == null) return;
    void onUpdated(WorldSessionBundle next) {
      if (!mounted) return;
      setState(() {
        _session = next;
        if (!next.preferences.turnOptions) {
          _turnOptionChips = const <String>[];
        }
      });
      _emitHeaderState();
    }

    void openGlobalCreativeSettings() {
      unawaited(_openSettings(initialSection: YggSettingsSection.creative));
    }

    if (widget.embeddedInIde) {
      await showDialog<void>(
        context: context,
        builder: (_) => PlayPreferencesSheet(
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
          initialSession: session,
          onSessionUpdated: onUpdated,
          onOpenGlobalSettings: openGlobalCreativeSettings,
          asDialog: true,
        ),
      );
      return;
    }
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => PlayPreferencesSheet(
        gateway: widget.gateway,
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        initialSession: session,
        onSessionUpdated: onUpdated,
        onOpenGlobalSettings: openGlobalCreativeSettings,
        asDialog: false,
      ),
    );
  }

  String _identityLabel(AppLocalizations l10n, PlayerIdentityModel identity) {
    if (identity.isRoleplay && identity.displayName.isNotEmpty) {
      return l10n.playIdentityRoleplayTag(identity.displayName);
    }
    if (identity.displayName.isNotEmpty) {
      return l10n.playIdentityCustomTag(identity.displayName);
    }
    return l10n.playIdentityCustomUnnamed;
  }

  Future<void> _openOpeningDialog({bool replaceActiveIfUnused = false}) async {
    if (_blockSaveSwitchIfBusy()) return;
    if (_graph == null) {
      await _refreshGraphQuietly();
      if (!mounted) return;
    }
    final plans = _graph?.openingPlans ?? const <OpeningPlanItem>[];
    final characters = _graph?.characters ?? const <WorldCharacterGroup>[];
    final session = _session;
    NormsOverviewModel? normsOverview;
    try {
      final rawOverview = await widget.gateway.normsLoadOverview(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
      );
      normsOverview = NormsOverviewModel.parse(rawOverview);
    } catch (err) {
      if (mounted) {
        ScaffoldMessenger.maybeOf(
          context,
        )?.showSnackBar(SnackBar(content: Text(err.toString())));
      }
      return;
    }
    if (!mounted) return;

    final RoleplayOpeningResult? result;
    if (widget.embeddedInIde) {
      result = await showDialog<RoleplayOpeningResult>(
        context: context,
        builder: (_) => RoleplayOpeningDialog(
          openingPlans: plans,
          characters: characters,
          initialPlanId: session?.openingPlanId,
          defaultRoleId: _graph?.defaultRoleId,
          defaultGreeting: _graph?.defaultGreeting ?? '',
          initialIdentity: session?.playerIdentity,
          initialPreferences: session?.preferences,
          initialLiving: session?.living ?? true,
          normsOverview: normsOverview,
          showSaveNameField: !replaceActiveIfUnused,
          replaceActiveIfUnused: replaceActiveIfUnused,
          asDialog: true,
        ),
      );
    } else {
      result = await showModalBottomSheet<RoleplayOpeningResult>(
        context: context,
        isScrollControlled: true,
        backgroundColor: Colors.transparent,
        builder: (_) => RoleplayOpeningDialog(
          openingPlans: plans,
          characters: characters,
          initialPlanId: session?.openingPlanId,
          defaultRoleId: _graph?.defaultRoleId,
          defaultGreeting: _graph?.defaultGreeting ?? '',
          initialIdentity: session?.playerIdentity,
          initialPreferences: session?.preferences,
          initialLiving: session?.living ?? true,
          normsOverview: normsOverview,
          showSaveNameField: !replaceActiveIfUnused,
          replaceActiveIfUnused: replaceActiveIfUnused,
          asDialog: false,
        ),
      );
    }
    if (result == null || !mounted) return;

    try {
      final raw = await widget.gateway.storageCreateSaveWithOpening(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        saveName: result.saveName,
        openingOptionsJson: result.toOpeningOptionsJson(),
      );
      if (!mounted) return;
      setState(() {
        _session = WorldSessionBundle.parse(raw);
        _turnOptionChips = const <String>[];
      });
      _emitHeaderState();
      if (widget.embeddedInIde) {
        unawaited(_refreshGraphQuietly());
      }
      _scrollToBottom();
      if (result.openingMode == 'ai') {
        if (!_isPrimaryModelConfigured) {
          setState(() => _showConfigPrompt = true);
        } else {
          unawaited(_generateOpeningNarration(hint: result.openingHint));
        }
      }
    } catch (err) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(err.toString())));
    }
  }

  Future<void> _openSavesSheet() async {
    if (widget.embeddedInIde) {
      await showDialog<void>(
        context: context,
        builder: (_) => _SavesSheet(
          saves: _session?.saves ?? const <SaveSlotItem>[],
          asDialog: true,
          onSwitchSave: _switchSaveById,
          onRenameSave: _promptRenameSave,
          onDeleteSave: _confirmDeleteSave,
          onCreateWithOpening: () =>
              _openOpeningDialog(replaceActiveIfUnused: false),
        ),
      );
      return;
    }
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _SavesSheet(
        saves: _session?.saves ?? const <SaveSlotItem>[],
        onSwitchSave: _switchSaveById,
        onRenameSave: _promptRenameSave,
        onDeleteSave: _confirmDeleteSave,
        onCreateWithOpening: () =>
            _openOpeningDialog(replaceActiveIfUnused: false),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final session = _session;
    final pendingCount = session?.pendingGrowthCount ?? 0;
    final subtitleParts = <String>[
      if (session != null && session.currentTime.isNotEmpty)
        session.currentTime,
      if (session != null && session.currentLocation.isNotEmpty)
        session.currentLocation,
    ];

    return Scaffold(
      backgroundColor: tokens.canvas,
      appBar: widget.embeddedInIde
          ? null
          : AppBar(
              automaticallyImplyLeading: false,
              centerTitle: true,
              titleSpacing: 8,
              leading: Navigator.of(context).canPop()
                  ? IconButton(
                      key: const Key('play-back-button'),
                      tooltip: l10n.commonBack,
                      onPressed: () => Navigator.of(context).maybePop(),
                      icon: const Icon(YggIcons.chevronLeft, size: 20),
                    )
                  : null,
              title:
                  widget.modeSwitcher ??
                  Text(
                    session?.title ?? l10n.appTitle,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
              actions: <Widget>[
                if (widget.onOpenAgentAssistant != null)
                  IconButton(
                    key: const Key('play-open-agent-button'),
                    tooltip: l10n.agentPanelTitle,
                    visualDensity: VisualDensity.compact,
                    padding: EdgeInsets.zero,
                    constraints: const BoxConstraints(
                      minWidth: 36,
                      minHeight: 36,
                    ),
                    style: const ButtonStyle(
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    ),
                    onPressed: widget.onOpenAgentAssistant,
                    icon: const Icon(YggIcons.bot, size: 18),
                  ),
                PopupMenuButton<String>(
                  key: const Key('play-more-menu'),
                  tooltip: l10n.commonMore,
                  padding: EdgeInsets.zero,
                  style: IconButton.styleFrom(
                    visualDensity: VisualDensity.compact,
                    minimumSize: const Size(36, 36),
                    fixedSize: const Size(36, 36),
                    padding: EdgeInsets.zero,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  ),
                  icon: const Icon(YggIcons.more, size: 18),
                  onSelected: (String value) {
                    switch (value) {
                      case 'saves':
                        _openSavesSheet();
                        break;
                      case 'canonize':
                        _openCanonizeDialog();
                        break;
                      case 'export_png':
                        _exportPackage(asPng: true);
                        break;
                      case 'export_zip':
                        _exportPackage(asPng: false);
                        break;
                    }
                  },
                  itemBuilder: (BuildContext ctx) => <PopupMenuEntry<String>>[
                    PopupMenuItem<String>(
                      key: const Key('play-menu-saves'),
                      value: 'saves',
                      child: Row(
                        children: <Widget>[
                          Icon(
                            YggIcons.bookmark,
                            size: 14,
                            color: tokens.inkSecondary,
                          ),
                          const SizedBox(width: 8),
                          Text(l10n.playMenuSaves),
                        ],
                      ),
                    ),
                    PopupMenuItem<String>(
                      key: const Key('play-menu-canonize'),
                      value: 'canonize',
                      child: Row(
                        children: <Widget>[
                          Icon(
                            YggIcons.importFile,
                            size: 14,
                            color: tokens.inkSecondary,
                          ),
                          const SizedBox(width: 8),
                          Text(l10n.playMenuCanonize),
                        ],
                      ),
                    ),
                    const PopupMenuDivider(),
                    PopupMenuItem<String>(
                      value: 'export_png',
                      child: Row(
                        children: <Widget>[
                          Icon(
                            YggIcons.exportPng,
                            size: 14,
                            color: tokens.inkSecondary,
                          ),
                          const SizedBox(width: 8),
                          Text(l10n.playMenuExportPng),
                        ],
                      ),
                    ),
                    PopupMenuItem<String>(
                      value: 'export_zip',
                      child: Row(
                        children: <Widget>[
                          Icon(
                            YggIcons.exportZip,
                            size: 14,
                            color: tokens.inkSecondary,
                          ),
                          const SizedBox(width: 8),
                          Text(l10n.playMenuExportZip),
                        ],
                      ),
                    ),
                  ],
                ),
                const SizedBox(width: 4),
              ],
            ),
      body: _loading
          ? Center(
              child: CircularProgressIndicator(color: tokens.accentPrimary),
            )
          : _loadError != null
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(YggSpacing.lg),
                child: Text(
                  _loadError!,
                  style: Theme.of(
                    context,
                  ).textTheme.bodySmall?.copyWith(color: tokens.semanticError),
                ),
              ),
            )
          : Column(
              children: <Widget>[
                if (widget.embeddedInIde)
                  _buildEmbeddedPaneHeader(
                    context,
                    l10n,
                    tokens,
                    subtitleParts: subtitleParts,
                    pendingCount: pendingCount,
                  )
                else if (session != null)
                  _buildMobileContextBar(
                    context,
                    l10n,
                    tokens,
                    session,
                    pendingCount: pendingCount,
                  ),
                if (_showConfigPrompt)
                  _buildModelConfigBanner(context, l10n, tokens),
                if (_turnWarning != null)
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(
                      horizontal: YggSpacing.md,
                      vertical: YggSpacing.sm,
                    ),
                    color: tokens.semanticWarningSoft,
                    child: Text(
                      _turnWarning!,
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: tokens.semanticWarning,
                      ),
                    ),
                  ),
                Expanded(
                  child: _buildReadingStream(context, l10n, tokens, session!),
                ),
                _buildBottomInputBar(context, l10n, tokens, session),
              ],
            ),
    );
  }

  Widget _buildMobileContextBar(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    WorldSessionBundle session, {
    required int pendingCount,
  }) {
    final activeSave = session.saves.where((s) => s.isActive).firstOrNull;
    final saveLabel = (activeSave != null && activeSave.name.trim().isNotEmpty)
        ? activeSave.name.trim()
        : l10n.playMenuSaves;
    final isFloorZero = session.currentFloor == 0;
    final identityLabel = session.playerIdentity.configured
        ? _identityLabel(l10n, session.playerIdentity)
        : session.title;
    final currentTime = session.currentTime.trim();
    final currentLocation = session.currentLocation.trim();

    return Container(
      key: const Key('play-mobile-context-bar'),
      constraints: const BoxConstraints(minHeight: 40),
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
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
                  Tooltip(
                    message: l10n.playMenuSaves,
                    child: Material(
                      color: tokens.surfaceSubtle,
                      borderRadius: BorderRadius.circular(tokens.radiusTag),
                      child: InkWell(
                        key: const Key('play-save-pill'),
                        borderRadius: BorderRadius.circular(tokens.radiusTag),
                        onTap: _openSavesSheet,
                        child: Padding(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 6,
                            vertical: 2.5,
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: <Widget>[
                              Icon(
                                YggIcons.bookmark,
                                size: 11,
                                color: tokens.inkPrimary,
                              ),
                              const SizedBox(width: 3),
                              ConstrainedBox(
                                constraints: const BoxConstraints(
                                  maxWidth: 112,
                                ),
                                child: Text(
                                  saveLabel,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: Theme.of(context).textTheme.labelSmall
                                      ?.copyWith(
                                        fontSize: 10.5,
                                        fontWeight: FontWeight.w600,
                                        color: tokens.inkPrimary,
                                        height: 1.25,
                                      ),
                                ),
                              ),
                              const SizedBox(width: 2),
                              Icon(
                                YggIcons.chevronDown,
                                size: 11,
                                color: tokens.inkSecondary,
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 6),
                  Tooltip(
                    message: isFloorZero
                        ? l10n.playOpeningActionTooltip
                        : l10n.playTooltipStateDrawer,
                    child: Material(
                      color: Colors.transparent,
                      borderRadius: BorderRadius.circular(tokens.radiusTag),
                      child: InkWell(
                        key: const Key('play-opening-button'),
                        borderRadius: BorderRadius.circular(tokens.radiusTag),
                        onTap: isFloorZero
                            ? () => _openOpeningDialog(
                                replaceActiveIfUnused: true,
                              )
                            : _openStateDrawer,
                        child: YggPill(
                          icon: YggIcons.character,
                          label: identityLabel,
                          foreground: tokens.inkPrimary,
                          background: tokens.surfaceSubtle,
                          compact: true,
                        ),
                      ),
                    ),
                  ),
                  if (currentTime.isNotEmpty) ...<Widget>[
                    const SizedBox(width: 6),
                    Tooltip(
                      message: l10n.playTooltipStateDrawer,
                      child: Material(
                        color: Colors.transparent,
                        borderRadius: BorderRadius.circular(YggRadii.pill),
                        child: InkWell(
                          borderRadius: BorderRadius.circular(YggRadii.pill),
                          onTap: _openStateDrawer,
                          child: YggPill(
                            icon: YggIcons.clock,
                            label: currentTime,
                            foreground: tokens.inkSecondary,
                            background: tokens.surfaceSubtle,
                            compact: true,
                          ),
                        ),
                      ),
                    ),
                  ],
                  if (currentLocation.isNotEmpty) ...<Widget>[
                    const SizedBox(width: 6),
                    Tooltip(
                      message: l10n.playTooltipStateDrawer,
                      child: Material(
                        color: Colors.transparent,
                        borderRadius: BorderRadius.circular(YggRadii.pill),
                        child: InkWell(
                          borderRadius: BorderRadius.circular(YggRadii.pill),
                          onTap: _openStateDrawer,
                          child: YggPill(
                            icon: YggIcons.location,
                            label: currentLocation,
                            foreground: tokens.inkSecondary,
                            background: tokens.surfaceSubtle,
                            compact: true,
                          ),
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
          Container(
            width: 1,
            height: 16,
            margin: const EdgeInsets.symmetric(horizontal: 6),
            color: tokens.borderSubtle,
          ),
          _PlayHeaderGrowthButton(
            buttonKey: const Key('play-growth-inbox-button'),
            tooltip: l10n.playTooltipGrowthInbox,
            pendingCount: pendingCount,
            size: 32,
            iconSize: 17,
            defaultIconColor: tokens.inkPrimary,
            onPressed: _openGrowthInbox,
          ),
          const SizedBox(width: 2),
          YggChromeIconButton(
            key: const Key('play-prefs-button'),
            icon: YggIcons.playPrefs,
            tooltip: l10n.playPrefsTooltip,
            size: 32,
            iconSize: 17,
            iconColor: tokens.inkPrimary,
            onPressed: _openPreferencesSheet,
          ),
          const SizedBox(width: 2),
          YggChromeIconButton(
            key: const Key('play-state-drawer-button'),
            icon: YggIcons.sliders,
            tooltip: l10n.playTooltipStateDrawer,
            size: 32,
            iconSize: 17,
            iconColor: tokens.inkPrimary,
            onPressed: _openStateDrawer,
          ),
          const SizedBox(width: 2),
          YggChromeIconButton(
            key: const Key('play-world-viewer-button'),
            icon: YggIcons.worldTree,
            tooltip: l10n.playTooltipWorldViewer,
            size: 32,
            iconSize: 17,
            iconColor: tokens.inkPrimary,
            onPressed: _openWorldViewer,
          ),
        ],
      ),
    );
  }

  Widget _buildEmbeddedPaneHeader(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens, {
    required List<String> subtitleParts,
    required int pendingCount,
  }) {
    final session = _session;
    final isFloorZero = (session?.currentFloor ?? 0) == 0;
    final saves = session?.saves ?? const <SaveSlotItem>[];
    final worldlineLabel =
        (session?.worldline != null && session!.worldline!.trim().isNotEmpty)
        ? session.worldline!.trim()
        : l10n.stateLabelWorldlineDefault;
    final currentTime = session?.currentTime.trim() ?? '';
    final activeSave = saves.where((s) => s.isActive).firstOrNull;
    final saveLabel = (activeSave != null && activeSave.name.trim().isNotEmpty)
        ? activeSave.name.trim()
        : l10n.playMenuSaves;
    final identity = session?.playerIdentity ?? const PlayerIdentityModel();
    final identityText = _identityLabel(l10n, identity);

    return Container(
      key: const Key('ide-play-pane-header'),
      height: 36,
      padding: const EdgeInsets.symmetric(horizontal: 10),
      decoration: BoxDecoration(
        color: tokens.surfaceElevated,
        border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
      ),
      child: LayoutBuilder(
        builder: (BuildContext ctx, BoxConstraints box) {
          final collapseToMenu = box.maxWidth < 340;
          return Row(
            children: <Widget>[
              PopupMenuButton<String>(
                key: const Key('play-header-save-trigger'),
                tooltip: l10n.playMenuSaves,
                padding: EdgeInsets.zero,
                color: tokens.surface,
                surfaceTintColor: Colors.transparent,
                elevation: 2,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(YggRadii.md),
                  side: BorderSide(color: tokens.borderSubtle),
                ),
                onSelected: (String value) {
                  if (value == 'new') {
                    _openOpeningDialog(replaceActiveIfUnused: false);
                  } else if (value == 'manage') {
                    _openSavesSheet();
                  } else if (value.startsWith('switch:')) {
                    final targetId = value.substring('switch:'.length);
                    if (targetId != session?.activeSaveId) {
                      _switchSaveById(targetId);
                    }
                  }
                },
                itemBuilder: (BuildContext menuCtx) => <PopupMenuEntry<String>>[
                  for (final slot in saves)
                    PopupMenuItem<String>(
                      key: Key('play-save-menu-item-${slot.saveId}'),
                      value: 'switch:${slot.saveId}',
                      child: Row(
                        children: <Widget>[
                          SizedBox(
                            width: 14,
                            child: slot.isActive
                                ? Icon(
                                    YggIcons.check,
                                    size: 13.5,
                                    color: tokens.accentPrimary,
                                  )
                                : null,
                          ),
                          const SizedBox(width: 6),
                          Expanded(
                            child: Text(
                              slot.name,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: Theme.of(menuCtx).textTheme.bodySmall
                                  ?.copyWith(
                                    color: tokens.inkPrimary,
                                    fontWeight: slot.isActive
                                        ? FontWeight.w600
                                        : FontWeight.w400,
                                  ),
                            ),
                          ),
                          if (slot.currentFloor > 0) ...<Widget>[
                            const SizedBox(width: 8),
                            Text(
                              l10n.playFloorTag(slot.currentFloor),
                              style: Theme.of(menuCtx).textTheme.labelSmall
                                  ?.copyWith(color: tokens.inkTertiary),
                            ),
                          ],
                        ],
                      ),
                    ),
                  if (saves.isNotEmpty) const PopupMenuDivider(),
                  PopupMenuItem<String>(
                    key: const Key('play-save-menu-new'),
                    value: 'new',
                    child: Row(
                      children: <Widget>[
                        Icon(
                          YggIcons.plus,
                          size: 14,
                          color: tokens.inkSecondary,
                        ),
                        const SizedBox(width: 8),
                        Text(l10n.playSavesCreateAction),
                      ],
                    ),
                  ),
                  PopupMenuItem<String>(
                    key: const Key('play-save-menu-manage'),
                    value: 'manage',
                    child: Row(
                      children: <Widget>[
                        Icon(
                          YggIcons.sliders,
                          size: 14,
                          color: tokens.inkSecondary,
                        ),
                        const SizedBox(width: 8),
                        Text(l10n.playMenuSaves),
                      ],
                    ),
                  ),
                ],
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: tokens.surfaceSubtle,
                    borderRadius: BorderRadius.circular(tokens.radiusTag),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      Icon(
                        YggIcons.bookmark,
                        size: 12,
                        color: tokens.inkPrimary,
                      ),
                      const SizedBox(width: 4),
                      ConstrainedBox(
                        constraints: BoxConstraints(
                          maxWidth: collapseToMenu ? 72 : 120,
                        ),
                        child: Text(
                          saveLabel,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.labelSmall
                              ?.copyWith(
                                fontSize: 11,
                                fontWeight: FontWeight.w600,
                                color: tokens.inkPrimary,
                                height: 1.25,
                              ),
                        ),
                      ),
                      const SizedBox(width: 2),
                      Icon(
                        YggIcons.chevronDown,
                        size: 12,
                        color: tokens.inkSecondary,
                      ),
                    ],
                  ),
                ),
              ),
              if (!collapseToMenu) ...<Widget>[
                const SizedBox(width: 2),
                YggChromeIconButton(
                  key: const Key('play-header-new-save-btn'),
                  icon: YggIcons.plus,
                  tooltip: l10n.playSavesCreateAction,
                  size: 28,
                  iconSize: 15,
                  onPressed: () =>
                      _openOpeningDialog(replaceActiveIfUnused: false),
                ),
              ],
              Container(
                width: 1,
                height: 16,
                margin: const EdgeInsets.symmetric(horizontal: 6),
                color: tokens.borderSubtle,
              ),
              Expanded(
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(
                    children: <Widget>[
                      Tooltip(
                        message: isFloorZero
                            ? l10n.playOpeningActionTooltip
                            : l10n.playTooltipStateDrawer,
                        child: InkWell(
                          key: const Key('play-header-identity-pill'),
                          borderRadius: BorderRadius.circular(tokens.radiusTag),
                          onTap: isFloorZero
                              ? () => _openOpeningDialog(
                                  replaceActiveIfUnused: true,
                                )
                              : _focusPlayStateSurface,
                          child: YggPill(
                            icon: YggIcons.character,
                            label: identityText,
                            foreground: tokens.inkPrimary,
                            background: tokens.surfaceSubtle,
                          ),
                        ),
                      ),
                      const SizedBox(width: 6),
                      Tooltip(
                        message: l10n.playTooltipStateDrawer,
                        child: InkWell(
                          borderRadius: BorderRadius.circular(tokens.radiusTag),
                          onTap: _focusPlayStateSurface,
                          child: YggPill(
                            icon: YggIcons.whatIf,
                            label: worldlineLabel,
                            foreground: tokens.inkPrimary,
                            background: tokens.surfaceSubtle,
                          ),
                        ),
                      ),
                      if (currentTime.isNotEmpty) ...<Widget>[
                        const SizedBox(width: 6),
                        Tooltip(
                          message: l10n.playTooltipStateDrawer,
                          child: InkWell(
                            borderRadius: BorderRadius.circular(
                              tokens.radiusTag,
                            ),
                            onTap: _focusPlayStateSurface,
                            child: YggPill(
                              icon: YggIcons.clock,
                              label: currentTime,
                              foreground: tokens.inkPrimary,
                              background: tokens.surfaceSubtle,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              Container(
                width: 1,
                height: 16,
                margin: const EdgeInsets.symmetric(horizontal: 6),
                color: tokens.borderSubtle,
              ),
              if (collapseToMenu)
                PopupMenuButton<String>(
                  key: const Key('play-desktop-more-menu'),
                  tooltip: l10n.commonMore,
                  padding: EdgeInsets.zero,
                  color: tokens.surface,
                  surfaceTintColor: Colors.transparent,
                  elevation: 2,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(YggRadii.md),
                    side: BorderSide(color: tokens.borderSubtle),
                  ),
                  onSelected: (String value) {
                    switch (value) {
                      case 'new_save':
                        _openOpeningDialog(replaceActiveIfUnused: false);
                        break;
                      case 'saves':
                        _openSavesSheet();
                        break;
                      case 'opening':
                        _openOpeningDialog(replaceActiveIfUnused: true);
                        break;
                      case 'growth_inbox':
                        _openGrowthInbox();
                        break;
                      case 'preferences':
                        _openPreferencesSheet();
                        break;
                    }
                  },
                  itemBuilder: (BuildContext ctx) => <PopupMenuEntry<String>>[
                    PopupMenuItem<String>(
                      key: const Key('play-more-new-save'),
                      value: 'new_save',
                      child: Row(
                        children: <Widget>[
                          Icon(
                            YggIcons.plus,
                            size: 14,
                            color: tokens.inkSecondary,
                          ),
                          const SizedBox(width: 8),
                          Text(l10n.playSavesCreateAction),
                        ],
                      ),
                    ),
                    PopupMenuItem<String>(
                      key: const Key('play-more-saves'),
                      value: 'saves',
                      child: Row(
                        children: <Widget>[
                          Icon(
                            YggIcons.sliders,
                            size: 14,
                            color: tokens.inkSecondary,
                          ),
                          const SizedBox(width: 8),
                          Text(l10n.playMenuSaves),
                        ],
                      ),
                    ),
                    PopupMenuItem<String>(
                      key: const Key('play-more-growth-inbox'),
                      value: 'growth_inbox',
                      child: Row(
                        children: <Widget>[
                          Icon(
                            YggIcons.syncSettings,
                            size: 14,
                            color: pendingCount > 0
                                ? tokens.semanticWarning
                                : tokens.inkSecondary,
                          ),
                          const SizedBox(width: 8),
                          Expanded(child: Text(l10n.playTooltipGrowthInbox)),
                          if (pendingCount > 0)
                            Text(
                              '$pendingCount',
                              style: Theme.of(ctx).textTheme.labelSmall
                                  ?.copyWith(
                                    color: tokens.semanticWarning,
                                    fontWeight: FontWeight.w600,
                                  ),
                            ),
                        ],
                      ),
                    ),
                    PopupMenuItem<String>(
                      key: const Key('play-more-prefs'),
                      value: 'preferences',
                      child: Row(
                        children: <Widget>[
                          Icon(
                            YggIcons.playPrefs,
                            size: 14,
                            color: tokens.inkSecondary,
                          ),
                          const SizedBox(width: 8),
                          Text(l10n.playPrefsTooltip),
                        ],
                      ),
                    ),
                    if (isFloorZero)
                      PopupMenuItem<String>(
                        key: const Key('play-more-opening'),
                        value: 'opening',
                        child: Row(
                          children: <Widget>[
                            Icon(
                              YggIcons.edit,
                              size: 14,
                              color: tokens.inkSecondary,
                            ),
                            const SizedBox(width: 8),
                            Text(l10n.playOpeningActionTooltip),
                          ],
                        ),
                      ),
                  ],
                  child: SizedBox(
                    width: 28,
                    height: 28,
                    child: Icon(
                      YggIcons.more,
                      size: 15,
                      color: tokens.inkSecondary,
                    ),
                  ),
                )
              else ...<Widget>[
                _PlayHeaderGrowthButton(
                  buttonKey: const Key('play-tool-growth-inbox'),
                  tooltip: l10n.playTooltipGrowthInbox,
                  pendingCount: pendingCount,
                  onPressed: _openGrowthInbox,
                ),
                const SizedBox(width: 2),
                YggChromeIconButton(
                  key: const Key('play-tool-prefs'),
                  icon: YggIcons.playPrefs,
                  tooltip: l10n.playPrefsTooltip,
                  size: 28,
                  iconSize: 15,
                  onPressed: _openPreferencesSheet,
                ),
              ],
            ],
          );
        },
      ),
    );
  }

  Widget _buildModelConfigBanner(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    return Container(
      key: const Key('play-unconfigured-banner'),
      width: double.infinity,
      padding: const EdgeInsets.symmetric(
        horizontal: YggSpacing.md,
        vertical: YggSpacing.sm + 4,
      ),
      decoration: BoxDecoration(
        color: tokens.semanticWarningSoft,
        border: Border(
          bottom: BorderSide(
            color: tokens.semanticWarning.withValues(alpha: 0.3),
          ),
        ),
      ),
      child: Center(
        child: ConstrainedBox(
          constraints: BoxConstraints(maxWidth: tokens.reading.maxLineWidth),
          child: YggResponsiveCardHeader(
            title: Text(
              l10n.playModelNotConfiguredTitle,
              style: Theme.of(
                context,
              ).textTheme.labelLarge?.copyWith(color: tokens.semanticWarning),
            ),
            subtitle: Text(
              l10n.playModelNotConfiguredBody,
              style: Theme.of(context).textTheme.bodySmall,
            ),
            trailing: FilledButton(
              key: const Key('play-go-configure-model-button'),
              onPressed: _openSettings,
              child: Text(l10n.playGoConfigureModel),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildReadingStream(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    WorldSessionBundle session,
  ) {
    final readingStyle = tokens.reading.bodyStyle(tokens.inkPrimary);
    final pendingItems = session.growthInbox.where((i) => i.isPending).toList();
    final playerQuoteLabel = session.playerIdentity.displayName.isNotEmpty
        ? session.playerIdentity.displayName
        : l10n.playPlayerLabel;

    return Scrollbar(
      controller: _scrollCtrl,
      child: ScrollConfiguration(
        behavior: ScrollConfiguration.of(context).copyWith(scrollbars: false),
        child: SelectionArea(
          child: ListView(
            controller: _scrollCtrl,
            primary: false,
            padding: const EdgeInsets.symmetric(
              horizontal: YggSpacing.md + 4,
              vertical: YggSpacing.lg,
            ),
            children: <Widget>[
        Center(
          child: ConstrainedBox(
            constraints: BoxConstraints(maxWidth: tokens.reading.maxLineWidth),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                if (session.currentFloor == 0 &&
                    !_isStreaming &&
                    !_isBookkeeping) ...<Widget>[
                  Container(
                    key: const Key('play-opening-identity-prompt'),
                    margin: const EdgeInsets.only(bottom: YggSpacing.md),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 11,
                    ),
                    decoration: BoxDecoration(
                      color: tokens.surface,
                      borderRadius: BorderRadius.circular(YggRadii.md),
                      border: Border.all(color: tokens.borderSubtle),
                    ),
                    child: YggResponsiveCardHeader(
                      title: Text(
                        session.playerIdentity.configured
                            ? _identityLabel(l10n, session.playerIdentity)
                            : l10n.playOpeningPromptTitle,
                        style: Theme.of(context).textTheme.titleSmall?.copyWith(
                          color: tokens.inkPrimary,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      subtitle: Text(
                        l10n.playOpeningPromptBody,
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          color: tokens.inkSecondary,
                        ),
                      ),
                      trailing: OutlinedButton.icon(
                        key: const Key('play-opening-identity-cta'),
                        onPressed: () =>
                            _openOpeningDialog(replaceActiveIfUnused: true),
                        icon: const Icon(YggIcons.character, size: 15),
                        label: Text(
                          session.playerIdentity.configured
                              ? l10n.playOpeningActionTooltip
                              : l10n.playOpeningPromptAction,
                        ),
                      ),
                    ),
                  ),
                ],
                for (final floor in session.floors) ...<Widget>[
                  if (floor.input.trim().isNotEmpty) ...<Widget>[
                    _PlayerActionQuoteBlock(
                      label: playerQuoteLabel,
                      text: floor.input,
                    ),
                    SizedBox(height: tokens.reading.paragraphSpacing),
                  ],
                  if (floor.floor == 0) ...<Widget>[
                    Padding(
                      padding: const EdgeInsets.only(bottom: YggSpacing.sm),
                      child: Row(
                        children: <Widget>[
                          Text(
                            l10n.playOpeningTag,
                            style: Theme.of(context).textTheme.labelSmall
                                ?.copyWith(
                                  color: tokens.inkTertiary,
                                  letterSpacing: 0.8,
                                ),
                          ),
                          const Spacer(),
                          if (session.currentFloor == 0 &&
                              !_isStreaming &&
                              !_isBookkeeping)
                            TextButton.icon(
                              key: const Key('play-generate-opening-btn'),
                              style: TextButton.styleFrom(
                                foregroundColor: tokens.inkSecondary,
                                visualDensity: VisualDensity.compact,
                                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 8,
                                  vertical: 4,
                                ),
                                minimumSize: const Size(0, 28),
                              ),
                              onPressed: () => _generateOpeningNarration(),
                              icon: const Icon(YggIcons.sparkles, size: 13),
                              label: Text(
                                floor.narration.trim().isEmpty
                                    ? l10n.playOpeningGenerateAction
                                    : l10n.playActionRegenerate,
                                style: Theme.of(context).textTheme.labelSmall
                                    ?.copyWith(color: tokens.inkSecondary),
                              ),
                            ),
                        ],
                      ),
                    ),
                    if (_isStreaming && _isStreamingOpening)
                      if (_streamingText.isEmpty &&
                          _streamingReasoningText.trim().isNotEmpty)
                        _buildStreamingThoughtBlock(context, l10n, tokens)
                      else
                        _EditorialProseBlock(
                          text: _streamingText,
                          style: readingStyle,
                          paragraphSpacing: tokens.reading.paragraphSpacing,
                          showCursor: true,
                        )
                    else if (floor.narration.trim().isNotEmpty)
                      _EditorialProseBlock(
                        text: floor.narration,
                        style: readingStyle,
                        paragraphSpacing: tokens.reading.paragraphSpacing,
                      )
                    else
                      Text(
                        l10n.playOpeningEmptyHint,
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          color: tokens.inkTertiary,
                        ),
                      ),
                  ] else if (floor.narration.trim().isNotEmpty)
                    _EditorialProseBlock(
                      text: floor.narration,
                      style: readingStyle,
                      paragraphSpacing: tokens.reading.paragraphSpacing,
                    ),
                  _FloorReceiptDivider(
                    floorLabel: floor.floor > 0
                        ? l10n.playFloorTag(floor.floor)
                        : '',
                    time: floor.stateTime,
                    location: floor.stateLocation,
                  ),
                  const SizedBox(height: YggSpacing.lg),
                ],
                if (_isStreaming || _isBookkeeping) ...<Widget>[
                  if (!_isStreamingOpening) ...<Widget>[
                    if (_streamingInput.isNotEmpty) ...<Widget>[
                      _PlayerActionQuoteBlock(
                        label: playerQuoteLabel,
                        text: _streamingInput,
                      ),
                      SizedBox(height: tokens.reading.paragraphSpacing),
                    ],
                    if (_streamingText.isNotEmpty)
                      _EditorialProseBlock(
                        text: _streamingText,
                        style: readingStyle,
                        paragraphSpacing: tokens.reading.paragraphSpacing,
                        showCursor: _isStreaming,
                      )
                    else if (_isStreaming &&
                        _streamingReasoningText.trim().isNotEmpty)
                      _buildStreamingThoughtBlock(context, l10n, tokens),
                  ],
                  if (!widget.embeddedInIde) ...<Widget>[
                    const SizedBox(height: YggSpacing.sm),
                    Row(
                      children: <Widget>[
                        SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: tokens.accentPrimary,
                          ),
                        ),
                        const SizedBox(width: YggSpacing.sm),
                        Text(
                          _isBookkeeping
                              ? l10n.playBookkeepingStatus
                              : l10n.playStreamingStatus,
                          style: Theme.of(context).textTheme.labelMedium
                              ?.copyWith(color: tokens.inkSecondary),
                        ),
                        const Spacer(),
                        if (_isStreaming || _isBookkeeping)
                          OutlinedButton.icon(
                            key: const Key('play-stop-generation-button'),
                            onPressed: _stopGeneration,
                            icon: const Icon(YggIcons.stop, size: 15),
                            label: Text(l10n.playStopGeneration),
                          ),
                      ],
                    ),
                  ],
                ],
                if (pendingItems.isNotEmpty && !_isStreaming) ...<Widget>[
                  const SizedBox(height: YggSpacing.sm),
                  _buildInlineGrowthCard(context, l10n, tokens, pendingItems),
                ],
                const SizedBox(height: YggSpacing.xl),
              ],
            ),
          ),
        ),
      ],
    ),
        ),
      ),
    );
  }

  Widget _buildStreamingThoughtBlock(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    return Container(
      key: const Key('play-streaming-thought-block'),
      decoration: BoxDecoration(
        color: tokens.surfaceSubtle,
        borderRadius: BorderRadius.circular(tokens.radiusSm),
        border: Border.all(color: tokens.borderSubtle),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          InkWell(
            key: const Key('play-streaming-thought-toggle'),
            borderRadius: BorderRadius.circular(tokens.radiusSm),
            onTap: () => setState(
              () => _streamingThoughtExpanded = !_streamingThoughtExpanded,
            ),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              child: Row(
                children: <Widget>[
                  Icon(
                    _streamingThoughtExpanded
                        ? YggIcons.chevronDown
                        : YggIcons.chevronRight,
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
                  const Spacer(),
                  Text(
                    l10n.playStreamingStatus,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      fontSize: 11,
                      color: tokens.inkTertiary,
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (_streamingThoughtExpanded)
            Padding(
              padding: const EdgeInsets.fromLTRB(10, 0, 10, 8),
              child: Text(
                _streamingReasoningText.trim(),
                key: const Key('play-streaming-thought-text'),
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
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

  Widget _buildInlineGrowthCard(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    List<GrowthInboxItemModel> pendingItems,
  ) {
    final inlineItems = pendingItems.take(4).toList(growable: false);
    final remaining = pendingItems.length - inlineItems.length;
    final cardBusy = _busyInlineGrowthId != null;

    return Material(
      key: const Key('play-inline-growth-pill'),
      color: tokens.semanticWarningSoft,
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(YggRadii.md),
        side: BorderSide(
          color: tokens.semanticWarning.withValues(alpha: 0.35),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Padding(
            padding: const EdgeInsets.fromLTRB(
              YggSpacing.md,
              YggSpacing.sm,
              YggSpacing.sm,
              YggSpacing.sm,
            ),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: InkWell(
                    borderRadius: BorderRadius.circular(YggRadii.sm),
                    onTap: _openGrowthInbox,
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 2),
                      child: Row(
                        children: <Widget>[
                          Icon(
                            YggIcons.syncSettings,
                            size: 16,
                            color: tokens.semanticWarning,
                          ),
                          const SizedBox(width: YggSpacing.sm),
                          Flexible(
                            child: Text(
                              l10n.growthSheetTitle,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: Theme.of(context).textTheme.labelLarge
                                  ?.copyWith(color: tokens.inkPrimary),
                            ),
                          ),
                          const SizedBox(width: YggSpacing.sm),
                          YggPill(
                            label: l10n.growthPendingCountLabel(
                              pendingItems.length,
                            ),
                            foreground: tokens.semanticWarning,
                            background: tokens.surfaceElevated,
                            compact: true,
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: YggSpacing.xs),
                TextButton.icon(
                  key: const Key('play-inline-growth-accept-all'),
                  style: TextButton.styleFrom(
                    visualDensity: VisualDensity.compact,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    foregroundColor: tokens.inkPrimary,
                  ),
                  onPressed: cardBusy
                      ? null
                      : () => unawaited(
                          _handleInlineGrowthAction('*', 'accept_all'),
                        ),
                  icon: const Icon(YggIcons.check, size: 14),
                  label: Text(l10n.growthAcceptAllAction),
                ),
                YggChromeIconButton(
                  key: const Key('play-inline-growth-open-sheet'),
                  icon: YggIcons.chevronRight,
                  tooltip: l10n.growthSheetTitle,
                  size: 28,
                  iconSize: 16,
                  onPressed: _openGrowthInbox,
                ),
              ],
            ),
          ),
          Divider(
            height: 1,
            color: tokens.semanticWarning.withValues(alpha: 0.22),
          ),
          for (var i = 0; i < inlineItems.length; i++) ...<Widget>[
            if (i > 0)
              Divider(
                height: 1,
                indent: YggSpacing.md,
                endIndent: YggSpacing.md,
                color: tokens.semanticWarning.withValues(alpha: 0.14),
              ),
            _buildInlineGrowthRow(
              context,
              l10n,
              tokens,
              inlineItems[i],
              cardBusy: cardBusy,
            ),
          ],
          if (remaining > 0) ...<Widget>[
            Divider(
              height: 1,
              color: tokens.semanticWarning.withValues(alpha: 0.18),
            ),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton(
                style: TextButton.styleFrom(
                  visualDensity: VisualDensity.compact,
                  foregroundColor: tokens.semanticWarning,
                  padding: const EdgeInsets.symmetric(
                    horizontal: YggSpacing.md,
                    vertical: YggSpacing.xs,
                  ),
                ),
                onPressed: _openGrowthInbox,
                child: Text(l10n.growthInlineViewMore(remaining)),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildInlineGrowthRow(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    GrowthInboxItemModel item, {
    required bool cardBusy,
  }) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        YggSpacing.md,
        YggSpacing.xs + 2,
        YggSpacing.sm,
        YggSpacing.xs + 2,
      ),
      child: Row(
        children: <Widget>[
          Expanded(
            child: InkWell(
              borderRadius: BorderRadius.circular(YggRadii.sm),
              onTap: _openGrowthInbox,
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 2),
                child: Row(
                  children: <Widget>[
                    YggPill(
                      label: _growthKindLabel(l10n, item.kind),
                      foreground: tokens.semanticWarning,
                      background: tokens.surfaceElevated,
                      compact: true,
                    ),
                    const SizedBox(width: YggSpacing.sm),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisSize: MainAxisSize.min,
                        children: <Widget>[
                          Text(
                            item.title,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(
                                  color: tokens.inkPrimary,
                                  fontWeight: FontWeight.w600,
                                ),
                          ),
                          if (item.summary.isNotEmpty)
                            Text(
                              item.summary,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: Theme.of(context).textTheme.labelSmall
                                  ?.copyWith(color: tokens.inkSecondary),
                            ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(width: YggSpacing.xs),
          TextButton(
            key: Key('play-inline-growth-accept-${item.id}'),
            style: TextButton.styleFrom(
              visualDensity: VisualDensity.compact,
              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              minimumSize: const Size(0, 28),
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
              foregroundColor: tokens.inkPrimary,
            ),
            onPressed: cardBusy
                ? null
                : () => unawaited(_handleInlineGrowthAction(item.id, 'accept')),
            child: Text(l10n.growthActionAccept),
          ),
          TextButton(
            key: Key('play-inline-growth-discard-${item.id}'),
            style: TextButton.styleFrom(
              visualDensity: VisualDensity.compact,
              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              minimumSize: const Size(0, 28),
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
              foregroundColor: tokens.semanticError,
            ),
            onPressed: cardBusy
                ? null
                : () =>
                      unawaited(_handleInlineGrowthAction(item.id, 'discard')),
            child: Text(l10n.growthActionDiscard),
          ),
        ],
      ),
    );
  }

  Widget _buildTurnOptionsStrip(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final busy = _isStreaming || _isBookkeeping;
    if (busy || _turnOptionChips.isEmpty) {
      return const SizedBox.shrink();
    }
    return Padding(
      key: const Key('play-turn-options-strip'),
      padding: const EdgeInsets.only(bottom: YggSpacing.xs + 2),
      child: Align(
        alignment: Alignment.centerLeft,
        child: Wrap(
          spacing: 6,
          runSpacing: 6,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: <Widget>[
            Text(
              l10n.playTurnOptionsStripLabel,
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                color: tokens.inkTertiary,
                fontWeight: FontWeight.w600,
              ),
            ),
            for (var i = 0; i < _turnOptionChips.length; i++)
              ActionChip(
                key: Key('play-turn-option-$i'),
                visualDensity: VisualDensity.compact,
                materialTapTargetSize: MaterialTapTargetSize.shrinkWrap,
                padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 0),
                backgroundColor: tokens.surfaceElevated,
                side: BorderSide(color: tokens.borderSubtle),
                label: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 260),
                  child: Text(
                    _turnOptionChips[i],
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(
                      context,
                    ).textTheme.labelSmall?.copyWith(color: tokens.inkPrimary),
                  ),
                ),
                onPressed: () => _prefillInput(_turnOptionChips[i]),
              ),
          ],
        ),
      ),
    );
  }

  Widget _buildDesktopUnifiedComposer(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    WorldSessionBundle session,
  ) {
    final busy = _isStreaming || _isBookkeeping;
    final canFloorOps = !busy && session.currentFloor > 0;
    final onPrimary = Theme.of(context).colorScheme.onPrimary;

    final Widget leadingFooter = LayoutBuilder(
      builder: (BuildContext ctx, BoxConstraints constraints) {
        final hasExtra = canFloorOps || busy;
        final modelMaxW = hasExtra
            ? (constraints.maxWidth * 0.38).clamp(88.0, 152.0)
            : (constraints.maxWidth - 84).clamp(88.0, 176.0);
        return SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              ModelEffortControls(
                gateway: widget.gateway,
                appDataDir: widget.appDataDir,
                settings: _settings,
                onSettingsUpdated: _handleSettingsUpdated,
                onOpenSettings: _openSettings,
                keyPrefix: 'play',
                modelMaxWidth: modelMaxW,
              ),
              if (canFloorOps) ...<Widget>[
                Container(
                  width: 1,
                  height: 14,
                  margin: const EdgeInsets.symmetric(horizontal: 5),
                  color: tokens.borderSubtle,
                ),
                _PlayComposerGhostAction(
                  actionKey: const Key('play-regenerate-button'),
                  icon: YggIcons.refresh,
                  label: l10n.playActionRegenerate,
                  onTap: _regenerateLastFloor,
                ),
                const SizedBox(width: 2),
                _PlayComposerGhostAction(
                  actionKey: const Key('play-rollback-button'),
                  icon: YggIcons.undo,
                  label: l10n.playActionRollback,
                  onTap: _confirmRollback,
                ),
              ] else if (busy) ...<Widget>[
                Container(
                  width: 1,
                  height: 14,
                  margin: const EdgeInsets.symmetric(horizontal: 6),
                  color: tokens.borderSubtle,
                ),
                SizedBox(
                  width: 11,
                  height: 11,
                  child: CircularProgressIndicator(
                    strokeWidth: 1.6,
                    color: tokens.inkSecondary,
                  ),
                ),
                const SizedBox(width: 6),
                Text(
                  _isBookkeeping
                      ? l10n.playBookkeepingStatus
                      : l10n.playStreamingStatus,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.labelSmall?.copyWith(
                    color: tokens.inkSecondary,
                    fontSize: 11.5,
                  ),
                ),
              ],
            ],
          ),
        );
      },
    );

    final trailingFooter = (_isStreaming || _isBookkeeping)
        ? Tooltip(
            message: l10n.playStopGeneration,
            child: Material(
              color: tokens.semanticError,
              borderRadius: BorderRadius.circular(YggRadii.sm),
              child: InkWell(
                key: const Key('play-stop-generation-button'),
                borderRadius: BorderRadius.circular(YggRadii.sm),
                onTap: _stopGeneration,
                child: SizedBox(
                  width: 28,
                  height: 28,
                  child: Icon(YggIcons.stop, size: 13, color: onPrimary),
                ),
              ),
            ),
          )
        : Tooltip(
            message: l10n.playSendTooltip,
            child: Material(
              color: busy ? tokens.surfaceSubtle : tokens.accentPrimary,
              borderRadius: BorderRadius.circular(YggRadii.sm),
              child: InkWell(
                key: const Key('play-send-button'),
                borderRadius: BorderRadius.circular(YggRadii.sm),
                onTap: busy ? null : () => _sendAction(),
                child: SizedBox(
                  width: 28,
                  height: 28,
                  child: Icon(
                    YggIcons.arrowUp,
                    size: 15,
                    color: busy ? tokens.inkTertiary : onPrimary,
                  ),
                ),
              ),
            ),
          );

    return SafeArea(
      top: false,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(
          YggSpacing.md,
          YggSpacing.xs + 2,
          YggSpacing.md,
          YggSpacing.sm + 2,
        ),
        child: Center(
          child: ConstrainedBox(
            constraints: BoxConstraints(maxWidth: tokens.reading.maxLineWidth),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                _buildTurnOptionsStrip(context, l10n, tokens),
                YggUnifiedComposer(
                  key: const Key('play-unified-composer'),
                  fieldKey: const Key('play-input-field'),
                  controller: _inputCtrl,
                  focusNode: _inputFocusNode,
                  enabled: !busy,
                  hintText: l10n.playInputHint,
                  minLines: 2,
                  maxLines: 5,
                  onSubmit: busy ? null : () => _sendAction(),
                  leadingFooter: leadingFooter,
                  trailingFooter: trailingFooter,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildBottomInputBar(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    WorldSessionBundle session,
  ) {
    if (widget.embeddedInIde) {
      return _buildDesktopUnifiedComposer(context, l10n, tokens, session);
    }
    final busy = _isStreaming || _isBookkeeping;
    final canFloorOps = !busy && session.currentFloor > 0;

    return SafeArea(
      top: false,
      child: Container(
        padding: const EdgeInsets.fromLTRB(
          YggSpacing.md,
          YggSpacing.sm,
          YggSpacing.md,
          YggSpacing.sm + 4,
        ),
        decoration: BoxDecoration(
          color: tokens.surface,
          border: Border(top: BorderSide(color: tokens.borderSubtle)),
        ),
        child: Center(
          child: ConstrainedBox(
            constraints: BoxConstraints(maxWidth: tokens.reading.maxLineWidth),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                _buildTurnOptionsStrip(context, l10n, tokens),
                Padding(
                  padding: const EdgeInsets.only(bottom: YggSpacing.xs + 2),
                  child: Align(
                    alignment: Alignment.centerLeft,
                    child: SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: <Widget>[
                          ModelEffortControls(
                            gateway: widget.gateway,
                            appDataDir: widget.appDataDir,
                            settings: _settings,
                            onSettingsUpdated: _handleSettingsUpdated,
                            onOpenSettings: _openSettings,
                            keyPrefix: 'play',
                            modelMaxWidth: 148,
                          ),
                          if (canFloorOps) ...<Widget>[
                            Container(
                              width: 1,
                              height: 14,
                              margin: const EdgeInsets.symmetric(horizontal: 5),
                              color: tokens.borderSubtle,
                            ),
                            _PlayComposerGhostAction(
                              actionKey: const Key('play-regenerate-button'),
                              icon: YggIcons.refresh,
                              label: l10n.playActionRegenerate,
                              onTap: _regenerateLastFloor,
                            ),
                            const SizedBox(width: 2),
                            _PlayComposerGhostAction(
                              actionKey: const Key('play-rollback-button'),
                              icon: YggIcons.undo,
                              label: l10n.playActionRollback,
                              onTap: _confirmRollback,
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
                Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: <Widget>[
                    Expanded(
                      child: TextField(
                        key: const Key('play-input-field'),
                        controller: _inputCtrl,
                        focusNode: _inputFocusNode,
                        enabled: !busy,
                        minLines: 1,
                        maxLines: 5,
                        textInputAction: TextInputAction.newline,
                        decoration: InputDecoration(
                          hintText: l10n.playInputHint,
                          filled: true,
                          fillColor: tokens.canvas,
                          contentPadding: const EdgeInsets.symmetric(
                            horizontal: 14,
                            vertical: 10,
                          ),
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(YggRadii.md),
                            borderSide: BorderSide(color: tokens.borderSubtle),
                          ),
                          enabledBorder: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(YggRadii.md),
                            borderSide: BorderSide(color: tokens.borderSubtle),
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: YggSpacing.sm),
                    IconButton.filled(
                      key: const Key('play-send-button'),
                      tooltip: l10n.playSendTooltip,
                      onPressed: busy ? null : () => _sendAction(),
                      style: IconButton.styleFrom(
                        backgroundColor: tokens.accentPrimary,
                        foregroundColor: Theme.of(
                          context,
                        ).colorScheme.onPrimary,
                        minimumSize: const Size(44, 44),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(YggRadii.md),
                        ),
                      ),
                      icon: const Icon(YggIcons.arrowUp, size: 19),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _PlayComposerGhostAction extends StatelessWidget {
  const _PlayComposerGhostAction({
    required this.actionKey,
    required this.icon,
    required this.label,
    required this.onTap,
  });

  final Key actionKey;
  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Material(
      color: Colors.transparent,
      borderRadius: BorderRadius.circular(YggRadii.sm),
      child: InkWell(
        key: actionKey,
        borderRadius: BorderRadius.circular(YggRadii.sm),
        hoverColor: tokens.surfaceSubtle,
        splashColor: Colors.transparent,
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 4),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(icon, size: 13, color: tokens.inkSecondary),
              const SizedBox(width: 4),
              Text(
                label,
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
    );
  }
}

class _PlayHeaderGrowthButton extends StatelessWidget {
  const _PlayHeaderGrowthButton({
    required this.buttonKey,
    required this.tooltip,
    required this.pendingCount,
    required this.onPressed,
    this.size = 28,
    this.iconSize = 15,
    this.defaultIconColor,
  });

  final Key buttonKey;
  final String tooltip;
  final int pendingCount;
  final VoidCallback? onPressed;
  final double size;
  final double iconSize;
  final Color? defaultIconColor;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final hasPending = pendingCount > 0;
    return Tooltip(
      message: tooltip,
      child: Material(
        color: hasPending ? tokens.semanticWarningSoft : Colors.transparent,
        borderRadius: BorderRadius.circular(YggRadii.sm),
        child: InkWell(
          key: buttonKey,
          borderRadius: BorderRadius.circular(YggRadii.sm),
          hoverColor: hasPending
              ? tokens.semanticWarningSoft
              : tokens.surfaceSubtle,
          onTap: onPressed,
          child: SizedBox(
            width: size,
            height: size,
            child: Center(
              child: Badge(
                isLabelVisible: hasPending,
                backgroundColor: tokens.semanticWarning,
                textColor: Theme.of(context).colorScheme.onPrimary,
                label: Text(
                  pendingCount > 99 ? '99+' : '$pendingCount',
                  style: const TextStyle(
                    fontSize: 9.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                child: Icon(
                  YggIcons.syncSettings,
                  size: iconSize,
                  color: hasPending
                      ? tokens.semanticWarning
                      : (defaultIconColor ?? tokens.inkSecondary),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _RenameSaveDialog extends StatefulWidget {
  const _RenameSaveDialog({required this.initialName});

  final String initialName;

  @override
  State<_RenameSaveDialog> createState() => _RenameSaveDialogState();
}

class _RenameSaveDialogState extends State<_RenameSaveDialog> {
  late final TextEditingController _ctrl = TextEditingController(
    text: widget.initialName,
  );
  String? _error;

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  void _submit(AppLocalizations l10n) {
    final trimmed = _ctrl.text.trim();
    if (trimmed.isEmpty) {
      setState(() => _error = l10n.playSavesNameRequired);
      return;
    }
    Navigator.of(context).pop(trimmed);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    return AlertDialog(
      title: Text(l10n.playSavesRenameDialogTitle),
      content: TextField(
        key: const Key('play-save-rename-input'),
        controller: _ctrl,
        autofocus: true,
        decoration: InputDecoration(
          hintText: l10n.playSavesCreateHint,
          errorText: _error,
          isDense: true,
          border: const OutlineInputBorder(),
        ),
        onChanged: (_) {
          if (_error != null) setState(() => _error = null);
        },
        onSubmitted: (_) => _submit(l10n),
      ),
      actions: <Widget>[
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: Text(l10n.commonCancel),
        ),
        FilledButton(
          key: const Key('play-save-rename-confirm'),
          onPressed: () => _submit(l10n),
          child: Text(l10n.commonConfirm),
        ),
      ],
    );
  }
}

class _SavesSheet extends StatefulWidget {
  const _SavesSheet({
    required this.saves,
    required this.onSwitchSave,
    required this.onRenameSave,
    required this.onDeleteSave,
    required this.onCreateWithOpening,
    this.asDialog = false,
  });

  final List<SaveSlotItem> saves;
  final Future<void> Function(String saveId) onSwitchSave;
  final Future<List<SaveSlotItem>?> Function(SaveSlotItem slot) onRenameSave;
  final Future<List<SaveSlotItem>?> Function(SaveSlotItem slot) onDeleteSave;
  final Future<void> Function() onCreateWithOpening;
  final bool asDialog;

  @override
  State<_SavesSheet> createState() => _SavesSheetState();
}

class _SavesSheetState extends State<_SavesSheet> {
  late List<SaveSlotItem> _saves = List<SaveSlotItem>.from(widget.saves);

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final content = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            Expanded(
              child: Text(
                l10n.playSavesSheetTitle,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.titleLarge,
              ),
            ),
            const SizedBox(width: 8),
            OutlinedButton.icon(
              key: const Key('play-saves-create-btn'),
              onPressed: () async {
                Navigator.of(context).pop();
                await widget.onCreateWithOpening();
              },
              icon: const Icon(YggIcons.plus, size: 15),
              label: Text(l10n.playSavesCreateAction),
            ),
            if (widget.asDialog) ...<Widget>[
              const SizedBox(width: 4),
              YggChromeIconButton(
                icon: YggIcons.close,
                tooltip: l10n.commonCancel,
                onPressed: () => Navigator.of(context).pop(),
              ),
            ],
          ],
        ),
        const SizedBox(height: YggSpacing.md),
        if (_saves.isEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: YggSpacing.md),
            child: Text(
              l10n.commonEmpty,
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: tokens.inkTertiary),
            ),
          )
        else
          Flexible(
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  for (final slot in _saves)
                    ListTile(
                      key: Key('play-saves-item-${slot.saveId}'),
                      contentPadding: EdgeInsets.zero,
                      title: Text(
                        slot.name,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                      subtitle: (slot.currentFloor > 0 ||
                              slot.currentTime.isNotEmpty)
                          ? Text(
                              <String>[
                                if (slot.currentFloor > 0)
                                  l10n.playFloorTag(slot.currentFloor),
                                if (slot.currentTime.isNotEmpty)
                                  slot.currentTime,
                              ].join(' · '),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            )
                          : null,
                      trailing: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: <Widget>[
                          if (slot.isActive) ...<Widget>[
                            YggPill(
                              label: l10n.playSavesActiveTag,
                              foreground: tokens.inkPrimary,
                              background: tokens.surfaceSubtle,
                              compact: true,
                            ),
                            const SizedBox(width: 4),
                          ],
                          YggChromeIconButton(
                            key: Key('play-saves-rename-${slot.saveId}'),
                            icon: YggIcons.edit,
                            tooltip: l10n.playSavesRenameAction,
                            size: 28,
                            iconSize: 14,
                            onPressed: () async {
                              final next = await widget.onRenameSave(slot);
                              if (next != null && mounted) {
                                setState(() => _saves = next);
                              }
                            },
                          ),
                          const SizedBox(width: 2),
                          YggChromeIconButton(
                            key: Key('play-saves-delete-${slot.saveId}'),
                            icon: YggIcons.trash,
                            tooltip: l10n.commonDelete,
                            size: 28,
                            iconSize: 14,
                            onPressed: () async {
                              final next = await widget.onDeleteSave(slot);
                              if (next != null && mounted) {
                                setState(() => _saves = next);
                              }
                            },
                          ),
                        ],
                      ),
                      onTap: () async {
                        if (!slot.isActive) {
                          await widget.onSwitchSave(slot.saveId);
                        }
                        if (context.mounted) Navigator.of(context).pop();
                      },
                    ),
                ],
              ),
            ),
          ),
      ],
    );

    if (widget.asDialog) {
      return Dialog(
        key: const Key('play-saves-dialog'),
        backgroundColor: tokens.canvas,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(YggRadii.lg),
          side: BorderSide(color: tokens.borderSubtle),
        ),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 460, maxHeight: 540),
          child: Padding(
            padding: const EdgeInsets.all(YggSpacing.lg),
            child: content,
          ),
        ),
      );
    }

    return SafeArea(
      child: Material(
        key: const Key('play-saves-sheet'),
        color: tokens.canvas,
        surfaceTintColor: Colors.transparent,
        clipBehavior: Clip.antiAlias,
        shape: RoundedRectangleBorder(
          borderRadius: const BorderRadius.vertical(
            top: Radius.circular(YggRadii.lg),
          ),
          side: BorderSide(color: tokens.borderSubtle),
        ),
        child: Padding(
          padding: const EdgeInsets.all(YggSpacing.md),
          child: content,
        ),
      ),
    );
  }
}

/// 玩家行动引用块：左侧中性墨炭细竖线 + 暖纸浅底，绝不采用微信聊天气泡。
class _PlayerActionQuoteBlock extends StatelessWidget {
  const _PlayerActionQuoteBlock({required this.label, required this.text});

  final String label;
  final String text;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Container(
      padding: const EdgeInsets.fromLTRB(14, 10, 14, 10),
      decoration: BoxDecoration(
        color: tokens.surfaceElevated,
        borderRadius: const BorderRadius.only(
          topRight: Radius.circular(YggRadii.md),
          bottomRight: Radius.circular(YggRadii.md),
        ),
        border: Border(
          left: BorderSide(color: tokens.borderStrong, width: 2.5),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            label,
            style: Theme.of(
              context,
            ).textTheme.labelSmall?.copyWith(color: tokens.inkSecondary),
          ),
          const SizedBox(height: 4),
          Text(
            text,
            style: tokens.reading.bodyStyle(tokens.inkPrimary, scale: 0.96),
          ),
        ],
      ),
    );
  }
}

/// 无气泡通栏段落叙事正文。
class _EditorialProseBlock extends StatelessWidget {
  const _EditorialProseBlock({
    required this.text,
    required this.style,
    required this.paragraphSpacing,
    this.showCursor = false,
  });

  final String text;
  final TextStyle style;
  final double paragraphSpacing;
  final bool showCursor;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    if (text.trim().isEmpty) return const SizedBox.shrink();

    return YggMarkdownView(
      text: text,
      mode: YggMarkdownMode.prose,
      baseStyle: style,
      paragraphSpacing: paragraphSpacing,
      trailingInlineSpan: showCursor
          ? WidgetSpan(
              alignment: PlaceholderAlignment.middle,
              child: Container(
                width: 7,
                height: 16,
                margin: const EdgeInsets.only(left: 4),
                decoration: BoxDecoration(
                  color: tokens.accentPrimary.withValues(alpha: 0.72),
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
            )
          : null,
    );
  }
}

class _FloorReceiptDivider extends StatelessWidget {
  const _FloorReceiptDivider({
    required this.floorLabel,
    required this.time,
    required this.location,
  });

  final String floorLabel;
  final String time;
  final String location;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final parts = <String>[
      if (floorLabel.isNotEmpty) floorLabel,
      if (time.isNotEmpty) time,
      if (location.isNotEmpty) location,
    ];
    if (parts.isEmpty) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: YggSpacing.md),
      child: Row(
        children: <Widget>[
          Expanded(child: Divider(color: tokens.borderSubtle)),
          Flexible(
            flex: 0,
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 280),
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: YggSpacing.sm + 2,
                ),
                child: Text(
                  parts.join(' · '),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.labelSmall,
                ),
              ),
            ),
          ),
          Expanded(child: Divider(color: tokens.borderSubtle)),
        ],
      ),
    );
  }
}
