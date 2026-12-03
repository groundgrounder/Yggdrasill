import type {HostCapabilities} from '../../../studio-ui/src/bridge/types';
import type {
  DockRegionId,
  TerminalSessionMeta,
  TerminalSessionStatus,
} from '../../../studio-ui/src/types/studio';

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

// 纯静态 Web 体验版极简终端空桩：彻底剥离 @xterm/* 依赖，不破坏 studio-ui 既有源码守卫。
export function BottomTerminalPanel(_props: BottomTerminalPanelProps) {
  return null;
}

export function TerminalSessionPool(_props: TerminalSessionPoolProps) {
  return null;
}

export function TerminalQuickCommandsView(_props: TerminalQuickCommandsViewProps) {
  return null;
}
