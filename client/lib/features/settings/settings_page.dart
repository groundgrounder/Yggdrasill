import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../app.dart';
import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/cli_agent_models.dart';
import '../../models/creative_prefs_models.dart';
import '../../models/llm_provider_presets.dart';
import '../../models/norms_models.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';
import '../../widgets/desktop_title_bar.dart';
import '../bootstrap/bootstrap_page.dart';
import '../norms/norms_preset_editor_dialog.dart';
import '../norms/st_preset_import_dialog.dart';
import '../onboarding/onboarding_dialog.dart';
import 'webdav_controller.dart';
import 'webdav_controls.dart';

enum _AutoSaveState { idle, saving, saved, failed }

enum YggSettingsSection { models, creative, appearance, cloud, mcp, about }

enum _SettingsCreativeSubView { form, managePresets, importSt }

class _SettingsNavItem {
  const _SettingsNavItem({
    required this.section,
    required this.navKey,
    required this.icon,
    required this.label,
  });

  final YggSettingsSection section;
  final Key navKey;
  final IconData icon;
  final String label;
}

/// 按当前平台分流打开设置：桌面端以居中分栏模态弹窗打开，移动端保持全屏推页。
Future<void> openYggSettings(
  BuildContext context, {
  required YggEngineGateway gateway,
  required String appDataDir,
  required AppSettings initialSettings,
  required ValueChanged<AppSettings> onSettingsUpdated,
  required ThemeMode themeMode,
  required VoidCallback onToggleTheme,
  VoidCallback? onOpenSampleWorld,
  bool? cliDesktopOverride,
  YggSettingsSection initialSection = YggSettingsSection.models,
  Future<StPresetPickedFile?> Function()? pickStPresetFile,
}) async {
  if (isDesktopTargetPlatform(context)) {
    await showDialog<void>(
      context: context,
      barrierDismissible: true,
      builder: (_) => SettingsPage(
        gateway: gateway,
        appDataDir: appDataDir,
        initialSettings: initialSettings,
        onSettingsUpdated: onSettingsUpdated,
        themeMode: themeMode,
        onToggleTheme: onToggleTheme,
        onOpenSampleWorld: onOpenSampleWorld,
        cliDesktopOverride: cliDesktopOverride,
        initialSection: initialSection,
        pickStPresetFile: pickStPresetFile,
        asDialog: true,
      ),
    );
    return;
  }
  await Navigator.of(context).push(
    MaterialPageRoute<void>(
      builder: (_) => SettingsPage(
        gateway: gateway,
        appDataDir: appDataDir,
        initialSettings: initialSettings,
        onSettingsUpdated: onSettingsUpdated,
        themeMode: themeMode,
        onToggleTheme: onToggleTheme,
        onOpenSampleWorld: onOpenSampleWorld,
        cliDesktopOverride: cliDesktopOverride,
        initialSection: initialSection,
        pickStPresetFile: pickStPresetFile,
        asDialog: false,
      ),
    ),
  );
}

