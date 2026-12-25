import 'dart:async';

import 'package:flutter/material.dart';
import 'package:xterm/xterm.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../theme/ygg_controls.dart';
import '../../theme/ygg_icons.dart';
import '../../theme/ygg_tokens.dart';

enum IdeTerminalDockLocation { bottom, right }

/// 素白 / 暖纸双预设 `xterm.dart` 终端色板（低饱和收敛 ANSI 16 色）。
TerminalTheme yggEditorialTerminalTheme(
  Brightness brightness, {
  YggThemePreset preset = YggThemePreset.paper,
}) {
  if (preset == YggThemePreset.gallery) {
    if (brightness == Brightness.dark) {
      return TerminalTheme(
        cursor: YggThemeTokens.galleryDark.inkPrimary,
        selection: YggThemeTokens.galleryDark.inkPrimary.withValues(alpha: 0.22),
        foreground: YggThemeTokens.galleryDark.inkPrimary,
        background: YggThemeTokens.galleryDark.terminalBackground,
        black: const Color(0xFF39424E),
        red: const Color(0xFFDE7670),
        green: const Color(0xFF76A989),
        yellow: const Color(0xFFCFA05E),
        blue: const Color(0xFF8AB0CC),
        magenta: const Color(0xFFB398BE),
        cyan: const Color(0xFF79AEAA),
        white: const Color(0xFFD5DCE4),
        brightBlack: const Color(0xFF6E7681),
        brightRed: const Color(0xFFE9938E),
        brightGreen: const Color(0xFF93BE9F),
        brightYellow: const Color(0xFFDFB87E),
        brightBlue: const Color(0xFFA5C5DC),
        brightMagenta: const Color(0xFFC8B2D1),
        brightCyan: const Color(0xFF96C4C0),
        brightWhite: const Color(0xFFE6EDF3),
        searchHitBackground: const Color(0x558AB0CC),
        searchHitBackgroundCurrent: const Color(0x998AB0CC),
        searchHitForeground: YggThemeTokens.galleryDark.terminalBackground,
      );
    }
    return TerminalTheme(
      cursor: YggThemeTokens.galleryLight.inkPrimary,
      selection: YggThemeTokens.galleryLight.inkPrimary.withValues(alpha: 0.16),
      foreground: YggThemeTokens.galleryLight.inkPrimary,
      background: YggThemeTokens.galleryLight.terminalBackground,
      black: const Color(0xFF1F2328),
      red: const Color(0xFFA13A34),
      green: const Color(0xFF2F6A4F),
      yellow: const Color(0xFF945D20),
      blue: const Color(0xFF2B506E),
      magenta: const Color(0xFF6C4F77),
      cyan: const Color(0xFF386360),
      white: const Color(0xFFE4E3DE),
      brightBlack: const Color(0xFF65645E),
      brightRed: const Color(0xFFB84E48),
      brightGreen: const Color(0xFF438164),
      brightYellow: const Color(0xFFAA7030),
      brightBlue: const Color(0xFF3F6888),
      brightMagenta: const Color(0xFF83668E),
      brightCyan: const Color(0xFF4B7A77),
      brightWhite: YggThemeTokens.galleryLight.terminalBackground,
      searchHitBackground: const Color(0x442B506E),
      searchHitBackgroundCurrent: const Color(0x882B506E),
      searchHitForeground: YggThemeTokens.galleryLight.inkPrimary,
    );
  }
  if (brightness == Brightness.dark) {
    return const TerminalTheme(
      cursor: Color(0xFFEDEAE2),
      selection: Color(0x38EDEAE2),
      foreground: Color(0xFFEDEAE2),
      background: Color(0xFF171614),
      black: Color(0xFF4A4640),
      red: Color(0xFFD97A73),
      green: Color(0xFF8C9E84),
      yellow: Color(0xFFC99D72),
      blue: Color(0xFF8CA8BC),
      magenta: Color(0xFFB596A8),
      cyan: Color(0xFF829E9D),
      white: Color(0xFFE2DDD3),
      brightBlack: Color(0xFF9A948B),
      brightRed: Color(0xFFE5928B),
      brightGreen: Color(0xFFA6B89E),
      brightYellow: Color(0xFFDAB48A),
      brightBlue: Color(0xFFA6C0D2),
      brightMagenta: Color(0xFFC9AFC0),
      brightCyan: Color(0xFF9CB6B5),
      brightWhite: Color(0xFFF7F4EE),
      searchHitBackground: Color(0x55C99D72),
      searchHitBackgroundCurrent: Color(0x99C99D72),
      searchHitForeground: Color(0xFF171614),
    );
  }
  return const TerminalTheme(
    cursor: Color(0xFF22201D),
    selection: Color(0x2822201D),
    foreground: Color(0xFF22201D),
    background: Color(0xFFFAF7F0),
    black: Color(0xFF2D2A26),
    red: Color(0xFF9E3E37),
    green: Color(0xFF566E59),
    yellow: Color(0xFF8E5C38),
    blue: Color(0xFF476278),
    magenta: Color(0xFF785769),
    cyan: Color(0xFF4B6B6B),
    white: Color(0xFFE7E1D5),
    brightBlack: Color(0xFF757068),
    brightRed: Color(0xFFB8524A),
    brightGreen: Color(0xFF6B846E),
    brightYellow: Color(0xFFA36E46),
    brightBlue: Color(0xFF5C7991),
    brightMagenta: Color(0xFF8F6B7E),
    brightCyan: Color(0xFF5E8080),
    brightWhite: Color(0xFFFAF7F0),
    searchHitBackground: Color(0x448E5C38),
    searchHitBackgroundCurrent: Color(0x888E5C38),
    searchHitForeground: Color(0xFF22201D),
  );
}

