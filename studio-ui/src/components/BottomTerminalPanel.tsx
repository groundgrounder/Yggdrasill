import {useEffect, useRef, useState} from 'react';
import {Terminal as XTerm} from '@xterm/xterm';
import {FitAddon} from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import {Copy, Plus, RotateCw, Settings2, Terminal, Trash2, X} from 'lucide-react';
import {useStudioBridge} from '../bridge/context';
import type {HostCapabilities, TerminalProfile} from '../bridge/types';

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

const FALLBACK_PROFILES: TerminalProfile[] = [
  {id: 'shell', name: 'Shell', command: '', args: [], builtin: true},
  {id: 'claude', name: 'Claude Code', command: 'claude', args: [], builtin: true},
  {id: 'codex', name: 'Codex', command: 'codex', args: [], builtin: true},
  {id: 'dsh', name: 'DSH', command: 'dsh', args: [], builtin: true},
];

function buildXtermTheme(theme: 'dark' | 'light') {
  return theme === 'dark'
    ? {
        background: '#121418',
        foreground: '#eef0f4',
        cursor: '#8ce0ba',
        cursorAccent: '#121418',
        selectionBackground: 'rgba(125, 184, 240, 0.34)',
        selectionForeground: '#ffffff',
        black: '#3a414f',
        red: '#f38282',
        green: '#7dd3ac',
        yellow: '#f0bc5e',
        blue: '#7db8f0',
        magenta: '#d49df8',
        cyan: '#6fd8dc',
        white: '#d8dee9',
        brightBlack: '#8d98ab',
        brightRed: '#ffa3a3',
        brightGreen: '#9be7c4',
        brightYellow: '#f7d186',
        brightBlue: '#9ed0ff',
        brightMagenta: '#e3baff',
        brightCyan: '#96eaee',
        brightWhite: '#ffffff',
      }
    : {
        background: '#ffffff',
        foreground: '#1c2026',
        cursor: '#2c7a5b',
        cursorAccent: '#ffffff',
        selectionBackground: 'rgba(44, 122, 91, 0.22)',
        black: '#1c2026',
        red: '#c23b3b',
        green: '#1e6e4e',
        yellow: '#9a620f',
        blue: '#225ea8',
        magenta: '#7c3aed',
        cyan: '#0e7490',
        white: '#d0d7de',
        brightBlack: '#5a6372',
        brightRed: '#dc2626',
        brightGreen: '#15803d',
        brightYellow: '#b45309',
        brightBlue: '#1d4ed8',
        brightMagenta: '#6d28d9',
        brightCyan: '#0891b2',
        brightWhite: '#f4f5f7',
      };
}

