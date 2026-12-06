import 'dart:async';

import 'package:flutter/material.dart';
import 'package:xterm/xterm.dart';

import '../../bridge/ygg_bridge.dart';
import '../../l10n/app_localizations.dart';
import '../../theme/ygg_tokens.dart';

enum IdeTerminalDockLocation { bottom, right }

/// 温润编辑部定制 `xterm.dart` 终端色板（暖纸亮 `#FAF7F0` / 深炭暗 `#171614`）。
TerminalTheme yggEditorialTerminalTheme(Brightness brightness) {
  if (brightness == Brightness.dark) {
    return const TerminalTheme(
      cursor: Color(0xFFDDA85B),
      selection: Color(0x446EB89A),
      foreground: Color(0xFFECE7DE),
      background: Color(0xFF171614),
      black: Color(0xFF4A4640),
      red: Color(0xFFD97A73),
      green: Color(0xFF6EB89A),
      yellow: Color(0xFFDDA85B),
      blue: Color(0xFF8EBAD6),
      magenta: Color(0xFFC79BC4),
      cyan: Color(0xFF72B8AD),
      white: Color(0xFFE2DDD3),
      brightBlack: Color(0xFF9A948B),
      brightRed: Color(0xFFE8948D),
      brightGreen: Color(0xFF8CD0B4),
      brightYellow: Color(0xFFEAC07E),
      brightBlue: Color(0xFFA8CFE6),
      brightMagenta: Color(0xFFDAB5D8),
      brightCyan: Color(0xFF91D1C7),
      brightWhite: Color(0xFFF7F4EE),
      searchHitBackground: Color(0x66DDA85B),
      searchHitBackgroundCurrent: Color(0xAADDA85B),
      searchHitForeground: Color(0xFF171614),
    );
  }
  return const TerminalTheme(
    cursor: Color(0xFF2D5F4A),
    selection: Color(0x332D5F4A),
    foreground: Color(0xFF1E1D1B),
    background: Color(0xFFFAF7F0),
    black: Color(0xFF2D2A26),
    red: Color(0xFFA1423A),
    green: Color(0xFF2D5F4A),
    yellow: Color(0xFFB07B32),
    blue: Color(0xFF3B6784),
    magenta: Color(0xFF7D4E7A),
    cyan: Color(0xFF2F6E65),
    white: Color(0xFFE7E1D5),
    brightBlack: Color(0xFF757068),
    brightRed: Color(0xFFC2574E),
    brightGreen: Color(0xFF3F7D63),
    brightYellow: Color(0xFFC89143),
    brightBlue: Color(0xFF5182A3),
    brightMagenta: Color(0xFF986895),
    brightCyan: Color(0xFF428B80),
    brightWhite: Color(0xFFFAF7F0),
    searchHitBackground: Color(0x55B07B32),
    searchHitBackgroundCurrent: Color(0x99B07B32),
    searchHitForeground: Color(0xFF1E1D1B),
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
    await _sub?.cancel();
    _sub = null;
    try {
      await gateway.terminalKill(sessionId: id);
    } catch (_) {
      // 忽略已退出会话的清理异常
    }
    controller.dispose();
    focusNode.dispose();
  }
}

/// 内置多终端停靠组件：支持多标签创建/切换/关闭，以及底区 ⇄ 右区一键无损迁移停靠。
class IdeTerminalDock extends StatelessWidget {
  const IdeTerminalDock({
    super.key,
    required this.sessions,
    required this.activeSessionId,
    required this.dockLocation,
    required this.onSelectSession,
    required this.onCreateSession,
    required this.onCloseSession,
    required this.onToggleDockLocation,
    this.onCollapse,
  });

  final List<IdeTerminalSession> sessions;
  final String? activeSessionId;
  final IdeTerminalDockLocation dockLocation;
  final ValueChanged<String> onSelectSession;
  final VoidCallback onCreateSession;
  final ValueChanged<String> onCloseSession;
  final VoidCallback onToggleDockLocation;
  final VoidCallback? onCollapse;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context)!;
    final tokens = context.yggTokens;
    final brightness = Theme.of(context).brightness;
    final termTheme = yggEditorialTerminalTheme(brightness);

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
          // 终端会话标签与停靠控制栏
          Container(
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
                        _TerminalTabChip(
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
                IconButton(
                  key: const Key('ide-terminal-new-btn'),
                  tooltip: l10n.ideTerminalNew,
                  padding: EdgeInsets.zero,
                  constraints: const BoxConstraints(
                    minWidth: 26,
                    minHeight: 26,
                  ),
                  iconSize: 15,
                  onPressed: onCreateSession,
                  icon: Icon(Icons.add_rounded, color: tokens.accentForest),
                ),
                IconButton(
                  key: const Key('ide-terminal-toggle-dock-btn'),
                  tooltip: dockLocation == IdeTerminalDockLocation.bottom
                      ? l10n.ideTerminalDockToRight
                      : l10n.ideTerminalDockToBottom,
                  padding: EdgeInsets.zero,
                  constraints: const BoxConstraints(
                    minWidth: 26,
                    minHeight: 26,
                  ),
                  iconSize: 15,
                  onPressed: onToggleDockLocation,
                  icon: Icon(
                    dockLocation == IdeTerminalDockLocation.bottom
                        ? Icons.dock_rounded
                        : Icons.vertical_align_bottom_rounded,
                    color: tokens.inkSecondary,
                  ),
                ),
                if (onCollapse != null)
                  IconButton(
                    key: const Key('ide-terminal-collapse-btn'),
                    tooltip: l10n.ideToggleRightDock,
                    padding: EdgeInsets.zero,
                    constraints: const BoxConstraints(
                      minWidth: 26,
                      minHeight: 26,
                    ),
                    iconSize: 15,
                    onPressed: onCollapse,
                    icon: Icon(Icons.close_rounded, color: tokens.inkSecondary),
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
                          FilledButton.tonalIcon(
                            key: const Key('ide-terminal-empty-spawn-btn'),
                            onPressed: onCreateSession,
                            icon: const Icon(Icons.terminal_rounded, size: 15),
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
                      textStyle: const TerminalStyle(
                        fontFamily: 'Menlo',
                        fontFamilyFallback: kYggMonoFontFallback,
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

class _TerminalTabChip extends StatelessWidget {
  const _TerminalTabChip({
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
            border: selected ? Border.all(color: tokens.borderSubtle) : null,
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Container(
                width: 6,
                height: 6,
                decoration: BoxDecoration(
                  color: session.isRunning
                      ? tokens.accentForest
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
                    Icons.close_rounded,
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
