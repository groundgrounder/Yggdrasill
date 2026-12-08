import 'package:flutter/material.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../theme/ygg_brand_mark.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';
import '../../theme/ygg_widgets.dart';
import '../../widgets/desktop_title_bar.dart';
import '../bootstrap/bootstrap_page.dart';

/// 模型连接、双模型分离、阅读外观与引擎诊断设置页。
class SettingsPage extends StatefulWidget {
  const SettingsPage({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.initialSettings,
    required this.onSettingsUpdated,
    required this.themeMode,
    required this.onToggleTheme,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final AppSettings initialSettings;
  final ValueChanged<AppSettings> onSettingsUpdated;
  final ThemeMode themeMode;
  final VoidCallback onToggleTheme;

  @override
  State<SettingsPage> createState() => _SettingsPageState();
}

class _SettingsPageState extends State<SettingsPage> {
  late final TextEditingController _primaryUrlCtrl;
  late final TextEditingController _primaryKeyCtrl;
  late final TextEditingController _primaryModelCtrl;
  late final TextEditingController _tempCtrl;
  late final TextEditingController _maxTokensCtrl;

  late final TextEditingController _keeperUrlCtrl;
  late final TextEditingController _keeperKeyCtrl;
  late final TextEditingController _keeperModelCtrl;

  late String _themeModeValue;
  late double _fontSize;
  late double _lineHeight;
  late bool _separateBookkeeper;
  late String _responseMode;

  bool _obscurePrimaryKey = true;
  bool _obscureKeeperKey = true;
  bool _testingConnection = false;
  bool _saving = false;
  LlmConnectionTestResult? _testResult;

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
      text: (s.primaryModel.maxTokens ?? 2048).toString(),
    );

    _keeperUrlCtrl = TextEditingController(text: s.bookkeeperModel.baseUrl);
    _keeperKeyCtrl = TextEditingController(text: s.bookkeeperModel.apiKey);
    _keeperModelCtrl = TextEditingController(text: s.bookkeeperModel.model);

    _themeModeValue = s.themeMode;
    _fontSize = s.fontSize.clamp(13.0, 22.0);
    _lineHeight = s.lineHeight.clamp(1.45, 2.1);
    _separateBookkeeper = s.separateBookkeeper;
    _responseMode = s.bookkeeperResponseMode;
  }

