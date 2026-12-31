import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app.dart';
import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/ide_models.dart';
import '../../models/ide_visual_models.dart';
import '../../models/norms_models.dart';
import '../../models/play_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../utils/export_file_helper.dart';
import '../../utils/filename_utils.dart';
import '../../widgets/desktop_title_bar.dart';
import '../../widgets/ygg_particle_tree.dart';
import '../agent/agent_assistant_panel.dart';
import '../norms/norms_preset_editor_dialog.dart';
import '../norms/st_preset_import_dialog.dart';
import '../novel/novel_page.dart';
import '../play/canonize_dialog.dart';
import '../play/play_page.dart';
import '../settings/settings_page.dart';
import '../workbench/workbench_pane_tree.dart';
import '../workbench/workbench_pane_view.dart';
import '../workbench/workbench_rail_and_drawer.dart';
import '../workbench/workbench_status_bar.dart';
import 'card_import_conflict_dialog.dart';
import 'ide_bottom_panel.dart';
import 'ide_command_palette.dart';
import 'ide_diff_viewer.dart';
import 'ide_entity_form.dart';
import 'ide_explorer.dart';
import 'ide_terminal_dock.dart';
import 'ide_yaml_editor.dart';
import 'visuals/ide_visuals_hub.dart';

enum IdeEditorViewMode { yaml, form, diff }

/// 在系统文件管理器中打开指定目录（仅桌面端调用）。返回 null 表示成功，否则返回错误细节。
Future<String?> revealFolderInOs(String dirPath) async {
  final clean = dirPath.trim();
  if (clean.isEmpty) return dirPath;
  final dir = Directory(clean);
  if (!dir.existsSync()) {
    return clean;
  }
  try {
    final ProcessResult result;
    if (Platform.isMacOS) {
      result = await Process.run('open', <String>[clean]);
    } else if (Platform.isWindows) {
      result = await Process.run('explorer', <String>[clean]);
    } else if (Platform.isLinux) {
      result = await Process.run('xdg-open', <String>[clean]);
    } else {
      return clean;
    }
    if (result.exitCode != 0) {
      final stderr = result.stderr.toString().trim();
      return stderr.isNotEmpty ? stderr : 'exit ${result.exitCode}';
    }
    return null;
  } catch (err) {
    return err.toString();
  }
}

/// 单个打开的 YAML / 文本文件缓冲状态（跨窗格移动或切签保活）。
class _IdeFileBufferState {
  _IdeFileBufferState({
    required this.path,
    required this.diskContent,
    required Set<String> knownSymbolTokens,
  }) : controller = YggYamlTextController(
         text: diskContent,
         knownSymbolTokens: knownSymbolTokens,
       ),
       yamlActions = IdeYamlEditorActions();

  final String path;
  String diskContent;
  final YggYamlTextController controller;
  final IdeYamlEditorActions yamlActions;
  IdeEditorViewMode viewMode = IdeEditorViewMode.yaml;
  IdeEntityFormModel? formModel;
  bool externalChanged = false;
  String? externalDiskPreview;
  int? highlightedLine;

  bool get isDirty => controller.text != diskContent;

  void dispose() {
    controller.dispose();
  }
}

