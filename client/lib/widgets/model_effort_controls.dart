import 'dart:async';

import 'package:flutter/material.dart';

import '../bridge/ygg_bridge.dart';
import '../l10n/app_localizations.dart';
import '../theme/ygg_controls.dart';
import '../theme/ygg_icons.dart';
import '../theme/ygg_tokens.dart';

/// 规范化思考强度取值，仅保留 `low` / `medium` / `high`，其余归一化为 `null`（默认）。
String? normalizeReasoningEffort(String? raw) {
  final trimmed = raw?.trim().toLowerCase() ?? '';
  if (trimmed == 'low' || trimmed == 'medium' || trimmed == 'high') {
    return trimmed;
  }
  return null;
}

/// 生成更新主力模型配置后的新 [AppSettings] 副本。
AppSettings copySettingsWithPrimaryModel(
  AppSettings base, {
  String? model,
  String? reasoningEffort,
  bool updateEffort = false,
  List<String>? availableModels,
}) {
  final p = base.primaryModel;
  final nextPrimary = ModelProfile(
    baseUrl: p.baseUrl,
    apiKey: p.apiKey,
    model: model ?? p.model,
    temperature: p.temperature,
    maxTokens: p.maxTokens,
    reasoningEffort: updateEffort
        ? normalizeReasoningEffort(reasoningEffort)
        : p.reasoningEffort,
    availableModels: availableModels ?? p.availableModels,
  );
  return AppSettings(
    themeMode: base.themeMode,
    themePreset: base.themePreset,
    fontSize: base.fontSize,
    lineHeight: base.lineHeight,
    primaryModel: nextPrimary,
    separateBookkeeper: base.separateBookkeeper,
    bookkeeperModel: base.bookkeeperModel,
    bookkeeperResponseMode: base.bookkeeperResponseMode,
    recentLocalProjects: base.recentLocalProjects,
    allowEditBuiltinSkills: base.allowEditBuiltinSkills,
  );
}

