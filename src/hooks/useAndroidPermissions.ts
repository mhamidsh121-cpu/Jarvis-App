import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  evaluatePermissionDashboard,
  type PermissionDashboardSummary,
  type PermissionId,
  type PermissionRawState,
} from '../utils/androidPermissionEngine';

export interface JarvisNativeAndroidBridge {
  getAllPermissionStatuses?: () => string;
  requestFeaturePermission?: (permissionId: string) => boolean;
  openPermissionSettings?: (permissionId: string) => boolean;
  startFloatingPanel?: () => boolean;
  stopFloatingPanel?: () => boolean;
  minimizeFloatingPanel?: () => boolean;
  expandFloatingPanel?: () => boolean;
  updateFloatingPanelState?: (status: string, command: string) => boolean;
  getActiveScreenContext?: () => string;
  clickElementByText?: (query: string) => string;
  enterTextInField?: (text: string, fieldQuery: string) => string;
  scrollScreen?: (direction: string) => string;
  performGlobalAction?: (actionName: string) => string;
  openAppByPackage?: (packageName: string) => string;
  performWhatsAppStep?: (
    step: string,
    contactName: string,
    message: string,
    confirmed: boolean,
  ) => string;
  testAccessibility?: () => string;
  testFloatingWindow?: () => string;
  testNotificationAccess?: () => string;
  readRecentNotifications?: () => string;
  clearNotificationsWithApproval?: (approved: boolean) => boolean;
  startWakeService?: () => boolean;
  stopWakeService?: () => boolean;
  isWakeServiceRunning?: () => boolean;
}

export interface PermissionTestResult {
  id: 'microphone' | 'accessibility' | 'floating_window' | 'notification_listener';
  ok: boolean;
  detail: string;
  checkedAt: number;
}

export interface AndroidEnvironmentInfo {
  isNativeAndroidApk: boolean;
  sdkInt: number | null;
  androidRelease: string | null;
  accessibilityConnected: boolean;
  floatingPanelRunning: boolean;
}

function getNativeBridge(): JarvisNativeAndroidBridge | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {JarvisAndroidBridge?: JarvisNativeAndroidBridge};
  return w.JarvisAndroidBridge ?? null;
}

async function queryBrowserPermission(name: string): Promise<PermissionRawState> {
  if (typeof navigator === 'undefined') return 'unsupported';
  try {
    if ('permissions' in navigator && navigator.permissions?.query) {
      const res = await navigator.permissions.query({name: name as PermissionName});
      if (res.state === 'granted') return 'granted';
      if (res.state === 'denied') return 'permanently_denied';
      return 'prompt';
    }
  } catch {
    // Some browsers don't support querying microphone/camera/geolocation via Permissions API
  }
  return 'prompt';
}

