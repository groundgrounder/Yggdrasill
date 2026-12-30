import 'dart:async';
import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';

import '../../app.dart';
import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/cli_agent_models.dart';
import '../../models/norms_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';

/// Editable controllers bound to one AI-converted preset draft card.
class _DraftCardState {
  _DraftCardState(StPresetDraftModel draft, String defaultScope)
    : slot = draft.slot,
      category = draft.category,
      enabled = draft.enabled,
      scope = defaultScope,
      nameCtrl = TextEditingController(text: draft.name),
      titleCtrl = TextEditingController(text: draft.title),
      summaryCtrl = TextEditingController(text: draft.summary),
      povCtrl = TextEditingController(text: draft.pov),
      lengthCtrl = TextEditingController(text: draft.length),
      roleCtrl = TextEditingController(text: draft.role),
      traitsCtrl = TextEditingController(text: draft.traits),
      voiceCtrl = TextEditingController(text: draft.voice),
      bodyCtrl = TextEditingController(text: draft.body);

  final String slot;
  final String category;
  bool enabled;
  String scope;
  final TextEditingController nameCtrl;
  final TextEditingController titleCtrl;
  final TextEditingController summaryCtrl;
  final TextEditingController povCtrl;
  final TextEditingController lengthCtrl;
  final TextEditingController roleCtrl;
  final TextEditingController traitsCtrl;
  final TextEditingController voiceCtrl;
  final TextEditingController bodyCtrl;

  Map<String, String> buildMeta() {
    final meta = <String, String>{};
    if (category == kNormsCategoryNarrator) {
      if (titleCtrl.text.trim().isNotEmpty) {
        meta[kNormsMetaNarratorName] = titleCtrl.text.trim();
      }
      if (roleCtrl.text.trim().isNotEmpty) {
        meta[kNormsMetaNarratorRole] = roleCtrl.text.trim();
      }
      if (traitsCtrl.text.trim().isNotEmpty) {
        meta[kNormsMetaNarratorTraits] = traitsCtrl.text.trim();
      }
      if (voiceCtrl.text.trim().isNotEmpty) {
        meta[kNormsMetaNarratorVoice] = voiceCtrl.text.trim();
      }
    } else {
      if (titleCtrl.text.trim().isNotEmpty) {
        meta[kNormsMetaTitle] = titleCtrl.text.trim();
      }
      if (summaryCtrl.text.trim().isNotEmpty) {
        meta[kNormsMetaSummary] = summaryCtrl.text.trim();
      }
      if (category == kNormsCategoryStyle) {
        if (povCtrl.text.trim().isNotEmpty) {
          meta[kNormsMetaPov] = povCtrl.text.trim();
        }
        if (lengthCtrl.text.trim().isNotEmpty) {
          meta[kNormsMetaLength] = lengthCtrl.text.trim();
        }
      }
    }
    return meta;
  }

  void dispose() {
    nameCtrl.dispose();
    titleCtrl.dispose();
    summaryCtrl.dispose();
    povCtrl.dispose();
    lengthCtrl.dispose();
    roleCtrl.dispose();
    traitsCtrl.dispose();
    voiceCtrl.dispose();
    bodyCtrl.dispose();
  }
}

/// Pick a SillyTavern preset JSON file via optional test hook or OS picker.
Future<StPresetPickedFile?> pickStPresetJsonFile({
  Future<StPresetPickedFile?> Function()? overridePicker,
  String? dialogTitle,
}) async {
  if (overridePicker != null) {
    return overridePicker();
  }
  final files = await FilePicker.pickFiles(
    dialogTitle: dialogTitle,
    type: FileType.custom,
    allowedExtensions: const <String>['json'],
  );
  if (files.isEmpty) return null;
  final f = files.first;
  final path = f.path;
  final bytes = path == null ? await f.xFile.readAsBytes() : null;
  return StPresetPickedFile(name: f.name, path: path, bytes: bytes);
}

/// Pick a SillyTavern preset JSON file first, then open a single-layer import view.
Future<NormsOverviewModel?> pickAndOpenStPresetImport(
  BuildContext context, {
  required YggEngineGateway gateway,
  required String appDataDir,
  String? worldId,
  String? localRoot,
  NormsOverviewModel? initialOverview,
  AppSettings? initialSettings,
  Future<StPresetPickedFile?> Function()? overridePicker,
  bool asDialog = true,
}) async {
  final l10n = AppLocalizations.of(context);
  final picked = await pickStPresetJsonFile(
    overridePicker: overridePicker,
    dialogTitle: l10n?.normsImportStAction,
  );
  if (picked == null || !context.mounted) return null;
  if (asDialog) {
    return showDialog<NormsOverviewModel>(
      context: context,
      builder: (_) => StPresetImportDialog(
        gateway: gateway,
        appDataDir: appDataDir,
        worldId: worldId,
        localRoot: localRoot,
        initialOverview: initialOverview,
        initialSettings: initialSettings,
        initialPickedFile: picked,
        pickStPresetFile: overridePicker,
        asDialog: true,
      ),
    );
  }
  return showModalBottomSheet<NormsOverviewModel>(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    builder: (_) => StPresetImportDialog(
      gateway: gateway,
      appDataDir: appDataDir,
      worldId: worldId,
      localRoot: localRoot,
      initialOverview: initialOverview,
      initialSettings: initialSettings,
      initialPickedFile: picked,
      pickStPresetFile: overridePicker,
      asDialog: false,
    ),
  );
}