/// AI 助手与游玩输入框共用的紧凑模型选择与思考档位切换控件：
/// - 支持从已配置接口自动拉取 `/models` 并在下拉中手动刷新；
/// - 切换模型或思考档位后即时保存并通过 [onSettingsUpdated] 同步全局设置。
class ModelEffortControls extends StatefulWidget {
  const ModelEffortControls({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.settings,
    required this.onSettingsUpdated,
    required this.onOpenSettings,
    required this.keyPrefix,
    this.modelMaxWidth = 168,
    this.effortMaxWidth = 72,
    this.height = 26,
    this.ghost = true,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final AppSettings settings;
  final ValueChanged<AppSettings> onSettingsUpdated;
  final VoidCallback onOpenSettings;
  final String keyPrefix;
  final double modelMaxWidth;
  final double effortMaxWidth;
  final double height;
  final bool ghost;

  @override
  State<ModelEffortControls> createState() => _ModelEffortControlsState();
}

class _ModelEffortControlsState extends State<ModelEffortControls> {
  bool _refreshingModels = false;
  String _autoFetchedSignature = '';

  @override
  void initState() {
    super.initState();
    _maybeAutoFetchModels();
  }

  @override
  void didUpdateWidget(covariant ModelEffortControls oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.settings.primaryModel != widget.settings.primaryModel) {
      _maybeAutoFetchModels();
    }
  }

  void _maybeAutoFetchModels() {
    final p = widget.settings.primaryModel;
    final url = p.baseUrl.trim();
    final key = p.apiKey.trim();
    if (url.isEmpty || key.isEmpty || p.availableModels.isNotEmpty) {
      return;
    }
    final sig = '$url|$key';
    if (sig == _autoFetchedSignature) return;
    _autoFetchedSignature = sig;
    unawaited(_refreshAvailableModels(silent: true));
  }

  void _applyPrimaryUpdate({
    String? model,
    String? reasoningEffort,
    bool updateEffort = false,
    List<String>? availableModels,
  }) {
    final next = copySettingsWithPrimaryModel(
      widget.settings,
      model: model,
      reasoningEffort: reasoningEffort,
      updateEffort: updateEffort,
      availableModels: availableModels,
    );
    widget.onSettingsUpdated(next);
    unawaited(
      widget.gateway
          .storageSaveSettings(appDataDir: widget.appDataDir, settings: next)
          .catchError((_) {}),
    );
  }

  Future<void> _refreshAvailableModels({bool silent = false}) async {
    final url = widget.settings.primaryModel.baseUrl.trim();
    final key = widget.settings.primaryModel.apiKey.trim();
    if (url.isEmpty || _refreshingModels) return;
    setState(() => _refreshingModels = true);
    try {
      final models = await widget.gateway.llmListModels(
        endpointUrl: url,
        apiKey: key,
      );
      if (!mounted) return;
      setState(() => _refreshingModels = false);
      _applyPrimaryUpdate(availableModels: models);
    } catch (err) {
      if (!mounted) return;
      setState(() => _refreshingModels = false);
      if (!silent) {
        final l10n = AppLocalizations.of(context)!;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(l10n.settingsModelsFetchFailed(err.toString())),
          ),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final prefix = widget.keyPrefix;
    final p = widget.settings.primaryModel;
    final currentModel = p.model.trim();
    final canRefresh = p.baseUrl.trim().isNotEmpty;
    final modelIds = <String>[
      if (currentModel.isNotEmpty && !p.availableModels.contains(currentModel))
        currentModel,
      ...p.availableModels,
    ];

    final modelOptions = <YggDropdownOption<String>>[
      if (modelIds.isEmpty)
        YggDropdownOption<String>(
          value: '',
          label: l10n.agentModelUnset,
          itemKey: Key('$prefix-model-opt-unset'),
        )
      else
        for (final id in modelIds)
          YggDropdownOption<String>(
            value: id,
            label: id,
            itemKey: Key('$prefix-model-opt-$id'),
          ),
      if (canRefresh)
        YggDropdownOption<String>(
          value: '__refresh__',
          label: l10n.agentModelRefreshAction,
          icon: YggIcons.refresh,
          itemKey: Key('$prefix-model-opt-refresh'),
        ),
    ];

    final effortValue = normalizeReasoningEffort(p.reasoningEffort) ?? '';

    Widget buildRow(double effectiveModelMaxWidth) {
      return Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          YggCompactDropdown<String>(
            key: Key('$prefix-model-dropdown'),
            ghost: widget.ghost,
            value: currentModel.isNotEmpty
                ? currentModel
                : (modelIds.isNotEmpty ? modelIds.first : ''),
            tooltip: l10n.agentModelDropdownTooltip,
            maxWidth: effectiveModelMaxWidth,
            height: widget.height,
            options: modelOptions,
            onSelected: (String value) {
              if (value == '__refresh__') {
                unawaited(_refreshAvailableModels(silent: false));
                return;
              }
              if (value.isEmpty) {
                widget.onOpenSettings();
                return;
              }
              _applyPrimaryUpdate(model: value);
            },
          ),
          const SizedBox(width: 2),
          YggCompactDropdown<String>(
            key: Key('$prefix-effort-dropdown'),
            ghost: widget.ghost,
            value: effortValue,
            tooltip: l10n.agentEffortDropdownTooltip,
            maxWidth: widget.effortMaxWidth,
            height: widget.height,
            options: <YggDropdownOption<String>>[
              YggDropdownOption<String>(
                value: '',
                label: l10n.reasoningEffortDefault,
                itemKey: Key('$prefix-effort-opt-default'),
              ),
              YggDropdownOption<String>(
                value: 'low',
                label: l10n.reasoningEffortLow,
                itemKey: Key('$prefix-effort-opt-low'),
              ),
              YggDropdownOption<String>(
                value: 'medium',
                label: l10n.reasoningEffortMedium,
                itemKey: Key('$prefix-effort-opt-medium'),
              ),
              YggDropdownOption<String>(
                value: 'high',
                label: l10n.reasoningEffortHigh,
                itemKey: Key('$prefix-effort-opt-high'),
              ),
            ],
            onSelected: (String value) {
              _applyPrimaryUpdate(
                reasoningEffort: value.isEmpty ? null : value,
                updateEffort: true,
              );
            },
          ),
          if (_refreshingModels) ...<Widget>[
            const SizedBox(width: 6),
            SizedBox(
              width: 12,
              height: 12,
              child: CircularProgressIndicator(
                strokeWidth: 1.6,
                color: tokens.inkSecondary,
              ),
            ),
          ],
        ],
      );
    }

    return LayoutBuilder(
      builder: (BuildContext ctx, BoxConstraints constraints) {
        if (!constraints.hasBoundedWidth) {
          return buildRow(widget.modelMaxWidth);
        }
        final reserved =
            widget.effortMaxWidth + 4 + (_refreshingModels ? 18 : 0);
        final available = (constraints.maxWidth - reserved).clamp(
          64.0,
          widget.modelMaxWidth,
        );
        return buildRow(available);
      },
    );
  }
}