export function useAndroidPermissions(options?: {
  onLaunchInAppFloatingPanel?: () => void;
  onOpenAndroidSetup?: () => void;
}) {
  const [rawStates, setRawStates] = useState<Partial<Record<PermissionId, PermissionRawState>>>({});
  const [envInfo, setEnvInfo] = useState<AndroidEnvironmentInfo>({
    isNativeAndroidApk: false,
    sdkInt: null,
    androidRelease: null,
    accessibilityConnected: false,
    floatingPanelRunning: false,
  });
  const [isRechecking, setIsRechecking] = useState(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<number>(Date.now());
  const [feedbackBanner, setFeedbackBanner] = useState<string>('');

  // Hardware & System Test States
  const [testResults, setTestResults] = useState<
    Partial<Record<PermissionTestResult['id'], PermissionTestResult>>
  >({});
  const [micTesting, setMicTesting] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const micStopRef = useRef<(() => void) | null>(null);

  const recheckAllPermissions = useCallback(async () => {
    setIsRechecking(true);
    try {
      const bridge = getNativeBridge();
      if (bridge?.getAllPermissionStatuses) {
        try {
          const parsed = JSON.parse(bridge.getAllPermissionStatuses()) as {
            sdkInt?: number;
            androidRelease?: string;
            accessibilityServiceConnected?: boolean;
            floatingPanelRunning?: boolean;
            statuses?: Partial<Record<PermissionId, PermissionRawState>>;
          };
          setEnvInfo({
            isNativeAndroidApk: true,
            sdkInt: parsed.sdkInt ?? null,
            androidRelease: parsed.androidRelease ?? null,
            accessibilityConnected: Boolean(parsed.accessibilityServiceConnected),
            floatingPanelRunning: Boolean(parsed.floatingPanelRunning),
          });
          setRawStates(parsed.statuses ?? {});
          setLastCheckedAt(Date.now());
          return;
        } catch {
          // Fall through to browser inspection if JSON parse fails
        }
      }

      // Honest Web / PWA live inspection (never fakes Android native permissions!)
      const [mic, cam, geo] = await Promise.all([
        queryBrowserPermission('microphone'),
        queryBrowserPermission('camera'),
        queryBrowserPermission('geolocation'),
      ]);

      let notifState: PermissionRawState = 'unsupported';
      if (typeof window !== 'undefined' && 'Notification' in window) {
        if (Notification.permission === 'granted') notifState = 'granted';
        else if (Notification.permission === 'denied') notifState = 'permanently_denied';
        else notifState = 'prompt';
      }

      const hasGetDisplayMedia =
        typeof navigator !== 'undefined' &&
        Boolean(navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices);

      const hasWebBluetooth =
        typeof navigator !== 'undefined' && 'bluetooth' in navigator;

      const hasFilePicker =
        typeof window !== 'undefined' && typeof document !== 'undefined';

      setEnvInfo({
        isNativeAndroidApk: false,
        sdkInt: null,
        androidRelease: null,
        accessibilityConnected: false,
        floatingPanelRunning: false,
      });

      setRawStates({
        microphone: mic,
        accessibility: 'native_apk_required',
        floating_window: 'granted', // In-app floating panel works in web; system-wide overlay noted in description
        notifications: notifState,
        notification_listener: 'native_apk_required',
        contacts: 'granted', // Jarvis built-in Contacts Book works locally; native phonebook noted
        camera: cam,
        gallery: hasFilePicker ? 'granted' : 'unsupported',
        location: geo,
        bluetooth: hasWebBluetooth ? 'prompt' : 'native_apk_required',
        background_service: 'native_apk_required',
        battery_optimization: 'native_apk_required',
        usage_access: 'native_apk_required',
        modify_system_settings: 'native_apk_required',
        screen_capture: hasGetDisplayMedia ? 'prompt' : 'unsupported',
      });
      setLastCheckedAt(Date.now());
    } finally {
      setIsRechecking(false);
    }
  }, []);

  // Recheck automatically on mount AND whenever user returns from Settings (focus / visibilitychange / native event)
  useEffect(() => {
    void recheckAllPermissions();

    const handleReturnFromSettings = () => {
      if (document.visibilityState === 'visible') {
        void recheckAllPermissions();
      }
    };
    const handleNativeUpdate = () => {
      void recheckAllPermissions();
    };

    document.addEventListener('visibilitychange', handleReturnFromSettings);
    window.addEventListener('focus', handleNativeUpdate);
    window.addEventListener('jarvis-permissions-updated', handleNativeUpdate);

    return () => {
      document.removeEventListener('visibilitychange', handleReturnFromSettings);
      window.removeEventListener('focus', handleNativeUpdate);
      window.removeEventListener('jarvis-permissions-updated', handleNativeUpdate);
    };
  }, [recheckAllPermissions]);

  // Clean up live mic test on unmount
  useEffect(() => {
    return () => {
      micStopRef.current?.();
    };
  }, []);

  /**
   * Per-feature permission enable action (NEVER requests everything at startup;
   * NEVER assumes opening Settings granted the permission — always rechecks real state).
   */
  const requestPermission = useCallback(
    async (permissionId: PermissionId) => {
      setFeedbackBanner('');
      const bridge = getNativeBridge();

      // Native Android APK path
      if (bridge?.requestFeaturePermission) {
        const opened = bridge.requestFeaturePermission(permissionId);
        setFeedbackBanner(
          opened
            ? 'Android permission / Settings screen opened. Jarvis will recheck the real status automatically when you return.'
            : 'Could not open Android permission screen for this item.',
        );
        window.setTimeout(() => void recheckAllPermissions(), 900);
        return;
      }

      // Honest Web / PWA path
      try {
        if (permissionId === 'microphone') {
          const stream = await navigator.mediaDevices.getUserMedia({audio: true});
          stream.getTracks().forEach((t) => t.stop());
          setFeedbackBanner('Microphone permission granted and verified.');
        } else if (permissionId === 'camera') {
          const stream = await navigator.mediaDevices.getUserMedia({video: true});
          stream.getTracks().forEach((t) => t.stop());
          setFeedbackBanner('Camera permission granted and verified.');
        } else if (permissionId === 'notifications') {
          if ('Notification' in window) {
            const res = await Notification.requestPermission();
            setFeedbackBanner(
              res === 'granted'
                ? 'Notifications enabled and verified.'
                : `Notification permission status: ${res}.`,
            );
          } else {
            setFeedbackBanner('Notifications API is not supported in this browser.');
          }
        } else if (permissionId === 'location') {
          await new Promise<void>((resolve) => {
            navigator.geolocation.getCurrentPosition(
              () => {
                setFeedbackBanner('Location access granted and verified.');
                resolve();
              },
              (err) => {
                setFeedbackBanner(`Location access not granted (${err.message}).`);
                resolve();
              },
              {timeout: 6000},
            );
          });
        } else if (permissionId === 'screen_capture') {
          if (navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices) {
            const stream = await navigator.mediaDevices.getDisplayMedia({video: true});
            stream.getTracks().forEach((t) => t.stop());
            setRawStates((prev) => ({...prev, screen_capture: 'granted'}));
            setFeedbackBanner('Screen Capture consent verified for this session.');
            return;
          }
        } else if (permissionId === 'floating_window') {
          options?.onLaunchInAppFloatingPanel?.();
          setFeedbackBanner(
            'Floating Home Screen Mini Panel launched inside Jarvis. For system-wide overlay above other Android apps, install the Native Android APK.',
          );
        } else {
          options?.onOpenAndroidSetup?.();
          setFeedbackBanner(
            'This is a native Android OS permission. Install the J.A.R.V.I.S. Android APK (see Android Bridge tab) so Jarvis can open the exact Android Settings screen.',
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Permission request was denied or cancelled.';
        setFeedbackBanner(`Permission not granted: ${msg}`);
      } finally {
        await recheckAllPermissions();
      }
    },
    [options, recheckAllPermissions],
  );

  // 1. Test Microphone (live audio level meter)
  const runMicrophoneTest = useCallback(async () => {
    if (micTesting) {
      micStopRef.current?.();
      return;
    }
    setMicTesting(true);
    setMicLevel(0);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      const AudioCtx = window.AudioContext || (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      const ctx = new AudioCtx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      const source = ctx.createMediaStreamSource(stream);
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      let rafId = 0;
      let peak = 0;
      const stop = () => {
        window.cancelAnimationFrame(rafId);
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close();
        setMicTesting(false);
        setMicLevel(0);
        micStopRef.current = null;
        setTestResults((prev) => ({
          ...prev,
          microphone: {
            id: 'microphone',
            ok: true,
            detail: `Microphone verified live (peak input ${Math.round(peak)}%).`,
            checkedAt: Date.now(),
          },
        }));
      };
      micStopRef.current = stop;

      const tick = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const level = Math.min(100, Math.round((sum / data.length / 128) * 100));
        if (level > peak) peak = level;
        setMicLevel(level);
        rafId = window.requestAnimationFrame(tick);
      };
      tick();
      window.setTimeout(() => {
        if (micStopRef.current === stop) stop();
      }, 3200);
      await recheckAllPermissions();
    } catch (err) {
      setMicTesting(false);
      setTestResults((prev) => ({
        ...prev,
        microphone: {
          id: 'microphone',
          ok: false,
          detail: `Microphone test failed: ${err instanceof Error ? err.message : 'Access denied'}.`,
          checkedAt: Date.now(),
        },
      }));
    }
  }, [micTesting, recheckAllPermissions]);

  // 2. Test Accessibility
  const runAccessibilityTest = useCallback(() => {
    const bridge = getNativeBridge();
    if (bridge?.testAccessibility) {
      try {
        const res = JSON.parse(bridge.testAccessibility()) as {
          ok?: boolean;
          appLabel?: string;
          buttons?: string[];
          error?: string;
          detail?: string;
        };
        setTestResults((prev) => ({
          ...prev,
          accessibility: {
            id: 'accessibility',
            ok: Boolean(res.ok),
            detail: res.ok
              ? `Connected to active app "${res.appLabel || 'Android'}" (${res.buttons?.length ?? 0} clickable elements detected).`
              : res.detail || res.error || 'Accessibility Service disabled.',
            checkedAt: Date.now(),
          },
        }));
        return;
      } catch {
        // Fall through
      }
    }
    setTestResults((prev) => ({
      ...prev,
      accessibility: {
        id: 'accessibility',
        ok: false,
        detail:
          'Running in Web Browser mode: Android Accessibility Service requires the installed J.A.R.V.I.S. Native APK (android-wrapper/JarvisAccessibilityService.kt).',
        checkedAt: Date.now(),
      },
    }));
  }, []);

  // 3. Test Floating Window
  const runFloatingWindowTest = useCallback(() => {
    const bridge = getNativeBridge();
    if (bridge?.testFloatingWindow) {
      try {
        const res = JSON.parse(bridge.testFloatingWindow()) as {ok?: boolean; detail?: string};
        setTestResults((prev) => ({
          ...prev,
          floating_window: {
            id: 'floating_window',
            ok: Boolean(res.ok),
            detail: res.detail || (res.ok ? 'Native Android Floating Panel active.' : 'Overlay permission missing.'),
            checkedAt: Date.now(),
          },
        }));
        if (res.ok) options?.onLaunchInAppFloatingPanel?.();
        return;
      } catch {
        // Fall through
      }
    }
    options?.onLaunchInAppFloatingPanel?.();
    setTestResults((prev) => ({
      ...prev,
      floating_window: {
        id: 'floating_window',
        ok: true,
        detail:
          'Interactive Floating Home Screen Mini Panel launched! Drag, minimize to orb, or close anytime. (System-wide overlay over other apps activates automatically in Native Android APK.)',
        checkedAt: Date.now(),
      },
    }));
  }, [options]);

  // 4. Test Notification Access
  const runNotificationAccessTest = useCallback(() => {
    const bridge = getNativeBridge();
    if (bridge?.testNotificationAccess) {
      try {
        const res = JSON.parse(bridge.testNotificationAccess()) as {ok?: boolean; detail?: string};
        setTestResults((prev) => ({
          ...prev,
          notification_listener: {
            id: 'notification_listener',
            ok: Boolean(res.ok),
            detail: res.detail || 'Checked Android Notification Listener.',
            checkedAt: Date.now(),
          },
        }));
        return;
      } catch {
        // Fall through
      }
    }
    const browserNotif =
      typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported';
    setTestResults((prev) => ({
      ...prev,
      notification_listener: {
        id: 'notification_listener',
        ok: false,
        detail: `Browser notifications: ${browserNotif}. Reading other apps' notifications requires Android Notification Listener inside the installed J.A.R.V.I.S. APK.`,
        checkedAt: Date.now(),
      },
    }));
  }, []);

  const summary: PermissionDashboardSummary = useMemo(
    () => evaluatePermissionDashboard(rawStates),
    [rawStates],
  );

  return {
    summary,
    envInfo,
    isRechecking,
    lastCheckedAt,
    feedbackBanner,
    setFeedbackBanner,
    testResults,
    micTesting,
    micLevel,
    recheckAllPermissions,
    requestPermission,
    runMicrophoneTest,
    runAccessibilityTest,
    runFloatingWindowTest,
    runNotificationAccessTest,
  };
}
