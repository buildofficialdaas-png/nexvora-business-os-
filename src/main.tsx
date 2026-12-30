import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { GlobalErrorBoundary } from './components/GlobalErrorBoundary';
import { ThemeProvider } from './context/ThemeContext';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <GlobalErrorBoundary>
    <ThemeProvider>
      <App />
    </ThemeProvider>
  </GlobalErrorBoundary>
);

// Service worker: in production vite-plugin-pwa (Workbox) generates /sw.js and registers it
// automatically (registerType: 'autoUpdate'). In development we make sure no stale worker lingers.
if (typeof window !== 'undefined' && 'serviceWorker' in navigator && import.meta.env.DEV) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    for (const registration of registrations) {
      registration.unregister();
    }
  });
  if ('caches' in window) {
    caches.keys().then((keys) => {
      for (const k of keys) {
        caches.delete(k);
      }
    });
  }
}
