import {createContext, useContext, type ReactNode} from 'react';
import type {StudioBridge} from './types';

const StudioBridgeContext = createContext<StudioBridge | null>(null);

export interface StudioBridgeProviderProps {
  bridge: StudioBridge;
  children: ReactNode;
}

export function StudioBridgeProvider({bridge, children}: StudioBridgeProviderProps) {
  return (
    <StudioBridgeContext.Provider value={bridge}>
      {children}
    </StudioBridgeContext.Provider>
  );
}

export function useStudioBridge(): StudioBridge {
  const bridge = useContext(StudioBridgeContext);
  if (!bridge) {
    throw new Error('useStudioBridge 必须在 StudioBridgeProvider 内调用');
  }
  return bridge;
}
