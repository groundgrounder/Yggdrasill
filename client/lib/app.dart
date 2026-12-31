import 'dart:async';
import 'dart:io';
import 'dart:ui';

import 'package:flutter/material.dart';

import 'bridge/ygg_bridge.dart';
import 'features/ide/ide_welcome_page.dart';
import 'features/library/library_page.dart';
import 'features/settings/webdav_controller.dart';
import 'l10n/app_localizations.dart';
import 'theme/ygg_theme.dart';
import 'theme/ygg_tokens.dart';
import 'utils/onboarding_store.dart';
import 'utils/ui_locale_store.dart';

/// 平台分流铁律：按操作系统区分桌面 IDE 与移动端书架，绝不因窗口窄而隐藏桌面 IDE。
bool isDesktopPlatform({bool? forceDesktopShell}) {
  if (forceDesktopShell != null) return forceDesktopShell;
  return Platform.isMacOS || Platform.isLinux || Platform.isWindows;
}

AppSettings defaultAppSettings() => const AppSettings(
  themeMode: 'light',
  themePreset: 'gallery',
  fontSize: 16.0,
  lineHeight: 1.75,
  primaryModel: ModelProfile(
    baseUrl: '',
    apiKey: '',
    model: '',
    temperature: 0.8,
    maxTokens: null,
    reasoningEffort: null,
    availableModels: <String>[],
  ),
  separateBookkeeper: false,
  bookkeeperModel: ModelProfile(
    baseUrl: '',
    apiKey: '',
    model: '',
    temperature: 0.0,
    maxTokens: null,
    reasoningEffort: null,
    availableModels: <String>[],
  ),
  bookkeeperResponseMode: 'prompt_json',
  recentLocalProjects: <RecentLocalProject>[],
  allowEditBuiltinSkills: false,
);

/// 向所有子树路由实时广播最新全局 `AppSettings`，避免推入子路由后仍持有过期设置快照。
class YggSettingsScope extends InheritedNotifier<ValueNotifier<AppSettings>> {
  const YggSettingsScope({
    super.key,
    required ValueNotifier<AppSettings> notifier,
    required super.child,
  }) : super(notifier: notifier);

  static AppSettings? maybeOf(BuildContext context) =>
      context
          .dependOnInheritedWidgetOfExactType<YggSettingsScope>()
          ?.notifier
          ?.value;
}

/// Exposes the active UI language mode (`'system' | 'en' | 'zh'`) and a setter
/// that updates in-memory state, persists to [UiLocaleStore], and rebuilds [YggdrasillApp].
class YggUiLocaleScope extends InheritedNotifier<ValueNotifier<String>> {
  const YggUiLocaleScope({
    super.key,
    required ValueNotifier<String> notifier,
    required this.setLocaleMode,
    required super.child,
  }) : super(notifier: notifier);

  final ValueChanged<String> setLocaleMode;

  String get localeMode => notifier!.value;

