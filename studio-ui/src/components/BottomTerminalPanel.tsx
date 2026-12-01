import {useEffect, useRef, useState} from 'react';
import {Terminal as XTerm} from '@xterm/xterm';
import {FitAddon} from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import {Copy, Pencil, Plus, RotateCw, Settings2, Terminal, Trash2, X} from 'lucide-react';
import {useStudioBridge} from '../bridge/context';
import type {HostCapabilities, TerminalProfile} from '../bridge/types';

export interface BottomTerminalPanelProps {
  capabilities: HostCapabilities | null;
  theme: 'dark' | 'light';
  visible: boolean;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

const QUICK_COMMANDS = [
  {label: '静态检查', cmd: 'ygg check ./世界书'},
  {label: '格式化检查', cmd: 'ygg format ./世界书 --check'},
  {label: '导出事件树', cmd: 'ygg tree ./世界书 --out event-tree.md'},
  {label: '打包角色卡', cmd: 'ygg pack .'},
];

export const TERMINAL_PROFILE_STORAGE_KEY = 'ygg-studio:terminal-profile-id';

export const FALLBACK_PROFILES: TerminalProfile[] = [
  {id: 'shell', name: 'Shell', command: '', args: [], env: {}, builtin: true},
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

/**
 * 安全的带引号参数解析器：支持单引号/双引号包裹含空格参数，输出纯 argv 数组，绝不经 shell 拼接。
 */
export function parseArgsInput(raw: string): string[] {
  const args: string[] = [];
  let current = '';
  let hasToken = false;
  let quote: "'" | '"' | null = null;

  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    const uncPrefix = ch === '\\' && raw[i + 1] === '\\' &&
      (!current || current.endsWith('=')) && /[^\s"'\\]/.test(raw[i + 2] ?? '');
    if (quote === "'") {
      if (ch === "'") {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (quote === '"') {
      if (ch === '"') {
        quote = null;
      } else if (ch === '\\' && i + 1 < raw.length && (raw[i + 1] === '"' || raw[i + 1] === '\\')) {
        // Windows 路径末尾的反斜杠可直接跟闭引号，避免要求手动补写第二个反斜杠。
        const windowsPathEnd = raw[i + 1] === '"' &&
          (i + 2 === raw.length || /\s/.test(raw[i + 2])) &&
          /(?:^|=)(?:[a-z]:\\|\\\\[^\\]+\\)/i.test(current);
        if (windowsPathEnd) {
          current += ch;
        } else {
          current += uncPrefix ? '\\\\' : raw[i + 1];
          i += 1;
        }
      } else {
        current += ch;
      }
      continue;
    }

    if (/\s/.test(ch)) {
      if (hasToken) {
        args.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      hasToken = true;
      continue;
    }

    if (
      ch === '\\' &&
      i + 1 < raw.length &&
      (/\s/.test(raw[i + 1]) || raw[i + 1] === '"' || raw[i + 1] === "'" || raw[i + 1] === '\\')
    ) {
      current += uncPrefix ? '\\\\' : raw[i + 1];
      hasToken = true;
      i += 1;
      continue;
    }

    current += ch;
    hasToken = true;
  }

  if (quote !== null) {
    throw new Error('启动参数引号未闭合，请检查单引号或双引号');
  }
  if (hasToken) {
    args.push(current);
  }
  return args;
}

/**
 * 将纯 argv 数组反向格式化为可编辑的命令行参数文本。
 */
export function formatArgsInput(args: string[]): string {
  return args
    .map(arg => {
      if (arg === '') return '""';
      if (arg.includes('\\')) return "'" + arg.replace(/'/g, "'\"'\"'") + "'";
      if (/[\s"']/.test(arg)) {
        const escaped = arg.replace(/"/g, '\\"');
        return `"${escaped}"`;
      }
      return arg;
    })
    .join(' ');
}

/**
 * 解析多行 `KEY=VALUE` 自定义环境变量文本，忽略空行与 `#` 注释行并执行格式校验。
 */
export function parseEnvInput(raw: string): {env: Record<string, string>; error?: string} {
  const env: Record<string, string> = {};
  const lines = raw.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const lineNo = i + 1;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) {
      return {
        env: {},
        error: `第 ${lineNo} 行环境变量格式错误，请使用 KEY=VALUE 格式`,
      };
    }
    const key = line.slice(0, eqIdx).trim();
    const value = line.slice(eqIdx + 1);
    if (!key) {
      return {
        env: {},
        error: `第 ${lineNo} 行环境变量名不能为空`,
      };
    }
    if (/[\s=\0]/.test(key)) {
      return {
        env: {},
        error: `第 ${lineNo} 行环境变量名「${key}」包含非法空白或字符`,
      };
    }
    if (value.includes('\0')) {
      return {
        env: {},
        error: `第 ${lineNo} 行环境变量「${key}」的值包含非法空字符`,
      };
    }
    env[key] = value;
  }

  return {env};
}

export function formatEnvInput(env?: Record<string, string>): string {
  if (!env) return '';
  return Object.keys(env)
    .sort()
    .map(key => `${key}=${env[key]}`)
    .join('\n');
}

function readStoredProfileId(): string {
  try {
    const saved = window.localStorage.getItem(TERMINAL_PROFILE_STORAGE_KEY)?.trim();
    return saved || 'shell';
  } catch {
    return 'shell';
  }
}

function writeStoredProfileId(profileId: string): void {
  try {
    window.localStorage.setItem(TERMINAL_PROFILE_STORAGE_KEY, profileId);
  } catch {
    // 忽略受限存储环境
  }
}

export function BottomTerminalPanel({
  capabilities,
  theme,
  visible,
  onClose,
  onNotify,
}: BottomTerminalPanelProps) {
  const bridge = useStudioBridge();
  const mountRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitOnRevealRef = useRef<(() => void) | null>(null);
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const canTerminal = Boolean(capabilities?.canTerminal && bridge.terminal);

  const [profiles, setProfiles] = useState<TerminalProfile[]>(FALLBACK_PROFILES);
  const [profilesReady, setProfilesReady] = useState<boolean>(!bridge.terminal?.listProfiles);
  const [selectedProfileId, setSelectedProfileId] = useState<string>(() => readStoredProfileId());
  const [sessionNonce, setSessionNonce] = useState<number>(0);
  const [statusText, setStatusText] = useState<string>('PTY 已连接');
  const [showProfileModal, setShowProfileModal] = useState(false);

  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formCommand, setFormCommand] = useState('');
  const [formArgs, setFormArgs] = useState('');
  const [formEnv, setFormEnv] = useState('');
  const [formCwd, setFormCwd] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [savingProfiles, setSavingProfiles] = useState(false);

  // 持久化记住用户上次选中的配置档
  useEffect(() => {
    writeStoredProfileId(selectedProfileId);
  }, [selectedProfileId]);

  // 加载宿主终端配置档（若上次选中的配置档已删除则自动回退到 shell）
  useEffect(() => {
    if (!canTerminal || !bridge.terminal?.listProfiles) {
      setProfilesReady(true);
      return;
    }
    let cancelled = false;
    setProfilesReady(false);
    void bridge.terminal
      .listProfiles()
      .then(list => {
        if (cancelled) return;
        if (Array.isArray(list) && list.length > 0) {
          setProfiles(list);
          setSelectedProfileId(prev =>
            list.some(p => p.id === prev)
              ? prev
              : (list.find(p => p.id === 'shell')?.id ?? list[0].id),
          );
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSelectedProfileId('shell');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setProfilesReady(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [canTerminal, bridge.terminal]);

  // PTY 生命周期仅随宿主桥、配置档就绪态、选中配置档与显式重启触发，切换主题绝不销毁或重启 PTY 会话
  useEffect(() => {
    if (!canTerminal || !bridge.terminal || !mountRef.current || !profilesReady) return;
    const mount = mountRef.current;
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
    term.open(mount);

    let sessionId: string | null = null;
    let disposeData: (() => void) | null = null;
    let disposeExit: (() => void) | null = null;
    let disposed = false;
    let fitTimer: number | undefined;
    let fitFrame: number | undefined;
    let lastCols = term.cols;
    let lastRows = term.rows;

    setStatusText('PTY 启动中…');

    if (!navigator.platform.startsWith('Mac')) {
      term.attachCustomKeyEventHandler(event => {
        if (event.type !== 'keydown' || !event.ctrlKey || event.altKey || event.metaKey) return true;
        const key = event.key.toLowerCase();
        if (key === 'v') return false; // 让浏览器的 paste 事件交给 xterm 处理
        if (key !== 'c') return true;
        if (!term.hasSelection()) return !event.shiftKey;

        event.preventDefault();
        const selection = term.getSelection();
        const clearSelection = () => {
          if (!disposed && term.getSelection() === selection) term.clearSelection();
        };
        if (navigator.clipboard) {
          void navigator.clipboard.writeText(selection).then(clearSelection)
            .catch(() => onNotify('复制终端选区失败', 'err'));
        } else if (document.execCommand('copy')) {
          clearSelection();
        } else {
          onNotify('复制终端选区失败', 'err');
        }
        return false;
      });
    }

    const inputDisp = term.onData(data => {
      if (sessionId) void termBridge.write(sessionId, data).catch(() => undefined);
    });

    const resizeSession = () => {
      if (!sessionId || (term.cols === lastCols && term.rows === lastRows)) return;
      lastCols = term.cols;
      lastRows = term.rows;
      void termBridge.resize(sessionId, lastCols, lastRows).catch(() => undefined);
    };

    const fit = () => {
      if (mount.clientWidth === 0 || mount.clientHeight === 0) return;
      try {
        fitAddon.fit();
      } catch {
        return;
      }
      resizeSession();
    };

    const scheduleFit = () => {
      window.clearTimeout(fitTimer);
      if (fitFrame !== undefined) cancelAnimationFrame(fitFrame);
      fitFrame = requestAnimationFrame(() => {
        fitFrame = undefined;
        fit();
      });
    };
    fitOnRevealRef.current = scheduleFit;
    fit();
    lastCols = term.cols;
    lastRows = term.rows;

    const resizeObserver = new ResizeObserver(() => {
      window.clearTimeout(fitTimer);
      if (mount.clientWidth === 0 || mount.clientHeight === 0) return;
      fitTimer = window.setTimeout(scheduleFit, 80);
    });
    resizeObserver.observe(mount);

    void termBridge
      .spawn({
        cols: term.cols,
        rows: term.rows,
        profileId: selectedProfileId,
      })
      .then(session => {
        if (disposed) {
          void termBridge.kill(session.id).catch(() => undefined);
          return;
        }
        sessionId = session.id;
        setStatusText('PTY 已连接');
        disposeData = termBridge.onData(session.id, chunk => term.write(chunk));
        disposeExit = termBridge.onExit(session.id, code => {
          sessionId = null;
          setStatusText(`已退出 (${code})`);
          term.writeln(`\r\n[进程已退出，代码 ${code}]`);
        });
        resizeSession();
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
      window.clearTimeout(fitTimer);
      if (fitFrame !== undefined) cancelAnimationFrame(fitFrame);
      fitOnRevealRef.current = null;
      inputDisp.dispose();
      disposeData?.();
      disposeExit?.();
      if (sessionId) void termBridge.kill(sessionId).catch(() => undefined);
      term.dispose();
      if (termRef.current === term) termRef.current = null;
    };
  }, [canTerminal, bridge.terminal, profilesReady, selectedProfileId, sessionNonce, onNotify]);

  useEffect(() => {
    if (visible) fitOnRevealRef.current?.();
  }, [visible]);

  // 独立主题热切换：只更新 xterm 配色，不中断运行中的 CLI 会话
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

  const resetForm = () => {
    setEditingProfileId(null);
    setFormName('');
    setFormCommand('');
    setFormArgs('');
    setFormEnv('');
    setFormCwd('');
    setFormError(null);
  };

  const closeProfileModal = () => {
    if (savingProfiles) return;
    resetForm();
    setShowProfileModal(false);
  };

  useEffect(() => {
    if (!showProfileModal || !visible || savingProfiles) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== 'Escape') return;
      event.preventDefault();
      closeProfileModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showProfileModal, visible, savingProfiles]);

  const startEditProfile = (profile: TerminalProfile) => {
    setEditingProfileId(profile.id);
    setFormName(profile.name);
    setFormCommand(profile.command);
    setFormArgs(formatArgsInput(profile.args));
    setFormEnv(formatEnvInput(profile.env));
    setFormCwd(profile.cwd ?? '');
    setFormError(null);
  };

  const handleSaveProfileForm = async () => {
    const name = formName.trim();
    const command = formCommand.trim();
    if (!name || !command) {
      const msg = '请填写配置档名称与可执行命令';
      setFormError(msg);
      onNotify(msg, 'err');
      return;
    }

    let parsedArgs: string[];
    try {
      parsedArgs = parseArgsInput(formArgs);
    } catch (error) {
      const msg = error instanceof Error ? error.message : '启动参数格式错误';
      setFormError(msg);
      onNotify(msg, 'err');
      return;
    }

    const parsedEnvResult = parseEnvInput(formEnv);
    if (parsedEnvResult.error) {
      setFormError(parsedEnvResult.error);
      onNotify(parsedEnvResult.error, 'err');
      return;
    }

    const cwd = formCwd.trim();
    const nextEntry: TerminalProfile = {
      id: editingProfileId ?? `custom-${Date.now().toString(36)}`,
      name,
      command,
      args: parsedArgs,
      env: parsedEnvResult.env,
      ...(cwd ? {cwd} : {}),
      builtin: false,
    };

    const isEditing = editingProfileId !== null;
    const nextProfiles: TerminalProfile[] = isEditing
      ? profiles.map(p => (p.id === editingProfileId && !p.builtin ? nextEntry : p))
      : [...profiles, nextEntry];

    setFormError(null);

    if (!bridge.terminal?.saveProfiles) {
      setProfiles(nextProfiles);
      resetForm();
      onNotify(isEditing ? `已更新终端配置档：${name}` : `已保存终端配置档：${name}`, 'ok');
      return;
    }
    setSavingProfiles(true);
    try {
      const saved = await bridge.terminal.saveProfiles(nextProfiles);
      setProfiles(saved);
      resetForm();
      onNotify(isEditing ? `已更新终端配置档：${name}` : `已保存终端配置档：${name}`, 'ok');
    } catch (error) {
      const msg = error instanceof Error ? error.message : '保存终端配置档失败';
      setFormError(msg);
      onNotify(msg, 'err');
    } finally {
      setSavingProfiles(false);
    }
  };

  const handleDeleteProfile = async (profileId: string) => {
    const nextProfiles = profiles.filter(p => p.id !== profileId || p.builtin);
    if (editingProfileId === profileId) {
      resetForm();
    }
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
        setSelectedProfileId(saved.find(p => p.id === 'shell')?.id ?? saved[0]?.id ?? 'shell');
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
          <span>终端</span>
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
                  title="管理自定义终端配置档"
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
            桌面端（Tauri 2）内置 PTY 终端可在此运行系统登录 Shell 与自定义 CLI 配置档（已预留 <code>xterm.js</code> 与 <code>StudioTerminalBridge</code> 接口）。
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
        <div className="modal-backdrop" onClick={closeProfileModal}>
          <div className="modal-card terminal-profile-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-head">
              <h3 style={{display: 'flex', alignItems: 'center', gap: 6}}>
                <Settings2 size={15} />
                <span>管理终端配置档</span>
              </h3>
              <button type="button" className="btn icon-btn btn-ghost" disabled={savingProfiles} onClick={closeProfileModal}>
                <X size={14} />
              </button>
            </div>

            <div className="terminal-profile-list">
              {profiles.map(p => {
                const envCount = p.env ? Object.keys(p.env).length : 0;
                const isEditingThis = editingProfileId === p.id;
                return (
                  <div
                    key={p.id}
                    className={`card profile-row${isEditingThis ? ' profile-row-editing' : ''}`}
                  >
                    <div className="terminal-profile-meta">
                      <div style={{display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap'}}>
                        <strong>{p.name}</strong>
                        {p.builtin && <span className="badge">内置</span>}
                        {!p.builtin && envCount > 0 && (
                          <span className="badge">环境变量 {envCount} 项</span>
                        )}
                      </div>
                      <div className="mono muted terminal-profile-summary">
                        {p.builtin
                          ? '系统登录 Shell（自动加载登录 PATH 与环境）'
                          : `${p.command}${p.args.length ? ` ${formatArgsInput(p.args)}` : ''}`}
                      </div>
                      {!p.builtin && p.cwd && (
                        <div className="mono muted terminal-profile-cwd">
                          工作目录：{p.cwd}
                        </div>
                      )}
                    </div>
                    {!p.builtin && (
                      <div className="terminal-profile-actions">
                        <button
                          type="button"
                          className="btn btn-ghost"
                          disabled={savingProfiles}
                          onClick={() => startEditProfile(p)}
                          title="编辑此自定义配置档"
                        >
                          <Pencil size={12} />
                          <span>编辑</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger"
                          disabled={savingProfiles}
                          onClick={() => { void handleDeleteProfile(p.id); }}
                          title="删除此自定义配置档"
                        >
                          <Trash2 size={12} />
                          <span>删除</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="card terminal-profile-form">
              <div className="terminal-profile-form-head">
                <span style={{fontWeight: 600, fontSize: 12.5}}>
                  {editingProfileId ? '编辑自定义配置档' : '新增自定义配置档'}
                </span>
                {editingProfileId && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={savingProfiles}
                    onClick={resetForm}
                  >
                    取消编辑
                  </button>
                )}
              </div>

              {formError && (
                <div className="terminal-profile-error" role="alert">
                  {formError}
                </div>
              )}

              <div className="form-field">
                <label className="form-label">名称（必填）</label>
                <input
                  type="text"
                  className="input"
                  placeholder="例如：我的 Agent / 自定义 CLI"
                  value={formName}
                  onChange={e => setFormName(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label className="form-label">可执行命令（必填，支持裸命令名或绝对路径，自动按登录环境 PATH 解析）</label>
                <input
                  type="text"
                  className="input mono"
                  placeholder="例如：my-cli 或 /opt/homebrew/bin/my-cli"
                  value={formCommand}
                  onChange={e => setFormCommand(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label className="form-label">启动参数（可选，支持单引号/双引号包裹含空格参数，纯 argv 启动）</label>
                <input
                  type="text"
                  className="input mono"
                  placeholder='例如：--model default --prompt "hello world"'
                  value={formArgs}
                  onChange={e => setFormArgs(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label className="form-label">自定义环境变量（可选，每行 KEY=VALUE，忽略空行与 # 注释行）</label>
                <textarea
                  className="input mono terminal-profile-env-textarea"
                  rows={3}
                  placeholder={'# 示例：\nNO_COLOR=1\nLOG_LEVEL=debug'}
                  value={formEnv}
                  onChange={e => setFormEnv(e.target.value)}
                />
              </div>

              <div className="form-field">
                <label className="form-label">工作目录（可选，留空默认使用当前打开的项目目录）</label>
                <input
                  type="text"
                  className="input mono"
                  placeholder="留空则默认使用当前打开的项目目录"
                  value={formCwd}
                  onChange={e => setFormCwd(e.target.value)}
                />
              </div>

              <div style={{display: 'flex', justifyContent: 'flex-end', gap: 8}}>
                {editingProfileId && (
                  <button
                    type="button"
                    className="btn btn-ghost"
                    disabled={savingProfiles}
                    onClick={resetForm}
                  >
                    取消
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={savingProfiles || !formName.trim() || !formCommand.trim()}
                  onClick={() => { void handleSaveProfileForm(); }}
                >
                  {editingProfileId ? <Pencil size={13} /> : <Plus size={13} />}
                  <span>{editingProfileId ? '保存修改' : '添加配置档'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