/// 顶层保活的单个 PTY 终端会话对象：由 `IdeShellPage` 持有，跨底区 ⇄ 右区迁移绝不销毁或重连。
class IdeTerminalSession {
  IdeTerminalSession({
    required this.id,
    required this.index,
    required this.cwd,
    required this.gateway,
    required this.onStateChanged,
  }) : terminal = Terminal(maxLines: 10000),
       controller = TerminalController(),
       focusNode = FocusNode() {
    terminal.onOutput = (String data) {
      if (_disposed) return;
      gateway.terminalWrite(sessionId: id, data: data).catchError((_) {});
    };
    terminal.onResize = (int w, int h, int pw, int ph) {
      if (_disposed || !_started) return;
      gateway
          .terminalResize(sessionId: id, cols: w, rows: h)
          .catchError((_) {});
    };
  }

  final String id;
  final int index;
  final String cwd;
  final YggEngineGateway gateway;
  final VoidCallback onStateChanged;

  final Terminal terminal;
  final TerminalController controller;
  final FocusNode focusNode;

  StreamSubscription<TerminalOutputEvent>? _sub;
  bool _started = false;
  bool _disposed = false;
  bool isRunning = false;
  int? exitCode;

  Future<void> start({int cols = 100, int rows = 28}) async {
    if (_started || _disposed) return;
    _started = true;
    isRunning = true;
    onStateChanged();

    final stream = gateway.terminalSpawn(
      sessionId: id,
      cwd: cwd,
      cols: cols,
      rows: rows,
    );
    _sub = stream.listen(
      (TerminalOutputEvent ev) {
        if (_disposed) return;
        switch (ev.kind) {
          case TerminalOutputEventKind.output:
            if (ev.data.isNotEmpty) {
              terminal.write(ev.data);
            }
            break;
          case TerminalOutputEventKind.exited:
            isRunning = false;
            exitCode = ev.exitCode ?? 0;
            onStateChanged();
            break;
          case TerminalOutputEventKind.error:
            if (ev.data.isNotEmpty) {
              terminal.write('\r\n${ev.data}\r\n');
            }
            break;
        }
      },
      onError: (Object err) {
        if (_disposed) return;
        isRunning = false;
        terminal.write('\r\n$err\r\n');
        onStateChanged();
      },
      onDone: () {
        if (_disposed) return;
        if (isRunning) {
          isRunning = false;
          onStateChanged();
        }
      },
    );
  }