  @override
  void dispose() {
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

  AppSettings _buildSettings() {
    final temp = double.tryParse(_tempCtrl.text.trim());
    final maxTok = int.tryParse(_maxTokensCtrl.text.trim());
    return AppSettings(
      themeMode: _themeModeValue,
      fontSize: _fontSize,
      lineHeight: _lineHeight,
      primaryModel: ModelProfile(
        baseUrl: _primaryUrlCtrl.text.trim(),
        apiKey: _primaryKeyCtrl.text.trim(),
        model: _primaryModelCtrl.text.trim(),
        temperature: temp,
        maxTokens: maxTok,
      ),
      separateBookkeeper: _separateBookkeeper,
      bookkeeperModel: ModelProfile(
        baseUrl: _keeperUrlCtrl.text.trim(),
        apiKey: _keeperKeyCtrl.text.trim(),
        model: _keeperModelCtrl.text.trim(),
        temperature: 0.0,
        maxTokens: 1536,
      ),
      bookkeeperResponseMode: _responseMode,
      recentLocalProjects: widget.initialSettings.recentLocalProjects,
    );
  }

  Future<void> _saveSettings() async {
    if (_saving) return;
    setState(() => _saving = true);
    final next = _buildSettings();
    try {
      await widget.gateway.storageSaveSettings(
        appDataDir: widget.appDataDir,
        settings: next,
      );
      widget.onSettingsUpdated(next);
      if (!mounted) return;
      final l10n = AppLocalizations.of(context)!;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(l10n.settingsSavedToast)),
      );
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _runConnectionTest() async {
    if (_testingConnection) return;
    setState(() {
      _testingConnection = true;
      _testResult = null;
    });
    final res = await widget.gateway.llmTestConnection(
      endpointUrl: _primaryUrlCtrl.text.trim(),
      apiKey: _primaryKeyCtrl.text.trim(),
      model: _primaryModelCtrl.text.trim(),
    );
    if (!mounted) return;
    setState(() {
      _testingConnection = false;
      _testResult = res;
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    final isMac = Theme.of(context).platform == TargetPlatform.macOS;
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
      appBar: isMac
          ? null
          : AppBar(
              title: Text(l10n.settingsTitle),
              actions: <Widget>[
                Padding(
                  padding: const EdgeInsets.only(right: YggSpacing.md),
                  child: FilledButton(
                    key: const Key('settings-save-button'),
                    onPressed: _saving ? null : _saveSettings,
                    child: Text(l10n.commonSave),
                  ),
                ),
              ],
            ),
      body: isMac
          ? Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                DesktopTitleBar(
                  leading: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      if (Navigator.of(context).canPop()) ...<Widget>[
                        YggChromeIconButton(
                          icon: YggIcons.chevronLeft,
                          tooltip: l10n.commonCancel,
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
                  trailing: FilledButton(
                    key: const Key('settings-save-button'),
                    style: FilledButton.styleFrom(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 5,
                      ),
                      minimumSize: Size.zero,
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                    ),
                    onPressed: _saving ? null : _saveSettings,
                    child: Text(
                      l10n.commonSave,
                      style: const TextStyle(fontSize: 12),
                    ),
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
          TextField(
            key: const Key('settings-primary-url'),
            controller: _primaryUrlCtrl,
            decoration: InputDecoration(
              labelText: l10n.settingsFieldBaseUrl,
              hintText: l10n.settingsFieldBaseUrlHint,
              border: const OutlineInputBorder(),
            ),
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
                  _obscurePrimaryKey
                      ? Icons.visibility_outlined
                      : Icons.visibility_off_outlined,
                  size: 18,
                ),
              ),
            ),
          ),
          const SizedBox(height: YggSpacing.md),
          TextField(
            key: const Key('settings-primary-model'),
            controller: _primaryModelCtrl,
            decoration: InputDecoration(
              labelText: l10n.settingsFieldModel,
              hintText: l10n.settingsFieldModelHint,
              border: const OutlineInputBorder(),
            ),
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
              },
            ),
            if (_separateBookkeeper) ...<Widget>[
              const SizedBox(height: YggSpacing.sm),
              TextField(
                key: const Key('settings-keeper-url'),
                controller: _keeperUrlCtrl,
                decoration: InputDecoration(
                  labelText: l10n.settingsBookkeeperBaseUrl,
                  hintText: l10n.settingsFieldBaseUrlHint,
                  border: const OutlineInputBorder(),
                ),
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
                      _obscureKeeperKey
                          ? Icons.visibility_outlined
                          : Icons.visibility_off_outlined,
                      size: 18,
                    ),
                  ),
                ),
              ),
              const SizedBox(height: YggSpacing.sm + 4),
              TextField(
                key: const Key('settings-keeper-model'),
                controller: _keeperModelCtrl,
                decoration: InputDecoration(
                  labelText: l10n.settingsBookkeeperModel,
                  border: const OutlineInputBorder(),
                ),
              ),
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
                if (value != null) setState(() => _responseMode = value);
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
            Row(
              children: <Widget>[
                Expanded(
                  child: TextField(
                    controller: _tempCtrl,
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    decoration: InputDecoration(
                      labelText: l10n.settingsTemperatureLabel,
                      border: const OutlineInputBorder(),
                    ),
                  ),
                ),
                const SizedBox(width: YggSpacing.md),
                Expanded(
                  child: TextField(
                    controller: _maxTokensCtrl,
                    keyboardType: TextInputType.number,
                    decoration: InputDecoration(
                      labelText: l10n.settingsMaxTokensLabel,
                      border: const OutlineInputBorder(),
                    ),
                  ),
                ),
              ],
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
            l10n.settingsThemeModeLabel,
            style: Theme.of(context).textTheme.labelMedium,
          ),
          const SizedBox(height: YggSpacing.sm),
          YggSegmentedControl<String>(
            value: _themeModeValue,
            onChanged: (String next) {
              setState(() => _themeModeValue = next);
              widget.onSettingsUpdated(_buildSettings());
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
              widget.onSettingsUpdated(_buildSettings());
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
              widget.onSettingsUpdated(_buildSettings());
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
          Text(
            l10n.settingsSectionAbout,
            style: Theme.of(context).textTheme.titleMedium,
          ),
          const SizedBox(height: YggSpacing.md),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              const YggBrandMark(
                key: Key('settings-about-brand-mark'),
                size: 44,
                borderRadius: 11,
              ),
              const SizedBox(width: YggSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: <Widget>[
                    Text(
                      l10n.appTitle,
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    const SizedBox(height: 3),
                    Text(
                      l10n.aboutTagline,
                      style: Theme.of(context).textTheme.labelMedium?.copyWith(
                        color: tokens.inkSecondary,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      l10n.aboutLicenseNotice,
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