/// Yggdrasill 桌面主工作台（`YG-UI-01` 架构）：
/// - 42px 一体式无黑条顶栏（项目切换 + 居中 ⌘P 命令面板 + 左栏/底栏/主题/设置，零重复按钮）
/// - 56px 左侧语义主导航轨（`小说` / `游玩` / `世界` / `文件` / `工具`，统一线性图标 + 2 字短标签）
/// - 自由递归多窗格标签组（小说 / 游玩 / 6 大世界观可视化 / 文件全平权，支持任意水平/垂直拆分、拖拽移动与右键菜单）
/// - 24px 极静底部状态栏（诊断遥测、未保存数、当前窗格上下文与终端状态归一处）
/// - macOS 原生 `PlatformMenuBar` + 跨平台标准快捷键
class IdeShellPage extends StatefulWidget {
  const IdeShellPage({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.settings,
    required this.onSettingsUpdated,
    required this.themeMode,
    required this.onToggleTheme,
    this.initialRootPath,
    this.initialSandboxWorldId,
    this.availableWorlds = const <WorldMeta>[],
    this.initialSnapshot,
    this.initialInspection,
    this.initialLayout,
    this.initialTab,
    this.initialOpenFile,
    this.initialOpenFiles,
    this.initialOpenVisualTab,
    this.initialSidebarExpanded = true,
    this.initialSidebarSection = WorkbenchSidebarSection.files,
    this.initialBottomExpanded = false,
    this.initialAgentExpanded = false,
    this.initialAgentTurns,
    this.enableExternalPolling = true,
    this.onSendDiagnosticToTerminal,
    this.isMacOsOverride,
    this.onRevealFolderOverride,
    this.onPickImportSourcesOverride,
    this.onPickStPresetOverride,
    this.onPickCardOverride,
    this.onPickNewWorkOverride,
    this.initialVisuals,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final AppSettings settings;
  final ValueChanged<AppSettings> onSettingsUpdated;
  final ThemeMode themeMode;
  final VoidCallback onToggleTheme;
  final String? initialRootPath;
  final String? initialSandboxWorldId;
  final List<WorldMeta> availableWorlds;
  @visibleForTesting
  final IdeWorkspaceSnapshot? initialSnapshot;
  @visibleForTesting
  final IdeInspectionResult? initialInspection;
  @visibleForTesting
  final WorkbenchLayoutState? initialLayout;
  final WorkbenchTab? initialTab;
  @visibleForTesting
  final String? initialOpenFile;
  @visibleForTesting
  final List<String>? initialOpenFiles;
  @visibleForTesting
  final IdeVisualTab? initialOpenVisualTab;
  @visibleForTesting
  final bool initialSidebarExpanded;
  @visibleForTesting
  final WorkbenchSidebarSection initialSidebarSection;
  @visibleForTesting
  final bool initialBottomExpanded;
  @visibleForTesting
  final bool initialAgentExpanded;
  @visibleForTesting
  final List<AgentChatTurn>? initialAgentTurns;
  @visibleForTesting
  final bool enableExternalPolling;
  @visibleForTesting
  final ValueChanged<IdeDiagnostic>? onSendDiagnosticToTerminal;
  @visibleForTesting
  final bool? isMacOsOverride;
  @visibleForTesting
  final ValueChanged<String>? onRevealFolderOverride;
  @visibleForTesting
  final Future<List<String>> Function()? onPickImportSourcesOverride;
  @visibleForTesting
  final Future<StPresetPickedFile?> Function()? onPickStPresetOverride;
  @visibleForTesting
  final Future<String?> Function()? onPickCardOverride;
  @visibleForTesting
  final Future<String?> Function()? onPickNewWorkOverride;
  @visibleForTesting
  final IdeWorldVisualsModel? initialVisuals;

  @override
  State<IdeShellPage> createState() => _IdeShellPageState();
}

class _IdeShellPageState extends State<IdeShellPage> {
  late AppSettings _settings;
  String? _activeRootPath;
  String? _activeSandboxWorldId;
  List<WorldMeta> _availableWorlds = <WorldMeta>[];

  IdeWorkspaceSnapshot? _snapshot;
  IdeInspectionResult _inspection = IdeInspectionResult.empty();
  Map<String, String> _allFiles = <String, String>{};
  Map<String, String> _fingerprints = <String, String>{};
  List<IdeFileNode> _nodes = const <IdeFileNode>[];

  // 自由多窗格布局树 + 文件缓冲池 + 按窗格独立的编辑器滚动控制器
  late WorkbenchLayoutState _layout;
  final Map<String, _IdeFileBufferState> _fileBuffers =
      <String, _IdeFileBufferState>{};
  final Map<String, ScrollController> _paneFileScrolls =
      <String, ScrollController>{};

  bool _loading = true;
  bool _inspecting = false;
  String? _loadError;

  // 左侧抽屉与底部面板折叠/尺寸
  late bool _sidebarExpanded;
  late WorkbenchSidebarSection _sidebarSection;
  double _sidebarWidth = 248;
  late bool _bottomExpanded;
  double _bottomHeight = 220;
  IdeBottomTab _bottomTab = IdeBottomTab.diagnostics;

  // 右侧可收折内置 AI 助手面板
  late bool _agentExpanded;
  double _agentWidth = 360;
  final AgentAssistantController _agentController = AgentAssistantController();

  // 可视化数据缓存
  IdeWorldVisualsModel? _visuals;
  bool _visualsLoading = false;
  String? _visualsError;
  int _basemapAssetRevision = 0;

  // 底部多终端会话池
  final List<IdeTerminalSession> _terminalSessions = <IdeTerminalSession>[];
  String? _activeTerminalId;
  int _terminalSeq = 0;

  // 嵌入式游玩/写作共享的世界会话状态
  String? _embeddedWorldId;
  bool _preparingLocalWorld = false;
  String? _localWorldError;
  int _playReloadGeneration = 0;
  int _writeReloadGeneration = 0;
  PlayHeaderState _playHeaderState = const PlayHeaderState();
  NovelHeaderState _novelHeaderState = const NovelHeaderState();
  final NovelPageController _novelController = NovelPageController();
  final PlayPageController _playController = PlayPageController();

  // 编辑器偏好与批量规范工具状态
  bool _softWrap = true;
  IdeToolRunResult? _lastToolRun;
  IdeBatchDiffItem? _activeToolDiff;
  int _revealSourcesRevision = 0;

  Timer? _inspectDebounce;
  Timer? _pollTimer;
  bool _pollInFlight = false;

  int _workspaceEpoch = 0;
  int _inspectReqSeq = 0;
  int _visualsReqSeq = 0;
  int _embeddedWorldReqSeq = 0;

  bool get _isLocalProject =>
      _activeSandboxWorldId == null || _activeSandboxWorldId!.isEmpty;

  bool get _isTerminalFocused =>
      _terminalSessions.any((s) => s.focusNode.hasFocus);

  @override
  void initState() {
    super.initState();
    _settings = widget.settings;
    _activeRootPath = widget.initialRootPath;
    _activeSandboxWorldId = widget.initialSandboxWorldId;
    _availableWorlds = List<WorldMeta>.from(widget.availableWorlds);
    _sidebarExpanded = widget.initialSidebarExpanded;
    _sidebarSection = widget.initialSidebarSection;
    _bottomExpanded = widget.initialBottomExpanded;
    _agentExpanded = widget.initialAgentExpanded;
    _visuals = widget.initialVisuals;
    _embeddedWorldId = widget.initialSandboxWorldId;
    _layout = widget.initialLayout ?? WorkbenchLayoutState.initial();
    _novelController.addListener(_onEmbeddedControllerChanged);
    _playController.addListener(_onEmbeddedControllerChanged);

    if (_availableWorlds.isEmpty) {
      _loadAvailableWorldsQuietly();
    }

    if (widget.initialSnapshot != null) {
      _applyLoadedSnapshot(widget.initialSnapshot!);
      if (widget.initialInspection != null) {
        _inspection = widget.initialInspection!;
        _syncSymbolTokensToBuffers();
      } else {
        _runInspect();
      }
      _loading = false;
      _bootstrapInitialTabs();
      _startExternalPollingIfNeeded();
      _postWorkspaceReadyHooks();
    } else {
      _loadWorkspace();
    }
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
  void didUpdateWidget(covariant IdeShellPage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.settings != widget.settings) {
      _settings = widget.settings;
    }
  }

  void _handleSettingsUpdated(AppSettings next) {
    setState(() => _settings = next);
    widget.onSettingsUpdated(next);
  }

  void _bootstrapInitialTabs() {
    // 已有显式 initialLayout 时，为其中的文件标签预创建缓冲
    if (widget.initialLayout != null) {
      for (final tab in _layout.allOpenTabs) {
        if (tab.kind == WorkbenchTabKind.file && tab.filePath != null) {
          _ensureFileBuffer(tab.filePath!);
        }
      }
      return;
    }

    if (widget.initialOpenFiles != null) {
      for (final path in widget.initialOpenFiles!) {
        if (_allFiles.containsKey(path)) {
          _openFileTab(path);
        }
      }
    }
    if (widget.initialOpenFile != null &&
        _allFiles.containsKey(widget.initialOpenFile)) {
      _openFileTab(widget.initialOpenFile!);
    }
    if (widget.initialOpenVisualTab != null) {
      _openVisualTab(widget.initialOpenVisualTab!);
    }
    if (widget.initialTab != null) {
      _openWorkbenchTab(widget.initialTab!);
    }
    if (_layout.allOpenTabs.isEmpty) {
      final fallback = _pickDefaultInitialFile();
      if (fallback != null) {
        _openFileTab(fallback);
      }
    }
  }

  Future<void> _loadAvailableWorldsQuietly() async {
    try {
      final worlds = await widget.gateway.storageListWorlds(widget.appDataDir);
      if (mounted) {
        setState(() => _availableWorlds = worlds);
      }
    } catch (err) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        final l10n = AppLocalizations.of(context);
        if (l10n != null) {
          _showSnack(l10n.ideToastOperationError(err.toString()));
        }
      });
    }
  }

  void _postWorkspaceReadyHooks() {
    final openTabs = _layout.allOpenTabs;
    if (openTabs.any((t) => t.kind == WorkbenchTabKind.visual) &&
        _visuals == null &&
        !_visualsLoading) {
      _loadWorldVisuals();
    }
    if (openTabs.any(
      (t) =>
          t.kind == WorkbenchTabKind.play || t.kind == WorkbenchTabKind.novel,
    )) {
      _ensureEmbeddedWorldSession(reload: false);
    }
  }

  void _onEmbeddedControllerChanged() {
    if (mounted) {
      setState(() {});
    }
  }

  @override
  void dispose() {
    _inspectDebounce?.cancel();
    _pollTimer?.cancel();
    _novelController.removeListener(_onEmbeddedControllerChanged);
    _playController.removeListener(_onEmbeddedControllerChanged);
    for (final buf in _fileBuffers.values) {
      buf.dispose();
    }
    _fileBuffers.clear();
    for (final sc in _paneFileScrolls.values) {
      sc.dispose();
    }
    _paneFileScrolls.clear();
    for (final session in _terminalSessions) {
      unawaited(session.close());
    }
    _terminalSessions.clear();
    _novelController.dispose();
    _playController.dispose();
    _agentController.dispose();
    super.dispose();
  }

  bool _isMacPlatform(BuildContext context) {
    if (widget.isMacOsOverride != null) return widget.isMacOsOverride!;
    return Theme.of(context).platform == TargetPlatform.macOS;
  }

  ScrollController _scrollFor(String paneId, String filePath) {
    final key = '$paneId::$filePath';
    return _paneFileScrolls.putIfAbsent(key, ScrollController.new);
  }

  List<_IdeFileBufferState> _dirtyBuffersClosedBy(
    WorkbenchLayoutState nextLayout,
  ) {
    final remaining = nextLayout.allOpenTabs
        .where((t) => t.kind == WorkbenchTabKind.file && t.filePath != null)
        .map((t) => t.filePath!)
        .toSet();
    return _fileBuffers.values
        .where((b) => b.isDirty && !remaining.contains(b.path))
        .toList();
  }

  Future<bool> _confirmDirtyBuffers(
    List<_IdeFileBufferState> dirtyBuffers,
  ) async {
    if (dirtyBuffers.isEmpty) return true;
    final l10n = AppLocalizations.of(context)!;
    final names = dirtyBuffers
        .map((b) => b.path.split('/').last)
        .take(3)
        .join('、');
    final display = dirtyBuffers.length > 3 ? '$names…' : names;
    final choice = await showDialog<String>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        key: const Key('ide-unsaved-confirm-dialog'),
        title: Text(l10n.ideUnsavedConfirmTitle),
        content: Text(l10n.ideUnsavedConfirmBody(display)),
        actions: <Widget>[
          TextButton(
            key: const Key('ide-unsaved-cancel-btn'),
            onPressed: () => Navigator.of(ctx).pop('cancel'),
            child: Text(l10n.commonCancel),
          ),
          TextButton(
            key: const Key('ide-unsaved-discard-btn'),
            onPressed: () => Navigator.of(ctx).pop('discard'),
            child: Text(l10n.ideUnsavedDiscardAction),
          ),
          FilledButton(
            key: const Key('ide-unsaved-save-btn'),
            onPressed: () => Navigator.of(ctx).pop('save'),
            child: Text(l10n.commonSave),
          ),
        ],
      ),
    );
    if (!mounted || choice == null || choice == 'cancel') return false;
    if (choice == 'save') {
      for (final buf in dirtyBuffers) {
        if (_fileBuffers[buf.path] != buf || !buf.isDirty) continue;
        final ok = await _saveBuffer(buf);
        if (!ok || !mounted) return false;
      }
    }
    return true;
  }

  Future<void> _handleBackToWelcome() async {
    final dirty = _fileBuffers.values.where((b) => b.isDirty).toList();
    if (dirty.isNotEmpty) {
      final ok = await _confirmDirtyBuffers(dirty);
      if (!ok || !mounted) return;
      // 放弃修改离开前清空脏标记，避免 PopScope 再次拦截 pop
      for (final b in dirty) {
        if (_fileBuffers[b.path] == b) {
          b.controller.text = b.diskContent;
        }
      }
    }
    if (mounted) {
      Navigator.of(context).pop();
    }
  }

  Future<void> _switchProject({
    String? localRootPath,
    String? sandboxWorldId,
  }) async {
    final dirty = _fileBuffers.values.where((b) => b.isDirty).toList();
    if (dirty.isNotEmpty) {
      final ok = await _confirmDirtyBuffers(dirty);
      if (!ok || !mounted) return;
    }

    _workspaceEpoch++;
    _inspectReqSeq++;
    _visualsReqSeq++;
    _embeddedWorldReqSeq++;
    _inspectDebounce?.cancel();
    _pollTimer?.cancel();
    _novelController.reset();
    _playController.reset();
    for (final buf in _fileBuffers.values) {
      buf.dispose();
    }
    _fileBuffers.clear();
    for (final sc in _paneFileScrolls.values) {
      sc.dispose();
    }
    _paneFileScrolls.clear();
    for (final session in _terminalSessions) {
      unawaited(session.close());
    }
    _terminalSessions.clear();

    setState(() {
      _activeRootPath = localRootPath;
      _activeSandboxWorldId = sandboxWorldId;
      _layout = WorkbenchLayoutState.initial();
      _activeTerminalId = null;
      _snapshot = null;
      _inspection = IdeInspectionResult.empty();
      _visuals = null;
      _visualsLoading = false;
      _visualsError = null;
      _lastToolRun = null;
      _activeToolDiff = null;
      _embeddedWorldId = sandboxWorldId;
      _preparingLocalWorld = false;
      _localWorldError = null;
      _playHeaderState = const PlayHeaderState();
      _novelHeaderState = const NovelHeaderState();
    });
    await _loadWorkspace();
  }

  Future<void> _pickAndSwitchLocalProject() async {
    final l10n = AppLocalizations.of(context)!;
    final pickedUri = await FilePicker.pickDirectory(
      dialogTitle: l10n.libraryOpenLocalDialogTitle,
    );
    if (pickedUri == null || !mounted) return;
    final dirPath = pickedUri.scheme == 'file'
        ? pickedUri.toFilePath()
        : pickedUri.toString();
    if (dirPath.trim().isEmpty) return;
    await _switchProject(localRootPath: dirPath.trim());
  }

  Future<void> _handleSaveSpatialFiles(Map<String, String> updatedFiles) async {
    if (updatedFiles.isEmpty) return;
    final snap = _snapshot;
    final epoch = _workspaceEpoch;
    if (snap != null) {
      final batchRaw = await widget.gateway.workspaceApplyBatch(
        rootPath: snap.rootPath,
        writesJson: jsonEncode(updatedFiles),
        deletesJson: '[]',
      );
      if (!mounted || epoch != _workspaceEpoch) return;
      final decoded = jsonDecode(batchRaw);
      if (decoded is Map && decoded['fingerprints'] is Map) {
        final nextFp = Map<String, String>.from(
          (decoded['fingerprints'] as Map).map(
            (dynamic k, dynamic v) => MapEntry(k.toString(), v.toString()),
          ),
        );
        if (nextFp.isNotEmpty) {
          _fingerprints = nextFp;
        }
      }
    }
    if (!mounted || epoch != _workspaceEpoch) return;
    final hadNewPaths = updatedFiles.keys.any(
      (String p) => !_allFiles.containsKey(p),
    );
    setState(() {
      for (final entry in updatedFiles.entries) {
        _allFiles[entry.key] = entry.value;
        final buf = _fileBuffers[entry.key];
        if (buf != null) {
          buf.diskContent = entry.value;
          buf.controller.text = entry.value;
          buf.externalChanged = false;
          buf.externalDiskPreview = null;
        }
      }
    });
    if (hadNewPaths && snap != null) {
      try {
        final String raw;
        if (!_isLocalProject &&
            _activeSandboxWorldId != null &&
            _activeSandboxWorldId!.isNotEmpty) {
          raw = await widget.gateway.workspaceOpenSandboxWorld(
            appDataDir: widget.appDataDir,
            worldId: _activeSandboxWorldId!,
          );
        } else {
          raw = await widget.gateway.workspaceOpenLocal(
            appDataDir: widget.appDataDir,
            rootPath: snap.rootPath,
          );
        }
        final next = IdeWorkspaceSnapshot.parse(raw);
        if (mounted && epoch == _workspaceEpoch && next.files.isNotEmpty) {
          setState(() {
            _applyLoadedSnapshot(next);
            for (final entry in updatedFiles.entries) {
              final buf = _fileBuffers[entry.key];
              if (buf != null) {
                buf.diskContent = next.files[entry.key] ?? entry.value;
                buf.controller.text = buf.diskContent;
                buf.externalChanged = false;
                buf.externalDiskPreview = null;
              }
            }
          });
        }
      } catch (err) {
        if (mounted && epoch == _workspaceEpoch) {
          final l10n = AppLocalizations.of(context)!;
          _showSnack(l10n.ideToastOperationError(err.toString()));
        }
      }
    }
    await _loadWorldVisuals();
    await _runInspect();
  }

  Future<bool> _handleSetNovelChapterLocation(String locationId) async {
    if (_novelController.isAttached) {
      return _novelController.setActiveChapterLocation(locationId);
    }
    final chapter = _novelController.activeChapter;
    final wid = _embeddedWorldId;
    if (chapter == null || wid == null || wid.isEmpty) return false;
    final trimmed = locationId.trim();
    if (trimmed.isEmpty) return false;
    final mergedAnchor = <String, dynamic>{
      ...chapter.anchor.toJson(),
      ..._novelController.anchorExtrasFor(chapter.id),
      'location': trimmed,
    };
    try {
      final raw = await widget.gateway.novelSaveChapter(
        appDataDir: widget.appDataDir,
        worldId: wid,
        chapterId: chapter.id,
        anchorJson: jsonEncode(mergedAnchor),
      );
      if (!mounted) return false;
      _novelController.applyExternalChapterLocationSave(
        rawWorkspaceJson: raw,
        chapterId: chapter.id,
        locationId: trimmed,
      );
      return true;
    } catch (err) {
      if (mounted) _showSnack(err.toString());
      return false;
    }
  }

  void _handlePlayTravelFromMap(String locationId, String commandText) {
    _openPlayTab();
    _playController.prefillInput(commandText, focus: true);
  }

  Future<void> _loadWorldVisuals() async {
    if (_allFiles.isEmpty) return;
    final epoch = _workspaceEpoch;
    final seq = ++_visualsReqSeq;
    setState(() {
      _visualsLoading = true;
      _visualsError = null;
    });
    try {
      final raw = await widget.gateway.ideBuildWorldVisuals(
        filesJson: jsonEncode(_effectiveFilesForInspect()),
        optionsJson: '{}',
      );
      final parsed = IdeWorldVisualsModel.parse(raw);
      if (!mounted || epoch != _workspaceEpoch || seq != _visualsReqSeq) return;
      setState(() {
        _visuals = parsed;
        _visualsLoading = false;
      });
    } catch (err) {
      if (!mounted || epoch != _workspaceEpoch || seq != _visualsReqSeq) return;
      setState(() {
        _visualsError = err.toString();
        _visualsLoading = false;
      });
    }
  }

  Future<void> _ensureEmbeddedWorldSession({required bool reload}) async {
    if (_activeSandboxWorldId != null && _activeSandboxWorldId!.isNotEmpty) {
      setState(() {
        _embeddedWorldId = _activeSandboxWorldId;
        _localWorldError = null;
        if (reload) {
          _playReloadGeneration++;
        }
      });
      return;
    }
    final snap = _snapshot;
    if (snap == null) return;
    if (!reload && _embeddedWorldId != null && _embeddedWorldId!.isNotEmpty) {
      return;
    }
    final epoch = _workspaceEpoch;
    final seq = ++_embeddedWorldReqSeq;
    setState(() {
      _preparingLocalWorld = true;
      _localWorldError = null;
    });
    try {
      final raw = await widget.gateway.workspacePrepareLocalPlaySession(
        appDataDir: widget.appDataDir,
        rootPath: snap.rootPath,
        reloadWorldbook: reload,
      );
      final map = jsonDecode(raw) as Map<String, dynamic>;
      final wid = (map['worldId'] ?? '').toString();
      final fileCount = (map['fileCount'] as num?)?.toInt() ?? 0;
      if (!mounted || epoch != _workspaceEpoch || seq != _embeddedWorldReqSeq) {
        return;
      }
      setState(() {
        _embeddedWorldId = wid;
        _preparingLocalWorld = false;
        if (reload) {
          _playReloadGeneration++;
          _writeReloadGeneration++;
        }
      });
      if (reload && mounted) {
        final l10n = AppLocalizations.of(context)!;
        _showSnack(l10n.idePlayReloadedToast(fileCount));
      }
    } catch (err) {
      if (!mounted || epoch != _workspaceEpoch || seq != _embeddedWorldReqSeq) {
        return;
      }
      setState(() {
        _localWorldError = err.toString();
        _preparingLocalWorld = false;
      });
    }
  }

  // --- 多窗格标签调度 ---

  void _openWorkbenchTab(WorkbenchTab tab, {String? targetPaneId}) {
    setState(() {
      _activeToolDiff = null;
      _layout = _layout.openTab(tab, targetPaneId: targetPaneId);
    });
    if (tab.kind == WorkbenchTabKind.visual &&
        _visuals == null &&
        !_visualsLoading) {
      _loadWorldVisuals();
    }
    if (tab.kind == WorkbenchTabKind.novel ||
        tab.kind == WorkbenchTabKind.play) {
      _ensureEmbeddedWorldSession(reload: false);
    }
  }

  void _openWorkbenchTabInSplit(
    WorkbenchTab tab, {
    required Axis axis,
    String? sourcePaneId,
  }) {
    setState(() {
      _activeToolDiff = null;
      _layout = _layout.openTabInSplit(
        tab,
        axis: axis,
        sourcePaneId: sourcePaneId,
      );
    });
    if (tab.kind == WorkbenchTabKind.visual &&
        _visuals == null &&
        !_visualsLoading) {
      _loadWorldVisuals();
    }
    if (tab.kind == WorkbenchTabKind.novel ||
        tab.kind == WorkbenchTabKind.play) {
      _ensureEmbeddedWorldSession(reload: false);
    }
  }

  void _openVisualTab(IdeVisualTab visualTab, {bool splitRight = false}) {
    final tab = WorkbenchTab.visual(visualTab);
    if (splitRight) {
      _openWorkbenchTabInSplit(tab, axis: Axis.horizontal);
    } else {
      _openWorkbenchTab(tab);
    }
  }

  void _openNovelTab({bool splitRight = false}) {
    final tab = WorkbenchTab.novel();
    if (splitRight) {
      _openWorkbenchTabInSplit(tab, axis: Axis.horizontal);
    } else {
      _openWorkbenchTab(tab);
    }
  }

  void _openPlayTab({bool splitRight = false}) {
    final tab = WorkbenchTab.play();
    if (splitRight) {
      _openWorkbenchTabInSplit(tab, axis: Axis.horizontal);
    } else {
      _openWorkbenchTab(tab);
    }
  }

  _IdeFileBufferState _ensureFileBuffer(String path, {String? initialContent}) {
    return _fileBuffers.putIfAbsent(
      path,
      () => _IdeFileBufferState(
        path: path,
        diskContent: initialContent ?? _allFiles[path] ?? '',
        knownSymbolTokens: _knownSymbolTokens,
      ),
    );
  }

  Future<void> _openFileTab(
    String path, {
    int? jumpToLine,
    IdeEditorViewMode? preferredViewMode,
    String? targetPaneId,
  }) async {
    if (YggIdeSchema.isMapDirPath(path) &&
        YggIdeSchema.isBasemapBitmapPath(path)) {
      if (mounted) {
        final l10n = AppLocalizations.of(context)!;
        _showSnack(l10n.ideExplorerBitmapMapNotice);
      }
      return;
    }
    final epoch = _workspaceEpoch;
    var content = _allFiles[path];
    if (content == null && _snapshot != null) {
      try {
        final raw = await widget.gateway.workspaceReadFile(
          rootPath: _snapshot!.rootPath,
          relPath: path,
        );
        if (!mounted || epoch != _workspaceEpoch) return;
        final map = jsonDecode(raw) as Map<String, dynamic>;
        content = (map['content'] ?? '').toString();
        _allFiles[path] = content;
      } catch (err) {
        _showSnack(err.toString());
        return;
      }
    }
    if (!mounted || epoch != _workspaceEpoch) return;
    final buf = _ensureFileBuffer(path, initialContent: content ?? '');
    if (jumpToLine != null) {
      buf.highlightedLine = jumpToLine;
      buf.viewMode = IdeEditorViewMode.yaml;
    } else if (preferredViewMode != null) {
      final isPlainTextOnly =
          path.toLowerCase().endsWith('.md') ||
          YggIdeSchema.isSvgPath(path) ||
          YggIdeSchema.isSourceMaterialPath(path);
      buf.viewMode =
          isPlainTextOnly && preferredViewMode == IdeEditorViewMode.form
          ? IdeEditorViewMode.yaml
          : preferredViewMode;
    }
    setState(() {
      _activeToolDiff = null;
      _layout = _layout.openTab(
        WorkbenchTab.file(path),
        targetPaneId: targetPaneId,
      );
    });
    if (buf.viewMode == IdeEditorViewMode.form) {
      await _loadFormForBuffer(buf);
    }
  }

  Future<void> _closeTabInPane(String paneId, String tabId) async {
    final previewNext = _layout.closeTab(paneId, tabId);
    final dirty = _dirtyBuffersClosedBy(previewNext);
    if (dirty.isNotEmpty) {
      final ok = await _confirmDirtyBuffers(dirty);
      if (!ok || !mounted) return;
    }
    setState(() {
      _layout = _layout.closeTab(paneId, tabId);
      _pruneUnusedFileBuffers();
    });
  }

  Future<void> _closeOtherTabsInPane(String paneId, String keepTabId) async {
    final previewNext = _layout.closeOtherTabs(paneId, keepTabId);
    final dirty = _dirtyBuffersClosedBy(previewNext);
    if (dirty.isNotEmpty) {
      final ok = await _confirmDirtyBuffers(dirty);
      if (!ok || !mounted) return;
    }
    setState(() {
      _layout = _layout.closeOtherTabs(paneId, keepTabId);
      _pruneUnusedFileBuffers();
    });
  }

  Future<void> _closePane(String paneId) async {
    final previewNext = _layout.closePane(paneId);
    final dirty = _dirtyBuffersClosedBy(previewNext);
    if (dirty.isNotEmpty) {
      final ok = await _confirmDirtyBuffers(dirty);
      if (!ok || !mounted) return;
    }
    setState(() {
      _layout = _layout.closePane(paneId);
      _pruneUnusedFileBuffers();
    });
  }

  void _pruneUnusedFileBuffers() {
    final openFilePaths = <String>{};
    final openPaneFileKeys = <String>{};
    for (final pane in _layout.leaves) {
      for (final tab in pane.tabs) {
        if (tab.kind == WorkbenchTabKind.file && tab.filePath != null) {
          final filePath = tab.filePath!;
          openFilePaths.add(filePath);
          openPaneFileKeys.add('${pane.paneId}::$filePath');
        }
      }
    }
    final stale = _fileBuffers.keys
        .where((p) => !openFilePaths.contains(p))
        .toList();
    for (final p in stale) {
      _fileBuffers.remove(p)?.dispose();
    }
    final staleScrollKeys = _paneFileScrolls.keys
        .where((k) => !openPaneFileKeys.contains(k))
        .toList();
    for (final k in staleScrollKeys) {
      _paneFileScrolls.remove(k)?.dispose();
    }
  }

  _IdeFileBufferState? get _activeFileBuffer {
    final tab = _layout.activeTab;
    if (tab == null ||
        tab.kind != WorkbenchTabKind.file ||
        tab.filePath == null) {
      return null;
    }
    return _fileBuffers[tab.filePath!];
  }

  // --- 终端与底部面板 ---

  Future<IdeTerminalSession> _spawnTerminalSession({
    bool focusDock = true,
  }) async {
    _terminalSeq++;
    final seq = _terminalSeq;
    final id = 'ide-term-$seq';
    final cwd = _snapshot?.rootPath ?? Directory.current.path;
    final session = IdeTerminalSession(
      id: id,
      index: seq,
      cwd: cwd,
      gateway: widget.gateway,
      onStateChanged: () {
        if (mounted) setState(() {});
      },
    );
    setState(() {
      _terminalSessions.add(session);
      _activeTerminalId = session.id;
      if (focusDock) {
        _bottomExpanded = true;
        _bottomTab = IdeBottomTab.terminal;
      }
    });
    await session.start();
    return session;
  }

  Future<void> _closeTerminalSession(String sessionId) async {
    final idx = _terminalSessions.indexWhere((s) => s.id == sessionId);
    if (idx < 0) return;
    final removed = _terminalSessions.removeAt(idx);
    if (_activeTerminalId == sessionId) {
      _activeTerminalId = _terminalSessions.isEmpty
          ? null
          : _terminalSessions[idx > 0 ? idx - 1 : 0].id;
    }
    setState(() {});
    await removed.close();
  }

  Future<void> _toggleBottomTerminal() async {
    final visible = _bottomExpanded && _bottomTab == IdeBottomTab.terminal;
    if (visible) {
      setState(() => _bottomExpanded = false);
      return;
    }
    if (_terminalSessions.isEmpty) {
      await _spawnTerminalSession(focusDock: true);
    } else {
      setState(() {
        _bottomExpanded = true;
        _bottomTab = IdeBottomTab.terminal;
      });
    }
  }

  void _toggleBottomDiagnostics() {
    setState(() {
      if (_bottomExpanded && _bottomTab == IdeBottomTab.diagnostics) {
        _bottomExpanded = false;
      } else {
        _bottomExpanded = true;
        _bottomTab = IdeBottomTab.diagnostics;
      }
    });
  }

  Future<void> _handleSendDiagnosticToTerminal(IdeDiagnostic diag) async {
    widget.onSendDiagnosticToTerminal?.call(diag);
    IdeTerminalSession? target = _terminalSessions
        .where((s) => s.id == _activeTerminalId)
        .firstOrNull;
    target ??= _terminalSessions.isNotEmpty
        ? _terminalSessions.first
        : await _spawnTerminalSession(focusDock: true);

    setState(() {
      _activeTerminalId = target!.id;
      _bottomExpanded = true;
      _bottomTab = IdeBottomTab.terminal;
    });

    final payload =
        '# [${diag.rule}] ${diag.file}:${diag.line} ${diag.message}\n';
    try {
      await target.sendText(payload);
      if (mounted) {
        final l10n = AppLocalizations.of(context)!;
        _showSnack(l10n.ideTerminalSentDiagToast(diag.rule));
      }
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  // --- 文件读写、校验与规范工具 ---

  Set<String> get _knownSymbolTokens {
    final set = <String>{};
    for (final s in _inspection.symbols) {
      if (s.shortId.isNotEmpty) set.add(s.shortId);
      if (s.id.isNotEmpty) set.add(s.id);
    }
    return set;
  }

  void _syncSymbolTokensToBuffers() {
    final tokens = _knownSymbolTokens;
    for (final buf in _fileBuffers.values) {
      buf.controller.knownSymbolTokens = tokens;
    }
  }

  void _applyLoadedSnapshot(IdeWorkspaceSnapshot snap) {
    _snapshot = snap;
    _allFiles = Map<String, String>.from(snap.files);
    _fingerprints = Map<String, String>.from(snap.fingerprints);
    _nodes = List<IdeFileNode>.from(snap.nodes);
  }

  void _startExternalPollingIfNeeded() {
    if (!widget.enableExternalPolling || _snapshot == null) return;
    _pollTimer?.cancel();
    _pollTimer = Timer.periodic(
      const Duration(seconds: 4),
      (_) => _pollExternalChanges(),
    );
  }

  Future<void> _loadWorkspace() async {
    final epoch = _workspaceEpoch;
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final String raw;
      if (_activeSandboxWorldId != null && _activeSandboxWorldId!.isNotEmpty) {
        raw = await widget.gateway.workspaceOpenSandboxWorld(
          appDataDir: widget.appDataDir,
          worldId: _activeSandboxWorldId!,
        );
      } else {
        raw = await widget.gateway.workspaceOpenLocal(
          appDataDir: widget.appDataDir,
          rootPath: _activeRootPath ?? '',
        );
      }
      final snap = IdeWorkspaceSnapshot.parse(raw);
      if (!mounted || epoch != _workspaceEpoch) return;
      setState(() {
        _applyLoadedSnapshot(snap);
        _loading = false;
      });
      await _runInspect();
      if (!mounted || epoch != _workspaceEpoch) return;
      _bootstrapInitialTabs();
      _startExternalPollingIfNeeded();
      _postWorkspaceReadyHooks();
    } catch (err) {
      if (!mounted || epoch != _workspaceEpoch) return;
      setState(() {
        _loadError = err.toString();
        _loading = false;
      });
    }
  }

  String? _pickDefaultInitialFile() {
    for (final k in _allFiles.keys) {
      if (YggIdeSchema.isEventFilePath(k)) return k;
    }
    if (_allFiles.containsKey(YggIdeSchema.fileCardFace)) {
      return YggIdeSchema.fileCardFace;
    }
    if (_allFiles.containsKey(YggIdeSchema.fileCardFaceZh)) {
      return YggIdeSchema.fileCardFaceZh;
    }
    for (final k in _allFiles.keys) {
      if (!YggIdeSchema.isAuthorNotePath(k) &&
          !YggIdeSchema.isSourceMaterialPath(k) &&
          k != YggIdeSchema.fileAgentsInstructions) {
        return k;
      }
    }
    return null;
  }

  Map<String, String> _effectiveFilesForInspect() {
    final map = Map<String, String>.from(_allFiles);
    for (final buf in _fileBuffers.values) {
      if (!_allFiles.containsKey(buf.path) && !buf.isDirty) continue;
      map[buf.path] = buf.controller.text;
    }
    map.remove(YggIdeSchema.fileAgentsInstructions);
    map.removeWhere(
      (String key, String _) =>
          YggIdeSchema.isAuthorNotePath(key) ||
          YggIdeSchema.isSourceMaterialPath(key),
    );
    return map;
  }

  Future<void> _runInspect() async {
    if (_allFiles.isEmpty) return;
    final epoch = _workspaceEpoch;
    final seq = ++_inspectReqSeq;
    setState(() => _inspecting = true);
    try {
      final existingBinaryPaths = _nodes
          .where(
            (IdeFileNode n) =>
                !n.isDir &&
                YggIdeSchema.isMapDirPath(n.path) &&
                !YggIdeSchema.isSvgPath(n.path),
          )
          .map((IdeFileNode n) => n.path)
          .toList()
        ..sort();
      final optionsJson = existingBinaryPaths.isEmpty
          ? '{}'
          : jsonEncode(<String, Object?>{
              'existingBinaryPaths': existingBinaryPaths,
            });
      final raw = await widget.gateway.ideInspectProject(
        filesJson: jsonEncode(_effectiveFilesForInspect()),
        optionsJson: optionsJson,
      );
      final parsed = IdeInspectionResult.parse(raw);
      if (!mounted || epoch != _workspaceEpoch || seq != _inspectReqSeq) return;
      setState(() {
        _inspection = parsed;
        _inspecting = false;
      });
      _syncSymbolTokensToBuffers();
    } catch (_) {
      if (mounted && epoch == _workspaceEpoch && seq == _inspectReqSeq) {
        setState(() => _inspecting = false);
      }
    }
  }

  void _scheduleInspect() {
    _inspectDebounce?.cancel();
    _inspectDebounce = Timer(const Duration(milliseconds: 520), () {
      if (mounted) _runInspect();
    });
  }

  Future<void> _switchViewMode(
    _IdeFileBufferState buf,
    IdeEditorViewMode mode,
  ) async {
    final resolvedMode =
        YggIdeSchema.isSourceMaterialPath(buf.path) &&
            mode == IdeEditorViewMode.form
        ? IdeEditorViewMode.yaml
        : mode;
    setState(() {
      _activeToolDiff = null;
      buf.viewMode = resolvedMode;
    });
    if (resolvedMode == IdeEditorViewMode.form) {
      await _loadFormForBuffer(buf);
    }
  }

  Future<void> _loadFormForBuffer(_IdeFileBufferState buf) async {
    final epoch = _workspaceEpoch;
    try {
      final raw = await widget.gateway.ideParseEntityForm(
        filePath: buf.path,
        content: buf.controller.text,
        optionsJson: '{}',
      );
      final parsed = IdeEntityFormModel.parse(raw);
      if (!mounted ||
          epoch != _workspaceEpoch ||
          _fileBuffers[buf.path] != buf) {
        return;
      }
      setState(() => buf.formModel = parsed);
    } catch (err) {
      if (!mounted ||
          epoch != _workspaceEpoch ||
          _fileBuffers[buf.path] != buf) {
        return;
      }
      setState(() {
        buf.formModel = IdeEntityFormModel(
          ok: false,
          supported: false,
          filePath: buf.path,
          kind: '',
          kindLabel: '',
          headerComment: '',
          fields: const <IdeFormFieldModel>[],
          extraFields: const <String, Object?>{},
          error: err.toString(),
        );
      });
    }
  }

  Future<void> _onFormMutated(
    _IdeFileBufferState buf,
    IdeEntityFormModel mutated,
  ) async {
    final epoch = _workspaceEpoch;
    try {
      final raw = await widget.gateway.ideSerializeEntityForm(
        filePath: buf.path,
        formJson: jsonEncode(mutated.toJson()),
      );
      final map = jsonDecode(raw) as Map<String, dynamic>;
      final nextYaml = (map['yaml'] ?? '').toString();
      if (!mounted ||
          epoch != _workspaceEpoch ||
          _fileBuffers[buf.path] != buf ||
          nextYaml.isEmpty) {
        return;
      }
      if (buf.controller.text != nextYaml) {
        buf.controller.text = nextYaml;
        setState(() {});
        _scheduleInspect();
      }
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  Future<bool> _saveBuffer(_IdeFileBufferState buf) async {
    final snap = _snapshot;
    if (snap == null) return false;
    final l10n = AppLocalizations.of(context)!;
    final savedText = buf.controller.text;
    final epoch = _workspaceEpoch;
    try {
      final raw = await widget.gateway.workspaceWriteFile(
        rootPath: snap.rootPath,
        relPath: buf.path,
        content: savedText,
      );
      final map = jsonDecode(raw) as Map<String, dynamic>;
      final fp = (map['fingerprint'] ?? '').toString();
      if (!mounted ||
          epoch != _workspaceEpoch ||
          _fileBuffers[buf.path] != buf) {
        return false;
      }
      setState(() {
        buf.diskContent = savedText;
        buf.externalChanged = false;
        buf.externalDiskPreview = null;
        _allFiles[buf.path] = savedText;
        if (fp.isNotEmpty) _fingerprints[buf.path] = fp;
        if (YggIdeSchema.isMapDirPath(buf.path)) {
          _basemapAssetRevision++;
        }
      });
      _showSnack(l10n.ideToastSaved(buf.path));
      if (YggIdeSchema.isMapDirPath(buf.path) &&
          _visuals != null &&
          !_visualsLoading) {
        unawaited(_loadWorldVisuals());
      }
      await _runInspect();
      return true;
    } catch (err) {
      _showSnack(l10n.ideToastOperationError(err.toString()));
      return false;
    }
  }

  Future<void> _formatBuffer(_IdeFileBufferState buf) async {
    final l10n = AppLocalizations.of(context)!;
    final epoch = _workspaceEpoch;
    try {
      final libDeclPath = YggIdeSchema.activeLibrariesDeclPath(_allFiles);
      final singleMap = <String, String>{
        ?libDeclPath: ?_allFiles[libDeclPath],
        buf.path: buf.controller.text,
      };
      final raw = await widget.gateway.ideFormatWorldbook(
        filesJson: jsonEncode(singleMap),
        optionsJson: jsonEncode(<String, Object?>{'dryRun': true}),
      );
      if (!mounted ||
          epoch != _workspaceEpoch ||
          _fileBuffers[buf.path] != buf) {
        return;
      }
      final map = jsonDecode(raw) as Map<String, dynamic>;
      final updated = map['updatedFiles'] is Map
          ? Map<String, dynamic>.from(map['updatedFiles'] as Map)
          : const <String, dynamic>{};
      final formatted = updated[buf.path]?.toString();
      if (formatted != null && formatted != buf.controller.text) {
        buf.controller.text = formatted;
        setState(() {});
        if (buf.viewMode == IdeEditorViewMode.form) {
          await _loadFormForBuffer(buf);
        }
        _scheduleInspect();
      }
      _showSnack(l10n.ideToastFormattedFile);
    } catch (err) {
      _showSnack(l10n.ideToastOperationError(err.toString()));
    }
  }

  Future<void> _runFullFormatPreview() async {
    final l10n = AppLocalizations.of(context)!;
    try {
      final raw = await widget.gateway.ideFormatWorldbook(
        filesJson: jsonEncode(_effectiveFilesForInspect()),
        optionsJson: jsonEncode(<String, Object?>{'dryRun': true}),
      );
      final map = jsonDecode(raw) as Map<String, dynamic>;
      final summary = Map<String, dynamic>.from(
        (map['summary'] as Map?) ?? const <String, dynamic>{},
      );
      final filesList = (map['files'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>();
      final diffs = <IdeBatchDiffItem>[];
      final updatedFiles = <String, String>{};
      for (final f in filesList) {
        if (f['changed'] == true) {
          final path = (f['path'] ?? '').toString();
          final before = (f['before'] ?? '').toString();
          final after = (f['after'] ?? '').toString();
          diffs.add(
            IdeBatchDiffItem(
              path: path,
              action: 'update',
              before: before,
              after: after,
            ),
          );
          updatedFiles[path] = after;
        }
      }
      if (!mounted) return;
      setState(() {
        _lastToolRun = IdeToolRunResult(
          toolKind: 'format',
          totalScanned: (summary['totalFiles'] as num?)?.toInt() ?? 0,
          diffs: diffs,
          updatedFiles: updatedFiles,
          deletedFiles: const <String>[],
          errorCount: (summary['errorCount'] as num?)?.toInt() ?? 0,
        );
        _bottomExpanded = true;
        _bottomTab = IdeBottomTab.toolOutput;
        if (diffs.isNotEmpty) {
          _activeToolDiff = diffs.first;
        }
      });
    } catch (err) {
      _showSnack(l10n.ideToastOperationError(err.toString()));
    }
  }

  Future<void> _runMigratePreview() async {
    final l10n = AppLocalizations.of(context)!;
    try {
      final raw = await widget.gateway.ideMigrateProfiles(
        filesJson: jsonEncode(_effectiveFilesForInspect()),
        optionsJson: jsonEncode(<String, Object?>{'dryRun': true}),
      );
      final map = jsonDecode(raw) as Map<String, dynamic>;
      final summary = Map<String, dynamic>.from(
        (map['summary'] as Map?) ?? const <String, dynamic>{},
      );
      final rawDiffs = (map['diffs'] as List<dynamic>? ?? const <dynamic>[])
          .whereType<Map<dynamic, dynamic>>();
      final diffs = rawDiffs
          .map(
            (d) => IdeBatchDiffItem(
              path: (d['path'] ?? '').toString(),
              action: (d['action'] ?? 'update').toString(),
              before: (d['before'] ?? '').toString(),
              after: (d['after'] ?? '').toString(),
            ),
          )
          .toList();
      final updatedFiles = <String, String>{};
      if (map['updatedFiles'] is Map) {
        for (final e in (map['updatedFiles'] as Map).entries) {
          updatedFiles[e.key.toString()] = e.value.toString();
        }
      }
      final deletedFiles =
          (map['deletedFiles'] as List<dynamic>? ?? const <dynamic>[])
              .map((e) => e.toString())
              .toList();
      if (!mounted) return;
      setState(() {
        _lastToolRun = IdeToolRunResult(
          toolKind: 'migrate',
          totalScanned:
              (summary[YggIdeSchema.migrateTotalGroupsKey] as num?)?.toInt() ??
              0,
          diffs: diffs,
          updatedFiles: updatedFiles,
          deletedFiles: deletedFiles,
          errorCount: 0,
        );
        _bottomExpanded = true;
        _bottomTab = IdeBottomTab.toolOutput;
        if (diffs.isNotEmpty) {
          _activeToolDiff = diffs.first;
        }
      });
    } catch (err) {
      _showSnack(l10n.ideToastOperationError(err.toString()));
    }
  }

  Future<void> _applyLastToolRun() async {
    final snap = _snapshot;
    final run = _lastToolRun;
    if (snap == null || run == null || run.applied) return;
    final l10n = AppLocalizations.of(context)!;
    try {
      await widget.gateway.workspaceApplyBatch(
        rootPath: snap.rootPath,
        writesJson: jsonEncode(run.updatedFiles),
        deletesJson: jsonEncode(run.deletedFiles),
      );
      await _reloadDiskSnapshotPreserveTabs();
      if (!mounted) return;
      setState(() {
        _lastToolRun = run.copyWith(applied: true);
        _activeToolDiff = null;
      });
      _showSnack(l10n.ideToastBatchApplied(run.diffs.length));
      await _runInspect();
    } catch (err) {
      _showSnack(l10n.ideToastOperationError(err.toString()));
    }
  }

  Future<void> _reloadDiskSnapshotPreserveTabs() async {
    final snap = _snapshot;
    if (snap == null) return;
    final epoch = _workspaceEpoch;
    final String raw;
    if (!_isLocalProject &&
        _activeSandboxWorldId != null &&
        _activeSandboxWorldId!.isNotEmpty) {
      raw = await widget.gateway.workspaceOpenSandboxWorld(
        appDataDir: widget.appDataDir,
        worldId: _activeSandboxWorldId!,
      );
    } else {
      raw = await widget.gateway.workspaceOpenLocal(
        appDataDir: widget.appDataDir,
        rootPath: snap.rootPath,
      );
    }
    final next = IdeWorkspaceSnapshot.parse(raw);
    if (!mounted || epoch != _workspaceEpoch) return;
    final formRefreshBuffers = <_IdeFileBufferState>[];
    setState(() {
      _applyLoadedSnapshot(next);
      final closedPaths = <String>[];
      for (final buf in _fileBuffers.values.toList()) {
        final diskText = next.files[buf.path];
        if (diskText == null) {
          if (!buf.isDirty) {
            closedPaths.add(buf.path);
          } else {
            buf.externalChanged = true;
            buf.externalDiskPreview = '';
          }
          continue;
        }
        if (!buf.isDirty) {
          final changed = diskText != buf.diskContent;
          buf.diskContent = diskText;
          buf.controller.text = diskText;
          buf.externalChanged = false;
          buf.externalDiskPreview = null;
          if (changed && buf.viewMode == IdeEditorViewMode.form) {
            formRefreshBuffers.add(buf);
          }
        } else if (diskText != buf.diskContent &&
            diskText != buf.controller.text) {
          buf.externalChanged = true;
          buf.externalDiskPreview = diskText;
        }
      }
      for (final path in closedPaths) {
        _layout = _layout.closeTabEverywhere(WorkbenchTab.file(path).id);
      }
      if (closedPaths.isNotEmpty) {
        _pruneUnusedFileBuffers();
      }
    });
    for (final buf in formRefreshBuffers) {
      await _loadFormForBuffer(buf);
    }
  }

  Future<void> _pollExternalChanges() async {
    final snap = _snapshot;
    if (_pollInFlight || snap == null || !mounted) return;
    _pollInFlight = true;
    final epoch = _workspaceEpoch;
    try {
      final raw = await widget.gateway.workspacePollChanges(
        rootPath: snap.rootPath,
        knownFingerprintMapJson: jsonEncode(_fingerprints),
      );
      final poll = IdePollChangesResult.parse(raw);
      if (!poll.hasChanges || !mounted || epoch != _workspaceEpoch) return;

      _fingerprints = poll.fingerprints;
      _nodes = poll.nodes;
      final closedPaths = <String>[];
      for (final deletedPath in poll.deleted) {
        _allFiles.remove(deletedPath);
        final buf = _fileBuffers[deletedPath];
        if (buf == null) continue;
        if (!buf.isDirty) {
          closedPaths.add(deletedPath);
        } else {
          buf.externalChanged = true;
          buf.externalDiskPreview = '';
        }
      }

      final formRefreshBuffers = <_IdeFileBufferState>[];
      final mapAssetsChanged = <String>[
        ...poll.created,
        ...poll.modified,
        ...poll.deleted,
      ].any(YggIdeSchema.isMapDirPath);

      for (final changedPath in <String>[...poll.created, ...poll.modified]) {
        if (YggIdeSchema.isMapDirPath(changedPath) &&
            YggIdeSchema.isBasemapBitmapPath(changedPath)) {
          continue;
        }
        try {
          final readRaw = await widget.gateway.workspaceReadFile(
            rootPath: snap.rootPath,
            relPath: changedPath,
          );
          if (!mounted || epoch != _workspaceEpoch) return;
          final map = jsonDecode(readRaw) as Map<String, dynamic>;
          final nextDisk = (map['content'] ?? '').toString();
          _allFiles[changedPath] = nextDisk;
          final buf = _fileBuffers[changedPath];
          if (buf != null) {
            if (!buf.isDirty) {
              final changed = nextDisk != buf.diskContent;
              buf.diskContent = nextDisk;
              buf.controller.text = nextDisk;
              buf.externalChanged = false;
              buf.externalDiskPreview = null;
              if (changed && buf.viewMode == IdeEditorViewMode.form) {
                formRefreshBuffers.add(buf);
              }
            } else if (nextDisk != buf.controller.text) {
              buf.externalChanged = true;
              buf.externalDiskPreview = nextDisk;
            }
          }
        } catch (_) {
          // 忽略非 UTF-8 二进制资源
        }
      }
      if (mounted && epoch == _workspaceEpoch) {
        setState(() {
          if (closedPaths.isNotEmpty) {
            for (final path in closedPaths) {
              _layout = _layout.closeTabEverywhere(WorkbenchTab.file(path).id);
            }
            _pruneUnusedFileBuffers();
          }
          if (mapAssetsChanged) {
            _basemapAssetRevision++;
          }
        });
        for (final buf in formRefreshBuffers) {
          await _loadFormForBuffer(buf);
        }
        if (!mounted || epoch != _workspaceEpoch) return;
        _scheduleInspect();
        if (_visuals != null && !_visualsLoading) {
          unawaited(_loadWorldVisuals());
        }
      }
    } catch (_) {
      // 静默忽略单次轮询抖动
    } finally {
      _pollInFlight = false;
    }
  }

  Future<void> _showNewEntityDialog() async {
    final snap = _snapshot;
    if (snap == null) return;
    final l10n = AppLocalizations.of(context)!;

    final result = await showDialog<_NewEntityInput>(
      context: context,
      builder: (_) => _NewEntityDialog(l10n: l10n),
    );
    if (result == null || !mounted) return;

    try {
      final tplRaw = await widget.gateway.ideCreateEntityTemplate(
        entityKind: result.kind,
        payloadJson: jsonEncode(<String, Object?>{
          'id': result.id,
          'name': result.name.isEmpty ? result.id : result.name,
          'title': result.name.isEmpty ? result.id : result.name,
          'library': result.library,
          'groupId': result.groupId,
          'files': _effectiveFilesForInspect(),
        }),
      );
      final tpl = jsonDecode(tplRaw) as Map<String, dynamic>;
      final primaryPath = (tpl['primaryPath'] ?? '').toString();
      final filesMap = Map<String, dynamic>.from(tpl['files'] as Map);
      for (final entry in filesMap.entries) {
        await widget.gateway.workspaceCreateFile(
          rootPath: snap.rootPath,
          relPath: entry.key,
          content: entry.value.toString(),
        );
      }
      await _reloadDiskSnapshotPreserveTabs();
      if (!mounted) return;
      _showSnack(l10n.ideToastCreated(primaryPath));
      if (primaryPath.isNotEmpty) {
        await _openFileTab(primaryPath);
      }
      await _runInspect();
    } catch (err) {
      _showSnack(l10n.ideToastOperationError(err.toString()));
    }
  }

  Future<void> _promptRenameFile(String oldPath) async {
    final snap = _snapshot;
    if (snap == null) return;
    final dirtyBuf = _fileBuffers[oldPath];
    if (dirtyBuf != null && dirtyBuf.isDirty) {
      final ok = await _confirmDirtyBuffers(<_IdeFileBufferState>[dirtyBuf]);
      if (!ok || !mounted) return;
    }
    final l10n = AppLocalizations.of(context)!;
    final ctrl = TextEditingController(text: oldPath);
    final nextPath = await showDialog<String>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        title: Text(l10n.ideRenameDialogTitle),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          decoration: InputDecoration(
            labelText: l10n.ideRenamePathLabel,
            border: const OutlineInputBorder(),
          ),
        ),
        actions: <Widget>[
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: Text(l10n.commonCancel),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(ctrl.text.trim()),
            child: Text(l10n.commonConfirm),
          ),
        ],
      ),
    );
    ctrl.dispose();
    if (!mounted ||
        nextPath == null ||
        nextPath.isEmpty ||
        nextPath == oldPath) {
      return;
    }

    final epoch = _workspaceEpoch;
    try {
      final renameRaw = await widget.gateway.workspaceRenameFile(
        rootPath: snap.rootPath,
        oldRelPath: oldPath,
        newRelPath: nextPath,
      );
      if (!mounted || epoch != _workspaceEpoch) return;
      var normalizedNewPath = nextPath;
      final decoded = jsonDecode(renameRaw);
      if (decoded is Map && decoded['newPath'] is String) {
        final returned = (decoded['newPath'] as String).trim();
        if (returned.isNotEmpty) normalizedNewPath = returned;
      }
      setState(() {
        _layout = _layout.closeTabEverywhere(WorkbenchTab.file(oldPath).id);
        _pruneUnusedFileBuffers();
      });
      await _reloadDiskSnapshotPreserveTabs();
      if (!mounted || epoch != _workspaceEpoch) return;
      await _openFileTab(normalizedNewPath);
      await _runInspect();
    } catch (err) {
      _showSnack(l10n.ideToastOperationError(err.toString()));
    }
  }

  Future<void> _confirmDeleteFile(String relPath) async {
    final snap = _snapshot;
    if (snap == null) return;
    final l10n = AppLocalizations.of(context)!;
    final ok = await showDialog<bool>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        title: Text(l10n.ideDeleteDialogTitle),
        content: Text(l10n.ideDeleteDialogBody(relPath)),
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
      await widget.gateway.workspaceDeleteFile(
        rootPath: snap.rootPath,
        relPath: relPath,
      );
      setState(() {
        _layout = _layout.closeTabEverywhere(WorkbenchTab.file(relPath).id);
        _pruneUnusedFileBuffers();
      });
      await _reloadDiskSnapshotPreserveTabs();
      await _runInspect();
    } catch (err) {
      _showSnack(l10n.ideToastOperationError(err.toString()));
    }
  }

  Future<void> _revealWorkspaceFolder() async {
    final root = _snapshot?.rootPath ?? _activeRootPath;
    if (root == null || root.trim().isEmpty) return;
    final override = widget.onRevealFolderOverride;
    if (override != null) {
      override(root);
      return;
    }
    final err = await revealFolderInOs(root);
    if (err != null && mounted) {
      final l10n = AppLocalizations.of(context)!;
      _showSnack(l10n.ideToastOperationError(err));
    }
  }

  Future<void> _importSourceMaterials() async {
    final snap = _snapshot;
    if (snap == null) return;
    final l10n = AppLocalizations.of(context)!;
    final List<String> selectedPaths;
    final pickerOverride = widget.onPickImportSourcesOverride;
    if (pickerOverride != null) {
      selectedPaths = await pickerOverride();
    } else {
      final picked = await FilePicker.pickFiles(
        dialogTitle: l10n.ideImportSourcesDialogTitle,
        type: FileType.custom,
        allowedExtensions: const <String>['txt', 'md', 'yaml', 'yml', 'json'],
      );
      selectedPaths = picked
          .map((PlatformFile f) => f.path ?? '')
          .where((String p) => p.isNotEmpty)
          .toList();
    }
    if (selectedPaths.isEmpty || !mounted) return;

    final epoch = _workspaceEpoch;
    try {
      final sourceDir = YggIdeSchema.activeSourceMaterialsDirForWrite(
        _allFiles.keys.followedBy(_nodes.map((n) => n.path)),
      );
      final destDirPath =
          '${snap.rootPath}${Platform.pathSeparator}$sourceDir';
      final destDirType = FileSystemEntity.typeSync(
        destDirPath,
        followLinks: false,
      );
      if (destDirType == FileSystemEntityType.link) {
        throw FileSystemException('symlink destination blocked', destDirPath);
      }
      final destDir = Directory(destDirPath);
      if (!destDir.existsSync()) {
        await destDir.create(recursive: true);
      }

      var imported = 0;
      for (final rawSrc in selectedPaths) {
        final srcPath = rawSrc.trim();
        if (srcPath.isEmpty) continue;
        final entityType = FileSystemEntity.typeSync(
          srcPath,
          followLinks: false,
        );
        if (entityType != FileSystemEntityType.file) {
          throw FileSystemException('not a regular file', srcPath);
        }
        final parts = srcPath.split(RegExp(r'[/\\]'));
        final fileName = parts.isNotEmpty ? parts.last.trim() : '';
        if (fileName.isEmpty ||
            fileName == '.' ||
            fileName == '..' ||
            fileName.contains('\u0000') ||
            fileName.contains(':') ||
            fileName.contains('/') ||
            fileName.contains('\\')) {
          throw FileSystemException('invalid source filename', srcPath);
        }
        final targetPath = '$destDirPath${Platform.pathSeparator}$fileName';
        final targetType = FileSystemEntity.typeSync(
          targetPath,
          followLinks: false,
        );
        if (targetType == FileSystemEntityType.link) {
          throw FileSystemException('symlink target blocked', targetPath);
        }
        final tmpPath =
            '$destDirPath${Platform.pathSeparator}.$fileName.ygg-import-${DateTime.now().microsecondsSinceEpoch}';
        final srcFile = File(srcPath);
        final tmpFile = File(tmpPath);
        try {
          await srcFile.copy(tmpPath);
          await tmpFile.rename(targetPath);
        } catch (_) {
          if (tmpFile.existsSync()) {
            await tmpFile.delete();
          }
          rethrow;
        }
        imported++;
      }

      if (!mounted || epoch != _workspaceEpoch || imported == 0) return;
      await _reloadDiskSnapshotPreserveTabs();
      if (!mounted || epoch != _workspaceEpoch) return;
      setState(() => _revealSourcesRevision++);
      _showSnack(l10n.ideToastImportedSources(imported));
    } catch (err) {
      if (mounted && epoch == _workspaceEpoch) {
        _showSnack(l10n.ideToastOperationError(err.toString()));
      }
    }
  }

  Future<void> _createNewWorkFromCardPath(String path) async {
    final l10n = AppLocalizations.of(context)!;
    final lower = path.toLowerCase();
    final WorldMeta imported;
    if (lower.endsWith('.zip')) {
      imported = await widget.gateway.packageImportWorldZip(
        appDataDir: widget.appDataDir,
        zipPath: path,
      );
    } else {
      imported = await widget.gateway.packageImportCard(
        appDataDir: widget.appDataDir,
        filePath: path,
      );
    }
    if (!mounted) return;
    await _loadAvailableWorldsQuietly();
    if (!mounted) return;
    _showSnack(l10n.libraryImportSuccess(imported.title));
    await _switchProject(sandboxWorldId: imported.id);
  }

  Future<void> _importNewWork() async {
    final l10n = AppLocalizations.of(context)!;
    final String? path;
    final pickerOverride = widget.onPickNewWorkOverride;
    if (pickerOverride != null) {
      path = await pickerOverride();
    } else {
      final picked = await FilePicker.pickFiles(
        dialogTitle: l10n.ideActionImportNewWork,
        type: FileType.custom,
        allowedExtensions: const <String>['png', 'json', 'zip'],
      );
      path = picked.isEmpty ? null : picked.first.path;
    }
    if (path == null || path.isEmpty || !mounted) return;

    try {
      await _createNewWorkFromCardPath(path);
    } catch (err) {
      if (mounted) {
        _showSnack(l10n.libraryImportError(err.toString()));
      }
    }
  }

  Future<void> _importOldCardHere() async {
    final snap = _snapshot;
    if (snap == null) return;
    final l10n = AppLocalizations.of(context)!;
    final String? path;
    final pickerOverride = widget.onPickCardOverride;
    if (pickerOverride != null) {
      path = await pickerOverride();
    } else {
      final picked = await FilePicker.pickFiles(
        dialogTitle: l10n.ideToolImportCard,
        type: FileType.custom,
        allowedExtensions: const <String>['png', 'json'],
      );
      path = picked.isEmpty ? null : picked.first.path;
    }
    if (path == null || path.isEmpty || !mounted) return;

    try {
      final previewRaw = await widget.gateway.workspacePreviewCardImport(
        appDataDir: widget.appDataDir,
        cardPath: path,
        targetDir: snap.rootPath,
        worldId: _isLocalProject ? null : _activeSandboxWorldId,
      );
      if (!mounted) return;
      final previewMap = jsonDecode(previewRaw) as Map<String, dynamic>;
      final preview = CardImportPreview.fromJson(previewMap);

      if (preview.isEmptyTarget) {
        final raw = await widget.gateway.workspaceImportCardWithMode(
          cardPath: path,
          targetDir: snap.rootPath,
          optionsJson: jsonEncode(const <String, String>{'mode': 'direct'}),
        );
        final map = jsonDecode(raw) as Map<String, dynamic>;
        final count = (map['fileCount'] as num?)?.toInt() ?? 0;
        await _handleWorkspaceMutatedByAgentOrSync();
        if (mounted) {
          _showSnack(l10n.ideToastImportedCard(count));
        }
        return;
      }

      final action = await CardImportConflictDialog.show(
        context,
        preview: preview,
      );
      if (action == null || !mounted) return;

      if (action == CardImportActionMode.newWork) {
        await _createNewWorkFromCardPath(path);
        return;
      }

      final mode = switch (action) {
        CardImportActionMode.mergeSkip => 'merge_skip',
        CardImportActionMode.mergeRename => 'merge_rename',
        CardImportActionMode.overwrite => 'overwrite',
        CardImportActionMode.newWork => 'merge_skip',
      };
      final raw = await widget.gateway.workspaceImportCardWithMode(
        cardPath: path,
        targetDir: snap.rootPath,
        optionsJson: jsonEncode(<String, String>{'mode': mode}),
      );
      final map = jsonDecode(raw) as Map<String, dynamic>;
      final stats = map['stats'] as Map<String, dynamic>? ?? const <String, dynamic>{};
      final written = (stats['writtenCount'] as num?)?.toInt() ??
          ((map['fileCount'] as num?)?.toInt() ?? 0);
      final skipped = (stats['skippedCount'] as num?)?.toInt() ?? 0;
      final renamed = (stats['renamedCount'] as num?)?.toInt() ?? 0;
      final overwritten = (stats['overwrittenCount'] as num?)?.toInt() ?? 0;
      final title = (map['title']?.toString() ?? '').trim().isNotEmpty
          ? map['title'].toString().trim()
          : preview.cardTitle;
      await _handleWorkspaceMutatedByAgentOrSync();
      if (!mounted) return;
      final toast = switch (action) {
        CardImportActionMode.mergeSkip => l10n.cardImportToastMergedSkip(
          title,
          written,
          skipped,
        ),
        CardImportActionMode.mergeRename => l10n.cardImportToastMergedRename(
          title,
          written,
          renamed,
        ),
        CardImportActionMode.overwrite => l10n.cardImportToastOverwritten(
          title,
          written,
          overwritten,
        ),
        CardImportActionMode.newWork => l10n.libraryImportSuccess(title),
      };
      _showSnack(toast);
    } catch (err) {
      if (mounted) {
        _showSnack(l10n.ideToastOperationError(err.toString()));
      }
    }
  }

  ({String? worldId, String? localRoot}) _resolveNormsTarget() {
    if (!_isLocalProject &&
        _activeSandboxWorldId != null &&
        _activeSandboxWorldId!.isNotEmpty) {
      return (worldId: _activeSandboxWorldId, localRoot: null);
    }
    final root = _snapshot?.rootPath ?? _activeRootPath;
    if (root != null && root.isNotEmpty) {
      return (worldId: null, localRoot: root);
    }
    return (worldId: _embeddedWorldId, localRoot: null);
  }

  String _normsOverviewSignature(NormsOverviewModel ov) =>
      jsonEncode(<String, dynamic>{
        'textNorms': ov.config.textNorms,
        'stylePreset': ov.config.stylePreset,
        'text': ov.textNormsPresets
            .map((p) => '${p.source}:${p.name}:${p.body}')
            .toList(),
        'style': ov.stylePresets
            .map((p) => '${p.source}:${p.name}:${p.body}')
            .toList(),
        'narrator': ov.narratorPresets
            .map((p) => '${p.source}:${p.name}:${p.body}')
            .toList(),
      });

  Future<void> _refreshAfterNormsMutation() async {
    if (_snapshot != null) {
      try {
        await _reloadDiskSnapshotPreserveTabs();
      } catch (_) {
        // Keep current snapshot if backing storage cannot reload.
      }
    }
    if (!mounted) return;
    setState(() {
      _playReloadGeneration++;
      _writeReloadGeneration++;
    });
    _showSnack(AppLocalizations.of(context)!.normsSavedNotice);
  }

  Future<void> _openImportStPresetFromWorkbench() async {
    final target = _resolveNormsTarget();
    final imported = await pickAndOpenStPresetImport(
      context,
      gateway: widget.gateway,
      appDataDir: widget.appDataDir,
      worldId: target.worldId,
      localRoot: target.localRoot,
      initialSettings: _settings,
      overridePicker: widget.onPickStPresetOverride,
      asDialog: true,
    );
    if (!mounted || imported == null) return;
    await _refreshAfterNormsMutation();
  }

  Future<void> _openManagePresetsFromWorkbench() async {
    final target = _resolveNormsTarget();
    String? baselineSignature;
    var changed = false;
    await showDialog<NormsOverviewModel?>(
      context: context,
      builder: (_) => NormsPresetEditorDialog(
        gateway: widget.gateway,
        appDataDir: widget.appDataDir,
        worldId: target.worldId,
        localRoot: target.localRoot,
        initialSettings: _settings,
        pickStPresetFile: widget.onPickStPresetOverride,
        onOverviewChanged: (NormsOverviewModel next) {
          final sig = _normsOverviewSignature(next);
          if (baselineSignature == null) {
            baselineSignature = sig;
          } else if (sig != baselineSignature) {
            changed = true;
          }
        },
        asDialog: true,
      ),
    );
    if (!mounted || !changed) return;
    await _refreshAfterNormsMutation();
  }

  Future<void> _openIdeCanonizeDialog() async {
    final l10n = AppLocalizations.of(context)!;
    if (_embeddedWorldId == null || _embeddedWorldId!.isEmpty) {
      await _ensureEmbeddedWorldSession(reload: false);
    }
    final worldId = _embeddedWorldId;
    if (!mounted || worldId == null || worldId.isEmpty) {
      if (mounted && _localWorldError != null) {
        _showSnack(l10n.ideToastOperationError(_localWorldError!));
      }
      return;
    }
    final applied = await showDialog<CanonizeResultModel>(
      context: context,
      builder: (_) => CanonizeChatDialog(
        gateway: widget.gateway,
        appDataDir: widget.appDataDir,
        worldId: worldId,
      ),
    );
    if (applied == null || !applied.ok || !mounted) return;
    _showSnack(l10n.canonizeAppliedSuccess(applied.planId ?? ''));
    await _handleWorkspaceMutatedByAgentOrSync();
  }

  Future<void> _exportLocalProject({required bool asPng}) async {
    final snap = _snapshot;
    if (snap == null) return;
    final l10n = AppLocalizations.of(context)!;
    final ext = asPng ? 'png' : 'zip';
    final fileName = sanitizeExportFileName(
      snap.title,
      ext,
      fallback: 'yggdrasill_project',
    );
    final stagePath =
        '${widget.appDataDir}${Platform.pathSeparator}exports${Platform.pathSeparator}ide_export.$ext';
    try {
      final exported = await exportStagedFile(
        stagePath: stagePath,
        fileName: fileName,
        mimeType: asPng ? 'image/png' : 'application/zip',
        produceStageFile: (String path) => asPng
            ? widget.gateway.workspaceExportCardPng(
                rootPath: snap.rootPath,
                outputPath: path,
              )
            : widget.gateway.workspaceExportZip(
                rootPath: snap.rootPath,
                outputPath: path,
              ),
      );
      if (!mounted || exported == null) return;
      _showSnack(
        l10n.ideToastExported(
          exported.destinationLabel,
          (exported.artifact.bytes.toDouble() / 1024).toStringAsFixed(1),
        ),
      );
    } catch (err) {
      _showSnack(l10n.ideToastOperationError(err.toString()));
    }
  }

  Future<void> _openSettings() async {
    await openYggSettings(
      context,
      gateway: widget.gateway,
      appDataDir: widget.appDataDir,
      initialSettings: _settings,
      onSettingsUpdated: _handleSettingsUpdated,
      themeMode: widget.themeMode,
      onToggleTheme: widget.onToggleTheme,
    );
  }

  void _showAboutDialog() {
    final l10n = AppLocalizations.of(context)!;
    showDialog<void>(
      context: context,
      builder: (BuildContext ctx) => AlertDialog(
        content: SizedBox(
          width: 360,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Text(
                l10n.appTitle,
                style: Theme.of(context).textTheme.titleLarge,
              ),
              const SizedBox(height: 12),
              Text(
                l10n.aboutLicenseNotice,
                textAlign: TextAlign.center,
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
          ),
        ),
        actions: <Widget>[
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: Text(l10n.commonConfirm),
          ),
        ],
      ),
    );
  }

  void _openCommandPalette({String initialQuery = ''}) {
    final l10n = AppLocalizations.of(context)!;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final commands = <IdePaletteCommand>[
      IdePaletteCommand(
        id: 'open_novel',
        title: l10n.wbTabNovelTitle,
        subtitle: l10n.wbRailNovel,
        icon: YggIcons.novel,
        onExecute: () => _openNovelTab(),
      ),
      IdePaletteCommand(
        id: 'open_play',
        title: l10n.wbTabPlayTitle,
        subtitle: l10n.wbRailPlay,
        icon: YggIcons.play,
        onExecute: () => _openPlayTab(),
      ),
      IdePaletteCommand(
        id: 'split_right',
        title: l10n.wbPaneSplitRight,
        subtitle: l10n.menuView,
        icon: YggIcons.splitRight,
        onExecute: () => setState(() {
          _layout = _layout.splitPane(
            _layout.activePaneId,
            axis: Axis.horizontal,
          );
        }),
      ),
      IdePaletteCommand(
        id: 'split_down',
        title: l10n.wbPaneSplitDown,
        subtitle: l10n.menuView,
        icon: YggIcons.splitDown,
        onExecute: () => setState(() {
          _layout = _layout.splitPane(
            _layout.activePaneId,
            axis: Axis.vertical,
          );
        }),
      ),
      IdePaletteCommand(
        id: 'inspect',
        title: l10n.ideToolInspectNow,
        subtitle: l10n.ideTabDiagnostics,
        icon: YggIcons.success,
        onExecute: _runInspect,
      ),
      IdePaletteCommand(
        id: 'format',
        title: l10n.ideToolFormatPreview,
        subtitle: l10n.ideToolFormatName,
        icon: YggIcons.format,
        onExecute: _runFullFormatPreview,
      ),
      IdePaletteCommand(
        id: 'migrate',
        title: l10n.ideToolMigratePreview,
        subtitle: l10n.ideToolMigrateName,
        icon: YggIcons.migrate,
        onExecute: _runMigratePreview,
      ),
      IdePaletteCommand(
        id: 'import_sources',
        title: l10n.ideActionImportSources,
        subtitle: l10n.ideExplorerSectionSourceMaterials,
        icon: YggIcons.importFile,
        onExecute: () => unawaited(_importSourceMaterials()),
      ),
      IdePaletteCommand(
        id: 'import_new_work',
        title: l10n.ideActionImportNewWork,
        subtitle: l10n.ideWelcomeProjectsTitle,
        icon: YggIcons.plus,
        onExecute: () => unawaited(_importNewWork()),
      ),
      IdePaletteCommand(
        id: 'import_st_preset',
        title: l10n.normsImportStAction,
        subtitle: l10n.wbDrawerToolsSectionPackage,
        icon: YggIcons.importFile,
        onExecute: () => unawaited(_openImportStPresetFromWorkbench()),
      ),
      IdePaletteCommand(
        id: 'manage_presets',
        title: l10n.normsManageTitle,
        subtitle: l10n.wbDrawerToolsSectionPackage,
        icon: YggIcons.norms,
        onExecute: () => unawaited(_openManagePresetsFromWorkbench()),
      ),
      IdePaletteCommand(
        id: 'canonize_chat',
        title: l10n.playMenuCanonize,
        subtitle: l10n.wbDrawerToolsSectionPackage,
        icon: YggIcons.importFile,
        onExecute: () => unawaited(_openIdeCanonizeDialog()),
      ),
      if (isDesktopPlatform() || widget.onRevealFolderOverride != null)
        IdePaletteCommand(
          id: 'reveal_folder',
          title: l10n.ideActionRevealFolder,
          subtitle: l10n.ideExplorerTitle,
          icon: YggIcons.folderOpen,
          onExecute: () => unawaited(_revealWorkspaceFolder()),
        ),
      IdePaletteCommand(
        id: 'new_entity',
        title: l10n.ideToolNewEntity,
        subtitle: l10n.ideNewEntityDialogTitle,
        icon: YggIcons.plus,
        onExecute: _showNewEntityDialog,
      ),
      IdePaletteCommand(
        id: 'export_png',
        title: l10n.ideToolExportPng,
        subtitle: l10n.wbDrawerToolsTitle,
        icon: YggIcons.exportPng,
        onExecute: () => _exportLocalProject(asPng: true),
      ),
      IdePaletteCommand(
        id: 'export_zip',
        title: l10n.ideToolExportZip,
        subtitle: l10n.wbDrawerToolsTitle,
        icon: YggIcons.exportZip,
        onExecute: () => _exportLocalProject(asPng: false),
      ),
      IdePaletteCommand(
        id: 'toggle_theme',
        title: isDark ? l10n.themeSwitchToLight : l10n.themeSwitchToDark,
        subtitle: l10n.settingsThemeModeLabel,
        icon: isDark ? YggIcons.sun : YggIcons.moon,
        onExecute: widget.onToggleTheme,
      ),
      IdePaletteCommand(
        id: 'toggle_sidebar',
        title: l10n.wbToggleLeftSidebar,
        subtitle: l10n.menuView,
        icon: YggIcons.sidebarLeft,
        onExecute: () => setState(() => _sidebarExpanded = !_sidebarExpanded),
      ),
      IdePaletteCommand(
        id: 'toggle_bottom',
        title: l10n.wbToggleBottomPanel,
        subtitle: l10n.ideTabDiagnostics,
        icon: YggIcons.panelBottom,
        onExecute: () => setState(() => _bottomExpanded = !_bottomExpanded),
      ),
      IdePaletteCommand(
        id: 'toggle_agent',
        title: l10n.wbToggleAgentPanel,
        subtitle: l10n.agentPanelTitle,
        icon: YggIcons.bot,
        onExecute: () => setState(() => _agentExpanded = !_agentExpanded),
      ),
      IdePaletteCommand(
        id: 'vis_world_tree',
        title: l10n.ideCmdOpenWorldTree,
        subtitle: l10n.ideVisWorldTree,
        icon: YggIcons.worldTree,
        onExecute: () => _openVisualTab(IdeVisualTab.worldTree),
      ),
      IdePaletteCommand(
        id: 'vis_world_map',
        title: l10n.ideCmdOpenWorldMap,
        subtitle: l10n.ideVisWorldMap,
        icon: YggIcons.worldMap,
        onExecute: () => _openVisualTab(IdeVisualTab.worldMap),
      ),
      IdePaletteCommand(
        id: 'vis_relation_graph',
        title: l10n.ideCmdOpenRelationGraph,
        subtitle: l10n.ideVisRelationGraph,
        icon: YggIcons.relationGraph,
        onExecute: () => _openVisualTab(IdeVisualTab.relationGraph),
      ),
      IdePaletteCommand(
        id: 'vis_character_profiles',
        title: l10n.ideCmdOpenCharacterProfiles,
        subtitle: l10n.ideVisCharacterProfiles,
        icon: YggIcons.characterProfiles,
        onExecute: () => _openVisualTab(IdeVisualTab.characterProfiles),
      ),
      IdePaletteCommand(
        id: 'vis_what_if',
        title: l10n.ideCmdOpenWhatIf,
        subtitle: l10n.ideVisWhatIf,
        icon: YggIcons.whatIf,
        onExecute: () => _openVisualTab(IdeVisualTab.whatIf),
      ),
      IdePaletteCommand(
        id: 'vis_context_preview',
        title: l10n.ideCmdOpenContextPreview,
        subtitle: l10n.ideVisContextPreview,
        icon: YggIcons.contextPreview,
        onExecute: () => _openVisualTab(IdeVisualTab.contextPreview),
      ),
      IdePaletteCommand(
        id: 'new_terminal',
        title: l10n.ideCmdNewTerminal,
        subtitle: l10n.ideTabTerminal,
        icon: YggIcons.terminal,
        onExecute: () => _spawnTerminalSession(focusDock: true),
      ),
      IdePaletteCommand(
        id: 'hot_reload_worldbook',
        title: l10n.ideCmdHotReloadWorldbook,
        subtitle: l10n.wbTabPlayTitle,
        icon: YggIcons.refresh,
        onExecute: () async {
          _openPlayTab();
          await _ensureEmbeddedWorldSession(reload: true);
        },
      ),
    ];

    showDialog<void>(
      context: context,
      barrierColor: Theme.of(context).colorScheme.scrim,
      builder: (_) => IdeCommandPalette(
        filePaths: _allFiles.keys.toList()..sort(),
        symbols: _inspection.symbols,
        commands: commands,
        initialQuery: initialQuery,
        onSelectFile: (String file, int line) {
          _openFileTab(file, jumpToLine: line);
        },
      ),
    );
  }

  /// 同名文件父目录消歧（如两个 `事件.txt` 自动展示为 `事件.txt (桃园结义)`）。
  String _fileTabDisplayLabel(String path) {
    final parts = path.split('/');
    final baseName = parts.last;
    final openFilePaths = _layout.allOpenTabs
        .where((t) => t.kind == WorkbenchTabKind.file && t.filePath != null)
        .map((t) => t.filePath!)
        .toList();
    final duplicateCount = openFilePaths
        .where((p) => p.split('/').last == baseName)
        .length;
    if (duplicateCount <= 1 || parts.length < 2) {
      return baseName;
    }
    final parent = parts[parts.length - 2];
    return '$baseName ($parent)';
  }

  String _visualTabLabel(AppLocalizations l10n, IdeVisualTab tab) {
    switch (tab) {
      case IdeVisualTab.worldTree:
        return l10n.ideVisWorldTree;
      case IdeVisualTab.worldMap:
        return l10n.ideVisWorldMap;
      case IdeVisualTab.relationGraph:
        return l10n.ideVisRelationGraph;
      case IdeVisualTab.characterProfiles:
        return l10n.ideVisCharacterProfiles;
      case IdeVisualTab.whatIf:
        return l10n.ideVisWhatIf;
      case IdeVisualTab.contextPreview:
        return l10n.ideVisContextPreview;
    }
  }

  IconData _visualTabIcon(IdeVisualTab tab) {
    switch (tab) {
      case IdeVisualTab.worldTree:
        return YggIcons.worldTree;
      case IdeVisualTab.worldMap:
        return YggIcons.worldMap;
      case IdeVisualTab.relationGraph:
        return YggIcons.relationGraph;
      case IdeVisualTab.characterProfiles:
        return YggIcons.characterProfiles;
      case IdeVisualTab.whatIf:
        return YggIcons.whatIf;
      case IdeVisualTab.contextPreview:
        return YggIcons.contextPreview;
    }
  }

  String _tabTitle(AppLocalizations l10n, WorkbenchTab tab) {
    switch (tab.kind) {
      case WorkbenchTabKind.novel:
        return l10n.wbTabNovelTitle;
      case WorkbenchTabKind.play:
        return l10n.wbTabPlayTitle;
      case WorkbenchTabKind.visual:
        return _visualTabLabel(l10n, tab.visualTab ?? IdeVisualTab.worldTree);
      case WorkbenchTabKind.file:
        return _fileTabDisplayLabel(tab.filePath ?? '');
    }
  }

  IconData _tabIcon(WorkbenchTab tab) {
    switch (tab.kind) {
      case WorkbenchTabKind.novel:
        return YggIcons.novel;
      case WorkbenchTabKind.play:
        return YggIcons.play;
      case WorkbenchTabKind.visual:
        return _visualTabIcon(tab.visualTab ?? IdeVisualTab.worldTree);
      case WorkbenchTabKind.file:
        final fp = tab.filePath ?? '';
        return (fp.endsWith('.yaml') || YggIdeSchema.isSvgPath(fp))
            ? YggIcons.fileCode
            : YggIcons.fileText;
    }
  }

  String _activeStatusContextText(AppLocalizations l10n) {
    final tab = _layout.activeTab;
    if (tab == null) return _snapshot?.title ?? '';
    switch (tab.kind) {
      case WorkbenchTabKind.novel:
        if (_novelHeaderState.isSaving) return l10n.novelSaveStatusSaving;
        return _novelHeaderState.bookTitle.isNotEmpty
            ? '${l10n.wbTabNovelTitle} · ${_novelHeaderState.bookTitle}'
            : l10n.wbTabNovelTitle;
      case WorkbenchTabKind.play:
        final parts = <String>[
          if (_playHeaderState.worldline.isNotEmpty) _playHeaderState.worldline,
          if (_playHeaderState.currentTime.isNotEmpty)
            _playHeaderState.currentTime,
          if (_playHeaderState.currentLocation.isNotEmpty)
            _playHeaderState.currentLocation,
        ];
        return parts.isEmpty ? l10n.wbTabPlayTitle : parts.join(' · ');
      case WorkbenchTabKind.visual:
        return _visualTabLabel(l10n, tab.visualTab ?? IdeVisualTab.worldTree);
      case WorkbenchTabKind.file:
        return tab.filePath ?? '';
    }
  }

  void _showSnack(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(message)));
  }

  // --- 快捷键与 macOS 原生菜单栏 ---

  Future<void> _handleCloseActiveTabShortcut() async {
    final activePane = _layout.activePane;
    final tab = activePane.activeTab;
    if (tab != null) {
      await _closeTabInPane(activePane.paneId, tab.id);
    }
  }

  KeyEventResult _handleWorkbenchKeyEvent(FocusNode node, KeyEvent event) {
    if (event is! KeyDownEvent) return KeyEventResult.ignored;
    final isMac = _isMacPlatform(context);
    final pressed = HardwareKeyboard.instance.logicalKeysPressed;
    final primaryModifier = isMac
        ? (pressed.contains(LogicalKeyboardKey.metaLeft) ||
              pressed.contains(LogicalKeyboardKey.metaRight))
        : (pressed.contains(LogicalKeyboardKey.controlLeft) ||
              pressed.contains(LogicalKeyboardKey.controlRight));
    if (!primaryModifier) return KeyEventResult.ignored;
    final hasAlt =
        pressed.contains(LogicalKeyboardKey.altLeft) ||
        pressed.contains(LogicalKeyboardKey.altRight);
    if (hasAlt) return KeyEventResult.ignored;
    final hasOtherPrimary = isMac
        ? (pressed.contains(LogicalKeyboardKey.controlLeft) ||
              pressed.contains(LogicalKeyboardKey.controlRight))
        : (pressed.contains(LogicalKeyboardKey.metaLeft) ||
              pressed.contains(LogicalKeyboardKey.metaRight));
    if (hasOtherPrimary) return KeyEventResult.ignored;

    final hasShift =
        pressed.contains(LogicalKeyboardKey.shiftLeft) ||
        pressed.contains(LogicalKeyboardKey.shiftRight);
    final key = event.logicalKey;

    // 终端获得焦点时放行 Ctrl+W/P/B/J/I/S 给终端自身
    if (!isMac && _isTerminalFocused) {
      if (key == LogicalKeyboardKey.keyW ||
          key == LogicalKeyboardKey.keyP ||
          key == LogicalKeyboardKey.keyB ||
          key == LogicalKeyboardKey.keyJ ||
          key == LogicalKeyboardKey.keyI ||
          key == LogicalKeyboardKey.keyS) {
        return KeyEventResult.ignored;
      }
    }

    if (key == LogicalKeyboardKey.keyP && !hasShift) {
      _openCommandPalette();
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.keyS && !hasShift) {
      final activeFile = _activeFileBuffer;
      if (activeFile != null) unawaited(_saveBuffer(activeFile));
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.keyW && !hasShift) {
      unawaited(_handleCloseActiveTabShortcut());
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.backslash) {
      if (hasShift) {
        _handleSplitDownShortcut();
      } else {
        _handleSplitRightShortcut();
      }
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.keyB && !hasShift) {
      setState(() => _sidebarExpanded = !_sidebarExpanded);
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.keyJ && !hasShift) {
      setState(() => _bottomExpanded = !_bottomExpanded);
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.keyI && !hasShift) {
      setState(() => _agentExpanded = !_agentExpanded);
      return KeyEventResult.handled;
    }
    if (key == LogicalKeyboardKey.comma && !hasShift) {
      unawaited(_openSettings());
      return KeyEventResult.handled;
    }
    return KeyEventResult.ignored;
  }

  void _handleSplitRightShortcut() {
    setState(() {
      _layout = _layout.splitPane(_layout.activePaneId, axis: Axis.horizontal);
    });
  }

  void _handleSplitDownShortcut() {
    setState(() {
      _layout = _layout.splitPane(_layout.activePaneId, axis: Axis.vertical);
    });
  }

  void _invokeFocusedEditIntent(Intent intent) {
    bool handled = false;
    final focusCtx = FocusManager.instance.primaryFocus?.context;
    if (focusCtx != null) {
      final action = Actions.maybeFind<Intent>(focusCtx, intent: intent);
      if (action != null && action.isEnabled(intent)) {
        Actions.of(focusCtx).invokeAction(action, intent, focusCtx);
        handled = true;
      }
    }
    if (!handled &&
        intent is CopySelectionTextIntent &&
        !intent.collapseSelection) {
      final fallback = _agentController.selectedPlainText;
      if (fallback != null && fallback.isNotEmpty) {
        unawaited(Clipboard.setData(ClipboardData(text: fallback)));
      }
    }
  }

  List<PlatformMenuItem> _buildNativeMenus(AppLocalizations l10n) {
    final activeFile = _activeFileBuffer;
    return <PlatformMenuItem>[
      PlatformMenu(
        label: l10n.appTitle,
        menus: <PlatformMenuItem>[
          PlatformMenuItemGroup(
            members: <PlatformMenuItem>[
              PlatformMenuItem(
                label: l10n.menuAppAbout,
                onSelected: _showAboutDialog,
              ),
              PlatformMenuItem(
                label: l10n.menuAppSettings,
                shortcut: const SingleActivator(
                  LogicalKeyboardKey.comma,
                  meta: true,
                ),
                onSelected: _openSettings,
              ),
            ],
          ),
          if (PlatformProvidedMenuItem.hasMenu(
            PlatformProvidedMenuItemType.quit,
          ))
            const PlatformMenuItemGroup(
              members: <PlatformMenuItem>[
                PlatformProvidedMenuItem(
                  type: PlatformProvidedMenuItemType.hide,
                ),
                PlatformProvidedMenuItem(
                  type: PlatformProvidedMenuItemType.hideOtherApplications,
                ),
                PlatformProvidedMenuItem(
                  type: PlatformProvidedMenuItemType.showAllApplications,
                ),
                PlatformProvidedMenuItem(
                  type: PlatformProvidedMenuItemType.quit,
                ),
              ],
            ),
        ],
      ),
      PlatformMenu(
        label: l10n.menuFile,
        menus: <PlatformMenuItem>[
          PlatformMenuItem(
            label: l10n.menuFileNewEntity,
            shortcut: const SingleActivator(
              LogicalKeyboardKey.keyN,
              meta: true,
            ),
            onSelected: _showNewEntityDialog,
          ),
          PlatformMenuItem(
            label: l10n.menuFileSave,
            shortcut: const SingleActivator(
              LogicalKeyboardKey.keyS,
              meta: true,
            ),
            onSelected: activeFile != null
                ? () => _saveBuffer(activeFile)
                : null,
          ),
          PlatformMenuItem(
            label: l10n.menuFileCloseTab,
            shortcut: const SingleActivator(
              LogicalKeyboardKey.keyW,
              meta: true,
            ),
            onSelected: _layout.activeTab != null
                ? _handleCloseActiveTabShortcut
                : null,
          ),
          PlatformMenuItem(
            label: l10n.ideActionImportNewWork,
            onSelected: () => unawaited(_importNewWork()),
          ),
          PlatformMenuItem(
            label: l10n.normsImportStAction,
            onSelected: () => unawaited(_openImportStPresetFromWorkbench()),
          ),
          PlatformMenuItem(
            label: l10n.normsManageTitle,
            onSelected: () => unawaited(_openManagePresetsFromWorkbench()),
          ),
          PlatformMenuItem(
            label: l10n.menuFileBackWelcome,
            onSelected: () => unawaited(_handleBackToWelcome()),
          ),
        ],
      ),
      PlatformMenu(
        label: l10n.menuEdit,
        menus: <PlatformMenuItem>[
          PlatformMenuItemGroup(
            members: <PlatformMenuItem>[
              PlatformMenuItem(
                label: l10n.menuEditCut,
                shortcut: const SingleActivator(
                  LogicalKeyboardKey.keyX,
                  meta: true,
                ),
                onSelected: () => _invokeFocusedEditIntent(
                  const CopySelectionTextIntent.cut(
                    SelectionChangedCause.keyboard,
                  ),
                ),
              ),
              PlatformMenuItem(
                label: l10n.menuEditCopy,
                shortcut: const SingleActivator(
                  LogicalKeyboardKey.keyC,
                  meta: true,
                ),
                onSelected: () =>
                    _invokeFocusedEditIntent(CopySelectionTextIntent.copy),
              ),
              PlatformMenuItem(
                label: l10n.menuEditPaste,
                shortcut: const SingleActivator(
                  LogicalKeyboardKey.keyV,
                  meta: true,
                ),
                onSelected: () => _invokeFocusedEditIntent(
                  const PasteTextIntent(SelectionChangedCause.keyboard),
                ),
              ),
              PlatformMenuItem(
                label: l10n.menuEditSelectAll,
                shortcut: const SingleActivator(
                  LogicalKeyboardKey.keyA,
                  meta: true,
                ),
                onSelected: () => _invokeFocusedEditIntent(
                  const SelectAllTextIntent(SelectionChangedCause.keyboard),
                ),
              ),
            ],
          ),
          PlatformMenuItem(
            label: l10n.menuEditCommandPalette,
            shortcut: const SingleActivator(
              LogicalKeyboardKey.keyP,
              meta: true,
            ),
            onSelected: () => _openCommandPalette(),
          ),
          PlatformMenuItem(
            label: l10n.menuEditFormatFile,
            onSelected: activeFile != null
                ? () => _formatBuffer(activeFile)
                : null,
          ),
        ],
      ),
      PlatformMenu(
        label: l10n.menuView,
        menus: <PlatformMenuItem>[
          PlatformMenuItem(
            label: l10n.menuViewSplitRight,
            shortcut: const SingleActivator(
              LogicalKeyboardKey.backslash,
              meta: true,
            ),
            onSelected: _handleSplitRightShortcut,
          ),
          PlatformMenuItem(
            label: l10n.menuViewSplitDown,
            shortcut: const SingleActivator(
              LogicalKeyboardKey.backslash,
              meta: true,
              shift: true,
            ),
            onSelected: _handleSplitDownShortcut,
          ),
          PlatformMenuItem(
            label: l10n.menuViewToggleSidebar,
            shortcut: const SingleActivator(
              LogicalKeyboardKey.keyB,
              meta: true,
            ),
            onSelected: () =>
                setState(() => _sidebarExpanded = !_sidebarExpanded),
          ),
          PlatformMenuItem(
            label: l10n.menuViewToggleBottom,
            shortcut: const SingleActivator(
              LogicalKeyboardKey.keyJ,
              meta: true,
            ),
            onSelected: () =>
                setState(() => _bottomExpanded = !_bottomExpanded),
          ),
          PlatformMenuItem(
            label: l10n.menuViewToggleAgent,
            shortcut: const SingleActivator(
              LogicalKeyboardKey.keyI,
              meta: true,
            ),
            onSelected: () => setState(() => _agentExpanded = !_agentExpanded),
          ),
          PlatformMenuItem(
            label: l10n.menuViewToggleTheme,
            onSelected: widget.onToggleTheme,
          ),
        ],
      ),
      PlatformMenu(
        label: l10n.menuWindow,
        menus: <PlatformMenuItem>[
          if (PlatformProvidedMenuItem.hasMenu(
            PlatformProvidedMenuItemType.minimizeWindow,
          ))
            const PlatformProvidedMenuItem(
              type: PlatformProvidedMenuItemType.minimizeWindow,
            ),
          if (PlatformProvidedMenuItem.hasMenu(
            PlatformProvidedMenuItemType.zoomWindow,
          ))
            const PlatformProvidedMenuItem(
              type: PlatformProvidedMenuItemType.zoomWindow,
            )
          else
            PlatformMenuItem(
              label: l10n.menuWindowZoom,
              onSelected: YggWindowChannel.toggleMaximize,
            ),
        ],
      ),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final dirtyCount = _fileBuffers.values.where((b) => b.isDirty).length;
    final hintCount = _inspection.warningCount + _inspection.hintCount;

    final scaffold = PopScope(
      canPop: dirtyCount == 0,
      onPopInvokedWithResult: (bool didPop, Object? _) {
        if (!didPop) {
          unawaited(_handleBackToWelcome());
        }
      },
      child: Scaffold(
        key: const Key('ide-shell-page'),
        backgroundColor: tokens.canvas,
        body: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            // 唯一 42px 一体式无黑条顶栏（严禁重复按钮）
            _buildTopTitleBar(context, l10n, tokens, isDark: isDark),
            // 主工作区
            Expanded(
              child: _loading
                  ? Center(
                      child: CircularProgressIndicator(
                        color: tokens.accentPrimary,
                      ),
                    )
                  : _loadError != null
                  ? Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: <Widget>[
                          Text(
                            _loadError!,
                            style: TextStyle(color: tokens.semanticError),
                          ),
                          const SizedBox(height: 12),
                          OutlinedButton(
                            onPressed: _loadWorkspace,
                            child: Text(l10n.commonRetry),
                          ),
                        ],
                      ),
                    )
                  : _buildWorkbenchBody(context, l10n, tokens),
            ),
          ],
        ),
        // 24px 极静底部状态栏（置于 bottomNavigationBar，确保浮动 SnackBar 永不遮挡状态栏）
        bottomNavigationBar: WorkbenchStatusBar(
          errorCount: _inspection.errorCount,
          hintCount: hintCount,
          inspecting: _inspecting,
          dirtyCount: dirtyCount,
          activeContextText: _activeStatusContextText(l10n),
          terminalCount: _terminalSessions.length,
          terminalVisible:
              _bottomExpanded && _bottomTab == IdeBottomTab.terminal,
          onTapDiagnostics: _toggleBottomDiagnostics,
          onTapTerminal: _toggleBottomTerminal,
        ),
      ),
    );

    final withShortcuts = Focus(
      autofocus: true,
      onKeyEvent: _handleWorkbenchKeyEvent,
      child: scaffold,
    );

    return PlatformMenuBar(
      menus: _buildNativeMenus(l10n),
      child: withShortcuts,
    );
  }

  /// 极简 42px 一体式顶栏：
  /// 左：macOS 78px 安全区 + 项目切换下拉；
  /// 中：居中 `⌘P` / `Ctrl+P` 全局搜索触发条；
  /// 右：仅 3 枚等形态轻量图标按钮（左栏开关、底栏开关、主题切换）+ 设置按钮。
  Widget _buildTopTitleBar(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens, {
    required bool isDark,
  }) {
    final title = _snapshot?.title ?? l10n.appTitle;

    return DesktopTitleBar(
      barKey: const Key('ide-top-command-bar'),
      isMacOsOverride: widget.isMacOsOverride,
      leading: _buildProjectSwitcher(context, l10n, tokens, title),
      center: ConstrainedBox(
        constraints: const BoxConstraints(minWidth: 160, maxWidth: 340),
        child: InkWell(
          key: const Key('ide-command-palette-trigger'),
          borderRadius: BorderRadius.circular(YggRadii.sm),
          onTap: () => _openCommandPalette(),
          child: Container(
            height: 28,
            padding: const EdgeInsets.symmetric(horizontal: 10),
            decoration: BoxDecoration(
              color: tokens.surface,
              borderRadius: BorderRadius.circular(YggRadii.sm),
            ),
            child: Row(
              children: <Widget>[
                Icon(YggIcons.search, size: 13.5, color: tokens.inkTertiary),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    l10n.ideSearchBoxPlaceholder,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: tokens.inkTertiary,
                      fontSize: 12,
                    ),
                  ),
                ),
                Container(
                  key: const Key('ide-search-shortcut-badge'),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 5,
                    vertical: 1,
                  ),
                  decoration: BoxDecoration(
                    color: tokens.surfaceSubtle,
                    borderRadius: BorderRadius.circular(4),
                  ),
                  child: Text(
                    _isMacPlatform(context)
                        ? l10n.ideSearchShortcutHintMac
                        : l10n.ideSearchShortcutHint,
                    style: yggMonoTextStyle(
                      base: Theme.of(context).textTheme.labelSmall,
                      platform: Theme.of(context).platform,
                      fontSize: 10,
                      color: tokens.inkSecondary,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
      trailing: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          YggChromeIconButton(
            key: const Key('wb-toggle-sidebar'),
            icon: YggIcons.sidebarLeft,
            tooltip: l10n.wbToggleLeftSidebar,
            active: _sidebarExpanded,
            onPressed: () =>
                setState(() => _sidebarExpanded = !_sidebarExpanded),
          ),
          const SizedBox(width: 2),
          YggChromeIconButton(
            key: const Key('wb-toggle-bottom'),
            icon: YggIcons.panelBottom,
            tooltip: l10n.wbToggleBottomPanel,
            active: _bottomExpanded,
            onPressed: () => setState(() => _bottomExpanded = !_bottomExpanded),
          ),
          const SizedBox(width: 2),
          YggChromeIconButton(
            key: const Key('wb-toggle-agent'),
            icon: YggIcons.bot,
            tooltip: l10n.wbToggleAgentPanel,
            active: _agentExpanded,
            onPressed: () => setState(() => _agentExpanded = !_agentExpanded),
          ),
          const SizedBox(width: 2),
          YggChromeIconButton(
            key: const Key('ide-theme-toggle'),
            icon: isDark ? YggIcons.sun : YggIcons.moon,
            tooltip: isDark ? l10n.themeSwitchToLight : l10n.themeSwitchToDark,
            onPressed: widget.onToggleTheme,
          ),
          const SizedBox(width: 2),
          YggChromeIconButton(
            key: const Key('ide-settings-button'),
            icon: YggIcons.settings,
            tooltip: l10n.libraryActionSettings,
            onPressed: _openSettings,
          ),
        ],
      ),
    );
  }

  Widget _buildProjectSwitcher(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    String title,
  ) {
    final recentLocals = _settings.recentLocalProjects;
    final hasAnyWorks = recentLocals.isNotEmpty || _availableWorlds.isNotEmpty;
    return PopupMenuButton<String>(
      key: const Key('ide-project-switcher'),
      tooltip: l10n.ideSwitchProjectTooltip,
      color: tokens.surface,
      surfaceTintColor: Colors.transparent,
      elevation: 2,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(YggRadii.md),
        side: BorderSide(color: tokens.borderSubtle),
      ),
      onSelected: (String value) {
        if (value == '__welcome__') {
          unawaited(_handleBackToWelcome());
        } else if (value == '__reveal_folder__') {
          unawaited(_revealWorkspaceFolder());
        } else if (value == '__import_new_work__') {
          unawaited(_importNewWork());
        } else if (value == '__open_local__') {
          _pickAndSwitchLocalProject();
        } else if (value.startsWith('local:')) {
          _switchProject(localRootPath: value.substring(6));
        } else if (value.startsWith('world:')) {
          _switchProject(sandboxWorldId: value.substring(6));
        }
      },
      itemBuilder: (BuildContext ctx) {
        final entries = <PopupMenuEntry<String>>[];
        if (hasAnyWorks) {
          entries.add(
            PopupMenuItem<String>(
              enabled: false,
              height: 26,
              child: Text(
                l10n.ideWelcomeProjectsTitle,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: tokens.inkTertiary,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          );
          for (final proj in recentLocals.take(6)) {
            entries.add(
              PopupMenuItem<String>(
                value: 'local:${proj.rootPath}',
                height: 36,
                child: Row(
                  children: <Widget>[
                    Icon(YggIcons.work, size: 14, color: tokens.inkSecondary),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        proj.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ],
                ),
              ),
            );
          }
          for (final w in _availableWorlds.take(6)) {
            entries.add(
              PopupMenuItem<String>(
                value: 'world:${w.id}',
                height: 36,
                child: Row(
                  children: <Widget>[
                    Icon(YggIcons.work, size: 14, color: tokens.inkSecondary),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        w.title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ],
                ),
              ),
            );
          }
          entries.add(const PopupMenuDivider());
        }
        final currentRoot =
            (_snapshot?.rootPath ?? _activeRootPath ?? '').trim();
        if ((isDesktopPlatform() || widget.onRevealFolderOverride != null) &&
            currentRoot.isNotEmpty) {
          entries.add(
            PopupMenuItem<String>(
              key: const Key('ide-menu-reveal-folder'),
              value: '__reveal_folder__',
              height: 36,
              child: Row(
                children: <Widget>[
                  Icon(
                    YggIcons.folderOpen,
                    size: 15,
                    color: tokens.inkSecondary,
                  ),
                  const SizedBox(width: 8),
                  Text(l10n.ideActionRevealFolder),
                ],
              ),
            ),
          );
        }
        entries.add(
          PopupMenuItem<String>(
            key: const Key('ide-menu-import-new-work'),
            value: '__import_new_work__',
            height: 36,
            child: Row(
              children: <Widget>[
                Icon(YggIcons.importFile, size: 15, color: tokens.inkSecondary),
                const SizedBox(width: 8),
                Text(l10n.ideActionImportNewWork),
              ],
            ),
          ),
        );
        entries.add(
          PopupMenuItem<String>(
            value: '__open_local__',
            height: 36,
            child: Row(
              children: <Widget>[
                Icon(YggIcons.folder, size: 15, color: tokens.inkSecondary),
                const SizedBox(width: 8),
                Text(l10n.ideSwitchProjectOpenFolder),
              ],
            ),
          ),
        );
        entries.add(
          PopupMenuItem<String>(
            key: const Key('ide-menu-back-welcome'),
            value: '__welcome__',
            height: 36,
            child: Row(
              children: <Widget>[
                Icon(YggIcons.home, size: 15, color: tokens.inkSecondary),
                const SizedBox(width: 8),
                Text(l10n.ideBackToWelcome),
              ],
            ),
          ),
        );
        return entries;
      },
      child: Container(
        height: 28,
        padding: const EdgeInsets.symmetric(horizontal: 8),
        decoration: BoxDecoration(
          color: tokens.surfaceSubtle,
          borderRadius: BorderRadius.circular(tokens.radiusSm),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            if (tokens.isGallery)
              YggPixelClusterGlyph(seed: title)
            else
              Icon(YggIcons.work, size: 14, color: tokens.inkSecondary),
            const SizedBox(width: 6),
            ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 160),
              child: Text(
                title,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.titleSmall?.copyWith(
                  fontSize: 12.5,
                  color: tokens.inkPrimary,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            const SizedBox(width: 3),
            Icon(YggIcons.chevronsUpDown, size: 13, color: tokens.inkTertiary),
          ],
        ),
      ),
    );
  }

  AgentProjectTarget? _currentAgentTarget() {
    if (!_isLocalProject &&
        _activeSandboxWorldId != null &&
        _activeSandboxWorldId!.isNotEmpty) {
      return AgentProjectTarget.managedWorld(
        appDataDir: widget.appDataDir,
        worldId: _activeSandboxWorldId!,
      );
    }
    final root = _snapshot?.rootPath ?? _activeRootPath;
    if (root != null && root.trim().isNotEmpty) {
      return AgentProjectTarget.localDirectory(rootPath: root);
    }
    return null;
  }

  String? _buildAgentContextSummary() {
    final parts = <String>[];
    final title = _snapshot?.title;
    if (title != null && title.isNotEmpty) {
      parts.add('project: $title');
    }
    final tab = _layout.activeTab;
    if (tab != null) {
      switch (tab.kind) {
        case WorkbenchTabKind.file:
          if (tab.filePath != null && tab.filePath!.isNotEmpty) {
            parts.add('active_file: ${tab.filePath}');
          }
          break;
        case WorkbenchTabKind.novel:
          parts.add('active_view: novel');
          break;
        case WorkbenchTabKind.play:
          parts.add('active_view: play');
          break;
        case WorkbenchTabKind.visual:
          parts.add('active_view: ${tab.visualTab?.name ?? "worldTree"}');
          break;
      }
    }
    return parts.isEmpty ? null : parts.join('\n');
  }

  Future<void> _handleWorkspaceAssetsChanged() async {
    await _reloadDiskSnapshotPreserveTabs();
    if (!mounted) return;
    setState(() {
      _basemapAssetRevision++;
    });
    await _runInspect();
  }

  void _handleRequestAgentDrawBasemap(String prompt) {
    if (!mounted) return;
    final l10n = AppLocalizations.of(context)!;
    setState(() {
      _agentExpanded = true;
    });
    _agentController.prefillPrompt(prompt);
    _showSnack(l10n.ideMapBasemapAgentPrefilledToast);
  }

  Future<void> _handleWorkspaceMutatedByAgentOrSync() async {
    await _reloadDiskSnapshotPreserveTabs();
    await _runInspect();
    if (!mounted) return;
    final playSession = _playController.session;
    final shouldSyncLocalPlay =
        _isLocalProject &&
        _snapshot != null &&
        playSession != null &&
        playSession.currentFloor == 0 &&
        playSession.pendingGrowthCount == 0;
    setState(() {
      _basemapAssetRevision++;
      _writeReloadGeneration++;
      if (!shouldSyncLocalPlay) {
        _playReloadGeneration++;
      }
    });
    if (_visuals != null && !_visualsLoading) {
      unawaited(_loadWorldVisuals());
    }
    if (shouldSyncLocalPlay) {
      unawaited(_ensureEmbeddedWorldSession(reload: true));
    }
  }

  Future<void> _openFileFromAgent(String relPath) async {
    if (!_allFiles.containsKey(relPath)) {
      await _reloadDiskSnapshotPreserveTabs();
    }
    if (!mounted) return;
    if (_allFiles.containsKey(relPath)) {
      await _openFileTab(relPath);
    }
  }

  void _handleSelectSidebarSection(WorkbenchSidebarSection section) {
    if (_sidebarExpanded && _sidebarSection == section) {
      setState(() => _sidebarExpanded = false);
      return;
    }
    setState(() {
      _sidebarSection = section;
      _sidebarExpanded = true;
    });
    if (section == WorkbenchSidebarSection.novel) {
      _openNovelTab();
    } else if (section == WorkbenchSidebarSection.play) {
      _openPlayTab();
    }
  }

  Widget _buildWorkbenchBody(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final activeTab = _layout.activeTab;
    final activeVisual = activeTab?.kind == WorkbenchTabKind.visual
        ? activeTab?.visualTab
        : null;
    final agentTarget = _currentAgentTarget();

    return LayoutBuilder(
      builder: (BuildContext ctx, BoxConstraints constraints) {
        final totalWidth = constraints.maxWidth;
        final safeSidebarWidth = _sidebarExpanded
            ? _sidebarWidth.clamp(
                180.0,
                (totalWidth * 0.30).clamp(180.0, 380.0),
              )
            : 0.0;
        final maxAgentBudget = (totalWidth - 56.0 - safeSidebarWidth - 240.0)
            .clamp(240.0, 520.0);
        final safeAgentWidth = _agentWidth.clamp(240.0, maxAgentBudget);

        return Row(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            // 56px 左侧主导航轨（小说 / 游玩 / 世界 / 文件 / 工具，5 项行为完全一致）
            WorkbenchNavRail(
              activeSidebarSection: _sidebarSection,
              sidebarExpanded: _sidebarExpanded,
              onSelectSidebarSection: _handleSelectSidebarSection,
            ),
            // 可折叠/调宽左侧面板（小说目录 / 游玩 / 世界 / 文件 / 工具）
            if (_sidebarExpanded) ...<Widget>[
              SizedBox(
                width: safeSidebarWidth,
                child: _buildSidebarDrawer(context, activeVisual),
              ),
              _ShellDivider(
                vertical: true,
                onDrag: (double delta) {
                  setState(() {
                    _sidebarWidth = (_sidebarWidth + delta).clamp(180.0, 380.0);
                  });
                },
              ),
            ],
            // 中心自由多窗格区 + 可折叠底部面板
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  Expanded(
                    child: _activeToolDiff != null && _lastToolRun != null
                        ? _buildToolDiffOverlay(context, l10n)
                        : WorkbenchPaneTreeView(
                            layout: _layout,
                            tabTitleBuilder: (WorkbenchTab t) =>
                                _tabTitle(l10n, t),
                            tabIconBuilder: _tabIcon,
                            isTabDirty: (WorkbenchTab t) {
                              if (t.kind != WorkbenchTabKind.file ||
                                  t.filePath == null) {
                                return false;
                              }
                              return _fileBuffers[t.filePath!]?.isDirty ??
                                  false;
                            },
                            contentBuilder: _buildPaneTabContent,
                            onFocusPane: (String paneId) => setState(() {
                              _layout = _layout.focusPane(paneId);
                            }),
                            onSelectTab: (String paneId, String tabId) {
                              setState(() {
                                _activeToolDiff = null;
                                _layout = _layout.selectTab(paneId, tabId);
                              });
                            },
                            onCloseTab: _closeTabInPane,
                            onCloseOtherTabs: _closeOtherTabsInPane,
                            onSplitPane:
                                (String paneId, Axis axis, {String? tabId}) {
                                  setState(() {
                                    _layout = _layout.splitPane(
                                      paneId,
                                      axis: axis,
                                      tabId: tabId,
                                    );
                                  });
                                },
                            onClosePane: _closePane,
                            onMoveTab:
                                (
                                  String fromPaneId,
                                  String tabId,
                                  String toPaneId,
                                  WorkbenchDropZone zone,
                                ) {
                                  setState(() {
                                    _layout = _layout.moveTab(
                                      fromPaneId: fromPaneId,
                                      tabId: tabId,
                                      toPaneId: toPaneId,
                                      zone: zone,
                                    );
                                  });
                                },
                            onUpdateSplitRatio: (String splitId, double ratio) {
                              setState(() {
                                _layout = _layout.updateSplitRatio(
                                  splitId,
                                  ratio,
                                );
                              });
                            },
                          ),
                  ),
                  if (_bottomExpanded) ...<Widget>[
                    _ShellDivider(
                      vertical: false,
                      onDrag: (double delta) {
                        setState(() {
                          _bottomHeight = (_bottomHeight - delta).clamp(
                            120.0,
                            420.0,
                          );
                        });
                      },
                    ),
                    SizedBox(
                      height: _bottomHeight,
                      child: IdeBottomPanel(
                        activeTab: _bottomTab,
                        onTabChanged: (IdeBottomTab tab) {
                          setState(() => _bottomTab = tab);
                          if (tab == IdeBottomTab.terminal &&
                              _terminalSessions.isEmpty) {
                            _spawnTerminalSession(focusDock: true);
                          }
                        },
                        diagnostics: _inspection.diagnostics,
                        toolRun: _lastToolRun,
                        onJumpToDiagnostic: (IdeDiagnostic d) {
                          if (d.file.isNotEmpty) {
                            _openFileTab(d.file, jumpToLine: d.line);
                          }
                        },
                        onInspectToolDiff: (IdeBatchDiffItem item) {
                          setState(() => _activeToolDiff = item);
                        },
                        onApplyToolRun: _applyLastToolRun,
                        onClearToolRun: () => setState(() {
                          _lastToolRun = null;
                          _activeToolDiff = null;
                        }),
                        onCollapse: () =>
                            setState(() => _bottomExpanded = false),
                        onSendToTerminal: _handleSendDiagnosticToTerminal,
                        isInspecting: _inspecting,
                        onRefreshDiagnostics: () async {
                          await _reloadDiskSnapshotPreserveTabs();
                          if (!mounted) return;
                          await _runInspect();
                        },
                        showTerminalTab: true,
                        terminalCount: _terminalSessions.length,
                        terminalSessions: _terminalSessions,
                        activeTerminalId: _activeTerminalId,
                        onSelectTerminalSession: (String id) =>
                            setState(() => _activeTerminalId = id),
                        onCreateTerminalSession: () =>
                            _spawnTerminalSession(focusDock: true),
                        onCloseTerminalSession: _closeTerminalSession,
                        terminalChild: IdeTerminalDock(
                          sessions: _terminalSessions,
                          activeSessionId: _activeTerminalId,
                          embeddedInBottomPanel: true,
                          onSelectSession: (String id) =>
                              setState(() => _activeTerminalId = id),
                          onCreateSession: () =>
                              _spawnTerminalSession(focusDock: true),
                          onCloseSession: _closeTerminalSession,
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
            // 右侧可收折调宽内置 AI 助手面板（通过 Offstage 保活，收折不中断运行中对话与历史）
            if (agentTarget != null) ...<Widget>[
              if (_agentExpanded)
                _ShellDivider(
                  vertical: true,
                  onDrag: (double delta) {
                    setState(() {
                      _agentWidth = (_agentWidth - delta).clamp(300.0, 520.0);
                    });
                  },
                ),
              Offstage(
                offstage: !_agentExpanded,
                child: SizedBox(
                  width: safeAgentWidth,
                  child: AgentAssistantPanel(
                    gateway: widget.gateway,
                    appDataDir: widget.appDataDir,
                    target: agentTarget,
                    settings: _settings,
                    onOpenSettings: _openSettings,
                    controller: _agentController,
                    onSettingsUpdated: _handleSettingsUpdated,
                    projectContextSummaryBuilder: _buildAgentContextSummary,
                    onOpenFile: _openFileFromAgent,
                    onWorkspaceMutated: _handleWorkspaceMutatedByAgentOrSync,
                    onCollapse: () => setState(() => _agentExpanded = false),
                    isVisible: _agentExpanded,
                    initialTurns: widget.initialAgentTurns,
                  ),
                ),
              ),
            ],
          ],
        );
      },
    );
  }

  Widget _buildSidebarDrawer(BuildContext context, IdeVisualTab? activeVisual) {
    switch (_sidebarSection) {
      case WorkbenchSidebarSection.novel:
        return WorkbenchNovelDrawer(
          controller: _novelController,
          onEnsureNovelTab: _openNovelTab,
          onCollapse: () => setState(() => _sidebarExpanded = false),
        );
      case WorkbenchSidebarSection.play:
        return WorkbenchPlayDrawer(
          controller: _playController,
          onEnsurePlayTab: _openPlayTab,
          onHotReloadWorldbook: _isLocalProject
              ? () => _ensureEmbeddedWorldSession(reload: true)
              : null,
          onCollapse: () => setState(() => _sidebarExpanded = false),
        );
      case WorkbenchSidebarSection.world:
        return WorkbenchWorldDrawer(
          activeVisualTab: activeVisual,
          onOpenVisual: (IdeVisualTab t) => _openVisualTab(t),
          onSplitVisualRight: (IdeVisualTab t) =>
              _openVisualTab(t, splitRight: true),
          onRefreshVisuals: _loadWorldVisuals,
          onCollapse: () => setState(() => _sidebarExpanded = false),
        );
      case WorkbenchSidebarSection.files:
        return IdeExplorer(
          nodes: _nodes,
          activeFilePath: _activeFileBuffer?.path,
          dirtyPaths: _fileBuffers.values
              .where((b) => b.isDirty)
              .map((b) => b.path)
              .toSet(),
          inspection: _inspection,
          onOpenFile: (String p) => _openFileTab(p),
          onCreateEntity: _showNewEntityDialog,
          onRenameFile: _promptRenameFile,
          onDeleteFile: _confirmDeleteFile,
          onOpenDiff: (String p) =>
              _openFileTab(p, preferredViewMode: IdeEditorViewMode.diff),
          onRefresh: () async {
            await _reloadDiskSnapshotPreserveTabs();
            await _runInspect();
          },
          onCollapse: () => setState(() => _sidebarExpanded = false),
          onImportSources: () => unawaited(_importSourceMaterials()),
          onRevealFolder:
              isDesktopPlatform() || widget.onRevealFolderOverride != null
              ? () => unawaited(_revealWorkspaceFolder())
              : null,
          revealSourcesRevision: _revealSourcesRevision,
        );
      case WorkbenchSidebarSection.tools:
        return WorkbenchToolsDrawer(
          onInspectNow: _runInspect,
          onNewEntity: _showNewEntityDialog,
          onFormatPreview: _runFullFormatPreview,
          onMigratePreview: _runMigratePreview,
          onImportCard: _importOldCardHere,
          onImportStPreset: () => unawaited(_openImportStPresetFromWorkbench()),
          onManagePresets: () => unawaited(_openManagePresetsFromWorkbench()),
          onCanonizeChat: () => unawaited(_openIdeCanonizeDialog()),
          onExportPng: () => _exportLocalProject(asPng: true),
          onExportZip: () => _exportLocalProject(asPng: false),
          onToggleTerminal: _toggleBottomTerminal,
          onCollapse: () => setState(() => _sidebarExpanded = false),
        );
    }
  }

  Widget _buildToolDiffOverlay(BuildContext context, AppLocalizations l10n) {
    final item = _activeToolDiff!;
    final toolName = _lastToolRun!.toolKind == 'migrate'
        ? l10n.ideToolMigrateName
        : l10n.ideToolFormatName;
    return IdeDiffViewer(
      before: item.before,
      after: item.after,
      leftLabel: l10n.ideDiffLeftBefore,
      rightLabel: l10n.ideDiffRightAfter,
      headerTitle: l10n.ideDiffTitleToolPreview(toolName, item.path),
      applyLabel: l10n.ideToolApplyAll,
      onApply: _lastToolRun!.applied ? null : _applyLastToolRun,
      onDiscard: () => setState(() => _activeToolDiff = null),
    );
  }

  Widget _buildPaneTabContent(
    BuildContext context,
    PaneLeaf pane,
    WorkbenchTab tab,
  ) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    switch (tab.kind) {
      case WorkbenchTabKind.novel:
        return _buildEmbeddedNovelPane(context, l10n, tokens);
      case WorkbenchTabKind.play:
        return _buildEmbeddedPlayPane(context, l10n, tokens);
      case WorkbenchTabKind.visual:
        final visTab = tab.visualTab ?? IdeVisualTab.worldTree;
        return IdeVisualsHub(
          key: ValueKey<String>('pane-visual-${pane.paneId}-${visTab.name}'),
          activeTab: visTab,
          onTabChanged: (IdeVisualTab next) => _openWorkbenchTab(
            WorkbenchTab.visual(next),
            targetPaneId: pane.paneId,
          ),
          visuals: _visuals,
          loading: _visualsLoading,
          error: _visualsError,
          onRefresh: _loadWorldVisuals,
          gateway: widget.gateway,
          filesProvider: _effectiveFilesForInspect,
          onOpenSource: (String file, int line) {
            if (file.isNotEmpty) {
              // 在其他窗格已存在时优先于另一窗格打开源码，否则在当前窗格打开
              final other = _layout.findOtherPaneId(pane.paneId);
              _openFileTab(
                file,
                jumpToLine: line,
                targetPaneId: other ?? pane.paneId,
              );
            }
          },
          onSaveSpatialFiles: _handleSaveSpatialFiles,
          workspaceRootPath: _snapshot?.rootPath ?? _activeRootPath,
          workspaceNodes: _nodes,
          basemapAssetRevision: _basemapAssetRevision,
          onWorkspaceAssetsChanged: _handleWorkspaceAssetsChanged,
          onRequestAgentDrawBasemap: _handleRequestAgentDrawBasemap,
          activeNovelLocationId: _novelController.activeChapterLocation,
          activeNovelTime: _novelController.activeChapterTime,
          hasActiveNovelChapter: _novelController.hasActiveChapter,
          onSetNovelChapterLocation: _handleSetNovelChapterLocation,
          activePlayLocationId: _playController.activeLocationId,
          activePlayPresentIds: _playController.presentCharacterIds,
          visitedLocations: null,
          onPlayTravelTo: _handlePlayTravelFromMap,
          showTabBar: false,
        );
      case WorkbenchTabKind.file:
        final path = tab.filePath ?? '';
        final buf = _ensureFileBuffer(path);
        return _buildFileEditorPane(context, l10n, tokens, pane, buf);
    }
  }

  Widget _buildEmbeddedNovelPane(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    return Container(
      key: const Key('ide-embedded-write-stage'),
      color: tokens.canvas,
      child: _preparingLocalWorld || _embeddedWorldId == null
          ? Center(
              child: _localWorldError != null
                  ? Text(
                      _localWorldError!,
                      style: TextStyle(color: tokens.semanticError),
                    )
                  : Column(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        CircularProgressIndicator(
                          strokeWidth: 2,
                          color: tokens.accentPrimary,
                        ),
                        const SizedBox(height: 10),
                        Text(
                          l10n.ideLocalModePreparing,
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                    ),
            )
          : NovelPage(
              key: ValueKey<String>(
                'ide-write-${_embeddedWorldId!}-$_writeReloadGeneration',
              ),
              gateway: widget.gateway,
              appDataDir: widget.appDataDir,
              worldId: _embeddedWorldId!,
              settings: _settings,
              onSettingsUpdated: _handleSettingsUpdated,
              themeMode: widget.themeMode,
              onToggleTheme: widget.onToggleTheme,
              embeddedInIde: true,
              controller: _novelController,
              onHeaderStateChanged: (NovelHeaderState next) {
                if (!mounted || next == _novelHeaderState) return;
                setState(() => _novelHeaderState = next);
              },
              onStartPlayFromChapter: (_) {
                setState(() => _playReloadGeneration++);
                _openPlayTab();
              },
              onWorldbookMutated: _handleWorkspaceMutatedByAgentOrSync,
            ),
    );
  }

  Widget _buildEmbeddedPlayPane(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    return Container(
      key: const Key('ide-embedded-play-stage'),
      color: tokens.canvas,
      child: _preparingLocalWorld || _embeddedWorldId == null
          ? Center(
              child: _localWorldError != null
                  ? Text(
                      _localWorldError!,
                      style: TextStyle(color: tokens.semanticError),
                    )
                  : Column(
                      mainAxisSize: MainAxisSize.min,
                      children: <Widget>[
                        CircularProgressIndicator(
                          strokeWidth: 2,
                          color: tokens.accentPrimary,
                        ),
                        const SizedBox(height: 10),
                        Text(
                          l10n.ideLocalModePreparing,
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                    ),
            )
          : PlayPage(
              key: ValueKey<String>(
                'ide-play-${_embeddedWorldId!}-$_playReloadGeneration',
              ),
              gateway: widget.gateway,
              appDataDir: widget.appDataDir,
              worldId: _embeddedWorldId!,
              settings: _settings,
              onSettingsUpdated: _handleSettingsUpdated,
              themeMode: widget.themeMode,
              onToggleTheme: widget.onToggleTheme,
              embeddedInIde: true,
              controller: _playController,
              onFocusPlaySidebar: () {
                setState(() {
                  _sidebarExpanded = true;
                  _sidebarSection = WorkbenchSidebarSection.play;
                });
              },
              onHotReloadWorldbook: _isLocalProject
                  ? () => _ensureEmbeddedWorldSession(reload: true)
                  : null,
              onHeaderStateChanged: (PlayHeaderState next) {
                if (!mounted || next == _playHeaderState) return;
                setState(() => _playHeaderState = next);
              },
            ),
    );
  }

  Widget _buildFileEditorPane(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    PaneLeaf pane,
    _IdeFileBufferState buf,
  ) {
    final isSourceMaterial = YggIdeSchema.isSourceMaterialPath(buf.path);
    Widget editorBody;
    if (isSourceMaterial && buf.viewMode != IdeEditorViewMode.diff) {
      final scroll = _scrollFor(pane.paneId, buf.path);
      editorBody = Container(
        key: const Key('ide-source-readonly-viewer'),
        color: tokens.canvas,
        width: double.infinity,
        child: Scrollbar(
          controller: scroll,
          child: SingleChildScrollView(
            controller: scroll,
            padding: const EdgeInsets.all(16),
            child: SelectableText(
              buf.controller.text,
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                fontSize: 13.5,
                height: 1.75,
                color: tokens.inkPrimary,
              ),
            ),
          ),
        ),
      );
    } else if (buf.viewMode == IdeEditorViewMode.form) {
      final model = buf.formModel;
      if (model == null) {
        editorBody = Center(
          child: CircularProgressIndicator(color: tokens.accentPrimary),
        );
      } else {
        editorBody = IdeEntityFormView(
          formModel: model,
          symbols: _inspection.symbols,
          onFormMutated: (IdeEntityFormModel m) => _onFormMutated(buf, m),
          onBackToYaml: () => _switchViewMode(buf, IdeEditorViewMode.yaml),
        );
      }
    } else if (buf.viewMode == IdeEditorViewMode.diff) {
      editorBody = IdeDiffViewer(
        before: buf.externalDiskPreview ?? buf.diskContent,
        after: buf.controller.text,
        leftLabel: l10n.ideDiffLeftDisk,
        rightLabel: l10n.ideDiffRightBuffer,
        headerTitle: l10n.ideDiffTitleDiskVsBuffer,
        onApply: buf.isDirty ? () => _saveBuffer(buf) : null,
        onDiscard: buf.isDirty
            ? () {
                setState(() {
                  buf.controller.text = buf.diskContent;
                });
                _scheduleInspect();
              }
            : null,
      );
    } else {
      editorBody = IdeYamlEditor(
        key: ValueKey<String>('yaml-editor-${pane.paneId}-${buf.path}'),
        filePath: buf.path,
        controller: buf.controller,
        scrollController: _scrollFor(pane.paneId, buf.path),
        diagnostics: _inspection.diagnosticsForFile(buf.path),
        symbols: _inspection.symbols,
        references: _inspection.references,
        softWrap: _softWrap,
        highlightedLine: buf.highlightedLine,
        actions: buf.yamlActions,
        onChanged: (String nextText) {
          setState(() {});
          _scheduleInspect();
        },
        onSaveShortcut: () => _saveBuffer(buf),
        onJumpToSymbol: (String file, int line) {
          _openFileTab(file, jumpToLine: line, targetPaneId: pane.paneId);
        },
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        if (buf.externalChanged)
          Container(
            key: const Key('ide-external-change-banner'),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            decoration: BoxDecoration(
              color: tokens.semanticWarningSoft,
              border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
            ),
            child: Row(
              children: <Widget>[
                Icon(YggIcons.warning, size: 14, color: tokens.semanticWarning),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    l10n.ideExternalChangeBanner,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: tokens.inkPrimary,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ),
                TextButton(
                  onPressed: () {
                    final disk = buf.externalDiskPreview ?? buf.diskContent;
                    setState(() {
                      buf.diskContent = disk;
                      buf.controller.text = disk;
                      buf.externalChanged = false;
                      buf.externalDiskPreview = null;
                    });
                  },
                  child: Text(l10n.ideExternalReload),
                ),
                TextButton(
                  onPressed: () => setState(() => buf.externalChanged = false),
                  child: Text(l10n.ideExternalKeep),
                ),
                TextButton(
                  onPressed: () =>
                      setState(() => buf.viewMode = IdeEditorViewMode.diff),
                  child: Text(l10n.ideExternalViewDiff),
                ),
              ],
            ),
          ),
        // 统一紧凑文件工具条（YAML | 表单 | Diff 紧凑分段条 + 窄窗格零溢出动作组）
        _buildFileActionBar(context, l10n, tokens, buf),
        Expanded(child: editorBody),
      ],
    );
  }

  Widget _buildFileActionBar(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    _IdeFileBufferState buf,
  ) {
    final isSourceMaterial = YggIdeSchema.isSourceMaterialPath(buf.path);
    final isPlainTextOnly =
        isSourceMaterial ||
        buf.path.toLowerCase().endsWith('.md') ||
        YggIdeSchema.isSvgPath(buf.path);
    final modeSegment = YggSegmentedControl<IdeEditorViewMode>(
      compact: true,
      value: isPlainTextOnly && buf.viewMode == IdeEditorViewMode.form
          ? IdeEditorViewMode.yaml
          : buf.viewMode,
      onChanged: (IdeEditorViewMode m) => _switchViewMode(buf, m),
      options: <YggSegmentedOption<IdeEditorViewMode>>[
        YggSegmentedOption<IdeEditorViewMode>(
          value: IdeEditorViewMode.yaml,
          label: l10n.ideViewYaml,
          itemKey: const Key('ide-view-yaml-btn'),
        ),
        if (!isPlainTextOnly)
          YggSegmentedOption<IdeEditorViewMode>(
            value: IdeEditorViewMode.form,
            label: l10n.ideViewForm,
            itemKey: const Key('ide-view-form-btn'),
          ),
        YggSegmentedOption<IdeEditorViewMode>(
          value: IdeEditorViewMode.diff,
          label: l10n.ideViewDiff,
          itemKey: const Key('ide-view-diff-btn'),
        ),
      ],
    );

    return Container(
      key: const Key('ide-editor-action-bar'),
      height: 34,
      padding: const EdgeInsets.symmetric(horizontal: 10),
      decoration: BoxDecoration(
        color: tokens.surface,
        border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
      ),
      child: LayoutBuilder(
        builder: (BuildContext ctx, BoxConstraints box) {
          final showBreadcrumb = box.maxWidth >= 660;
          final compactActions = box.maxWidth < 520;
          return Row(
            children: <Widget>[
              modeSegment,
              if (showBreadcrumb) ...<Widget>[
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    buf.path,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: yggMonoTextStyle(
                      base: Theme.of(context).textTheme.labelSmall,
                      platform: Theme.of(context).platform,
                      color: tokens.inkSecondary,
                    ),
                  ),
                ),
              ] else
                const Spacer(),
              const SizedBox(width: 6),
              if (!isSourceMaterial &&
                  buf.viewMode == IdeEditorViewMode.yaml) ...<Widget>[
                YggChromeIconButton(
                  key: const Key('ide-soft-wrap-toggle'),
                  icon: YggIcons.wrapText,
                  tooltip: l10n.ideActionSoftWrap,
                  active: _softWrap,
                  size: 26,
                  iconSize: 14,
                  onPressed: () => setState(() => _softWrap = !_softWrap),
                ),
                YggChromeIconButton(
                  key: const Key('ide-yaml-autocomplete-btn'),
                  icon: YggIcons.autocomplete,
                  tooltip: l10n.ideActionAutocomplete,
                  size: 26,
                  iconSize: 14,
                  onPressed: buf.yamlActions.triggerAutocomplete,
                ),
                YggChromeIconButton(
                  key: const Key('ide-yaml-gotodef-btn'),
                  icon: YggIcons.gotoDef,
                  tooltip: '${l10n.ideActionGotoDef} (F12)',
                  size: 26,
                  iconSize: 14,
                  onPressed: buf.yamlActions.triggerGotoDefinition,
                ),
              ],
              YggChromeIconButton(
                key: const Key('ide-format-file-button'),
                icon: YggIcons.format,
                tooltip: l10n.ideActionFormatFile,
                size: 26,
                iconSize: 14,
                onPressed: isSourceMaterial ? null : () => _formatBuffer(buf),
              ),
              const SizedBox(width: 4),
              if (compactActions)
                YggChromeIconButton(
                  key: const Key('ide-save-file-button'),
                  icon: YggIcons.save,
                  tooltip: buf.isDirty
                      ? l10n.ideActionSave
                      : l10n.ideActionSaved,
                  active: buf.isDirty && !isSourceMaterial,
                  size: 26,
                  iconSize: 14,
                  onPressed: !isSourceMaterial && buf.isDirty
                      ? () => _saveBuffer(buf)
                      : null,
                )
              else
                FilledButton.icon(
                  key: const Key('ide-save-file-button'),
                  style: FilledButton.styleFrom(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 4,
                    ),
                    minimumSize: Size.zero,
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    backgroundColor: !isSourceMaterial && buf.isDirty
                        ? tokens.accentPrimary
                        : tokens.surfaceSubtle,
                    foregroundColor: !isSourceMaterial && buf.isDirty
                        ? Theme.of(context).colorScheme.onPrimary
                        : tokens.inkSecondary,
                  ),
                  onPressed: !isSourceMaterial && buf.isDirty
                      ? () => _saveBuffer(buf)
                      : null,
                  icon: const Icon(YggIcons.save, size: 12.5),
                  label: Text(
                    buf.isDirty ? l10n.ideActionSave : l10n.ideActionSaved,
                    style: const TextStyle(fontSize: 11),
                  ),
                ),
            ],
          );
        },
      ),
    );
  }
}

class _ShellDivider extends StatelessWidget {
  const _ShellDivider({required this.vertical, required this.onDrag});

  final bool vertical;
  final ValueChanged<double> onDrag;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return MouseRegion(
      cursor: vertical
          ? SystemMouseCursors.resizeColumn
          : SystemMouseCursors.resizeRow,
      child: GestureDetector(
        behavior: HitTestBehavior.translucent,
        onHorizontalDragUpdate: vertical
            ? (DragUpdateDetails d) => onDrag(d.delta.dx)
            : null,
        onVerticalDragUpdate: !vertical
            ? (DragUpdateDetails d) => onDrag(d.delta.dy)
            : null,
        child: Container(
          width: vertical ? 5 : double.infinity,
          height: vertical ? double.infinity : 5,
          alignment: Alignment.center,
          child: Container(
            width: vertical ? 1 : double.infinity,
            height: vertical ? double.infinity : 1,
            color: tokens.borderSubtle,
          ),
        ),
      ),
    );
  }
}

class _NewEntityInput {
  const _NewEntityInput({
    required this.kind,
    required this.id,
    required this.name,
    required this.library,
    required this.groupId,
  });

  final String kind;
  final String id;
  final String name;
  final String library;
  final String groupId;
}

class _NewEntityDialog extends StatefulWidget {
  const _NewEntityDialog({required this.l10n});

  final AppLocalizations l10n;

  @override
  State<_NewEntityDialog> createState() => _NewEntityDialogState();
}

class _NewEntityDialogState extends State<_NewEntityDialog> {
  String _kind = YggIdeSchema.kindEvent;
  final TextEditingController _idCtrl = TextEditingController();
  final TextEditingController _nameCtrl = TextEditingController();
  final TextEditingController _libCtrl = TextEditingController(
    text: YggIdeSchema.defaultLibraryLocation,
  );
  final TextEditingController _groupCtrl = TextEditingController();

  @override
  void dispose() {
    _idCtrl.dispose();
    _nameCtrl.dispose();
    _libCtrl.dispose();
    _groupCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = widget.l10n;
    final kinds = <(String, String)>[
      (YggIdeSchema.kindEvent, l10n.ideEntityKindEvent),
      (YggIdeSchema.kindChain, l10n.ideEntityKindChain),
      (YggIdeSchema.kindGroup, l10n.ideEntityKindGroup),
      (YggIdeSchema.kindProfile, l10n.ideEntityKindProfile),
      (YggIdeSchema.kindEntry, l10n.ideEntityKindEntry),
      (YggIdeSchema.kindWorldline, l10n.ideEntityKindWorldline),
      (YggIdeSchema.kindOpeningPlan, l10n.ideEntityKindOpeningPlan),
      (YggIdeSchema.kindFace, l10n.ideEntityKindFace),
    ];

    return AlertDialog(
      title: Text(l10n.ideNewEntityDialogTitle),
      content: SizedBox(
        width: 420,
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              DropdownButtonFormField<String>(
                key: const Key('ide-new-entity-kind'),
                initialValue: _kind,
                decoration: InputDecoration(
                  labelText: l10n.ideNewEntityKindLabel,
                  border: const OutlineInputBorder(),
                  isDense: true,
                ),
                items: kinds
                    .map(
                      (k) => DropdownMenuItem<String>(
                        value: k.$1,
                        child: Text(k.$2),
                      ),
                    )
                    .toList(),
                onChanged: (String? v) {
                  if (v != null) setState(() => _kind = v);
                },
              ),
              const SizedBox(height: 12),
              TextField(
                key: const Key('ide-new-entity-id'),
                controller: _idCtrl,
                autofocus: true,
                decoration: InputDecoration(
                  labelText: l10n.ideNewEntityIdLabel,
                  hintText: l10n.ideNewEntityIdHint,
                  border: const OutlineInputBorder(),
                  isDense: true,
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                key: const Key('ide-new-entity-name'),
                controller: _nameCtrl,
                decoration: InputDecoration(
                  labelText: l10n.ideNewEntityNameLabel,
                  border: const OutlineInputBorder(),
                  isDense: true,
                ),
              ),
              if (_kind == YggIdeSchema.kindEntry) ...<Widget>[
                const SizedBox(height: 12),
                TextField(
                  controller: _libCtrl,
                  decoration: InputDecoration(
                    labelText: l10n.ideNewEntityLibraryLabel,
                    border: const OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ],
              if (_kind == YggIdeSchema.kindProfile) ...<Widget>[
                const SizedBox(height: 12),
                TextField(
                  controller: _groupCtrl,
                  decoration: InputDecoration(
                    labelText: l10n.ideNewEntityGroupLabel,
                    border: const OutlineInputBorder(),
                    isDense: true,
                  ),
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
          key: const Key('ide-new-entity-submit'),
          onPressed: () {
            final id = _idCtrl.text.trim();
            if (id.isEmpty && _kind != YggIdeSchema.kindFace) return;
            Navigator.of(context).pop(
              _NewEntityInput(
                kind: _kind,
                id: id,
                name: _nameCtrl.text.trim(),
                library: _libCtrl.text.trim(),
                groupId: _groupCtrl.text.trim(),
              ),
            );
          },
          child: Text(l10n.ideNewEntityCreateAction),
        ),
      ],
    );
  }
}
