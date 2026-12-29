import React, {useCallback, useEffect, useState} from 'react';
import {
  Check,
  Copy,
  Download,
  Monitor,
  Share2,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import {useOnlineStatus, usePWAInstall} from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  /** Only set true on ONE primary mounted instance (e.g. header) to respond to voice "install app" commands */
  listenForGlobalTrigger?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  listenForGlobalTrigger = false,
}) => {
  const {
    isInstallable,
    isInstalled,
    platform,
    isInIframe,
    directAppUrl,
    install,
    copyInstallLink,
    shareInstallLink,
  } = usePWAInstall();

  const [showGuide, setShowGuide] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handlePrimaryClick = useCallback(async () => {
    setStatusMessage(null);
    if (isInstallable) {
      setInstalling(true);
      const outcome = await install();
      setInstalling(false);
      if (outcome === 'accepted') {
        setShowGuide(false);
        return;
      }
      if (outcome === 'dismissed') {
        setStatusMessage(
          'Install cancel ho gaya — dobara click kar ke kabhi bhi install kar sakte hain.'
        );
        return;
      }
    }
    setShowGuide(true);
  }, [install, isInstallable]);

  useEffect(() => {
    if (!listenForGlobalTrigger) return;
    const onVoiceInstall = () => {
      if (isInstalled) return;
      void handlePrimaryClick();
    };
    window.addEventListener('jarvis-open-install-guide', onVoiceInstall);
    return () => {
      window.removeEventListener('jarvis-open-install-guide', onVoiceInstall);
    };
  }, [handlePrimaryClick, isInstalled, listenForGlobalTrigger]);

  // Automatically suppress button when already running as an installed standalone app
  if (isInstalled) {
    return null;
  }

  const handleCopy = async () => {
    const ok = await copyInstallLink();
    if (ok) {
      setCopied(true);
      setStatusMessage('App link copy ho gaya! Chrome ya Safari mein paste kar ke 1 tap mein install karein.');
      window.setTimeout(() => setCopied(false), 2600);
    }
  };

  const handleShare = async () => {
    const res = await shareInstallLink();
    if (res === 'shared') {
      setStatusMessage('Link share kar diya gaya!');
    } else if (res === 'copied') {
      setCopied(true);
      setStatusMessage('App link copy ho gaya — phone browser mein open kar ke Install dabayein.');
      window.setTimeout(() => setCopied(false), 2600);
    }
  };

  return (
    <>
      <button
        type="button"
        data-testid={listenForGlobalTrigger ? 'header-download-app-btn' : 'drawer-download-app-btn'}
        onClick={() => void handlePrimaryClick()}
        disabled={installing}
        aria-label="Download and Install Jarvis App"
        title="Download J.A.R.V.I.S. App"
        className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full border font-medium transition-colors cursor-pointer ${
          isInstallable
            ? 'border-[#00D8FF]/50 bg-[#0284C7] dark:bg-[#00D8FF]/20 text-white dark:text-[#7CEEFF] hover:bg-[#0369A1] dark:hover:bg-[#00D8FF]/30 shadow-[0_0_16px_rgba(0,216,255,0.18)]'
            : 'border-[#0284C7]/25 dark:border-[#00D8FF]/25 bg-white/70 dark:bg-[#081526]/75 text-[#0F172A] dark:text-[#8BEBFF] hover:bg-[#0284C7]/10 dark:hover:bg-[#00D8FF]/15'
        } ${compact ? 'px-3.5 py-2 text-xs' : 'px-4 py-2.5 text-sm'}`}
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>
          {installing
            ? 'Installing...'
            : isInstallable
              ? 'Install App'
              : 'Download App'}
        </span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="jarvis-download-title"
          data-testid="pwa-install-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowGuide(false);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-[#0284C7]/25 dark:border-[#00D8FF]/25 bg-white dark:bg-[#071324] p-5 sm:p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src="/pwa-192x192.png"
                  alt="J.A.R.V.I.S. App Icon"
                  className="h-12 w-12 shrink-0 rounded-xl border border-[#00D8FF]/30 bg-[#030812] p-1"
                />
                <div className="min-w-0">
                  <h3
                    id="jarvis-download-title"
                    className="font-display text-base font-semibold tracking-wide text-[#0F172A] dark:text-[#E8F7FF]"
                  >
                    Download J.A.R.V.I.S. App
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-[#8FB4CE]">
                    1-Tap Home Screen App · Fast &amp; Offline Ready
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close download modal"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 dark:text-[#7FAAC4] hover:bg-slate-100 dark:hover:bg-[#00D8FF]/15 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Instant 1-tap button if native browser prompt is available */}
            {isInstallable && (
              <button
                type="button"
                onClick={() => void handlePrimaryClick()}
                className="mt-4 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#0284C7] dark:bg-[#00D8FF] px-4 py-2.5 text-sm font-semibold text-white dark:text-[#03101E] hover:opacity-95 transition-opacity cursor-pointer"
              >
                <Download className="h-4 w-4" />
                <span>Install J.A.R.V.I.S. Now (1-Tap)</span>
              </button>
            )}

            {/* Embedded preview notice with 1-tap Copy / Share direct link */}
            {isInIframe && !isInstallable && (
              <div className="mt-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-900 dark:text-amber-100">
                <p className="font-semibold">
                  Direct Browser mein open kar ke 1-Tap Install karein:
                </p>
                <p className="mt-1 leading-relaxed opacity-90">
                  Preview frame ke andar browser ka Install button lock hota hai.
                  Neeche se link copy ya share kar ke phone Chrome / Safari mein open
                  karein — foran <strong>Install App</strong> aa jayega.
                </p>
              </div>
            )}

            {/* Auto-tailored 2-step guide for user's exact device */}
            <div className="mt-4 rounded-xl border border-slate-200 dark:border-[#00D8FF]/15 bg-slate-50 dark:bg-[#0B1B31]/80 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#0284C7] dark:text-[#5CE6FF]">
                {platform === 'desktop' ? (
                  <Monitor className="h-3.5 w-3.5" />
                ) : (
                  <Smartphone className="h-3.5 w-3.5" />
                )}
                <span>
                  {platform === 'ios'
                    ? 'iPhone / iPad (Safari)'
                    : platform === 'android'
                      ? 'Android Phone (Chrome / Edge)'
                      : 'Android, iPhone ya Laptop par Install'}
                </span>
              </div>

              {platform === 'ios' ? (
                <ol className="mt-2.5 space-y-2 text-xs sm:text-sm text-slate-700 dark:text-[#C9E2F5]">
                  <li>
                    <strong>1.</strong> Safari ke neeche <strong>Share (↑)</strong>{' '}
                    button par tap karein.
                  </li>
                  <li>
                    <strong>2.</strong> Neeche scroll kar ke{' '}
                    <strong>Add to Home Screen</strong> par tap karein aur{' '}
                    <strong>Add</strong> daba dein.
                  </li>
                </ol>
              ) : platform === 'android' ? (
                <ol className="mt-2.5 space-y-2 text-xs sm:text-sm text-slate-700 dark:text-[#C9E2F5]">
                  <li>
                    <strong>1.</strong> Chrome ke upar right side{' '}
                    <strong>3-dots (⋮)</strong> menu par tap karein.
                  </li>
                  <li>
                    <strong>2.</strong> <strong>Install app</strong> ya{' '}
                    <strong>Add to Home screen</strong> par tap karein — J.A.R.V.I.S.
                    direct aapke phone apps mein download ho jayega!
                  </li>
                </ol>
              ) : (
                <ol className="mt-2.5 space-y-2 text-xs sm:text-sm text-slate-700 dark:text-[#C9E2F5]">
                  <li>
                    <strong>Laptop / PC:</strong> Address bar ke right side{' '}
                    <strong>Install icon (⊕)</strong> par click karein ya{' '}
                    <strong>⋮ → Install Jarvis</strong> select karein.
                  </li>
                  <li>
                    <strong>Phone (Android / iPhone):</strong> Neeche se{' '}
                    <strong>Link Copy / Share</strong> kar ke phone browser mein open
                    karein aur <strong>Install App</strong> /{' '}
                    <strong>Add to Home Screen</strong> tap karein.
                  </li>
                </ol>
              )}
            </div>

            {/* Direct Link Copy & Share Actions */}
            {directAppUrl && (
              <div className="mt-4 flex flex-col sm:flex-row gap-2">
                <button
                  type="button"
                  data-testid="pwa-copy-link-btn"
                  onClick={() => void handleCopy()}
                  className="flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl border border-[#0284C7]/30 dark:border-[#00D8FF]/30 bg-[#0284C7]/10 dark:bg-[#00D8FF]/10 px-3.5 py-2 text-xs font-semibold text-[#0369A1] dark:text-[#7CEEFF] hover:bg-[#0284C7]/15 dark:hover:bg-[#00D8FF]/20 transition-colors cursor-pointer"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copied ? 'Link Copied!' : 'Copy Direct Link'}</span>
                </button>
                <button
                  type="button"
                  data-testid="pwa-share-link-btn"
                  onClick={() => void handleShare()}
                  className="flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/70 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700/70 transition-colors cursor-pointer"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>Share to Phone</span>
                </button>
              </div>
            )}

            {statusMessage && (
              <p
                role="status"
                className="mt-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300"
              >
                {statusMessage}
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="pointer-events-none fixed left-1/2 top-[62px] z-30 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-amber-500/35 bg-amber-950/90 px-3 py-1 text-[11px] font-medium text-amber-100 shadow-sm backdrop-blur-md"
    >
      <WifiOff className="h-3 w-3 shrink-0 text-amber-400" />
      <span className="truncate">
        Offline Mode — Call, SMS, Flashlight, Camera &amp; Local Media active
      </span>
    </div>
  );
};
