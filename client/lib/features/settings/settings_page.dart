import 'dart:async';

import 'package:flutter/material.dart';

import '../../app.dart';
import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/llm_provider_presets.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';
import '../../widgets/desktop_title_bar.dart';
import '../bootstrap/bootstrap_page.dart';
import '../onboarding/onboarding_dialog.dart';
import 'webdav_controller.dart';
import 'webdav_controls.dart';

enum _AutoSaveState { idle, saving, saved, failed }

/// 模型连接、双模型分离、阅读外观与引擎诊断设置页（全部设置项边修改边自动保存）。
class SettingsPage extends StatefulWidget {
  const SettingsPage({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.initialSettings,
    required this.onSettingsUpdated,
    required this.themeMode,
    required this.onToggleTheme,
    this.onOpenSampleWorld,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final AppSettings initialSettings;
  final ValueChanged<AppSettings> onSettingsUpdated;
  final ThemeMode themeMode;
  final VoidCallback onToggleTheme;
  final VoidCallback? onOpenSampleWorld;

  @override
  State<SettingsPage> createState() => _SettingsPageState();
}

class _SettingsPageState extends State<SettingsPage> {
  static const Duration _saveDebounceDuration = Duration(milliseconds: 380);
  static const Duration _modelsDebounceDuration = Duration(milliseconds: 520);

  late final TextEditingController _primaryUrlCtrl;
  late final TextEditingController _primaryKeyCtrl;
  late final TextEditingController _primaryModelCtrl;
  late final TextEditingController _tempCtrl;
  late final TextEditingController _maxTokensCtrl;

  late final TextEditingController _keeperUrlCtrl;
  late final TextEditingController _keeperKeyCtrl;
  late final TextEditingController _keeperModelCtrl;

  late String _themeModeValue;
  late String _themePresetValue;
  late double _fontSize;
  late double _lineHeight;
  late bool _separateBookkeeper;
  late bool _allowEditBuiltinSkills;
  late String _responseMode;
  String? _primaryReasoningEffort;
  String? _keeperReasoningEffort;
  late List<String> _primaryAvailableModels;
  late List<String> _keeperAvailableModels;

  bool _obscurePrimaryKey = true;
  bool _obscureKeeperKey = true;
  bool _advancedExpanded = false;
  bool _testingConnection = false;
  LlmConnectionTestResult? _testResult;

  bool _loadingPrimaryModels = false;
  int _primaryModelsReqSeq = 0;
  String? _primaryModelsError;
  String _lastFetchedPrimarySignature = '';

  bool _loadingKeeperModels = false;
  int _keeperModelsReqSeq = 0;
  String? _keeperModelsError;
  String _lastFetchedKeeperSignature = '';

  _AutoSaveState _autoSaveState = _AutoSaveState.idle;
  bool _dirtyPendingSave = false;
  bool _saveInFlight = false;
  bool _saveAgainQueued = false;
  bool _suppressTextCallbacks = false;

  Timer? _saveDebounce;
  Timer? _primaryModelsDebounce;
  Timer? _keeperModelsDebounce;
  AppSettings? _seenSyncedSettings;
  bool _watchingCloud = false;
  late List<RecentLocalProject> _latestRecentLocalProjects;

  @override
  void initState() {
    super.initState();
    final s = widget.initialSettings;
    _primaryUrlCtrl = TextEditingController(text: s.primaryModel.baseUrl);
    _primaryKeyCtrl = TextEditingController(text: s.primaryModel.apiKey);
    _primaryModelCtrl = TextEditingController(text: s.primaryModel.model);
    _tempCtrl = TextEditingController(
      text: (s.primaryModel.temperature ?? 0.8).toString(),
    );
    _maxTokensCtrl = TextEditingController(
      text: s.primaryModel.maxTokens?.toString() ?? '',
    );

    _keeperUrlCtrl = TextEditingController(text: s.bookkeeperModel.baseUrl);
    _keeperKeyCtrl = TextEditingController(text: s.bookkeeperModel.apiKey);
    _keeperModelCtrl = TextEditingController(text: s.bookkeeperModel.model);

    _themeModeValue = s.themeMode;
    _themePresetValue = s.themePreset;
    _fontSize = s.fontSize.clamp(13.0, 22.0);
    _lineHeight = s.lineHeight.clamp(1.45, 2.1);
    _separateBookkeeper = s.separateBookkeeper;
    _allowEditBuiltinSkills = s.allowEditBuiltinSkills;
    _responseMode = s.bookkeeperResponseMode;
    _primaryReasoningEffort = _normalizeEffort(s.primaryModel.reasoningEffort);
    _keeperReasoningEffort = _normalizeEffort(
      s.bookkeeperModel.reasoningEffort,
    );
    _primaryAvailableModels = List<String>.from(s.primaryModel.availableModels);
    _keeperAvailableModels = List<String>.from(
      s.bookkeeperModel.availableModels,
    );
    _latestRecentLocalProjects = List<RecentLocalProject>.from(
      s.recentLocalProjects,
    );

    _primaryUrlCtrl.addListener(_onPrimaryCredentialsChanged);
    _primaryKeyCtrl.addListener(_onPrimaryCredentialsChanged);
    _primaryModelCtrl.addListener(_onTextFieldChanged);
    _tempCtrl.addListener(_onTextFieldChanged);
    _maxTokensCtrl.addListener(_onTextFieldChanged);

    _keeperUrlCtrl.addListener(_onKeeperCredentialsChanged);
    _keeperKeyCtrl.addListener(_onKeeperCredentialsChanged);
    _keeperModelCtrl.addListener(_onTextFieldChanged);

    if (_primaryUrlCtrl.text.trim().isNotEmpty &&
        _primaryKeyCtrl.text.trim().isNotEmpty &&
        _primaryAvailableModels.isEmpty) {
      unawaited(_fetchPrimaryModels(silent: true));
    }
    if (_separateBookkeeper &&
        _keeperUrlCtrl.text.trim().isNotEmpty &&
        _keeperKeyCtrl.text.trim().isNotEmpty &&
        _keeperAvailableModels.isEmpty) {
      unawaited(_fetchKeeperModels(silent: true));
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final globalSettings = YggSettingsScope.maybeOf(context);
    if (globalSettings != null) {
      _latestRecentLocalProjects = List<RecentLocalProject>.from(
        globalSettings.recentLocalProjects,
      );
      if (!_dirtyPendingSave && !_saveInFlight) {
        _themeModeValue = globalSettings.themeMode;
        _themePresetValue = globalSettings.themePreset;
        _allowEditBuiltinSkills = globalSettings.allowEditBuiltinSkills;
      }
    }
    final incoming = WebDavScope.maybeOf(context)?.syncedSettings;
    if (!_watchingCloud) {
      _watchingCloud = true;
      _seenSyncedSettings = incoming;
      return;
    }
    if (incoming == null || identical(incoming, _seenSyncedSettings)) return;
    _seenSyncedSettings = incoming;
    _latestRecentLocalProjects = List<RecentLocalProject>.from(
      incoming.recentLocalProjects,
    );
    if (_dirtyPendingSave || _saveInFlight) return;
    _primaryModelsDebounce?.cancel();
    _keeperModelsDebounce?.cancel();
    _suppressTextCallbacks = true;
    _primaryUrlCtrl.text = incoming.primaryModel.baseUrl;
    _primaryKeyCtrl.text = incoming.primaryModel.apiKey;
    _primaryModelCtrl.text = incoming.primaryModel.model;
    _tempCtrl.text = (incoming.primaryModel.temperature ?? 0.8).toString();
    _maxTokensCtrl.text = incoming.primaryModel.maxTokens?.toString() ?? '';
    _keeperUrlCtrl.text = incoming.bookkeeperModel.baseUrl;
    _keeperKeyCtrl.text = incoming.bookkeeperModel.apiKey;
    _keeperModelCtrl.text = incoming.bookkeeperModel.model;
    _suppressTextCallbacks = false;
    _themeModeValue = incoming.themeMode;
    _themePresetValue = incoming.themePreset;
    _fontSize = incoming.fontSize.clamp(13.0, 22.0);
    _lineHeight = incoming.lineHeight.clamp(1.45, 2.1);
    _separateBookkeeper = incoming.separateBookkeeper;
    _allowEditBuiltinSkills = incoming.allowEditBuiltinSkills;
    _responseMode = incoming.bookkeeperResponseMode;
    _primaryReasoningEffort = _normalizeEffort(
      incoming.primaryModel.reasoningEffort,
    );
    _keeperReasoningEffort = _normalizeEffort(
      incoming.bookkeeperModel.reasoningEffort,
    );
    _primaryAvailableModels = List<String>.from(
      incoming.primaryModel.availableModels,
    );
    _keeperAvailableModels = List<String>.from(
      incoming.bookkeeperModel.availableModels,
    );
  }

  Future<void> _saveSettingsBeforeSync() async {
    if (_saveInFlight) throw StateError('sync_local_busy');
    if (_dirtyPendingSave) {
      _saveDebounce?.cancel();
      await _persistCurrentSettings();
      if (_autoSaveState == _AutoSaveState.failed) {
        throw StateError('sync_local_write_failed');
      }
    }
  }

  @override
  void dispose() {
    _primaryModelsDebounce?.cancel();
    _keeperModelsDebounce?.cancel();
    if ((_saveDebounce?.isActive ?? false) || _dirtyPendingSave) {
      _saveDebounce?.cancel();
      _dirtyPendingSave = false;
      final snapshot = _buildSettings();
      Future<void>.microtask(() => widget.onSettingsUpdated(snapshot));
      unawaited(
        widget.gateway
            .storageSaveSettings(
              appDataDir: widget.appDataDir,
              settings: snapshot,
            )
            .catchError((_) {}),
      );
    } else {
      _saveDebounce?.cancel();
    }

    _primaryUrlCtrl.dispose();
    _primaryKeyCtrl.dispose();
    _primaryModelCtrl.dispose();
    _tempCtrl.dispose();
    _maxTokensCtrl.dispose();
    _keeperUrlCtrl.dispose();
    _keeperKeyCtrl.dispose();
    _keeperModelCtrl.dispose();
    super.dispose();
  }

  String? _normalizeEffort(String? raw) {
    final trimmed = raw?.trim().toLowerCase() ?? '';
    if (trimmed == 'low' || trimmed == 'medium' || trimmed == 'high') {
      return trimmed;
    }
    return null;
  }

  void _onTextFieldChanged() {
    if (_suppressTextCallbacks) return;
    _scheduleDebouncedSave();
  }

  void _onPrimaryCredentialsChanged() {
    if (_suppressTextCallbacks) return;
    _scheduleDebouncedSave();
    final url = _primaryUrlCtrl.text.trim();
    final key = _primaryKeyCtrl.text.trim();
    _primaryModelsDebounce?.cancel();
    if (url.isNotEmpty && key.isNotEmpty) {
      final sig = '$url|$key';
      if (sig != _lastFetchedPrimarySignature) {
        _primaryModelsDebounce = Timer(_modelsDebounceDuration, () {
          if (!mounted) return;
          unawaited(_fetchPrimaryModels(silent: true));
        });
      }
    }
  }

  void _onKeeperCredentialsChanged() {
    if (_suppressTextCallbacks) return;
    _scheduleDebouncedSave();
    final url = _keeperUrlCtrl.text.trim();
    final key = _keeperKeyCtrl.text.trim();
    _keeperModelsDebounce?.cancel();
    if (_separateBookkeeper && url.isNotEmpty && key.isNotEmpty) {
      final sig = '$url|$key';
      if (sig != _lastFetchedKeeperSignature) {
        _keeperModelsDebounce = Timer(_modelsDebounceDuration, () {
          if (!mounted) return;
          unawaited(_fetchKeeperModels(silent: true));
        });
      }
    }
  }

  void _applyPrimaryProviderPreset(LlmProviderPreset preset) {
    _primaryModelsDebounce?.cancel();
    _suppressTextCallbacks = true;
    _primaryUrlCtrl.text = preset.baseUrl;
    _primaryUrlCtrl.selection = TextSelection.collapsed(
      offset: preset.baseUrl.length,
    );
    _suppressTextCallbacks = false;

    setState(() {
      _primaryAvailableModels = <String>[];
      _primaryModelsError = null;
      _lastFetchedPrimarySignature = '';
      _testResult = null;
    });
    _saveSettingsImmediate();
    if (_primaryKeyCtrl.text.trim().isNotEmpty) {
      unawaited(_fetchPrimaryModels(silent: true));
    }
  }

  void _applyKeeperProviderPreset(LlmProviderPreset preset) {
    _keeperModelsDebounce?.cancel();
    _suppressTextCallbacks = true;
    _keeperUrlCtrl.text = preset.baseUrl;
    _keeperUrlCtrl.selection = TextSelection.collapsed(
      offset: preset.baseUrl.length,
    );
    _suppressTextCallbacks = false;

    setState(() {
      _keeperAvailableModels = <String>[];
      _keeperModelsError = null;
      _lastFetchedKeeperSignature = '';
    });
    _saveSettingsImmediate();
    if (_keeperKeyCtrl.text.trim().isNotEmpty) {
      unawaited(_fetchKeeperModels(silent: true));
    }
  }

  void _syncPrimaryFromExternal(AppSettings next) {
    _suppressTextCallbacks = true;
    _primaryUrlCtrl.text = next.primaryModel.baseUrl;
    _primaryKeyCtrl.text = next.primaryModel.apiKey;
    _primaryModelCtrl.text = next.primaryModel.model;
    _suppressTextCallbacks = false;
    if (mounted) {
      setState(() {
        _primaryAvailableModels = List<String>.from(
          next.primaryModel.availableModels,
        );
        _primaryReasoningEffort = _normalizeEffort(
          next.primaryModel.reasoningEffort,
        );
      });
    }
    widget.onSettingsUpdated(next);
  }

  Future<void> _openOnboardingDialog() async {
    final outcome = await showOnboardingFlow(
      context: context,
      gateway: widget.gateway,
      appDataDir: widget.appDataDir,
      initialSettings: _buildSettings(),
      onSettingsUpdated: _syncPrimaryFromExternal,
      hasSampleWorldAction: widget.onOpenSampleWorld != null,
      preferBottomSheet: !isDesktopTargetPlatform(context),
    );
    if (!mounted) return;
    if (outcome == OnboardingOutcome.openSampleWorld &&
        widget.onOpenSampleWorld != null) {
      Navigator.of(context).pop();
      widget.onOpenSampleWorld!();
    }
  }

  AppSettings _buildSettings() {
    final temp = double.tryParse(_tempCtrl.text.trim());
    final maxTok = int.tryParse(_maxTokensCtrl.text.trim(), radix: 10);
    return AppSettings(
      themeMode: _themeModeValue,
      themePreset: _themePresetValue,
      fontSize: _fontSize,
      lineHeight: _lineHeight,
      primaryModel: ModelProfile(
        baseUrl: _primaryUrlCtrl.text.trim(),
        apiKey: _primaryKeyCtrl.text.trim(),
        model: _primaryModelCtrl.text.trim(),
        temperature: temp,
        maxTokens: maxTok != null && maxTok > 0 ? maxTok : null,
        reasoningEffort: _primaryReasoningEffort,
        availableModels: List<String>.unmodifiable(_primaryAvailableModels),
      ),
      separateBookkeeper: _separateBookkeeper,
      bookkeeperModel: ModelProfile(
        baseUrl: _keeperUrlCtrl.text.trim(),
        apiKey: _keeperKeyCtrl.text.trim(),
        model: _keeperModelCtrl.text.trim(),
        temperature: 0.0,
        maxTokens: null,
        reasoningEffort: _keeperReasoningEffort,
        availableModels: List<String>.unmodifiable(_keeperAvailableModels),
      ),
      bookkeeperResponseMode: _responseMode,
      recentLocalProjects: List<RecentLocalProject>.unmodifiable(
        _latestRecentLocalProjects,
      ),
      allowEditBuiltinSkills: _allowEditBuiltinSkills,
    );
  }

  void _scheduleDebouncedSave() {
    _dirtyPendingSave = true;
    _saveDebounce?.cancel();
    if (mounted && _autoSaveState != _AutoSaveState.saving) {
      setState(() => _autoSaveState = _AutoSaveState.saving);
    }
    _saveDebounce = Timer(_saveDebounceDuration, () {
      if (!mounted) return;
      unawaited(_persistCurrentSettings());
    });
  }

  void _saveSettingsImmediate() {
    _saveDebounce?.cancel();
    _dirtyPendingSave = true;
    unawaited(_persistCurrentSettings());
  }

  Future<void> _persistCurrentSettings() async {
    if (_saveInFlight) {
      _saveAgainQueued = true;
      return;
    }
    _saveInFlight = true;
    _dirtyPendingSave = false;
    if (mounted) {
      setState(() => _autoSaveState = _AutoSaveState.saving);
    }

    final next = _buildSettings();
    try {
      await widget.gateway.storageSaveSettings(
        appDataDir: widget.appDataDir,
        settings: next,
      );
      widget.onSettingsUpdated(next);
      if (mounted) {
        setState(() => _autoSaveState = _AutoSaveState.saved);
      }
    } catch (_) {
      if (mounted) {
        setState(() => _autoSaveState = _AutoSaveState.failed);
      }
    } finally {
      _saveInFlight = false;
      if (_saveAgainQueued) {
        _saveAgainQueued = false;
        if (mounted) {
          unawaited(_persistCurrentSettings());
        }
      }
    }
  }

  Future<void> _fetchPrimaryModels({bool silent = false}) async {
    final url = _primaryUrlCtrl.text.trim();
    final key = _primaryKeyCtrl.text.trim();
    if (url.isEmpty) return;
    final seq = ++_primaryModelsReqSeq;
    _lastFetchedPrimarySignature = '$url|$key';
    setState(() {
      _loadingPrimaryModels = true;
      if (!silent) _primaryModelsError = null;
    });
    try {
      final models = await widget.gateway.llmListModels(
        endpointUrl: url,
        apiKey: key,
      );
      if (!mounted || seq != _primaryModelsReqSeq) return;
      setState(() {
        _primaryAvailableModels = models;
        _primaryModelsError = null;
        _loadingPrimaryModels = false;
      });
      _saveSettingsImmediate();
    } catch (err) {
      if (!mounted || seq != _primaryModelsReqSeq) return;
      setState(() {
        _loadingPrimaryModels = false;
        if (!silent) {
          _primaryModelsError = err.toString();
        }
      });
    }
  }

  Future<void> _fetchKeeperModels({bool silent = false}) async {
    final url = _keeperUrlCtrl.text.trim();
    final key = _keeperKeyCtrl.text.trim();
    if (url.isEmpty) return;
    final seq = ++_keeperModelsReqSeq;
    _lastFetchedKeeperSignature = '$url|$key';
    setState(() {
      _loadingKeeperModels = true;
      if (!silent) _keeperModelsError = null;
    });
    try {
      final models = await widget.gateway.llmListModels(
        endpointUrl: url,
        apiKey: key,
      );
      if (!mounted || seq != _keeperModelsReqSeq) return;
      setState(() {
        _keeperAvailableModels = models;
        _keeperModelsError = null;
        _loadingKeeperModels = false;
      });
      _saveSettingsImmediate();
    } catch (err) {
      if (!mounted || seq != _keeperModelsReqSeq) return;
      setState(() {
        _loadingKeeperModels = false;
        if (!silent) {
          _keeperModelsError = err.toString();
        }
      });
    }
  }

  void _selectPrimaryModel(String model) {
    _suppressTextCallbacks = true;
    _primaryModelCtrl.text = model;
    _primaryModelCtrl.selection = TextSelection.collapsed(offset: model.length);
    _suppressTextCallbacks = false;
    setState(() {});
    _saveSettingsImmediate();
  }

  void _selectKeeperModel(String model) {
    _suppressTextCallbacks = true;
    _keeperModelCtrl.text = model;
    _keeperModelCtrl.selection = TextSelection.collapsed(offset: model.length);
    _suppressTextCallbacks = false;
    setState(() {});
    _saveSettingsImmediate();
  }

  Future<void> _runConnectionTest() async {
    if (_testingConnection) return;
    setState(() {
      _testingConnection = true;
      _testResult = null;
    });
    LlmConnectionTestResult? res;
    try {
      res = await widget.gateway.llmTestConnection(
        endpointUrl: _primaryUrlCtrl.text.trim(),
        apiKey: _primaryKeyCtrl.text.trim(),
        model: _primaryModelCtrl.text.trim(),
      );
    } catch (err) {
      res = LlmConnectionTestResult(
        ok: false,
        elapsedMs: BigInt.zero,
        preview: '',
        error: err.toString(),
      );
    } finally {
      if (mounted) {
        setState(() {
          _testingConnection = false;
          _testResult = res;
        });
      }
    }
    if (mounted && (res.ok) && _primaryUrlCtrl.text.trim().isNotEmpty) {
      unawaited(_fetchPrimaryModels(silent: true));
    }
  }

  Widget _buildAutoSaveStatus(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final String? label;
    final Color color;
    switch (_autoSaveState) {
      case _AutoSaveState.idle:
        return const SizedBox.shrink();
      case _AutoSaveState.saving:
        label = l10n.settingsAutoSavingStatus;
        color = tokens.inkTertiary;
        break;
      case _AutoSaveState.saved:
        label = l10n.settingsAutoSavedStatus;
        color = tokens.inkTertiary;
        break;
      case _AutoSaveState.failed:
        label = l10n.settingsAutoSaveFailedStatus;
        color = tokens.semanticError;
        break;
    }
    return Text(
      label,
      key: const Key('settings-autosave-status'),
      style: Theme.of(context).textTheme.labelSmall?.copyWith(
        color: color,
        fontWeight: FontWeight.w500,
      ),
    );
  }

  Widget _buildInlineBaseUrlField({
    required BuildContext context,
    required AppLocalizations l10n,
    required YggThemeTokens tokens,
    required Key fieldKey,
    required TextEditingController controller,
    required String labelText,
    required String hintText,
    required String keyPrefix,
    required ValueChanged<LlmProviderPreset> onPresetSelected,
  }) {
    return TextField(
      key: fieldKey,
      controller: controller,
      decoration: InputDecoration(
        labelText: labelText,
        hintText: hintText,
        border: const OutlineInputBorder(),
        suffixIconConstraints: const BoxConstraints(
          minHeight: 36,
          minWidth: 36,
        ),
        suffixIcon: Padding(
          padding: const EdgeInsets.only(right: 6),
          child: PopupMenuButton<LlmProviderPreset>(
            key: Key('$keyPrefix-preset-dropdown'),
            tooltip: l10n.settingsProviderPresetTooltip,
            padding: EdgeInsets.zero,
            color: tokens.surface,
            surfaceTintColor: Colors.transparent,
            elevation: 2,
            constraints: const BoxConstraints(minWidth: 240, maxWidth: 320),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(YggRadii.md),
              side: BorderSide(color: tokens.borderSubtle),
            ),
            onSelected: onPresetSelected,
            itemBuilder: (BuildContext ctx) {
              final matchedId = LlmProviderPresets.matchByBaseUrl(
                controller.text,
              )?.id;
              return LlmProviderPresets.builtIn.map((LlmProviderPreset preset) {
                final selected = matchedId == preset.id;
                return PopupMenuItem<LlmProviderPreset>(
                  key: Key('$keyPrefix-preset-${preset.id}'),
                  value: preset,
                  height: 44,
                  child: Semantics(
                    selected: selected,
                    child: Row(
                      children: <Widget>[
                        SizedBox(
                          width: 16,
                          child: selected
                              ? Icon(
                                  YggIcons.check,
                                  key: Key(
                                    '$keyPrefix-preset-check-${preset.id}',
                                  ),
                                  size: 13.5,
                                  color: tokens.accentPrimary,
                                )
                              : null,
                        ),
                        const SizedBox(width: 6),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            mainAxisSize: MainAxisSize.min,
                            children: <Widget>[
                              Text(
                                preset.localizedLabel(l10n),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: Theme.of(context).textTheme.bodySmall
                                    ?.copyWith(
                                      fontSize: 12.5,
                                      height: 1.25,
                                      color: selected
                                          ? tokens.accentPrimary
                                          : tokens.inkPrimary,
                                      fontWeight: selected
                                          ? FontWeight.w600
                                          : FontWeight.w400,
                                    ),
                              ),
                              Text(
                                preset.hostDisplay,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: Theme.of(context).textTheme.labelSmall
                                    ?.copyWith(
                                      fontSize: 10.5,
                                      height: 1.2,
                                      color: tokens.inkTertiary,
                                    ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                );
              }).toList();
            },
            child: SizedBox(
              width: 30,
              height: 30,
              child: Icon(
                YggIcons.chevronDown,
                size: 15,
                color: tokens.inkSecondary,
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildInlineModelField({
    required BuildContext context,
    required AppLocalizations l10n,
    required YggThemeTokens tokens,
    required Key fieldKey,
    required TextEditingController controller,
    required String labelText,
    String? hintText,
    required List<String> availableModels,
    required bool loading,
    required bool canRefresh,
    required VoidCallback onRefresh,
    required ValueChanged<String> onSelected,
    required Key dropdownKey,
    required Key refreshKey,
  }) {
    final trimmedCurrent = controller.text.trim();
    final options = <String>[
      if (trimmedCurrent.isNotEmpty && !availableModels.contains(trimmedCurrent))
        trimmedCurrent,
      ...availableModels,
    ];

    return TextField(
      key: fieldKey,
      controller: controller,
      decoration: InputDecoration(
        labelText: labelText,
        hintText: hintText,
        isDense: true,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 12,
          vertical: 14,
        ),
        border: const OutlineInputBorder(),
        suffixIconConstraints: const BoxConstraints(
          minHeight: 36,
          minWidth: 36,
        ),
        suffixIcon: Padding(
          padding: const EdgeInsets.only(right: 4),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              if (availableModels.isNotEmpty)
                PopupMenuButton<String>(
                  key: dropdownKey,
                  tooltip: l10n.settingsModelsSelectTooltip,
                  padding: EdgeInsets.zero,
                  color: tokens.surface,
                  surfaceTintColor: Colors.transparent,
                  elevation: 2,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(YggRadii.md),
                    side: BorderSide(color: tokens.borderSubtle),
                  ),
                  onSelected: onSelected,
                  itemBuilder: (BuildContext ctx) => options
                      .map(
                        (String id) => PopupMenuItem<String>(
                          key: Key('settings-model-opt-$id'),
                          value: id,
                          height: 34,
                          child: Row(
                            children: <Widget>[
                              SizedBox(
                                width: 16,
                                child: id == trimmedCurrent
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
                                  id,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: Theme.of(context).textTheme.bodySmall
                                      ?.copyWith(
                                        fontSize: 12.5,
                                        color: id == trimmedCurrent
                                            ? tokens.accentPrimary
                                            : tokens.inkPrimary,
                                        fontWeight: id == trimmedCurrent
                                            ? FontWeight.w600
                                            : FontWeight.w400,
                                      ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      )
                      .toList(),
                  child: SizedBox(
                    width: 28,
                    height: 28,
                    child: Icon(
                      YggIcons.chevronDown,
                      size: 15,
                      color: tokens.inkSecondary,
                    ),
                  ),
                ),
              if (loading)
                SizedBox(
                  width: 28,
                  height: 28,
                  child: Center(
                    child: SizedBox(
                      width: 13,
                      height: 13,
                      child: CircularProgressIndicator(
                        strokeWidth: 1.8,
                        color: tokens.inkSecondary,
                      ),
                    ),
                  ),
                )
              else
                YggChromeIconButton(
                  key: refreshKey,
                  icon: YggIcons.refresh,
                  tooltip: l10n.settingsModelsRefreshTooltip,
                  size: 28,
                  iconSize: 14,
                  onPressed: canRefresh ? onRefresh : null,
                ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final cloud = WebDavScope.maybeOf(context);
    final tokens = context.yggTokens;

    final isDesktop = isDesktopTargetPlatform(context);
    final statusWidget = _buildAutoSaveStatus(context, l10n, tokens);
    final bodyContent = SingleChildScrollView(
      padding: const EdgeInsets.all(YggSpacing.md),
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 720),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              _buildPrimaryModelCard(context, l10n, tokens),
              const SizedBox(height: YggSpacing.md),
              _buildAdvancedCard(context, l10n, tokens),
              const SizedBox(height: YggSpacing.md),
              _buildReadingAppearanceCard(context, l10n, tokens),
              const SizedBox(height: YggSpacing.md),
              if (cloud != null) ...[
                WebDavSettingsCard(
                  controller: cloud,
                  beforeSync: _saveSettingsBeforeSync,
                ),
                const SizedBox(height: YggSpacing.md),
              ],
              _buildDiagnosticsCard(context, l10n, tokens),
              const SizedBox(height: YggSpacing.md),
              _buildAboutCard(context, l10n, tokens),
              const SizedBox(height: YggSpacing.xl),
            ],
          ),
        ),
      ),
    );

    return Scaffold(
      backgroundColor: tokens.canvas,
      appBar: isDesktop
          ? null
          : AppBar(
              title: Text(l10n.settingsTitle),
              actions: <Widget>[
                Padding(
                  padding: const EdgeInsets.only(right: YggSpacing.md),
                  child: Center(child: statusWidget),
                ),
              ],
            ),
      body: isDesktop
          ? Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                DesktopTitleBar(
                  barKey: const Key('settings-desktop-titlebar'),
                  leading: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      if (Navigator.of(context).canPop()) ...<Widget>[
                        YggChromeIconButton(
                          key: const Key('settings-back-button'),
                          icon: YggIcons.chevronLeft,
                          tooltip: l10n.commonBack,
                          onPressed: () => Navigator.of(context).maybePop(),
                        ),
                        const SizedBox(width: 4),
                      ],
                      Text(
                        l10n.settingsTitle,
                        style: Theme.of(context).textTheme.titleSmall?.copyWith(
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                  trailing: Padding(
                    padding: const EdgeInsets.only(right: 4),
                    child: statusWidget,
                  ),
                ),
                Expanded(child: bodyContent),
              ],
            )
          : bodyContent,
    );
  }

  Widget _buildPrimaryModelCard(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    return YggCard(
      key: const Key('settings-primary-model-card'),
      padding: const EdgeInsets.all(YggSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          YggResponsiveCardHeader(
            title: Text(
              l10n.settingsSectionPrimary,
              style: Theme.of(context).textTheme.titleMedium,
            ),
            subtitle: Text(
              l10n.settingsSectionPrimaryLead,
              style: Theme.of(context).textTheme.bodySmall,
            ),
            trailing: OutlinedButton.icon(
              key: const Key('settings-test-connection-button'),
              onPressed: _testingConnection ? null : _runConnectionTest,
              icon: _testingConnection
                  ? SizedBox(
                      width: 14,
                      height: 14,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: tokens.accentPrimary,
                      ),
                    )
                  : Icon(
                      YggIcons.refresh,
                      size: 15,
                      color: tokens.inkSecondary,
                    ),
              label: Text(
                _testingConnection
                    ? l10n.settingsTestingConnection
                    : l10n.settingsTestConnection,
              ),
            ),
          ),
          const SizedBox(height: YggSpacing.md),
          const Divider(),
          const SizedBox(height: YggSpacing.md),
          _buildInlineBaseUrlField(
            context: context,
            l10n: l10n,
            tokens: tokens,
            fieldKey: const Key('settings-primary-url'),
            controller: _primaryUrlCtrl,
            labelText: l10n.settingsFieldBaseUrl,
            hintText: l10n.settingsFieldBaseUrlHint,
            keyPrefix: 'settings-primary',
            onPresetSelected: _applyPrimaryProviderPreset,
          ),
          const SizedBox(height: YggSpacing.md),
          TextField(
            key: const Key('settings-primary-key'),
            controller: _primaryKeyCtrl,
            obscureText: _obscurePrimaryKey,
            decoration: InputDecoration(
              labelText: l10n.settingsFieldApiKey,
              hintText: l10n.settingsFieldApiKeyHint,
              border: const OutlineInputBorder(),
              suffixIcon: IconButton(
                onPressed: () =>
                    setState(() => _obscurePrimaryKey = !_obscurePrimaryKey),
                icon: Icon(
                  _obscurePrimaryKey ? YggIcons.preview : YggIcons.eyeOff,
                  size: 18,
                ),
              ),
            ),
          ),
          const SizedBox(height: YggSpacing.md),
          LayoutBuilder(
            builder: (BuildContext ctx, BoxConstraints box) {
              final narrow = box.maxWidth < 520;
              final modelField = _buildInlineModelField(
                context: context,
                l10n: l10n,
                tokens: tokens,
                fieldKey: const Key('settings-primary-model'),
                controller: _primaryModelCtrl,
                labelText: l10n.settingsFieldModel,
                hintText: l10n.settingsFieldModelHint,
                availableModels: _primaryAvailableModels,
                loading: _loadingPrimaryModels,
                canRefresh: _primaryUrlCtrl.text.trim().isNotEmpty,
                onRefresh: () => unawaited(_fetchPrimaryModels(silent: false)),
                onSelected: _selectPrimaryModel,
                dropdownKey: const Key('settings-primary-model-dropdown'),
                refreshKey: const Key('settings-primary-models-refresh'),
              );
              final effortDropdown = YggCompactDropdown<String>(
                key: const Key('settings-reasoning-effort-control'),
                value: _primaryReasoningEffort ?? '',
                prefixLabel: l10n.settingsReasoningEffortPrefix,
                tooltip: l10n.settingsReasoningEffortLabel,
                height: narrow ? 38 : 48,
                maxWidth: 168,
                onSelected: (String next) {
                  setState(() {
                    _primaryReasoningEffort = next.isEmpty ? null : next;
                  });
                  _saveSettingsImmediate();
                },
                options: <YggDropdownOption<String>>[
                  YggDropdownOption<String>(
                    value: '',
                    label: l10n.reasoningEffortDefault,
                    itemKey: const Key('settings-effort-default'),
                  ),
                  YggDropdownOption<String>(
                    value: 'low',
                    label: l10n.reasoningEffortLow,
                    itemKey: const Key('settings-effort-low'),
                  ),
                  YggDropdownOption<String>(
                    value: 'medium',
                    label: l10n.reasoningEffortMedium,
                    itemKey: const Key('settings-effort-medium'),
                  ),
                  YggDropdownOption<String>(
                    value: 'high',
                    label: l10n.reasoningEffortHigh,
                    itemKey: const Key('settings-effort-high'),
                  ),
                ],
              );

              if (narrow) {
                return Wrap(
                  spacing: YggSpacing.sm,
                  runSpacing: YggSpacing.sm,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: <Widget>[
                    SizedBox(width: box.maxWidth, child: modelField),
                    effortDropdown,
                  ],
                );
              }
              return Row(
                key: const Key('settings-primary-model-effort-row'),
                crossAxisAlignment: CrossAxisAlignment.center,
                children: <Widget>[
                  Expanded(child: modelField),
                  const SizedBox(width: YggSpacing.sm + 2),
                  effortDropdown,
                ],
              );
            },
          ),
          if (_primaryModelsError != null &&
              _primaryModelsError!.trim().isNotEmpty) ...<Widget>[
            const SizedBox(height: 6),
            Text(
              l10n.settingsModelsFetchFailed(_primaryModelsError!),
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                color: tokens.semanticError,
              ),
            ),
          ],
          const SizedBox(height: YggSpacing.md),
          const Divider(),
          const SizedBox(height: YggSpacing.sm + 2),
          Text(
            l10n.settingsPrimaryParamsHeading,
            key: const Key('settings-primary-params-heading'),
            style: Theme.of(context).textTheme.labelLarge?.copyWith(
              color: tokens.inkSecondary,
            ),
          ),
          const SizedBox(height: YggSpacing.sm + 4),
          LayoutBuilder(
            builder: (BuildContext ctx, BoxConstraints box) {
              final narrow = box.maxWidth < 520;
              final tempField = TextField(
                key: const Key('settings-primary-temperature'),
                controller: _tempCtrl,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                decoration: InputDecoration(
                  labelText: l10n.settingsTemperatureLabel,
                  border: const OutlineInputBorder(),
                ),
              );
              final maxTokensField = TextField(
                key: const Key('settings-primary-max-tokens'),
                controller: _maxTokensCtrl,
                keyboardType: TextInputType.number,
                decoration: InputDecoration(
                  labelText: l10n.settingsMaxTokensLabel,
                  hintText: l10n.settingsMaxTokensHint,
                  border: const OutlineInputBorder(),
                ),
              );
              if (narrow) {
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    tempField,
                    const SizedBox(height: YggSpacing.sm + 4),
                    maxTokensField,
                  ],
                );
              }
              return Row(
                key: const Key('settings-primary-params-row'),
                children: <Widget>[
                  Expanded(child: tempField),
                  const SizedBox(width: YggSpacing.md),
                  Expanded(child: maxTokensField),
                ],
              );
            },
          ),
          if (_testResult != null) ...<Widget>[
            const SizedBox(height: YggSpacing.md),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(YggSpacing.sm + 4),
              decoration: BoxDecoration(
                color: _testResult!.ok
                    ? tokens.accentPrimarySoft
                    : tokens.semanticError.withValues(alpha: 0.1),
                borderRadius: BorderRadius.circular(YggRadii.md),
                border: Border.all(
                  color:
                      (_testResult!.ok
                              ? tokens.borderStrong
                              : tokens.semanticError)
                          .withValues(alpha: 0.35),
                ),
              ),
              child: Text(
                _testResult!.ok
                    ? l10n.settingsTestPassed(
                        _testResult!.elapsedMs.toInt(),
                        _testResult!.preview,
                      )
                    : l10n.settingsTestFailed(_testResult!.error ?? ''),
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: _testResult!.ok
                      ? tokens.inkPrimary
                      : tokens.semanticError,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildAdvancedCard(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    return YggCard(
      padding: EdgeInsets.zero,
      child: Theme(
        data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
        child: ExpansionTile(
          key: const Key('settings-advanced-tile'),
          initiallyExpanded: false,
          onExpansionChanged: (bool expanded) =>
              setState(() => _advancedExpanded = expanded),
          trailing: AnimatedRotation(
            turns: _advancedExpanded ? 0.5 : 0.0,
            duration: const Duration(milliseconds: 160),
            child: Icon(
              YggIcons.chevronDown,
              size: 16,
              color: tokens.inkSecondary,
            ),
          ),
          tilePadding: const EdgeInsets.symmetric(
            horizontal: YggSpacing.lg,
            vertical: YggSpacing.xs,
          ),
          childrenPadding: const EdgeInsets.fromLTRB(
            YggSpacing.lg,
            0,
            YggSpacing.lg,
            YggSpacing.lg,
          ),
          title: Text(
            l10n.settingsSectionAdvanced,
            style: Theme.of(context).textTheme.titleMedium,
          ),
          subtitle: Text(
            l10n.settingsSectionAdvancedLead,
            style: Theme.of(context).textTheme.bodySmall,
          ),
          children: <Widget>[
            const Divider(),
            const SizedBox(height: YggSpacing.sm),
            SwitchListTile.adaptive(
              key: const Key('settings-separate-bookkeeper-switch'),
              contentPadding: EdgeInsets.zero,
              value: _separateBookkeeper,
              title: Text(
                l10n.settingsSeparateBookkeeper,
                style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                  fontWeight: FontWeight.w600,
                ),
              ),
              subtitle: Text(
                l10n.settingsSeparateBookkeeperDesc,
                style: Theme.of(context).textTheme.bodySmall,
              ),
              onChanged: (bool value) {
                setState(() => _separateBookkeeper = value);
                _saveSettingsImmediate();
                if (value &&
                    _keeperUrlCtrl.text.trim().isNotEmpty &&
                    _keeperKeyCtrl.text.trim().isNotEmpty &&
                    _keeperAvailableModels.isEmpty) {
                  unawaited(_fetchKeeperModels(silent: true));
                }
              },
            ),
            if (_separateBookkeeper) ...<Widget>[
              const SizedBox(height: YggSpacing.sm),
              _buildInlineBaseUrlField(
                context: context,
                l10n: l10n,
                tokens: tokens,
                fieldKey: const Key('settings-keeper-url'),
                controller: _keeperUrlCtrl,
                labelText: l10n.settingsBookkeeperBaseUrl,
                hintText: l10n.settingsFieldBaseUrlHint,
                keyPrefix: 'settings-keeper',
                onPresetSelected: _applyKeeperProviderPreset,
              ),
              const SizedBox(height: YggSpacing.sm + 4),
              TextField(
                key: const Key('settings-keeper-key'),
                controller: _keeperKeyCtrl,
                obscureText: _obscureKeeperKey,
                decoration: InputDecoration(
                  labelText: l10n.settingsBookkeeperApiKey,
                  border: const OutlineInputBorder(),
                  suffixIcon: IconButton(
                    onPressed: () =>
                        setState(() => _obscureKeeperKey = !_obscureKeeperKey),
                    icon: Icon(
                      _obscureKeeperKey ? YggIcons.preview : YggIcons.eyeOff,
                      size: 18,
                    ),
                  ),
                ),
              ),
              const SizedBox(height: YggSpacing.sm + 4),
              _buildInlineModelField(
                context: context,
                l10n: l10n,
                tokens: tokens,
                fieldKey: const Key('settings-keeper-model'),
                controller: _keeperModelCtrl,
                labelText: l10n.settingsBookkeeperModel,
                availableModels: _keeperAvailableModels,
                loading: _loadingKeeperModels,
                canRefresh: _keeperUrlCtrl.text.trim().isNotEmpty,
                onRefresh: () => unawaited(_fetchKeeperModels(silent: false)),
                onSelected: _selectKeeperModel,
                dropdownKey: const Key('settings-keeper-model-dropdown'),
                refreshKey: const Key('settings-keeper-models-refresh'),
              ),
              if (_keeperModelsError != null &&
                  _keeperModelsError!.trim().isNotEmpty) ...<Widget>[
                const SizedBox(height: 6),
                Text(
                  l10n.settingsModelsFetchFailed(_keeperModelsError!),
                  style: Theme.of(context).textTheme.labelSmall?.copyWith(
                    color: tokens.semanticError,
                  ),
                ),
              ],
            ],
            const SizedBox(height: YggSpacing.md),
            Align(
              alignment: Alignment.centerLeft,
              child: Text(
                l10n.settingsResponseModeLabel,
                style: Theme.of(context).textTheme.labelLarge,
              ),
            ),
            const SizedBox(height: YggSpacing.sm),
            RadioGroup<String>(
              groupValue: _responseMode,
              onChanged: (String? value) {
                if (value != null) {
                  setState(() => _responseMode = value);
                  _saveSettingsImmediate();
                }
              },
              child: Column(
                children: <Widget>[
                  RadioListTile<String>(
                    contentPadding: EdgeInsets.zero,
                    dense: true,
                    value: 'prompt_json',
                    title: Text(l10n.settingsResponseModePromptJson),
                  ),
                  RadioListTile<String>(
                    contentPadding: EdgeInsets.zero,
                    dense: true,
                    value: 'json_schema',
                    title: Text(l10n.settingsResponseModeJsonSchema),
                  ),
                ],
              ),
            ),
            const SizedBox(height: YggSpacing.sm),
            const Divider(),
            const SizedBox(height: YggSpacing.xs),
            SwitchListTile.adaptive(
              key: const Key('settings-allow-edit-builtin-skills-switch'),
              contentPadding: EdgeInsets.zero,
              value: _allowEditBuiltinSkills,
              title: Text(
                l10n.settingsAllowEditBuiltinSkills,
                style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                  fontWeight: FontWeight.w600,
                ),
              ),
              subtitle: Text(
                l10n.settingsAllowEditBuiltinSkillsDesc,
                style: Theme.of(context).textTheme.bodySmall,
              ),
              onChanged: (bool value) {
                setState(() => _allowEditBuiltinSkills = value);
                _saveSettingsImmediate();
              },
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildReadingAppearanceCard(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final previewStyle = YggReadingTypography(
      baseFontSize: _fontSize,
      lineHeight: _lineHeight,
    ).bodyStyle(tokens.inkPrimary);

    return YggCard(
      padding: const EdgeInsets.all(YggSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Text(
            l10n.settingsSectionReading,
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: YggSpacing.md),
          Text(
            l10n.settingsThemePresetLabel,
            style: Theme.of(context).textTheme.labelMedium,
          ),
          const SizedBox(height: YggSpacing.sm),
          YggSegmentedControl<String>(
            key: const Key('settings-theme-preset-segmented'),
            value: _themePresetValue,
            onChanged: (String next) {
              setState(() => _themePresetValue = next);
              _saveSettingsImmediate();
            },
            options: <YggSegmentedOption<String>>[
              YggSegmentedOption<String>(
                value: 'gallery',
                label: l10n.themePresetGallery,
              ),
              YggSegmentedOption<String>(
                value: 'paper',
                label: l10n.themePresetPaper,
              ),
            ],
          ),
          const SizedBox(height: YggSpacing.md),
          Text(
            l10n.settingsThemeModeLabel,
            style: Theme.of(context).textTheme.labelMedium,
          ),
          const SizedBox(height: YggSpacing.sm),
          YggSegmentedControl<String>(
            value: _themeModeValue,
            onChanged: (String next) {
              setState(() => _themeModeValue = next);
              _saveSettingsImmediate();
            },
            options: <YggSegmentedOption<String>>[
              YggSegmentedOption<String>(
                value: 'light',
                label: l10n.themeLabelLight,
              ),
              YggSegmentedOption<String>(
                value: 'dark',
                label: l10n.themeLabelDark,
              ),
              YggSegmentedOption<String>(
                value: 'system',
                label: l10n.themeLabelSystem,
              ),
            ],
          ),
          const SizedBox(height: YggSpacing.md),
          Text(
            l10n.settingsFontSizeLabel(_fontSize.toStringAsFixed(1)),
            style: Theme.of(context).textTheme.labelMedium,
          ),
          Slider(
            value: _fontSize,
            min: 13.0,
            max: 22.0,
            divisions: 18,
            onChanged: (double v) {
              setState(() => _fontSize = v);
              _saveSettingsImmediate();
            },
          ),
          Text(
            l10n.settingsLineHeightLabel(_lineHeight.toStringAsFixed(2)),
            style: Theme.of(context).textTheme.labelMedium,
          ),
          Slider(
            value: _lineHeight,
            min: 1.45,
            max: 2.1,
            divisions: 13,
            onChanged: (double v) {
              setState(() => _lineHeight = v);
              _saveSettingsImmediate();
            },
          ),
          const SizedBox(height: YggSpacing.sm),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(YggSpacing.md),
            decoration: BoxDecoration(
              color: tokens.surfaceElevated,
              borderRadius: BorderRadius.circular(YggRadii.md),
            ),
            child: Text(l10n.settingsReadingPreviewText, style: previewStyle),
          ),
        ],
      ),
    );
  }

  Widget _buildDiagnosticsCard(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    return YggCard(
      padding: const EdgeInsets.all(YggSpacing.lg),
      child: YggResponsiveCardHeader(
        title: Text(
          l10n.settingsSectionDiagnostics,
          style: Theme.of(context).textTheme.titleMedium,
        ),
        subtitle: Text(
          l10n.settingsDiagnosticsSubtitle,
          style: Theme.of(context).textTheme.bodySmall,
        ),
        trailing: OutlinedButton.icon(
          key: const Key('settings-open-diagnostics-button'),
          onPressed: () {
            Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) => BootstrapPage(
                  gateway: widget.gateway,
                  themeMode: widget.themeMode,
                  onToggleTheme: widget.onToggleTheme,
                ),
              ),
            );
          },
          icon: Icon(
            YggIcons.diagnostics,
            size: 16,
            color: tokens.inkSecondary,
          ),
          label: Text(l10n.settingsOpenDiagnostics),
        ),
      ),
    );
  }

  Widget _buildAboutCard(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    return YggCard(
      padding: const EdgeInsets.all(YggSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          YggResponsiveCardHeader(
            title: Text(
              l10n.settingsSectionAbout,
              style: Theme.of(context).textTheme.titleMedium,
            ),
            trailing: OutlinedButton.icon(
              key: const Key('settings-open-onboarding-button'),
              onPressed: _openOnboardingDialog,
              icon: Icon(
                YggIcons.bookOpen,
                size: 15,
                color: tokens.inkSecondary,
              ),
              label: Text(l10n.settingsOnboardingAction),
            ),
          ),
          const SizedBox(height: YggSpacing.md),
          Text(
            l10n.appTitle,
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: 6),
          Text(
            l10n.aboutLicenseNotice,
            style: Theme.of(context).textTheme.bodySmall,
          ),
        ],
      ),
    );
  }
}
