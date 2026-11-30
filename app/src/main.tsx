import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {StudioApp, StudioBridgeProvider} from '../../studio-ui/src/index';
import '../../studio-ui/src/styles/studio.css';
import {createTauriStudioBridge} from './bridge/tauriBridge';

const bridge = createTauriStudioBridge();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StudioBridgeProvider bridge={bridge}>
      <StudioApp />
    </StudioBridgeProvider>
  </StrictMode>,
);
