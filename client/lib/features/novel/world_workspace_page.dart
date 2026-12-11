import 'package:flutter/material.dart';

import '../../app.dart';
import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../models/novel_models.dart';
import '../../models/play_models.dart';
import '../../theme/ygg_tokens.dart';
import '../agent/agent_assistant_panel.dart';
import '../play/play_page.dart';
import '../settings/settings_page.dart';
import 'novel_page.dart';

enum WorldWorkspaceMode { play, novel }

/// 移动端「游玩 ⇄ 写作」双态工作区容器：
/// 通过 IndexedStack 保持双态独立状态，顶栏提供统一切换胶囊与内置 AI 助手呼出入口。
class WorldWorkspacePage extends StatefulWidget {
  const WorldWorkspacePage({
    super.key,
    required this.gateway,
    required this.appDataDir,
    required this.worldId,
    required this.settings,
    required this.onSettingsUpdated,
    required this.themeMode,
    required this.onToggleTheme,
    this.initialMode = WorldWorkspaceMode.play,
    this.initialSession,
    this.initialNovelWorkspace,
    this.initialGraph,
  });

  final YggEngineGateway gateway;
  final String appDataDir;
  final String worldId;
  final AppSettings settings;
  final ValueChanged<AppSettings> onSettingsUpdated;
  final ThemeMode themeMode;
  final VoidCallback onToggleTheme;
  final WorldWorkspaceMode initialMode;
  final WorldSessionBundle? initialSession;
  final NovelWorkspaceModel? initialNovelWorkspace;
  final WorldGraphModel? initialGraph;

  @override
  State<WorldWorkspacePage> createState() => _WorldWorkspacePageState();
}

class _WorldWorkspacePageState extends State<WorldWorkspacePage> {
  late WorldWorkspaceMode _mode;
  late AppSettings _settings;
  int _playReloadGeneration = 0;
  int _novelReloadGeneration = 0;

  @override
  void initState() {
    super.initState();
    _mode = widget.initialMode;
    _settings = widget.settings;
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final globalSettings = YggSettingsScope.maybeOf(context);
    if (globalSettings != null) {
      _settings = globalSettings;
    }
  }

  @override
  void didUpdateWidget(covariant WorldWorkspacePage oldWidget) {
    super.didUpdateWidget(oldWidget);
    _settings = widget.settings;
  }

  void _handleSettingsUpdated(AppSettings next) {
    setState(() => _settings = next);
    widget.onSettingsUpdated(next);
  }

  Future<void> _openSettings() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => SettingsPage(
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          initialSettings: _settings,
          onSettingsUpdated: _handleSettingsUpdated,
          themeMode: widget.themeMode,
          onToggleTheme: widget.onToggleTheme,
        ),
      ),
    );
  }

  Future<void> _openMobileAgentAssistant() async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        fullscreenDialog: true,
        builder: (_) => AgentMobileAssistantPage(
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
          settings: _settings,
          onOpenSettings: _openSettings,
          onSettingsUpdated: _handleSettingsUpdated,
          onWorkspaceMutated: () {
            if (!mounted) return;
            setState(() {
              _playReloadGeneration++;
              _novelReloadGeneration++;
            });
          },
        ),
      ),
    );
  }

  void _handleStartPlayFromChapter(NovelStartPlayResultModel result) {
    setState(() {
      _playReloadGeneration++;
      _mode = WorldWorkspaceMode.play;
    });
  }

  void _handleWorldbookMutated() {
    setState(() {
      _playReloadGeneration++;
    });
  }

  Widget _buildModeSwitcher(BuildContext context) {
    return WorldModeSwitcherPill(
      mode: _mode,
      onChanged: (WorldWorkspaceMode next) {
        if (next != _mode) setState(() => _mode = next);
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final switcher = _buildModeSwitcher(context);
    return IndexedStack(
      index: _mode == WorldWorkspaceMode.play ? 0 : 1,
      children: <Widget>[
        PlayPage(
          key: ValueKey<String>(
            'mobile-play-${widget.worldId}-$_playReloadGeneration',
          ),
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
          settings: _settings,
          onSettingsUpdated: _handleSettingsUpdated,
          themeMode: widget.themeMode,
          onToggleTheme: widget.onToggleTheme,
          modeSwitcher: switcher,
          initialSession: _playReloadGeneration == 0
              ? widget.initialSession
              : null,
          onOpenAgentAssistant: _openMobileAgentAssistant,
        ),
        NovelPage(
          key: ValueKey<String>(
            'mobile-novel-${widget.worldId}-$_novelReloadGeneration',
          ),
          gateway: widget.gateway,
          appDataDir: widget.appDataDir,
          worldId: widget.worldId,
          settings: _settings,
          onSettingsUpdated: _handleSettingsUpdated,
          themeMode: widget.themeMode,
          onToggleTheme: widget.onToggleTheme,
          modeSwitcher: switcher,
          initialWorkspace: _novelReloadGeneration == 0
              ? widget.initialNovelWorkspace
              : null,
          initialGraph: _novelReloadGeneration == 0
              ? widget.initialGraph
              : null,
          onOpenAgentAssistant: _openMobileAgentAssistant,
          onStartPlayFromChapter: _handleStartPlayFromChapter,
          onWorldbookMutated: _handleWorldbookMutated,
        ),
      ],
    );
  }
}

/// 精致紧凑的顶栏双态切换胶囊（「游玩 / 写作」），适配 412px 窄屏不挤压标题。
class WorldModeSwitcherPill extends StatelessWidget {
  const WorldModeSwitcherPill({
    super.key,
    required this.mode,
    required this.onChanged,
  });

  final WorldWorkspaceMode mode;
  final ValueChanged<WorldWorkspaceMode> onChanged;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;

    return Container(
      key: const Key('world-mode-switcher'),
      padding: const EdgeInsets.all(2),
      decoration: BoxDecoration(
        color: tokens.surfaceSubtle,
        borderRadius: BorderRadius.circular(YggRadii.pill),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          _ModeChip(
            chipKey: const Key('world-mode-play-tab'),
            label: l10n.worldModePlay,
            selected: mode == WorldWorkspaceMode.play,
            onTap: () => onChanged(WorldWorkspaceMode.play),
          ),
          _ModeChip(
            chipKey: const Key('world-mode-novel-tab'),
            label: l10n.worldModeNovel,
            selected: mode == WorldWorkspaceMode.novel,
            onTap: () => onChanged(WorldWorkspaceMode.novel),
          ),
        ],
      ),
    );
  }
}

class _ModeChip extends StatelessWidget {
  const _ModeChip({
    required this.chipKey,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final Key chipKey;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      child: GestureDetector(
        key: chipKey,
        behavior: HitTestBehavior.opaque,
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 160),
          curve: Curves.easeOut,
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
          decoration: BoxDecoration(
            color: selected ? tokens.accentPrimary : Colors.transparent,
            borderRadius: BorderRadius.circular(YggRadii.pill),
          ),
          child: Text(
            label,
            maxLines: 1,
            softWrap: false,
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
              fontSize: 11.5,
              fontWeight: FontWeight.w600,
              color: selected
                  ? Theme.of(context).colorScheme.onPrimary
                  : tokens.inkSecondary,
            ),
          ),
        ),
      ),
    );
  }
}