/// SillyTavern preset dual-mode importer dialog (AI convert / offline merge).
class StPresetImportDialog extends StatefulWidget {
  const StPresetImportDialog({
    super.key,
    required this.gateway,
    required this.appDataDir,
    this.worldId,
    this.localRoot,
    this.initialOverview,
    this.initialSettings,
    this.initialPickedFile,
    this.pickStPresetFile,
    this.asDialog = true,
    this.embedded = false,
    this.onClose,
    this.onSaved,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final String? worldId;
  final String? localRoot;
  final NormsOverviewModel? initialOverview;
  final AppSettings? initialSettings;
  final StPresetPickedFile? initialPickedFile;
  /// 可选文件选择钩子（由 `NormsPresetEditorDialog` 在测试场景下转发传入）。
  final Future<StPresetPickedFile?> Function()? pickStPresetFile;
  final bool asDialog;
  final bool embedded;
  final VoidCallback? onClose;
  final ValueChanged<NormsOverviewModel>? onSaved;

  @override
  State<StPresetImportDialog> createState() => _StPresetImportDialogState();
}

class _StPresetImportDialogState extends State<StPresetImportDialog> {
  static int _reqSeq = 0;

  int _step = 0;
  String _mode = 'ai';
  bool _parsing = false;
  bool _initialParseStarted = false;
  bool _saving = false;
  bool _streaming = false;
  bool _mergingOffline = false;
  bool _disabledExpanded = false;
  bool _filteredExpanded = false;
  bool _setAsDefault = false;
  bool _offlineNameEditedByUser = false;
  bool _offlineBodyEditedByUser = false;

  NormsOverviewModel? _overview;
  AppSettings? _settings;
  CliAgentsConfigModel _cliConfig = CliAgentsConfigModel.defaults();
  ChangeNotifier? _cliNotifier;
  String? _fileName;
  StPresetParsedModel? _parsed;
  final Set<String> _selectedIds = <String>{};
  final Set<String> _expandedEntryIds = <String>{};

  String? _error;
  String? _aiError;
  String _streamBuffer = '';
  String? _activeRequestId;
  StreamSubscription<LlmStreamEvent>? _streamSub;
  StPresetConvertResultModel? _convertResult;
  final List<_DraftCardState> _draftCards = <_DraftCardState>[];

  final TextEditingController _aiGoalCtrl = TextEditingController();
  final TextEditingController _offlineNameCtrl = TextEditingController();
  final TextEditingController _offlineTitleCtrl = TextEditingController();
  final TextEditingController _offlineSummaryCtrl = TextEditingController();
  final TextEditingController _offlineBodyCtrl = TextEditingController();
  String _offlineCategory = kNormsCategoryText;
  String _offlineScope = 'project';
  String _offlineSubmode = 'single';
  Set<String> _lastSplitSelection = <String>{};
  Set<String> _lastSingleSelection = <String>{};
  bool _offlineSubmodeInitialized = false;
  final List<_DraftCardState> _offlineSplitCards = <_DraftCardState>[];

  bool get _projectScopeAvailable => _overview?.projectScopeAvailable ?? false;

  bool get _hasConfiguredPrimaryModel {
    final settings = _settings;
    if (settings == null) return false;
    return isRoleModelConfigured(
      settings: settings,
      cliConfig: _cliConfig,
      role: CliRoleSlot.primary,
      isDesktop: mounted ? isCliAgentDesktopContext(context) : isCliAgentDesktopSupported(),
    );
  }

  @override
  void initState() {
    super.initState();
    _overview = widget.initialOverview;
    _settings = widget.initialSettings;
    _offlineScope = _projectScopeAvailable ? 'project' : 'global';
    _cliNotifier = CliAgentsConfigStore.notifierFor(widget.gateway);
    _cliNotifier!.addListener(_onCliConfigChanged);
    _cliConfig =
        CliAgentsConfigStore.peek(widget.gateway, widget.appDataDir) ??
        CliAgentsConfigModel.defaults();
    if (widget.initialPickedFile != null) {
      _parsing = true;
    }
    unawaited(_loadCliConfig());
    _bootstrapMetadata();
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_settings == null) {
      final scoped = YggSettingsScope.maybeOf(context);
      if (scoped != null) {
        _settings = scoped;
      }
    }
    if (!_initialParseStarted && widget.initialPickedFile != null) {
      _initialParseStarted = true;
      unawaited(
        _parsePickedFile(
          widget.initialPickedFile!,
          AppLocalizations.of(context)!,
          setLoading: false,
        ),
      );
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
    _cancelActiveStream();
    _disposeDraftCards();
    _disposeOfflineSplitCards();
    _aiGoalCtrl.dispose();
    _offlineNameCtrl.dispose();
    _offlineTitleCtrl.dispose();
    _offlineSummaryCtrl.dispose();
    _offlineBodyCtrl.dispose();
    super.dispose();
  }

  void _disposeDraftCards() {
    for (final card in _draftCards) {
      card.dispose();
    }
    _draftCards.clear();
  }

  void _disposeOfflineSplitCards() {
    for (final card in _offlineSplitCards) {
      card.dispose();
    }
    _offlineSplitCards.clear();
  }

  List<StPresetEntryModel> _selectedEntries() {
    final parsed = _parsed;
    if (parsed == null) return const <StPresetEntryModel>[];
    final items = parsed.allEntries
        .where((e) => _selectedIds.contains(e.id))
        .toList();
    items.sort((a, b) => a.orderIndex.compareTo(b.orderIndex));
    return items;
  }

  bool _isStyleSplitEntry(StPresetEntryModel e, bool hasExplicitStyle) {
    if (e.switchGroup == 'style') return true;
    if (hasExplicitStyle) return false;
    final isDedicated =
        e.switchGroup == 'pov' ||
        e.switchGroup == 'length' ||
        e.switchGroup == 'agency_impersonate' ||
        e.switchGroup == 'agency_strict';
    return e.categoryHint == kNormsCategoryStyle && !isDedicated;
  }

  bool _canSplitSelected() {
    final selected = _selectedEntries()
        .where((e) => e.cleanedContent.trim().isNotEmpty)
        .toList();
    if (selected.length < 2) return false;
    final hasExplicitStyle = selected.any((e) => e.switchGroup == 'style');
    final styleEntries = selected
        .where((e) => _isStyleSplitEntry(e, hasExplicitStyle))
        .toList();
    final styleIds = styleEntries.map((e) => e.id).toSet();
    final narratorCount = selected
        .where((e) => !styleIds.contains(e.id) && e.categoryHint == kNormsCategoryNarrator)
        .length;
    final baseCount = selected
        .where((e) => !styleIds.contains(e.id) && e.categoryHint != kNormsCategoryNarrator)
        .length;
    final draftCount =
        styleEntries.length +
        (narratorCount > 0 ? 1 : 0) +
        (baseCount > 0 ? 1 : 0);
    return draftCount >= 2;
  }

  List<StPresetConflictModel> _computeSelectedConflicts({
    bool singleFileMode = false,
  }) {
    final selected = _selectedEntries();
    final conflicts = <StPresetConflictModel>[];
    final impersonate = selected
        .where((e) => e.switchGroup == 'agency_impersonate')
        .toList();
    final strict = selected
        .where((e) => e.switchGroup == 'agency_strict')
        .toList();
    if (impersonate.isNotEmpty && strict.isNotEmpty) {
      final combined = <StPresetEntryModel>[...impersonate, ...strict];
      conflicts.add(
        StPresetConflictModel(
          type: 'agency',
          values: const <String>['agency_impersonate', 'agency_strict'],
          entryIds: combined.map((e) => e.id).toList(),
          entryNames: combined.map((e) => e.name).toList(),
        ),
      );
    }
    final povMap = <String, List<StPresetEntryModel>>{};
    final lenMap = <String, List<StPresetEntryModel>>{};
    for (final e in selected) {
      final pov = e.extractedMeta?.pov.trim() ?? '';
      if (pov.isNotEmpty) {
        povMap.putIfAbsent(pov, () => <StPresetEntryModel>[]).add(e);
      }
      final length = e.extractedMeta?.length.trim() ?? '';
      if (length.isNotEmpty) {
        lenMap.putIfAbsent(length, () => <StPresetEntryModel>[]).add(e);
      }
    }
    if (povMap.length >= 2) {
      final unique = <String, StPresetEntryModel>{};
      for (final group in povMap.values) {
        for (final e in group) {
          unique[e.id] = e;
        }
      }
      conflicts.add(
        StPresetConflictModel(
          type: 'pov',
          values: povMap.keys.toList(),
          entryIds: unique.keys.toList(),
          entryNames: unique.values.map((e) => e.name).toList(),
        ),
      );
    }
    if (lenMap.length >= 2) {
      final unique = <String, StPresetEntryModel>{};
      for (final group in lenMap.values) {
        for (final e in group) {
          unique[e.id] = e;
        }
      }
      conflicts.add(
        StPresetConflictModel(
          type: 'length',
          values: lenMap.keys.toList(),
          entryIds: unique.keys.toList(),
          entryNames: unique.values.map((e) => e.name).toList(),
        ),
      );
    }
    if (singleFileMode) {
      final styles = selected.where((e) => e.switchGroup == 'style').toList();
      if (styles.length >= 2) {
        conflicts.add(
          StPresetConflictModel(
            type: 'multi_style_single',
            values: styles.map((e) => e.name).toList(),
            entryIds: styles.map((e) => e.id).toList(),
            entryNames: styles.map((e) => e.name).toList(),
          ),
        );
      }
    }
    return conflicts;
  }

  bool _sameIdSet(Set<String> a, Set<String> b) =>
      a.length == b.length && a.containsAll(b);

  String _conflictText(AppLocalizations l10n, StPresetConflictModel conflict) {
    final names = conflict.entryNames.join('、');
    final values = conflict.values.join('、');
    switch (conflict.type) {
      case 'agency':
        return l10n.stImportConflictAgency(names);
      case 'pov':
        return l10n.stImportConflictPov(values, names);
      case 'length':
        return l10n.stImportConflictLength(values, names);
      case 'multi_style_single':
        return l10n.stImportConflictMultiStyle(names);
      default:
        return conflict.message;
    }
  }

  Future<void> _bootstrapMetadata() async {
    if (_overview == null) {
      try {
        final raw = await widget.gateway.normsLoadOverview(
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
          localRoot: widget.localRoot,
        );
        if (!mounted) return;
        final ov = NormsOverviewModel.parse(raw);
        setState(() {
          _overview = ov;
          _offlineScope = ov.projectScopeAvailable ? 'project' : 'global';
        });
      } catch (_) {
        // Keep current state; save step will surface errors if any.
      }
    }
    if (_settings == null) {
      try {
        final loaded = await widget.gateway.storageLoadSettings(
          widget.appDataDir,
        );
        if (!mounted) return;
        setState(() => _settings = loaded);
      } catch (_) {
        // Treat missing settings as unconfigured primary model.
      }
    }
  }

  Future<void> _pickAndParseFile(AppLocalizations l10n) async {
    setState(() {
      _parsing = true;
      _error = null;
    });
    try {
      final picked = await pickStPresetJsonFile(
        overridePicker: widget.pickStPresetFile,
        dialogTitle: l10n.normsImportStAction,
      );
      if (!mounted) return;
      if (picked == null) {
        setState(() => _parsing = false);
        return;
      }
      await _parsePickedFile(picked, l10n, setLoading: false);
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _parsing = false;
        _error = l10n.stImportReadFileFailed(err.toString());
      });
    }
  }

