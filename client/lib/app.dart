import 'dart:io';

import 'package:flutter/material.dart';

import 'bridge/ygg_bridge.dart';
import 'features/ide/ide_welcome_page.dart';
import 'features/library/library_page.dart';
import 'l10n/app_localizations.dart';
import 'theme/ygg_theme.dart';
import 'theme/ygg_tokens.dart';

/// 平台分流铁律：按操作系统区分桌面 IDE 与移动端书架，绝不因窗口窄而隐藏桌面 IDE。
bool isDesktopPlatform({bool? forceDesktopShell}) {
  if (forceDesktopShell != null) return forceDesktopShell;
  return Platform.isMacOS || Platform.isLinux || Platform.isWindows;
}

AppSettings defaultAppSettings() => const AppSettings(
  themeMode: 'light',
  fontSize: 16.0,
  lineHeight: 1.75,
  primaryModel: ModelProfile(
    baseUrl: '',
    apiKey: '',
    model: '',
    temperature: 0.8,
    maxTokens: 2048,
    reasoningEffort: null,
    availableModels: <String>[],
  ),
  separateBookkeeper: false,
  bookkeeperModel: ModelProfile(
    baseUrl: '',
    apiKey: '',
    model: '',
    temperature: 0.0,
    maxTokens: 1536,
    reasoningEffort: null,
    availableModels: <String>[],
  ),
  bookkeeperResponseMode: 'prompt_json',
  recentLocalProjects: <RecentLocalProject>[],
);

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
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final ThemeMode? initialThemeMode;
  final AppSettings? initialSettings;
  final List<WorldMeta>? initialWorlds;
  final Widget? homeOverride;
  final bool? forceDesktopShell;

  @override
  State<YggdrasillApp> createState() => _YggdrasillAppState();
}

class _YggdrasillAppState extends State<YggdrasillApp> {
  late AppSettings _settings;
  late ThemeMode _themeMode;

  @override
  void initState() {
    super.initState();
    _settings = widget.initialSettings ?? defaultAppSettings();
    _themeMode =
        widget.initialThemeMode ?? _parseThemeMode(_settings.themeMode);
    if (widget.initialSettings == null) {
      _loadPersistedSettings();
    }
  }

  @override
  void didUpdateWidget(covariant YggdrasillApp oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.initialSettings != null &&
        widget.initialSettings != oldWidget.initialSettings) {
      _settings = widget.initialSettings!;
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
    try {
      final loaded = await widget.gateway.storageLoadSettings(
        widget.appDataDir,
      );
      if (!mounted) return;
      setState(() {
        _settings = loaded;
        if (widget.initialThemeMode == null) {
          _themeMode = _parseThemeMode(loaded.themeMode);
        }
      });
    } catch (_) {
      // 首次启动未存在 settings.json 时沿用默认值
    }
  }

  void _onSettingsUpdated(AppSettings next) {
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
      fontSize: _settings.fontSize,
      lineHeight: _settings.lineHeight,
      primaryModel: _settings.primaryModel,
      separateBookkeeper: _settings.separateBookkeeper,
      bookkeeperModel: _settings.bookkeeperModel,
      bookkeeperResponseMode: _settings.bookkeeperResponseMode,
      recentLocalProjects: _settings.recentLocalProjects,
    );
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
    final reading = YggReadingTypography(
      baseFontSize: _settings.fontSize,
      lineHeight: _settings.lineHeight,
    );

    return MaterialApp(
      debugShowCheckedModeBanner: false,
      onGenerateTitle: (BuildContext ctx) => AppLocalizations.of(ctx)!.appTitle,
      theme: YggTheme.light(reading: reading),
      darkTheme: YggTheme.dark(reading: reading),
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
                )
              : LibraryPage(
                  gateway: widget.gateway,
                  appDataDir: widget.appDataDir,
                  settings: _settings,
                  onSettingsUpdated: _onSettingsUpdated,
                  themeMode: _themeMode,
                  onToggleTheme: _toggleTheme,
                  initialWorlds: widget.initialWorlds,
                )),
    );
  }
}
