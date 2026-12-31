import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';

import '../../app.dart';
import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/cli_agent_models.dart';
import '../../models/norms_models.dart';
import '../../models/novel_models.dart';
import '../../models/play_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';
import '../../utils/export_file_helper.dart';
import '../../utils/filename_utils.dart';
import '../norms/norms_preset_editor_dialog.dart';
import '../norms/st_preset_import_dialog.dart';
import '../settings/settings_page.dart';
import 'novel_adapt_dialog.dart';
import 'novel_anchor_sheet.dart';
import 'novel_consistency_sheet.dart';
import 'novel_drawer.dart';
import 'novel_export_dialog.dart';
import 'novel_sync_sheet.dart';
import 'novel_world_ref_sheet.dart';

/// 嵌入桌面 IDE 时同步给顶栏的写作态轻量元信息。
@immutable
class NovelHeaderState {
  const NovelHeaderState({
    this.previewMode = false,
    this.hasActiveChapter = false,
    this.bookTitle = '',
    this.isSaving = false,
  });

  final bool previewMode;
  final bool hasActiveChapter;
  final String bookTitle;
  final bool isSaving;

  @override
  bool operator ==(Object other) {
    return other is NovelHeaderState &&
        other.previewMode == previewMode &&
        other.hasActiveChapter == hasActiveChapter &&
        other.bookTitle == bookTitle &&
        other.isSaving == isSaving;
  }

  @override
  int get hashCode =>
      Object.hash(previewMode, hasActiveChapter, bookTitle, isSaving);
}

Map<String, Map<String, dynamic>> _extractChapterAnchorExtras(String rawJson) {
  final out = <String, Map<String, dynamic>>{};
  final decoded = jsonDecode(rawJson);
  if (decoded is! Map) return out;
  final manifest = decoded['manifest'];
  if (manifest is! Map) return out;
  final chapters = manifest['chapters'];
  if (chapters is! List) return out;
  for (final item in chapters) {
    if (item is! Map) continue;
    final id = (item['id'] ?? '').toString();
    if (id.isEmpty) continue;
    final anchor = item['anchor'];
    if (anchor is! Map) continue;
    final extras = <String, dynamic>{};
    for (final key in const <String>[
      'location',
      'scene',
      'present',
      'narrative_order',
    ]) {
      if (anchor.containsKey(key) && anchor[key] != null) {
        extras[key] = anchor[key];
      }
    }
    out[id] = extras;
  }
  return out;
}

/// 嵌入桌面工作台时，将写作目录状态与操作同步至左侧「小说目录」常驻面板的控制器。
class NovelPageController extends ChangeNotifier {
  Object? _owner;
  VoidCallback? _togglePreview;
  Future<void> Function()? _openExportDialog;
  Future<void> Function(String chapterId)? _selectChapter;
  Future<void> Function(String branchId)? _createChapter;
  Future<void> Function(NovelChapterMetaModel chapter)? _renameChapter;
  Future<void> Function(NovelChapterMetaModel chapter, int delta)? _moveChapter;
  Future<void> Function(NovelChapterMetaModel chapter, String status)?
  _changeStatus;
  Future<void> Function(NovelChapterMetaModel chapter)? _deleteChapter;
  Future<void> Function()? _createBranch;
  Future<void> Function(NovelWhatIfBranchModel branch)? _editBranch;
  Future<void> Function(NovelWhatIfBranchModel branch)? _deleteBranch;
  Future<void> Function()? _openBookMeta;
  Future<void> Function()? _openPlayAdapt;
  Future<void> Function(NovelChapterMetaModel chapter)? _startPlayFromChapter;
  Future<void> Function()? _reload;
  Future<bool> Function(String locationId)? _setActiveChapterLocation;

  NovelWorkspaceModel? _workspace;
  String? _activeChapterId;
  Map<String, Map<String, dynamic>> _anchorExtrasByChapterId =
      const <String, Map<String, dynamic>>{};
  bool _loading = true;
  String? _error;
  VoidCallback? _pendingAction;

  NovelWorkspaceModel? get workspace => _workspace;
  String? get activeChapterId => _activeChapterId;
  NovelChapterMetaModel? get activeChapter =>
      _workspace?.chapterById(_activeChapterId);
  bool get hasActiveChapter => activeChapter != null;
  String? get activeChapterTime {
    final t = activeChapter?.anchor.anchorTime?.trim();
    return (t == null || t.isEmpty) ? null : t;
  }

  String? get activeChapterLocation {
    final cid = _activeChapterId;
    if (cid == null) return null;
    final raw = _anchorExtrasByChapterId[cid]?['location']?.toString().trim();
    return (raw == null || raw.isEmpty) ? null : raw;
  }

  Map<String, dynamic> anchorExtrasFor(String chapterId) =>
      Map<String, dynamic>.from(
        _anchorExtrasByChapterId[chapterId] ?? const <String, dynamic>{},
      );

  bool get loading => _loading;
  String? get error => _error;
  bool get isAttached => _selectChapter != null;

  void _runOrQueue(VoidCallback action) {
    if (isAttached) {
      action();
    } else {
      _pendingAction = action;
    }
  }

  /// 切换作品或重置工作区时清空旧目录与待执行动作队列，避免跨作品残留。
  void reset() {
    _workspace = null;
    _activeChapterId = null;
    _anchorExtrasByChapterId = const <String, Map<String, dynamic>>{};
    _loading = true;
    _error = null;
    _pendingAction = null;
    notifyListeners();
  }

  /// 更新当前活跃章节前言中的 `location` 字段并落盘保存（供地图视图写作联动调用）。
  Future<bool> setActiveChapterLocation(String locationId) async {
    final handler = _setActiveChapterLocation;
    if (handler == null) return false;
    return handler(locationId);
  }

  /// 当写作页暂未挂载时，由工作台写回前沿地点后同步控制器缓存。
  void applyExternalChapterLocationSave({
    required String rawWorkspaceJson,
    required String chapterId,
    required String locationId,
  }) {
    final ws = NovelWorkspaceModel.parse(rawWorkspaceJson);
    final extras = _extractChapterAnchorExtras(rawWorkspaceJson);
    final merged = Map<String, Map<String, dynamic>>.from(
      _anchorExtrasByChapterId,
    )..addAll(extras);
    final chapterMap = Map<String, dynamic>.from(
      merged[chapterId] ?? const <String, dynamic>{},
    );
    chapterMap['location'] = locationId;
    merged[chapterId] = chapterMap;
    _workspace = ws;
    _anchorExtrasByChapterId = merged;
    notifyListeners();
  }

  void togglePreview() => _runOrQueue(() => _togglePreview?.call());
  void openExportDialog() => _runOrQueue(() => _openExportDialog?.call());
  void selectChapter(String chapterId) =>
      _runOrQueue(() => _selectChapter?.call(chapterId));
  void createChapter(String branchId) =>
      _runOrQueue(() => _createChapter?.call(branchId));
  void renameChapter(NovelChapterMetaModel chapter) =>
      _runOrQueue(() => _renameChapter?.call(chapter));
  void moveChapter(NovelChapterMetaModel chapter, int delta) =>
      _runOrQueue(() => _moveChapter?.call(chapter, delta));
  void changeStatus(NovelChapterMetaModel chapter, String status) =>
      _runOrQueue(() => _changeStatus?.call(chapter, status));
  void deleteChapter(NovelChapterMetaModel chapter) =>
      _runOrQueue(() => _deleteChapter?.call(chapter));
  void createBranch() => _runOrQueue(() => _createBranch?.call());
  void editBranch(NovelWhatIfBranchModel branch) =>
      _runOrQueue(() => _editBranch?.call(branch));
  void deleteBranch(NovelWhatIfBranchModel branch) =>
      _runOrQueue(() => _deleteBranch?.call(branch));
  void openBookMeta() => _runOrQueue(() => _openBookMeta?.call());
  void openPlayAdapt() => _runOrQueue(() => _openPlayAdapt?.call());
  void startPlayFromChapter(NovelChapterMetaModel chapter) =>
      _runOrQueue(() => _startPlayFromChapter?.call(chapter));
  void reload() => _runOrQueue(() => _reload?.call());

  void _updateState({
    required NovelWorkspaceModel? workspace,
    required String? activeChapterId,
    required Map<String, Map<String, dynamic>> anchorExtrasByChapterId,
    required bool loading,
    required String? error,
  }) {
    _workspace = workspace;
    _activeChapterId = activeChapterId;
    _anchorExtrasByChapterId = anchorExtrasByChapterId.map(
      (String k, Map<String, dynamic> v) =>
          MapEntry(k, Map<String, dynamic>.from(v)),
    );
    _loading = loading;
    _error = error;
    notifyListeners();
  }

  void _attach(
    Object owner, {
    required VoidCallback togglePreview,
    required Future<void> Function() openExportDialog,
    required Future<void> Function(String chapterId) selectChapter,
    required Future<void> Function(String branchId) createChapter,
    required Future<void> Function(NovelChapterMetaModel chapter) renameChapter,
    required Future<void> Function(NovelChapterMetaModel chapter, int delta)
    moveChapter,
    required Future<void> Function(NovelChapterMetaModel chapter, String status)
    changeStatus,
    required Future<void> Function(NovelChapterMetaModel chapter) deleteChapter,
    required Future<void> Function() createBranch,
    required Future<void> Function(NovelWhatIfBranchModel branch) editBranch,
    required Future<void> Function(NovelWhatIfBranchModel branch) deleteBranch,
    required Future<void> Function() openBookMeta,
    required Future<void> Function() openPlayAdapt,
    required Future<void> Function(NovelChapterMetaModel chapter)
    startPlayFromChapter,
    required Future<void> Function() reload,
    required Future<bool> Function(String locationId) setActiveChapterLocation,
  }) {
    _owner = owner;
    _togglePreview = togglePreview;
    _openExportDialog = openExportDialog;
    _selectChapter = selectChapter;
    _createChapter = createChapter;
    _renameChapter = renameChapter;
    _moveChapter = moveChapter;
    _changeStatus = changeStatus;
    _deleteChapter = deleteChapter;
    _createBranch = createBranch;
    _editBranch = editBranch;
    _deleteBranch = deleteBranch;
    _openBookMeta = openBookMeta;
    _openPlayAdapt = openPlayAdapt;
    _startPlayFromChapter = startPlayFromChapter;
    _reload = reload;
    _setActiveChapterLocation = setActiveChapterLocation;
    final pending = _pendingAction;
    _pendingAction = null;
    if (pending != null) {
      Future<void>.microtask(pending);
    }
  }

  void _detach(Object owner) {
    if (!identical(_owner, owner)) return;
    _owner = null;
    _togglePreview = null;
    _openExportDialog = null;
    _selectChapter = null;
    _createChapter = null;
    _renameChapter = null;
    _moveChapter = null;
    _changeStatus = null;
    _deleteChapter = null;
    _createBranch = null;
    _editBranch = null;
    _deleteBranch = null;
    _openBookMeta = null;
    _openPlayAdapt = null;
    _startPlayFromChapter = null;
    _reload = null;
    _setActiveChapterLocation = null;
  }
}

/// 小说写作态主界面：
/// - 故事线与章节目录抽屉（移动端左侧滑出，宽屏并排常驻）；
/// - 顶部锚点绑定胶囊条（故事线 · 时间锚点 · 视角）；
/// - 暖纸亮 / 深炭暗舒适排版编辑器（编辑 / 阅读预览双切、字数统计、防抖自动保存）；
/// - 写作工具条：按视角续写、防吃书校对、世界参考（只读）、导出成书（MD / EPUB 3 / TXT）。
class NovelPage extends StatefulWidget {
  const NovelPage({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.worldId,
    required this.settings,
    required this.onSettingsUpdated,
    required this.themeMode,
    required this.onToggleTheme,
    this.modeSwitcher,
    this.initialWorkspace,
    this.initialGraph,
    this.embeddedInIde = false,
    this.controller,
    this.onHeaderStateChanged,
    this.onStartPlayFromChapter,
    this.onWorldbookMutated,
    this.onOpenAgentAssistant,
    this.pickStPresetFile,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final String worldId;
  final AppSettings settings;
  final ValueChanged<AppSettings> onSettingsUpdated;
  final ThemeMode themeMode;
  final VoidCallback onToggleTheme;
  final Widget? modeSwitcher;
  final NovelWorkspaceModel? initialWorkspace;
  final WorldGraphModel? initialGraph;
  final bool embeddedInIde;
  final NovelPageController? controller;
  final ValueChanged<NovelHeaderState>? onHeaderStateChanged;
  final ValueChanged<NovelStartPlayResultModel>? onStartPlayFromChapter;
  final VoidCallback? onWorldbookMutated;
  final VoidCallback? onOpenAgentAssistant;
  @visibleForTesting
  final Future<StPresetPickedFile?> Function()? pickStPresetFile;

  @override
  State<NovelPage> createState() => _NovelPageState();
}

class _NovelPageState extends State<NovelPage> {
  final GlobalKey<ScaffoldState> _scaffoldKey = GlobalKey<ScaffoldState>();
  final TextEditingController _titleCtrl = TextEditingController();
  final TextEditingController _bodyCtrl = TextEditingController();

  late AppSettings _settings;
  CliAgentsConfigModel _cliConfig = CliAgentsConfigModel.defaults();
  ChangeNotifier? _cliNotifier;
  NovelWorkspaceModel? _workspace;
  WorldGraphModel? _graph;
  NormsOverviewModel? _normsOverview;
  bool _loading = true;
  String? _error;

  String? _activeChapterId;
  final Map<String, Map<String, dynamic>> _anchorExtrasByChapterId =
      <String, Map<String, dynamic>>{};
  bool _previewMode = false;
  bool _isSaving = false;
  bool _dirty = false;
  bool _saveInFlight = false;
  bool _saveAgainQueued = false;
  Future<bool>? _activeSaveFuture;
  String? _saveError;
  bool _suppressAutoSave = false;
  Timer? _saveDebounce;

  int _chapterEpoch = 0;
  int _streamEpoch = 0;
  bool _isStreaming = false;
  String _streamingDraft = '';
  int _streamingExcludedCount = 0;
  String? _activeRequestId;
  StreamSubscription<LlmStreamEvent>? _streamSub;
  bool _showModelPrompt = false;

  @override
  void initState() {
    super.initState();
    _settings = widget.settings;
    _bindCliNotifier();
    _cliConfig =
        CliAgentsConfigStore.peek(widget.gateway, widget.appDataDir) ??
        CliAgentsConfigModel.defaults();
    unawaited(_loadCliConfig());
    _attachController(widget.controller);
    _titleCtrl.addListener(_onEditorChanged);
    _bodyCtrl.addListener(_onEditorChanged);

    if (widget.initialWorkspace != null) {
      _workspace = widget.initialWorkspace;
      _graph = widget.initialGraph;
      _loading = false;
      _syncEditorsFromWorkspace(widget.initialWorkspace!);
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) _emitHeaderState();
      });
    } else {
      _loadAll();
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final globalSettings = YggSettingsScope.maybeOf(context);
    if (globalSettings != null) {
      _settings = globalSettings;
      if (_isPrimaryModelConfigured) _showModelPrompt = false;
    }
  }