  static YggUiLocaleScope? maybeOf(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<YggUiLocaleScope>();
}

/// Yggdrasill v1.0.0 全平台客户端根组件：
/// - 桌面 OS（macOS / Linux / Windows）直入桌面 IDE 欢迎页；
/// - 移动 OS（Android / iOS）保持极简「世界书架 → 游玩 ⇄ 写作」双态。
class YggdrasillApp extends StatefulWidget {
  const YggdrasillApp({
    super.key,
    required this.gateway,
    required this.appDataDir,
    this.initialThemeMode,
    this.initialLocale,
    this.initialSettings,
    this.initialWorlds,
    this.homeOverride,
    this.forceDesktopShell,
    this.forceShowOnboarding = false,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  @visibleForTesting
  final ThemeMode? initialThemeMode;
  @visibleForTesting
  final Locale? initialLocale;
  @visibleForTesting
  final AppSettings? initialSettings;
  @visibleForTesting
  final List<WorldMeta>? initialWorlds;
  @visibleForTesting
  final Widget? homeOverride;
  @visibleForTesting
  final bool? forceDesktopShell;
  @visibleForTesting
  final bool forceShowOnboarding;

  @override
  State<YggdrasillApp> createState() => _YggdrasillAppState();
}

class _YggdrasillAppState extends State<YggdrasillApp>
    with WidgetsBindingObserver {
  late AppSettings _settings;
  late final ValueNotifier<AppSettings> _settingsNotifier;
  late ThemeMode _themeMode;
  late String _localeMode;
  late final ValueNotifier<String> _localeModeNotifier;
  Locale? _systemLocale;
  WebDavController? _webDav;
  Future<void>? _initialSettingsLoad;
  bool _shouldAutoShowOnboarding = false;
  bool _onboardingDismissedThisSession = false;

  String _modeFromLocale(Locale locale) =>
      locale.languageCode.toLowerCase() == 'zh'
      ? kYggUiLocaleModeZh
      : kYggUiLocaleModeEn;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _settings = widget.initialSettings ?? defaultAppSettings();
    _settingsNotifier = ValueNotifier<AppSettings>(_settings);
    _themeMode =
        widget.initialThemeMode ?? _parseThemeMode(_settings.themeMode);
    _localeMode = widget.initialLocale != null
        ? _modeFromLocale(widget.initialLocale!)
        : UiLocaleStore.loadModeSync(widget.appDataDir);
    _localeModeNotifier = ValueNotifier<String>(_localeMode);
    _systemLocale = PlatformDispatcher.instance.locale;
    if (widget.homeOverride == null && widget.forceShowOnboarding) {
      _shouldAutoShowOnboarding = true;
    }
    if (widget.initialSettings == null) {
      _initialSettingsLoad = _loadPersistedSettings();
    }
    final gateway = widget.gateway;
    if (gateway is WebDavGateway) {
      _webDav = WebDavController(
        gateway: gateway as WebDavGateway,
        appDataDir: widget.appDataDir,
        reloadSettings: _reloadSyncedSettings,
      );
      unawaited(_webDav!.load());
    }
  }

  @override
  void didChangeLocales(List<Locale>? locales) {
    final nextSystem =
        (locales != null && locales.isNotEmpty)
        ? locales.first
        : PlatformDispatcher.instance.locale;
    if (_systemLocale != nextSystem) {
      _systemLocale = nextSystem;
      if (mounted && _localeMode == kYggUiLocaleModeSystem) {
        setState(() {});
      }
    }
  }

  void _setLocaleMode(String mode) {
    final normalized = normalizeYggUiLocaleMode(mode);
    _localeModeNotifier.value = normalized;
    if (mounted) {
      setState(() {
        _localeMode = normalized;
      });
    }
    unawaited(UiLocaleStore.saveMode(widget.appDataDir, normalized));
  }

  Future<AppSettings> _reloadSyncedSettings() async {
    final loaded = await widget.gateway.storageLoadSettings(widget.appDataDir);
    if (mounted) _onSettingsUpdated(loaded);
    return loaded;
  }

  Future<void> _onWorkspaceReady() async {
    await _initialSettingsLoad;
    if (mounted) await _webDav?.startWhenReady();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _webDav?.dispose();
    _localeModeNotifier.dispose();
    _settingsNotifier.dispose();
    super.dispose();
  }

  @override
  void didUpdateWidget(covariant YggdrasillApp oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.initialSettings != null &&
        widget.initialSettings != oldWidget.initialSettings) {
      _settings = widget.initialSettings!;
      _settingsNotifier.value = _settings;
      if (widget.initialThemeMode == null) {
        _themeMode = _parseThemeMode(_settings.themeMode);
      }
    }
    if (widget.initialThemeMode != null &&
        widget.initialThemeMode != oldWidget.initialThemeMode) {
      _themeMode = widget.initialThemeMode!;
    }
    if (widget.initialLocale != null &&
        widget.initialLocale != oldWidget.initialLocale) {
      _localeMode = _modeFromLocale(widget.initialLocale!);
      _localeModeNotifier.value = _localeMode;
    } else if (widget.initialLocale == null &&
        widget.appDataDir != oldWidget.appDataDir) {
      _localeMode = UiLocaleStore.loadModeSync(widget.appDataDir);
      _localeModeNotifier.value = _localeMode;
    }
  }

  ThemeMode _parseThemeMode(String raw) {
    switch (raw) {
      case 'dark':
        return ThemeMode.dark;
      case 'system':
        return ThemeMode.system;
      default:
        return ThemeMode.light;
    }
  }

