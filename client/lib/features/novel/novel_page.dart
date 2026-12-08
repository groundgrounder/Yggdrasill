import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/novel_models.dart';
import '../../models/play_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';
import '../../utils/filename_utils.dart';
import '../settings/settings_page.dart';
import 'novel_adapt_dialog.dart';
import 'novel_anchor_sheet.dart';
import 'novel_consistency_sheet.dart';
import 'novel_drawer.dart';
import 'novel_export_dialog.dart';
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

/// 嵌入桌面 IDE 时，由唯一一层顶栏直接托管写作动作（编辑/预览切换、导出成书）的轻量控制器。
class NovelPageController {
  VoidCallback? _togglePreview;
  Future<void> Function()? _openExportDialog;

  void togglePreview() => _togglePreview?.call();
  void openExportDialog() => _openExportDialog?.call();

  void _attach({
    required VoidCallback togglePreview,
    required Future<void> Function() openExportDialog,
  }) {
    _togglePreview = togglePreview;
    _openExportDialog = openExportDialog;
  }

  void _detach() {
    _togglePreview = null;
    _openExportDialog = null;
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

  @override
  State<NovelPage> createState() => _NovelPageState();
}

class _NovelPageState extends State<NovelPage> {
  final GlobalKey<ScaffoldState> _scaffoldKey = GlobalKey<ScaffoldState>();
  final TextEditingController _titleCtrl = TextEditingController();
  final TextEditingController _bodyCtrl = TextEditingController();

  late AppSettings _settings;
  NovelWorkspaceModel? _workspace;
  WorldGraphModel? _graph;
  bool _loading = true;
  String? _error;

  String? _activeChapterId;
  bool _previewMode = false;
  bool _isSaving = false;
  bool _suppressAutoSave = false;
  Timer? _saveDebounce;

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
  void didUpdateWidget(covariant NovelPage oldWidget) {
    super.didUpdateWidget(oldWidget);
    _settings = widget.settings;
    if (oldWidget.controller != widget.controller) {
      oldWidget.controller?._detach();
      _attachController(widget.controller);
    }
  }

  @override
  void dispose() {
    widget.controller?._detach();
    _saveDebounce?.cancel();
    _streamSub?.cancel();
    _titleCtrl.dispose();
    _bodyCtrl.dispose();
    super.dispose();
  }

  void _attachController(NovelPageController? ctrl) {
    ctrl?._attach(
      togglePreview: () {
        if (!mounted || _activeChapter == null) return;
        setState(() => _previewMode = !_previewMode);
        _emitHeaderState();
      },
      openExportDialog: _openExportDialog,
    );
  }

  void _emitHeaderState() {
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

  bool get _isPrimaryModelConfigured =>
      _settings.primaryModel.baseUrl.trim().isNotEmpty &&
      _settings.primaryModel.model.trim().isNotEmpty;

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
    _suppressAutoSave = false;
  }

