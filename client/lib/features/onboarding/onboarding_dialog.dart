import 'dart:async';

import 'package:flutter/material.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/llm_provider_presets.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../utils/onboarding_store.dart';

enum OnboardingOutcome { skipped, enterWorkbench, openSampleWorld }

/// 统一弹出 3 步新手引导并在关闭后持久化完成状态：
/// - 桌面端或宽屏采用居中圆角纸面 `Dialog`；
/// - 移动端紧凑屏采用自适应底部工作表。
Future<OnboardingOutcome> showOnboardingFlow({
  required BuildContext context,
  required YggEngineGateway gateway,
  required String appDataDir,
  required AppSettings initialSettings,
  required ValueChanged<AppSettings> onSettingsUpdated,
  bool hasSampleWorldAction = true,
  bool preferBottomSheet = false,
}) async {
  final width = MediaQuery.sizeOf(context).width;
  final useBottomSheet = preferBottomSheet && width < 600;

  final OnboardingOutcome? result;
  if (useBottomSheet) {
    result = await showModalBottomSheet<OnboardingOutcome>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (BuildContext ctx) => OnboardingDialog(
        gateway: gateway,
        appDataDir: appDataDir,
        initialSettings: initialSettings,
        onSettingsUpdated: onSettingsUpdated,
        hasSampleWorldAction: hasSampleWorldAction,
        asBottomSheet: true,
      ),
    );
  } else {
    result = await showDialog<OnboardingOutcome>(
      context: context,
      barrierDismissible: true,
      builder: (BuildContext ctx) => OnboardingDialog(
        gateway: gateway,
        appDataDir: appDataDir,
        initialSettings: initialSettings,
        onSettingsUpdated: onSettingsUpdated,
        hasSampleWorldAction: hasSampleWorldAction,
        asBottomSheet: false,
      ),
    );
  }

  await OnboardingStore.markCompleted(appDataDir);
  return result ?? OnboardingOutcome.skipped;
}

