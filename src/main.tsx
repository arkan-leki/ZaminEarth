import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { loadLang } from './services/i18n';
import { savedSettings } from './services/settings';
import { askEarly, keepLoaded, worker } from './services/startup';

askEarly();
// After loading, so that it does not compete with the map. Not in development, where it would keep old files.
if (import.meta.env.PROD) {
  keepLoaded();
  window.addEventListener('load', () => worker()?.catch(() => {}));
}

// The visitor's language first, so that nothing shows in English and then changes.
loadLang(savedSettings().lang)
  .catch(() => {}) // offline: English texts are always there
  .finally(() =>
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
  );
