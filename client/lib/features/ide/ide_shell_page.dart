import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/ide_models.dart';
import '../../theme/ygg_tokens.dart';
import '../../utils/filename_utils.dart';
import '../settings/settings_page.dart';
import 'ide_bottom_panel.dart';
import 'ide_command_palette.dart';
import 'ide_diff_viewer.dart';
import 'ide_entity_form.dart';
import 'ide_explorer.dart';
import 'ide_yaml_editor.dart';

enum IdeEditorViewMode { yaml, form, diff }

/// 单个打开的编辑器标签页状态（切签保活：保留滚动位置、光标、未保存缓冲与子视图模式）。
class _IdeTabState {
  _IdeTabState({
    required this.path,
    required this.diskContent,
    required Set<String> knownSymbolTokens,
  }) : controller = YggYamlTextController(
         text: diskContent,
         knownSymbolTokens: knownSymbolTokens,
       ),
       scrollController = ScrollController();

  final String path;
  String diskContent;
  final YggYamlTextController controller;
  final ScrollController scrollController;
  IdeEditorViewMode viewMode = IdeEditorViewMode.yaml;
  IdeEntityFormModel? formModel;
  bool externalChanged = false;
  String? externalDiskPreview;
  int? highlightedLine;

  bool get isDirty => controller.text != diskContent;

  void dispose() {
    controller.dispose();
    scrollController.dispose();
  }
}

/// 桌面全新 UI 世界树 IDE 主工作台（第 4A 波）：
/// - 单层紧凑顶部命令栏（44px）+ 居中 ⌘P/Ctrl+P 语义跳转框 + 实时检查胶囊 + 规范工具菜单
/// - 可拖拽调宽/收折三区 Dock（左资源管理器 180–440px / 中心多标签主舞台 / 底部诊断与工具输出面板 120–420px）
/// - 纯 Dart 专精 YAML 编辑器 + 结构化表单 + 双列 Diff 三视图无损双切
/// - 本地项目目录原子读写与轻量外部变更轮询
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
    this.initialSnapshot,
    this.initialInspection,
    this.initialOpenFile,
    this.initialOpenFiles,
    this.initialViewMode,
    this.initialBottomExpanded = true,
    this.enableExternalPolling = true,
    this.onSendDiagnosticToTerminal,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final AppSettings settings;
  final ValueChanged<AppSettings> onSettingsUpdated;
  final ThemeMode themeMode;
  final VoidCallback onToggleTheme;
  final String? initialRootPath;
  final String? initialSandboxWorldId;
  final IdeWorkspaceSnapshot? initialSnapshot;
  final IdeInspectionResult? initialInspection;
  final String? initialOpenFile;
  final List<String>? initialOpenFiles;
  final IdeEditorViewMode? initialViewMode;
  final bool initialBottomExpanded;
  final bool enableExternalPolling;

  /// 为第 4B 波内置多终端预留的诊断转发槽位。
  final ValueChanged<IdeDiagnostic>? onSendDiagnosticToTerminal;

  @override
  State<IdeShellPage> createState() => _IdeShellPageState();
}

class _IdeShellPageState extends State<IdeShellPage> {
  IdeWorkspaceSnapshot? _snapshot;
  IdeInspectionResult _inspection = IdeInspectionResult.empty();
  Map<String, String> _allFiles = <String, String>{};
  Map<String, String> _fingerprints = <String, String>{};
  List<IdeFileNode> _nodes = const <IdeFileNode>[];

  final List<_IdeTabState> _tabs = <_IdeTabState>[];
  String? _activeTabPath;

  bool _loading = true;
  bool _inspecting = false;
  String? _loadError;

  // 三区 Dock 尺寸与折叠状态
  bool _explorerExpanded = true;
  double _explorerWidth = 260;
  bool _bottomExpanded = true;
  double _bottomHeight = 220;
  IdeBottomTab _bottomTab = IdeBottomTab.diagnostics;

  // 编辑器偏好
  bool _softWrap = true;

  // 批量规范工具（format / migrate）预览状态
  IdeToolRunResult? _lastToolRun;
  IdeBatchDiffItem? _activeToolDiff;

  Timer? _inspectDebounce;
  Timer? _pollTimer;

  @override
  void initState() {
    super.initState();
    _bottomExpanded = widget.initialBottomExpanded;
    if (widget.initialSnapshot != null) {
      _applyLoadedSnapshot(widget.initialSnapshot!);
      if (widget.initialInspection != null) {
        _inspection = widget.initialInspection!;
        _syncSymbolTokensToTabs();
      } else {
        _runInspect();
      }
      _loading = false;
      if (widget.initialOpenFiles != null) {
        for (final path in widget.initialOpenFiles!) {
          if (_allFiles.containsKey(path)) {
            _openFileTab(path);
          }
        }
      }
      if (widget.initialOpenFile != null &&
          _allFiles.containsKey(widget.initialOpenFile)) {
        _openFileTab(
          widget.initialOpenFile!,
          preferredViewMode: widget.initialViewMode,
        );
      }
      _startExternalPollingIfNeeded();
    } else {
      _loadWorkspace();
    }
  }

  @override
  void dispose() {
    _inspectDebounce?.cancel();
    _pollTimer?.cancel();
    for (final tab in _tabs) {
      tab.dispose();
    }
    super.dispose();
  }

  Set<String> get _knownSymbolTokens {
    final set = <String>{};
    for (final s in _inspection.symbols) {
      if (s.shortId.isNotEmpty) set.add(s.shortId);
      if (s.id.isNotEmpty) set.add(s.id);
    }
    return set;
  }