  Future<void> sendText(String text) async {
    if (_disposed) return;
    await gateway.terminalWrite(sessionId: id, data: text);
  }

  Future<void> close() async {
    if (_disposed) return;
    _disposed = true;
    isRunning = false;
    try {
      await gateway.terminalKill(sessionId: id);
    } catch (_) {
      // 忽略已退出会话的清理异常
    }
    await _sub?.cancel();
    _sub = null;
    controller.dispose();
    focusNode.dispose();
  }
}

/// 内置多终端停靠组件：支持多标签创建、切换与关闭（嵌入底栏时隐去独立第二层顶栏，与底栏合为单层）。
class IdeTerminalDock extends StatelessWidget {
  const IdeTerminalDock({
    super.key,
    required this.sessions,
    required this.activeSessionId,
    required this.onSelectSession,
    required this.onCreateSession,
    required this.onCloseSession,
    this.dockLocation = IdeTerminalDockLocation.bottom,
    this.onToggleDockLocation,
    this.onCollapse,
    this.embeddedInBottomPanel = false,
  });

  final List<IdeTerminalSession> sessions;
  final String? activeSessionId;
  final IdeTerminalDockLocation dockLocation;
  final ValueChanged<String> onSelectSession;
  final VoidCallback onCreateSession;
  final ValueChanged<String> onCloseSession;
  final VoidCallback? onToggleDockLocation;
  final VoidCallback? onCollapse;
  final bool embeddedInBottomPanel;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final brightness = Theme.of(context).brightness;
    final termTheme = yggEditorialTerminalTheme(
      brightness,
      preset: tokens.preset,
    );

    final active = sessions
            .where((s) => s.id == activeSessionId)
            .firstOrNull ??
        (sessions.isNotEmpty ? sessions.first : null);