  Future<void> _parsePickedFile(
    StPresetPickedFile picked,
    AppLocalizations l10n, {
    bool setLoading = true,
  }) async {
    if (setLoading) {
      setState(() {
        _parsing = true;
        _error = null;
      });
    }
    try {
      final pickedName = picked.name;
      final hasPath = picked.path != null && picked.path!.trim().isNotEmpty;
      final hasBytes = picked.bytes != null && picked.bytes!.isNotEmpty;
      if (!hasPath && !hasBytes) {
        if (!mounted) return;
        setState(() {
          _parsing = false;
          _error = l10n.stImportPickUnsupportedNotice;
        });
        return;
      }
      final rawJson = await widget.gateway.normsParseStPreset(
        sourcePath: hasPath ? picked.path : null,
        fileName: pickedName,
        rawBytes: hasPath ? null : picked.bytes,
      );
      if (!mounted) return;
      final parsed = StPresetParsedModel.parse(rawJson);
      _disposeDraftCards();
      _disposeOfflineSplitCards();
      setState(() {
        _parsing = false;
        _fileName = pickedName;
        _parsed = parsed;
        _convertResult = null;
        _aiError = null;
        _streamBuffer = '';
        _selectedIds
          ..clear()
          ..addAll(
            parsed.enabledEntries
                .where((e) => e.defaultSelected)
                .map((e) => e.id),
          );
        _expandedEntryIds.clear();
        _disabledExpanded = false;
        _filteredExpanded = false;
        _offlineSubmodeInitialized = false;
        _lastSplitSelection = <String>{};
        _lastSingleSelection = <String>{};
        _offlineNameEditedByUser = false;
        _offlineBodyEditedByUser = false;
        _offlineNameCtrl.clear();
        _offlineTitleCtrl.text = parsed.summary.sourceName;
        _offlineSummaryCtrl.clear();
        _offlineBodyCtrl.clear();
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _parsing = false;
        _error = l10n.stImportReadFileFailed(err.toString());
      });
    }
  }

  Future<void> _ensureOfflineSubmodePreview(AppLocalizations l10n) async {
    if (!_offlineSubmodeInitialized ||
        (!_sameIdSet(_selectedIds, _lastSplitSelection) &&
            !_sameIdSet(_selectedIds, _lastSingleSelection))) {
      setState(() {
        _offlineSubmode = _canSplitSelected() ? 'split' : 'single';
        _offlineSubmodeInitialized = true;
      });
    }
    if (_offlineSubmode == 'split') {
      if (_offlineSplitCards.isEmpty ||
          !_sameIdSet(_selectedIds, _lastSplitSelection)) {
        await _buildOfflineSplitPreview(l10n);
      }
    } else if (_offlineBodyCtrl.text.trim().isEmpty ||
        (!_offlineBodyEditedByUser &&
            !_sameIdSet(_selectedIds, _lastSingleSelection))) {
      await _buildOfflinePreview(l10n);
    }
  }

  Future<void> _goToConvertStep(AppLocalizations l10n) async {
    if (_selectedIds.isEmpty) {
      setState(() => _error = l10n.stImportNeedEntriesNotice);
      return;
    }
    setState(() {
      _step = 1;
      _error = null;
      _aiError = null;
    });
    if (_mode == 'offline') {
      await _ensureOfflineSubmodePreview(l10n);
    }
  }

  Future<void> _buildOfflineSplitPreview(AppLocalizations l10n) async {
    final parsed = _parsed;
    if (parsed == null || _selectedIds.isEmpty) return;
    setState(() {
      _mergingOffline = true;
      _error = null;
    });
    try {
      final payload = jsonEncode(<String, dynamic>{
        'parsed': parsed.toPayloadJson(),
        'options': <String, dynamic>{
          'selectedIds': _selectedIds.toList(),
          'splitByCategory': true,
        },
      });
      final raw = await widget.gateway.normsMergeStPresetMarkdown(
        payloadJson: payload,
      );
      if (!mounted) return;
      final split = StPresetSplitResultModel.parse(raw);
      final defaultScope = _projectScopeAvailable ? 'project' : 'global';
      _disposeOfflineSplitCards();
      for (final d in split.drafts) {
        _offlineSplitCards.add(_DraftCardState(d, defaultScope));
      }
      setState(() {
        _mergingOffline = false;
        _lastSplitSelection = Set<String>.from(_selectedIds);
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _mergingOffline = false;
        _error = err.toString();
      });
    }
  }

  Future<void> _buildOfflinePreview(
    AppLocalizations l10n, {
    bool preserveUserBody = false,
    bool clearAutoName = false,
  }) async {
    final parsed = _parsed;
    if (parsed == null || _selectedIds.isEmpty) return;
    setState(() {
      _mergingOffline = true;
      _error = null;
    });
    try {
      final nameInput = clearAutoName ? '' : _offlineNameCtrl.text.trim();
      final payload = jsonEncode(<String, dynamic>{
        'parsed': parsed.toPayloadJson(),
        'options': <String, dynamic>{
          'selectedIds': _selectedIds.toList(),
          'category': _offlineCategory,
          if (nameInput.isNotEmpty) 'name': nameInput,
          if (_offlineTitleCtrl.text.trim().isNotEmpty)
            'title': _offlineTitleCtrl.text.trim(),
          if (_offlineSummaryCtrl.text.trim().isNotEmpty)
            'summary': _offlineSummaryCtrl.text.trim(),
        },
      });
      final raw = await widget.gateway.normsMergeStPresetMarkdown(
        payloadJson: payload,
      );
      if (!mounted) return;
      final merged = StPresetMergeResultModel.parse(raw);
      setState(() {
        _mergingOffline = false;
        _lastSingleSelection = Set<String>.from(_selectedIds);
        if (clearAutoName || !_offlineNameEditedByUser) {
          _offlineNameCtrl.text = merged.name;
        }
        if (_offlineTitleCtrl.text.trim().isEmpty) {
          _offlineTitleCtrl.text =
              merged.meta[kNormsMetaTitle]?.toString() ?? merged.name;
        }
        if (!preserveUserBody) {
          _offlineBodyCtrl.text = merged.body;
        }
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _mergingOffline = false;
        _error = err.toString();
      });
    }
  }

  Future<void> _startAiConvert(AppLocalizations l10n) async {
    final parsed = _parsed;
    final settings = _settings;
    if (parsed == null || settings == null || !_hasConfiguredPrimaryModel) {
      return;
    }
    if (_selectedIds.isEmpty) {
      setState(() => _aiError = l10n.stImportNeedEntriesNotice);
      return;
    }
    await _cancelActiveStream();
    _disposeDraftCards();
    setState(() {
      _streaming = true;
      _aiError = null;
      _error = null;
      _streamBuffer = '';
      _convertResult = null;
    });
    try {
      final promptPayload = jsonEncode(<String, dynamic>{
        'parsed': parsed.toPayloadJson(),
        'options': <String, dynamic>{
          'selectedIds': _selectedIds.toList(),
          if (_aiGoalCtrl.text.trim().isNotEmpty)
            'userGoal': _aiGoalCtrl.text.trim(),
        },
      });
      final rawPrompt = await widget.gateway.normsBuildStConvertPrompt(
        payloadJson: promptPayload,
      );
      if (!mounted) return;
      final promptMap = jsonDecode(rawPrompt) as Map<String, dynamic>;
      final rawMsgs = (promptMap['messages'] as List<dynamic>? ?? const [])
          .whereType<Map<dynamic, dynamic>>()
          .map(
            (m) => LlmMessage(
              role: (m['role'] ?? 'user').toString(),
              content: (m['content'] ?? '').toString(),
            ),
          )
          .toList(growable: false);
      final reqId = 'st-import-${++_reqSeq}-${DateTime.now().microsecondsSinceEpoch}';
      final req = buildRoleLlmStreamRequest(
        requestId: reqId,
        settings: settings,
        cliConfig: _cliConfig,
        appDataDir: widget.appDataDir,
        role: CliRoleSlot.primary,
        isDesktop: isCliAgentDesktopContext(context),
        messages: rawMsgs,
        responseMode: LlmResponseMode.promptJson,
      );
      _activeRequestId = reqId;
      final completer = Completer<void>();
      var failed = false;
      var cancelled = false;
      _streamSub = widget.gateway.llmStreamChat(req).listen(
        (LlmStreamEvent event) {
          if (!mounted) return;
          switch (event.kind) {
            case LlmStreamEventKind.delta:
              setState(() => _streamBuffer += event.delta);
            case LlmStreamEventKind.reasoningDelta:
              break;
            case LlmStreamEventKind.done:
              if (!completer.isCompleted) completer.complete();
            case LlmStreamEventKind.cancelled:
              cancelled = true;
              if (!completer.isCompleted) completer.complete();
            case LlmStreamEventKind.error:
              failed = true;
              setState(
                () => _aiError = l10n.stImportAiFailedNotice(
                  event.error ?? l10n.stImportAiEmptyModelReplyNotice,
                ),
              );
              if (!completer.isCompleted) completer.complete();
          }
        },
        onError: (Object err) {
          failed = true;
          if (mounted) {
            setState(() => _aiError = l10n.stImportAiFailedNotice('$err'));
          }
          if (!completer.isCompleted) completer.complete();
        },
        onDone: () {
          if (!completer.isCompleted) completer.complete();
        },
      );
      await completer.future;
      await _streamSub?.cancel();
      _streamSub = null;
      _activeRequestId = null;
      if (!mounted) return;
      if (failed || cancelled) {
        setState(() => _streaming = false);
        return;
      }
      final trimmed = _streamBuffer.trim();
      if (trimmed.isEmpty) {
        setState(() {
          _streaming = false;
          _aiError = l10n.stImportAiEmptyModelReplyNotice;
        });
        return;
      }
      final parsedRespRaw = await widget.gateway.normsParseStConvertResponse(
        rawText: trimmed,
        optionsJson: jsonEncode(<String, String>{
          'baseName': parsed.summary.sourceName,
        }),
      );
      if (!mounted) return;
      final converted = StPresetConvertResultModel.parse(parsedRespRaw);
      final defaultScope = _projectScopeAvailable ? 'project' : 'global';
      _disposeDraftCards();
      for (final d in converted.allDrafts) {
        _draftCards.add(_DraftCardState(d, defaultScope));
      }
      setState(() {
        _streaming = false;
        _convertResult = converted;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _streaming = false;
        _aiError = l10n.stImportAiFailedNotice(err.toString());
      });
    }
  }