  void _syncSymbolTokensToTabs() {
    final tokens = _knownSymbolTokens;
    for (final tab in _tabs) {
      tab.controller.knownSymbolTokens = tokens;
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
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final String raw;
      if (widget.initialSandboxWorldId != null) {
        raw = await widget.gateway.workspaceOpenSandboxWorld(
          appDataDir: widget.appDataDir,
          worldId: widget.initialSandboxWorldId!,
        );
      } else {
        raw = await widget.gateway.workspaceOpenLocal(
          appDataDir: widget.appDataDir,
          rootPath: widget.initialRootPath ?? '',
        );
      }
      final snap = IdeWorkspaceSnapshot.parse(raw);
      if (!mounted) return;
      setState(() {
        _applyLoadedSnapshot(snap);
        _loading = false;
      });
      await _runInspect();

      // 若指定初始打开文件，则直开；否则默认打开第一个典型事件或卡面文件，让工作台开箱即充实
      final target = widget.initialOpenFile != null &&
              _allFiles.containsKey(widget.initialOpenFile)
          ? widget.initialOpenFile
          : _pickDefaultInitialFile();
      if (target != null && mounted) {
        await _openFileTab(target, preferredViewMode: widget.initialViewMode);
      }
      _startExternalPollingIfNeeded();
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _loadError = err.toString();
        _loading = false;
      });
    }
  }

  String? _pickDefaultInitialFile() {
    for (final k in _allFiles.keys) {
      if (k.endsWith(YggIdeSchema.suffixEventFile)) return k;
    }
    if (_allFiles.containsKey(YggIdeSchema.fileCardFace)) {
      return YggIdeSchema.fileCardFace;
    }
    return _allFiles.keys.isNotEmpty ? _allFiles.keys.first : null;
  }

  Map<String, String> _effectiveFilesForInspect() {
    final map = Map<String, String>.from(_allFiles);
    for (final tab in _tabs) {
      map[tab.path] = tab.controller.text;
    }
    return map;
  }

  Future<void> _runInspect() async {
    if (_allFiles.isEmpty) return;
    setState(() => _inspecting = true);
    try {
      final raw = await widget.gateway.ideInspectProject(
        filesJson: jsonEncode(_effectiveFilesForInspect()),
        optionsJson: '{}',
      );
      final parsed = IdeInspectionResult.parse(raw);
      if (!mounted) return;
      setState(() {
        _inspection = parsed;
        _inspecting = false;
      });
      _syncSymbolTokensToTabs();
    } catch (_) {
      if (mounted) setState(() => _inspecting = false);
    }
  }

  void _scheduleInspect() {
    _inspectDebounce?.cancel();
    _inspectDebounce = Timer(const Duration(milliseconds: 520), () {
      if (mounted) _runInspect();
    });
  }

  _IdeTabState? get _activeTab {
    if (_activeTabPath == null) return null;
    for (final t in _tabs) {
      if (t.path == _activeTabPath) return t;
    }
    return null;
  }

  Future<void> _openFileTab(
    String path, {
    int? jumpToLine,
    IdeEditorViewMode? preferredViewMode,
  }) async {
    setState(() => _activeToolDiff = null);
    var existing = _tabs.where((t) => t.path == path).firstOrNull;
    if (existing == null) {
      var content = _allFiles[path];
      if (content == null && _snapshot != null) {
        try {
          final raw = await widget.gateway.workspaceReadFile(
            rootPath: _snapshot!.rootPath,
            relPath: path,
          );
          final map = jsonDecode(raw) as Map<String, dynamic>;
          content = (map['content'] ?? '').toString();
          _allFiles[path] = content;
        } catch (err) {
          _showSnack(err.toString());
          return;
        }
      }
      existing = _IdeTabState(
        path: path,
        diskContent: content ?? '',
        knownSymbolTokens: _knownSymbolTokens,
      );
      _tabs.add(existing);
    }
    if (jumpToLine != null) {
      existing.highlightedLine = jumpToLine;
      existing.viewMode = IdeEditorViewMode.yaml;
    } else if (preferredViewMode != null) {
      existing.viewMode = preferredViewMode;
    }
    setState(() {
      _activeTabPath = existing!.path;
    });
    if (existing.viewMode == IdeEditorViewMode.form) {
      await _loadFormForTab(existing);
    }
  }

  void _closeTab(String path) {
    final idx = _tabs.indexWhere((t) => t.path == path);
    if (idx < 0) return;
    final removed = _tabs.removeAt(idx);
    removed.dispose();
    if (_activeTabPath == path) {
      _activeTabPath = _tabs.isEmpty
          ? null
          : _tabs[idx > 0 ? idx - 1 : 0].path;
    }
    setState(() {});
  }

  Future<void> _switchViewMode(_IdeTabState tab, IdeEditorViewMode mode) async {
    setState(() {
      _activeToolDiff = null;
      tab.viewMode = mode;
    });
    if (mode == IdeEditorViewMode.form) {
      await _loadFormForTab(tab);
    }
  }

  Future<void> _loadFormForTab(_IdeTabState tab) async {
    try {
      final raw = await widget.gateway.ideParseEntityForm(
        filePath: tab.path,
        content: tab.controller.text,
        optionsJson: '{}',
      );
      final parsed = IdeEntityFormModel.parse(raw);
      if (!mounted) return;
      setState(() {
        tab.formModel = parsed;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        tab.formModel = IdeEntityFormModel(
          ok: false,
          supported: false,
          filePath: tab.path,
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
    _IdeTabState tab,
    IdeEntityFormModel mutated,
  ) async {
    try {
      final raw = await widget.gateway.ideSerializeEntityForm(
        filePath: tab.path,
        formJson: jsonEncode(mutated.toJson()),
      );
      final map = jsonDecode(raw) as Map<String, dynamic>;
      final nextYaml = (map['yaml'] ?? '').toString();
      if (!mounted || nextYaml.isEmpty) return;
      if (tab.controller.text != nextYaml) {
        tab.controller.text = nextYaml;
        _allFiles[tab.path] = nextYaml;
        setState(() {});
        _scheduleInspect();
      }
    } catch (err) {
      _showSnack(err.toString());
    }
  }

  Future<void> _saveTab(_IdeTabState tab) async {
    final snap = _snapshot;
    if (snap == null) return;
    final l10n = AppLocalizations.of(context)!;
    try {
      final raw = await widget.gateway.workspaceWriteFile(
        rootPath: snap.rootPath,
        relPath: tab.path,
        content: tab.controller.text,
      );
      final map = jsonDecode(raw) as Map<String, dynamic>;
      final fp = (map['fingerprint'] ?? '').toString();
      if (!mounted) return;
      setState(() {
        tab.diskContent = tab.controller.text;
        tab.externalChanged = false;
        tab.externalDiskPreview = null;
        _allFiles[tab.path] = tab.controller.text;
        if (fp.isNotEmpty) _fingerprints[tab.path] = fp;
      });
      _showSnack(l10n.ideToastSaved(tab.path));
      await _runInspect();
    } catch (err) {
      _showSnack(l10n.ideToastOperationError(err.toString()));
    }
  }

  Future<void> _formatActiveFile(_IdeTabState tab) async {
    final l10n = AppLocalizations.of(context)!;
    try {
      final singleMap = <String, String>{
        if (_allFiles.containsKey(YggIdeSchema.fileLibrariesDecl))
          YggIdeSchema.fileLibrariesDecl:
              _allFiles[YggIdeSchema.fileLibrariesDecl]!,
        tab.path: tab.controller.text,
      };
      final raw = await widget.gateway.ideFormatWorldbook(
        filesJson: jsonEncode(singleMap),
        optionsJson: jsonEncode(<String, Object?>{'dryRun': true}),
      );
      final map = jsonDecode(raw) as Map<String, dynamic>;
      final updated = map['updatedFiles'] is Map
          ? Map<String, dynamic>.from(map['updatedFiles'] as Map)
          : const <String, dynamic>{};
      final formatted = updated[tab.path]?.toString();
      if (formatted != null && formatted != tab.controller.text) {
        tab.controller.text = formatted;
        setState(() {});
        if (tab.viewMode == IdeEditorViewMode.form) {
          await _loadFormForTab(tab);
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
    final raw = await widget.gateway.workspaceOpenLocal(
      appDataDir: widget.appDataDir,
      rootPath: snap.rootPath,
    );
    final next = IdeWorkspaceSnapshot.parse(raw);
    if (!mounted) return;
    setState(() {
      _applyLoadedSnapshot(next);
      for (final tab in _tabs) {
        final diskText = next.files[tab.path];
        if (diskText != null && !tab.isDirty) {
          tab.diskContent = diskText;
          tab.controller.text = diskText;
          tab.externalChanged = false;
        }
      }
    });
  }

  Future<void> _pollExternalChanges() async {
    final snap = _snapshot;
    if (snap == null || !mounted) return;
    try {
      final raw = await widget.gateway.workspacePollChanges(
        rootPath: snap.rootPath,
        knownFingerprintMapJson: jsonEncode(_fingerprints),
      );
      final poll = IdePollChangesResult.parse(raw);
      if (!poll.hasChanges || !mounted) return;

      _fingerprints = poll.fingerprints;
      _nodes = poll.nodes;

      for (final deletedPath in poll.deleted) {
        _allFiles.remove(deletedPath);
      }

      for (final changedPath in <String>[...poll.created, ...poll.modified]) {
        try {
          final readRaw = await widget.gateway.workspaceReadFile(
            rootPath: snap.rootPath,
            relPath: changedPath,
          );
          final map = jsonDecode(readRaw) as Map<String, dynamic>;
          final nextDisk = (map['content'] ?? '').toString();
          _allFiles[changedPath] = nextDisk;
          final openTab = _tabs.where((t) => t.path == changedPath).firstOrNull;
          if (openTab != null) {
            if (!openTab.isDirty) {
              openTab.diskContent = nextDisk;
              openTab.controller.text = nextDisk;
              openTab.externalChanged = false;
            } else if (nextDisk != openTab.controller.text) {
              openTab.externalChanged = true;
              openTab.externalDiskPreview = nextDisk;
            }
          }
        } catch (_) {
          // 忽略非 UTF-8 二进制资源
        }
      }
      if (mounted) {
        setState(() {});
        _scheduleInspect();
      }
    } catch (_) {
      // 静默忽略单次轮询抖动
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
    if (nextPath == null || nextPath.isEmpty || nextPath == oldPath) return;

    try {
      await widget.gateway.workspaceRenameFile(
        rootPath: snap.rootPath,
        oldRelPath: oldPath,
        newRelPath: nextPath,
      );
      _closeTab(oldPath);
      await _reloadDiskSnapshotPreserveTabs();
      await _openFileTab(nextPath);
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
      _closeTab(relPath);
      await _reloadDiskSnapshotPreserveTabs();
      await _runInspect();
    } catch (err) {
      _showSnack(l10n.ideToastOperationError(err.toString()));
    }
  }

  Future<void> _importOldCardHere() async {
    final snap = _snapshot;
    if (snap == null) return;
    final l10n = AppLocalizations.of(context)!;
    final picked = await FilePicker.pickFiles(
      dialogTitle: l10n.ideToolImportCard,
      type: FileType.custom,
      allowedExtensions: const <String>['png', 'json'],
    );
    if (picked.isEmpty) return;
    final path = picked.first.path;
    if (path == null || path.isEmpty) return;

    try {
      final raw = await widget.gateway.workspaceImportCardIntoDir(
        cardPath: path,
        targetDir: snap.rootPath,
      );
      final map = jsonDecode(raw) as Map<String, dynamic>;
      final count = (map['fileCount'] as num?)?.toInt() ?? 0;
      await _reloadDiskSnapshotPreserveTabs();
      await _runInspect();
      _showSnack(l10n.ideToastImportedCard(count));
    } catch (err) {
      _showSnack(l10n.ideToastOperationError(err.toString()));
    }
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
      final res = asPng
          ? await widget.gateway.workspaceExportCardPng(
              rootPath: snap.rootPath,
              outputPath: stagePath,
            )
          : await widget.gateway.workspaceExportZip(
              rootPath: snap.rootPath,
              outputPath: stagePath,
            );
      final bytes = await File(stagePath).readAsBytes();
      final saved = await FilePicker.saveFile(
        fileName: fileName,
        bytes: bytes,
        mimeType: asPng ? 'image/png' : 'application/zip',
      );
      final dest = saved?.toString() ?? res.outputPath;
      _showSnack(
        l10n.ideToastExported(
          dest,
          (res.bytes.toDouble() / 1024).toStringAsFixed(1),
        ),
      );
    } catch (err) {
      _showSnack(l10n.ideToastOperationError(err.toString()));
    }
  }

  Future<void> _openSettings() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => SettingsPage(
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          initialSettings: widget.settings,
          onSettingsUpdated: widget.onSettingsUpdated,
          themeMode: widget.themeMode,
          onToggleTheme: widget.onToggleTheme,
        ),
      ),
    );
  }

  void _openCommandPalette({String initialQuery = ''}) {
    final l10n = AppLocalizations.of(context)!;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final commands = <IdePaletteCommand>[
      IdePaletteCommand(
        id: 'inspect',
        title: l10n.ideToolInspectNow,
        subtitle: l10n.ideTabDiagnostics,
        icon: Icons.fact_check_outlined,
        onExecute: () => _runInspect(),
      ),
      IdePaletteCommand(
        id: 'format',
        title: l10n.ideToolFormatPreview,
        subtitle: l10n.ideToolFormatName,
        icon: Icons.auto_fix_normal_outlined,
        onExecute: () => _runFullFormatPreview(),
      ),
      IdePaletteCommand(
        id: 'migrate',
        title: l10n.ideToolMigratePreview,
        subtitle: l10n.ideToolMigrateName,
        icon: Icons.layers_outlined,
        onExecute: () => _runMigratePreview(),
      ),
      IdePaletteCommand(
        id: 'new_entity',
        title: l10n.ideToolNewEntity,
        subtitle: l10n.ideNewEntityDialogTitle,
        icon: Icons.add_box_outlined,
        onExecute: () => _showNewEntityDialog(),
      ),
      IdePaletteCommand(
        id: 'export_png',
        title: l10n.ideToolExportPng,
        subtitle: l10n.ideToolsMenuTooltip,
        icon: Icons.image_outlined,
        onExecute: () => _exportLocalProject(asPng: true),
      ),
      IdePaletteCommand(
        id: 'export_zip',
        title: l10n.ideToolExportZip,
        subtitle: l10n.ideToolsMenuTooltip,
        icon: Icons.archive_outlined,
        onExecute: () => _exportLocalProject(asPng: false),
      ),
      IdePaletteCommand(
        id: 'toggle_theme',
        title: isDark ? l10n.themeSwitchToLight : l10n.themeSwitchToDark,
        subtitle: l10n.settingsThemeModeLabel,
        icon: isDark ? Icons.wb_sunny_outlined : Icons.dark_mode_outlined,
        onExecute: widget.onToggleTheme,
      ),
      IdePaletteCommand(
        id: 'toggle_explorer',
        title: l10n.ideToggleExplorer,
        subtitle: l10n.ideExplorerTitle,
        icon: Icons.view_sidebar_outlined,
        onExecute: () => setState(() => _explorerExpanded = !_explorerExpanded),
      ),
      IdePaletteCommand(
        id: 'toggle_bottom',
        title: l10n.ideToggleBottomPanel,
        subtitle: l10n.ideTabDiagnostics,
        icon: Icons.vertical_split_outlined,
        onExecute: () => setState(() => _bottomExpanded = !_bottomExpanded),
      ),
    ];

    showDialog<void>(
      context: context,
      barrierColor: Colors.black.withValues(alpha: 0.25),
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
  String _tabDisplayLabel(String path) {
    final parts = path.split('/');
    final baseName = parts.last;
    final duplicateCount = _tabs
        .where((t) => t.path.split('/').last == baseName)
        .length;
    if (duplicateCount <= 1 || parts.length < 2) {
      return baseName;
    }
    final parent = parts[parts.length - 2];
    return '$baseName ($parent)';
  }

  void _showSnack(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final activeTab = _activeTab;
    final dirtyCount = _tabs.where((t) => t.isDirty).length;

    return CallbackShortcuts(
      bindings: <ShortcutActivator, VoidCallback>{
        const SingleActivator(LogicalKeyboardKey.keyP, meta: true): () =>
            _openCommandPalette(),
        const SingleActivator(LogicalKeyboardKey.keyP, control: true): () =>
            _openCommandPalette(),
        const SingleActivator(LogicalKeyboardKey.keyS, meta: true): () {
          if (activeTab != null) _saveTab(activeTab);
        },
        const SingleActivator(LogicalKeyboardKey.keyS, control: true): () {
          if (activeTab != null) _saveTab(activeTab);
        },
        const SingleActivator(LogicalKeyboardKey.keyW, meta: true): () {
          if (activeTab != null) _closeTab(activeTab.path);
        },
        const SingleActivator(LogicalKeyboardKey.keyW, control: true): () {
          if (activeTab != null) _closeTab(activeTab.path);
        },
      },
      child: Focus(
        autofocus: true,
        child: Scaffold(
          key: const Key('ide-shell-page'),
          backgroundColor: tokens.canvas,
          body: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              // 精致单层顶部命令栏（44px）
              _buildTopCommandBar(
                context,
                l10n,
                tokens,
                isDark: isDark,
                dirtyCount: dirtyCount,
              ),
              Expanded(
                child: _loading
                    ? Center(
                        child: CircularProgressIndicator(
                          color: tokens.accentForest,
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
                    : Row(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: <Widget>[
                          // 左区：可拖拽调宽/折叠的资源管理器
                          if (_explorerExpanded) ...<Widget>[
                            SizedBox(
                              width: _explorerWidth,
                              child: IdeExplorer(
                                nodes: _nodes,
                                activeFilePath: _activeTabPath,
                                dirtyPaths: _tabs
                                    .where((t) => t.isDirty)
                                    .map((t) => t.path)
                                    .toSet(),
                                inspection: _inspection,
                                onOpenFile: (String p) => _openFileTab(p),
                                onCreateEntity: _showNewEntityDialog,
                                onRenameFile: _promptRenameFile,
                                onDeleteFile: _confirmDeleteFile,
                                onOpenDiff: (String p) => _openFileTab(
                                  p,
                                  preferredViewMode: IdeEditorViewMode.diff,
                                ),
                                onRefresh: () async {
                                  await _reloadDiskSnapshotPreserveTabs();
                                  await _runInspect();
                                },
                                onCollapse: () =>
                                    setState(() => _explorerExpanded = false),
                              ),
                            ),
                            _DockSplitter(
                              vertical: true,
                              onDrag: (double delta) {
                                setState(() {
                                  _explorerWidth = (_explorerWidth + delta)
                                      .clamp(180.0, 440.0);
                                });
                              },
                            ),
                          ],
                          // 中心主舞台 + 可拖拽/折叠底部面板
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: <Widget>[
                                Expanded(
                                  child: _buildCenterStage(
                                    context,
                                    l10n,
                                    tokens,
                                    activeTab,
                                  ),
                                ),
                                if (_bottomExpanded) ...<Widget>[
                                  _DockSplitter(
                                    vertical: false,
                                    onDrag: (double delta) {
                                      setState(() {
                                        _bottomHeight = (_bottomHeight - delta)
                                            .clamp(120.0, 420.0);
                                      });
                                    },
                                  ),
                                  SizedBox(
                                    height: _bottomHeight,
                                    child: IdeBottomPanel(
                                      activeTab: _bottomTab,
                                      onTabChanged: (IdeBottomTab tab) =>
                                          setState(() => _bottomTab = tab),
                                      diagnostics: _inspection.diagnostics,
                                      toolRun: _lastToolRun,
                                      onJumpToDiagnostic: (IdeDiagnostic d) {
                                        if (d.file.isNotEmpty) {
                                          _openFileTab(
                                            d.file,
                                            jumpToLine: d.line,
                                          );
                                        }
                                      },
                                      onInspectToolDiff:
                                          (IdeBatchDiffItem item) {
                                            setState(
                                              () => _activeToolDiff = item,
                                            );
                                          },
                                      onApplyToolRun: _applyLastToolRun,
                                      onClearToolRun: () => setState(() {
                                        _lastToolRun = null;
                                        _activeToolDiff = null;
                                      }),
                                      onCollapse: () => setState(
                                        () => _bottomExpanded = false,
                                      ),
                                      onSendToTerminal:
                                          widget.onSendDiagnosticToTerminal,
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ],
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildTopCommandBar(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens, {
    required bool isDark,
    required int dirtyCount,
  }) {
    final errCount = _inspection.errorCount;
    final hintCount = _inspection.warningCount + _inspection.hintCount;
    final title = _snapshot?.title ?? l10n.appTitle;

    return Container(
      key: const Key('ide-top-command-bar'),
      height: 44,
      padding: const EdgeInsets.symmetric(horizontal: 10),
      decoration: BoxDecoration(
        color: tokens.surfaceElevated,
        border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
      ),
      child: Row(
        children: <Widget>[
          // 左区：返回 + 折叠侧栏 + 项目标识
          IconButton(
            key: const Key('ide-back-to-library'),
            tooltip: l10n.ideBackToLibrary,
            padding: EdgeInsets.zero,
            constraints: const BoxConstraints(minWidth: 30, minHeight: 30),
            iconSize: 18,
            onPressed: () => Navigator.of(context).maybePop(),
            icon: Icon(Icons.arrow_back_rounded, color: tokens.inkSecondary),
          ),
          IconButton(
            key: const Key('ide-toggle-explorer'),
            tooltip: l10n.ideToggleExplorer,
            padding: EdgeInsets.zero,
            constraints: const BoxConstraints(minWidth: 30, minHeight: 30),
            iconSize: 17,
            onPressed: () =>
                setState(() => _explorerExpanded = !_explorerExpanded),
            icon: Icon(
              Icons.view_sidebar_outlined,
              color: _explorerExpanded
                  ? tokens.accentForest
                  : tokens.inkSecondary,
            ),
          ),
          const SizedBox(width: 6),
          Container(
            width: 24,
            height: 24,
            decoration: BoxDecoration(
              color: tokens.accentForestSoft,
              borderRadius: BorderRadius.circular(YggRadii.sm),
              border: Border.all(
                color: tokens.accentForest.withValues(alpha: 0.25),
              ),
            ),
            child: Icon(
              Icons.park_outlined,
              size: 14,
              color: tokens.accentForest,
            ),
          ),
          const SizedBox(width: 8),
          ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 200),
            child: Tooltip(
              message: _snapshot?.rootPath ?? '',
              child: Text(
                title,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.titleSmall?.copyWith(
                  color: tokens.inkPrimary,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ),
          if (dirtyCount > 0) ...<Widget>[
            const SizedBox(width: 8),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
              decoration: BoxDecoration(
                color: tokens.accentAmberSoft,
                borderRadius: BorderRadius.circular(YggRadii.pill),
              ),
              child: Text(
                l10n.ideUnsavedCountBadge(dirtyCount),
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  fontSize: 10.5,
                  color: tokens.accentAmber,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ],
          const Spacer(),
          // 中区：居中语义跳转搜索框（⌘P / Ctrl+P）
          ConstrainedBox(
            constraints: const BoxConstraints(minWidth: 220, maxWidth: 420),
            child: InkWell(
              key: const Key('ide-command-palette-trigger'),
              borderRadius: BorderRadius.circular(YggRadii.md - 2),
              onTap: () => _openCommandPalette(),
              child: Container(
                height: 29,
                padding: const EdgeInsets.symmetric(horizontal: 10),
                decoration: BoxDecoration(
                  color: tokens.surface,
                  borderRadius: BorderRadius.circular(YggRadii.md - 2),
                  border: Border.all(color: tokens.borderSubtle),
                ),
                child: Row(
                  children: <Widget>[
                    Icon(
                      Icons.search_rounded,
                      size: 14,
                      color: tokens.inkTertiary,
                    ),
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
                      padding: const EdgeInsets.symmetric(
                        horizontal: 5,
                        vertical: 1,
                      ),
                      decoration: BoxDecoration(
                        color: tokens.surfaceSubtle,
                        borderRadius: BorderRadius.circular(4),
                        border: Border.all(color: tokens.borderSubtle),
                      ),
                      child: Text(
                        l10n.ideSearchShortcutHint,
                        style: Theme.of(context).textTheme.labelSmall?.copyWith(
                          fontSize: 10,
                          color: tokens.inkSecondary,
                          fontFamily: 'Menlo',
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          const Spacer(),
          // 右区：实时检查状态胶囊 + 规范工具菜单 + 底部面板开关 + 主题 + 设置
          InkWell(
            key: const Key('ide-status-capsule'),
            borderRadius: BorderRadius.circular(YggRadii.pill),
            onTap: () {
              setState(() {
                _bottomExpanded = true;
                _bottomTab = IdeBottomTab.diagnostics;
              });
            },
            child: Container(
              height: 26,
              padding: const EdgeInsets.symmetric(horizontal: 9),
              decoration: BoxDecoration(
                color: errCount > 0
                    ? tokens.semanticError.withValues(alpha: 0.12)
                    : tokens.accentForestSoft,
                borderRadius: BorderRadius.circular(YggRadii.pill),
                border: Border.all(
                  color: (errCount > 0
                          ? tokens.semanticError
                          : tokens.accentForest)
                      .withValues(alpha: 0.3),
                ),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Container(
                    width: 6,
                    height: 6,
                    decoration: BoxDecoration(
                      color: _inspecting
                          ? tokens.accentAmber
                          : errCount > 0
                          ? tokens.semanticError
                          : tokens.accentForest,
                      shape: BoxShape.circle,
                    ),
                  ),
                  const SizedBox(width: 6),
                  Text(
                    errCount == 0
                        ? l10n.ideStatusClean(hintCount)
                        : l10n.ideStatusCapsule(errCount, hintCount),
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      color: errCount > 0
                          ? tokens.semanticError
                          : tokens.accentForest,
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(width: 6),
          PopupMenuButton<String>(
            key: const Key('ide-tools-menu-button'),
            tooltip: l10n.ideToolsMenuTooltip,
            onSelected: (String value) {
              switch (value) {
                case 'inspect':
                  _runInspect();
                  break;
                case 'new_entity':
                  _showNewEntityDialog();
                  break;
                case 'format':
                  _runFullFormatPreview();
                  break;
                case 'migrate':
                  _runMigratePreview();
                  break;
                case 'import_card':
                  _importOldCardHere();
                  break;
                case 'export_png':
                  _exportLocalProject(asPng: true);
                  break;
                case 'export_zip':
                  _exportLocalProject(asPng: false);
                  break;
              }
            },
            itemBuilder: (BuildContext ctx) => <PopupMenuEntry<String>>[
              PopupMenuItem<String>(
                value: 'inspect',
                child: Text(l10n.ideToolInspectNow),
              ),
              PopupMenuItem<String>(
                value: 'new_entity',
                child: Text(l10n.ideToolNewEntity),
              ),
              const PopupMenuDivider(),
              PopupMenuItem<String>(
                value: 'format',
                child: Text(l10n.ideToolFormatPreview),
              ),
              PopupMenuItem<String>(
                value: 'migrate',
                child: Text(l10n.ideToolMigratePreview),
              ),
              const PopupMenuDivider(),
              PopupMenuItem<String>(
                value: 'import_card',
                child: Text(l10n.ideToolImportCard),
              ),
              PopupMenuItem<String>(
                value: 'export_png',
                child: Text(l10n.ideToolExportPng),
              ),
              PopupMenuItem<String>(
                value: 'export_zip',
                child: Text(l10n.ideToolExportZip),
              ),
            ],
            child: Container(
              height: 28,
              padding: const EdgeInsets.symmetric(horizontal: 9),
              decoration: BoxDecoration(
                color: tokens.surface,
                borderRadius: BorderRadius.circular(YggRadii.sm),
                border: Border.all(color: tokens.borderSubtle),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  Icon(
                    Icons.build_outlined,
                    size: 13.5,
                    color: tokens.inkSecondary,
                  ),
                  const SizedBox(width: 5),
                  Text(
                    l10n.ideToolsMenuTooltip,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: tokens.inkPrimary,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                  const SizedBox(width: 2),
                  Icon(
                    Icons.arrow_drop_down_rounded,
                    size: 16,
                    color: tokens.inkTertiary,
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(width: 4),
          IconButton(
            key: const Key('ide-toggle-bottom'),
            tooltip: l10n.ideToggleBottomPanel,
            padding: EdgeInsets.zero,
            constraints: const BoxConstraints(minWidth: 28, minHeight: 28),
            iconSize: 16,
            onPressed: () => setState(() => _bottomExpanded = !_bottomExpanded),
            icon: Icon(
              Icons.horizontal_split_outlined,
              color: _bottomExpanded
                  ? tokens.accentForest
                  : tokens.inkSecondary,
            ),
          ),
          IconButton(
            key: const Key('ide-theme-toggle'),
            tooltip: isDark ? l10n.themeSwitchToLight : l10n.themeSwitchToDark,
            padding: EdgeInsets.zero,
            constraints: const BoxConstraints(minWidth: 28, minHeight: 28),
            iconSize: 16,
            onPressed: widget.onToggleTheme,
            icon: Icon(
              isDark ? Icons.wb_sunny_outlined : Icons.dark_mode_outlined,
              color: tokens.accentForest,
            ),
          ),
          IconButton(
            key: const Key('ide-settings-button'),
            tooltip: l10n.libraryActionSettings,
            padding: EdgeInsets.zero,
            constraints: const BoxConstraints(minWidth: 28, minHeight: 28),
            iconSize: 16,
            onPressed: _openSettings,
            icon: Icon(Icons.tune_rounded, color: tokens.inkSecondary),
          ),
        ],
      ),
    );
  }

  Widget _buildCenterStage(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    _IdeTabState? activeTab,
  ) {
    // 若用户点击了底部工具输出中的某项全库 format / migrate 差异，则在主舞台展示双列预览 Diff
    if (_activeToolDiff != null && _lastToolRun != null) {
      final item = _activeToolDiff!;
      final toolName = _lastToolRun!.toolKind == 'migrate'
          ? l10n.ideToolMigrateName
          : l10n.ideToolFormatName;
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          _buildTabStrip(context, tokens),
          Expanded(
            child: IdeDiffViewer(
              before: item.before,
              after: item.after,
              leftLabel: l10n.ideDiffLeftBefore,
              rightLabel: l10n.ideDiffRightAfter,
              headerTitle: l10n.ideDiffTitleToolPreview(toolName, item.path),
              applyLabel: l10n.ideToolApplyAll,
              onApply: _lastToolRun!.applied ? null : _applyLastToolRun,
              onDiscard: () => setState(() => _activeToolDiff = null),
            ),
          ),
        ],
      );
    }

    if (activeTab == null) {
      return Container(
        color: tokens.surface,
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Icon(
                  Icons.park_outlined,
                  size: 38,
                  color: tokens.accentForest.withValues(alpha: 0.7),
                ),
                const SizedBox(height: 14),
                Text(
                  l10n.ideEmptyStageTitle,
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 8),
                Text(
                  l10n.ideEmptyStageBody,
                  textAlign: TextAlign.center,
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: tokens.inkSecondary,
                  ),
                ),
              ],
            ),
          ),
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        _buildTabStrip(context, tokens),
        // 外部磁盘改动温和提示条
        if (activeTab.externalChanged)
          Container(
            key: const Key('ide-external-change-banner'),
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            decoration: BoxDecoration(
              color: tokens.accentAmberSoft,
              border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
            ),
            child: Row(
              children: <Widget>[
                Icon(Icons.sync_problem_rounded, size: 15, color: tokens.accentAmber),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    l10n.ideExternalChangeBanner,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: tokens.inkPrimary,
                      fontWeight: FontWeight.w500,
                    ),
                  ),
                ),
                TextButton(
                  onPressed: () {
                    final disk = activeTab.externalDiskPreview ?? activeTab.diskContent;
                    setState(() {
                      activeTab.diskContent = disk;
                      activeTab.controller.text = disk;
                      activeTab.externalChanged = false;
                      activeTab.externalDiskPreview = null;
                    });
                  },
                  child: Text(l10n.ideExternalReload),
                ),
                TextButton(
                  onPressed: () {
                    setState(() {
                      activeTab.externalChanged = false;
                    });
                  },
                  child: Text(l10n.ideExternalKeep),
                ),
                TextButton(
                  onPressed: () {
                    setState(() {
                      activeTab.viewMode = IdeEditorViewMode.diff;
                    });
                  },
                  child: Text(l10n.ideExternalViewDiff),
                ),
              ],
            ),
          ),
        // 标签内子工具条：三视图分段切换 + 面包屑 + 软换行 + 格式化 + 保存
        Container(
          height: 36,
          padding: const EdgeInsets.symmetric(horizontal: 12),
          decoration: BoxDecoration(
            color: tokens.surface,
            border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
          ),
          child: Row(
            children: <Widget>[
              // 分段切换：YAML 源码 | 结构化表单 | Diff 对比
              Container(
                padding: const EdgeInsets.all(2),
                decoration: BoxDecoration(
                  color: tokens.surfaceSubtle,
                  borderRadius: BorderRadius.circular(YggRadii.sm),
                  border: Border.all(color: tokens.borderSubtle),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    _ViewModeSegment(
                      segmentKey: const Key('ide-view-yaml-btn'),
                      selected: activeTab.viewMode == IdeEditorViewMode.yaml,
                      label: l10n.ideViewYaml,
                      onTap: () =>
                          _switchViewMode(activeTab, IdeEditorViewMode.yaml),
                    ),
                    _ViewModeSegment(
                      segmentKey: const Key('ide-view-form-btn'),
                      selected: activeTab.viewMode == IdeEditorViewMode.form,
                      label: l10n.ideViewForm,
                      onTap: () =>
                          _switchViewMode(activeTab, IdeEditorViewMode.form),
                    ),
                    _ViewModeSegment(
                      segmentKey: const Key('ide-view-diff-btn'),
                      selected: activeTab.viewMode == IdeEditorViewMode.diff,
                      label: l10n.ideViewDiff,
                      onTap: () =>
                          _switchViewMode(activeTab, IdeEditorViewMode.diff),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Text(
                  activeTab.path,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.labelSmall?.copyWith(
                    fontFamily: 'Menlo',
                    color: tokens.inkSecondary,
                  ),
                ),
              ),
              if (activeTab.viewMode == IdeEditorViewMode.yaml) ...<Widget>[
                InkWell(
                  key: const Key('ide-soft-wrap-toggle'),
                  borderRadius: BorderRadius.circular(YggRadii.sm),
                  onTap: () => setState(() => _softWrap = !_softWrap),
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 7,
                      vertical: 3,
                    ),
                    decoration: BoxDecoration(
                      color: _softWrap
                          ? tokens.accentForestSoft
                          : Colors.transparent,
                      borderRadius: BorderRadius.circular(YggRadii.sm),
                      border: Border.all(color: tokens.borderSubtle),
                    ),
                    child: Text(
                      l10n.ideActionSoftWrap,
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        fontSize: 11,
                        color: _softWrap
                            ? tokens.accentForest
                            : tokens.inkSecondary,
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 6),
              ],
              TextButton.icon(
                key: const Key('ide-format-file-button'),
                style: TextButton.styleFrom(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 4,
                  ),
                  minimumSize: Size.zero,
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                ),
                onPressed: () => _formatActiveFile(activeTab),
                icon: Icon(
                  Icons.auto_fix_normal_outlined,
                  size: 13.5,
                  color: tokens.inkSecondary,
                ),
                label: Text(
                  l10n.ideActionFormatFile,
                  style: TextStyle(fontSize: 11.5, color: tokens.inkSecondary),
                ),
              ),
              const SizedBox(width: 4),
              FilledButton.icon(
                key: const Key('ide-save-file-button'),
                style: FilledButton.styleFrom(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 4,
                  ),
                  minimumSize: Size.zero,
                  tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  backgroundColor: activeTab.isDirty
                      ? tokens.accentForest
                      : tokens.surfaceSubtle,
                  foregroundColor: activeTab.isDirty
                      ? Colors.white
                      : tokens.inkSecondary,
                ),
                onPressed: activeTab.isDirty ? () => _saveTab(activeTab) : null,
                icon: const Icon(Icons.save_outlined, size: 13.5),
                label: Text(
                  activeTab.isDirty ? l10n.ideActionSave : l10n.ideActionSaved,
                  style: const TextStyle(fontSize: 11.5),
                ),
              ),
            ],
          ),
        ),
        // 主编辑区内容（切签保活：每标签持有独立 Controller 与 ScrollController）
        Expanded(
          child: IndexedStack(
            index: _tabs.indexWhere((t) => t.path == activeTab.path),
            children: _tabs.map((tab) {
              if (tab.viewMode == IdeEditorViewMode.form) {
                final model = tab.formModel;
                if (model == null) {
                  return Center(
                    child: CircularProgressIndicator(
                      color: tokens.accentForest,
                    ),
                  );
                }
                return IdeEntityFormView(
                  formModel: model,
                  symbols: _inspection.symbols,
                  onFormMutated: (IdeEntityFormModel m) =>
                      _onFormMutated(tab, m),
                  onBackToYaml: () =>
                      _switchViewMode(tab, IdeEditorViewMode.yaml),
                );
              }
              if (tab.viewMode == IdeEditorViewMode.diff) {
                return IdeDiffViewer(
                  before: tab.externalDiskPreview ?? tab.diskContent,
                  after: tab.controller.text,
                  leftLabel: l10n.ideDiffLeftDisk,
                  rightLabel: l10n.ideDiffRightBuffer,
                  headerTitle: l10n.ideDiffTitleDiskVsBuffer,
                  onApply: tab.isDirty ? () => _saveTab(tab) : null,
                  onDiscard: tab.isDirty
                      ? () {
                          setState(() {
                            tab.controller.text = tab.diskContent;
                          });
                          _scheduleInspect();
                        }
                      : null,
                );
              }
              return IdeYamlEditor(
                key: ValueKey<String>('yaml-editor-${tab.path}'),
                filePath: tab.path,
                controller: tab.controller,
                scrollController: tab.scrollController,
                diagnostics: _inspection.diagnosticsForFile(tab.path),
                symbols: _inspection.symbols,
                references: _inspection.references,
                softWrap: _softWrap,
                highlightedLine: tab.highlightedLine,
                onChanged: (String nextText) {
                  _allFiles[tab.path] = nextText;
                  setState(() {});
                  _scheduleInspect();
                },
                onSaveShortcut: () => _saveTab(tab),
                onJumpToSymbol: (String file, int line) {
                  _openFileTab(file, jumpToLine: line);
                },
              );
            }).toList(),
          ),
        ),
      ],
    );
  }

  Widget _buildTabStrip(BuildContext context, YggThemeTokens tokens) {
    return Container(
      key: const Key('ide-tab-strip'),
      height: 34,
      decoration: BoxDecoration(
        color: tokens.canvas,
        border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
      ),
      child: ListView.builder(
        scrollDirection: Axis.horizontal,
        itemCount: _tabs.length,
        itemBuilder: (BuildContext ctx, int idx) {
          final tab = _tabs[idx];
          final selected =
              tab.path == _activeTabPath && _activeToolDiff == null;
          final label = _tabDisplayLabel(tab.path);
          return InkWell(
            key: Key('ide-tab-${tab.path}'),
            onTap: () {
              setState(() {
                _activeToolDiff = null;
                _activeTabPath = tab.path;
              });
            },
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 10),
              decoration: BoxDecoration(
                color: selected ? tokens.surface : Colors.transparent,
                border: Border(
                  top: BorderSide(
                    color: selected ? tokens.accentForest : Colors.transparent,
                    width: 2,
                  ),
                  right: BorderSide(color: tokens.borderSubtle),
                ),
              ),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: <Widget>[
                  if (tab.isDirty) ...<Widget>[
                    Container(
                      width: 6,
                      height: 6,
                      decoration: BoxDecoration(
                        color: tokens.accentAmber,
                        shape: BoxShape.circle,
                      ),
                    ),
                    const SizedBox(width: 6),
                  ],
                  Text(
                    label,
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      fontSize: 12,
                      color: selected ? tokens.inkPrimary : tokens.inkSecondary,
                      fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
                    ),
                  ),
                  const SizedBox(width: 6),
                  InkWell(
                    key: Key('ide-tab-close-${tab.path}'),
                    borderRadius: BorderRadius.circular(4),
                    onTap: () => _closeTab(tab.path),
                    child: Padding(
                      padding: const EdgeInsets.all(2),
                      child: Icon(
                        Icons.close_rounded,
                        size: 13,
                        color: tokens.inkTertiary,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}

class _DockSplitter extends StatelessWidget {
  const _DockSplitter({required this.vertical, required this.onDrag});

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

class _ViewModeSegment extends StatelessWidget {
  const _ViewModeSegment({
    required this.segmentKey,
    required this.selected,
    required this.label,
    required this.onTap,
  });

  final Key segmentKey;
  final bool selected;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return InkWell(
      key: segmentKey,
      borderRadius: BorderRadius.circular(YggRadii.sm - 2),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
        decoration: BoxDecoration(
          color: selected ? tokens.surface : Colors.transparent,
          borderRadius: BorderRadius.circular(YggRadii.sm - 2),
        ),
        child: Text(
          label,
          style: Theme.of(context).textTheme.labelSmall?.copyWith(
            fontSize: 11.5,
            color: selected ? tokens.accentForest : tokens.inkSecondary,
            fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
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
