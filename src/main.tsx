import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Désactive tout ancien Service Worker si un existait auparavant (Phase A : pas de SW)
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  void navigator.serviceWorker
    .getRegistrations()
    .then((registrations) => {
      for (const reg of registrations) {
        void reg.unregister();
      }
    })
    .catch(() => {
      // Ignore les erreurs éventuelles de désenregistrement
    });
}

createRoot(document.getElementById('root')!).render(<App />);