/// 初次打开 3 步新手引导弹窗（无边框平面书页风、零应用内 Logo、零彩虹装饰）：
/// 1. 欢迎使用：介绍写作、游玩、世界书三项能力；
/// 2. 配置模型：在 Base URL 栏内下拉选择常用服务商、填写 API Key / 模型与测试连接（随时可跳过）；
/// 3. 开始创作：提供打开内置示例作品或直接进入工作台入口。
class OnboardingDialog extends StatefulWidget {
  const OnboardingDialog({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.initialSettings,
    required this.onSettingsUpdated,
    this.hasSampleWorldAction = true,
    this.asBottomSheet = false,
    this.initialStep = 0,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final AppSettings initialSettings;
  final ValueChanged<AppSettings> onSettingsUpdated;
  final bool hasSampleWorldAction;
  final bool asBottomSheet;
  final int initialStep;

  @override
  State<OnboardingDialog> createState() => _OnboardingDialogState();
}

class _OnboardingDialogState extends State<OnboardingDialog> {
  static const int _totalSteps = 3;
  static const Duration _saveDebounceDuration = Duration(milliseconds: 360);
  static const Duration _modelsDebounceDuration = Duration(milliseconds: 500);

  late int _step;
  late AppSettings _settings;
  late final TextEditingController _urlCtrl;
  late final TextEditingController _keyCtrl;
  late final TextEditingController _modelCtrl;
  late List<String> _availableModels;

  bool _obscureKey = true;
  bool _testingConnection = false;
  LlmConnectionTestResult? _testResult;
  bool _loadingModels = false;
  int _modelsReqSeq = 0;
  String? _modelsError;
  String _lastFetchedSig = '';

  bool _dirtyPendingSave = false;
  bool _suppressTextCallbacks = false;
  Timer? _saveDebounce;
  Timer? _modelsDebounce;

  @override
  void initState() {
    super.initState();
    _step = widget.initialStep.clamp(0, _totalSteps - 1);
    _settings = widget.initialSettings;
    _urlCtrl = TextEditingController(text: _settings.primaryModel.baseUrl);
    _keyCtrl = TextEditingController(text: _settings.primaryModel.apiKey);
    _modelCtrl = TextEditingController(text: _settings.primaryModel.model);
    _availableModels = List<String>.from(
      _settings.primaryModel.availableModels,
    );

    _urlCtrl.addListener(_onCredentialsChanged);
    _keyCtrl.addListener(_onCredentialsChanged);
    _modelCtrl.addListener(_onModelChanged);
  }

  @override
  void dispose() {
    _modelsDebounce?.cancel();
    if ((_saveDebounce?.isActive ?? false) || _dirtyPendingSave) {
      _saveDebounce?.cancel();
      _dirtyPendingSave = false;
      final snapshot = _buildUpdatedSettings();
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
    _urlCtrl.dispose();
    _keyCtrl.dispose();
    _modelCtrl.dispose();
    super.dispose();
  }

  void _onModelChanged() {
    if (_suppressTextCallbacks) return;
    _scheduleDebouncedSave();
  }

  void _onCredentialsChanged() {
    if (_suppressTextCallbacks) return;
    _scheduleDebouncedSave();
    final url = _urlCtrl.text.trim();
    final key = _keyCtrl.text.trim();
    _modelsDebounce?.cancel();
    if (url.isNotEmpty && key.isNotEmpty) {
      final sig = '$url|$key';
      if (sig != _lastFetchedSig) {
        _modelsDebounce = Timer(_modelsDebounceDuration, () {
          if (!mounted) return;
          unawaited(_fetchModels(silent: true));
        });
      }
    }
  }

  void _applyProviderPreset(LlmProviderPreset preset) {
    _modelsDebounce?.cancel();
    _suppressTextCallbacks = true;
    _urlCtrl.text = preset.baseUrl;
    _urlCtrl.selection = TextSelection.collapsed(offset: preset.baseUrl.length);
    _suppressTextCallbacks = false;

    setState(() {
      _availableModels = <String>[];
      _modelsError = null;
      _lastFetchedSig = '';
      _testResult = null;
    });
    _saveImmediate();
    if (_keyCtrl.text.trim().isNotEmpty) {
      unawaited(_fetchModels(silent: true));
    }
  }

  AppSettings _buildUpdatedSettings() {
    final p = _settings.primaryModel;
    final nextPrimary = ModelProfile(
      baseUrl: _urlCtrl.text.trim(),
      apiKey: _keyCtrl.text.trim(),
      model: _modelCtrl.text.trim(),
      temperature: p.temperature,
      maxTokens: p.maxTokens,
      reasoningEffort: p.reasoningEffort,
      availableModels: List<String>.unmodifiable(_availableModels),
    );
    return AppSettings(
      themeMode: _settings.themeMode,
      themePreset: _settings.themePreset,
      fontSize: _settings.fontSize,
      lineHeight: _settings.lineHeight,
      primaryModel: nextPrimary,
      separateBookkeeper: _settings.separateBookkeeper,
      bookkeeperModel: _settings.bookkeeperModel,
      bookkeeperResponseMode: _settings.bookkeeperResponseMode,
      recentLocalProjects: _settings.recentLocalProjects,
      allowEditBuiltinSkills: _settings.allowEditBuiltinSkills,
    );
  }

  void _scheduleDebouncedSave() {
    _dirtyPendingSave = true;
    _saveDebounce?.cancel();
    _saveDebounce = Timer(_saveDebounceDuration, () {
      if (!mounted) return;
      _saveImmediate();
    });
  }

  void _saveImmediate() {
    _saveDebounce?.cancel();
    _dirtyPendingSave = false;
    final next = _buildUpdatedSettings();
    _settings = next;
    widget.onSettingsUpdated(next);
    unawaited(
      widget.gateway
          .storageSaveSettings(appDataDir: widget.appDataDir, settings: next)
          .catchError((_) {}),
    );
  }

  Future<void> _fetchModels({bool silent = false}) async {
    final url = _urlCtrl.text.trim();
    final key = _keyCtrl.text.trim();
    if (url.isEmpty) return;
    final seq = ++_modelsReqSeq;
    _lastFetchedSig = '$url|$key';
    setState(() {
      _loadingModels = true;
      if (!silent) _modelsError = null;
    });
    try {
      final models = await widget.gateway.llmListModels(
        endpointUrl: url,
        apiKey: key,
      );
      if (!mounted || seq != _modelsReqSeq) return;
      setState(() {
        _availableModels = models;
        _modelsError = null;
        _loadingModels = false;
      });
      _saveImmediate();
    } catch (err) {
      if (!mounted || seq != _modelsReqSeq) return;
      setState(() {
        _loadingModels = false;
        if (!silent) _modelsError = err.toString();
      });
    }
  }

  void _selectModel(String id) {
    _suppressTextCallbacks = true;
    _modelCtrl.text = id;
    _modelCtrl.selection = TextSelection.collapsed(offset: id.length);
    _suppressTextCallbacks = false;
    setState(() {});
    _saveImmediate();
  }

  Future<void> _runConnectionTest() async {
    if (_testingConnection) return;
    _saveImmediate();
    setState(() {
      _testingConnection = true;
      _testResult = null;
    });
    LlmConnectionTestResult? res;
    try {
      res = await widget.gateway.llmTestConnection(
        endpointUrl: _urlCtrl.text.trim(),
        apiKey: _keyCtrl.text.trim(),
        model: _modelCtrl.text.trim(),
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
    if (mounted && res.ok && _urlCtrl.text.trim().isNotEmpty) {
      unawaited(_fetchModels(silent: true));
    }
  }

  void _finish(OnboardingOutcome outcome) {
    if (_dirtyPendingSave) {
      _saveImmediate();
    }
    Navigator.of(context).pop(outcome);
  }

  void _goToStep(int nextStep) {
    if (_dirtyPendingSave) {
      _saveImmediate();
    }
    setState(() => _step = nextStep.clamp(0, _totalSteps - 1));
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    final body = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        _buildTopHeader(context, l10n, tokens),
        const SizedBox(height: YggSpacing.md),
        Flexible(
          child: SingleChildScrollView(
            child: switch (_step) {
              0 => _buildStep1Welcome(context, l10n, tokens),
              1 => _buildStep2ModelConfig(context, l10n, tokens),
              _ => _buildStep3Ready(context, l10n, tokens),
            },
          ),
        ),
        const SizedBox(height: YggSpacing.lg),
        _buildFooter(context, l10n, tokens),
      ],
    );

    if (widget.asBottomSheet) {
      final viewInsets = MediaQuery.viewInsetsOf(context);
      return SafeArea(
        top: false,
        child: Padding(
          padding: EdgeInsets.only(bottom: viewInsets.bottom),
          child: Container(
            key: const Key('onboarding-dialog'),
            constraints: BoxConstraints(
              maxHeight: MediaQuery.sizeOf(context).height * 0.88,
            ),
            padding: const EdgeInsets.fromLTRB(
              YggSpacing.lg,
              YggSpacing.md + 4,
              YggSpacing.lg,
              YggSpacing.lg,
            ),
            decoration: BoxDecoration(
              color: tokens.surface,
              borderRadius: const BorderRadius.vertical(
                top: Radius.circular(YggRadii.lg),
              ),
              border: Border(top: BorderSide(color: tokens.borderSubtle)),
            ),
            child: body,
          ),
        ),
      );
    }

    return Dialog(
      key: const Key('onboarding-dialog'),
      backgroundColor: tokens.surface,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(YggRadii.lg),
        side: BorderSide(color: tokens.borderSubtle),
      ),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 540, maxHeight: 640),
        child: Padding(padding: const EdgeInsets.all(YggSpacing.lg), child: body),
      ),
    );
  }