function parseArgsInput(raw: string): string[] {
  return raw
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

export function BottomTerminalPanel({
  capabilities,
  theme,
  onClose,
  onNotify,
}: BottomTerminalPanelProps) {
  const bridge = useStudioBridge();
  const mountRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const canTerminal = Boolean(capabilities?.canTerminal && bridge.terminal);

  const [profiles, setProfiles] = useState<TerminalProfile[]>(FALLBACK_PROFILES);
  const [selectedProfileId, setSelectedProfileId] = useState<string>('shell');
  const [sessionNonce, setSessionNonce] = useState<number>(0);
  const [statusText, setStatusText] = useState<string>('PTY 已连接');
  const [showProfileModal, setShowProfileModal] = useState(false);

  const [newName, setNewName] = useState('');
  const [newCommand, setNewCommand] = useState('');
  const [newArgs, setNewArgs] = useState('');
  const [savingProfiles, setSavingProfiles] = useState(false);

  // 加载宿主终端配置档
  useEffect(() => {
    if (!canTerminal || !bridge.terminal?.listProfiles) return;
    let cancelled = false;
    void bridge.terminal
      .listProfiles()
      .then(list => {
        if (cancelled || !Array.isArray(list) || list.length === 0) return;
        setProfiles(list);
        setSelectedProfileId(prev => (list.some(p => p.id === prev) ? prev : list[0].id));
      })
      .catch(() => {
        // 保留内置默认配置档
      });
    return () => {
      cancelled = true;
    };
  }, [canTerminal, bridge.terminal]);

  // PTY 生命周期仅随宿主桥、选中配置档与显式重启触发，切换主题绝不销毁或重启 PTY 会话
  useEffect(() => {
    if (!canTerminal || !bridge.terminal || !mountRef.current) return;
    const termBridge = bridge.terminal;
    const term = new XTerm({
      cursorBlink: true,
      fontSize: 12.5,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      theme: buildXtermTheme(themeRef.current),
    });
    termRef.current = term;
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(mountRef.current);
    fitAddon.fit();

    let sessionId: string | null = null;
    let disposeData: (() => void) | null = null;
    let disposeExit: (() => void) | null = null;
    let disposed = false;

    setStatusText('PTY 启动中…');

    const inputDisp = term.onData(data => {
      if (sessionId) void termBridge.write(sessionId, data);
    });

    const resizeObserver = new ResizeObserver(() => {
      fitAddon.fit();
      if (sessionId) void termBridge.resize(sessionId, term.cols, term.rows);
    });
    resizeObserver.observe(mountRef.current);

    void termBridge
      .spawn({
        cols: term.cols,
        rows: term.rows,
        profileId: selectedProfileId,
      })
      .then(session => {
        if (disposed) {
          void termBridge.kill(session.id);
          return;
        }
        sessionId = session.id;
        setStatusText('PTY 已连接');
        disposeData = termBridge.onData(session.id, chunk => term.write(chunk));
        disposeExit = termBridge.onExit(session.id, code => {
          setStatusText(`已退出 (${code})`);
          term.writeln(`\r\n[进程已退出，代码 ${code}]`);
        });
      })
      .catch(error => {
        if (disposed) return;
        const msg = error instanceof Error ? error.message : '启动终端失败';
        setStatusText('启动失败');
        term.writeln(`\r\n[启动失败] ${msg}`);
        onNotify(msg, 'err');
      });

    return () => {
      disposed = true;
      resizeObserver.disconnect();
      inputDisp.dispose();
      disposeData?.();
      disposeExit?.();
      if (sessionId) void termBridge.kill(sessionId);
      term.dispose();
      if (termRef.current === term) termRef.current = null;
    };
  }, [canTerminal, bridge.terminal, selectedProfileId, sessionNonce, onNotify]);

  // 独立主题热切换：只更新 xterm 配色，不中断运行中的 Agent CLI 会话
  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    term.options.theme = buildXtermTheme(theme);
  }, [theme]);

  const copyCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      onNotify(`已复制命令：${cmd}`, 'ok');
    } catch {
      onNotify(`请手动复制：${cmd}`, 'err');
    }
  };

  const handleAddProfile = async () => {
    const name = newName.trim();
    const command = newCommand.trim();
    if (!name || !command) {
      onNotify('请填写配置档名称与可执行命令', 'err');
      return;
    }
    const slug = `custom-${Date.now().toString(36)}`;
    const nextProfiles: TerminalProfile[] = [
      ...profiles,
      {
        id: slug,
        name,
        command,
        args: parseArgsInput(newArgs),
        builtin: false,
      },
    ];
    if (!bridge.terminal?.saveProfiles) {
      setProfiles(nextProfiles);
      setNewName('');
      setNewCommand('');
      setNewArgs('');
      return;
    }
    setSavingProfiles(true);
    try {
      const saved = await bridge.terminal.saveProfiles(nextProfiles);
      setProfiles(saved);
      setNewName('');
      setNewCommand('');
      setNewArgs('');
      onNotify(`已保存终端配置档：${name}`, 'ok');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '保存终端配置档失败', 'err');
    } finally {
      setSavingProfiles(false);
    }
  };

  const handleDeleteProfile = async (profileId: string) => {
    const nextProfiles = profiles.filter(p => p.id !== profileId || p.builtin);
    if (!bridge.terminal?.saveProfiles) {
      setProfiles(nextProfiles);
      if (selectedProfileId === profileId) setSelectedProfileId('shell');
      return;
    }
    setSavingProfiles(true);
    try {
      const saved = await bridge.terminal.saveProfiles(nextProfiles);
      setProfiles(saved);
      if (selectedProfileId === profileId) {
        setSelectedProfileId(saved[0]?.id ?? 'shell');
      }
      onNotify('已删除自定义终端配置档', 'ok');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '删除终端配置档失败', 'err');
    } finally {
      setSavingProfiles(false);
    }
  };

  return (
    <section className="studio-bottom-panel">
      <div className="bottom-panel-header">
        <div style={{display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600, minWidth: 0}}>
          <Terminal size={13} />
          <span>终端 / Agent</span>
          <span className="badge">{canTerminal ? statusText : 'HTTP 预览桥占位'}</span>
          {canTerminal && (
            <>
              <select
                className="select terminal-profile-select"
                value={selectedProfileId}
                onChange={e => setSelectedProfileId(e.target.value)}
                title="选择终端启动配置档"
              >
                {profiles.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn"
                onClick={() => setSessionNonce(n => n + 1)}
                title="按当前配置档新建/重启终端会话"
              >
                <RotateCw size={12} />
                <span>新建/重启</span>
              </button>
              {bridge.terminal?.saveProfiles && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setShowProfileModal(true)}
                  title="新增或删除自定义终端配置档"
                >
                  <Settings2 size={12} />
                  <span>配置档</span>
                </button>
              )}
            </>
          )}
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

      {showProfileModal && (
        <div className="modal-backdrop" onClick={() => setShowProfileModal(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div className="modal-head">
              <h3 style={{display: 'flex', alignItems: 'center', gap: 6}}>
                <Settings2 size={15} />
                <span>管理终端启动配置档</span>
              </h3>
              <button type="button" className="btn icon-btn btn-ghost" onClick={() => setShowProfileModal(false)}>
                <X size={14} />
              </button>
            </div>

            <div style={{display: 'flex', flexDirection: 'column', gap: 6}}>
              {profiles.map(p => (
                <div key={p.id} className="card profile-row">
                  <div style={{minWidth: 0}}>
                    <div style={{display: 'flex', alignItems: 'center', gap: 6}}>
                      <strong>{p.name}</strong>
                      {p.builtin && <span className="badge">内置</span>}
                    </div>
                    <div className="mono muted" style={{fontSize: 11.5}}>
                      {p.command ? `${p.command}${p.args.length ? ` ${p.args.join(' ')}` : ''}` : '系统默认 Shell ($SHELL)'}
                    </div>
                  </div>
                  {!p.builtin && (
                    <button
                      type="button"
                      className="btn icon-btn btn-danger"
                      disabled={savingProfiles}
                      onClick={() => { void handleDeleteProfile(p.id); }}
                      title="删除此自定义配置档"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="card" style={{display: 'flex', flexDirection: 'column', gap: 8}}>
              <div style={{fontWeight: 600, fontSize: 12.5}}>新增自定义配置档</div>
              <div className="form-field">
                <label className="form-label">名称</label>
                <input
                  type="text"
                  className="input"
                  placeholder="例如：Aider / 本地代理 CLI"
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label className="form-label">可执行命令（直接 argv 启动，不经 shell 拼接）</label>
                <input
                  type="text"
                  className="input mono"
                  placeholder="例如：aider 或 /usr/local/bin/my-agent"
                  value={newCommand}
                  onChange={e => setNewCommand(e.target.value)}
                />
              </div>
              <div className="form-field">
                <label className="form-label">参数（可选，以空格分隔）</label>
                <input
                  type="text"
                  className="input mono"
                  placeholder="例如：--model sonnet --no-auto-commits"
                  value={newArgs}
                  onChange={e => setNewArgs(e.target.value)}
                />
              </div>
              <div style={{display: 'flex', justifyContent: 'flex-end'}}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={savingProfiles || !newName.trim() || !newCommand.trim()}
                  onClick={() => { void handleAddProfile(); }}
                >
                  <Plus size={13} />
                  <span>添加配置档</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
