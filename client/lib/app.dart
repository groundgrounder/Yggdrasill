import 'package:flutter/material.dart';

import 'bridge/ygg_bridge.dart';
import 'features/bootstrap/bootstrap_page.dart';
import 'l10n/app_localizations.dart';
import 'theme/ygg_theme.dart';

/// Yggdrasill v1.0.0 全平台客户端根组件。
class YggdrasillApp extends StatefulWidget {
  const YggdrasillApp({
    super.key,
    required this.gateway,
    this.initialThemeMode = ThemeMode.light,
    this.autoLoadEngine = true,
  });

  final YggEngineGateway gateway;
  final ThemeMode initialThemeMode;
  final bool autoLoadEngine;

  @override
  State<YggdrasillApp> createState() => _YggdrasillAppState();
}

class _YggdrasillAppState extends State<YggdrasillApp> {
  late ThemeMode _themeMode;

  @override
  void initState() {
    super.initState();
    _themeMode = widget.initialThemeMode;
  }

  void _toggleTheme() {
    setState(() {
      _themeMode = _themeMode == ThemeMode.dark
          ? ThemeMode.light
          : ThemeMode.dark;
    });
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      debugShowCheckedModeBanner: false,
      onGenerateTitle: (BuildContext ctx) => AppLocalizations.of(ctx)!.appTitle,
      theme: YggTheme.light(),
      darkTheme: YggTheme.dark(),
      themeMode: _themeMode,
      locale: const Locale('zh'),
      localizationsDelegates: AppLocalizations.localizationsDelegates,
      supportedLocales: AppLocalizations.supportedLocales,
      home: BootstrapPage(
        gateway: widget.gateway,
        themeMode: _themeMode,
        onToggleTheme: _toggleTheme,
        autoLoadEngine: widget.autoLoadEngine,
      ),
    );
  }
}
