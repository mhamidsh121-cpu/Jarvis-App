import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import type {JarvisMood} from '../types';
import {
  detectBestFloatingTransport,
  drawFloatingHudCanvasFrame,
  getDocumentPiPDimensions,
  type FloatingTransportDescriptor,
} from '../utils/floatingHomeEngine';
import type {JarvisNativeAndroidBridge} from './useAndroidPermissions';

interface DocumentPictureInPictureApi {
  requestWindow: (options?: {width?: number; height?: number}) => Promise<Window>;
  window?: Window | null;
}

function getNativeBridge(): JarvisNativeAndroidBridge | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as {JarvisAndroidBridge?: JarvisNativeAndroidBridge})
    .JarvisAndroidBridge ?? null;
}

function getDocPiPApi(): DocumentPictureInPictureApi | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {documentPictureInPicture?: DocumentPictureInPictureApi};
  return w.documentPictureInPicture ?? null;
}

function copyStylesToPiPWindow(pipWin: Window) {
  try {
    // Copy all stylesheet links and inline styles so Tailwind classes render identically in the OS floating window
    Array.from(document.styleSheets).forEach((sheet) => {
      try {
        if (sheet.href) {
          const link = pipWin.document.createElement('link');
          link.rel = 'stylesheet';
          link.href = sheet.href;
          pipWin.document.head.appendChild(link);
        } else if (sheet.cssRules) {
          const style = pipWin.document.createElement('style');
          style.textContent = Array.from(sheet.cssRules)
            .map((r) => r.cssText)
            .join('\n');
          pipWin.document.head.appendChild(style);
        }
      } catch {
        // Ignore cross-origin stylesheet restrictions
      }
    });
    pipWin.document.documentElement.className = document.documentElement.className;
    pipWin.document.body.style.margin = '0';
    pipWin.document.body.style.background = '#040B16';
    pipWin.document.body.style.overflow = 'hidden';
    pipWin.document.title = 'J.A.R.V.I.S. · Home Screen Mode';
  } catch {
    // Fallback minimal styling
  }
}

export interface UseHomeScreenOverlayOptions {
  open: boolean;
  minimized: boolean;
  mood: JarvisMood;
  micMuted: boolean;
  currentCommand: string;
  currentAppLabel: string;
  whatsappStatus?: string;
  onPiPActionListen: () => void;
  onClosedFromOS: () => void;
}

