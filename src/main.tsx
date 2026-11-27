import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import { listenForInstall } from './lib/install';
import { startSync } from './lib/sync';
import { isTv, startTvMode } from './lib/tv';

listenForInstall();
startSync();
if (isTv()) startTvMode();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Ask the browser to keep this app's storage (Halls, Heimdall's Watch, ratings) instead of clearing it under pressure.
navigator.storage?.persist?.().catch(() => {});

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