  Future<void> _cancelActiveStream() async {
    final reqId = _activeRequestId;
    _activeRequestId = null;
    await _streamSub?.cancel();
    _streamSub = null;
    if (reqId != null) {
      try {
        await widget.gateway.llmCancelStream(reqId);
      } catch (_) {
        // Ignore cancellation race.
      }
    }
    if (mounted && _streaming) {
      setState(() => _streaming = false);
    }
  }

  void _handleClose() {
    unawaited(_cancelActiveStream());
    if (widget.embedded) {
      widget.onClose?.call();
      return;
    }
    Navigator.of(context).pop();
  }

  void _completeSave(NormsOverviewModel? latest) {
    if (widget.embedded) {
      setState(() => _saving = false);
      if (latest != null) {
        widget.onSaved?.call(latest);
      } else {
        widget.onClose?.call();
      }
      return;
    }
    Navigator.of(context).pop(latest);
  }

  Future<void> _saveDraftCardList(
    List<_DraftCardState> cards,
    AppLocalizations l10n,
  ) async {
    final enabledCards = cards.where((c) => c.enabled).toList();
    if (enabledCards.isEmpty) {
      setState(() => _error = l10n.stImportNoDraftSelectedNotice);
      return;
    }
    for (final card in enabledCards) {
      if (card.nameCtrl.text.trim().isEmpty) {
        setState(() => _error = l10n.normsNameRequired);
        return;
      }
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      NormsOverviewModel? latest = _overview;
      String? defaultTextNorms;
      String? defaultStyle;
      for (final card in enabledCards) {
        final targetScope = _projectScopeAvailable ? card.scope : 'global';
        final safeName = card.nameCtrl.text.trim();
        final raw = await widget.gateway.normsSavePreset(
          appDataDir: widget.appDataDir,
          scope: targetScope,
          worldId: widget.worldId,
          localRoot: widget.localRoot,
          category: card.category,
          name: safeName,
          metaJson: jsonEncode(card.buildMeta()),
          body: card.bodyCtrl.text.trim(),
        );
        latest = NormsOverviewModel.parse(raw);
        if (card.category == kNormsCategoryText) {
          defaultTextNorms ??= safeName;
        } else if (card.category == kNormsCategoryStyle) {
          defaultStyle ??= safeName;
        }
      }
      if (_setAsDefault &&
          _projectScopeAvailable &&
          (defaultTextNorms != null || defaultStyle != null)) {
        final cur = latest?.config ?? const NormsProjectConfigModel();
        final cfgRaw = await widget.gateway.normsUpdateProjectConfig(
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
          localRoot: widget.localRoot,
          textNorms: defaultTextNorms ?? cur.textNorms,
          stylePreset: defaultStyle ?? cur.stylePreset,
        );
        latest = NormsOverviewModel.parse(cfgRaw);
      }
      if (!mounted) return;
      _completeSave(latest);
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = l10n.stImportSaveErrorNotice(err.toString());
      });
    }
  }

  Future<void> _saveAiDrafts(AppLocalizations l10n) =>
      _saveDraftCardList(_draftCards, l10n);

  Future<void> _saveOfflinePreset(AppLocalizations l10n) async {
    if (_offlineSubmode == 'split') {
      await _saveDraftCardList(_offlineSplitCards, l10n);
      return;
    }
    final name = _offlineNameCtrl.text.trim();
    if (name.isEmpty) {
      setState(() => _error = l10n.normsNameRequired);
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final meta = <String, String>{};
      final title = _offlineTitleCtrl.text.trim();
      final summary = _offlineSummaryCtrl.text.trim();
      if (_offlineCategory == kNormsCategoryNarrator) {
        if (title.isNotEmpty) meta[kNormsMetaNarratorName] = title;
        if (summary.isNotEmpty) meta[kNormsMetaNarratorRole] = summary;
      } else {
        if (title.isNotEmpty) meta[kNormsMetaTitle] = title;
        if (summary.isNotEmpty) meta[kNormsMetaSummary] = summary;
      }
      final targetScope = _projectScopeAvailable ? _offlineScope : 'global';
      final raw = await widget.gateway.normsSavePreset(
        appDataDir: widget.appDataDir,
        scope: targetScope,
        worldId: widget.worldId,
        localRoot: widget.localRoot,
        category: _offlineCategory,
        name: name,
        metaJson: jsonEncode(meta),
        body: _offlineBodyCtrl.text.trim(),
      );
      var latest = NormsOverviewModel.parse(raw);
      if (_setAsDefault &&
          _projectScopeAvailable &&
          _offlineCategory != kNormsCategoryNarrator) {
        final cfgRaw = await widget.gateway.normsUpdateProjectConfig(
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
          localRoot: widget.localRoot,
          textNorms: _offlineCategory == kNormsCategoryText
              ? name
              : latest.config.textNorms,
          stylePreset: _offlineCategory == kNormsCategoryStyle
              ? name
              : latest.config.stylePreset,
        );
        latest = NormsOverviewModel.parse(cfgRaw);
      }
      if (!mounted) return;
      _completeSave(latest);
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _error = l10n.stImportSaveErrorNotice(err.toString());
      });
    }
  }

  String _formatBytes(int bytes) {
    if (bytes >= 1024 * 1024) {
      return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
    }
    if (bytes >= 1024) return '${(bytes / 1024).toStringAsFixed(1)} KB';
    return '$bytes B';
  }

  String _categoryLabel(AppLocalizations l10n, String cat) {
    if (cat == kNormsCategoryStyle) return l10n.normsCategoryStyle;
    if (cat == kNormsCategoryNarrator) return l10n.normsCategoryNarrator;
    if (cat == kStHintPlayRule) return l10n.stImportHintPlayRule;
    if (cat == kStHintShell) return l10n.stImportHintShell;
    return l10n.normsCategoryText;
  }

  String _noiseLabel(AppLocalizations l10n, String reason) {
    switch (reason) {
      case 'marker':
        return l10n.stImportNoiseMarker;
      case 'var_reset':
        return l10n.stImportNoiseVarReset;
      case 'random_noise':
        return l10n.stImportNoiseRandom;
      case 'xml_wrapper':
        return l10n.stImportNoiseXml;
      case 'slot_wrapper':
        return l10n.stImportNoiseSlotWrapper;
      case 'prefill_stub':
        return l10n.stImportNoisePrefillStub;
      default:
        return l10n.stImportNoiseSeparator;
    }
  }

  Widget _buildFlagPills(
    AppLocalizations l10n,
    YggThemeTokens tokens,
    StPresetEntryFlags flags,
  ) {
    final labels = <String>[
      if (flags.hasMacros) l10n.stImportFlagMacros,
      if (flags.hasEjs) l10n.stImportFlagEjs,
      if (flags.hasHtml) l10n.stImportFlagHtml,
      if (flags.hasCoT) l10n.stImportFlagCot,
      if (flags.hasJailbreak) l10n.stImportFlagJailbreak,
    ];
    if (labels.isEmpty) return const SizedBox.shrink();
    return Wrap(
      spacing: 4,
      runSpacing: 4,
      children: <Widget>[
        for (final label in labels)
          YggPill(
            label: label,
            foreground: tokens.semanticWarning,
            background: tokens.semanticWarning.withValues(alpha: 0.12),
            compact: true,
          ),
      ],
    );
  }

  Widget _buildEntryTile(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    StPresetEntryModel entry, {
    bool selectable = true,
  }) {
    final checked = _selectedIds.contains(entry.id);
    final expanded = _expandedEntryIds.contains(entry.id);
    return Container(
      key: Key('st-entry-card-${entry.id}'),
      margin: const EdgeInsets.only(bottom: 6),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
      decoration: BoxDecoration(
        color: checked && selectable ? tokens.accentPrimarySoft : tokens.surface,
        borderRadius: BorderRadius.circular(YggRadii.sm),
        border: Border.all(color: tokens.borderSubtle),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              if (selectable)
                Checkbox(
                  key: Key('st-entry-check-${entry.id}'),
                  value: checked,
                  visualDensity: VisualDensity.compact,
                  onChanged: (bool? val) {
                    setState(() {
                      if (val == true) {
                        _selectedIds.add(entry.id);
                      } else {
                        _selectedIds.remove(entry.id);
                      }
                    });
                  },
                ),
              Expanded(
                child: Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: <Widget>[
                    Text(
                      entry.name,
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        color: tokens.inkPrimary,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                    YggPill(
                      label: entry.noiseReason != null
                          ? _noiseLabel(l10n, entry.noiseReason!)
                          : _categoryLabel(l10n, entry.categoryHint),
                      foreground: entry.noiseReason != null
                          ? tokens.inkTertiary
                          : tokens.accentPrimary,
                      background: entry.noiseReason != null
                          ? tokens.surfaceSubtle
                          : tokens.accentPrimarySoft,
                      compact: true,
                    ),
                    Text(
                      l10n.stImportCharCount(entry.charCount),
                      style: Theme.of(context).textTheme.labelSmall?.copyWith(
                        color: tokens.inkTertiary,
                      ),
                    ),
                    _buildFlagPills(l10n, tokens, entry.flags),
                  ],
                ),
              ),
              TextButton(
                key: Key('st-entry-expand-${entry.id}'),
                onPressed: () {
                  setState(() {
                    if (expanded) {
                      _expandedEntryIds.remove(entry.id);
                    } else {
                      _expandedEntryIds.add(entry.id);
                    }
                  });
                },
                child: Text(
                  expanded
                      ? l10n.stImportCollapsePreview
                      : l10n.stImportExpandPreview,
                ),
              ),
            ],
          ),
          if (expanded && entry.cleanedContent.isNotEmpty)
            Container(
              width: double.infinity,
              margin: const EdgeInsets.only(top: 6),
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: tokens.surfaceSubtle,
                borderRadius: BorderRadius.circular(YggRadii.sm),
              ),
              child: SelectableText(
                entry.cleanedContent,
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: tokens.inkPrimary,
                  height: 1.5,
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildSamplingStrip(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    StPresetSamplingModel sampling,
  ) {
    if (!sampling.hasAny) return const SizedBox.shrink();
    final items = <String>[
      if (sampling.temperature != null) 'Temperature ${sampling.temperature}',
      if (sampling.maxTokens != null) 'Max Tokens ${sampling.maxTokens}',
      if (sampling.topP != null) 'Top P ${sampling.topP}',
      if (sampling.topK != null) 'Top K ${sampling.topK}',
      if (sampling.frequencyPenalty != null)
        'Freq Penalty ${sampling.frequencyPenalty}',
      if (sampling.presencePenalty != null)
        'Pres Penalty ${sampling.presencePenalty}',
    ];
    return Wrap(
      key: const Key('st-sampling-strip'),
      spacing: 6,
      runSpacing: 4,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: <Widget>[
        Text(
          l10n.stImportSamplingLabel,
          style: Theme.of(context).textTheme.labelSmall?.copyWith(
            color: tokens.inkTertiary,
          ),
        ),
        for (final item in items)
          YggPill(
            label: item,
            foreground: tokens.inkSecondary,
            background: tokens.surfaceSubtle,
            compact: true,
          ),
      ],
    );
  }

  Widget _buildConflictBanner(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    List<StPresetConflictModel> conflicts,
  ) {
    if (conflicts.isEmpty) return const SizedBox.shrink();
    return Container(
      key: const Key('st-conflict-banner'),
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: tokens.semanticWarning.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(YggRadii.md),
        border: Border.all(
          color: tokens.semanticWarning.withValues(alpha: 0.35),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            l10n.stImportConflictTitle,
            style: Theme.of(context).textTheme.labelMedium?.copyWith(
              color: tokens.semanticWarning,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 4),
          for (final conflict in conflicts)
            Text(
              '- ${_conflictText(l10n, conflict)}',
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: tokens.inkPrimary,
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildPickStep(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final parsed = _parsed;
    final shellSkippedCount = parsed == null
        ? 0
        : parsed.enabledEntries
              .where((e) => e.categoryHint == kStHintShell)
              .length;
    final selectedConflicts = parsed == null
        ? const <StPresetConflictModel>[]
        : _computeSelectedConflicts();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: tokens.surfaceSubtle,
            borderRadius: BorderRadius.circular(YggRadii.md),
            border: Border.all(color: tokens.borderSubtle),
          ),
          child: Row(
            children: <Widget>[
              Icon(YggIcons.fileCode, size: 18, color: tokens.inkSecondary),
              const SizedBox(width: 8),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      _fileName != null
                          ? l10n.stImportFileLabel(_fileName!)
                          : l10n.stImportEmptyTitle,
                      style: Theme.of(context).textTheme.titleSmall?.copyWith(
                        color: tokens.inkPrimary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      l10n.stImportEmptyBody,
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: tokens.inkSecondary,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              FilledButton.icon(
                key: const Key('st-import-pick-file-btn'),
                onPressed: _parsing ? null : () => _pickAndParseFile(l10n),
                icon: const Icon(YggIcons.importFile, size: 14),
                label: Text(
                  _fileName != null
                      ? l10n.stImportRepickFileBtn
                      : l10n.stImportPickFileBtn,
                ),
              ),
            ],
          ),
        ),
        if (_parsing) ...<Widget>[
          const SizedBox(height: 16),
          Row(
            children: <Widget>[
              SizedBox(
                width: 16,
                height: 16,
                child: CircularProgressIndicator(
                  strokeWidth: 2,
                  color: tokens.accentPrimary,
                ),
              ),
              const SizedBox(width: 8),
              Text(l10n.stImportParsingNotice),
            ],
          ),
        ] else if (parsed != null) ...<Widget>[
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: <Widget>[
              YggPill(
                label: l10n.stImportSummaryLine(
                  parsed.summary.enabledCount,
                  parsed.summary.disabledCount,
                  parsed.summary.filteredCount,
                ),
                foreground: tokens.inkPrimary,
                background: tokens.surfaceSubtle,
                compact: true,
              ),
              if (parsed.summary.unwrappedVarCount > 0)
                YggPill(
                  label: l10n.stImportUnwrappedVarsBadge(
                    parsed.summary.unwrappedVarCount,
                  ),
                  foreground: tokens.accentPrimary,
                  background: tokens.accentPrimarySoft,
                  compact: true,
                ),
              if (parsed.summary.hasExtensions)
                YggPill(
                  label: parsed.summary.regexScriptCount > 0
                      ? l10n.stImportExtensionsStrippedRegex(
                          _formatBytes(parsed.summary.strippedExtensionsBytes),
                          parsed.summary.regexScriptCount,
                        )
                      : l10n.stImportExtensionsStripped(
                          _formatBytes(parsed.summary.strippedExtensionsBytes),
                        ),
                  foreground: tokens.semanticWarning,
                  background: tokens.semanticWarning.withValues(alpha: 0.12),
                  compact: true,
                ),
            ],
          ),
          if (parsed.sampling.hasAny) ...<Widget>[
            const SizedBox(height: 8),
            _buildSamplingStrip(context, l10n, tokens, parsed.sampling),
          ],
          if (shellSkippedCount > 0)
            Container(
              key: const Key('st-shell-skipped-banner'),
              margin: const EdgeInsets.only(top: 8),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              decoration: BoxDecoration(
                color: tokens.surfaceSubtle,
                borderRadius: BorderRadius.circular(YggRadii.md),
                border: Border.all(color: tokens.borderSubtle),
              ),
              child: Text(
                l10n.stImportShellSkippedNotice(shellSkippedCount),
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: tokens.inkSecondary,
                ),
              ),
            ),
          _buildConflictBanner(context, l10n, tokens, selectedConflicts),
          const SizedBox(height: 10),
          for (final entry in parsed.enabledEntries)
            _buildEntryTile(context, l10n, tokens, entry),
          if (parsed.disabledEntries.isNotEmpty) ...<Widget>[
            const SizedBox(height: 8),
            InkWell(
              key: const Key('st-disabled-section-toggle'),
              onTap: () =>
                  setState(() => _disabledExpanded = !_disabledExpanded),
              borderRadius: BorderRadius.circular(YggRadii.sm),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 4),
                child: Row(
                  children: <Widget>[
                    Icon(
                      _disabledExpanded
                          ? YggIcons.chevronDown
                          : YggIcons.chevronRight,
                      size: 15,
                      color: tokens.inkSecondary,
                    ),
                    const SizedBox(width: 4),
                    Text(
                      l10n.stImportDisabledSection(
                        parsed.disabledEntries.length,
                      ),
                      style: Theme.of(context).textTheme.labelLarge?.copyWith(
                        color: tokens.inkSecondary,
                      ),
                    ),
                  ],
                ),
              ),
            ),
            if (_disabledExpanded)
              for (final entry in parsed.disabledEntries)
                _buildEntryTile(context, l10n, tokens, entry),
          ],
          if (parsed.filteredEntries.isNotEmpty) ...<Widget>[
            const SizedBox(height: 6),
            InkWell(
              key: const Key('st-filtered-section-toggle'),
              onTap: () =>
                  setState(() => _filteredExpanded = !_filteredExpanded),
              borderRadius: BorderRadius.circular(YggRadii.sm),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 4),
                child: Row(
                  children: <Widget>[
                    Icon(
                      _filteredExpanded
                          ? YggIcons.chevronDown
                          : YggIcons.chevronRight,
                      size: 15,
                      color: tokens.inkTertiary,
                    ),
                    const SizedBox(width: 4),
                    Expanded(
                      child: Text(
                        l10n.stImportFilteredSection(
                          parsed.filteredEntries.length,
                        ),
                        style: Theme.of(context).textTheme.labelLarge?.copyWith(
                          color: tokens.inkTertiary,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            if (_filteredExpanded) ...<Widget>[
              Wrap(
                spacing: 6,
                runSpacing: 4,
                children: <Widget>[
                  for (final pair in parsed.filteredBreakdown.entries)
                    YggPill(
                      label: '${_noiseLabel(l10n, pair.key)} ${pair.value}',
                      foreground: tokens.inkTertiary,
                      background: tokens.surfaceSubtle,
                      compact: true,
                    ),
                ],
              ),
              const SizedBox(height: 6),
              for (final entry in parsed.filteredEntries)
                _buildEntryTile(
                  context,
                  l10n,
                  tokens,
                  entry,
                  selectable: false,
                ),
            ],
          ],
        ],
      ],
    );
  }

  Widget _buildScopeDropdown(
    AppLocalizations l10n, {
    required Key key,
    required String value,
    required ValueChanged<String> onChanged,
  }) {
    final effective = _projectScopeAvailable ? value : 'global';
    return SizedBox(
      width: 120,
      child: KeyedSubtree(
        key: ValueKey<String>('$key-$effective'),
        child: DropdownButtonFormField<String>(
          key: key,
          initialValue: effective,
          isExpanded: true,
          decoration: InputDecoration(
            labelText: l10n.normsFieldScope,
            border: const OutlineInputBorder(),
            isDense: true,
          ),
          items: <DropdownMenuItem<String>>[
            if (_projectScopeAvailable)
              DropdownMenuItem<String>(
                value: 'project',
                child: Text(l10n.normsScopeProject),
              ),
            DropdownMenuItem<String>(
              value: 'global',
              child: Text(l10n.normsScopeGlobal),
            ),
          ],
          onChanged: !_projectScopeAvailable || _saving
              ? null
              : (String? next) {
                  if (next != null) onChanged(next);
                },
        ),
      ),
    );
  }

  Widget _buildDraftCard(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    _DraftCardState card,
  ) {
    return Container(
      key: Key('st-draft-card-${card.slot}'),
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: card.enabled ? tokens.surface : tokens.surfaceSubtle,
        borderRadius: BorderRadius.circular(YggRadii.md),
        border: Border.all(
          color: card.enabled ? tokens.accentPrimary : tokens.borderSubtle,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Checkbox(
                key: Key('st-draft-enable-${card.slot}'),
                value: card.enabled,
                visualDensity: VisualDensity.compact,
                onChanged: _saving
                    ? null
                    : (bool? val) =>
                          setState(() => card.enabled = val == true),
              ),
              Text(
                _categoryLabel(l10n, card.category),
                style: Theme.of(context).textTheme.titleSmall?.copyWith(
                  color: tokens.inkPrimary,
                  fontWeight: FontWeight.w600,
                ),
              ),
              const SizedBox(width: 6),
              Text(
                l10n.stImportDraftEnable,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: tokens.inkSecondary,
                ),
              ),
              const Spacer(),
              if (card.enabled)
                _buildScopeDropdown(
                  l10n,
                  key: Key('st-draft-scope-${card.slot}'),
                  value: card.scope,
                  onChanged: (String next) => setState(() => card.scope = next),
                ),
            ],
          ),
          if (card.enabled) ...<Widget>[
            const SizedBox(height: 8),
            Row(
              children: <Widget>[
                Expanded(
                  child: TextField(
                    key: Key('st-draft-name-${card.slot}'),
                    controller: card.nameCtrl,
                    decoration: InputDecoration(
                      labelText: l10n.normsFieldName,
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: TextField(
                    controller: card.titleCtrl,
                    decoration: InputDecoration(
                      labelText: card.category == kNormsCategoryNarrator
                          ? l10n.normsFieldNarratorName
                          : l10n.normsFieldTitle,
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            if (card.category == kNormsCategoryNarrator) ...<Widget>[
              Row(
                children: <Widget>[
                  Expanded(
                    child: TextField(
                      controller: card.roleCtrl,
                      decoration: InputDecoration(
                        labelText: l10n.normsFieldNarratorRole,
                        border: const OutlineInputBorder(),
                        isDense: true,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: TextField(
                      controller: card.traitsCtrl,
                      decoration: InputDecoration(
                        labelText: l10n.normsFieldNarratorTraits,
                        border: const OutlineInputBorder(),
                        isDense: true,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              TextField(
                controller: card.voiceCtrl,
                decoration: InputDecoration(
                  labelText: l10n.normsFieldNarratorVoice,
                  border: const OutlineInputBorder(),
                  isDense: true,
                ),
              ),
            ] else ...<Widget>[
              TextField(
                controller: card.summaryCtrl,
                decoration: InputDecoration(
                  labelText: l10n.normsFieldSummary,
                  border: const OutlineInputBorder(),
                  isDense: true,
                ),
              ),
              if (card.category == kNormsCategoryStyle) ...<Widget>[
                const SizedBox(height: 8),
                Row(
                  children: <Widget>[
                    Expanded(
                      child: TextField(
                        controller: card.povCtrl,
                        decoration: InputDecoration(
                          labelText: l10n.normsFieldPov,
                          border: const OutlineInputBorder(),
                          isDense: true,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: TextField(
                        controller: card.lengthCtrl,
                        decoration: InputDecoration(
                          labelText: l10n.normsFieldLength,
                          border: const OutlineInputBorder(),
                          isDense: true,
                        ),
                      ),
                    ),
                  ],
                ),
              ],
            ],
            const SizedBox(height: 8),
            TextField(
              key: Key('st-draft-body-${card.slot}'),
              controller: card.bodyCtrl,
              minLines: 4,
              maxLines: 8,
              decoration: InputDecoration(
                labelText: l10n.normsFieldBody,
                alignLabelWithHint: true,
                border: const OutlineInputBorder(),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildAiMode(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final settings = _settings;
    final modelName = settings == null
        ? ''
        : roleModelDisplayLabel(
            settings: settings,
            cliConfig: _cliConfig,
            role: CliRoleSlot.primary,
            isDesktop: isCliAgentDesktopContext(context),
          );
    final canDefault =
        _projectScopeAvailable &&
        _draftCards.any(
          (c) => c.enabled && c.category != kNormsCategoryNarrator,
        );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        if (!_hasConfiguredPrimaryModel)
          Container(
            key: const Key('st-ai-unconfigured-banner'),
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: tokens.semanticWarning.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(YggRadii.md),
              border: Border.all(
                color: tokens.semanticWarning.withValues(alpha: 0.35),
              ),
            ),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: Text(
                    l10n.stImportAiUnconfiguredBody,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: tokens.inkPrimary,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                OutlinedButton(
                  key: const Key('st-switch-offline-btn'),
                  onPressed: () async {
                    setState(() => _mode = 'offline');
                    await _ensureOfflineSubmodePreview(l10n);
                  },
                  child: Text(l10n.stImportSwitchOfflineBtn),
                ),
              ],
            ),
          )
        else ...<Widget>[
          Row(
            children: <Widget>[
              YggPill(
                label: l10n.stImportAiDefaultModelBadge(modelName),
                foreground: tokens.accentPrimary,
                background: tokens.accentPrimarySoft,
                compact: true,
              ),
              const Spacer(),
              if (_streaming)
                OutlinedButton.icon(
                  key: const Key('st-ai-stop-btn'),
                  onPressed: _cancelActiveStream,
                  icon: const Icon(YggIcons.stop, size: 14),
                  label: Text(l10n.stImportAiStopBtn),
                )
              else
                FilledButton.icon(
                  key: const Key('st-ai-convert-btn'),
                  onPressed: _saving ? null : () => _startAiConvert(l10n),
                  icon: const Icon(YggIcons.sparkles, size: 14),
                  label: Text(l10n.stImportAiStartBtn),
                ),
            ],
          ),
          const SizedBox(height: 8),
          TextField(
            key: const Key('st-ai-goal-field'),
            controller: _aiGoalCtrl,
            enabled: !_streaming && !_saving,
            decoration: InputDecoration(
              labelText: l10n.stImportAiGoalLabel,
              hintText: l10n.stImportAiGoalHint,
              border: const OutlineInputBorder(),
              isDense: true,
            ),
          ),
        ],
        if (_aiError != null) ...<Widget>[
          const SizedBox(height: 8),
          Container(
            key: const Key('st-ai-error-banner'),
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: tokens.semanticError.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(YggRadii.sm),
            ),
            child: Text(
              _aiError!,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: tokens.semanticError,
              ),
            ),
          ),
        ],
        if (_streaming) ...<Widget>[
          const SizedBox(height: 10),
          Text(
            l10n.stImportAiStreamingNotice,
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
              color: tokens.accentPrimary,
            ),
          ),
          const SizedBox(height: 4),
          Container(
            constraints: const BoxConstraints(maxHeight: 160),
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: tokens.surfaceSubtle,
              borderRadius: BorderRadius.circular(YggRadii.sm),
            ),
            child: SingleChildScrollView(
              child: SelectableText(
                _streamBuffer,
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: tokens.inkSecondary,
                ),
              ),
            ),
          ),
        ],
        if (_convertResult != null) ...<Widget>[
          const SizedBox(height: 10),
          if (!_projectScopeAvailable)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(
                l10n.stImportGlobalOnlyHint,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: tokens.inkSecondary,
                ),
              ),
            ),
          for (final card in _draftCards)
            _buildDraftCard(context, l10n, tokens, card),
          if (_convertResult!.droppedNotes.isNotEmpty)
            Container(
              key: const Key('st-dropped-notes'),
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: tokens.surfaceSubtle,
                borderRadius: BorderRadius.circular(YggRadii.sm),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Text(
                    l10n.stImportDroppedNotesTitle,
                    style: Theme.of(context).textTheme.labelMedium?.copyWith(
                      color: tokens.inkSecondary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 4),
                  for (final note in _convertResult!.droppedNotes)
                    Text(
                      '- $note',
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: tokens.inkTertiary,
                      ),
                    ),
                ],
              ),
            ),
          if (canDefault) ...<Widget>[
            const SizedBox(height: 6),
            CheckboxListTile(
              key: const Key('st-set-default-checkbox'),
              value: _setAsDefault,
              dense: true,
              contentPadding: EdgeInsets.zero,
              title: Text(l10n.stImportSetProjectDefault),
              onChanged: _saving
                  ? null
                  : (bool? v) => setState(() => _setAsDefault = v == true),
            ),
          ],
        ],
      ],
    );
  }

  Widget _buildOfflineMode(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final splitConflicts = _computeSelectedConflicts(singleFileMode: false);
    final singleConflicts = _computeSelectedConflicts(singleFileMode: true);
    final canSplitDefault =
        _projectScopeAvailable &&
        _offlineSplitCards.any(
          (c) => c.enabled && c.category != kNormsCategoryNarrator,
        );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Align(
          alignment: Alignment.centerLeft,
          child: YggSegmentedControl<String>(
            key: const Key('st-offline-submode-segmented'),
            value: _offlineSubmode,
            onChanged: (String next) async {
              setState(() {
                _offlineSubmode = next;
                _error = null;
              });
              if (next == 'split') {
                if (_offlineSplitCards.isEmpty ||
                    !_sameIdSet(_selectedIds, _lastSplitSelection)) {
                  await _buildOfflineSplitPreview(l10n);
                }
              } else if (_offlineBodyCtrl.text.trim().isEmpty ||
                  (!_offlineBodyEditedByUser &&
                      !_sameIdSet(_selectedIds, _lastSingleSelection))) {
                await _buildOfflinePreview(l10n);
              }
            },
            options: <YggSegmentedOption<String>>[
              YggSegmentedOption<String>(
                value: 'split',
                label: l10n.stImportOfflineSplitTab,
                itemKey: const Key('st-offline-submode-split'),
              ),
              YggSegmentedOption<String>(
                value: 'single',
                label: l10n.stImportOfflineSingleTab,
                itemKey: const Key('st-offline-submode-single'),
              ),
            ],
          ),
        ),
        if (_offlineSubmode == 'split') ...<Widget>[
          _buildConflictBanner(context, l10n, tokens, splitConflicts),
          const SizedBox(height: 10),
          if (_mergingOffline)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Row(
                children: <Widget>[
                  SizedBox(
                    width: 16,
                    height: 16,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: tokens.accentPrimary,
                    ),
                  ),
                  const SizedBox(width: 8),
                  Text(l10n.stImportParsingNotice),
                ],
              ),
            )
          else if (_offlineSplitCards.isEmpty)
            Text(
              l10n.stImportOfflineSplitEmptyNotice,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: tokens.inkSecondary,
              ),
            )
          else ...<Widget>[
            if (!_projectScopeAvailable)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Text(
                  l10n.stImportGlobalOnlyHint,
                  style: Theme.of(context).textTheme.labelSmall?.copyWith(
                    color: tokens.inkSecondary,
                  ),
                ),
              ),
            for (final card in _offlineSplitCards)
              _buildDraftCard(context, l10n, tokens, card),
            if (canSplitDefault)
              CheckboxListTile(
                key: const Key('st-offline-set-default-checkbox'),
                value: _setAsDefault,
                dense: true,
                contentPadding: EdgeInsets.zero,
                title: Text(l10n.stImportSetProjectDefault),
                onChanged: _saving
                    ? null
                    : (bool? v) => setState(() => _setAsDefault = v == true),
              ),
          ],
        ] else ...<Widget>[
          _buildConflictBanner(context, l10n, tokens, singleConflicts),
          const SizedBox(height: 10),
          Wrap(
            spacing: 10,
            runSpacing: 8,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: <Widget>[
              SizedBox(
                width: 150,
                child: KeyedSubtree(
                  key: ValueKey<String>('st-offline-category-$_offlineCategory'),
                  child: DropdownButtonFormField<String>(
                    key: const Key('st-offline-category-dropdown'),
                    initialValue: _offlineCategory,
                    isExpanded: true,
                    decoration: InputDecoration(
                      labelText: l10n.stImportOfflineCategoryLabel,
                      border: const OutlineInputBorder(),
                      isDense: true,
                    ),
                    items: <DropdownMenuItem<String>>[
                      for (final cat in kNormsCategories)
                        DropdownMenuItem<String>(
                          value: cat,
                          child: Text(_categoryLabel(l10n, cat)),
                        ),
                    ],
                    onChanged: _saving
                        ? null
                        : (String? next) {
                            if (next != null && next != _offlineCategory) {
                              final clearName = !_offlineNameEditedByUser;
                              setState(() {
                                _offlineCategory = next;
                                if (clearName) _offlineNameCtrl.clear();
                              });
                              _buildOfflinePreview(
                                l10n,
                                preserveUserBody: _offlineBodyEditedByUser,
                                clearAutoName: clearName,
                              );
                            }
                          },
                  ),
                ),
              ),
              _buildScopeDropdown(
                l10n,
                key: const Key('st-offline-scope-dropdown'),
                value: _offlineScope,
                onChanged: (String next) => setState(() => _offlineScope = next),
              ),
              OutlinedButton.icon(
                key: const Key('st-offline-preview-btn'),
                onPressed: _mergingOffline || _saving
                    ? null
                    : () {
                        _offlineBodyEditedByUser = false;
                        _buildOfflinePreview(l10n);
                      },
                icon: const Icon(YggIcons.refresh, size: 14),
                label: Text(l10n.stImportOfflinePreviewBtn),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            children: <Widget>[
              Expanded(
                child: TextField(
                  key: const Key('st-offline-name-field'),
                  controller: _offlineNameCtrl,
                  onChanged: (_) => _offlineNameEditedByUser = true,
                  decoration: InputDecoration(
                    labelText: l10n.normsFieldName,
                    border: const OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextField(
                  controller: _offlineTitleCtrl,
                  decoration: InputDecoration(
                    labelText: l10n.normsFieldTitle,
                    border: const OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          TextField(
            controller: _offlineSummaryCtrl,
            decoration: InputDecoration(
              labelText: l10n.normsFieldSummary,
              border: const OutlineInputBorder(),
              isDense: true,
            ),
          ),
          const SizedBox(height: 8),
          TextField(
            key: const Key('st-offline-body-field'),
            controller: _offlineBodyCtrl,
            minLines: 6,
            maxLines: 12,
            onChanged: (_) => _offlineBodyEditedByUser = true,
            decoration: InputDecoration(
              labelText: l10n.normsFieldBody,
              alignLabelWithHint: true,
              border: const OutlineInputBorder(),
            ),
          ),
          if (_projectScopeAvailable &&
              _offlineCategory != kNormsCategoryNarrator)
            CheckboxListTile(
              key: const Key('st-offline-set-default-checkbox'),
              value: _setAsDefault,
              dense: true,
              contentPadding: EdgeInsets.zero,
              title: Text(l10n.stImportSetProjectDefault),
              onChanged: _saving
                  ? null
                  : (bool? v) => setState(() => _setAsDefault = v == true),
            ),
        ],
      ],
    );
  }

  Widget _buildConvertStep(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Align(
          alignment: Alignment.centerLeft,
          child: YggSegmentedControl<String>(
            key: const Key('st-convert-mode-segmented'),
            value: _mode,
            onChanged: (String next) async {
              setState(() {
                _mode = next;
                _error = null;
              });
              if (next == 'offline') {
                await _ensureOfflineSubmodePreview(l10n);
              }
            },
            options: <YggSegmentedOption<String>>[
              YggSegmentedOption<String>(
                value: 'ai',
                label: l10n.stImportModeAi,
                itemKey: const Key('st-mode-ai'),
              ),
              YggSegmentedOption<String>(
                value: 'offline',
                label: l10n.stImportModeOffline,
                itemKey: const Key('st-mode-offline'),
              ),
            ],
          ),
        ),
        const SizedBox(height: 10),
        if (_mode == 'ai')
          _buildAiMode(context, l10n, tokens)
        else
          _buildOfflineMode(context, l10n, tokens),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    final body = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            if (widget.embedded) ...<Widget>[
              YggChromeIconButton(
                key: const Key('st-import-subview-back-btn'),
                icon: YggIcons.chevronLeft,
                tooltip: l10n.commonBack,
                onPressed: _handleClose,
              ),
              const SizedBox(width: 4),
            ],
            Icon(YggIcons.importFile, size: 18, color: tokens.inkPrimary),
            const SizedBox(width: 8),
            Expanded(
              child: Text(
                l10n.normsImportStAction,
                style: Theme.of(context).textTheme.titleMedium?.copyWith(
                  color: tokens.inkPrimary,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            YggPill(
              label: _step == 0
                  ? l10n.stImportStepPick
                  : l10n.stImportStepConvert,
              foreground: tokens.accentPrimary,
              background: tokens.accentPrimarySoft,
              compact: true,
            ),
            const SizedBox(width: 4),
            YggChromeIconButton(
              key: const Key('st-import-close-btn'),
              icon: YggIcons.close,
              tooltip: l10n.commonCancel,
              onPressed: _handleClose,
            ),
          ],
        ),
        const SizedBox(height: 10),
        if (_error != null) ...<Widget>[
          Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: tokens.semanticError.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(YggRadii.sm),
            ),
            child: Text(
              _error!,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: tokens.semanticError,
              ),
            ),
          ),
          const SizedBox(height: 8),
        ],
        Flexible(
          child: SingleChildScrollView(
            child: _step == 0
                ? _buildPickStep(context, l10n, tokens)
                : _buildConvertStep(context, l10n, tokens),
          ),
        ),
        const SizedBox(height: 12),
        Row(
          children: <Widget>[
            if (_step == 1)
              TextButton.icon(
                key: const Key('st-import-back-btn'),
                onPressed: _saving || _streaming
                    ? null
                    : () => setState(() => _step = 0),
                icon: const Icon(YggIcons.chevronLeft, size: 14),
                label: Text(l10n.stImportBackBtn),
              )
            else if (_parsed != null)
              Text(
                l10n.stImportSelectedCount(_selectedIds.length),
                style: Theme.of(context).textTheme.labelMedium?.copyWith(
                  color: tokens.inkSecondary,
                ),
              ),
            const Spacer(),
            if (_saving) ...<Widget>[
              Text(
                l10n.stImportSavingNotice,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: tokens.inkSecondary,
                ),
              ),
              const SizedBox(width: 8),
            ],
            if (_step == 0)
              FilledButton.icon(
                key: const Key('st-import-next-btn'),
                onPressed: _parsed == null || _selectedIds.isEmpty || _parsing
                    ? null
                    : () => _goToConvertStep(l10n),
                icon: const Icon(YggIcons.arrowRight, size: 14),
                label: Text(l10n.stImportNextBtn),
              )
            else if (_mode == 'ai' && _convertResult != null)
              FilledButton.icon(
                key: const Key('st-save-drafts-btn'),
                onPressed: _saving || _streaming
                    ? null
                    : () => _saveAiDrafts(l10n),
                icon: const Icon(YggIcons.save, size: 14),
                label: Text(l10n.stImportSaveDraftsBtn),
              )
            else if (_mode == 'offline')
              FilledButton.icon(
                key: const Key('st-offline-save-btn'),
                onPressed: _saving || _mergingOffline
                    ? null
                    : () => _saveOfflinePreset(l10n),
                icon: const Icon(YggIcons.save, size: 14),
                label: Text(l10n.stImportSaveOfflineBtn),
              ),
          ],
        ),
      ],
    );

    if (widget.embedded) {
      return KeyedSubtree(
        key: const Key('st-preset-import-dialog'),
        child: body,
      );
    }

    if (widget.asDialog) {
      return Dialog(
        key: const Key('st-preset-import-dialog'),
        backgroundColor: tokens.canvas,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(YggRadii.lg),
          side: BorderSide(color: tokens.borderSubtle),
        ),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 740, maxHeight: 780),
          child: Padding(
            padding: const EdgeInsets.all(YggSpacing.lg),
            child: body,
          ),
        ),
      );
    }

    return SafeArea(
      child: Container(
        key: const Key('st-preset-import-dialog'),
        constraints: BoxConstraints(
          maxHeight: MediaQuery.sizeOf(context).height * 0.92,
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
        child: body,
      ),
    );
  }
}