  Future<void> _loadAll() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final wsRaw = await widget.gateway.novelLoadWorkspace(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
      );
      final ws = NovelWorkspaceModel.parse(wsRaw);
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
      _syncEditorsFromWorkspace(ws);
      _emitHeaderState();
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _error = err.toString();
        _loading = false;
      });
    }
  }

  void _onEditorChanged() {
    if (_suppressAutoSave || _activeChapterId == null) return;
    _saveDebounce?.cancel();
    setState(() => _isSaving = true);
    _emitHeaderState();
    _saveDebounce = Timer(const Duration(milliseconds: 550), _flushSave);
  }

  Future<void> _flushSave() async {
    final cid = _activeChapterId;
    if (cid == null || _workspace == null) return;
    _saveDebounce?.cancel();
    try {
      final raw = await widget.gateway.novelSaveChapter(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        chapterId: cid,
        title: _titleCtrl.text.trim().isEmpty ? null : _titleCtrl.text.trim(),
        content: _bodyCtrl.text,
      );
      if (!mounted) return;
      setState(() {
        _workspace = NovelWorkspaceModel.parse(raw);
        _isSaving = false;
      });
      _emitHeaderState();
    } catch (_) {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  Future<void> _selectChapter(String chapterId) async {
    if (chapterId == _activeChapterId) {
      _closeDrawerIfOpen();
      return;
    }
    await _flushSave();
    try {
      final raw = await widget.gateway.novelReadChapter(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        chapterId: chapterId,
      );
      final map = jsonDecode(raw) as Map<String, dynamic>;
      final content = (map['content'] ?? '').toString();
      if (!mounted) return;
      _suppressAutoSave = true;
      setState(() {
        _activeChapterId = chapterId;
        _streamingDraft = '';
        _titleCtrl.text = _workspace?.chapterById(chapterId)?.title ?? '';
        _bodyCtrl.text = content;
      });
      _suppressAutoSave = false;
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
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => SettingsPage(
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
        ),
      ),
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

    await _flushSave();
    try {
      final raw = await widget.gateway.novelCreateChapter(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        branchId: branchId,
        title: title,
        anchorJson: '{}',
        initialContent: '',
      );
      final ws = NovelWorkspaceModel.parse(raw);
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
      final ws = NovelWorkspaceModel.parse(raw);
      if (!mounted) return;
      setState(() => _workspace = ws);
      if (chapter.id == _activeChapterId) {
        _suppressAutoSave = true;
        _titleCtrl.text = nextTitle;
        _suppressAutoSave = false;
      }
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
      setState(() => _workspace = NovelWorkspaceModel.parse(raw));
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
      setState(() => _workspace = NovelWorkspaceModel.parse(raw));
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
    if (ok != true) return;
    try {
      final raw = await widget.gateway.novelDeleteChapter(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        chapterId: chapter.id,
      );
      final ws = NovelWorkspaceModel.parse(raw);
      if (!mounted) return;
      setState(() => _workspace = ws);
      _syncEditorsFromWorkspace(ws);
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  Future<void> _openBranchDialog({NovelWhatIfBranchModel? existing}) async {
    final result = await showDialog<_BranchDialogResult>(
      context: context,
      builder: (_) => _BranchEditorDialog(existing: existing, graph: _graph),
    );
    if (result == null || result.title.isEmpty) return;

    final choicesMap = <String, String>{
      for (final evId in result.excludedEvents)
        evId: NovelWhatIfBranchModel.excludedEventValue,
    };

    try {
      final raw = existing == null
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
              premise: result.premise,
              historyChoicesJson: jsonEncode(choicesMap),
            );
      if (!mounted) return;
      setState(() => _workspace = NovelWorkspaceModel.parse(raw));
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
    if (ok != true) return;
    try {
      final raw = await widget.gateway.novelDeleteBranch(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        branchId: branch.id,
      );
      final ws = NovelWorkspaceModel.parse(raw);
      if (!mounted) return;
      setState(() => _workspace = ws);
      _syncEditorsFromWorkspace(ws);
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  Future<void> _openBookMetaDialog() async {
    final ws = _workspace;
    if (ws == null) return;
    final res = await showDialog<_BookMetaResult>(
      context: context,
      builder: (_) => _BookMetaDialog(
        bookTitle: ws.bookTitle,
        authorNote: ws.authorNote,
        defaultStyle: ws.defaultStyle,
      ),
    );
    if (res == null) return;
    try {
      final raw = await widget.gateway.novelUpdateBookMeta(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        bookTitle: res.bookTitle,
        authorNote: res.authorNote,
        defaultStyle: res.defaultStyle,
      );
      if (!mounted) return;
      setState(() => _workspace = NovelWorkspaceModel.parse(raw));
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  Future<void> _openAnchorSheet() async {
    final chapter = _activeChapter;
    if (chapter == null) return;
    final l10n = AppLocalizations.of(context)!;
    final updated = await showModalBottomSheet<NovelAnchorModel>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) =>
          NovelAnchorSheet(initialAnchor: chapter.anchor, graph: _graph),
    );
    if (updated == null) return;
    await _flushSave();
    try {
      final raw = await widget.gateway.novelSaveChapter(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        chapterId: chapter.id,
        anchorJson: jsonEncode(updated.toJson()),
      );
      if (!mounted) return;
      setState(() => _workspace = NovelWorkspaceModel.parse(raw));
      _showSnack(l10n.novelAnchorSavedToast);
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  Future<void> _startPovContinuation() async {
    final chapter = _activeChapter;
    if (chapter == null || _isStreaming) return;
    if (!_isPrimaryModelConfigured) {
      setState(() => _showModelPrompt = true);
      return;
    }

    await _flushSave();
    if (!mounted) return;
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
      final ctx = NovelPovContextModel.parse(ctxRaw);
      if (!mounted) return;
      setState(() => _streamingExcludedCount = ctx.excludedFutureEventCount);

      final model = _settings.primaryModel;
      final reqId = 'novel-pov-${DateTime.now().microsecondsSinceEpoch}';
      _activeRequestId = reqId;
      final req = LlmStreamRequest(
        requestId: reqId,
        endpointUrl: model.baseUrl.trim(),
        apiKey: model.apiKey.trim(),
        model: model.model.trim(),
        messages: ctx.messages,
        temperature: model.temperature ?? 0.8,
        maxTokens: model.maxTokens ?? 1536,
        responseMode: LlmResponseMode.text,
        extraHeaders: const <(String, String)>[],
      );

      final buf = StringBuffer();
      final completer = Completer<void>();
      _streamSub = widget.gateway.llmStreamChat(req).listen(
        (LlmStreamEvent ev) {
          if (ev.kind == LlmStreamEventKind.delta) {
            buf.write(ev.delta);
            if (mounted) setState(() => _streamingDraft = buf.toString());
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
      if (!mounted) return;
      setState(() {
        _isStreaming = false;
        _activeRequestId = null;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _isStreaming = false;
        _activeRequestId = null;
      });
      _showSnack(err.toString());
    }
  }

  Future<void> _stopStreaming() async {
    final reqId = _activeRequestId;
    if (reqId != null) {
      await widget.gateway.llmCancelStream(reqId);
    }
    await _streamSub?.cancel();
    if (mounted) {
      setState(() {
        _isStreaming = false;
        _activeRequestId = null;
      });
    }
  }

  void _acceptStreamingDraft() {
    final l10n = AppLocalizations.of(context)!;
    final draft = _streamingDraft.trim();
    if (draft.isEmpty) return;
    final current = _bodyCtrl.text.trimRight();
    final merged = current.isEmpty ? draft : '$current\n\n$draft';
    _bodyCtrl.text = merged;
    _bodyCtrl.selection = TextSelection.collapsed(offset: merged.length);
    setState(() => _streamingDraft = '');
    _flushSave();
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
      await showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        backgroundColor: Colors.transparent,
        builder: (_) => NovelConsistencySheet(
          gateway: widget.gateway,
          settings: _settings,
          report: report,
          onOpenSettings: () {
            Navigator.of(context).pop();
            _openSettings();
          },
        ),
      );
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
      await showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        backgroundColor: Colors.transparent,
        builder: (_) => NovelWorldRefSheet(povContext: ctx),
      );
    } catch (err) {
      _showSnack(err.toString());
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
        onOpenSettings: _openSettings,
      ),
    );
    if (updatedWs != null && mounted) {
      setState(() => _workspace = updatedWs);
      _syncEditorsFromWorkspace(updatedWs);
      final title = updatedWs.chapterById(updatedWs.activeChapterId)?.title ?? '';
      _showSnack(l10n.novelAdaptCreatedToast(title));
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
    try {
      final res = await widget.gateway.novelExportBook(
        appDataDir: widget.appDataDir,
        worldId: widget.worldId,
        format: choice.format,
        scope: choice.scope,
        outputPath: stagePath,
      );
      final bytes = await File(stagePath).readAsBytes();
      final mime = choice.format == 'epub'
          ? 'application/epub+zip'
          : (choice.format == 'md' ? 'text/markdown' : 'text/plain');
      final savedUri = await FilePicker.saveFile(
        fileName: fileName,
        bytes: bytes,
        mimeType: mime,
      );
      if (!mounted) return;
      final dest = savedUri?.toString() ?? res.outputPath;
      _showSnack(
        l10n.novelExportSuccess(
          res.chapterCount,
          (res.bytes.toDouble() / 1024).toStringAsFixed(1),
          dest,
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
      SnackBar(
        content: Text(message),
        duration: const Duration(seconds: 2),
      ),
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
        final isWide = constraints.maxWidth >= 820;

        return Scaffold(
          key: _scaffoldKey,
          backgroundColor: tokens.canvas,
          drawer: (!isWide && ws != null)
              ? Drawer(width: 304, child: _buildDrawerContent())
              : null,
          appBar: widget.embeddedInIde
              ? null
              : AppBar(
                  titleSpacing: 0,
                  leading: (!isWide && ws != null)
                      ? IconButton(
                          key: const Key('novel-open-drawer-button'),
                          tooltip: l10n.novelDrawerTooltip,
                          onPressed: () =>
                              _scaffoldKey.currentState?.openDrawer(),
                          icon: const Icon(YggIcons.bookOpen, size: 19),
                        )
                      : null,
                  title: Row(
                    children: <Widget>[
                      Expanded(
                        child: Text(
                          ws?.bookTitle ?? l10n.novelTitleFallback,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                      ),
                      if (widget.modeSwitcher != null) ...<Widget>[
                        const SizedBox(width: YggSpacing.xs),
                        widget.modeSwitcher!,
                      ],
                    ],
                  ),
                  actions: <Widget>[
                    if (activeChapter != null)
                      IconButton(
                        key: const Key('novel-toggle-preview-button'),
                        tooltip: _previewMode
                            ? l10n.novelModeEdit
                            : l10n.novelModePreview,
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
                    if (Navigator.of(context).canPop())
                      IconButton(
                        key: const Key('novel-back-to-library-button'),
                        tooltip: l10n.libraryTitle,
                        onPressed: () => Navigator.of(context).maybePop(),
                        icon: const Icon(YggIcons.home, size: 18),
                      ),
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
              : Row(
                  children: <Widget>[
                    if (isWide && ws != null) ...<Widget>[
                      SizedBox(width: 268, child: _buildDrawerContent()),
                      VerticalDivider(width: 1, color: tokens.borderSubtle),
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
          bottomNavigationBar:
              (!_loading && _error == null && activeChapter != null)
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
                onTap: _isStreaming ? null : _startPovContinuation,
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
                buttonKey: const Key('novel-tool-world-ref'),
                icon: YggIcons.bookOpen,
                label: l10n.novelToolWorldRef,
                onTap: _openWorldRefSheet,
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
              Icon(
                YggIcons.novel,
                size: 38,
                color: tokens.inkSecondary,
              ),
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
                    icon: const Icon(Icons.add_rounded, size: 18),
                    label: Text(l10n.novelCreateFirstChapter),
                  ),
                  OutlinedButton.icon(
                    key: const Key('novel-empty-adapt-button'),
                    onPressed: _openPlayAdaptDialog,
                    icon: const Icon(Icons.auto_stories_outlined, size: 17),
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

  Widget _buildEditorBody(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    NovelChapterMetaModel chapter, {
    required bool paneWide,
  }) {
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
    final wordCount = _countWords(_bodyCtrl.text);

    return Column(
      children: <Widget>[
        // 锚点绑定与写作控制条（在自由分屏窗格中同时承载编辑/预览分段与导出按钮，窄窗格零溢出）
        Container(
          key: const Key('novel-anchor-bar'),
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(
            color: tokens.surfaceElevated,
            border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
          ),
          child: Row(
            children: <Widget>[
              if (widget.embeddedInIde && !paneWide && _workspace != null) ...<Widget>[
                YggChromeIconButton(
                  key: const Key('novel-open-drawer-button'),
                  tooltip: l10n.novelDrawerTooltip,
                  size: 26,
                  iconSize: 15,
                  onPressed: () => _scaffoldKey.currentState?.openDrawer(),
                  icon: YggIcons.bookOpen,
                ),
                const SizedBox(width: 6),
              ],
              Expanded(
                child: InkWell(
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
                        ),
                        const SizedBox(width: 6),
                        YggPill(
                          icon: YggIcons.clock,
                          label: timeLabel,
                          foreground: tokens.inkPrimary,
                          background: tokens.surfaceSubtle,
                        ),
                        const SizedBox(width: 6),
                        YggPill(
                          icon: YggIcons.preview,
                          label: povLabel,
                          foreground: tokens.inkPrimary,
                          background: tokens.surfaceSubtle,
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              const SizedBox(width: 6),
              if (widget.embeddedInIde) ...<Widget>[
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
                const SizedBox(width: 4),
                YggChromeIconButton(
                  key: const Key('ide-novel-export-btn'),
                  tooltip: l10n.ideNovelExportShort,
                  size: 26,
                  iconSize: 14.5,
                  onPressed: _openExportDialog,
                  icon: YggIcons.exportFile,
                ),
              ] else
                InkWell(
                  borderRadius: BorderRadius.circular(YggRadii.sm),
                  onTap: _openAnchorSheet,
                  child: Tooltip(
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
                ),
            ],
          ),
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
                      Text(
                        _isSaving
                            ? l10n.novelSaveStatusSaving
                            : l10n.novelSaveStatusSaved,
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          color: _isSaving
                              ? tokens.inkSecondary
                              : tokens.inkTertiary,
                        ),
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
                  // 正文区：编辑 / 阅读预览双切
                  if (_previewMode)
                    _NovelMarkdownPreview(
                      key: const Key('novel-reading-preview'),
                      text: _bodyCtrl.text,
                    )
                  else
                    TextField(
                      key: const Key('novel-body-editor'),
                      controller: _bodyCtrl,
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
                    Icon(
                      YggIcons.sparkles,
                      size: 16,
                      color: tokens.inkPrimary,
                    ),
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
                        icon: const Icon(Icons.add_task_rounded, size: 16),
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
        padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 4),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Icon(icon, size: 19, color: fg),
            const SizedBox(height: 2),
            Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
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

class _NovelMarkdownPreview extends StatelessWidget {
  const _NovelMarkdownPreview({super.key, required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    final lines = text.split('\n');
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
  });

  final String title;
  final String premise;
  final String baseTime;
  final String? worldlineId;
  final Set<String> excludedEvents;
}

class _BranchEditorDialog extends StatefulWidget {
  const _BranchEditorDialog({this.existing, this.graph});

  final NovelWhatIfBranchModel? existing;
  final WorldGraphModel? graph;

  @override
  State<_BranchEditorDialog> createState() => _BranchEditorDialogState();
}

class _BranchEditorDialogState extends State<_BranchEditorDialog> {
  late final TextEditingController _titleCtrl;
  late final TextEditingController _premiseCtrl;
  late final TextEditingController _timeCtrl;
  String? _worldlineId;
  late final Set<String> _excludedEvents;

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
      for (final e in (widget.existing?.historyChoices ??
              const <String, String>{})
          .entries)
        if (e.value == NovelWhatIfBranchModel.excludedEventValue) e.key,
    };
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
                DropdownButtonFormField<String?>(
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
            ),
          ),
          child: Text(l10n.commonSave),
        ),
      ],
    );
  }
}

class _BookMetaResult {
  const _BookMetaResult({
    required this.bookTitle,
    required this.authorNote,
    required this.defaultStyle,
  });

  final String bookTitle;
  final String authorNote;
  final String defaultStyle;
}

class _BookMetaDialog extends StatefulWidget {
  const _BookMetaDialog({
    required this.bookTitle,
    required this.authorNote,
    required this.defaultStyle,
  });

  final String bookTitle;
  final String authorNote;
  final String defaultStyle;

  @override
  State<_BookMetaDialog> createState() => _BookMetaDialogState();
}

class _BookMetaDialogState extends State<_BookMetaDialog> {
  late final TextEditingController _titleCtrl;
  late final TextEditingController _noteCtrl;
  late final TextEditingController _styleCtrl;

  @override
  void initState() {
    super.initState();
    _titleCtrl = TextEditingController(text: widget.bookTitle);
    _noteCtrl = TextEditingController(text: widget.authorNote);
    _styleCtrl = TextEditingController(text: widget.defaultStyle);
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
    return AlertDialog(
      title: Text(l10n.novelDialogBookMetaTitle),
      content: SizedBox(
        width: 420,
        child: Column(
          mainAxisSize: MainAxisSize.min,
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
      actions: <Widget>[
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: Text(l10n.commonCancel),
        ),
        FilledButton(
          onPressed: () => Navigator.of(context).pop(
            _BookMetaResult(
              bookTitle: _titleCtrl.text.trim(),
              authorNote: _noteCtrl.text.trim(),
              defaultStyle: _styleCtrl.text.trim(),
            ),
          ),
          child: Text(l10n.commonSave),
        ),
      ],
    );
  }
}
