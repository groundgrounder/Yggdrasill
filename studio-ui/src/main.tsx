import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {StudioBridgeProvider} from './bridge/context';
import {createHttpStudioBridge} from './bridge/httpBridge';
import {StudioApp} from './App';
import './styles/studio.css';

const bridge = createHttpStudioBridge();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StudioBridgeProvider bridge={bridge}>
      <StudioApp />
    </StudioBridgeProvider>
  </StrictMode>,
);