    return Container(
      key: Key(
        dockLocation == IdeTerminalDockLocation.right
            ? 'ide-terminal-dock-right'
            : 'ide-terminal-dock-bottom',
      ),
      color: termTheme.background,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          if (!embeddedInBottomPanel)
            // 独立使用时的终端会话标签与停靠控制栏（嵌入底部面板时由 IdeBottomPanel 单层顶栏统一承载）
            Container(
              key: const Key('ide-terminal-standalone-header'),
              height: 32,
              padding: const EdgeInsets.symmetric(horizontal: 8),
              decoration: BoxDecoration(
                color: tokens.surfaceElevated,
                border: Border(bottom: BorderSide(color: tokens.borderSubtle)),
              ),
              child: Row(
                children: <Widget>[
                  Expanded(
                    child: ListView(
                      scrollDirection: Axis.horizontal,
                      children: <Widget>[
                        for (final s in sessions)
                          IdeTerminalTabChip(
                            session: s,
                            selected: active?.id == s.id,
                            label: l10n.ideTerminalSessionTitle(s.index),
                            closeTooltip: l10n.ideTerminalClose,
                            onSelect: () => onSelectSession(s.id),
                            onClose: () => onCloseSession(s.id),
                          ),
                      ],
                    ),
                  ),
                  YggChromeIconButton(
                    key: const Key('ide-terminal-new-btn'),
                    tooltip: l10n.ideTerminalNew,
                    size: 26,
                    iconSize: 14.5,
                    onPressed: onCreateSession,
                    icon: YggIcons.plus,
                  ),
                  if (onToggleDockLocation != null)
                    YggChromeIconButton(
                      key: const Key('ide-terminal-toggle-dock-btn'),
                      tooltip: dockLocation == IdeTerminalDockLocation.bottom
                          ? l10n.ideTerminalDockToRight
                          : l10n.ideTerminalDockToBottom,
                      size: 26,
                      iconSize: 14.5,
                      onPressed: onToggleDockLocation,
                      icon: dockLocation == IdeTerminalDockLocation.bottom
                          ? YggIcons.panelRight
                          : YggIcons.panelBottom,
                    ),
                  if (onCollapse != null)
                    YggChromeIconButton(
                      key: const Key('ide-terminal-collapse-btn'),
                      tooltip: l10n.wbToggleBottomPanel,
                      size: 26,
                      iconSize: 14.5,
                      onPressed: onCollapse,
                      icon: YggIcons.close,
                    ),
                ],
              ),
            ),
          // 终端渲染画布
          Expanded(
            child: active == null
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(20),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: <Widget>[
                          Text(
                            l10n.ideTerminalEmpty,
                            textAlign: TextAlign.center,
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(color: tokens.inkSecondary),
                          ),
                          const SizedBox(height: 10),
                          OutlinedButton.icon(
                            key: const Key('ide-terminal-empty-spawn-btn'),
                            onPressed: onCreateSession,
                            icon: const Icon(YggIcons.terminal, size: 15),
                            label: Text(l10n.ideTerminalNew),
                          ),
                        ],
                      ),
                    ),
                  )
                : Padding(
                    padding: const EdgeInsets.fromLTRB(8, 6, 8, 6),
                    child: TerminalView(
                      active.terminal,
                      key: GlobalObjectKey(active.terminal),
                      controller: active.controller,
                      focusNode: active.focusNode,
                      theme: termTheme,
                      autofocus: false,
                      alwaysShowCursor: true,
                      textStyle: TerminalStyle(
                        fontFamily: yggMonoFontFamily(
                          platform: Theme.of(context).platform,
                        ),
                        fontFamilyFallback: yggMonoFontFallback(
                          platform: Theme.of(context).platform,
                        ),
                        fontSize: 12.5,
                        height: 1.35,
                      ),
                    ),
                  ),
          ),
        ],
      ),
    );
  }
}

/// 终端会话标签芯片（供 `IdeBottomPanel` 单层顶栏与独立 `IdeTerminalDock` 共享复用）。
class IdeTerminalTabChip extends StatelessWidget {
  const IdeTerminalTabChip({
    super.key,
    required this.session,
    required this.selected,
    required this.label,
    required this.closeTooltip,
    required this.onSelect,
    required this.onClose,
  });

  final IdeTerminalSession session;
  final bool selected;
  final String label;
  final String closeTooltip;
  final VoidCallback onSelect;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    final tokens = context.yggTokens;
    return Padding(
      padding: const EdgeInsets.only(right: 4, top: 3, bottom: 3),
      child: InkWell(
        key: Key('ide-terminal-tab-${session.id}'),
        borderRadius: BorderRadius.circular(YggRadii.sm),
        onTap: onSelect,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
          decoration: BoxDecoration(
            color: selected ? tokens.surface : Colors.transparent,
            borderRadius: BorderRadius.circular(YggRadii.sm),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Container(
                width: 6,
                height: 6,
                decoration: BoxDecoration(
                  color: session.isRunning
                      ? tokens.accentPrimary
                      : tokens.inkTertiary,
                  shape: BoxShape.circle,
                ),
              ),
              const SizedBox(width: 6),
              Text(
                label,
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: selected ? tokens.inkPrimary : tokens.inkSecondary,
                  fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                ),
              ),
              const SizedBox(width: 4),
              InkWell(
                key: Key('ide-terminal-close-${session.id}'),
                onTap: onClose,
                child: Tooltip(
                  message: closeTooltip,
                  child: Icon(
                    YggIcons.close,
                    size: 12,
                    color: tokens.inkTertiary,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