  Future<void> _loadPersistedSettings() async {
    AppSettings effective = _settings;
    try {
      final loaded = await widget.gateway.storageLoadSettings(
        widget.appDataDir,
      );
      if (!mounted) return;
      effective = loaded;
      _settingsNotifier.value = loaded;
      setState(() {
        _settings = loaded;
        if (widget.initialThemeMode == null) {
          _themeMode = _parseThemeMode(loaded.themeMode);
        }
      });
    } catch (_) {
      // 首次启动未存在 settings.json 时沿用默认值
    }
    if (!mounted ||
        widget.homeOverride != null ||
        widget.forceShowOnboarding ||
        _onboardingDismissedThisSession) {
      return;
    }
    final isFreshUser =
        effective.primaryModel.apiKey.trim().isEmpty &&
        effective.recentLocalProjects.isEmpty;
    if (!isFreshUser) return;
    final completed = await OnboardingStore.isCompleted(widget.appDataDir);
    if (!mounted || completed || _onboardingDismissedThisSession) return;
    setState(() => _shouldAutoShowOnboarding = true);
  }

  void _handleOnboardingHandled() {
    if (!mounted) return;
    setState(() {
      _shouldAutoShowOnboarding = false;
      _onboardingDismissedThisSession = true;
    });
  }

  void _onSettingsUpdated(AppSettings next) {
    if (!mounted) return;
    _settingsNotifier.value = next;
    setState(() {
      _settings = next;
      _themeMode = _parseThemeMode(next.themeMode);
    });
  }

  void _toggleTheme() {
    final nextMode = _themeMode == ThemeMode.dark
        ? ThemeMode.light
        : ThemeMode.dark;
    final nextSettings = AppSettings(
      themeMode: nextMode == ThemeMode.dark ? 'dark' : 'light',
      themePreset: _settings.themePreset,
      fontSize: _settings.fontSize,
      lineHeight: _settings.lineHeight,
      primaryModel: _settings.primaryModel,
      separateBookkeeper: _settings.separateBookkeeper,
      bookkeeperModel: _settings.bookkeeperModel,
      bookkeeperResponseMode: _settings.bookkeeperResponseMode,
      recentLocalProjects: _settings.recentLocalProjects,
      allowEditBuiltinSkills: _settings.allowEditBuiltinSkills,
    );
    _settingsNotifier.value = nextSettings;
    setState(() {
      _themeMode = nextMode;
      _settings = nextSettings;
    });
    widget.gateway
        .storageSaveSettings(
          appDataDir: widget.appDataDir,
          settings: nextSettings,
        )
        .catchError((_) {});
  }

  @override
  Widget build(BuildContext context) {
    final preset = parseYggThemePreset(_settings.themePreset);
    final reading = YggReadingTypography(
      baseFontSize: _settings.fontSize,
      lineHeight: _settings.lineHeight,
    );

    final effectiveLocale = resolveYggUiLocale(
      mode: _localeMode,
      systemLocale: _systemLocale,
    );

    return MaterialApp(
      debugShowCheckedModeBanner: false,
      builder: (context, child) {
        final controller = _webDav;
        final wrapped = YggUiLocaleScope(
          notifier: _localeModeNotifier,
          setLocaleMode: _setLocaleMode,
          child: YggSettingsScope(
            notifier: _settingsNotifier,
            child: child!,
          ),
        );
        if (controller == null) return wrapped;
        return WebDavScope(controller: controller, child: wrapped);
      },
      onGenerateTitle: (BuildContext ctx) => AppLocalizations.of(ctx)!.appTitle,
      theme: YggTheme.light(preset: preset, reading: reading),
      darkTheme: YggTheme.dark(preset: preset, reading: reading),
      themeMode: _themeMode,
      locale: effectiveLocale,
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      supportedLocales: AppLocalizations.supportedLocales,
      home:
          widget.homeOverride ??
          (isDesktopPlatform(forceDesktopShell: widget.forceDesktopShell)
              ? IdeWelcomePage(
                  gateway: widget.gateway,
                  appDataDir: widget.appDataDir,
                  settings: _settings,
                  onSettingsUpdated: _onSettingsUpdated,
                  themeMode: _themeMode,
                  onToggleTheme: _toggleTheme,
                  initialWorlds: widget.initialWorlds,
                  onWorkspaceReady: _onWorkspaceReady,
                  showOnboardingOnReady: _shouldAutoShowOnboarding,
                  onOnboardingHandled: _handleOnboardingHandled,
                )
              : LibraryPage(
                  gateway: widget.gateway,
                  appDataDir: widget.appDataDir,
                  settings: _settings,
                  onSettingsUpdated: _onSettingsUpdated,
                  themeMode: _themeMode,
                  onToggleTheme: _toggleTheme,
                  initialWorlds: widget.initialWorlds,
                  onWorkspaceReady: _onWorkspaceReady,
                  showOnboardingOnReady: _shouldAutoShowOnboarding,
                  onOnboardingHandled: _handleOnboardingHandled,
                )),
    );
  }
}