  @override
  void didUpdateWidget(covariant NovelPage oldWidget) {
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
    _settings = widget.settings;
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
      if (_isPrimaryModelConfigured) _showModelPrompt = false;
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
      if (_isPrimaryModelConfigured) _showModelPrompt = false;
    });
  }

  @override
  void dispose() {
    _cliNotifier?.removeListener(_onCliConfigChanged);
    _chapterEpoch++;
    _streamEpoch++;
    widget.controller?._detach(this);
    final hadPendingSave = (_saveDebounce?.isActive ?? false) || _dirty;
    _saveDebounce?.cancel();
    if (hadPendingSave && _activeChapterId != null && _workspace != null) {
      final cid = _activeChapterId!;
      final chapter = _workspace!.chapterById(cid);
      final titleText = _titleCtrl.text.trim();
      final bodyText = (chapter?.isMultiScene ?? false) ? null : _bodyCtrl.text;
      unawaited(
        widget.gateway
            .novelSaveChapter(
              appDataDir: widget.appDataDir,
              worldId: widget.worldId,
              chapterId: cid,
              title: titleText.isEmpty ? null : titleText,
              content: bodyText,
            )
            .catchError((_) => ''),
      );
    }
    final reqId = _activeRequestId;
    _activeRequestId = null;
    if (reqId != null) {
      unawaited(widget.gateway.llmCancelStream(reqId).catchError((_) => false));
    }
    _streamSub?.cancel();
    _titleCtrl.dispose();
    _bodyCtrl.dispose();
    super.dispose();
  }

  void _attachController(NovelPageController? ctrl) {
    ctrl?._attach(
      this,
      togglePreview: () {
        if (!mounted || _activeChapter == null) return;
        setState(() => _previewMode = !_previewMode);
        _emitHeaderState();
      },
      openExportDialog: _openExportDialog,
      selectChapter: _selectChapter,
      createChapter: _promptCreateChapter,
      renameChapter: _promptRenameChapter,
      moveChapter: _moveChapter,
      changeStatus: _changeChapterStatus,
      deleteChapter: _confirmDeleteChapter,
      createBranch: () => _openBranchDialog(),
      editBranch: (NovelWhatIfBranchModel b) => _openBranchDialog(existing: b),
      deleteBranch: _confirmDeleteBranch,
      openBookMeta: _openBookMetaDialog,
      openPlayAdapt: _openPlayAdaptDialog,
      startPlayFromChapter: _startPlayFromChapter,
      reload: _loadAll,
      setActiveChapterLocation: _setActiveChapterLocation,
    );
  }

  NovelWorkspaceModel _parseWorkspaceAndExtras(String rawJson) {
    final parsed = NovelWorkspaceModel.parse(rawJson);
    final extras = _extractChapterAnchorExtras(rawJson);
    if (extras.isNotEmpty) {
      _anchorExtrasByChapterId
        ..clear()
        ..addAll(extras);
    }
    return parsed;
  }

  void _syncControllerState() {
    widget.controller?._updateState(
      workspace: _workspace,
      activeChapterId: _activeChapterId,
      anchorExtrasByChapterId: _anchorExtrasByChapterId,
      loading: _loading,
      error: _error,
    );
  }

  void _emitHeaderState() {
    _syncControllerState();
    final cb = widget.onHeaderStateChanged;
    if (cb == null) return;
    cb(
      NovelHeaderState(
        previewMode: _previewMode,
        hasActiveChapter: _activeChapter != null,
        bookTitle: _workspace?.bookTitle ?? '',
        isSaving: _isSaving,
      ),
    );
  }

  bool get _isPrimaryModelConfigured => isRoleModelConfigured(
    settings: _settings,
    cliConfig: _cliConfig,
    role: CliRoleSlot.primary,
    isDesktop: mounted ? isCliAgentDesktopContext(context) : isCliAgentDesktopSupported(),
  );

  NovelChapterMetaModel? get _activeChapter =>
      _workspace?.chapterById(_activeChapterId);

  int _countWords(String text) =>
      text.runes.where((r) => String.fromCharCode(r).trim().isNotEmpty).length;

  void _syncEditorsFromWorkspace(NovelWorkspaceModel ws) {
    _suppressAutoSave = true;
    _activeChapterId = ws.activeChapterId;
    final active = ws.chapterById(_activeChapterId);
    _titleCtrl.text = active?.title ?? '';
    _bodyCtrl.text = ws.activeContent;
    _dirty = false;
    _isSaving = false;
    _saveError = null;
    _suppressAutoSave = false;
  }

  Future<void> _loadAll() async {
    final preferredChapterId = _activeChapterId;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final wsRaw = await widget.gateway.novelLoadWorkspace(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
      );
      final ws = _parseWorkspaceAndExtras(wsRaw);
      String? restoredChapterId;
      String? restoredContent;
      if (preferredChapterId != null &&
          ws.chapterById(preferredChapterId) != null &&
          ws.activeChapterId != preferredChapterId) {
        final chapRaw = await widget.gateway.novelReadChapter(
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
          chapterId: preferredChapterId,
        );
        final map = jsonDecode(chapRaw) as Map<String, dynamic>;
        restoredChapterId = preferredChapterId;
        restoredContent = (map['content'] ?? '').toString();
      }
      WorldGraphModel? graph;
      try {
        final graphRaw = await widget.gateway.storageInspectWorldGraph(
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
        );
        graph = WorldGraphModel.parse(graphRaw);
      } catch (_) {
        // 图谱加载失败不阻断写作主流程
      }
      if (!mounted) return;
      setState(() {
        _workspace = ws;
        _graph = graph;
        _loading = false;
      });
      if (restoredChapterId != null) {
        _suppressAutoSave = true;
        _activeChapterId = restoredChapterId;
        _titleCtrl.text = ws.chapterById(restoredChapterId)?.title ?? '';
        _bodyCtrl.text = restoredContent ?? '';
        _suppressAutoSave = false;
      } else {
        _syncEditorsFromWorkspace(ws);
      }
      _emitHeaderState();
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _error = err.toString();
        _loading = false;
      });
      _syncControllerState();
    }
  }

  void _onEditorChanged() {
    if (_suppressAutoSave || _activeChapterId == null) return;
    _saveDebounce?.cancel();
    _dirty = true;
    setState(() {
      _isSaving = true;
      _saveError = null;
    });
    _emitHeaderState();
    _saveDebounce = Timer(
      const Duration(milliseconds: 550),
      () => unawaited(_flushSave()),
    );
  }

  Future<bool> _flushSave() async {
    _saveDebounce?.cancel();
    final cid = _activeChapterId;
    if (cid == null || _workspace == null) return true;
    if (!_dirty && _saveError == null && !_saveInFlight) return true;
    if (_saveInFlight) {
      _saveAgainQueued = true;
      return await (_activeSaveFuture ?? Future<bool>.value(true));
    }

    final future = _runSerializedSaveLoop();
    _activeSaveFuture = future;
    try {
      return await future;
    } finally {
      if (identical(_activeSaveFuture, future)) {
        _activeSaveFuture = null;
      }
    }
  }

  Future<bool> _runSerializedSaveLoop() async {
    _saveInFlight = true;
    var lastOk = true;
    try {
      while (true) {
        _saveAgainQueued = false;
        final cid = _activeChapterId;
        final ws = _workspace;
        if (cid == null || ws == null) break;
        final epoch = _chapterEpoch;
        final chapter = ws.chapterById(cid);
        final titleSnap = _titleCtrl.text.trim();
        final bodySnap = (chapter?.isMultiScene ?? false)
            ? null
            : _bodyCtrl.text;
        _dirty = false;
        if (mounted) {
          setState(() {
            _isSaving = true;
            _saveError = null;
          });
          _emitHeaderState();
        }
        try {
          final raw = await widget.gateway.novelSaveChapter(
            appDataDir: widget.appDataDir,
            worldId: widget.worldId,
            chapterId: cid,
            title: titleSnap.isEmpty ? null : titleSnap,
            content: bodySnap,
          );
          if (!mounted) return true;
          final parsed = _parseWorkspaceAndExtras(raw);
          final textChangedDuringSave =
              epoch == _chapterEpoch &&
              cid == _activeChapterId &&
              (_titleCtrl.text.trim() != titleSnap ||
                  (bodySnap != null && _bodyCtrl.text != bodySnap));
          if (textChangedDuringSave) {
            _dirty = true;
            _saveAgainQueued = true;
          }
          setState(() {
            _workspace = parsed;
            _saveError = null;
            _isSaving = _dirty || _saveAgainQueued;
          });
          _emitHeaderState();
          lastOk = true;
        } catch (err) {
          _dirty = true;
          lastOk = false;
          if (mounted) {
            setState(() {
              _isSaving = false;
              _saveError = err.toString();
            });
            _emitHeaderState();
          }
          break;
        }
        if (!_saveAgainQueued && !_dirty) break;
      }
      return lastOk;
    } finally {
      _saveInFlight = false;
    }
  }

  Future<void> _selectChapter(String chapterId) async {
    if (chapterId == _activeChapterId) {
      _closeDrawerIfOpen();
      return;
    }
    final l10n = AppLocalizations.of(context)!;
    final saved = await _flushSave();
    if (!mounted) return;
    if (!saved) {
      _showSnack(l10n.novelSaveFailedSwitchBlocked);
      return;
    }
    if (_isStreaming) {
      await _stopStreaming();
      if (!mounted) return;
    }
    final epoch = ++_chapterEpoch;
    try {
      final raw = await widget.gateway.novelReadChapter(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        chapterId: chapterId,
      );
      if (!mounted || epoch != _chapterEpoch) return;
      final map = jsonDecode(raw) as Map<String, dynamic>;
      final content = (map['content'] ?? '').toString();
      _suppressAutoSave = true;
      setState(() {
        _activeChapterId = chapterId;
        _streamingDraft = '';
        _dirty = false;
        _isSaving = false;
        _saveError = null;
        _titleCtrl.text = _workspace?.chapterById(chapterId)?.title ?? '';
        _bodyCtrl.text = content;
      });
      _suppressAutoSave = false;
      _emitHeaderState();
      _closeDrawerIfOpen();
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  void _closeDrawerIfOpen() {
    if (_scaffoldKey.currentState?.isDrawerOpen ?? false) {
      Navigator.of(context).pop();
    }
  }

  Future<void> _openSettings() async {
    await openYggSettings(
      context,
      gateway: widget.gateway,
      appDataDir: widget.appDataDir,
      initialSettings: _settings,
      onSettingsUpdated: (AppSettings next) {
        setState(() {
          _settings = next;
          if (_isPrimaryModelConfigured) _showModelPrompt = false;
        });
        widget.onSettingsUpdated(next);
      },
      themeMode: widget.themeMode,
      onToggleTheme: widget.onToggleTheme,
    );
  }

  Future<void> _promptCreateChapter(String branchId) async {
    final l10n = AppLocalizations.of(context)!;
    final title = await showDialog<String>(
      context: context,
      builder: (_) => _SingleTextInputDialog(
        title: l10n.novelDialogNewChapterTitle,
        label: l10n.novelDialogChapterTitleLabel,
        hint: l10n.novelDialogChapterTitleHint,
        confirmLabel: l10n.commonConfirm,
        fieldKey: const Key('novel-new-chapter-title-field'),
        confirmKey: const Key('novel-new-chapter-confirm-button'),
      ),
    );
    if (title == null) return;

    final saved = await _flushSave();
    if (!mounted) return;
    if (!saved) {
      _showSnack(l10n.novelSaveFailedSwitchBlocked);
      return;
    }
    if (_isStreaming) {
      await _stopStreaming();
      if (!mounted) return;
    }
    _chapterEpoch++;
    try {
      final raw = await widget.gateway.novelCreateChapter(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        branchId: branchId,
        title: title,
        anchorJson: '{}',
        initialContent: '',
      );
      final ws = _parseWorkspaceAndExtras(raw);
      if (!mounted) return;
      setState(() => _workspace = ws);
      _syncEditorsFromWorkspace(ws);
      _emitHeaderState();
      _closeDrawerIfOpen();
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  Future<void> _promptRenameChapter(NovelChapterMetaModel chapter) async {
    final l10n = AppLocalizations.of(context)!;
    final nextTitle = await showDialog<String>(
      context: context,
      builder: (_) => _SingleTextInputDialog(
        title: l10n.novelDialogRenameChapterTitle,
        label: l10n.novelDialogChapterTitleLabel,
        initialValue: chapter.title,
        confirmLabel: l10n.commonSave,
      ),
    );
    if (nextTitle == null || nextTitle.isEmpty) return;

    try {
      final raw = await widget.gateway.novelSaveChapter(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        chapterId: chapter.id,
        title: nextTitle,
      );
      final ws = _parseWorkspaceAndExtras(raw);
      if (!mounted) return;
      setState(() => _workspace = ws);
      if (chapter.id == _activeChapterId) {
        _suppressAutoSave = true;
        _titleCtrl.text = nextTitle;
        _suppressAutoSave = false;
      }
      _syncControllerState();
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  Future<void> _moveChapter(NovelChapterMetaModel chapter, int delta) async {
    final ws = _workspace;
    if (ws == null) return;
    final list = ws.chaptersForBranch(chapter.branchId);
    final idx = list.indexWhere((c) => c.id == chapter.id);
    final targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return;
    final ids = list.map((c) => c.id).toList();
    final moved = ids.removeAt(idx);
    ids.insert(targetIdx, moved);
    try {
      final raw = await widget.gateway.novelReorderChapters(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        branchId: chapter.branchId,
        orderedChapterIds: ids,
      );
      if (!mounted) return;
      setState(() => _workspace = _parseWorkspaceAndExtras(raw));
      _syncControllerState();
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  Future<void> _changeChapterStatus(
    NovelChapterMetaModel chapter,
    String status,
  ) async {
    try {
      final raw = await widget.gateway.novelSaveChapter(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        chapterId: chapter.id,
        status: status,
      );
      if (!mounted) return;
      setState(() => _workspace = _parseWorkspaceAndExtras(raw));
      _syncControllerState();
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  Future<void> _confirmDeleteChapter(NovelChapterMetaModel chapter) async {
    final l10n = AppLocalizations.of(context)!;
    final ok = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        title: Text(l10n.novelDialogDeleteChapterTitle),
        content: Text(l10n.novelDialogDeleteChapterBody(chapter.title)),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(l10n.commonCancel),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: context.yggTokens.semanticError,
            ),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(l10n.commonDelete),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    if (chapter.id == _activeChapterId) {
      _saveDebounce?.cancel();
      _dirty = false;
      _saveError = null;
      if (_isStreaming) {
        await _stopStreaming();
        if (!mounted) return;
      }
      _chapterEpoch++;
    } else {
      final saved = await _flushSave();
      if (!mounted) return;
      if (!saved) {
        _showSnack(l10n.novelSaveFailedSwitchBlocked);
        return;
      }
    }
    try {
      final raw = await widget.gateway.novelDeleteChapter(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        chapterId: chapter.id,
      );
      final ws = _parseWorkspaceAndExtras(raw);
      if (!mounted) return;
      setState(() => _workspace = ws);
      _syncEditorsFromWorkspace(ws);
      _emitHeaderState();
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  Future<void> _openBranchDialog({NovelWhatIfBranchModel? existing}) async {
    NormsOverviewModel? overview;
    try {
      final rawOv = await widget.gateway.normsLoadOverview(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
      );
      overview = NormsOverviewModel.parse(rawOv);
    } catch (err) {
      if (mounted) _showSnack(err.toString());
      return;
    }
    if (!mounted) return;
    final result = await showDialog<_BranchDialogResult>(
      context: context,
      builder: (_) => _BranchEditorDialog(
        existing: existing,
        graph: _graph,
        gateway: widget.gateway,
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        initialNormsOverview: overview,
        initialSettings: _settings,
        pickStPresetFile: widget.pickStPresetFile,
        onOverviewChanged: (NormsOverviewModel next) {
          if (mounted) setState(() => _normsOverview = next);
        },
      ),
    );
    if (result == null || result.title.isEmpty) return;

    final choicesMap = <String, String>{
      if (existing != null)
        for (final entry in existing.historyChoices.entries)
          if (entry.value != NovelWhatIfBranchModel.excludedEventValue)
            entry.key: entry.value,
      for (final evId in result.excludedEvents)
        evId: NovelWhatIfBranchModel.excludedEventValue,
    };

    try {
      var raw = existing == null
          ? await widget.gateway.novelCreateBranch(
              appDataDir: widget.appDataDir,
              worldId: widget.worldId,
              title: result.title,
              baseWorldlineId: result.worldlineId,
              baseAnchorTime: result.baseTime.isEmpty ? null : result.baseTime,
              premise: result.premise,
              historyChoicesJson: jsonEncode(choicesMap),
            )
          : await widget.gateway.novelUpdateBranch(
              appDataDir: widget.appDataDir,
              worldId: widget.worldId,
              branchId: existing.id,
              title: result.title,
              baseWorldlineId: result.worldlineId,
              baseAnchorTime: result.baseTime.isEmpty ? null : result.baseTime,
              baseAnchorEventId: existing.baseAnchorEventId,
              premise: result.premise,
              historyChoicesJson: jsonEncode(choicesMap),
            );
      var parsedWs = _parseWorkspaceAndExtras(raw);
      final targetBranchId = existing?.id ?? parsedWs.createdBranchId;
      if (targetBranchId != null && targetBranchId.isNotEmpty) {
        final needsNormsUpdate = existing == null
            ? (result.textNorms != kNormsFollowProject ||
                  result.stylePreset != kNormsFollowProject)
            : (result.textNorms != existing.textNorms ||
                  result.stylePreset != existing.stylePreset);
        if (needsNormsUpdate) {
          try {
            raw = await widget.gateway.novelUpdateNormsBinding(
              appDataDir: widget.appDataDir,
              worldId: widget.worldId,
              branchId: targetBranchId,
              textNorms: result.textNorms,
              stylePreset: result.stylePreset,
            );
            parsedWs = _parseWorkspaceAndExtras(raw);
          } catch (err) {
            if (mounted) {
              final l10n = AppLocalizations.of(context)!;
              _showSnack(l10n.novelNormsSaveFailed(err.toString()));
            }
          }
        }
      }
      if (!mounted) return;
      setState(() => _workspace = parsedWs);
      _syncControllerState();
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  Future<void> _confirmDeleteBranch(NovelWhatIfBranchModel branch) async {
    final l10n = AppLocalizations.of(context)!;
    final ok = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        title: Text(l10n.novelDialogDeleteBranchTitle),
        content: Text(l10n.novelDialogDeleteBranchBody(branch.title)),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(l10n.commonCancel),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: context.yggTokens.semanticError,
            ),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(l10n.commonDelete),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    if (_activeChapter?.branchId == branch.id) {
      _saveDebounce?.cancel();
      _dirty = false;
      _saveError = null;
      if (_isStreaming) {
        await _stopStreaming();
        if (!mounted) return;
      }
      _chapterEpoch++;
    } else {
      final saved = await _flushSave();
      if (!mounted) return;
      if (!saved) {
        _showSnack(l10n.novelSaveFailedSwitchBlocked);
        return;
      }
    }
    try {
      final raw = await widget.gateway.novelDeleteBranch(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        branchId: branch.id,
      );
      final ws = _parseWorkspaceAndExtras(raw);
      if (!mounted) return;
      setState(() => _workspace = ws);
      _syncEditorsFromWorkspace(ws);
      _emitHeaderState();
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  Future<void> _openBookMetaDialog() async {
    final ws = _workspace;
    if (ws == null) return;
    NormsOverviewModel? overview;
    try {
      final rawOv = await widget.gateway.normsLoadOverview(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
      );
      overview = NormsOverviewModel.parse(rawOv);
      if (mounted) _normsOverview = overview;
    } catch (err) {
      if (mounted) _showSnack(err.toString());
      return;
    }
    if (!mounted) return;
    final res = await showDialog<_BookMetaResult>(
      context: context,
      builder: (_) => _BookMetaDialog(
        bookTitle: ws.bookTitle,
        authorNote: ws.authorNote,
        defaultStyle: ws.defaultStyle,
        textNorms: ws.textNorms,
        stylePreset: ws.stylePreset,
        effectiveNorms: ws.effectiveNorms,
        gateway: widget.gateway,
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        initialNormsOverview: overview,
        initialSettings: _settings,
        pickStPresetFile: widget.pickStPresetFile,
        onOverviewChanged: (NormsOverviewModel next) {
          if (mounted) setState(() => _normsOverview = next);
        },
      ),
    );
    if (res == null) return;
    try {
      var raw = await widget.gateway.novelUpdateBookMeta(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        bookTitle: res.bookTitle,
        authorNote: res.authorNote,
        defaultStyle: res.defaultStyle,
      );
      var parsedWs = _parseWorkspaceAndExtras(raw);
      if (res.textNorms != ws.textNorms || res.stylePreset != ws.stylePreset) {
        try {
          raw = await widget.gateway.novelUpdateNormsBinding(
            appDataDir: widget.appDataDir,
            worldId: widget.worldId,
            textNorms: res.textNorms,
            stylePreset: res.stylePreset,
          );
          parsedWs = _parseWorkspaceAndExtras(raw);
        } catch (err) {
          if (mounted) {
            final l10n = AppLocalizations.of(context)!;
            _showSnack(l10n.novelNormsSaveFailed(err.toString()));
          }
        }
      }
      if (!mounted) return;
      setState(() => _workspace = parsedWs);
      _emitHeaderState();
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  Future<void> _openAnchorSheet() async {
    final chapter = _activeChapter;
    if (chapter == null) return;
    final l10n = AppLocalizations.of(context)!;
    final updated = widget.embeddedInIde
        ? await showDialog<NovelAnchorModel>(
            context: context,
            builder: (_) => NovelAnchorSheet(
              initialAnchor: chapter.anchor,
              graph: _graph,
              asDialog: true,
            ),
          )
        : await showModalBottomSheet<NovelAnchorModel>(
            context: context,
            isScrollControlled: true,
            backgroundColor: Colors.transparent,
            builder: (_) =>
                NovelAnchorSheet(initialAnchor: chapter.anchor, graph: _graph),
          );
    if (updated == null) return;
    await _flushSave();
    final mergedAnchor = <String, dynamic>{
      ...updated.toJson(),
      ...?_anchorExtrasByChapterId[chapter.id],
    };
    try {
      final raw = await widget.gateway.novelSaveChapter(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        chapterId: chapter.id,
        anchorJson: jsonEncode(mergedAnchor),
      );
      if (!mounted) return;
      setState(() => _workspace = _parseWorkspaceAndExtras(raw));
      _syncControllerState();
      _showSnack(l10n.novelAnchorSavedToast);
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  Future<bool> _setActiveChapterLocation(String locationId) async {
    final chapter = _activeChapter;
    if (chapter == null) return false;
    final trimmed = locationId.trim();
    if (trimmed.isEmpty) return false;
    await _flushSave();
    if (!mounted) return false;
    final mergedAnchor = <String, dynamic>{
      ...chapter.anchor.toJson(),
      ...?_anchorExtrasByChapterId[chapter.id],
      'location': trimmed,
    };
    try {
      final raw = await widget.gateway.novelSaveChapter(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        chapterId: chapter.id,
        anchorJson: jsonEncode(mergedAnchor),
      );
      if (!mounted) return false;
      final ws = _parseWorkspaceAndExtras(raw);
      final chapterExtras = Map<String, dynamic>.from(
        _anchorExtrasByChapterId[chapter.id] ?? const <String, dynamic>{},
      );
      chapterExtras['location'] = trimmed;
      _anchorExtrasByChapterId[chapter.id] = chapterExtras;
      setState(() => _workspace = ws);
      _emitHeaderState();
      return true;
    } catch (err) {
      if (mounted) _showSnack(err.toString());
      return false;
    }
  }

  Future<void> _startPovContinuation() async {
    final chapter = _activeChapter;
    if (chapter == null || _isStreaming || chapter.isMultiScene) return;
    if (!_isPrimaryModelConfigured) {
      setState(() => _showModelPrompt = true);
      return;
    }

    final saved = await _flushSave();
    if (!mounted || !saved) return;
    final chapEpoch = _chapterEpoch;
    final stEpoch = ++_streamEpoch;
    ScaffoldMessenger.of(context).hideCurrentSnackBar();
    setState(() {
      _showModelPrompt = false;
      _isStreaming = true;
      _streamingDraft = '';
      _streamingExcludedCount = 0;
    });

    try {
      final ctxRaw = await widget.gateway.novelPreparePovContext(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        chapterId: chapter.id,
        instruction: '',
      );
      if (!mounted || chapEpoch != _chapterEpoch || stEpoch != _streamEpoch) {
        return;
      }
      final ctx = NovelPovContextModel.parse(ctxRaw);
      setState(() => _streamingExcludedCount = ctx.excludedFutureEventCount);

      final reqId = 'novel-pov-${DateTime.now().microsecondsSinceEpoch}';
      _activeRequestId = reqId;
      final req = buildRoleLlmStreamRequest(
        requestId: reqId,
        settings: _settings,
        cliConfig: _cliConfig,
        appDataDir: widget.appDataDir,
        role: CliRoleSlot.primary,
        isDesktop: isCliAgentDesktopContext(context),
        messages: ctx.messages,
        temperature: _settings.primaryModel.temperature ?? 0.8,
        responseMode: LlmResponseMode.text,
        sessionId: 'novel:${widget.worldId}:${chapter.id}',
      );

      final buf = StringBuffer();
      final completer = Completer<void>();
      _streamSub = widget.gateway
          .llmStreamChat(req)
          .listen(
            (LlmStreamEvent ev) {
              if (!mounted ||
                  chapEpoch != _chapterEpoch ||
                  stEpoch != _streamEpoch) {
                if (!completer.isCompleted) completer.complete();
                return;
              }
              if (ev.kind == LlmStreamEventKind.delta) {
                buf.write(ev.delta);
                setState(() => _streamingDraft = buf.toString());
              } else if (ev.kind == LlmStreamEventKind.error) {
                if (!completer.isCompleted) {
                  completer.completeError(ev.error ?? 'LLM Error');
                }
              } else if (ev.kind == LlmStreamEventKind.done ||
                  ev.kind == LlmStreamEventKind.cancelled) {
                if (!completer.isCompleted) completer.complete();
              }
            },
            onError: (Object err) {
              if (!completer.isCompleted) completer.completeError(err);
            },
            onDone: () {
              if (!completer.isCompleted) completer.complete();
            },
          );

      await completer.future;
      if (!mounted || stEpoch != _streamEpoch) return;
      setState(() {
        _isStreaming = false;
        if (_activeRequestId == reqId) _activeRequestId = null;
      });
    } catch (err) {
      if (!mounted || stEpoch != _streamEpoch) return;
      setState(() {
        _isStreaming = false;
        _activeRequestId = null;
      });
      _showSnack(err.toString());
    }
  }

  Future<void> _stopStreaming() async {
    _streamEpoch++;
    final reqId = _activeRequestId;
    _activeRequestId = null;
    if (reqId != null) {
      await widget.gateway.llmCancelStream(reqId).catchError((_) => false);
    }
    await _streamSub?.cancel();
    _streamSub = null;
    if (mounted) {
      setState(() {
        _isStreaming = false;
      });
    }
  }

  void _acceptStreamingDraft() {
    if (_activeChapter?.isMultiScene == true) return;
    final l10n = AppLocalizations.of(context)!;
    final draft = _streamingDraft.trim();
    if (draft.isEmpty) return;
    final current = _bodyCtrl.text.trimRight();
    final merged = current.isEmpty ? draft : '$current\n\n$draft';
    _bodyCtrl.text = merged;
    _bodyCtrl.selection = TextSelection.collapsed(offset: merged.length);
    setState(() => _streamingDraft = '');
    unawaited(_flushSave());
    _showSnack(l10n.novelStreamingAppendedToast);
  }

  Future<void> _openConsistencySheet() async {
    final chapter = _activeChapter;
    if (chapter == null) return;
    await _flushSave();
    try {
      final raw = await widget.gateway.novelCheckChapterConsistency(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        chapterId: chapter.id,
        chapterText: _bodyCtrl.text,
      );
      final report = NovelConsistencyReportModel.parse(raw);
      if (!mounted) return;
      if (widget.embeddedInIde) {
        await showDialog<void>(
          context: context,
          builder: (_) => NovelConsistencySheet(
            gateway: widget.gateway,
            appDataDir: widget.appDataDir,
            settings: _settings,
            report: report,
            asDialog: true,
            onOpenSettings: () {
              Navigator.of(context).pop();
              _openSettings();
            },
          ),
        );
      } else {
        await showModalBottomSheet<void>(
          context: context,
          isScrollControlled: true,
          backgroundColor: Colors.transparent,
          builder: (_) => NovelConsistencySheet(
            gateway: widget.gateway,
            appDataDir: widget.appDataDir,
            settings: _settings,
            report: report,
            onOpenSettings: () {
              Navigator.of(context).pop();
              _openSettings();
            },
          ),
        );
      }
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  Future<void> _openWorldRefSheet() async {
    final chapter = _activeChapter;
    if (chapter == null) return;
    await _flushSave();
    try {
      final raw = await widget.gateway.novelPreparePovContext(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        chapterId: chapter.id,
        instruction: '',
      );
      final ctx = NovelPovContextModel.parse(raw);
      if (!mounted) return;
      if (widget.embeddedInIde) {
        await showDialog<void>(
          context: context,
          builder: (_) => NovelWorldRefSheet(povContext: ctx, asDialog: true),
        );
      } else {
        await showModalBottomSheet<void>(
          context: context,
          isScrollControlled: true,
          backgroundColor: Colors.transparent,
          builder: (_) => NovelWorldRefSheet(povContext: ctx),
        );
      }
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  Future<void> _openNovelPreferencesSheet() async {
    final ws = _workspace;
    if (ws == null) return;
    NormsOverviewModel? overview;
    try {
      final rawOv = await widget.gateway.normsLoadOverview(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
      );
      overview = NormsOverviewModel.parse(rawOv);
      if (mounted) _normsOverview = overview;
    } catch (err) {
      if (mounted) _showSnack(err.toString());
      return;
    }
    if (!mounted) return;
    final activeBranchId = _activeChapter?.branchId ?? 'main';
    final activeBranch = activeBranchId != 'main'
        ? ws.branchById(activeBranchId)
        : null;
    if (widget.embeddedInIde) {
      await showDialog<void>(
        context: context,
        builder: (_) => _NovelPreferencesSheet(
          workspace: ws,
          activeBranch: activeBranch,
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
          initialNormsOverview: overview,
          initialSettings: _settings,
          pickStPresetFile: widget.pickStPresetFile,
          asDialog: true,
          onOverviewChanged: (NormsOverviewModel next) {
            if (mounted) setState(() => _normsOverview = next);
          },
          onWorkspaceUpdated: (NovelWorkspaceModel nextWs) {
            if (!mounted) return;
            setState(() => _workspace = nextWs);
            _emitHeaderState();
          },
        ),
      );
    } else {
      await showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        backgroundColor: Colors.transparent,
        builder: (_) => _NovelPreferencesSheet(
          workspace: ws,
          activeBranch: activeBranch,
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
          initialNormsOverview: overview,
          initialSettings: _settings,
          pickStPresetFile: widget.pickStPresetFile,
          asDialog: false,
          onOverviewChanged: (NormsOverviewModel next) {
            if (mounted) setState(() => _normsOverview = next);
          },
          onWorkspaceUpdated: (NovelWorkspaceModel nextWs) {
            if (!mounted) return;
            setState(() => _workspace = nextWs);
            _emitHeaderState();
          },
        ),
      );
    }
  }

  Future<void> _openPlayAdaptDialog() async {
    final l10n = AppLocalizations.of(context)!;
    _closeDrawerIfOpen();
    final updatedWs = await showDialog<NovelWorkspaceModel>(
      context: context,
      builder: (_) => NovelPlayAdaptDialog(
        gateway: widget.gateway,
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        settings: _settings,
        targetBranchId: _activeChapter?.branchId ?? 'main',
        initialNormsOverview: _normsOverview,
        onOpenSettings: _openSettings,
      ),
    );
    if (updatedWs != null && mounted) {
      setState(() => _workspace = updatedWs);
      _syncEditorsFromWorkspace(updatedWs);
      _emitHeaderState();
      final title =
          updatedWs.chapterById(updatedWs.activeChapterId)?.title ?? '';
      _showSnack(l10n.novelAdaptCreatedToast(title));
    }
  }

  Future<void> _openSyncSheet() async {
    final chapter = _activeChapter;
    if (chapter == null) return;
    await _flushSave();
    if (!mounted) return;
    if (widget.embeddedInIde) {
      await showDialog<bool>(
        context: context,
        builder: (_) => NovelSyncSheet(
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
          chapter: chapter,
          settings: _settings,
          onOpenSettings: _openSettings,
          asDialog: true,
          onApplied: () {
            _loadAll();
            widget.onWorldbookMutated?.call();
          },
        ),
      );
      return;
    }
    await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => NovelSyncSheet(
        gateway: widget.gateway,
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        chapter: chapter,
        settings: _settings,
        onOpenSettings: _openSettings,
        onApplied: () {
          _loadAll();
          widget.onWorldbookMutated?.call();
        },
      ),
    );
  }

  Future<void> _startPlayFromChapter(NovelChapterMetaModel chapter) async {
    final l10n = AppLocalizations.of(context)!;
    await _flushSave();
    if (!mounted) return;
    final saveName = await showDialog<String>(
      context: context,
      builder: (_) => _SingleTextInputDialog(
        title: l10n.novelStartPlayDialogTitle,
        label: l10n.novelStartPlaySaveNameLabel,
        hint: l10n.novelStartPlaySaveNameHint,
        confirmLabel: l10n.novelStartPlayConfirmAction,
        fieldKey: const Key('novel-start-play-name-field'),
        confirmKey: const Key('novel-start-play-confirm-button'),
      ),
    );
    if (saveName == null || !mounted) return;
    try {
      final raw = await widget.gateway.novelStartPlayFromChapter(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        chapterId: chapter.id,
        saveName: saveName.trim().isEmpty ? null : saveName.trim(),
      );
      final res = NovelStartPlayResultModel.parse(raw);
      if (!mounted) return;
      _closeDrawerIfOpen();
      _showSnack(l10n.novelStartPlaySuccessToast(res.saveName));
      widget.onStartPlayFromChapter?.call(res);
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  Future<void> _openExportDialog() async {
    final ws = _workspace;
    if (ws == null) return;
    final l10n = AppLocalizations.of(context)!;
    await _flushSave();
    if (!mounted) return;

    final choice = await showDialog<NovelExportChoice>(
      context: context,
      builder: (_) =>
          NovelExportDialog(workspace: ws, activeChapterId: _activeChapterId),
    );
    if (choice == null) return;

    final fileName = sanitizeExportFileName(
      ws.bookTitle,
      choice.format,
      fallback: 'novel_book',
    );
    final stagePath =
        '${widget.appDataDir}${Platform.pathSeparator}exports${Platform.pathSeparator}${widget.worldId}_novel.${choice.format}';
    final mime = choice.format == 'epub'
        ? 'application/epub+zip'
        : (choice.format == 'md' ? 'text/markdown' : 'text/plain');
    try {
      final exported = await exportStagedFile(
        stagePath: stagePath,
        fileName: fileName,
        mimeType: mime,
        produceStageFile: (String path) => widget.gateway.novelExportBook(
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
          format: choice.format,
          scope: choice.scope,
          outputPath: path,
        ),
      );
      if (!mounted || exported == null) return;
      _showSnack(
        l10n.novelExportSuccess(
          exported.artifact.chapterCount,
          (exported.artifact.bytes.toDouble() / 1024).toStringAsFixed(1),
          exported.destinationLabel,
        ),
      );
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  void _showSnack(String message) {
    if (!mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    messenger.hideCurrentSnackBar();
    messenger.showSnackBar(
      SnackBar(content: Text(message), duration: const Duration(seconds: 2)),
    );
  }

  String _statusLabel(AppLocalizations l10n, String status) {
    switch (status) {
      case 'polishing':
        return l10n.novelStatusPolishing;
      case 'final':
        return l10n.novelStatusFinal;
      default:
        return l10n.novelStatusDraft;
    }
  }

  String _povDisplayLabel(AppLocalizations l10n, String? povId) {
    if (povId == null || povId.isEmpty) return l10n.novelAnchorOmniscient;
    final found = _graph?.characters.where((c) => c.id == povId).firstOrNull;
    return l10n.novelAnchorPovLabel(found?.displayName ?? povId);
  }

  Widget _buildDrawerContent() {
    final ws = _workspace!;
    return NovelChapterDrawerContent(
      workspace: ws,
      activeChapterId: _activeChapterId,
      onSelectChapter: _selectChapter,
      onCreateChapter: _promptCreateChapter,
      onRenameChapter: _promptRenameChapter,
      onMoveChapter: _moveChapter,
      onChangeStatus: _changeChapterStatus,
      onDeleteChapter: _confirmDeleteChapter,
      onCreateBranch: () => _openBranchDialog(),
      onEditBranch: (NovelWhatIfBranchModel b) =>
          _openBranchDialog(existing: b),
      onDeleteBranch: _confirmDeleteBranch,
      onOpenBookMeta: _openBookMetaDialog,
      onOpenPlayAdapt: _openPlayAdaptDialog,
      onStartPlayFromChapter: _startPlayFromChapter,
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final ws = _workspace;
    final activeChapter = _activeChapter;

    return LayoutBuilder(
      builder: (BuildContext ctx, BoxConstraints constraints) {
        final isWide = !widget.embeddedInIde && constraints.maxWidth >= 820;

        return Scaffold(
          key: _scaffoldKey,
          backgroundColor: tokens.canvas,
          drawer: (!widget.embeddedInIde && !isWide && ws != null)
              ? Drawer(width: 304, child: _buildDrawerContent())
              : null,
          appBar: widget.embeddedInIde
              ? null
              : AppBar(
                  automaticallyImplyLeading: false,
                  centerTitle: true,
                  titleSpacing: 8,
                  leading: Navigator.of(context).canPop()
                      ? IconButton(
                          key: const Key('novel-back-to-library-button'),
                          tooltip: l10n.commonBack,
                          onPressed: () => Navigator.of(context).maybePop(),
                          icon: const Icon(YggIcons.chevronLeft, size: 20),
                        )
                      : null,
                  title:
                      widget.modeSwitcher ??
                      Text(
                        ws?.bookTitle ?? l10n.novelTitleFallback,
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                  actions: <Widget>[
                    if (widget.onOpenAgentAssistant != null)
                      IconButton(
                        key: const Key('novel-open-agent-button'),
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
                    if (activeChapter != null)
                      IconButton(
                        key: const Key('novel-toggle-preview-button'),
                        tooltip: _previewMode
                            ? l10n.novelModeEdit
                            : l10n.novelModePreview,
                        visualDensity: VisualDensity.compact,
                        padding: EdgeInsets.zero,
                        constraints: const BoxConstraints(
                          minWidth: 36,
                          minHeight: 36,
                        ),
                        style: const ButtonStyle(
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                        ),
                        onPressed: () =>
                            setState(() => _previewMode = !_previewMode),
                        icon: Icon(
                          _previewMode ? YggIcons.edit : YggIcons.preview,
                          size: 18,
                          color: _previewMode
                              ? tokens.accentPrimary
                              : tokens.inkPrimary,
                        ),
                      ),
                    const SizedBox(width: 4),
                  ],
                ),
          body: _loading
              ? Center(
                  child: CircularProgressIndicator(color: tokens.accentPrimary),
                )
              : _error != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(YggSpacing.lg),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        Text(
                          _error!,
                          style: Theme.of(context).textTheme.bodySmall
                              ?.copyWith(color: tokens.semanticError),
                        ),
                        const SizedBox(height: YggSpacing.md),
                        OutlinedButton(
                          onPressed: _loadAll,
                          child: Text(l10n.commonRetry),
                        ),
                      ],
                    ),
                  ),
                )
              : Column(
                  children: <Widget>[
                    if (!widget.embeddedInIde)
                      _buildMobileContextBar(
                        context,
                        l10n,
                        tokens,
                        ws: ws,
                        activeChapter: activeChapter,
                        isWide: isWide,
                      ),
                    Expanded(
                      child: Row(
                        children: <Widget>[
                          if (isWide && ws != null) ...<Widget>[
                            SizedBox(width: 268, child: _buildDrawerContent()),
                            VerticalDivider(
                              width: 1,
                              color: tokens.borderSubtle,
                            ),
                          ],
                          Expanded(
                            child: activeChapter == null
                                ? _buildEmptyState(context, l10n, tokens)
                                : _buildEditorBody(
                                    context,
                                    l10n,
                                    tokens,
                                    activeChapter,
                                    paneWide: isWide,
                                  ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
          bottomNavigationBar:
              (!widget.embeddedInIde &&
                  !_loading &&
                  _error == null &&
                  activeChapter != null)
              ? _buildBottomToolbar(context, l10n, tokens)
              : null,
        );
      },
    );
  }

  Widget _buildBottomToolbar(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    return SafeArea(
      top: false,
      child: Container(
        padding: const EdgeInsets.symmetric(
          horizontal: YggSpacing.sm + 2,
          vertical: 8,
        ),
        decoration: BoxDecoration(
          color: tokens.surface,
          border: Border(top: BorderSide(color: tokens.borderSubtle)),
        ),
        child: Row(
          children: <Widget>[
            Expanded(
              child: _NovelToolButton(
                buttonKey: const Key('novel-tool-pov-continue'),
                icon: YggIcons.sparkles,
                label: l10n.novelToolPovContinue,
                accent: true,
                onTap: (_isStreaming || (_activeChapter?.isMultiScene ?? false))
                    ? null
                    : _startPovContinuation,
              ),
            ),
            Expanded(
              child: _NovelToolButton(
                buttonKey: const Key('novel-tool-consistency'),
                icon: YggIcons.success,
                label: l10n.novelToolConsistency,
                onTap: _openConsistencySheet,
              ),
            ),
            Expanded(
              child: _NovelToolButton(
                buttonKey: const Key('novel-tool-sync'),
                icon: YggIcons.syncSettings,
                label: l10n.novelToolSync,
                onTap: _openSyncSheet,
              ),
            ),
            Expanded(
              child: _NovelToolButton(
                buttonKey: const Key('novel-tool-play-from-chapter'),
                icon: YggIcons.play,
                label: l10n.novelToolPlayFromChapter,
                onTap: _activeChapter == null
                    ? null
                    : () => _startPlayFromChapter(_activeChapter!),
              ),
            ),
            Expanded(
              child: _NovelToolButton(
                buttonKey: const Key('novel-tool-world-ref'),
                icon: YggIcons.worldRef,
                label: l10n.novelToolWorldRef,
                onTap: _openWorldRefSheet,
              ),
            ),
            Expanded(
              child: _NovelToolButton(
                buttonKey: const Key('novel-tool-prefs'),
                icon: YggIcons.playPrefs,
                label: l10n.novelPrefsTooltip,
                onTap: _workspace == null ? null : _openNovelPreferencesSheet,
              ),
            ),
            Expanded(
              child: _NovelToolButton(
                buttonKey: const Key('novel-tool-export'),
                icon: YggIcons.exportFile,
                label: l10n.novelToolExport,
                onTap: _openExportDialog,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildEmptyState(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(YggSpacing.xl),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 420),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(YggIcons.novel, size: 38, color: tokens.inkSecondary),
              const SizedBox(height: YggSpacing.md),
              Text(
                l10n.novelEmptyTitle,
                style: Theme.of(context).textTheme.titleLarge,
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: YggSpacing.sm),
              Text(
                l10n.novelEmptyBody,
                style: Theme.of(context).textTheme.bodySmall,
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: YggSpacing.lg),
              Wrap(
                spacing: YggSpacing.sm,
                runSpacing: YggSpacing.sm,
                alignment: WrapAlignment.center,
                children: <Widget>[
                  FilledButton.icon(
                    key: const Key('novel-create-first-chapter-button'),
                    onPressed: () => _promptCreateChapter('main'),
                    icon: const Icon(YggIcons.plus, size: 17),
                    label: Text(l10n.novelCreateFirstChapter),
                  ),
                  OutlinedButton.icon(
                    key: const Key('novel-empty-adapt-button'),
                    onPressed: _openPlayAdaptDialog,
                    icon: const Icon(YggIcons.play, size: 16),
                    label: Text(l10n.novelDrawerAdaptFromPlay),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  ({String storylineLabel, String timeLabel, String povLabel})
  _resolveChapterAnchorLabels(
    AppLocalizations l10n,
    NovelChapterMetaModel chapter,
  ) {
    final branch = chapter.branchId == 'main'
        ? null
        : _workspace?.branchById(chapter.branchId);
    final storylineLabel = branch != null
        ? branch.title
        : l10n.novelStorylineDefault;
    final timeLabel = (chapter.anchor.anchorTime?.isNotEmpty ?? false)
        ? chapter.anchor.anchorTime!
        : l10n.novelAnchorTimeUnset;
    final povLabel = _povDisplayLabel(l10n, chapter.anchor.povGroupId);
    return (
      storylineLabel: storylineLabel,
      timeLabel: timeLabel,
      povLabel: povLabel,
    );
  }

  Widget _buildMobileContextBar(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens, {
    required NovelWorkspaceModel? ws,
    required NovelChapterMetaModel? activeChapter,
    required bool isWide,
  }) {
    final anchorLabels = activeChapter == null
        ? null
        : _resolveChapterAnchorLabels(l10n, activeChapter);

    return Container(
      key: const Key('novel-mobile-context-bar'),
      constraints: const BoxConstraints(minHeight: 40),
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
      decoration: BoxDecoration(
        color: tokens.surfaceElevated,
        border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
      ),
      child: Row(
        children: <Widget>[
          if (!isWide && ws != null) ...<Widget>[
            YggChromeIconButton(
              key: const Key('novel-open-drawer-button'),
              icon: YggIcons.layoutList,
              tooltip: l10n.novelDrawerTooltip,
              size: 32,
              iconSize: 17,
              iconColor: tokens.inkPrimary,
              onPressed: () => _scaffoldKey.currentState?.openDrawer(),
            ),
            Container(
              width: 1,
              height: 16,
              margin: const EdgeInsets.symmetric(horizontal: 6),
              color: tokens.borderSubtle,
            ),
          ],
          Expanded(
            child: activeChapter != null && anchorLabels != null
                ? Material(
                    color: Colors.transparent,
                    borderRadius: BorderRadius.circular(YggRadii.sm),
                    child: InkWell(
                      key: const Key('novel-anchor-bar'),
                      borderRadius: BorderRadius.circular(YggRadii.sm),
                      onTap: _openAnchorSheet,
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 2),
                        child: Row(
                          children: <Widget>[
                            Expanded(
                              child: SingleChildScrollView(
                                scrollDirection: Axis.horizontal,
                                child: Row(
                                  children: <Widget>[
                                    YggPill(
                                      icon: YggIcons.whatIf,
                                      label: anchorLabels.storylineLabel,
                                      foreground: tokens.inkPrimary,
                                      background: tokens.surfaceSubtle,
                                      compact: true,
                                    ),
                                    const SizedBox(width: 6),
                                    YggPill(
                                      icon: YggIcons.clock,
                                      label: anchorLabels.timeLabel,
                                      foreground: tokens.inkPrimary,
                                      background: tokens.surfaceSubtle,
                                      compact: true,
                                    ),
                                    const SizedBox(width: 6),
                                    YggPill(
                                      icon: YggIcons.preview,
                                      label: anchorLabels.povLabel,
                                      foreground: tokens.inkPrimary,
                                      background: tokens.surfaceSubtle,
                                      compact: true,
                                    ),
                                  ],
                                ),
                              ),
                            ),
                            const SizedBox(width: 6),
                            Tooltip(
                              message: l10n.novelAnchorEditTooltip,
                              child: Padding(
                                padding: const EdgeInsets.all(4),
                                child: Icon(
                                  YggIcons.sliders,
                                  size: 16,
                                  color: tokens.inkSecondary,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  )
                : Text(
                    ws?.bookTitle ?? l10n.novelTitleFallback,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.labelMedium?.copyWith(
                      color: tokens.inkSecondary,
                    ),
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildEditorBody(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    NovelChapterMetaModel chapter, {
    required bool paneWide,
  }) {
    final anchorLabels = widget.embeddedInIde
        ? _resolveChapterAnchorLabels(l10n, chapter)
        : null;
    final wordCount = _countWords(_bodyCtrl.text);

    return Column(
      children: <Widget>[
        // 顶部锚点绑定与紧凑桌面工具条（桌面端单层 36 px 自适应动作组 + ⋯ 溢出菜单，严格 0 溢出）
        if (widget.embeddedInIde && anchorLabels != null)
          _buildDesktopActionToolbar(
            context,
            l10n,
            tokens,
            chapter: chapter,
            storylineLabel: anchorLabels.storylineLabel,
            timeLabel: anchorLabels.timeLabel,
            povLabel: anchorLabels.povLabel,
          ),
        // 专注编辑 / 阅读预览主舞台
        Expanded(
          child: Center(
            child: ConstrainedBox(
              constraints: BoxConstraints(
                maxWidth: tokens.reading.maxLineWidth + 48,
              ),
              child: ListView(
                padding: const EdgeInsets.fromLTRB(
                  YggSpacing.md + 4,
                  YggSpacing.md,
                  YggSpacing.md + 4,
                  YggSpacing.xl,
                ),
                children: <Widget>[
                  if (_showModelPrompt) ...<Widget>[
                    YggCard(
                      backgroundColor: tokens.semanticWarningSoft,
                      borderColor: tokens.semanticWarning.withValues(
                        alpha: 0.35,
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: <Widget>[
                          Text(
                            l10n.playModelNotConfiguredTitle,
                            style: Theme.of(context).textTheme.titleSmall,
                          ),
                          const SizedBox(height: 4),
                          Text(
                            l10n.novelModelNotConfiguredBody,
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                          const SizedBox(height: YggSpacing.sm),
                          FilledButton.icon(
                            onPressed: _openSettings,
                            icon: const Icon(YggIcons.sliders, size: 15),
                            label: Text(l10n.playGoConfigureModel),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: YggSpacing.md),
                  ],
                  // 章节标题与元信息行
                  if (_previewMode)
                    Text(
                      _titleCtrl.text,
                      style: Theme.of(context).textTheme.headlineSmall,
                    )
                  else
                    TextField(
                      key: const Key('novel-chapter-title-input'),
                      controller: _titleCtrl,
                      style: Theme.of(context).textTheme.headlineSmall,
                      decoration: InputDecoration(
                        hintText: l10n.novelChapterTitleHint,
                        border: InputBorder.none,
                        isDense: true,
                        contentPadding: EdgeInsets.zero,
                      ),
                    ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 8,
                    runSpacing: 4,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: <Widget>[
                      PopupMenuButton<String>(
                        padding: EdgeInsets.zero,
                        onSelected: (String s) =>
                            _changeChapterStatus(chapter, s),
                        itemBuilder: (BuildContext ctx) =>
                            <PopupMenuEntry<String>>[
                              PopupMenuItem<String>(
                                value: 'draft',
                                child: Text(l10n.novelStatusDraft),
                              ),
                              PopupMenuItem<String>(
                                value: 'polishing',
                                child: Text(l10n.novelStatusPolishing),
                              ),
                              PopupMenuItem<String>(
                                value: 'final',
                                child: Text(l10n.novelStatusFinal),
                              ),
                            ],
                        child: YggPill(
                          label: _statusLabel(l10n, chapter.status),
                          foreground: chapter.status == 'final'
                              ? tokens.inkPrimary
                              : tokens.inkSecondary,
                          background: tokens.surfaceSubtle,
                        ),
                      ),
                      Text(
                        l10n.novelWordCount(wordCount),
                        style: Theme.of(context).textTheme.labelSmall,
                      ),
                      if (_saveError != null)
                        InkWell(
                          key: const Key('novel-save-failed-retry'),
                          onTap: () => unawaited(_flushSave()),
                          child: Text(
                            l10n.novelSaveStatusFailed,
                            style: Theme.of(context).textTheme.labelSmall
                                ?.copyWith(
                                  color: tokens.semanticError,
                                  fontWeight: FontWeight.w600,
                                ),
                          ),
                        )
                      else
                        Text(
                          _isSaving
                              ? l10n.novelSaveStatusSaving
                              : l10n.novelSaveStatusSaved,
                          style: Theme.of(context).textTheme.labelSmall
                              ?.copyWith(
                                color: _isSaving
                                    ? tokens.inkSecondary
                                    : tokens.inkTertiary,
                              ),
                        ),
                      if (chapter.accounted)
                        YggPill(
                          key: const Key('novel-accounted-badge'),
                          icon: YggIcons.syncSettings,
                          label: l10n.novelAccountedBadge,
                          foreground: tokens.inkSecondary,
                          background: tokens.surfaceSubtle,
                        ),
                      if (chapter.sourceFromFloor != null &&
                          chapter.sourceToFloor != null)
                        YggPill(
                          label: l10n.novelSourceFloorTag(
                            chapter.sourceFromFloor!,
                            chapter.sourceToFloor!,
                          ),
                          foreground: tokens.inkSecondary,
                          background: tokens.surfaceSubtle,
                        ),
                    ],
                  ),
                  if (chapter.anchor.sceneOutline.isNotEmpty) ...<Widget>[
                    const SizedBox(height: YggSpacing.sm + 2),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: tokens.surfaceSubtle,
                        borderRadius: BorderRadius.circular(YggRadii.md),
                        border: Border(
                          left: BorderSide(
                            color: tokens.borderStrong,
                            width: 2.5,
                          ),
                        ),
                      ),
                      child: Text(
                        chapter.anchor.sceneOutline,
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ),
                  ],
                  const SizedBox(height: YggSpacing.md),
                  Divider(height: 1, color: tokens.borderSubtle),
                  const SizedBox(height: YggSpacing.md),
                  if (chapter.isMultiScene) ...<Widget>[
                    Container(
                      key: const Key('novel-multiscene-readonly-banner'),
                      margin: const EdgeInsets.only(bottom: YggSpacing.md),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: tokens.surfaceSubtle,
                        borderRadius: BorderRadius.circular(YggRadii.md),
                        border: Border.all(color: tokens.borderSubtle),
                      ),
                      child: Row(
                        children: <Widget>[
                          Icon(
                            YggIcons.preview,
                            size: 15,
                            color: tokens.inkSecondary,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              l10n.novelMultiSceneReadonlyNotice,
                              style: Theme.of(context).textTheme.bodySmall
                                  ?.copyWith(color: tokens.inkSecondary),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                  // 正文区：编辑 / 阅读预览双切（多场景章节强制只读防止覆盖子场景文件）
                  if (_previewMode)
                    _NovelMarkdownPreview(
                      key: const Key('novel-reading-preview'),
                      text: _bodyCtrl.text,
                    )
                  else
                    TextField(
                      key: const Key('novel-body-editor'),
                      controller: _bodyCtrl,
                      readOnly: chapter.isMultiScene,
                      maxLines: null,
                      minLines: 14,
                      keyboardType: TextInputType.multiline,
                      style: tokens.reading.bodyStyle(tokens.inkPrimary),
                      decoration: InputDecoration(
                        hintText: l10n.novelBodyHint,
                        border: InputBorder.none,
                        contentPadding: EdgeInsets.zero,
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
        // POV 流式续写草稿卡片
        if (_isStreaming || _streamingDraft.isNotEmpty)
          Container(
            key: const Key('novel-streaming-draft-card'),
            margin: const EdgeInsets.fromLTRB(
              YggSpacing.md,
              0,
              YggSpacing.md,
              YggSpacing.sm,
            ),
            padding: const EdgeInsets.all(YggSpacing.sm + 4),
            decoration: BoxDecoration(
              color: tokens.surfaceElevated,
              borderRadius: BorderRadius.circular(YggRadii.lg),
              border: Border.all(color: tokens.borderStrong),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Icon(YggIcons.sparkles, size: 16, color: tokens.inkPrimary),
                    const SizedBox(width: 6),
                    Expanded(
                      child: Text(
                        _isStreaming
                            ? l10n.novelStreamingRunning
                            : l10n.novelStreamingBannerTitle(
                                _streamingExcludedCount,
                              ),
                        style: Theme.of(context).textTheme.labelMedium
                            ?.copyWith(color: tokens.inkPrimary),
                      ),
                    ),
                    if (_isStreaming)
                      TextButton(
                        key: const Key('novel-stop-stream-button'),
                        onPressed: _stopStreaming,
                        child: Text(l10n.novelStreamingStop),
                      ),
                  ],
                ),
                if (_streamingDraft.isNotEmpty) ...<Widget>[
                  const SizedBox(height: 6),
                  ConstrainedBox(
                    constraints: const BoxConstraints(maxHeight: 140),
                    child: SingleChildScrollView(
                      child: Text(
                        _streamingDraft,
                        style: tokens.reading.bodyStyle(
                          tokens.inkPrimary,
                          scale: 0.92,
                        ),
                      ),
                    ),
                  ),
                ],
                if (!_isStreaming && _streamingDraft.isNotEmpty) ...<Widget>[
                  const SizedBox(height: YggSpacing.sm),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.end,
                    children: <Widget>[
                      TextButton(
                        key: const Key('novel-discard-draft-button'),
                        onPressed: () => setState(() => _streamingDraft = ''),
                        child: Text(l10n.novelStreamingDiscard),
                      ),
                      const SizedBox(width: YggSpacing.sm),
                      FilledButton.icon(
                        key: const Key('novel-accept-draft-button'),
                        onPressed: _acceptStreamingDraft,
                        icon: const Icon(YggIcons.check, size: 16),
                        label: Text(l10n.novelStreamingAccept),
                      ),
                    ],
                  ),
                ],
              ],
            ),
          ),
      ],
    );
  }

  Widget _buildDesktopActionToolbar(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens, {
    required NovelChapterMetaModel chapter,
    required String storylineLabel,
    required String timeLabel,
    required String povLabel,
  }) {
    final actions = <_DesktopIconToolbarAction>[
      _DesktopIconToolbarAction(
        id: 'continue',
        buttonKey: const Key('novel-tool-pov-continue'),
        menuItemKey: const Key('novel-more-continue'),
        icon: _isStreaming ? YggIcons.stop : YggIcons.sparkles,
        tooltip: _isStreaming
            ? l10n.novelStreamingStop
            : l10n.novelToolContinueShort,
        menuLabel: _isStreaming
            ? l10n.novelStreamingStop
            : l10n.novelToolPovContinue,
        active: _isStreaming,
        loading: _isStreaming,
        onTap: _isStreaming
            ? _stopStreaming
            : (chapter.isMultiScene ? null : _startPovContinuation),
      ),
      _DesktopIconToolbarAction(
        id: 'consistency',
        buttonKey: const Key('novel-tool-consistency'),
        menuItemKey: const Key('novel-more-consistency'),
        icon: YggIcons.success,
        tooltip: l10n.novelToolConsistency,
        menuLabel: l10n.novelToolConsistency,
        onTap: _openConsistencySheet,
      ),
      _DesktopIconToolbarAction(
        id: 'sync',
        buttonKey: const Key('novel-tool-sync'),
        menuItemKey: const Key('novel-more-sync'),
        icon: YggIcons.syncSettings,
        tooltip: l10n.novelToolSync,
        menuLabel: l10n.novelToolSync,
        active: chapter.accounted,
        onTap: _openSyncSheet,
      ),
      _DesktopIconToolbarAction(
        id: 'play_from_chapter',
        buttonKey: const Key('novel-tool-play-from-chapter'),
        menuItemKey: const Key('novel-more-play-from-chapter'),
        icon: YggIcons.play,
        tooltip: l10n.novelToolPlayFromChapter,
        menuLabel: l10n.novelToolPlayFromChapter,
        onTap: () => _startPlayFromChapter(chapter),
      ),
      _DesktopIconToolbarAction(
        id: 'world_ref',
        buttonKey: const Key('novel-tool-world-ref'),
        menuItemKey: const Key('novel-more-world-ref'),
        icon: YggIcons.worldRef,
        tooltip: l10n.novelToolWorldRef,
        menuLabel: l10n.novelToolWorldRef,
        onTap: _openWorldRefSheet,
      ),
      _DesktopIconToolbarAction(
        id: 'prefs',
        buttonKey: const Key('novel-tool-prefs'),
        menuItemKey: const Key('novel-more-prefs'),
        icon: YggIcons.playPrefs,
        tooltip: l10n.novelPrefsTooltip,
        menuLabel: l10n.novelPrefsTooltip,
        onTap: _workspace == null ? null : _openNovelPreferencesSheet,
      ),
      _DesktopIconToolbarAction(
        id: 'export',
        buttonKey: const Key('novel-tool-export'),
        menuItemKey: const Key('novel-more-export'),
        icon: YggIcons.exportFile,
        tooltip: l10n.novelToolExport,
        menuLabel: l10n.novelToolExport,
        onTap: _openExportDialog,
      ),
    ];

    return Container(
      key: const Key('novel-anchor-bar'),
      height: 36,
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 8),
      decoration: BoxDecoration(
        color: tokens.surfaceElevated,
        border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
      ),
      child: LayoutBuilder(
        builder: (BuildContext ctx, BoxConstraints box) {
          final w = box.maxWidth;
          final int visibleCount;
          if (w >= 440) {
            visibleCount = actions.length;
          } else if (w >= 390) {
            visibleCount = 4;
          } else if (w >= 330) {
            visibleCount = 2;
          } else {
            visibleCount = 0;
          }
          final visibleActions = actions.take(visibleCount).toList();
          final overflowActions = actions.skip(visibleCount).toList();
          final compactPills = w < 620;

          return Row(
            children: <Widget>[
              Expanded(
                child: InkWell(
                  key: const Key('novel-anchor-pills-trigger'),
                  borderRadius: BorderRadius.circular(YggRadii.sm),
                  onTap: _openAnchorSheet,
                  child: SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: <Widget>[
                        YggPill(
                          icon: YggIcons.whatIf,
                          label: storylineLabel,
                          foreground: tokens.inkPrimary,
                          background: tokens.surfaceSubtle,
                          compact: compactPills,
                        ),
                        SizedBox(width: compactPills ? 4 : 6),
                        YggPill(
                          icon: YggIcons.clock,
                          label: timeLabel,
                          foreground: tokens.inkPrimary,
                          background: tokens.surfaceSubtle,
                          compact: compactPills,
                        ),
                        SizedBox(width: compactPills ? 4 : 6),
                        YggPill(
                          icon: YggIcons.preview,
                          label: povLabel,
                          foreground: tokens.inkPrimary,
                          background: tokens.surfaceSubtle,
                          compact: compactPills,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              SizedBox(width: compactPills ? 4 : 8),
              YggSegmentedControl<bool>(
                key: const Key('ide-novel-toggle-preview-btn'),
                compact: true,
                value: _previewMode,
                onChanged: (bool v) {
                  setState(() => _previewMode = v);
                  _emitHeaderState();
                },
                options: <YggSegmentedOption<bool>>[
                  YggSegmentedOption<bool>(
                    value: false,
                    label: l10n.novelModeEdit,
                  ),
                  YggSegmentedOption<bool>(
                    value: true,
                    label: l10n.novelModePreview,
                  ),
                ],
              ),
              Container(
                width: 1,
                height: 16,
                margin: EdgeInsets.symmetric(horizontal: compactPills ? 4 : 6),
                color: tokens.borderSubtle,
              ),
              for (var i = 0; i < visibleActions.length; i++) ...<Widget>[
                if (i > 0 && !compactPills) const SizedBox(width: 2),
                _buildDesktopIconAction(tokens, visibleActions[i]),
              ],
              if (overflowActions.isNotEmpty) ...<Widget>[
                if (visibleActions.isNotEmpty) const SizedBox(width: 2),
                PopupMenuButton<String>(
                  key: const Key('novel-desktop-more-menu'),
                  tooltip: l10n.commonMore,
                  padding: EdgeInsets.zero,
                  color: tokens.surface,
                  surfaceTintColor: Colors.transparent,
                  elevation: 2,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(YggRadii.md),
                    side: BorderSide(color: tokens.borderSubtle),
                  ),
                  onSelected: (String id) {
                    for (final act in overflowActions) {
                      if (act.id == id) {
                        act.onTap?.call();
                        break;
                      }
                    }
                  },
                  itemBuilder: (BuildContext ctx) => overflowActions
                      .map(
                        (act) => PopupMenuItem<String>(
                          key: act.menuItemKey,
                          value: act.id,
                          child: Row(
                            children: <Widget>[
                              Icon(
                                act.icon,
                                size: 14,
                                color: tokens.inkSecondary,
                              ),
                              const SizedBox(width: 8),
                              Text(act.menuLabel),
                            ],
                          ),
                        ),
                      )
                      .toList(),
                  child: SizedBox(
                    width: 28,
                    height: 28,
                    child: Icon(
                      YggIcons.more,
                      size: 15,
                      color: tokens.inkSecondary,
                    ),
                  ),
                ),
              ],
            ],
          );
        },
      ),
    );
  }

  Widget _buildDesktopIconAction(
    YggThemeTokens tokens,
    _DesktopIconToolbarAction act,
  ) {
    if (act.loading) {
      return Tooltip(
        message: act.tooltip,
        child: Material(
          color: tokens.accentPrimarySoft,
          borderRadius: BorderRadius.circular(YggRadii.sm),
          child: InkWell(
            key: act.buttonKey,
            borderRadius: BorderRadius.circular(YggRadii.sm),
            onTap: act.onTap,
            child: SizedBox(
              width: 28,
              height: 28,
              child: Stack(
                alignment: Alignment.center,
                children: <Widget>[
                  SizedBox(
                    width: 16,
                    height: 16,
                    child: CircularProgressIndicator(
                      strokeWidth: 1.5,
                      color: tokens.accentPrimary,
                    ),
                  ),
                  Icon(YggIcons.stop, size: 8, color: tokens.accentPrimary),
                ],
              ),
            ),
          ),
        ),
      );
    }
    return YggChromeIconButton(
      key: act.buttonKey,
      icon: act.icon,
      tooltip: act.tooltip,
      active: act.active,
      size: 28,
      iconSize: 15,
      onPressed: act.onTap,
    );
  }
}

class _DesktopIconToolbarAction {
  const _DesktopIconToolbarAction({
    required this.id,
    required this.buttonKey,
    required this.menuItemKey,
    required this.icon,
    required this.tooltip,
    required this.menuLabel,
    required this.onTap,
    this.active = false,
    this.loading = false,
  });

  final String id;
  final Key buttonKey;
  final Key menuItemKey;
  final IconData icon;
  final String tooltip;
  final String menuLabel;
  final VoidCallback? onTap;
  final bool active;
  final bool loading;
}

class _NovelToolButton extends StatelessWidget {
  const _NovelToolButton({
    required this.buttonKey,
    required this.icon,
    required this.label,
    required this.onTap,
    this.accent = false,
  });

  final Key buttonKey;
  final IconData icon;
  final String label;
  final VoidCallback? onTap;
  final bool accent;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final fg = accent ? tokens.inkPrimary : tokens.inkSecondary;
    return InkWell(
      key: buttonKey,
      onTap: onTap,
      borderRadius: BorderRadius.circular(YggRadii.md),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 2),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Icon(icon, size: 17.5, color: fg),
            const SizedBox(height: 2),
            Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                fontSize: 10.5,
                color: fg,
                fontWeight: accent ? FontWeight.w600 : FontWeight.w500,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// 与 `core/novel-format.mjs::stripAuthorComments` 同口径剥离 HTML 注释，
/// 仅用于阅读预览显示，不改动编辑态正文与磁盘原文。
String _stripAuthorCommentsForPreview(String body) {
  final normalized = body.replaceAll('\r\n', '\n');
  final stripped = normalized.replaceAll(RegExp(r'<!--[\s\S]*?-->'), '');
  return stripped
      .replaceAll(RegExp(r'[ \t]+\n'), '\n')
      .replaceAll(RegExp(r'\n{3,}'), '\n\n')
      .trim();
}

class _NovelMarkdownPreview extends StatelessWidget {
  const _NovelMarkdownPreview({super.key, required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final visible = _stripAuthorCommentsForPreview(text);
    if (visible.isEmpty) return const SizedBox.shrink();
    final lines = visible.split('\n');
    final widgets = <Widget>[];
    final paraBuf = <String>[];

    void flushPara() {
      if (paraBuf.isEmpty) return;
      widgets.add(
        Padding(
          padding: const EdgeInsets.only(bottom: YggSpacing.md),
          child: Text(
            paraBuf.join('\n'),
            style: tokens.reading.bodyStyle(tokens.inkPrimary),
          ),
        ),
      );
      paraBuf.clear();
    }

    for (final line in lines) {
      final t = line.trim();
      if (t.isEmpty) {
        flushPara();
      } else if (t.startsWith('## ') || t.startsWith('### ')) {
        flushPara();
        final heading = t.replaceFirst(RegExp(r'^#{2,3}\s+'), '');
        widgets.add(
          Padding(
            padding: const EdgeInsets.only(
              top: YggSpacing.sm,
              bottom: YggSpacing.sm,
            ),
            child: Text(
              heading,
              style: Theme.of(
                context,
              ).textTheme.titleMedium?.copyWith(color: tokens.inkPrimary),
            ),
          ),
        );
      } else if (t.startsWith('> ')) {
        flushPara();
        widgets.add(
          Container(
            margin: const EdgeInsets.only(bottom: YggSpacing.md),
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
            decoration: BoxDecoration(
              color: tokens.surfaceSubtle,
              borderRadius: BorderRadius.circular(YggRadii.sm),
              border: Border(
                left: BorderSide(color: tokens.borderStrong, width: 3),
              ),
            ),
            child: Text(
              t.substring(2).trim(),
              style: tokens.reading.bodyStyle(tokens.inkSecondary),
            ),
          ),
        );
      } else if (t == '---' || t == '***') {
        flushPara();
        widgets.add(
          Padding(
            padding: const EdgeInsets.symmetric(vertical: YggSpacing.md),
            child: Divider(color: tokens.borderSubtle),
          ),
        );
      } else {
        paraBuf.add(line);
      }
    }
    flushPara();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: widgets,
    );
  }
}

class _SingleTextInputDialog extends StatefulWidget {
  const _SingleTextInputDialog({
    required this.title,
    required this.label,
    required this.confirmLabel,
    this.hint,
    this.initialValue = '',
    this.fieldKey,
    this.confirmKey,
  });

  final String title;
  final String label;
  final String confirmLabel;
  final String? hint;
  final String initialValue;
  final Key? fieldKey;
  final Key? confirmKey;

  @override
  State<_SingleTextInputDialog> createState() => _SingleTextInputDialogState();
}

class _SingleTextInputDialogState extends State<_SingleTextInputDialog> {
  late final TextEditingController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = TextEditingController(text: widget.initialValue);
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    return AlertDialog(
      title: Text(widget.title),
      content: TextField(
        key: widget.fieldKey,
        controller: _ctrl,
        autofocus: true,
        decoration: InputDecoration(
          labelText: widget.label,
          hintText: widget.hint,
          border: const OutlineInputBorder(),
        ),
      ),
      actions: <Widget>[
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: Text(l10n.commonCancel),
        ),
        FilledButton(
          key: widget.confirmKey,
          onPressed: () => Navigator.of(context).pop(_ctrl.text.trim()),
          child: Text(widget.confirmLabel),
        ),
      ],
    );
  }
}

class _BranchDialogResult {
  const _BranchDialogResult({
    required this.title,
    required this.premise,
    required this.baseTime,
    required this.worldlineId,
    required this.excludedEvents,
    required this.textNorms,
    required this.stylePreset,
  });

  final String title;
  final String premise;
  final String baseTime;
  final String? worldlineId;
  final Set<String> excludedEvents;
  final String textNorms;
  final String stylePreset;
}

class _BranchEditorDialog extends StatefulWidget {
  const _BranchEditorDialog({
    this.existing,
    this.graph,
    required this.gateway,
    required this.appDataDir,
    required this.worldId,
    this.initialNormsOverview,
    this.initialSettings,
    this.pickStPresetFile,
    this.onOverviewChanged,
  });

  final NovelWhatIfBranchModel? existing;
  final WorldGraphModel? graph;
  final YggEngineGateway gateway;
  final String appDataDir;
  final String worldId;
  final NormsOverviewModel? initialNormsOverview;
  final AppSettings? initialSettings;
  final Future<StPresetPickedFile?> Function()? pickStPresetFile;
  final ValueChanged<NormsOverviewModel>? onOverviewChanged;

  @override
  State<_BranchEditorDialog> createState() => _BranchEditorDialogState();
}

class _BranchEditorDialogState extends State<_BranchEditorDialog> {
  late final TextEditingController _titleCtrl;
  late final TextEditingController _premiseCtrl;
  late final TextEditingController _timeCtrl;
  String? _worldlineId;
  late final Set<String> _excludedEvents;
  late String _textNorms;
  late String _stylePreset;
  NormsOverviewModel? _normsOverview;

  @override
  void initState() {
    super.initState();
    _titleCtrl = TextEditingController(text: widget.existing?.title ?? '');
    _premiseCtrl = TextEditingController(text: widget.existing?.premise ?? '');
    _timeCtrl = TextEditingController(
      text: widget.existing?.baseAnchorTime ?? widget.graph?.currentTime ?? '',
    );
    _worldlineId = widget.existing?.baseWorldlineId ?? widget.graph?.worldline;
    _excludedEvents = <String>{
      for (final e
          in (widget.existing?.historyChoices ?? const <String, String>{})
              .entries)
        if (e.value == NovelWhatIfBranchModel.excludedEventValue) e.key,
    };
    _textNorms = widget.existing?.textNorms ?? kNormsFollowProject;
    _stylePreset = widget.existing?.stylePreset ?? kNormsFollowProject;
    _normsOverview = widget.initialNormsOverview;
  }

  @override
  void dispose() {
    _titleCtrl.dispose();
    _premiseCtrl.dispose();
    _timeCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final events = widget.graph?.events ?? const <WorldEventNode>[];
    final worldlines = widget.graph?.worldlines ?? const <WorldlineItem>[];

    return AlertDialog(
      key: const Key('novel-branch-dialog'),
      title: Text(
        widget.existing == null
            ? l10n.novelDialogNewBranchTitle
            : l10n.novelDialogEditBranchTitle,
      ),
      content: SizedBox(
        width: 440,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              TextField(
                key: const Key('branch-title-field'),
                controller: _titleCtrl,
                decoration: InputDecoration(
                  labelText: l10n.novelDialogBranchTitleLabel,
                  hintText: l10n.novelDialogBranchTitleHint,
                  border: const OutlineInputBorder(),
                  isDense: true,
                ),
              ),
              const SizedBox(height: YggSpacing.sm + 4),
              TextField(
                key: const Key('branch-premise-field'),
                controller: _premiseCtrl,
                maxLines: 3,
                decoration: InputDecoration(
                  labelText: l10n.novelDialogBranchPremiseLabel,
                  hintText: l10n.novelDialogBranchPremiseHint,
                  border: const OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: YggSpacing.sm + 4),
              TextField(
                controller: _timeCtrl,
                decoration: InputDecoration(
                  labelText: l10n.novelDialogBranchBaseTimeLabel,
                  border: const OutlineInputBorder(),
                  isDense: true,
                ),
              ),
              if (worldlines.isNotEmpty) ...<Widget>[
                const SizedBox(height: YggSpacing.sm + 4),
                KeyedSubtree(
                  key: ValueKey<String>(
                    'branch-worldline-${worldlines.any((w) => w.id == _worldlineId) ? _worldlineId : ''}',
                  ),
                  child: DropdownButtonFormField<String?>(
                    initialValue: worldlines.any((w) => w.id == _worldlineId)
                        ? _worldlineId
                        : null,
                    isExpanded: true,
                    decoration: InputDecoration(
                      labelText: l10n.novelAnchorFieldWorldline,
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                    items: <DropdownMenuItem<String?>>[
                      DropdownMenuItem<String?>(
                        value: null,
                        child: Text(l10n.stateLabelWorldlineDefault),
                      ),
                      for (final wl in worldlines)
                        DropdownMenuItem<String?>(
                          value: wl.id,
                          child: Text(wl.name),
                        ),
                    ],
                    onChanged: (String? v) => setState(() => _worldlineId = v),
                  ),
                ),
              ],
              if (events.isNotEmpty) ...<Widget>[
                const SizedBox(height: YggSpacing.md),
                Text(
                  l10n.novelDialogBranchExcludeEventsLabel,
                  style: Theme.of(context).textTheme.labelMedium,
                ),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: <Widget>[
                    for (final ev in events.take(10))
                      FilterChip(
                        label: Text(ev.title),
                        selected: _excludedEvents.contains(ev.id),
                        onSelected: (bool sel) {
                          setState(() {
                            if (sel) {
                              _excludedEvents.add(ev.id);
                            } else {
                              _excludedEvents.remove(ev.id);
                            }
                          });
                        },
                      ),
                  ],
                ),
              ],
              const SizedBox(height: YggSpacing.md),
              _NovelNormsSelectors(
                keyPrefix: 'branch',
                textNorms: _textNorms,
                stylePreset: _stylePreset,
                overview: _normsOverview,
                onTextNormsChanged: (String v) => setState(() => _textNorms = v),
                onStylePresetChanged: (String v) =>
                    setState(() => _stylePreset = v),
                onImportStPreset: () async {
                  final imported = await pickAndOpenStPresetImport(
                    context,
                    gateway: widget.gateway,
                    appDataDir: widget.appDataDir,
                    worldId: widget.worldId,
                    initialOverview: _normsOverview,
                    initialSettings: widget.initialSettings,
                    overridePicker: widget.pickStPresetFile,
                    asDialog: true,
                  );
                  if (!mounted || imported == null) return;
                  setState(() => _normsOverview = imported);
                  widget.onOverviewChanged?.call(imported);
                },
                onManagePresets: () async {
                  await showDialog<NormsOverviewModel?>(
                    context: context,
                    builder: (_) => NormsPresetEditorDialog(
                      gateway: widget.gateway,
                      appDataDir: widget.appDataDir,
                      worldId: widget.worldId,
                      initialOverview: _normsOverview,
                      initialSettings: widget.initialSettings,
                      pickStPresetFile: widget.pickStPresetFile,
                      onOverviewChanged: (NormsOverviewModel next) {
                        if (mounted) setState(() => _normsOverview = next);
                        widget.onOverviewChanged?.call(next);
                      },
                    ),
                  );
                },
              ),
            ],
          ),
        ),
      ),
      actions: <Widget>[
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: Text(l10n.commonCancel),
        ),
        FilledButton(
          key: const Key('branch-save-button'),
          onPressed: () => Navigator.of(context).pop(
            _BranchDialogResult(
              title: _titleCtrl.text.trim(),
              premise: _premiseCtrl.text.trim(),
              baseTime: _timeCtrl.text.trim(),
              worldlineId: _worldlineId,
              excludedEvents: Set<String>.from(_excludedEvents),
              textNorms: _textNorms,
              stylePreset: _stylePreset,
            ),
          ),
          child: Text(l10n.commonSave),
        ),
      ],
    );
  }
}

String _novelFollowTextNormsLabel(
  AppLocalizations l10n,
  NormsOverviewModel? overview,
  Locale locale,
) {
  if (overview == null) return l10n.normsBindingFollow;
  final raw = overview.config.textNorms;
  final current = raw == kNormsOff
      ? l10n.normsBindingOff
      : (raw == kNormsBuiltin
            ? l10n.normsBindingBuiltin
            : localizedPresetLabel(overview, kNormsCategoryText, raw, locale));
  return l10n.normsBindingFollowWithCurrent(current);
}

String _novelFollowStylePresetLabel(
  AppLocalizations l10n,
  NormsOverviewModel? overview,
  Locale locale,
) {
  if (overview == null) return l10n.normsBindingFollow;
  final raw = overview.config.stylePreset;
  final current = raw == kNormsStyleUnset
      ? l10n.normsBindingUnset
      : localizedPresetLabel(overview, kNormsCategoryStyle, raw, locale);
  return l10n.normsBindingFollowWithCurrent(current);
}

({String textLabel, String styleLabel}) _resolveNovelEffectiveNormsLabels(
  AppLocalizations l10n, {
  required Locale locale,
  required String bookTextNorms,
  required String bookStylePreset,
  String? branchTextNorms,
  String? branchStylePreset,
  required NormsOverviewModel? overview,
  Map<String, dynamic>? fallbackEffective,
}) {
  final chosenText =
      (branchTextNorms != null && branchTextNorms != kNormsFollowProject)
      ? branchTextNorms
      : bookTextNorms;
  final String resolvedText;
  if (chosenText == kNormsFollowProject) {
    resolvedText = overview != null
        ? overview.config.textNorms
        : (fallbackEffective?['textNorms']?['active']?.toString() ??
              l10n.normsBindingFollow);
  } else {
    resolvedText = chosenText;
  }
  final textLabel = resolvedText == kNormsOff
      ? l10n.normsBindingOff
      : (resolvedText == kNormsBuiltin
            ? l10n.normsBindingBuiltin
            : localizedPresetLabel(
                overview,
                kNormsCategoryText,
                resolvedText,
                locale,
              ));

  final chosenStyle =
      (branchStylePreset != null && branchStylePreset != kNormsFollowProject)
      ? branchStylePreset
      : bookStylePreset;
  final String resolvedStyle;
  if (chosenStyle == kNormsFollowProject) {
    resolvedStyle = overview != null
        ? overview.config.stylePreset
        : (fallbackEffective?['style']?['active']?.toString() ??
              l10n.normsBindingFollow);
  } else {
    resolvedStyle = chosenStyle;
  }
  final styleLabel = resolvedStyle == kNormsStyleUnset
      ? l10n.playPrefsStyleModeOff
      : localizedPresetLabel(
          overview,
          kNormsCategoryStyle,
          resolvedStyle,
          locale,
        );
  return (textLabel: textLabel, styleLabel: styleLabel);
}

class _NovelNormsSelectors extends StatelessWidget {
  const _NovelNormsSelectors({
    required this.keyPrefix,
    required this.textNorms,
    required this.stylePreset,
    required this.overview,
    required this.onTextNormsChanged,
    required this.onStylePresetChanged,
    required this.onManagePresets,
    this.onImportStPreset,
  });

  final String keyPrefix;
  final String textNorms;
  final String stylePreset;
  final NormsOverviewModel? overview;
  final ValueChanged<String> onTextNormsChanged;
  final ValueChanged<String> onStylePresetChanged;
  final VoidCallback onManagePresets;
  final VoidCallback? onImportStPreset;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    final textOptions = <String>[
      kNormsFollowProject,
      kNormsOff,
      kNormsBuiltin,
      for (final p in overview?.textNormsPresets ?? const <NormPresetModel>[])
        if (!p.isBuiltin) p.name,
    ];
    final textMissing =
        overview != null &&
        !textOptions.contains(textNorms) &&
        !const <String>{
          kNormsFollowProject,
          kNormsOff,
          kNormsBuiltin,
        }.contains(textNorms);
    if (!textOptions.contains(textNorms)) textOptions.add(textNorms);

    final styleOptions = <String>[
      kNormsFollowProject,
      kNormsStyleUnset,
      for (final p in overview?.stylePresets ?? const <NormPresetModel>[])
        p.name,
    ];
    final styleMissing =
        overview != null &&
        !styleOptions.contains(stylePreset) &&
        !const <String>{kNormsFollowProject, kNormsStyleUnset}.contains(
          stylePreset,
        );
    if (!styleOptions.contains(stylePreset)) styleOptions.add(stylePreset);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            Expanded(
              child: Text(
                l10n.normsManageTitle,
                style: Theme.of(context).textTheme.labelMedium?.copyWith(
                  color: tokens.inkSecondary,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            Wrap(
              spacing: 4,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: <Widget>[
                if (onImportStPreset != null)
                  TextButton.icon(
                    key: Key('$keyPrefix-import-st-btn'),
                    onPressed: onImportStPreset,
                    icon: const Icon(YggIcons.importFile, size: 14),
                    label: Text(l10n.normsImportStAction),
                  ),
                TextButton.icon(
                  key: Key('$keyPrefix-manage-presets-btn'),
                  onPressed: onManagePresets,
                  icon: const Icon(YggIcons.norms, size: 14),
                  label: Text(l10n.normsManageAction),
                ),
              ],
            ),
          ],
        ),
        KeyedSubtree(
          key: ValueKey<String>('$keyPrefix-text-$textNorms'),
          child: DropdownButtonFormField<String>(
            key: Key('$keyPrefix-text-norms-dropdown'),
            initialValue: textNorms,
            isExpanded: true,
            decoration: InputDecoration(
              labelText: l10n.novelNormsTextLabel,
              border: const OutlineInputBorder(),
              isDense: true,
            ),
            items: <DropdownMenuItem<String>>[
              for (final val in textOptions)
                DropdownMenuItem<String>(
                  value: val,
                  child: Row(
                    children: <Widget>[
                      Expanded(
                        child: Text(
                          val == kNormsFollowProject
                              ? _novelFollowTextNormsLabel(
                                  l10n,
                                  overview,
                                  Localizations.localeOf(context),
                                )
                              : (val == kNormsOff
                                    ? l10n.normsBindingOff
                                    : (val == kNormsBuiltin
                                          ? l10n.normsBindingBuiltin
                                          : localizedPresetLabel(
                                              overview,
                                              kNormsCategoryText,
                                              val,
                                              Localizations.localeOf(context),
                                            ))),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      if (val == textNorms && textMissing)
                        YggPill(
                          label: l10n.normsMissingPresetBadge,
                          foreground: tokens.semanticWarning,
                          background: tokens.semanticWarningSoft,
                          compact: true,
                        ),
                    ],
                  ),
                ),
            ],
            onChanged: (String? next) {
              if (next != null) onTextNormsChanged(next);
            },
          ),
        ),
        const SizedBox(height: YggSpacing.sm + 4),
        KeyedSubtree(
          key: ValueKey<String>('$keyPrefix-style-$stylePreset'),
          child: DropdownButtonFormField<String>(
            key: Key('$keyPrefix-style-preset-dropdown'),
            initialValue: stylePreset,
            isExpanded: true,
            decoration: InputDecoration(
              labelText: l10n.novelNormsStyleLabel,
              border: const OutlineInputBorder(),
              isDense: true,
            ),
            items: <DropdownMenuItem<String>>[
              for (final val in styleOptions)
                DropdownMenuItem<String>(
                  value: val,
                  child: Row(
                    children: <Widget>[
                      Expanded(
                        child: Text(
                          val == kNormsFollowProject
                              ? _novelFollowStylePresetLabel(
                                  l10n,
                                  overview,
                                  Localizations.localeOf(context),
                                )
                              : (val == kNormsStyleUnset
                                    ? l10n.playPrefsStyleModeOff
                                    : localizedPresetLabel(
                                        overview,
                                        kNormsCategoryStyle,
                                        val,
                                        Localizations.localeOf(context),
                                      )),
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      if (val == stylePreset && styleMissing)
                        YggPill(
                          label: l10n.normsMissingPresetBadge,
                          foreground: tokens.semanticWarning,
                          background: tokens.semanticWarningSoft,
                          compact: true,
                        ),
                    ],
                  ),
                ),
            ],
            onChanged: (String? next) {
              if (next != null) onStylePresetChanged(next);
            },
          ),
        ),
      ],
    );
  }
}

enum _NovelPrefsSubView { form, managePresets, importSt }

class _NovelPreferencesSheet extends StatefulWidget {
  const _NovelPreferencesSheet({
    required this.workspace,
    this.activeBranch,
    required this.gateway,
    required this.appDataDir,
    required this.worldId,
    this.initialNormsOverview,
    this.initialSettings,
    this.pickStPresetFile,
    required this.asDialog,
    required this.onWorkspaceUpdated,
    this.onOverviewChanged,
  });

  final NovelWorkspaceModel workspace;
  final NovelWhatIfBranchModel? activeBranch;
  final YggEngineGateway gateway;
  final String appDataDir;
  final String worldId;
  final NormsOverviewModel? initialNormsOverview;
  final AppSettings? initialSettings;
  final Future<StPresetPickedFile?> Function()? pickStPresetFile;
  final bool asDialog;
  final ValueChanged<NovelWorkspaceModel> onWorkspaceUpdated;
  final ValueChanged<NormsOverviewModel>? onOverviewChanged;

  @override
  State<_NovelPreferencesSheet> createState() => _NovelPreferencesSheetState();
}

class _NovelPreferencesSheetState extends State<_NovelPreferencesSheet> {
  late final TextEditingController _defaultStyleCtrl;
  late String _bookTextNorms;
  late String _bookStylePreset;
  late String _branchTextNorms;
  late String _branchStylePreset;
  NormsOverviewModel? _normsOverview;
  bool _saving = false;
  String? _error;
  _NovelPrefsSubView _subView = _NovelPrefsSubView.form;
  String _manageCategory = kNormsCategoryText;
  bool _manageShowsImport = false;
  StPresetPickedFile? _pendingImportFile;

  @override
  void initState() {
    super.initState();
    _defaultStyleCtrl = TextEditingController(
      text: widget.workspace.defaultStyle,
    );
    _bookTextNorms = widget.workspace.textNorms;
    _bookStylePreset = widget.workspace.stylePreset;
    _branchTextNorms = widget.activeBranch?.textNorms ?? kNormsFollowProject;
    _branchStylePreset =
        widget.activeBranch?.stylePreset ?? kNormsFollowProject;
    _normsOverview = widget.initialNormsOverview;
  }

  @override
  void dispose() {
    _defaultStyleCtrl.dispose();
    super.dispose();
  }

  Future<void> _refreshOverview() async {
    try {
      final raw = await widget.gateway.normsLoadOverview(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
      );
      if (!mounted) return;
      final parsed = NormsOverviewModel.parse(raw);
      setState(() => _normsOverview = parsed);
      widget.onOverviewChanged?.call(parsed);
    } catch (_) {
      // Keep last known overview.
    }
  }

  void _openPresetManager(String initialCategory) {
    setState(() {
      _manageCategory = initialCategory;
      _manageShowsImport = false;
      _subView = _NovelPrefsSubView.managePresets;
    });
  }

  Future<void> _startImportStPreset(AppLocalizations l10n) async {
    final picked = await pickStPresetJsonFile(
      overridePicker: widget.pickStPresetFile,
      dialogTitle: l10n.normsImportStAction,
    );
    if (!mounted || picked == null) return;
    setState(() {
      _pendingImportFile = picked;
      _subView = _NovelPrefsSubView.importSt;
    });
  }

  void _returnToForm({NormsOverviewModel? imported}) {
    if (!mounted) return;
    setState(() {
      if (imported != null) _normsOverview = imported;
      _manageShowsImport = false;
      _pendingImportFile = null;
      _subView = _NovelPrefsSubView.form;
    });
    if (imported != null) {
      widget.onOverviewChanged?.call(imported);
    }
    unawaited(_refreshOverview());
  }

  Future<void> _confirmAndSave() async {
    final l10n = AppLocalizations.of(context)!;
    final ws = widget.workspace;
    final activeBranch = widget.activeBranch;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      var raw = await widget.gateway.novelUpdateBookMeta(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        bookTitle: ws.bookTitle,
        authorNote: ws.authorNote,
        defaultStyle: _defaultStyleCtrl.text.trim(),
      );
      var parsedWs = NovelWorkspaceModel.parse(raw);
      if (_bookTextNorms != ws.textNorms ||
          _bookStylePreset != ws.stylePreset) {
        try {
          raw = await widget.gateway.novelUpdateNormsBinding(
            appDataDir: widget.appDataDir,
            worldId: widget.worldId,
            textNorms: _bookTextNorms,
            stylePreset: _bookStylePreset,
          );
          parsedWs = NovelWorkspaceModel.parse(raw);
        } catch (err) {
          if (!mounted) return;
          widget.onWorkspaceUpdated(parsedWs);
          setState(() {
            _saving = false;
            _error = l10n.novelNormsSaveFailed(err.toString());
          });
          return;
        }
      }
      if (activeBranch != null &&
          (_branchTextNorms != activeBranch.textNorms ||
              _branchStylePreset != activeBranch.stylePreset)) {
        try {
          raw = await widget.gateway.novelUpdateNormsBinding(
            appDataDir: widget.appDataDir,
            worldId: widget.worldId,
            branchId: activeBranch.id,
            textNorms: _branchTextNorms,
            stylePreset: _branchStylePreset,
          );
          parsedWs = NovelWorkspaceModel.parse(raw);
        } catch (err) {
          if (!mounted) return;
          widget.onWorkspaceUpdated(parsedWs);
          setState(() {
            _saving = false;
            _error = l10n.novelNormsSaveFailed(err.toString());
          });
          return;
        }
      }
      if (!mounted) return;
      widget.onWorkspaceUpdated(parsedWs);
      Navigator.of(context).pop();
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = err.toString();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final activeBranch = widget.activeBranch;
    final effective = _resolveNovelEffectiveNormsLabels(
      l10n,
      locale: Localizations.localeOf(context),
      bookTextNorms: _bookTextNorms,
      bookStylePreset: _bookStylePreset,
      branchTextNorms: activeBranch != null ? _branchTextNorms : null,
      branchStylePreset: activeBranch != null ? _branchStylePreset : null,
      overview: _normsOverview,
      fallbackEffective:
          activeBranch?.effectiveNorms ?? widget.workspace.effectiveNorms,
    );

    final body = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            Icon(YggIcons.playPrefs, size: 18, color: tokens.inkPrimary),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                l10n.novelPrefsSheetTitle,
                style: Theme.of(context).textTheme.titleMedium?.copyWith(
                  color: tokens.inkPrimary,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            YggChromeIconButton(
              key: const Key('novel-prefs-close-btn'),
              icon: YggIcons.close,
              tooltip: l10n.commonCancel,
              onPressed: () => Navigator.of(context).pop(),
            ),
          ],
        ),
        if (_error != null) ...<Widget>[
          const SizedBox(height: 8),
          Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: tokens.semanticError.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(YggRadii.sm),
            ),
            child: Text(
              _error!,
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: tokens.semanticError),
            ),
          ),
        ],
        const SizedBox(height: 8),
        Divider(height: 1, color: tokens.borderSubtle),
        const SizedBox(height: 10),
        Flexible(
          child: SingleChildScrollView(
            padding: const EdgeInsets.only(top: 4),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                _NovelNormsSelectors(
                  keyPrefix: 'novel-prefs-book',
                  textNorms: _bookTextNorms,
                  stylePreset: _bookStylePreset,
                  overview: _normsOverview,
                  onTextNormsChanged: (String v) =>
                      setState(() => _bookTextNorms = v),
                  onStylePresetChanged: (String v) =>
                      setState(() => _bookStylePreset = v),
                  onImportStPreset: () =>
                      unawaited(_startImportStPreset(l10n)),
                  onManagePresets: () => _openPresetManager(kNormsCategoryText),
                ),
                const SizedBox(height: YggSpacing.sm + 4),
                TextField(
                  key: const Key('novel-prefs-default-style-field'),
                  controller: _defaultStyleCtrl,
                  decoration: InputDecoration(
                    labelText: l10n.novelDialogDefaultStyleLabel,
                    border: const OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
                if (activeBranch != null) ...<Widget>[
                  const SizedBox(height: YggSpacing.md),
                  Divider(height: 1, color: tokens.borderSubtle),
                  const SizedBox(height: YggSpacing.md),
                  Text(
                    l10n.novelPrefsStorylineTitle(activeBranch.title),
                    style: Theme.of(context).textTheme.labelLarge?.copyWith(
                      color: tokens.inkPrimary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: YggSpacing.sm),
                  _NovelNormsSelectors(
                    keyPrefix: 'novel-prefs-branch',
                    textNorms: _branchTextNorms,
                    stylePreset: _branchStylePreset,
                    overview: _normsOverview,
                    onTextNormsChanged: (String v) =>
                        setState(() => _branchTextNorms = v),
                    onStylePresetChanged: (String v) =>
                        setState(() => _branchStylePreset = v),
                    onImportStPreset: () =>
                        unawaited(_startImportStPreset(l10n)),
                    onManagePresets: () =>
                        _openPresetManager(kNormsCategoryText),
                  ),
                ],
                const SizedBox(height: YggSpacing.sm + 4),
                Text(
                  l10n.novelNormsEffectiveSummary(
                    effective.textLabel,
                    effective.styleLabel,
                  ),
                  key: const Key('novel-prefs-effective-summary'),
                  style: Theme.of(
                    context,
                  ).textTheme.labelSmall?.copyWith(color: tokens.inkTertiary),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Row(
          mainAxisAlignment: MainAxisAlignment.end,
          children: <Widget>[
            TextButton(
              key: const Key('novel-prefs-cancel-btn'),
              onPressed: _saving ? null : () => Navigator.of(context).pop(),
              child: Text(l10n.commonCancel),
            ),
            const SizedBox(width: 8),
            FilledButton.icon(
              key: const Key('novel-prefs-save-btn'),
              onPressed: _saving ? null : _confirmAndSave,
              icon: const Icon(YggIcons.check, size: 15),
              label: Text(l10n.commonConfirm),
            ),
          ],
        ),
      ],
    );

    final settings = widget.initialSettings ?? YggSettingsScope.maybeOf(context);
    final Widget activeChild;
    final double maxWidth;
    final double maxHeight;
    switch (_subView) {
      case _NovelPrefsSubView.form:
        activeChild = body;
        maxWidth = 500;
        maxHeight = 680;
      case _NovelPrefsSubView.managePresets:
        activeChild = NormsPresetEditorDialog(
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
          initialCategory: _manageCategory,
          initialOverview: _normsOverview,
          initialSettings: settings,
          pickStPresetFile: widget.pickStPresetFile,
          embedded: true,
          onImportViewChanged: (bool importing) {
            if (!mounted || _manageShowsImport == importing) return;
            setState(() => _manageShowsImport = importing);
          },
          onOverviewChanged: (NormsOverviewModel next) {
            if (mounted) setState(() => _normsOverview = next);
            widget.onOverviewChanged?.call(next);
          },
          onClose: _returnToForm,
        );
        maxWidth = _manageShowsImport ? 740 : 620;
        maxHeight = _manageShowsImport ? 780 : 720;
      case _NovelPrefsSubView.importSt:
        activeChild = StPresetImportDialog(
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
          initialOverview: _normsOverview,
          initialSettings: settings,
          initialPickedFile: _pendingImportFile,
          pickStPresetFile: widget.pickStPresetFile,
          embedded: true,
          onClose: _returnToForm,
          onSaved: (NormsOverviewModel imported) =>
              _returnToForm(imported: imported),
        );
        maxWidth = 740;
        maxHeight = 780;
    }

    if (widget.asDialog) {
      return Dialog(
        key: const Key('novel-prefs-sheet'),
        backgroundColor: tokens.canvas,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(YggRadii.lg),
          side: BorderSide(color: tokens.borderSubtle),
        ),
        child: ConstrainedBox(
          constraints: BoxConstraints(maxWidth: maxWidth, maxHeight: maxHeight),
          child: Padding(
            padding: const EdgeInsets.all(YggSpacing.lg),
            child: activeChild,
          ),
        ),
      );
    }

    return SafeArea(
      child: Container(
        key: const Key('novel-prefs-sheet'),
        constraints: BoxConstraints(
          maxHeight: MediaQuery.sizeOf(context).height * 0.9,
        ),
        padding: EdgeInsets.fromLTRB(
          YggSpacing.md,
          YggSpacing.md,
          YggSpacing.md,
          YggSpacing.md + MediaQuery.viewInsetsOf(context).bottom,
        ),
        decoration: BoxDecoration(
          color: tokens.canvas,
          borderRadius: const BorderRadius.vertical(
            top: Radius.circular(YggRadii.lg),
          ),
          border: Border(top: BorderSide(color: tokens.borderSubtle)),
        ),
        child: activeChild,
      ),
    );
  }
}

class _BookMetaResult {
  const _BookMetaResult({
    required this.bookTitle,
    required this.authorNote,
    required this.defaultStyle,
    required this.textNorms,
    required this.stylePreset,
  });

  final String bookTitle;
  final String authorNote;
  final String defaultStyle;
  final String textNorms;
  final String stylePreset;
}

class _BookMetaDialog extends StatefulWidget {
  const _BookMetaDialog({
    required this.bookTitle,
    required this.authorNote,
    required this.defaultStyle,
    required this.textNorms,
    required this.stylePreset,
    this.effectiveNorms,
    required this.gateway,
    required this.appDataDir,
    required this.worldId,
    this.initialNormsOverview,
    this.initialSettings,
    this.pickStPresetFile,
    this.onOverviewChanged,
  });

  final String bookTitle;
  final String authorNote;
  final String defaultStyle;
  final String textNorms;
  final String stylePreset;
  final Map<String, dynamic>? effectiveNorms;
  final YggEngineGateway gateway;
  final String appDataDir;
  final String worldId;
  final NormsOverviewModel? initialNormsOverview;
  final AppSettings? initialSettings;
  final Future<StPresetPickedFile?> Function()? pickStPresetFile;
  final ValueChanged<NormsOverviewModel>? onOverviewChanged;

  @override
  State<_BookMetaDialog> createState() => _BookMetaDialogState();
}

class _BookMetaDialogState extends State<_BookMetaDialog> {
  late final TextEditingController _titleCtrl;
  late final TextEditingController _noteCtrl;
  late final TextEditingController _styleCtrl;
  late String _textNorms;
  late String _stylePreset;
  NormsOverviewModel? _normsOverview;

  @override
  void initState() {
    super.initState();
    _titleCtrl = TextEditingController(text: widget.bookTitle);
    _noteCtrl = TextEditingController(text: widget.authorNote);
    _styleCtrl = TextEditingController(text: widget.defaultStyle);
    _textNorms = widget.textNorms;
    _stylePreset = widget.stylePreset;
    _normsOverview = widget.initialNormsOverview;
  }

  @override
  void dispose() {
    _titleCtrl.dispose();
    _noteCtrl.dispose();
    _styleCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final effective = _resolveNovelEffectiveNormsLabels(
      l10n,
      locale: Localizations.localeOf(context),
      bookTextNorms: _textNorms,
      bookStylePreset: _stylePreset,
      overview: _normsOverview,
      fallbackEffective: widget.effectiveNorms,
    );
    return AlertDialog(
      key: const Key('novel-book-meta-dialog'),
      title: Text(l10n.novelDialogBookMetaTitle),
      content: SizedBox(
        width: 440,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              TextField(
                controller: _titleCtrl,
                decoration: InputDecoration(
                  labelText: l10n.novelDialogBookTitleLabel,
                  border: const OutlineInputBorder(),
                  isDense: true,
                ),
              ),
              const SizedBox(height: YggSpacing.sm + 4),
              _NovelNormsSelectors(
                keyPrefix: 'book-meta',
                textNorms: _textNorms,
                stylePreset: _stylePreset,
                overview: _normsOverview,
                onTextNormsChanged: (String v) => setState(() => _textNorms = v),
                onStylePresetChanged: (String v) =>
                    setState(() => _stylePreset = v),
                onImportStPreset: () async {
                  final imported = await pickAndOpenStPresetImport(
                    context,
                    gateway: widget.gateway,
                    appDataDir: widget.appDataDir,
                    worldId: widget.worldId,
                    initialOverview: _normsOverview,
                    initialSettings: widget.initialSettings,
                    overridePicker: widget.pickStPresetFile,
                    asDialog: true,
                  );
                  if (!mounted || imported == null) return;
                  setState(() => _normsOverview = imported);
                  widget.onOverviewChanged?.call(imported);
                },
                onManagePresets: () async {
                  await showDialog<NormsOverviewModel?>(
                    context: context,
                    builder: (_) => NormsPresetEditorDialog(
                      gateway: widget.gateway,
                      appDataDir: widget.appDataDir,
                      worldId: widget.worldId,
                      initialOverview: _normsOverview,
                      initialSettings: widget.initialSettings,
                      pickStPresetFile: widget.pickStPresetFile,
                      onOverviewChanged: (NormsOverviewModel next) {
                        if (mounted) setState(() => _normsOverview = next);
                        widget.onOverviewChanged?.call(next);
                      },
                    ),
                  );
                },
              ),
              const SizedBox(height: 6),
              Text(
                l10n.novelNormsEffectiveSummary(
                  effective.textLabel,
                  effective.styleLabel,
                ),
                style: Theme.of(
                  context,
                ).textTheme.labelSmall?.copyWith(color: tokens.inkTertiary),
              ),
              const SizedBox(height: YggSpacing.sm + 4),
              TextField(
                controller: _styleCtrl,
                decoration: InputDecoration(
                  labelText: l10n.novelDialogDefaultStyleLabel,
                  border: const OutlineInputBorder(),
                  isDense: true,
                ),
              ),
              const SizedBox(height: YggSpacing.sm + 4),
              TextField(
                controller: _noteCtrl,
                maxLines: 3,
                decoration: InputDecoration(
                  labelText: l10n.novelDialogAuthorNoteLabel,
                  border: const OutlineInputBorder(),
                ),
              ),
            ],
          ),
        ),
      ),
      actions: <Widget>[
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: Text(l10n.commonCancel),
        ),
        FilledButton(
          key: const Key('book-meta-save-button'),
          onPressed: () => Navigator.of(context).pop(
            _BookMetaResult(
              bookTitle: _titleCtrl.text.trim(),
              authorNote: _noteCtrl.text.trim(),
              defaultStyle: _styleCtrl.text.trim(),
              textNorms: _textNorms,
              stylePreset: _stylePreset,
            ),
          ),
          child: Text(l10n.commonSave),
        ),
      ],
    );
  }
}
