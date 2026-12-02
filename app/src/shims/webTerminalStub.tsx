import type {HostCapabilities} from '../../../studio-ui/src/bridge/types';

export interface BottomTerminalPanelProps {
  capabilities: HostCapabilities | null;
  theme: 'dark' | 'light';
  visible: boolean;
  onClose: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err') => void;
}

// 纯静态 Web 体验版极简终端空桩：彻底剥离 @xterm/* 依赖，不破坏 studio-ui 既有源码守卫。
export function BottomTerminalPanel(_props: BottomTerminalPanelProps) {
  return null;
}