/// 模型连接、创作偏好、外观主题与引擎诊断设置页（全部设置项边修改边自动保存）。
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
    this.cliDesktopOverride,
    this.initialSection = YggSettingsSection.models,
    this.pickStPresetFile,
    this.asDialog = false,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final AppSettings initialSettings;
  final ValueChanged<AppSettings> onSettingsUpdated;
  final ThemeMode themeMode;
  final VoidCallback onToggleTheme;
  final VoidCallback? onOpenSampleWorld;
  final bool? cliDesktopOverride;
  final YggSettingsSection initialSection;
  @visibleForTesting
  final Future<StPresetPickedFile?> Function()? pickStPresetFile;
  final bool asDialog;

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

  late final TextEditingController _primaryCliCommandCtrl;
  late final TextEditingController _primaryCliArgsCtrl;
  late final TextEditingController _primaryCliModelCtrl;
  late final TextEditingController _primaryCliProxyUrlCtrl;

  late final TextEditingController _keeperCliCommandCtrl;
  late final TextEditingController _keeperCliArgsCtrl;
  late final TextEditingController _keeperCliModelCtrl;
  late final TextEditingController _keeperCliProxyUrlCtrl;

  CliAgentsConfigModel _cliConfig = CliAgentsConfigModel.defaults();
  List<DiscoveredCliPresetModel> _discoveredCliPresets =
      const <DiscoveredCliPresetModel>[];
  bool _testingPrimaryCli = false;
  CliConnectionTestModel? _primaryCliTestResult;
  bool _testingKeeperCli = false;
  CliConnectionTestModel? _keeperCliTestResult;
  bool _cliDesktopInitialized = false;
  bool _cliDirtyPendingSave = false;
  Timer? _cliSaveDebounce;

  bool _mcpReadOnly = false;
  bool _loadingMcpConfig = false;
  McpClientConfigModel? _mcpConfig;
  String? _mcpError;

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
  late YggSettingsSection _selectedSection;
  CreativePrefsModel _creativePrefs = CreativePrefsModel.defaults();
  ChangeNotifier? _creativePrefsNotifier;
  NormsOverviewModel? _globalNormsOverview;
  bool _loadingGlobalNorms = false;
  String? _globalNormsError;
  _SettingsCreativeSubView _creativeSubView = _SettingsCreativeSubView.form;
  bool _creativeManageShowsImport = false;
  StPresetPickedFile? _pendingGlobalImportFile;

  @override
  void initState() {
    super.initState();
    _selectedSection = widget.initialSection;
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

    final cachedCli = CliAgentsConfigStore.peek(
      widget.gateway,
      widget.appDataDir,
    );
    _cliConfig = cachedCli ?? CliAgentsConfigModel.defaults();
    _primaryCliCommandCtrl = TextEditingController(
      text: _cliConfig.primaryCli.command,
    );
    _primaryCliArgsCtrl = TextEditingController(
      text: formatCliArgsInput(_cliConfig.primaryCli.args),
    );
    _primaryCliModelCtrl = TextEditingController(
      text: _cliConfig.primaryCli.model,
    );
    _primaryCliProxyUrlCtrl = TextEditingController(
      text: _cliConfig.primaryCli.proxyUrl,
    );
    _keeperCliCommandCtrl = TextEditingController(
      text: _cliConfig.bookkeeperCli.command,
    );
    _keeperCliArgsCtrl = TextEditingController(
      text: formatCliArgsInput(_cliConfig.bookkeeperCli.args),
    );
    _keeperCliModelCtrl = TextEditingController(
      text: _cliConfig.bookkeeperCli.model,
    );
    _keeperCliProxyUrlCtrl = TextEditingController(
      text: _cliConfig.bookkeeperCli.proxyUrl,
    );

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

    _primaryCliCommandCtrl.addListener(_onCliTextChanged);
    _primaryCliArgsCtrl.addListener(_onCliTextChanged);
    _primaryCliModelCtrl.addListener(_onCliTextChanged);
    _primaryCliProxyUrlCtrl.addListener(_onCliTextChanged);
    _keeperCliCommandCtrl.addListener(_onCliTextChanged);
    _keeperCliArgsCtrl.addListener(_onCliTextChanged);
    _keeperCliModelCtrl.addListener(_onCliTextChanged);
    _keeperCliProxyUrlCtrl.addListener(_onCliTextChanged);

    _creativePrefs =
        CreativePrefsStore.peek(widget.gateway, widget.appDataDir) ??
        CreativePrefsModel.defaults();
    _creativePrefsNotifier = CreativePrefsStore.notifierFor(widget.gateway);
    _creativePrefsNotifier!.addListener(_onCreativePrefsChanged);
    unawaited(_loadCreativePrefs());
    unawaited(_loadGlobalNormsOverview());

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
    if (!_cliDesktopInitialized &&
        isCliAgentDesktopContext(
          context,
          override: widget.cliDesktopOverride,
        )) {
      _cliDesktopInitialized = true;
      unawaited(_loadCliAndMcpData());
    }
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
    _creativePrefsNotifier?.removeListener(_onCreativePrefsChanged);
    _primaryModelsDebounce?.cancel();
    _keeperModelsDebounce?.cancel();
    if ((_cliSaveDebounce?.isActive ?? false) || _cliDirtyPendingSave) {
      _cliSaveDebounce?.cancel();
      _cliDirtyPendingSave = false;
      final cliSnapshot = _buildCliConfigFromControllers();
      if (_isCliConfigValid(cliSnapshot)) {
        unawaited(
          CliAgentsConfigStore.save(
            widget.gateway,
            widget.appDataDir,
            cliSnapshot,
          ).catchError((_) {}),
        );
      }
    } else {
      _cliSaveDebounce?.cancel();
    }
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
    _primaryCliCommandCtrl.dispose();
    _primaryCliArgsCtrl.dispose();
    _primaryCliModelCtrl.dispose();
    _primaryCliProxyUrlCtrl.dispose();
    _keeperCliCommandCtrl.dispose();
    _keeperCliArgsCtrl.dispose();
    _keeperCliModelCtrl.dispose();
    _keeperCliProxyUrlCtrl.dispose();
    super.dispose();
  }

  void _onCreativePrefsChanged() {
    final next = CreativePrefsStore.peek(widget.gateway, widget.appDataDir);
    if (next == null || next == _creativePrefs || !mounted) return;
    setState(() => _creativePrefs = next);
  }

  Future<void> _loadCreativePrefs() async {
    final loaded = await CreativePrefsStore.load(
      widget.gateway,
      widget.appDataDir,
      notify: false,
    );
    if (!mounted || loaded == _creativePrefs) return;
    setState(() => _creativePrefs = loaded);
  }

  Future<void> _saveCreativePrefsImmediate(CreativePrefsModel next) async {
    setState(() {
      _creativePrefs = next;
      _autoSaveState = _AutoSaveState.saving;
    });
    try {
      final saved = await CreativePrefsStore.save(
        widget.gateway,
        widget.appDataDir,
        next,
      );
      if (!mounted) return;
      setState(() {
        _creativePrefs = saved;
        _autoSaveState = _AutoSaveState.saved;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() => _autoSaveState = _AutoSaveState.failed);
    }
  }

  Future<void> _loadGlobalNormsOverview() async {
    if (_loadingGlobalNorms) return;
    setState(() {
      _loadingGlobalNorms = true;
      _globalNormsError = null;
    });
    try {
      final raw = await widget.gateway.normsLoadOverview(
        appDataDir: widget.appDataDir,
      );
      if (!mounted) return;
      setState(() {
        _globalNormsOverview = NormsOverviewModel.parse(raw);
        _loadingGlobalNorms = false;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _loadingGlobalNorms = false;
        _globalNormsError = err.toString();
      });
    }
  }

  Future<void> _saveGlobalNormsConfig({
    required String textNorms,
    required String stylePreset,
  }) async {
    final l10n = AppLocalizations.of(context)!;
    setState(() {
      _autoSaveState = _AutoSaveState.saving;
      _globalNormsError = null;
    });
    try {
      final raw = await widget.gateway.normsUpdateProjectConfig(
        appDataDir: widget.appDataDir,
        textNorms: textNorms,
        stylePreset: stylePreset,
      );
      if (!mounted) return;
      setState(() {
        _globalNormsOverview = NormsOverviewModel.parse(raw);
        _autoSaveState = _AutoSaveState.saved;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _autoSaveState = _AutoSaveState.failed;
        _globalNormsError = l10n.settingsGlobalNormsSaveFailed(err.toString());
      });
    }
  }

  Future<void> _startImportGlobalStPreset(AppLocalizations l10n) async {
    final picked = await pickStPresetJsonFile(
      overridePicker: widget.pickStPresetFile,
      dialogTitle: l10n.normsImportStAction,
    );
    if (!mounted || picked == null) return;
    setState(() {
      _pendingGlobalImportFile = picked;
      _creativeSubView = _SettingsCreativeSubView.importSt;
    });
  }

  void _returnToCreativeForm({NormsOverviewModel? imported}) {
    if (!mounted) return;
    setState(() {
      if (imported != null) {
        _globalNormsOverview = imported;
      }
      _creativeManageShowsImport = false;
      _pendingGlobalImportFile = null;
      _creativeSubView = _SettingsCreativeSubView.form;
    });
    unawaited(_loadGlobalNormsOverview());
  }

  Widget _buildCreativeEmbeddedChild() {
    final initialSettings = _buildSettings();
    if (_creativeSubView == _SettingsCreativeSubView.managePresets) {
      return NormsPresetEditorDialog(
        gateway: widget.gateway,
        appDataDir: widget.appDataDir,
        initialCategory: kNormsCategoryText,
        initialOverview: _globalNormsOverview,
        initialSettings: initialSettings,
        pickStPresetFile: widget.pickStPresetFile,
        embedded: true,
        onImportViewChanged: (bool importing) {
          if (!mounted || _creativeManageShowsImport == importing) return;
          setState(() => _creativeManageShowsImport = importing);
        },
        onOverviewChanged: (NormsOverviewModel next) {
          if (mounted) setState(() => _globalNormsOverview = next);
        },
        onClose: _returnToCreativeForm,
      );
    }
    return StPresetImportDialog(
      gateway: widget.gateway,
      appDataDir: widget.appDataDir,
      initialOverview: _globalNormsOverview,
      initialSettings: initialSettings,
      initialPickedFile: _pendingGlobalImportFile,
      pickStPresetFile: widget.pickStPresetFile,
      embedded: true,
      onClose: _returnToCreativeForm,
      onSaved: (NormsOverviewModel imported) =>
          _returnToCreativeForm(imported: imported),
    );
  }

  Future<void> _loadCliAndMcpData() async {
    final loaded = await CliAgentsConfigStore.load(
      widget.gateway,
      widget.appDataDir,
    );
    if (!mounted) return;
    _applyCliConfigToControllers(loaded);
    setState(() => _cliConfig = loaded);
    unawaited(_discoverCliPresets());
    unawaited(_loadMcpConfig());
  }

  void _applyCliConfigToControllers(CliAgentsConfigModel cfg) {
    _suppressTextCallbacks = true;
    _primaryCliCommandCtrl.text = cfg.primaryCli.command;
    _primaryCliArgsCtrl.text = formatCliArgsInput(cfg.primaryCli.args);
    _primaryCliModelCtrl.text = cfg.primaryCli.model;
    _primaryCliProxyUrlCtrl.text = cfg.primaryCli.proxyUrl;
    _keeperCliCommandCtrl.text = cfg.bookkeeperCli.command;
    _keeperCliArgsCtrl.text = formatCliArgsInput(cfg.bookkeeperCli.args);
    _keeperCliModelCtrl.text = cfg.bookkeeperCli.model;
    _keeperCliProxyUrlCtrl.text = cfg.bookkeeperCli.proxyUrl;
    _suppressTextCallbacks = false;
  }

  Future<void> _discoverCliPresets() async {
    try {
      final raw = await widget.gateway.cliAgentDiscoverPresets();
      final list = DiscoveredCliPresetModel.parseList(raw);
      if (!mounted) return;
      setState(() => _discoveredCliPresets = list);
    } catch (_) {
      // 探测异常保持内置清单显示
    }
  }

  Future<void> _loadMcpConfig() async {
    if (_loadingMcpConfig) return;
    setState(() {
      _loadingMcpConfig = true;
      _mcpError = null;
    });
    try {
      final raw = await widget.gateway.mcpBuildClientConfig(
        appDataDir: widget.appDataDir,
        readOnly: _mcpReadOnly,
      );
      if (!mounted) return;
      setState(() {
        _mcpConfig = McpClientConfigModel.fromJsonString(raw);
        _loadingMcpConfig = false;
      });
    } catch (err) {
      if (!mounted) return;
      setState(() {
        _mcpError = err.toString();
        _loadingMcpConfig = false;
      });
    }
  }

  CliAgentProfileModel _profileFromControllers(
    CliRoleSlot slot,
    CliAgentProfileModel base,
  ) {
    final isPrimary = slot == CliRoleSlot.primary;
    return base.copyWith(
      command: (isPrimary ? _primaryCliCommandCtrl : _keeperCliCommandCtrl).text
          .trim(),
      args: parseCliArgsInput(
        (isPrimary ? _primaryCliArgsCtrl : _keeperCliArgsCtrl).text,
      ),
      model: (isPrimary ? _primaryCliModelCtrl : _keeperCliModelCtrl).text
          .trim(),
      proxyUrl:
          (isPrimary ? _primaryCliProxyUrlCtrl : _keeperCliProxyUrlCtrl).text
              .trim(),
    );
  }

  CliAgentsConfigModel _buildCliConfigFromControllers() {
    return _cliConfig.copyWith(
      primaryCli: _profileFromControllers(
        CliRoleSlot.primary,
        _cliConfig.primaryCli,
      ),
      bookkeeperCli: _profileFromControllers(
        CliRoleSlot.bookkeeper,
        _cliConfig.bookkeeperCli,
      ),
    );
  }

  bool _isCliProfileValid(CliAgentProfileModel profile) {
    if (profile.presetId.trim().isEmpty) return false;
    if (profile.isCustom && profile.command.trim().isEmpty) return false;
    if (profile.proxyMode == kCliProxyCustom) {
      final url = profile.proxyUrl.trim().toLowerCase();
      if (url.isEmpty) return false;
      final okScheme =
          url.startsWith('http://') ||
          url.startsWith('https://') ||
          url.startsWith('socks5://') ||
          url.startsWith('socks5h://');
      if (!okScheme) return false;
    }
    return true;
  }

  bool _isCliConfigValid(CliAgentsConfigModel cfg) =>
      _isCliProfileValid(cfg.primaryCli) &&
      _isCliProfileValid(cfg.bookkeeperCli);

  void _onCliTextChanged() {
    if (_suppressTextCallbacks) return;
    _cliDirtyPendingSave = true;
    _cliSaveDebounce?.cancel();
    if (mounted && _autoSaveState != _AutoSaveState.saving) {
      setState(() => _autoSaveState = _AutoSaveState.saving);
    }
    _cliSaveDebounce = Timer(_saveDebounceDuration, () {
      if (!mounted) return;
      unawaited(_persistCliConfig());
    });
  }

  void _saveCliImmediate(CliAgentsConfigModel next) {
    _cliSaveDebounce?.cancel();
    _cliDirtyPendingSave = true;
    setState(() => _cliConfig = next);
    unawaited(_persistCliConfig(explicit: next));
  }

  Future<void> _persistCliConfig({CliAgentsConfigModel? explicit}) async {
    final snapshot = explicit ?? _buildCliConfigFromControllers();
    _cliConfig = snapshot;
    if (!_isCliConfigValid(snapshot)) {
      _cliDirtyPendingSave = false;
      return;
    }
    _cliDirtyPendingSave = false;
    if (mounted) {
      setState(() => _autoSaveState = _AutoSaveState.saving);
    }
    try {
      await CliAgentsConfigStore.save(
        widget.gateway,
        widget.appDataDir,
        snapshot,
      );
      if (mounted) {
        setState(() => _autoSaveState = _AutoSaveState.saved);
      }
    } catch (_) {
      if (mounted) {
        setState(() => _autoSaveState = _AutoSaveState.failed);
      }
    }
  }

  void _selectCliPreset(CliRoleSlot slot, String presetId) {
    final currentCfg = _buildCliConfigFromControllers();
    final isPrimary = slot == CliRoleSlot.primary;
    final oldProfile = isPrimary
        ? currentCfg.primaryCli
        : currentCfg.bookkeeperCli;
    final spec = findCliPresetSpec(presetId);
    final nextAdapter = spec?.adapter ?? oldProfile.adapter;
    final presetChanged = oldProfile.presetId != presetId;
    final nextProfile = oldProfile.copyWith(
      presetId: presetId,
      adapter: nextAdapter,
      command: presetId == kCliCustomPresetId ? oldProfile.command : '',
      args: presetId == kCliCustomPresetId ? oldProfile.args : const <String>[],
      model: presetChanged ? '' : oldProfile.model,
      thoughtLevel: presetChanged ? '' : oldProfile.thoughtLevel,
      cachedModels: presetChanged ? const <String>[] : oldProfile.cachedModels,
      cachedThoughtLevels: presetChanged
          ? const <String>[]
          : oldProfile.cachedThoughtLevels,
    );
    _suppressTextCallbacks = true;
    if (isPrimary) {
      _primaryCliCommandCtrl.text = nextProfile.command;
      _primaryCliArgsCtrl.text = formatCliArgsInput(nextProfile.args);
      _primaryCliModelCtrl.text = nextProfile.model;
      _primaryCliTestResult = null;
    } else {
      _keeperCliCommandCtrl.text = nextProfile.command;
      _keeperCliArgsCtrl.text = formatCliArgsInput(nextProfile.args);
      _keeperCliModelCtrl.text = nextProfile.model;
      _keeperCliTestResult = null;
    }
    _suppressTextCallbacks = false;
    final nextCfg = isPrimary
        ? currentCfg.copyWith(primaryCli: nextProfile)
        : currentCfg.copyWith(bookkeeperCli: nextProfile);
    _saveCliImmediate(nextCfg);
  }

  void _selectCliModel(CliRoleSlot slot, String modelId) {
    final isPrimary = slot == CliRoleSlot.primary;
    final ctrl = isPrimary ? _primaryCliModelCtrl : _keeperCliModelCtrl;
    _suppressTextCallbacks = true;
    ctrl.text = modelId;
    ctrl.selection = TextSelection.collapsed(offset: modelId.length);
    _suppressTextCallbacks = false;
    final currentCfg = _buildCliConfigFromControllers();
    _saveCliImmediate(currentCfg);
  }

  Future<void> _runCliConnectionTest(CliRoleSlot slot) async {
    final isPrimary = slot == CliRoleSlot.primary;
    if (isPrimary ? _testingPrimaryCli : _testingKeeperCli) return;
    final snapshot = _buildCliConfigFromControllers();
    final profile = isPrimary ? snapshot.primaryCli : snapshot.bookkeeperCli;
    setState(() {
      if (isPrimary) {
        _testingPrimaryCli = true;
        _primaryCliTestResult = null;
      } else {
        _testingKeeperCli = true;
        _keeperCliTestResult = null;
      }
    });
    CliConnectionTestModel res;
    try {
      final raw = await widget.gateway.cliAgentTestConnection(
        profileJson: profile.toJsonString(),
      );
      res = CliConnectionTestModel.fromJsonString(raw);
    } catch (err) {
      res = CliConnectionTestModel(
        ok: false,
        elapsedMs: 0,
        adapter: profile.adapter,
        error: err.toString(),
      );
    }
    if (!mounted) return;
    setState(() {
      if (isPrimary) {
        _testingPrimaryCli = false;
        _primaryCliTestResult = res;
      } else {
        _testingKeeperCli = false;
        _keeperCliTestResult = res;
      }
    });
    if (res.ok) {
      final updatedProfile = profile.copyWith(
        cachedModels: res.modelIds,
        cachedThoughtLevels: res.thoughtLevelIds,
      );
      final latestCfg = _buildCliConfigFromControllers();
      final nextCfg = isPrimary
          ? latestCfg.copyWith(primaryCli: updatedProfile)
          : latestCfg.copyWith(bookkeeperCli: updatedProfile);
      _saveCliImmediate(nextCfg);
    }
  }

  Future<void> _copyMcpConfig(AppLocalizations l10n) async {
    final text = _mcpConfig?.configJson ?? '';
    if (text.trim().isEmpty) return;
    await Clipboard.setData(ClipboardData(text: text));
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(l10n.settingsMcpCopiedToast)),
    );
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

  List<_SettingsNavItem> _buildDialogNavItems(
    AppLocalizations l10n, {
    required bool hasCloud,
    required bool showCliControls,
  }) {
    return <_SettingsNavItem>[
      _SettingsNavItem(
        section: YggSettingsSection.models,
        navKey: const Key('settings-nav-models'),
        icon: YggIcons.bot,
        label: l10n.settingsSectionPrimary,
      ),
      _SettingsNavItem(
        section: YggSettingsSection.creative,
        navKey: const Key('settings-nav-creative'),
        icon: YggIcons.playPrefs,
        label: l10n.settingsSectionCreative,
      ),
      _SettingsNavItem(
        section: YggSettingsSection.appearance,
        navKey: const Key('settings-nav-appearance'),
        icon: YggIcons.sun,
        label: l10n.ideExplorerSectionAppearance,
      ),
      if (hasCloud)
        _SettingsNavItem(
          section: YggSettingsSection.cloud,
          navKey: const Key('settings-nav-cloud'),
          icon: YggIcons.cloudSync,
          label: l10n.webdavTitle,
        ),
      if (showCliControls)
        _SettingsNavItem(
          section: YggSettingsSection.mcp,
          navKey: const Key('settings-nav-mcp'),
          icon: YggIcons.terminal,
          label: l10n.settingsSectionMcp,
        ),
      _SettingsNavItem(
        section: YggSettingsSection.about,
        navKey: const Key('settings-nav-about'),
        icon: YggIcons.info,
        label: l10n.settingsSectionAbout,
      ),
    ];
  }

  Widget _buildDialogSectionContent(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens, {
    required YggSettingsSection section,
    required bool showCliControls,
    required WebDavController? cloud,
  }) {
    switch (section) {
      case YggSettingsSection.models:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            _buildPrimaryModelCard(context, l10n, tokens, showCliControls),
            const SizedBox(height: YggSpacing.md),
            _buildAdvancedCard(context, l10n, tokens, showCliControls),
          ],
        );
      case YggSettingsSection.creative:
        if (_creativeSubView != _SettingsCreativeSubView.form) {
          return _buildCreativeEmbeddedChild();
        }
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            _buildCreativeInteractionCard(context, l10n, tokens),
            const SizedBox(height: YggSpacing.md),
            _buildGlobalNormsCard(context, l10n, tokens),
          ],
        );
      case YggSettingsSection.appearance:
        return _buildReadingAppearanceCard(context, l10n, tokens);
      case YggSettingsSection.cloud:
        if (cloud == null) {
          return const SizedBox.shrink();
        }
        return WebDavSettingsCard(
          controller: cloud,
          beforeSync: _saveSettingsBeforeSync,
        );
      case YggSettingsSection.mcp:
        return _buildMcpConfigCard(context, l10n, tokens);
      case YggSettingsSection.about:
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            _buildDiagnosticsCard(context, l10n, tokens),
            const SizedBox(height: YggSpacing.md),
            _buildAboutCard(context, l10n, tokens),
          ],
        );
    }
  }

  Widget _buildDialogNavTile(
    BuildContext context,
    YggThemeTokens tokens, {
    required _SettingsNavItem item,
    required bool selected,
    required bool compact,
  }) {
    final contentColor = selected ? tokens.inkPrimary : tokens.inkSecondary;
    return Material(
      color: Colors.transparent,
      child: InkWell(
        key: item.navKey,
        borderRadius: BorderRadius.circular(tokens.radiusSm),
        hoverColor: tokens.inkPrimary.withValues(alpha: 0.04),
        splashColor: Colors.transparent,
        highlightColor: Colors.transparent,
        onTap: () {
          if (_selectedSection != item.section) {
            setState(() {
              _selectedSection = item.section;
              if (item.section != YggSettingsSection.creative) {
                _creativeSubView = _SettingsCreativeSubView.form;
                _creativeManageShowsImport = false;
                _pendingGlobalImportFile = null;
              }
            });
          }
        },
        child: Semantics(
          selected: selected,
          button: true,
          child: Container(
            padding: EdgeInsets.symmetric(
              horizontal: compact ? 10 : 12,
              vertical: compact ? 6 : 8,
            ),
            decoration: BoxDecoration(
              color: selected ? tokens.accentPrimarySoft : Colors.transparent,
              borderRadius: BorderRadius.circular(tokens.radiusSm),
            ),
            child: Row(
              mainAxisSize: compact ? MainAxisSize.min : MainAxisSize.max,
              children: <Widget>[
                Icon(
                  item.icon,
                  size: compact ? 14 : 15,
                  color: contentColor,
                ),
                const SizedBox(width: 8),
                if (compact)
                  Text(
                    item.label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: contentColor,
                      fontWeight: selected ? FontWeight.w600 : FontWeight.w400,
                    ),
                  )
                else
                  Expanded(
                    child: Text(
                      item.label,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: contentColor,
                        fontWeight: selected
                            ? FontWeight.w600
                            : FontWeight.w400,
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildDesktopDialog(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens, {
    required WebDavController? cloud,
    required bool showCliControls,
    required Widget statusWidget,
  }) {
    final navItems = _buildDialogNavItems(
      l10n,
      hasCloud: cloud != null,
      showCliControls: showCliControls,
    );
    final activeSection = navItems.any((i) => i.section == _selectedSection)
        ? _selectedSection
        : YggSettingsSection.models;
    final hasEmbeddedCreativeSubView =
        activeSection == YggSettingsSection.creative &&
        _creativeSubView != _SettingsCreativeSubView.form;

    return Dialog(
      key: const Key('settings-desktop-dialog'),
      backgroundColor: tokens.canvas,
      surfaceTintColor: Colors.transparent,
      insetPadding: const EdgeInsets.symmetric(horizontal: 28, vertical: 24),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(tokens.radiusLg),
        side: BorderSide(color: tokens.borderSubtle),
      ),
      clipBehavior: Clip.antiAlias,
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 880, maxHeight: 640),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Container(
              height: 44,
              padding: const EdgeInsets.symmetric(horizontal: YggSpacing.md),
              decoration: BoxDecoration(
                color: tokens.surfaceElevated,
                border: Border(
                  bottom: BorderSide(color: tokens.borderSubtle),
                ),
              ),
              child: Row(
                children: <Widget>[
                  Icon(YggIcons.settings, size: 16, color: tokens.inkPrimary),
                  const SizedBox(width: YggSpacing.sm),
                  Expanded(
                    child: Text(
                      l10n.settingsTitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.titleSmall?.copyWith(
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  statusWidget,
                  const SizedBox(width: YggSpacing.xs),
                  YggChromeIconButton(
                    key: const Key('settings-dialog-close-button'),
                    icon: YggIcons.close,
                    tooltip: l10n.wbTabMenuClose,
                    onPressed: () => Navigator.of(context).pop(),
                  ),
                ],
              ),
            ),
            Expanded(
              child: LayoutBuilder(
                builder: (BuildContext ctx, BoxConstraints constraints) {
                  final isSplit = constraints.maxWidth >= 600;
                  final sectionContent = _buildDialogSectionContent(
                    context,
                    l10n,
                    tokens,
                    section: activeSection,
                    showCliControls: showCliControls,
                    cloud: cloud,
                  );

                  if (isSplit) {
                    return Row(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: <Widget>[
                        Container(
                          width: 184,
                          decoration: BoxDecoration(
                            color: tokens.surfaceSubtle,
                            border: Border(
                              right: BorderSide(color: tokens.borderSubtle),
                            ),
                          ),
                          child: ListView.separated(
                            padding: const EdgeInsets.all(YggSpacing.sm),
                            itemCount: navItems.length,
                            separatorBuilder: (_, _) =>
                                const SizedBox(height: 2),
                            itemBuilder: (BuildContext ctx, int index) {
                              final item = navItems[index];
                              return _buildDialogNavTile(
                                context,
                                tokens,
                                item: item,
                                selected: item.section == activeSection,
                                compact: false,
                              );
                            },
                          ),
                        ),
                        Expanded(
                          child: hasEmbeddedCreativeSubView
                              ? Padding(
                                  key: ValueKey<String>(
                                    'creative-${_creativeSubView.name}',
                                  ),
                                  padding: const EdgeInsets.all(YggSpacing.lg),
                                  child: sectionContent,
                                )
                              : SingleChildScrollView(
                                  key: ValueKey<YggSettingsSection>(
                                    activeSection,
                                  ),
                                  padding: const EdgeInsets.all(YggSpacing.lg),
                                  child: sectionContent,
                                ),
                        ),
                      ],
                    );
                  }

                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: <Widget>[
                      Container(
                        decoration: BoxDecoration(
                          color: tokens.surfaceSubtle,
                          border: Border(
                            bottom: BorderSide(color: tokens.borderSubtle),
                          ),
                        ),
                        child: SingleChildScrollView(
                          scrollDirection: Axis.horizontal,
                          padding: const EdgeInsets.symmetric(
                            horizontal: YggSpacing.sm,
                            vertical: 6,
                          ),
                          child: Row(
                            children: <Widget>[
                              for (var i = 0; i < navItems.length; i++) ...<Widget>[
                                if (i > 0) const SizedBox(width: 4),
                                _buildDialogNavTile(
                                  context,
                                  tokens,
                                  item: navItems[i],
                                  selected:
                                      navItems[i].section == activeSection,
                                  compact: true,
                                ),
                              ],
                            ],
                          ),
                        ),
                      ),
                      Expanded(
                        child: hasEmbeddedCreativeSubView
                            ? Padding(
                                key: ValueKey<String>(
                                  'creative-${_creativeSubView.name}',
                                ),
                                padding: const EdgeInsets.all(YggSpacing.md),
                                child: sectionContent,
                              )
                            : SingleChildScrollView(
                                key: ValueKey<YggSettingsSection>(
                                  activeSection,
                                ),
                                padding: const EdgeInsets.all(YggSpacing.md),
                                child: sectionContent,
                              ),
                      ),
                    ],
                  );
                },
              ),
            ),
          ],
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
    final showCliControls = isCliAgentDesktopContext(
      context,
      override: widget.cliDesktopOverride,
    );
    final statusWidget = _buildAutoSaveStatus(context, l10n, tokens);

    if (widget.asDialog) {
      return _buildDesktopDialog(
        context,
        l10n,
        tokens,
        cloud: cloud,
        showCliControls: showCliControls,
        statusWidget: statusWidget,
      );
    }

    final Widget bodyContent =
        _creativeSubView != _SettingsCreativeSubView.form
        ? Padding(
            padding: const EdgeInsets.all(YggSpacing.md),
            child: _buildCreativeEmbeddedChild(),
          )
        : SingleChildScrollView(
            padding: const EdgeInsets.all(YggSpacing.md),
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 720),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: <Widget>[
                    _buildPrimaryModelCard(
                      context,
                      l10n,
                      tokens,
                      showCliControls,
                    ),
                    const SizedBox(height: YggSpacing.md),
                    _buildAdvancedCard(context, l10n, tokens, showCliControls),
                    const SizedBox(height: YggSpacing.md),
                    _buildCreativeInteractionCard(context, l10n, tokens),
                    const SizedBox(height: YggSpacing.md),
                    _buildGlobalNormsCard(context, l10n, tokens),
                    if (showCliControls) ...<Widget>[
                      const SizedBox(height: YggSpacing.md),
                      _buildMcpConfigCard(context, l10n, tokens),
                    ],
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
    bool showCliControls,
  ) {
    final primaryIsCli = showCliControls && _cliConfig.isPrimaryCli;
    final primaryTesting = primaryIsCli
        ? _testingPrimaryCli
        : _testingConnection;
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
              primaryIsCli
                  ? l10n.settingsCliPrimaryLead
                  : l10n.settingsSectionPrimaryLead,
              style: Theme.of(context).textTheme.bodySmall,
            ),
            trailing: OutlinedButton.icon(
              key: const Key('settings-test-connection-button'),
              onPressed: primaryTesting
                  ? null
                  : (primaryIsCli
                        ? () => unawaited(
                            _runCliConnectionTest(CliRoleSlot.primary),
                          )
                        : _runConnectionTest),
              icon: primaryTesting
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
                primaryTesting
                    ? l10n.settingsTestingConnection
                    : l10n.settingsTestConnection,
              ),
            ),
          ),
          if (showCliControls) ...<Widget>[
            const SizedBox(height: YggSpacing.md),
            YggSegmentedControl<String>(
              key: const Key('settings-primary-backend-segmented'),
              value: _cliConfig.primaryBackend,
              onChanged: (String next) {
                if (next == _cliConfig.primaryBackend) return;
                final updated = _buildCliConfigFromControllers().copyWith(
                  primaryBackend: next,
                );
                _saveCliImmediate(updated);
              },
              options: <YggSegmentedOption<String>>[
                YggSegmentedOption<String>(
                  value: kCliBackendApi,
                  label: l10n.settingsBackendApi,
                  itemKey: const Key('settings-primary-backend-api'),
                ),
                YggSegmentedOption<String>(
                  value: kCliBackendCli,
                  label: l10n.settingsBackendCli,
                  itemKey: const Key('settings-primary-backend-cli'),
                ),
              ],
            ),
            if (_cliConfig.isPrimaryCli || _cliConfig.isBookkeeperCli) ...<
              Widget
            >[
              const SizedBox(height: YggSpacing.sm + 4),
              Wrap(
                spacing: YggSpacing.md,
                runSpacing: YggSpacing.sm,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: <Widget>[
                  Text(
                    l10n.settingsCliPermissionLabel,
                    style: Theme.of(context).textTheme.labelMedium?.copyWith(
                      color: tokens.inkSecondary,
                    ),
                  ),
                  YggSegmentedControl<String>(
                    key: const Key('settings-cli-permission-mode'),
                    value: _cliConfig.permissionMode,
                    onChanged: (String next) {
                      if (next == _cliConfig.permissionMode) return;
                      final updated = _buildCliConfigFromControllers().copyWith(
                        permissionMode: next,
                      );
                      _saveCliImmediate(updated);
                    },
                    options: <YggSegmentedOption<String>>[
                      YggSegmentedOption<String>(
                        value: kCliPermAutoApprove,
                        label: l10n.agentPermissionAutoApprove,
                        itemKey: const Key(
                          'settings-cli-permission-auto_approve',
                        ),
                      ),
                      YggSegmentedOption<String>(
                        value: kCliPermInteractive,
                        label: l10n.agentPermissionInteractive,
                        itemKey: const Key(
                          'settings-cli-permission-interactive',
                        ),
                      ),
                      YggSegmentedOption<String>(
                        value: kCliPermReadOnly,
                        label: l10n.agentPermissionReadOnly,
                        itemKey: const Key('settings-cli-permission-read_only'),
                      ),
                    ],
                  ),
                ],
              ),
            ],
          ],
          const SizedBox(height: YggSpacing.md),
          const Divider(),
          const SizedBox(height: YggSpacing.md),
          if (primaryIsCli)
            _buildCliProfileEditor(
              context: context,
              l10n: l10n,
              tokens: tokens,
              slot: CliRoleSlot.primary,
              profile: _cliConfig.primaryCli,
              testing: _testingPrimaryCli,
              testResult: _primaryCliTestResult,
            )
          else ...<Widget>[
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
        ],
      ),
    );
  }

  Widget _buildCliProfileEditor({
    required BuildContext context,
    required AppLocalizations l10n,
    required YggThemeTokens tokens,
    required CliRoleSlot slot,
    required CliAgentProfileModel profile,
    required bool testing,
    required CliConnectionTestModel? testResult,
  }) {
    final isPrimary = slot == CliRoleSlot.primary;
    final prefix = isPrimary ? 'settings-primary-cli' : 'settings-keeper-cli';
    final cmdCtrl = isPrimary ? _primaryCliCommandCtrl : _keeperCliCommandCtrl;
    final argsCtrl = isPrimary ? _primaryCliArgsCtrl : _keeperCliArgsCtrl;
    final modelCtrl = isPrimary ? _primaryCliModelCtrl : _keeperCliModelCtrl;
    final proxyUrlCtrl = isPrimary
        ? _primaryCliProxyUrlCtrl
        : _keeperCliProxyUrlCtrl;

    final discoveredById = <String, DiscoveredCliPresetModel>{
      for (final d in _discoveredCliPresets) d.id: d,
    };

    final presetOptions = <YggDropdownOption<String>>[
      for (final spec in kBuiltinCliPresets)
        YggDropdownOption<String>(
          value: spec.id,
          label: spec.displayName,
          subtitle: discoveredById[spec.id] != null
              ? '${l10n.settingsCliPresetDetected} · ${discoveredById[spec.id]!.executable}'
              : '${l10n.settingsCliPresetMissing} · ${spec.binaryName}',
          dotColor: discoveredById[spec.id] != null
              ? tokens.semanticSuccess
              : tokens.inkTertiary,
          itemKey: Key('$prefix-preset-opt-${spec.id}'),
        ),
      YggDropdownOption<String>(
        value: kCliCustomPresetId,
        label: l10n.settingsCliPresetCustom,
        subtitle: kCliCustomPresetId,
        itemKey: Key('$prefix-preset-opt-custom'),
      ),
    ];

    final currentThought = profile.thoughtLevel.trim();
    final thoughtIds = <String>[
      if (currentThought.isNotEmpty &&
          !profile.cachedThoughtLevels.contains(currentThought))
        currentThought,
      ...profile.cachedThoughtLevels,
    ];

    final modelField = _buildInlineModelField(
      context: context,
      l10n: l10n,
      tokens: tokens,
      fieldKey: Key('$prefix-model'),
      controller: modelCtrl,
      labelText: l10n.settingsFieldModel,
      hintText: l10n.settingsCliModelHint,
      availableModels: profile.cachedModels,
      loading: testing,
      canRefresh: _isCliProfileValid(_profileFromControllers(slot, profile)),
      onRefresh: () => unawaited(_runCliConnectionTest(slot)),
      onSelected: (String value) => _selectCliModel(slot, value),
      dropdownKey: Key('$prefix-model-dropdown'),
      refreshKey: Key('$prefix-models-refresh'),
    );

    final thoughtDropdown = YggCompactDropdown<String>(
      key: Key('$prefix-thought-control'),
      value: currentThought,
      prefixLabel: '${l10n.settingsCliThoughtLabel}：',
      tooltip: l10n.settingsCliThoughtLabel,
      height: 48,
      maxWidth: 180,
      onSelected: (String next) {
        final cfg = _buildCliConfigFromControllers();
        final cur = isPrimary ? cfg.primaryCli : cfg.bookkeeperCli;
        final updatedProfile = cur.copyWith(thoughtLevel: next);
        _saveCliImmediate(
          isPrimary
              ? cfg.copyWith(primaryCli: updatedProfile)
              : cfg.copyWith(bookkeeperCli: updatedProfile),
        );
      },
      options: <YggDropdownOption<String>>[
        YggDropdownOption<String>(
          value: '',
          label: l10n.settingsCliThoughtDefault,
          itemKey: Key('$prefix-thought-opt-default'),
        ),
        for (final id in thoughtIds)
          YggDropdownOption<String>(
            value: id,
            label: id,
            itemKey: Key('$prefix-thought-opt-$id'),
          ),
      ],
    );

    return Column(
      key: Key('$prefix-editor'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Wrap(
          spacing: YggSpacing.md,
          runSpacing: YggSpacing.sm,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: <Widget>[
            Text(
              l10n.settingsCliPresetLabel,
              style: Theme.of(context).textTheme.labelMedium?.copyWith(
                color: tokens.inkSecondary,
              ),
            ),
            YggCompactDropdown<String>(
              key: Key('$prefix-preset-dropdown'),
              value: profile.presetId,
              leadingIcon: YggIcons.terminal,
              tooltip: l10n.settingsCliPresetLabel,
              maxWidth: 280,
              height: 36,
              options: presetOptions,
              onSelected: (String id) => _selectCliPreset(slot, id),
            ),
          ],
        ),
        if (profile.isCustom) ...<Widget>[
          const SizedBox(height: YggSpacing.md),
          TextField(
            key: Key('$prefix-command'),
            controller: cmdCtrl,
            decoration: InputDecoration(
              labelText: l10n.settingsCliCommandLabel,
              hintText: l10n.settingsCliCommandHint,
              border: const OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: YggSpacing.sm + 4),
          TextField(
            key: Key('$prefix-args'),
            controller: argsCtrl,
            decoration: InputDecoration(
              labelText: l10n.settingsCliArgsLabel,
              hintText: l10n.settingsCliArgsHint,
              border: const OutlineInputBorder(),
            ),
          ),
          const SizedBox(height: YggSpacing.sm + 4),
          Wrap(
            spacing: YggSpacing.md,
            runSpacing: YggSpacing.sm,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: <Widget>[
              Text(
                l10n.settingsCliAdapterLabel,
                style: Theme.of(context).textTheme.labelMedium?.copyWith(
                  color: tokens.inkSecondary,
                ),
              ),
              YggSegmentedControl<String>(
                key: Key('$prefix-adapter-segmented'),
                value: profile.adapter,
                onChanged: (String next) {
                  final cfg = _buildCliConfigFromControllers();
                  final cur = isPrimary ? cfg.primaryCli : cfg.bookkeeperCli;
                  final updatedProfile = cur.copyWith(adapter: next);
                  _saveCliImmediate(
                    isPrimary
                        ? cfg.copyWith(primaryCli: updatedProfile)
                        : cfg.copyWith(bookkeeperCli: updatedProfile),
                  );
                },
                options: <YggSegmentedOption<String>>[
                  YggSegmentedOption<String>(
                    value: kCliAdapterAcp,
                    label: l10n.settingsCliAdapterAcp,
                    itemKey: Key('$prefix-adapter-acp'),
                  ),
                  YggSegmentedOption<String>(
                    value: kCliAdapterCodex,
                    label: l10n.settingsCliAdapterCodex,
                    itemKey: Key('$prefix-adapter-codex'),
                  ),
                ],
              ),
            ],
          ),
        ],
        const SizedBox(height: YggSpacing.md),
        LayoutBuilder(
          builder: (BuildContext ctx, BoxConstraints box) {
            final narrow = box.maxWidth < 520;
            if (narrow) {
              return Wrap(
                spacing: YggSpacing.sm,
                runSpacing: YggSpacing.sm,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: <Widget>[
                  SizedBox(width: box.maxWidth, child: modelField),
                  thoughtDropdown,
                ],
              );
            }
            return Row(
              crossAxisAlignment: CrossAxisAlignment.center,
              children: <Widget>[
                Expanded(child: modelField),
                const SizedBox(width: YggSpacing.sm + 2),
                thoughtDropdown,
              ],
            );
          },
        ),
        const SizedBox(height: YggSpacing.md),
        Wrap(
          spacing: YggSpacing.md,
          runSpacing: YggSpacing.sm,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: <Widget>[
            Text(
              l10n.settingsCliProxyLabel,
              style: Theme.of(context).textTheme.labelMedium?.copyWith(
                color: tokens.inkSecondary,
              ),
            ),
            YggSegmentedControl<String>(
              key: Key('$prefix-proxy-segmented'),
              value: profile.proxyMode,
              onChanged: (String next) {
                final cfg = _buildCliConfigFromControllers();
                final cur = isPrimary ? cfg.primaryCli : cfg.bookkeeperCli;
                final updatedProfile = cur.copyWith(proxyMode: next);
                _saveCliImmediate(
                  isPrimary
                      ? cfg.copyWith(primaryCli: updatedProfile)
                      : cfg.copyWith(bookkeeperCli: updatedProfile),
                );
              },
              options: <YggSegmentedOption<String>>[
                YggSegmentedOption<String>(
                  value: kCliProxyFollow,
                  label: l10n.settingsCliProxyFollow,
                  itemKey: Key('$prefix-proxy-follow'),
                ),
                YggSegmentedOption<String>(
                  value: kCliProxyCustom,
                  label: l10n.settingsCliProxyCustom,
                  itemKey: Key('$prefix-proxy-custom'),
                ),
                YggSegmentedOption<String>(
                  value: kCliProxyDirect,
                  label: l10n.settingsCliProxyDirect,
                  itemKey: Key('$prefix-proxy-direct'),
                ),
              ],
            ),
          ],
        ),
        if (profile.proxyMode == kCliProxyCustom) ...<Widget>[
          const SizedBox(height: YggSpacing.sm + 4),
          TextField(
            key: Key('$prefix-proxy-url'),
            controller: proxyUrlCtrl,
            decoration: InputDecoration(
              labelText: l10n.settingsCliProxyUrlLabel,
              hintText: l10n.settingsCliProxyUrlHint,
              border: const OutlineInputBorder(),
            ),
          ),
        ],
        if (testResult != null) ...<Widget>[
          const SizedBox(height: YggSpacing.md),
          Container(
            key: Key('$prefix-test-result'),
            width: double.infinity,
            padding: const EdgeInsets.all(YggSpacing.sm + 4),
            decoration: BoxDecoration(
              color: testResult.ok
                  ? tokens.accentPrimarySoft
                  : tokens.semanticError.withValues(alpha: 0.1),
              borderRadius: BorderRadius.circular(YggRadii.md),
              border: Border.all(
                color:
                    (testResult.ok ? tokens.borderStrong : tokens.semanticError)
                        .withValues(alpha: 0.35),
              ),
            ),
            child: Text(
              testResult.ok
                  ? l10n.settingsCliTestPassed(
                      testResult.elapsedMs,
                      testResult.models.length,
                    )
                  : l10n.settingsCliTestFailed(testResult.error ?? ''),
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: testResult.ok ? tokens.inkPrimary : tokens.semanticError,
                fontWeight: FontWeight.w500,
              ),
            ),
          ),
        ],
        if (profile.cachedModels.isEmpty) ...<Widget>[
          const SizedBox(height: 6),
          Text(
            l10n.settingsCliModelDefault,
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
              color: tokens.inkTertiary,
            ),
          ),
        ],
      ],
    );
  }

  Widget _buildMcpConfigCard(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final cfg = _mcpConfig;
    return YggCard(
      key: const Key('settings-mcp-card'),
      padding: const EdgeInsets.all(YggSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          YggResponsiveCardHeader(
            title: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Text(
                  l10n.settingsSectionMcp,
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                if (cfg != null) ...<Widget>[
                  const SizedBox(width: YggSpacing.sm),
                  YggPill(
                    label: cfg.source == 'bundled'
                        ? l10n.settingsMcpSourceBundled
                        : l10n.settingsMcpSourceCli,
                    foreground: tokens.inkSecondary,
                    background: tokens.surfaceSubtle,
                    compact: true,
                  ),
                ],
              ],
            ),
            subtitle: Text(
              l10n.settingsMcpLead,
              style: Theme.of(context).textTheme.bodySmall,
            ),
            trailing: FilledButton.icon(
              key: const Key('settings-mcp-copy-button'),
              onPressed: cfg == null || _loadingMcpConfig
                  ? null
                  : () => unawaited(_copyMcpConfig(l10n)),
              icon: const Icon(YggIcons.copy, size: 15),
              label: Text(l10n.settingsMcpCopyBtn),
            ),
          ),
          const SizedBox(height: YggSpacing.sm),
          SwitchListTile.adaptive(
            key: const Key('settings-mcp-readonly-switch'),
            contentPadding: EdgeInsets.zero,
            value: _mcpReadOnly,
            title: Text(
              l10n.settingsMcpReadOnly,
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                fontWeight: FontWeight.w600,
              ),
            ),
            subtitle: Text(
              l10n.settingsMcpReadOnlyDesc,
              style: Theme.of(context).textTheme.bodySmall,
            ),
            onChanged: (bool value) {
              setState(() => _mcpReadOnly = value);
              unawaited(_loadMcpConfig());
            },
          ),
          if (_loadingMcpConfig)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: YggSpacing.md),
              child: Center(
                child: SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: tokens.inkSecondary,
                  ),
                ),
              ),
            )
          else if (_mcpError != null)
            Text(
              l10n.settingsMcpLoadFailed(_mcpError!),
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: tokens.semanticError,
              ),
            )
          else if (cfg != null)
            Container(
              key: const Key('settings-mcp-json-preview'),
              padding: const EdgeInsets.all(YggSpacing.md),
              decoration: BoxDecoration(
                color: tokens.surfaceSubtle,
                borderRadius: BorderRadius.circular(tokens.radiusSm),
                border: Border.all(color: tokens.borderSubtle),
              ),
              child: SelectableText(
                cfg.configJson,
                style: yggMonoTextStyle(
                  base: Theme.of(context).textTheme.bodySmall,
                  platform: Theme.of(context).platform,
                  fontSize: 11.5,
                  color: tokens.inkPrimary,
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _buildAdvancedCard(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
    bool showCliControls,
  ) {
    final keeperIsCli = showCliControls && _cliConfig.isBookkeeperCli;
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
              if (showCliControls) ...<Widget>[
                const SizedBox(height: YggSpacing.sm),
                Row(
                  children: <Widget>[
                    YggSegmentedControl<String>(
                      key: const Key('settings-keeper-backend-segmented'),
                      value: _cliConfig.bookkeeperBackend,
                      onChanged: (String next) {
                        if (next == _cliConfig.bookkeeperBackend) return;
                        final updated = _buildCliConfigFromControllers()
                            .copyWith(bookkeeperBackend: next);
                        _saveCliImmediate(updated);
                      },
                      options: <YggSegmentedOption<String>>[
                        YggSegmentedOption<String>(
                          value: kCliBackendApi,
                          label: l10n.settingsBackendApi,
                          itemKey: const Key('settings-keeper-backend-api'),
                        ),
                        YggSegmentedOption<String>(
                          value: kCliBackendCli,
                          label: l10n.settingsBackendCli,
                          itemKey: const Key('settings-keeper-backend-cli'),
                        ),
                      ],
                    ),
                    if (keeperIsCli) ...<Widget>[
                      const Spacer(),
                      OutlinedButton.icon(
                        key: const Key('settings-keeper-test-connection-button'),
                        onPressed: _testingKeeperCli
                            ? null
                            : () => unawaited(
                                _runCliConnectionTest(CliRoleSlot.bookkeeper),
                              ),
                        icon: _testingKeeperCli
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
                          _testingKeeperCli
                              ? l10n.settingsTestingConnection
                              : l10n.settingsTestConnection,
                        ),
                      ),
                    ],
                  ],
                ),
              ],
              const SizedBox(height: YggSpacing.sm),
              if (keeperIsCli)
                _buildCliProfileEditor(
                  context: context,
                  l10n: l10n,
                  tokens: tokens,
                  slot: CliRoleSlot.bookkeeper,
                  profile: _cliConfig.bookkeeperCli,
                  testing: _testingKeeperCli,
                  testResult: _keeperCliTestResult,
                )
              else ...<Widget>[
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

  Widget _buildCreativeInteractionCard(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    return YggCard(
      key: const Key('settings-creative-interaction-card'),
      padding: const EdgeInsets.all(YggSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(
            l10n.settingsCreativeInteractionTitle,
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: YggSpacing.sm),
          SwitchListTile.adaptive(
            key: const Key('settings-auto-approve-growth-switch'),
            contentPadding: EdgeInsets.zero,
            value: _creativePrefs.autoApproveGrowth,
            title: Text(
              l10n.settingsAutoApproveGrowthTitle,
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                fontWeight: FontWeight.w600,
              ),
            ),
            subtitle: Text(
              l10n.settingsAutoApproveGrowthDesc,
              style: Theme.of(context).textTheme.bodySmall,
            ),
            onChanged: (bool next) => unawaited(
              _saveCreativePrefsImmediate(
                _creativePrefs.copyWith(autoApproveGrowth: next),
              ),
            ),
          ),
          const Divider(height: 1),
          SwitchListTile.adaptive(
            key: const Key('settings-default-living-switch'),
            contentPadding: EdgeInsets.zero,
            value: _creativePrefs.defaultLiving,
            title: Text(
              l10n.playPrefsLivingTitle,
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                fontWeight: FontWeight.w600,
              ),
            ),
            subtitle: Text(
              l10n.playPrefsLivingDesc,
              style: Theme.of(context).textTheme.bodySmall,
            ),
            onChanged: (bool next) => unawaited(
              _saveCreativePrefsImmediate(
                _creativePrefs.copyWith(defaultLiving: next),
              ),
            ),
          ),
          const Divider(height: 1),
          SwitchListTile.adaptive(
            key: const Key('settings-default-turn-options-switch'),
            contentPadding: EdgeInsets.zero,
            value: _creativePrefs.defaultTurnOptions,
            title: Text(
              l10n.playPrefsTurnOptionsTitle,
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                fontWeight: FontWeight.w600,
              ),
            ),
            subtitle: Text(
              l10n.playPrefsTurnOptionsDesc,
              style: Theme.of(context).textTheme.bodySmall,
            ),
            onChanged: (bool next) => unawaited(
              _saveCreativePrefsImmediate(
                _creativePrefs.copyWith(defaultTurnOptions: next),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildGlobalNormsCard(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final overview = _globalNormsOverview;
    final currentText = overview?.globalConfig.textNorms ?? kNormsOff;
    final currentStyle = overview?.globalConfig.stylePreset ?? kNormsStyleUnset;

    final textOptions = <String>[
      kNormsOff,
      kNormsBuiltin,
      for (final p in overview?.textNormsPresets ?? const <NormPresetModel>[])
        if (!p.isBuiltin) p.name,
    ];
    final textMissing =
        overview != null &&
        !textOptions.contains(currentText) &&
        currentText != kNormsOff &&
        currentText != kNormsBuiltin;
    if (!textOptions.contains(currentText)) {
      textOptions.add(currentText);
    }

    final styleOptions = <String>[
      kNormsStyleUnset,
      for (final p in overview?.stylePresets ?? const <NormPresetModel>[])
        p.name,
    ];
    final styleMissing =
        overview != null &&
        !styleOptions.contains(currentStyle) &&
        currentStyle != kNormsStyleUnset;
    if (!styleOptions.contains(currentStyle)) {
      styleOptions.add(currentStyle);
    }

    return YggCard(
      key: const Key('settings-creative-norms-card'),
      padding: const EdgeInsets.all(YggSpacing.lg),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          YggResponsiveCardHeader(
            title: Text(
              l10n.settingsGlobalNormsTitle,
              style: Theme.of(context).textTheme.titleMedium,
            ),
            subtitle: Text(
              l10n.settingsGlobalNormsLead,
              style: Theme.of(context).textTheme.bodySmall,
            ),
            trailing: Wrap(
              spacing: YggSpacing.sm,
              runSpacing: YggSpacing.xs,
              children: <Widget>[
                OutlinedButton.icon(
                  key: const Key('settings-manage-global-presets-btn'),
                  onPressed: () {
                    setState(() {
                      _creativeManageShowsImport = false;
                      _creativeSubView = _SettingsCreativeSubView.managePresets;
                    });
                  },
                  icon: const Icon(YggIcons.norms, size: 15),
                  label: Text(l10n.normsManageAction),
                ),
                OutlinedButton.icon(
                  key: const Key('settings-import-global-st-preset-btn'),
                  onPressed: () =>
                      unawaited(_startImportGlobalStPreset(l10n)),
                  icon: const Icon(YggIcons.importFile, size: 15),
                  label: Text(l10n.normsImportStAction),
                ),
              ],
            ),
          ),
          if (_globalNormsError != null) ...<Widget>[
            const SizedBox(height: YggSpacing.sm),
            Text(
              _globalNormsError!,
              style: Theme.of(context).textTheme.bodySmall?.copyWith(
                color: tokens.semanticError,
              ),
            ),
          ],
          const SizedBox(height: YggSpacing.md),
          KeyedSubtree(
            key: ValueKey<String>('settings-global-text-$currentText'),
            child: DropdownButtonFormField<String>(
              key: const Key('settings-global-text-norms-dropdown'),
              initialValue: currentText,
              isExpanded: true,
              decoration: InputDecoration(
                labelText: l10n.playPrefsSectionTextNorms,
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
                            val == kNormsOff
                                ? l10n.normsBindingOff
                                : (val == kNormsBuiltin
                                      ? l10n.normsBindingBuiltin
                                      : localizedPresetLabel(
                                          overview,
                                          kNormsCategoryText,
                                          val,
                                          Localizations.localeOf(context),
                                        )),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        if (val == currentText && textMissing)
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
                if (next == null || next == currentText) return;
                unawaited(
                  _saveGlobalNormsConfig(
                    textNorms: next,
                    stylePreset: currentStyle,
                  ),
                );
              },
            ),
          ),
          const SizedBox(height: YggSpacing.md),
          KeyedSubtree(
            key: ValueKey<String>('settings-global-style-$currentStyle'),
            child: DropdownButtonFormField<String>(
              key: const Key('settings-global-style-preset-dropdown'),
              initialValue: currentStyle,
              isExpanded: true,
              decoration: InputDecoration(
                labelText: l10n.playPrefsSectionStyle,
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
                            val == kNormsStyleUnset
                                ? l10n.normsBindingUnset
                                : localizedPresetLabel(
                                    overview,
                                    kNormsCategoryStyle,
                                    val,
                                    Localizations.localeOf(context),
                                  ),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        if (val == currentStyle && styleMissing)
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
                if (next == null || next == currentStyle) return;
                unawaited(
                  _saveGlobalNormsConfig(
                    textNorms: currentText,
                    stylePreset: next,
                  ),
                );
              },
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildReadingAppearanceCard(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final uiLocaleScope = YggUiLocaleScope.maybeOf(context);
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
            l10n.settingsLanguageLabel,
            style: Theme.of(context).textTheme.labelMedium,
          ),
          const SizedBox(height: YggSpacing.sm),
          YggSegmentedControl<String>(
            key: const Key('settings-ui-language-segmented'),
            value: uiLocaleScope?.localeMode ?? 'system',
            onChanged: (String next) {
              uiLocaleScope?.setLocaleMode(next);
            },
            options: <YggSegmentedOption<String>>[
              YggSegmentedOption<String>(
                value: 'system',
                label: l10n.settingsLanguageSystem,
              ),
              YggSegmentedOption<String>(
                value: 'en',
                label: l10n.settingsLanguageEn,
              ),
              YggSegmentedOption<String>(
                value: 'zh',
                label: l10n.settingsLanguageZh,
              ),
            ],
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