  Widget _buildTopHeader(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    return Row(
      children: <Widget>[
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Text(
                l10n.onboardingStepProgress(_step + 1, _totalSteps),
                key: const Key('onboarding-step-progress'),
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: tokens.inkTertiary,
                  fontWeight: FontWeight.w500,
                ),
              ),
              const SizedBox(height: 6),
              Row(
                children: List<Widget>.generate(_totalSteps, (int i) {
                  final active = i <= _step;
                  return Expanded(
                    child: Container(
                      height: 3,
                      margin: EdgeInsets.only(
                        right: i == _totalSteps - 1 ? 0 : 6,
                      ),
                      decoration: BoxDecoration(
                        color: active
                            ? tokens.accentPrimary
                            : tokens.surfaceSubtle,
                        borderRadius: BorderRadius.circular(YggRadii.pill),
                      ),
                    ),
                  );
                }),
              ),
            ],
          ),
        ),
        if (_step < _totalSteps - 1) ...<Widget>[
          const SizedBox(width: YggSpacing.sm),
          TextButton(
            key: const Key('onboarding-skip-btn'),
            onPressed: () => _finish(OnboardingOutcome.skipped),
            child: Text(l10n.onboardingSkipAction),
          ),
        ],
      ],
    );
  }

  Widget _buildStep1Welcome(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final capabilities = <({IconData icon, String title, String desc})>[
      (
        icon: YggIcons.novel,
        title: l10n.onboardingFeatureNovelTitle,
        desc: l10n.onboardingFeatureNovelDesc,
      ),
      (
        icon: YggIcons.play,
        title: l10n.onboardingFeaturePlayTitle,
        desc: l10n.onboardingFeaturePlayDesc,
      ),
      (
        icon: YggIcons.world,
        title: l10n.onboardingFeatureWorldTitle,
        desc: l10n.onboardingFeatureWorldDesc,
      ),
    ];

    return Column(
      key: const Key('onboarding-step-1'),
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Text(
          l10n.onboardingStep1Title,
          style: Theme.of(context).textTheme.headlineMedium?.copyWith(
            fontSize: 22,
            color: tokens.inkPrimary,
          ),
        ),
        const SizedBox(height: 6),
        Text(
          l10n.onboardingStep1Lead,
          style: Theme.of(context).textTheme.bodyMedium?.copyWith(
            color: tokens.inkSecondary,
          ),
        ),
        const SizedBox(height: YggSpacing.lg),
        for (var i = 0; i < capabilities.length; i++) ...<Widget>[
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            decoration: BoxDecoration(
              color: tokens.surfaceSubtle,
              borderRadius: BorderRadius.circular(YggRadii.md),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: <Widget>[
                Padding(
                  padding: const EdgeInsets.only(top: 2),
                  child: Icon(
                    capabilities[i].icon,
                    size: 18,
                    color: tokens.inkPrimary,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: <Widget>[
                      Text(
                        capabilities[i].title,
                        style: Theme.of(context).textTheme.titleSmall?.copyWith(
                          color: tokens.inkPrimary,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        capabilities[i].desc,
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          color: tokens.inkSecondary,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          if (i < capabilities.length - 1) const SizedBox(height: YggSpacing.sm),
        ],
      ],
    );
  }

  Widget _buildStep2ModelConfig(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final trimmedCurrent = _modelCtrl.text.trim();
    final options = <String>[
      if (trimmedCurrent.isNotEmpty &&
          !_availableModels.contains(trimmedCurrent))
        trimmedCurrent,
      ..._availableModels,
    ];
    final canRefresh = _urlCtrl.text.trim().isNotEmpty;

    return Column(
      key: const Key('onboarding-step-2'),
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Text(
          l10n.onboardingStep2Title,
          style: Theme.of(context).textTheme.titleLarge?.copyWith(
            color: tokens.inkPrimary,
          ),
        ),
        const SizedBox(height: 4),
        Text(
          l10n.onboardingStep2Lead,
          style: Theme.of(context).textTheme.bodySmall?.copyWith(
            color: tokens.inkSecondary,
          ),
        ),
        const SizedBox(height: YggSpacing.md),
        TextField(
          key: const Key('onboarding-base-url'),
          controller: _urlCtrl,
          decoration: InputDecoration(
            labelText: l10n.settingsFieldBaseUrl,
            hintText: l10n.settingsFieldBaseUrlHint,
            isDense: true,
            border: const OutlineInputBorder(),
            suffixIconConstraints: const BoxConstraints(
              minHeight: 36,
              minWidth: 36,
            ),
            suffixIcon: Padding(
              padding: const EdgeInsets.only(right: 4),
              child: PopupMenuButton<LlmProviderPreset>(
                key: const Key('onboarding-preset-dropdown'),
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
                onSelected: _applyProviderPreset,
                itemBuilder: (BuildContext ctx) {
                  final matchedId = LlmProviderPresets.matchByBaseUrl(
                    _urlCtrl.text,
                  )?.id;
                  return LlmProviderPresets.builtIn.map((
                    LlmProviderPreset preset,
                  ) {
                    final selected = matchedId == preset.id;
                    return PopupMenuItem<LlmProviderPreset>(
                      key: Key('onboarding-preset-${preset.id}'),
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
                                        'onboarding-preset-check-${preset.id}',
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
                                    style: Theme.of(context)
                                        .textTheme
                                        .labelSmall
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
                  width: 28,
                  height: 28,
                  child: Icon(
                    YggIcons.chevronDown,
                    size: 15,
                    color: tokens.inkSecondary,
                  ),
                ),
              ),
            ),
          ),
        ),
        const SizedBox(height: YggSpacing.sm + 4),
        TextField(
          key: const Key('onboarding-api-key'),
          controller: _keyCtrl,
          obscureText: _obscureKey,
          decoration: InputDecoration(
            labelText: l10n.settingsFieldApiKey,
            hintText: l10n.settingsFieldApiKeyHint,
            isDense: true,
            border: const OutlineInputBorder(),
            suffixIcon: IconButton(
              onPressed: () => setState(() => _obscureKey = !_obscureKey),
              icon: Icon(
                _obscureKey ? YggIcons.preview : YggIcons.eyeOff,
                size: 17,
              ),
            ),
          ),
        ),
        const SizedBox(height: YggSpacing.sm + 4),
        TextField(
          key: const Key('onboarding-model'),
          controller: _modelCtrl,
          decoration: InputDecoration(
            labelText: l10n.settingsFieldModel,
            hintText: l10n.settingsFieldModelHint,
            isDense: true,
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
                  if (_availableModels.isNotEmpty)
                    PopupMenuButton<String>(
                      key: const Key('onboarding-model-dropdown'),
                      tooltip: l10n.settingsModelsSelectTooltip,
                      padding: EdgeInsets.zero,
                      color: tokens.surface,
                      surfaceTintColor: Colors.transparent,
                      elevation: 2,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(YggRadii.md),
                        side: BorderSide(color: tokens.borderSubtle),
                      ),
                      onSelected: _selectModel,
                      itemBuilder: (BuildContext ctx) => options
                          .map(
                            (String id) => PopupMenuItem<String>(
                              key: Key('onboarding-model-opt-$id'),
                              value: id,
                              height: 34,
                              child: Text(
                                id,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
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
                  if (_loadingModels)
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
                    IconButton(
                      key: const Key('onboarding-models-refresh'),
                      tooltip: l10n.settingsModelsRefreshTooltip,
                      onPressed: canRefresh
                          ? () => unawaited(_fetchModels(silent: false))
                          : null,
                      icon: Icon(
                        YggIcons.refresh,
                        size: 14,
                        color: canRefresh
                            ? tokens.inkSecondary
                            : tokens.inkTertiary,
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
        if (_modelsError != null && _modelsError!.trim().isNotEmpty) ...<Widget>[
          const SizedBox(height: 6),
          Text(
            l10n.settingsModelsFetchFailed(_modelsError!),
            style: Theme.of(
              context,
            ).textTheme.labelSmall?.copyWith(color: tokens.semanticError),
          ),
        ],
        const SizedBox(height: YggSpacing.sm + 4),
        Wrap(
          spacing: YggSpacing.sm,
          runSpacing: YggSpacing.sm,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: <Widget>[
            OutlinedButton.icon(
              key: const Key('onboarding-test-connection-btn'),
              onPressed: _testingConnection ? null : _runConnectionTest,
              icon: _testingConnection
                  ? SizedBox(
                      width: 13,
                      height: 13,
                      child: CircularProgressIndicator(
                        strokeWidth: 1.8,
                        color: tokens.accentPrimary,
                      ),
                    )
                  : Icon(
                      YggIcons.refresh,
                      size: 14.5,
                      color: tokens.inkSecondary,
                    ),
              label: Text(
                _testingConnection
                    ? l10n.settingsTestingConnection
                    : l10n.settingsTestConnection,
              ),
            ),
          ],
        ),
        if (_testResult != null) ...<Widget>[
          const SizedBox(height: YggSpacing.sm + 2),
          Container(
            key: const Key('onboarding-test-result'),
            width: double.infinity,
            padding: const EdgeInsets.all(YggSpacing.sm + 2),
            decoration: BoxDecoration(
              color: _testResult!.ok
                  ? tokens.accentPrimarySoft
                  : tokens.semanticError.withValues(alpha: 0.1),
              borderRadius: BorderRadius.circular(YggRadii.sm),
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
              ),
            ),
          ),
        ],
      ],
    );
  }

  Widget _buildStep3Ready(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    final modelName = _modelCtrl.text.trim();
    final configured = _urlCtrl.text.trim().isNotEmpty && modelName.isNotEmpty;

    return Column(
      key: const Key('onboarding-step-3'),
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Text(
          l10n.onboardingStep3Title,
          style: Theme.of(context).textTheme.headlineMedium?.copyWith(
            fontSize: 22,
            color: tokens.inkPrimary,
          ),
        ),
        const SizedBox(height: 6),
        Text(
          l10n.onboardingStep3Body,
          style: Theme.of(context).textTheme.bodyMedium?.copyWith(
            color: tokens.inkSecondary,
          ),
        ),
        const SizedBox(height: YggSpacing.lg),
        Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(
            color: tokens.surfaceSubtle,
            borderRadius: BorderRadius.circular(YggRadii.md),
          ),
          child: Row(
            children: <Widget>[
              Icon(
                configured ? YggIcons.success : YggIcons.sliders,
                size: 17,
                color: configured ? tokens.inkPrimary : tokens.inkSecondary,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  configured
                      ? l10n.onboardingModelReadyNotice(modelName)
                      : l10n.onboardingModelPendingNotice,
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: tokens.inkPrimary,
                  ),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildFooter(
    BuildContext context,
    AppLocalizations l10n,
    YggThemeTokens tokens,
  ) {
    if (_step == 0) {
      return Row(
        mainAxisAlignment: MainAxisAlignment.end,
        children: <Widget>[
          FilledButton(
            key: const Key('onboarding-next-btn'),
            onPressed: () => _goToStep(1),
            child: Text(l10n.onboardingNextAction),
          ),
        ],
      );
    }

    if (_step == 1) {
      return Wrap(
        alignment: WrapAlignment.spaceBetween,
        runSpacing: YggSpacing.sm,
        spacing: YggSpacing.sm,
        crossAxisAlignment: WrapCrossAlignment.center,
        children: <Widget>[
          TextButton(
            key: const Key('onboarding-prev-btn'),
            onPressed: () => _goToStep(0),
            child: Text(l10n.onboardingPrevAction),
          ),
          Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              TextButton(
                key: const Key('onboarding-later-btn'),
                onPressed: () => _goToStep(2),
                child: Text(l10n.onboardingLaterAction),
              ),
              const SizedBox(width: YggSpacing.xs),
              FilledButton(
                key: const Key('onboarding-next-btn'),
                onPressed: () => _goToStep(2),
                child: Text(l10n.onboardingNextAction),
              ),
            ],
          ),
        ],
      );
    }

    return Wrap(
      alignment: WrapAlignment.spaceBetween,
      runSpacing: YggSpacing.sm,
      spacing: YggSpacing.sm,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: <Widget>[
        TextButton(
          key: const Key('onboarding-prev-btn'),
          onPressed: () => _goToStep(1),
          child: Text(l10n.onboardingPrevAction),
        ),
        Wrap(
          spacing: YggSpacing.sm,
          runSpacing: YggSpacing.sm,
          children: <Widget>[
            if (widget.hasSampleWorldAction)
              OutlinedButton(
                key: const Key('onboarding-open-sample-btn'),
                onPressed: () => _finish(OnboardingOutcome.openSampleWorld),
                child: Text(l10n.onboardingOpenSampleAction),
              ),
            FilledButton(
              key: const Key('onboarding-finish-btn'),
              onPressed: () => _finish(OnboardingOutcome.enterWorkbench),
              child: Text(l10n.onboardingEnterWorkbenchAction),
            ),
          ],
        ),
      ],
    );
  }
}
