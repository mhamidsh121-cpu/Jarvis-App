import {useEffect, useState} from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{outcome: 'accepted' | 'dismissed'; platform: string}>;
}

export type InstallPlatform = 'android' | 'ios' | 'desktop';

export interface InstallPlatformInfo {
  platform: InstallPlatform;
  isIOS: boolean;
  isAndroid: boolean;
  isInstalled: boolean;
  isInIframe: boolean;
}

/**
 * Pure helper to classify the user's device and install context cleanly.
 */
export function detectInstallPlatform(
  userAgent: string,
  isStandalone: boolean,
  isInIframe: boolean
): InstallPlatformInfo {
  const ua = (userAgent || '').toLowerCase();
  const isIOS = /iphone|ipad|ipod/.test(ua);
  const isAndroid = /android/.test(ua);
  const platform: InstallPlatform = isIOS
    ? 'ios'
    : isAndroid
      ? 'android'
      : 'desktop';
  return {
    platform,
    isIOS,
    isAndroid,
    isInstalled: Boolean(isStandalone),
    isInIframe: Boolean(isInIframe),
  };
}

// Module-level singleton capture so `beforeinstallprompt` is NEVER missed before React mounts
let capturedDeferredPrompt: BeforeInstallPromptEvent | null = null;
let capturedIsInstalled = false;
let initializedGlobalCapture = false;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

export function initPWAInstallCapture(): void {
  if (initializedGlobalCapture || typeof window === 'undefined') return;
  initializedGlobalCapture = true;

  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as unknown as {standalone?: boolean}).standalone === true;
  capturedIsInstalled = Boolean(isStandalone);

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    capturedDeferredPrompt = e as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    capturedIsInstalled = true;
    capturedDeferredPrompt = null;
    notifyListeners();
  });
}

function readCurrentPlatformInfo(): InstallPlatformInfo {
  if (typeof window === 'undefined') {
    return {
      platform: 'desktop',
      isIOS: false,
      isAndroid: false,
      isInstalled: false,
      isInIframe: false,
    };
  }
  const isStandalone =
    capturedIsInstalled ||
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as unknown as {standalone?: boolean}).standalone === true;
  let inIframe = false;
  try {
    inIframe = window.self !== window.top;
  } catch {
    inIframe = true;
  }
  return detectInstallPlatform(
    window.navigator?.userAgent || '',
    isStandalone,
    inIframe
  );
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(() => {
      initPWAInstallCapture();
      return capturedDeferredPrompt;
    });
  const [platformInfo, setPlatformInfo] = useState<InstallPlatformInfo>(() =>
    readCurrentPlatformInfo()
  );

  useEffect(() => {
    initPWAInstallCapture();
    const sync = () => {
      setDeferredPrompt(capturedDeferredPrompt);
      setPlatformInfo(readCurrentPlatformInfo());
    };
    listeners.add(sync);
    sync();

    const mq = window.matchMedia?.('(display-mode: standalone)');
    const onMqChange = () => sync();
    mq?.addEventListener?.('change', onMqChange);

    return () => {
      listeners.delete(sync);
      mq?.removeEventListener?.('change', onMqChange);
    };
  }, []);

  const install = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const promptEvent = capturedDeferredPrompt || deferredPrompt;
    if (!promptEvent) return 'unavailable';
    try {
      await promptEvent.prompt();
      const {outcome} = await promptEvent.userChoice;
      if (outcome === 'accepted') {
        capturedIsInstalled = true;
        capturedDeferredPrompt = null;
        notifyListeners();
        return 'accepted';
      }
      return 'dismissed';
    } catch {
      return 'unavailable';
    }
  };

  const directAppUrl =
    typeof window !== 'undefined' ? window.location.origin : '';

  const copyInstallLink = async (): Promise<boolean> => {
    if (!directAppUrl) return false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(directAppUrl);
        return true;
      }
    } catch {
      // Fallback below
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = directAppUrl;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  const shareInstallLink = async (): Promise<'shared' | 'copied' | 'failed'> => {
    if (!directAppUrl) return 'failed';
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'J.A.R.V.I.S. — Personal AI Assistant',
          text: 'J.A.R.V.I.S. AI Assistant ko apne phone par install karein:',
          url: directAppUrl,
        });
        return 'shared';
      } catch {
        // User cancelled or share unavailable — fall back to clipboard copy
      }
    }
    const copied = await copyInstallLink();
    return copied ? 'copied' : 'failed';
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled: platformInfo.isInstalled,
    isIOS: platformInfo.isIOS,
    isAndroid: platformInfo.isAndroid,
    platform: platformInfo.platform,
    isInIframe: platformInfo.isInIframe,
    directAppUrl,
    install,
    copyInstallLink,
    shareInstallLink,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}
