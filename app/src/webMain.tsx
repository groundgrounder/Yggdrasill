import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {StudioApp, StudioBridgeProvider} from '../../studio-ui/src/index';
import '../../studio-ui/src/styles/studio.css';
import {createWebStudioBridge} from './bridge/webBridge';

const bridge = createWebStudioBridge();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StudioBridgeProvider bridge={bridge}>
      <StudioApp />
    </StudioBridgeProvider>
  </StrictMode>,
);