export function useHomeScreenOverlay(options: UseHomeScreenOverlayOptions) {
  const {
    open,
    minimized,
    mood,
    micMuted,
    currentCommand,
    currentAppLabel,
    whatsappStatus,
    onPiPActionListen,
    onClosedFromOS,
  } = options;

  const [pipContainer, setPipContainer] = useState<HTMLElement | null>(null);
  const [osFloatingActive, setOsFloatingActive] = useState(false);
  const [osFloatingType, setOsFloatingType] = useState<
    'none' | 'native-android-overlay' | 'document-pip' | 'canvas-video-pip'
  >('none');
  const [overlayNotice, setOverlayNotice] = useState<string>('');

  const docPipWinRef = useRef<Window | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number>(0);
  const frameTickRef = useRef<number>(0);

  // Latest state ref for canvas animation loop
  const hudStateRef = useRef({
    mood,
    micMuted,
    currentCommand,
    currentAppLabel,
    whatsappStatus,
  });
  useEffect(() => {
    hudStateRef.current = {
      mood,
      micMuted,
      currentCommand,
      currentAppLabel,
      whatsappStatus,
    };
  }, [mood, micMuted, currentCommand, currentAppLabel, whatsappStatus]);

  const transport: FloatingTransportDescriptor = useMemo(() => {
    const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
    const hasNativeAndroidBridge = Boolean(getNativeBridge()?.startFloatingPanel);
    const hasDocumentPiP = Boolean(getDocPiPApi()?.requestWindow);
    const hasVideoPiP =
      isBrowser &&
      'pictureInPictureEnabled' in document &&
      Boolean((document as unknown as {pictureInPictureEnabled?: boolean}).pictureInPictureEnabled);
    const isAndroidDevice =
      typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);

    return detectBestFloatingTransport({
      hasNativeAndroidBridge,
      hasDocumentPiP,
      hasVideoPiP,
      isAndroidDevice,
    });
  }, []);

  const closeOsOverlay = useCallback(async () => {
    // 1. Close Native Android Overlay if running
    const bridge = getNativeBridge();
    if (bridge?.stopFloatingPanel && osFloatingType === 'native-android-overlay') {
      bridge.stopFloatingPanel();
    }

    // 2. Close Document PiP window
    if (docPipWinRef.current && !docPipWinRef.current.closed) {
      try {
        docPipWinRef.current.close();
      } catch {
        // Ignore
      }
    }
    docPipWinRef.current = null;
    setPipContainer(null);

    // 3. Close Canvas System Video PiP
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    if (typeof document !== 'undefined' && document.pictureInPictureElement) {
      try {
        await document.exitPictureInPicture();
      } catch {
        // Ignore
      }
    }
    if (videoRef.current) {
      try {
        videoRef.current.pause();
        const stream = videoRef.current.srcObject as MediaStream | null;
        stream?.getTracks().forEach((t) => t.stop());
        videoRef.current.srcObject = null;
        videoRef.current.remove();
      } catch {
        // Ignore
      }
      videoRef.current = null;
    }
    canvasRef.current = null;

    setOsFloatingActive(false);
    setOsFloatingType('none');
  }, [osFloatingType]);

  /**
   * Launches a REAL OS-level Home Screen floating window/overlay:
   * - Native Android APK: `SYSTEM_ALERT_WINDOW` (`JarvisFloatingPanelService.kt`)
   * - Desktop Chrome/Edge: `documentPictureInPicture.requestWindow()` (full interactive React portal!)
   * - Android Chrome/Mobile: Canvas-streamed System Picture-in-Picture with MediaSession mic trigger!
   */
  const launchOsHomeScreenOverlay = useCallback(async () => {
    setOverlayNotice('');
    const bridge = getNativeBridge();

    // PATH A: Native Android APK — True SYSTEM_ALERT_WINDOW Home Screen Overlay
    if (bridge?.startFloatingPanel) {
      const ok = bridge.startFloatingPanel();
      if (ok) {
        setOsFloatingActive(true);
        setOsFloatingType('native-android-overlay');
        setOverlayNotice(
          'Android Home Screen Overlay active! You can minimize Jarvis now — the floating panel stays working on your Home Screen.',
        );
        return true;
      }
      setOverlayNotice(
        'Enable "Display Over Other Apps" in Android Settings so Jarvis can float on your Home Screen.',
      );
      return false;
    }

    // PATH B: Document Picture-in-Picture (Real Interactive Always-On-Top OS Window!)
    const docPiP = getDocPiPApi();
    if (docPiP?.requestWindow) {
      try {
        if (docPipWinRef.current && !docPipWinRef.current.closed) {
          docPipWinRef.current.focus();
          return true;
        }
        const dims = getDocumentPiPDimensions(minimized);
        const pipWin = await docPiP.requestWindow({
          width: dims.width,
          height: dims.height,
        });
        copyStylesToPiPWindow(pipWin);
        const mount = pipWin.document.createElement('div');
        mount.id = 'jarvis-pip-root';
        mount.style.width = '100%';
        mount.style.height = '100%';
        pipWin.document.body.appendChild(mount);

        pipWin.addEventListener('pagehide', () => {
          docPipWinRef.current = null;
          setPipContainer(null);
          setOsFloatingActive(false);
          setOsFloatingType('none');
          onClosedFromOS();
        });

        docPipWinRef.current = pipWin;
        setPipContainer(mount);
        setOsFloatingActive(true);
        setOsFloatingType('document-pip');
        setOverlayNotice(
          'Popped out to OS Home Screen! Even if you minimize the browser, this floating Jarvis panel stays on top and interactive.',
        );
        return true;
      } catch (err) {
        // Fall through to Video PiP if Document PiP was blocked
        setOverlayNotice(
          `Could not open OS PiP window (${err instanceof Error ? err.message : 'blocked'}). Trying system PiP…`,
        );
      }
    }

    // PATH C: System Video Picture-in-Picture (Works on Android Chrome Home Screen!)
    if (
      typeof document !== 'undefined' &&
      'pictureInPictureEnabled' in document &&
      (document as unknown as {pictureInPictureEnabled?: boolean}).pictureInPictureEnabled
    ) {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 420;
        canvas.height = 260;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas unavailable');
        canvasRef.current = canvas;

        drawFloatingHudCanvasFrame(ctx, canvas.width, canvas.height, {
          ...hudStateRef.current,
          frameTick: 1,
        });

        const stream = canvas.captureStream(15);
        const video = document.createElement('video');
        video.srcObject = stream;
        video.muted = true;
        video.playsInline = true;
        video.style.position = 'fixed';
        video.style.width = '1px';
        video.style.height = '1px';
        video.style.opacity = '0.01';
        video.style.pointerEvents = 'none';
        document.body.appendChild(video);
        videoRef.current = video;

        await video.play();
        await video.requestPictureInPicture();

        // Register MediaSession handlers so tapping the Play/Next control on Android PiP triggers Jarvis Listen!
        if ('mediaSession' in navigator) {
          try {
            navigator.mediaSession.metadata = new MediaMetadata({
              title: 'J.A.R.V.I.S. Home Mode',
              artist: 'Tap Play to Speak Command',
              album: 'J.A.R.V.I.S. Assistant',
            });
            navigator.mediaSession.setActionHandler('play', () => {
              onPiPActionListen();
            });
            navigator.mediaSession.setActionHandler('pause', () => {
              onPiPActionListen();
            });
            navigator.mediaSession.setActionHandler('nexttrack', () => {
              onPiPActionListen();
            });
          } catch {
            // Ignore partial MediaSession support
          }
        }

        const renderLoop = () => {
          frameTickRef.current += 1;
          drawFloatingHudCanvasFrame(ctx, canvas.width, canvas.height, {
            ...hudStateRef.current,
            frameTick: frameTickRef.current,
          });
          rafRef.current = window.requestAnimationFrame(renderLoop);
        };
        renderLoop();

        video.addEventListener('leavepictureinpicture', () => {
          void closeOsOverlay();
        });

        setOsFloatingActive(true);
        setOsFloatingType('canvas-video-pip');
        setOverlayNotice(
          'System PiP Home Screen HUD active! Minimize Chrome now and Jarvis will stay floating on your Home Screen. (For full circular orb + cross-app taps on Android, install the included Android APK.)',
        );
        return true;
      } catch (err) {
        setOverlayNotice(
          `Browser blocked OS Picture-in-Picture (${err instanceof Error ? err.message : 'tap again'}). For permanent Android Home Screen floating overlay, build & install the included J.A.R.V.I.S. Android APK.`,
        );
        return false;
      }
    }

    setOverlayNotice(
      'This mobile browser restricts overlays outside the app. Install the included J.A.R.V.I.S. Android APK (android-wrapper) for a permanent Android Home Screen floating panel.',
    );
    return false;
  }, [closeOsOverlay, minimized, onClosedFromOS, onPiPActionListen]);

  // Resize real Document PiP OS window when user toggles Minimize (compact orb) <-> Expand!
  useEffect(() => {
    const pipWin = docPipWinRef.current;
    if (!pipWin || pipWin.closed) return;
    const dims = getDocumentPiPDimensions(minimized);
    try {
      pipWin.resizeTo(dims.width, dims.height);
    } catch {
      // Some window managers clamp resizeTo safely
    }
  }, [minimized]);

  // Sync live status to Native Android Overlay whenever mood/command/app changes
  useEffect(() => {
    if (!open) return;
    const bridge = getNativeBridge();
    if (bridge?.updateFloatingPanelState) {
      const label = micMuted
        ? 'Mic Muted'
        : mood === 'speaking'
          ? 'Speaking'
          : mood === 'listening' || mood === 'active'
            ? 'Listening'
            : 'Standby · Say Hey Jarvis';
      bridge.updateFloatingPanelState(label, currentCommand || 'Ready for command');
    }
  }, [open, mood, micMuted, currentCommand]);

  // When panel closes completely, shut down OS overlay cleanly
  useEffect(() => {
    if (!open && osFloatingActive) {
      void closeOsOverlay();
    }
  }, [open, osFloatingActive, closeOsOverlay]);

  // Auto-keep Native Android Overlay alive when app goes to background (minimized to Home Screen)
  useEffect(() => {
    if (!open) return;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        const bridge = getNativeBridge();
        if (bridge?.startFloatingPanel) {
          bridge.startFloatingPanel();
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [open]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (docPipWinRef.current && !docPipWinRef.current.closed) {
        try {
          docPipWinRef.current.close();
        } catch {
          // Ignore
        }
      }
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  return {
    transport,
    pipContainer,
    osFloatingActive,
    osFloatingType,
    overlayNotice,
    setOverlayNotice,
    launchOsHomeScreenOverlay,
    closeOsOverlay,
  };
}
