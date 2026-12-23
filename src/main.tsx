import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.DEV) {
    navigator.serviceWorker.getRegistrations().then((registrations) => {
      registrations.forEach((registration) => {
        void registration.unregister();
      });
    });
  } else {
    registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        if (registration) {
          window.setInterval(() => {
            void registration.update();
          }, 60 * 60 * 1000);
        }
      },
      onRegisterError(err) {
        console.warn('[PWA] Service worker registration skipped:', err);
      },
    });
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : String(reason ?? '');
    const lower = msg.toLowerCase();
    const isBenignAbortOrHmr =
      (reason instanceof DOMException && reason.name === 'AbortError') ||
      (reason instanceof Error && reason.name === 'AbortError') ||
      lower.includes('websocket') ||
      lower.includes('vite-hmr') ||
      lower.includes('resizeobserver') ||
      lower.includes('pending promise was never set');
    if (!isBenignAbortOrHmr) {
      console.warn('[AppSafeGuard] Prevented unhandled promise rejection crash:', reason);
    }
    event.preventDefault();
  });

  window.addEventListener('error', (event) => {
    const msg = String(event.message || '').toLowerCase();
    if (
      msg.includes('resizeobserver') ||
      msg.includes('websocket') ||
      msg.includes('script error') ||
      msg.includes('pending promise was never set')
    ) {
      event.preventDefault();
    }
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
