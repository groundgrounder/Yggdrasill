import {useEffect, useRef, useState} from 'react';
import {Terminal as XTerm} from '@xterm/xterm';
import {FitAddon} from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import {Copy, RotateCw, Settings2, Terminal, X} from 'lucide-react';
import {useStudioBridge} from '../bridge/context';
import type {HostCapabilities, StudioTerminalBridge, TerminalProfile} from '../bridge/types';
import type {DockRegionId, TerminalSessionMeta, TerminalSessionStatus} from '../types/studio';
import {
  FALLBACK_PROFILES,
  formatArgsInput,
  formatEnvInput,
  parseArgsInput,
  parseEnvInput,
  readStoredTerminalProfileId,
  TERMINAL_PROFILE_STORAGE_KEY,
  writeStoredTerminalProfileId,
} from '../utils/terminalProfiles';
import {TerminalProfileModal} from './TerminalProfileModal';

export {
  FALLBACK_PROFILES,
  formatArgsInput,
  formatEnvInput,
  parseArgsInput,
  parseEnvInput,
  TERMINAL_PROFILE_STORAGE_KEY,
};

export interface BottomTerminalPanelProps {
  capabilities: HostCapabilities | null;
  theme: 'dark' | 'light';
  visible: boolean;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

export interface TerminalPoolHandle {
  writeToSession: (termId: string, text: string) => Promise<boolean>;
  isSessionConnected?: (termId: string) => boolean;
}

export interface TerminalSessionPoolProps {
  sessions: ReadonlyArray<TerminalSessionMeta>;
  activeTerminalByRegion: Record<DockRegionId, string | null>;
  hostElements: Record<DockRegionId, HTMLDivElement | null>;
  capabilities: HostCapabilities | null;
  theme: 'dark' | 'light';
  profilesReady: boolean;
  onSessionStatusChange: (
    id: string,
    status: TerminalSessionStatus,
    exitCode?: number,
  ) => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
  onPoolReady?: (handle: TerminalPoolHandle | null) => void;
}

export interface TerminalQuickCommandsViewProps {
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

const QUICK_COMMANDS = [
  {label: '静态检查', cmd: 'ygg check ./世界书'},
  {label: '格式化检查', cmd: 'ygg format ./世界书 --check'},
  {label: '导出事件树', cmd: 'ygg tree ./世界书 --out event-tree.md'},
  {label: '打包角色卡', cmd: 'ygg pack .'},
];

export function buildXtermTheme(theme: 'dark' | 'light') {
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

export interface TerminalElementLike {
  className: string;
  hidden: boolean;
  clientWidth: number;
  clientHeight: number;
  parentElement: TerminalElementLike | null;
  dataset: Record<string, string | undefined>;
  appendChild(child: TerminalElementLike): TerminalElementLike;
  remove(): void;
  querySelector?(selector: string): {scrollTop: number; scrollHeight: number; clientHeight: number} | null;
}

export interface XTermLike {
  cols: number;
  rows: number;
  options: {theme?: unknown};
  loadAddon(addon: unknown): void;
  open(mount: unknown): void;
  write(data: string): void;
  writeln(data: string): void;
  onData(handler: (data: string) => void): {dispose(): void};
  attachCustomKeyEventHandler?(handler: (event: KeyboardEvent) => boolean): void;
  hasSelection?(): boolean;
  getSelection?(): string;
  clearSelection?(): void;
  dispose(): void;
}

export interface FitAddonLike {
  fit(): void;
}

export interface ResizeObserverLike {
  observe(target: unknown): void;
  disconnect(): void;
}

export interface TerminalRuntimeDeps {
  createContainer?: () => TerminalElementLike;
  createTerm?: (options: Record<string, unknown>) => XTermLike;
  createFitAddon?: () => FitAddonLike;
  createResizeObserver?: (callback: () => void) => ResizeObserverLike;
  requestAnimationFrame?: (cb: () => void) => number;
  cancelAnimationFrame?: (id: number) => void;
  setTimeout?: (cb: () => void, ms: number) => number;
  clearTimeout?: (id: number | undefined) => void;
  platform?: string;
}

interface TerminalRuntimeRecord {
  id: string;
  profileId: string;
  nonce: number;
  mount: TerminalElementLike;
  term: XTermLike;
  currentRegion: DockRegionId | null;
  getPtySessionId: () => string | null;
  scheduleFit: () => void;
  setTheme: (theme: 'dark' | 'light') => void;
  dispose: () => void;
}

function defaultDeps(): Required<TerminalRuntimeDeps> {
  return {
    createContainer: () => document.createElement('div') as unknown as TerminalElementLike,
    createTerm: options => new XTerm(options) as unknown as XTermLike,
    createFitAddon: () => new FitAddon() as unknown as FitAddonLike,
    createResizeObserver: cb => new ResizeObserver(cb) as unknown as ResizeObserverLike,
    requestAnimationFrame: cb => window.requestAnimationFrame(cb),
    cancelAnimationFrame: id => window.cancelAnimationFrame(id),
    setTimeout: (cb, ms) => window.setTimeout(cb, ms),
    clearTimeout: id => window.clearTimeout(id),
    platform: typeof navigator !== 'undefined' ? navigator.platform : '',
  };
}

/**
 * 顶层常驻多实例终端池管理器：
 * 每个活终端持有唯一稳定的 DOM 容器、XTerm 实例、FitAddon 与 PTY sessionId。
 * 跨左/右/底迁区或切签隐显仅做原子 DOM 迁移与重新 fit/resize，绝不重启 PTY 或丢失滚动历史。
 */
export class TerminalPoolManager {
  private readonly termBridge: StudioTerminalBridge;
  private readonly parking: TerminalElementLike;
  private readonly deps: Required<TerminalRuntimeDeps>;
  private readonly onStatusChange: (
    id: string,
    status: TerminalSessionStatus,
    exitCode?: number,
  ) => void;
  private readonly onNotify: (msg: string, tone?: 'ok' | 'err') => void;
  private readonly records = new Map<string, TerminalRuntimeRecord>();
  private theme: 'dark' | 'light';

  constructor(options: {
    termBridge: StudioTerminalBridge;
    parking: TerminalElementLike;
    theme: 'dark' | 'light';
    onStatusChange: (id: string, status: TerminalSessionStatus, exitCode?: number) => void;
    onNotify: (msg: string, tone?: 'ok' | 'err') => void;
    deps?: TerminalRuntimeDeps;
  }) {
    this.termBridge = options.termBridge;
    this.parking = options.parking;
    this.theme = options.theme;
    this.onStatusChange = options.onStatusChange;
    this.onNotify = options.onNotify;
    this.deps = {...defaultDeps(), ...(options.deps ?? {})};
  }

  getRecordCount(): number {
    return this.records.size;
  }

  getContainer(id: string): TerminalElementLike | null {
    return this.records.get(id)?.mount ?? null;
  }

  getPtySessionId(id: string): string | null {
    return this.records.get(id)?.getPtySessionId() ?? null;
  }

  isSessionConnected(id: string): boolean {
    return Boolean(this.getPtySessionId(id));
  }

  async writeToSession(termId: string, text: string): Promise<boolean> {
    const record = this.records.get(termId);
    if (!record) return false;
    const ptySessionId = record.getPtySessionId();
    if (!ptySessionId) return false;
    try {
      await this.termBridge.write(ptySessionId, text);
      return true;
    } catch {
      return false;
    }
  }

  setTheme(nextTheme: 'dark' | 'light'): void {
    this.theme = nextTheme;
    for (const record of this.records.values()) {
      record.setTheme(nextTheme);
    }
  }

  sync(
    sessions: ReadonlyArray<TerminalSessionMeta>,
    activeTerminalByRegion: Record<DockRegionId, string | null>,
    hostElements: Record<DockRegionId, TerminalElementLike | null>,
  ): void {
    const activeSet = new Set(sessions.map(s => s.id));

    // 1. 销毁已关闭的终端实例（仅 kill 对应 sessionId）
    for (const [id, record] of this.records.entries()) {
      if (!activeSet.has(id)) {
        record.dispose();
        this.records.delete(id);
      }
    }

    // 2. 创建新终端或按 nonce 重启指定终端
    for (const session of sessions) {
      const existing = this.records.get(session.id);
      if (existing && (existing.nonce !== session.nonce || existing.profileId !== session.profileId)) {
        existing.dispose();
        this.records.delete(session.id);
      }

      const targetInfo = this.resolveTargetHost(session.id, activeTerminalByRegion, hostElements);
      if (!this.records.has(session.id)) {
        const created = this.createRecord(session, targetInfo.host, targetInfo.region);
        this.records.set(session.id, created);
      } else {
        this.attachRecord(this.records.get(session.id)!, targetInfo.host, targetInfo.region);
      }
    }
  }

  disposeAll(): void {
    for (const record of this.records.values()) {
      record.dispose();
    }
    this.records.clear();
  }

  private resolveTargetHost(
    id: string,
    activeTerminalByRegion: Record<DockRegionId, string | null>,
    hostElements: Record<DockRegionId, TerminalElementLike | null>,
  ): {host: TerminalElementLike; region: DockRegionId | null} {
    const regions: readonly DockRegionId[] = ['left', 'right', 'bottom'];
    for (const region of regions) {
      if (activeTerminalByRegion[region] === id && hostElements[region]) {
        return {host: hostElements[region]!, region};
      }
    }
    return {host: this.parking, region: null};
  }

  private attachRecord(
    record: TerminalRuntimeRecord,
    targetHost: TerminalElementLike,
    targetRegion: DockRegionId | null,
  ): void {
    const isVisible = targetRegion !== null;
    const prevRegion = record.currentRegion;
    const parentChanged = record.mount.parentElement !== targetHost;

    // 跨区 DOM 迁入前记录 xterm 滚动位置，避免浏览器重排清零滚动条
    const viewport = parentChanged ? record.mount.querySelector?.('.xterm-viewport') ?? null : null;
    const savedScrollTop = viewport ? viewport.scrollTop : null;
    const wasAtBottom = viewport
      ? viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 4
      : false;

    if (parentChanged) {
      targetHost.appendChild(record.mount);
    }
    record.mount.hidden = !isVisible;
    record.currentRegion = targetRegion;

    if (viewport && savedScrollTop !== null && isVisible) {
      viewport.scrollTop = wasAtBottom ? viewport.scrollHeight : savedScrollTop;
    }

    if (isVisible && (parentChanged || prevRegion !== targetRegion)) {
      record.scheduleFit();
    }
  }

  private createRecord(
    session: TerminalSessionMeta,
    initialHost: TerminalElementLike,
    initialRegion: DockRegionId | null,
  ): TerminalRuntimeRecord {
    const mount = this.deps.createContainer();
    mount.className = 'xterm-mount';
    mount.dataset.terminalId = session.id;
    mount.hidden = initialRegion === null;
    initialHost.appendChild(mount);

    const termBridge = this.termBridge;
    const term = this.deps.createTerm({
      cursorBlink: true,
      fontSize: 12.5,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
      theme: buildXtermTheme(this.theme),
    });
    const fitAddon = this.deps.createFitAddon();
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

    this.onStatusChange(session.id, 'starting');

    if (!this.deps.platform.startsWith('Mac') && term.attachCustomKeyEventHandler) {
      term.attachCustomKeyEventHandler(event => {
        if (event.type !== 'keydown' || !event.ctrlKey || event.altKey || event.metaKey) return true;
        const key = event.key.toLowerCase();
        if (key === 'v') return false; // 让浏览器的 paste 事件交给 xterm 处理
        if (key !== 'c') return true;
        if (!term.hasSelection?.()) return !event.shiftKey;

        event.preventDefault();
        const selection = term.getSelection?.() ?? '';
        const clearSelection = () => {
          if (!disposed && term.getSelection?.() === selection) term.clearSelection?.();
        };
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          void navigator.clipboard.writeText(selection).then(clearSelection)
            .catch(() => this.onNotify('复制终端选区失败', 'err'));
        } else if (typeof document !== 'undefined' && document.execCommand('copy')) {
          clearSelection();
        } else {
          this.onNotify('复制终端选区失败', 'err');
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
      this.deps.clearTimeout(fitTimer);
      if (fitFrame !== undefined) this.deps.cancelAnimationFrame(fitFrame);
      fitFrame = this.deps.requestAnimationFrame(() => {
        fitFrame = undefined;
        fit();
      });
    };

    fit();
    lastCols = term.cols;
    lastRows = term.rows;

    const resizeObserver = this.deps.createResizeObserver(() => {
      this.deps.clearTimeout(fitTimer);
      if (mount.clientWidth === 0 || mount.clientHeight === 0) return;
      fitTimer = this.deps.setTimeout(scheduleFit, 80);
    });
    resizeObserver.observe(mount);

    void termBridge
      .spawn({
        cols: term.cols,
        rows: term.rows,
        profileId: session.profileId,
      })
      .then(spawned => {
        if (disposed) {
          void termBridge.kill(spawned.id).catch(() => undefined);
          return;
        }
        sessionId = spawned.id;
        this.onStatusChange(session.id, 'connected');
        disposeData = termBridge.onData(spawned.id, chunk => term.write(chunk));
        disposeExit = termBridge.onExit(spawned.id, code => {
          sessionId = null;
          this.onStatusChange(session.id, 'exited', code);
          term.writeln(`\r\n[进程已退出，代码 ${code}]`);
        });
        resizeSession();
      })
      .catch(error => {
        if (disposed) return;
        const msg = error instanceof Error ? error.message : '启动终端失败';
        this.onStatusChange(session.id, 'error');
        term.writeln(`\r\n[启动失败] ${msg}`);
        this.onNotify(msg, 'err');
      });

    return {
      id: session.id,
      profileId: session.profileId,
      nonce: session.nonce,
      mount,
      term,
      currentRegion: initialRegion,
      getPtySessionId: () => (disposed ? null : sessionId),
      scheduleFit,
      setTheme: nextTheme => {
        term.options.theme = buildXtermTheme(nextTheme);
      },
      dispose: () => {
        disposed = true;
        resizeObserver.disconnect();
        this.deps.clearTimeout(fitTimer);
        if (fitFrame !== undefined) this.deps.cancelAnimationFrame(fitFrame);
        inputDisp.dispose();
        disposeData?.();
        disposeExit?.();
        if (sessionId) void termBridge.kill(sessionId).catch(() => undefined);
        term.dispose();
        mount.remove();
      },
    };
  }
}

export function TerminalSessionPool({
  sessions,
  activeTerminalByRegion,
  hostElements,
  capabilities,
  theme,
  profilesReady,
  onSessionStatusChange,
  onNotify,
  onPoolReady,
}: TerminalSessionPoolProps) {
  const bridge = useStudioBridge();
  const parkingRef = useRef<HTMLDivElement | null>(null);
  const managerRef = useRef<TerminalPoolManager | null>(null);
  const statusCbRef = useRef(onSessionStatusChange);
  statusCbRef.current = onSessionStatusChange;
  const notifyCbRef = useRef(onNotify);
  notifyCbRef.current = onNotify;
  const poolReadyCbRef = useRef(onPoolReady);
  poolReadyCbRef.current = onPoolReady;
  const themeRef = useRef(theme);
  themeRef.current = theme;

  const canTerminal = Boolean(capabilities?.canTerminal && bridge.terminal);

  useEffect(() => {
    if (!canTerminal || !bridge.terminal || !parkingRef.current) return;
    const manager = new TerminalPoolManager({
      termBridge: bridge.terminal,
      parking: parkingRef.current as unknown as TerminalElementLike,
      theme: themeRef.current,
      onStatusChange: (id, status, code) => statusCbRef.current(id, status, code),
      onNotify: (msg, tone) => notifyCbRef.current(msg, tone),
    });
    managerRef.current = manager;
    poolReadyCbRef.current?.({
      writeToSession: (termId, text) => manager.writeToSession(termId, text),
      isSessionConnected: termId => manager.isSessionConnected(termId),
    });
    return () => {
      poolReadyCbRef.current?.(null);
      manager.disposeAll();
      if (managerRef.current === manager) managerRef.current = null;
    };
  }, [canTerminal, bridge.terminal]);

  useEffect(() => {
    if (!canTerminal || !profilesReady || !managerRef.current) return;
    managerRef.current.sync(
      sessions,
      activeTerminalByRegion,
      hostElements as unknown as Record<DockRegionId, TerminalElementLike | null>,
    );
  }, [canTerminal, profilesReady, sessions, activeTerminalByRegion, hostElements]);

  useEffect(() => {
    managerRef.current?.setTheme(theme);
  }, [theme]);

  return <div ref={parkingRef} className="terminal-parking-pool" hidden aria-hidden="true" />;
}

export function TerminalQuickCommandsView({onNotify}: TerminalQuickCommandsViewProps) {
  const copyCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      onNotify(`已复制命令：${cmd}`, 'ok');
    } catch {
      onNotify(`请手动复制：${cmd}`, 'err');
    }
  };

  return (
    <div className="terminal-placeholder">
      <div className="muted" style={{fontSize: 12.5}}>
        桌面端内置 PTY 终端可同时运行多个系统登录 Shell 与自定义 CLI 配置档。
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
  );
}

/**
 * 向后兼容的单实例底部终端封装组件（内部复用 TerminalSessionPool 与 TerminalProfileModal）。
 */
export function BottomTerminalPanel({
  capabilities,
  theme,
  visible,
  onClose,
  onNotify,
}: BottomTerminalPanelProps) {
  const bridge = useStudioBridge();
  const canTerminal = Boolean(capabilities?.canTerminal && bridge.terminal);
  const [hostEl, setHostEl] = useState<HTMLDivElement | null>(null);
  const [profiles, setProfiles] = useState<TerminalProfile[]>(FALLBACK_PROFILES);
  const [profilesReady, setProfilesReady] = useState<boolean>(!bridge.terminal?.listProfiles);
  const [selectedProfileId, setSelectedProfileId] = useState<string>(() =>
    readStoredTerminalProfileId(typeof window !== 'undefined' ? window.localStorage : null),
  );
  const [nonce, setNonce] = useState<number>(0);
  const [status, setStatus] = useState<TerminalSessionStatus>('starting');
  const [exitCode, setExitCode] = useState<number | undefined>(undefined);
  const [showProfileModal, setShowProfileModal] = useState(false);

  useEffect(() => {
    writeStoredTerminalProfileId(
      typeof window !== 'undefined' ? window.localStorage : null,
      selectedProfileId,
    );
  }, [selectedProfileId]);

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
        if (!cancelled) setSelectedProfileId('shell');
      })
      .finally(() => {
        if (!cancelled) setProfilesReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [canTerminal, bridge.terminal]);

  const statusText =
    status === 'starting'
      ? 'PTY 启动中…'
      : status === 'connected'
        ? 'PTY 已连接'
        : status === 'exited'
          ? `已退出 (${exitCode ?? 0})`
          : '启动失败';

  const sessions: TerminalSessionMeta[] = canTerminal
    ? [{id: 'legacy-bottom', profileId: selectedProfileId, title: 'Shell', status, exitCode, nonce}]
    : [];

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
                onClick={() => setNonce(n => n + 1)}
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
        <div ref={setHostEl} className="dock-terminal-host" />
      ) : (
        <TerminalQuickCommandsView onNotify={onNotify} />
      )}

      {canTerminal && (
        <TerminalSessionPool
          sessions={sessions}
          activeTerminalByRegion={{left: null, right: null, bottom: visible ? 'legacy-bottom' : null}}
          hostElements={{left: null, right: null, bottom: hostEl}}
          capabilities={capabilities}
          theme={theme}
          profilesReady={profilesReady}
          onSessionStatusChange={(_id, nextStatus, code) => {
            setStatus(nextStatus);
            setExitCode(code);
          }}
          onNotify={onNotify}
        />
      )}

      {showProfileModal && (
        <TerminalProfileModal
          profiles={profiles}
          onSaveProfiles={async nextProfiles => {
            if (!bridge.terminal?.saveProfiles) {
              setProfiles(nextProfiles);
              return nextProfiles;
            }
            const saved = await bridge.terminal.saveProfiles(nextProfiles);
            setProfiles(saved);
            if (!saved.some(p => p.id === selectedProfileId)) {
              setSelectedProfileId(saved.find(p => p.id === 'shell')?.id ?? saved[0]?.id ?? 'shell');
            }
            return saved;
          }}
          onClose={() => setShowProfileModal(false)}
          onNotify={onNotify}
        />
      )}
    </section>
  );
}
