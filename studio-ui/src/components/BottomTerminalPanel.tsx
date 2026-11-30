import {useEffect, useRef} from 'react';
import {Terminal as XTerm} from '@xterm/xterm';
import {FitAddon} from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import {Copy, Terminal, X} from 'lucide-react';
import {useStudioBridge} from '../bridge/context';
import type {HostCapabilities} from '../bridge/types';

export interface BottomTerminalPanelProps {
  capabilities: HostCapabilities | null;
  theme: 'dark' | 'light';
  onClose: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

const QUICK_COMMANDS = [
  {label: '静态检查', cmd: 'ygg check ./世界书'},
  {label: '格式化检查', cmd: 'ygg format ./世界书 --check'},
  {label: '导出事件树', cmd: 'ygg tree ./世界书 --out event-tree.md'},
  {label: '打包角色卡', cmd: 'ygg pack .'},
];

export function BottomTerminalPanel({
  capabilities,
  theme,
  onClose,
  onNotify,
}: BottomTerminalPanelProps) {
  const bridge = useStudioBridge();
  const mountRef = useRef<HTMLDivElement | null>(null);
  const canTerminal = Boolean(capabilities?.canTerminal && bridge.terminal);

  useEffect(() => {
    if (!canTerminal || !bridge.terminal || !mountRef.current) return;
    const termBridge = bridge.terminal;
    const term = new XTerm({
      cursorBlink: true,
      fontSize: 12.5,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      theme: theme === 'dark'
        ? {background: '#121418', foreground: '#e6e8ec', cursor: '#4f9d7a'}
        : {background: '#ffffff', foreground: '#1c2026', cursor: '#2c7a5b'},
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(mountRef.current);
    fitAddon.fit();

    let sessionId: string | null = null;
    let disposeData: (() => void) | null = null;
    let disposeExit: (() => void) | null = null;
    let disposed = false;

    const inputDisp = term.onData(data => {
      if (sessionId) void termBridge.write(sessionId, data);
    });

    const resizeObserver = new ResizeObserver(() => {
      fitAddon.fit();
      if (sessionId) void termBridge.resize(sessionId, term.cols, term.rows);
    });
    resizeObserver.observe(mountRef.current);

    void termBridge.spawn({cols: term.cols, rows: term.rows}).then(session => {
      if (disposed) {
        void termBridge.kill(session.id);
        return;
      }
      sessionId = session.id;
      disposeData = termBridge.onData(session.id, chunk => term.write(chunk));
      disposeExit = termBridge.onExit(session.id, code => {
        term.writeln(`\r\n[进程已退出，代码 ${code}]`);
      });
    });

    return () => {
      disposed = true;
      resizeObserver.disconnect();
      inputDisp.dispose();
      disposeData?.();
      disposeExit?.();
      if (sessionId) void termBridge.kill(sessionId);
      term.dispose();
    };
  }, [canTerminal, bridge.terminal, theme]);

  const copyCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      onNotify(`已复制命令：${cmd}`, 'ok');
    } catch {
      onNotify(`请手动复制：${cmd}`, 'err');
    }
  };

  return (
    <section className="studio-bottom-panel">
      <div className="bottom-panel-header">
        <div style={{display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600}}>
          <Terminal size={13} />
          <span>终端 / Agent</span>
          <span className="badge">{canTerminal ? 'PTY 已连接' : 'HTTP 预览桥占位'}</span>
        </div>
        <button type="button" className="btn icon-btn btn-ghost" onClick={onClose} title="收起底部面板（Ctrl/Cmd+J）">
          <X size={13} />
        </button>
      </div>

      {canTerminal ? (
        <div ref={mountRef} className="xterm-mount" />
      ) : (
        <div className="terminal-placeholder">
          <div className="muted" style={{fontSize: 12.5}}>
            桌面端（Tauri 2）与 DSH 插件将在此接入内置 PTY Agent 终端（已预留 <code>xterm.js</code> 与 <code>StudioTerminalBridge</code> 接口）。
            当前本地 HTTP 桥接模式下，可直接复制以下常用 CLI 命令在本地终端运行：
          </div>
          <div className="cmd-chip-row">
            {QUICK_COMMANDS.map(item => (
              <button
                key={item.cmd}
                type="button"
                className="cmd-chip"
                onClick={() => { void copyCommand(item.cmd); }}
                title="点击复制命令"
              >
                <span className="muted">{item.label}：</span>
                <span>{item.cmd}</span>
                <Copy size={11} />
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
