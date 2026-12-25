import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';

import 'bridge/ygg_bridge.dart';
import 'features/ide/ide_welcome_page.dart';
import 'features/library/library_page.dart';
import 'features/settings/webdav_controller.dart';
import 'l10n/app_localizations.dart';
import 'theme/ygg_theme.dart';
import 'theme/ygg_tokens.dart';
import 'utils/onboarding_store.dart';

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

/// Yggdrasill v1.0.0 全平台客户端根组件：
/// - 桌面 OS（macOS / Linux / Windows）直入桌面 IDE 欢迎页；
/// - 移动 OS（Android / iOS）保持极简「世界书架 → 游玩 ⇄ 写作」双态。
class YggdrasillApp extends StatefulWidget {
  const YggdrasillApp({
    super.key,
    required this.gateway,
    required this.appDataDir,
    this.initialThemeMode,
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

class _YggdrasillAppState extends State<YggdrasillApp> {
  late AppSettings _settings;
  late final ValueNotifier<AppSettings> _settingsNotifier;
  late ThemeMode _themeMode;
  WebDavController? _webDav;
  Future<void>? _initialSettingsLoad;
  bool _shouldAutoShowOnboarding = false;
  bool _onboardingDismissedThisSession = false;

  @override
  void initState() {
    super.initState();
    _settings = widget.initialSettings ?? defaultAppSettings();
    _settingsNotifier = ValueNotifier<AppSettings>(_settings);
    _themeMode =
        widget.initialThemeMode ?? _parseThemeMode(_settings.themeMode);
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
    _webDav?.dispose();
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

    return MaterialApp(
      debugShowCheckedModeBanner: false,
      builder: (context, child) {
        final controller = _webDav;
        final wrapped = YggSettingsScope(
          notifier: _settingsNotifier,
          child: child!,
        );
        if (controller == null) return wrapped;
        return WebDavScope(controller: controller, child: wrapped);
      },
      onGenerateTitle: (BuildContext ctx) => AppLocalizations.of(ctx)!.appTitle,
      theme: YggTheme.light(preset: preset, reading: reading),
      darkTheme: YggTheme.dark(preset: preset, reading: reading),
      themeMode: _themeMode,
      locale: const Locale('zh'),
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
