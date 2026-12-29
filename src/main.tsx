import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {initPWAInstallCapture} from './hooks/usePWAInstall.ts';
import './index.css';

// Capture browser beforeinstallprompt immediately (before React mounts) so 1-tap Install is never missed
initPWAInstallCapture();

// Register PWA Service Worker for instant installability & offline readiness
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  try {
    registerSW({immediate: true});
  } catch {
    // Ignore SW registration failure in restricted sandboxes
  }
}

// Tier 1 Google Maps Platform quota defense (Demo Key)
if (typeof window !== 'undefined') {
  (window as unknown as {gm_authFailure?: () => void}).gm_authFailure = () => {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  };
  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    origConsoleError.apply(console, args);
    const msg = args.map((a) => String(a)).join(' ');
    if (
      msg.includes('OverQuotaMapError') ||
      msg.includes('QuotaExceededError')
    ) {
      window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    }
  };
}

createRoot(document.getElementById('root')!).render(<App />);
