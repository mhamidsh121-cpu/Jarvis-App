/**
 * Pure Android & Hybrid Permission Model Engine (15 Dashboard Permissions)
 *
 * Classifies every permission cleanly into the 3 required statuses:
 * 1. 'granted'              -> Granted / Enabled / Running / Available
 * 2. 'required_not_granted' -> Required for core assistant operation, currently missing
 * 3. 'optional_permission'  -> Optional feature permission, currently missing
 *
 * Also tracks exact OS state ('granted' | 'prompt' | 'denied' | 'permanently_denied' |
 * 'special_missing' | 'native_apk_required' | 'unsupported') and never assumes
 * opening Settings granted access.
 */

export type PermissionId =
  | 'microphone'
  | 'accessibility'
  | 'floating_window'
  | 'notifications'
  | 'notification_listener'
  | 'contacts'
  | 'camera'
  | 'gallery'
  | 'location'
  | 'bluetooth'
  | 'background_service'
  | 'battery_optimization'
  | 'usage_access'
  | 'modify_system_settings'
  | 'screen_capture';

export type PermissionRawState =
  | 'granted'
  | 'prompt'
  | 'denied'
  | 'permanently_denied'
  | 'special_missing'
  | 'native_apk_required'
  | 'unsupported';

export type PermissionCategoryStatus =
  | 'granted'
  | 'required_not_granted'
  | 'optional_permission';

export type PermissionKind = 'runtime' | 'special' | 'service';

export interface AndroidPermissionDefinition {
  id: PermissionId;
  order: number;
  title: string;
  tier: 'required' | 'optional';
  kind: PermissionKind;
  androidPermissions: string[];
  minSdkNote: string;
  grantedLabel: string;
  missingLabel: string;
  reason: string;
  enabledFeatures: string[];
  blockedFeatures: string[];
  settingsPageLabel: string;
  webSupported: boolean;
  webNote: string;
}

export interface EvaluatedPermissionItem {
  def: AndroidPermissionDefinition;
  rawState: PermissionRawState;
  status: PermissionCategoryStatus;
  displayBadge: string;
  actionLabel: string;
  isGranted: boolean;
  needsSettingsRedirect: boolean;
}

export interface PermissionDashboardSummary {
  items: EvaluatedPermissionItem[];
  totalCount: number;
  grantedCount: number;
  requiredMissingCount: number;
  optionalMissingCount: number;
  workingFeatures: string[];
  unavailableFeatures: Array<{feature: string; missingPermission: string}>;
  readinessPercent: number;
}

export const ANDROID_PERMISSION_DEFINITIONS: AndroidPermissionDefinition[] = [
  {
    id: 'microphone',
    order: 1,
    title: 'Microphone',
    tier: 'required',
    kind: 'runtime',
    androidPermissions: [
      'android.permission.RECORD_AUDIO',
      'android.permission.FOREGROUND_SERVICE_MICROPHONE',
    ],
    minSdkNote: 'Android 8–15 (API 26–35)',
    grantedLabel: 'Granted',
    missingLabel: 'Not Granted',
    reason:
      'Required for Hey Jarvis wake detection, real-time voice commands, speech recognition, and voice replies.',
    enabledFeatures: ['Hey Jarvis Wake Word', 'Voice Commands & Conversations', 'Live Audio Level Test'],
    blockedFeatures: ['Hands-Free Voice Control', 'Continuous Listening'],
    settingsPageLabel: 'App Microphone Permission',
    webSupported: true,
    webNote: 'Supported directly in browser & native Android APK.',
  },
  {
    id: 'accessibility',
    order: 2,
    title: 'Accessibility',
    tier: 'required',
    kind: 'special',
    androidPermissions: ['android.permission.BIND_ACCESSIBILITY_SERVICE'],
    minSdkNote: 'Android 8–15 (Manual Settings Approval)',
    grantedLabel: 'Enabled',
    missingLabel: 'Disabled',
    reason:
      'Allows Jarvis to read visible screen labels, locate buttons/text fields, click, scroll, type, and execute multi-step app workflows. Never bypasses lockscreens, OTPs, or payments.',
    enabledFeatures: ['Screen Awareness', 'Cross-App Voice Clicks & Typing', 'Multi-Step WhatsApp UI Control'],
    blockedFeatures: ['Automated Screen Taps & Scrolling', 'Reading Active App UI'],
    settingsPageLabel: 'Android Accessibility Settings',
    webSupported: false,
    webNote: 'Requires installed Native Android APK (browsers cannot control other apps).',
  },
  {
    id: 'floating_window',
    order: 3,
    title: 'Floating Window',
    tier: 'required',
    kind: 'special',
    androidPermissions: ['android.permission.SYSTEM_ALERT_WINDOW'],
    minSdkNote: 'Android 8–15 (Display Over Other Apps)',
    grantedLabel: 'Enabled',
    missingLabel: 'Disabled',
    reason:
      'Required to display the movable circular Jarvis orb and expandable Floating Home Screen mini panel over other Android apps.',
    enabledFeatures: ['System-Wide Floating Jarvis Orb', 'Home Screen Mini Panel Over Apps'],
    blockedFeatures: ['Overlay Above Third-Party Apps'],
    settingsPageLabel: 'Display Over Other Apps Settings',
    webSupported: true,
    webNote: 'In-app Floating Mini Panel works in browser; system-wide overlay over other apps uses Android APK.',
  },
  {
    id: 'notifications',
    order: 4,
    title: 'Notifications',
    tier: 'required',
    kind: 'runtime',
    androidPermissions: ['android.permission.POST_NOTIFICATIONS'],
    minSdkNote: 'Android 13+ (API 33 runtime prompt)',
    grantedLabel: 'Enabled',
    missingLabel: 'Disabled',
    reason:
      'Shows persistent Jarvis listening status, timer/alarm alerts, and tap-to-resume wake controls cleanly in the notification shade.',
    enabledFeatures: ['Foreground Service Status Bar', 'Alarm & Timer Alerts', 'Boot Resume Prompt'],
    blockedFeatures: ['Visible Background Listening Alerts', 'System Timer Notifications'],
    settingsPageLabel: 'App Notification Settings',
    webSupported: true,
    webNote: 'Supported via Web Notifications API & Android POST_NOTIFICATIONS.',
  },
  {
    id: 'notification_listener',
    order: 5,
    title: 'Notification Listener',
    tier: 'optional',
    kind: 'special',
    androidPermissions: ['android.permission.BIND_NOTIFICATION_LISTENER_SERVICE'],
    minSdkNote: 'Android 8–15 (Notification Access)',
    grantedLabel: 'Enabled',
    missingLabel: 'Disabled',
    reason:
      'Lets Jarvis read authorized incoming notifications aloud, identify sender apps, and clear notifications when you explicitly approve.',
    enabledFeatures: ['Announce Incoming Messages', 'Voice Notification Summaries', 'Approved Notification Clear'],
    blockedFeatures: ['Reading Incoming App Notifications'],
    settingsPageLabel: 'Notification Listener Settings',
    webSupported: false,
    webNote: 'Android Native APK feature (web browsers cannot read OS notifications).',
  },
  {
    id: 'contacts',
    order: 6,
    title: 'Contacts',
    tier: 'optional',
    kind: 'runtime',
    androidPermissions: ['android.permission.READ_CONTACTS', 'android.permission.CALL_PHONE'],
    minSdkNote: 'Android 8–15 (Prefers ACTION_DIAL)',
    grantedLabel: 'Granted',
    missingLabel: 'Not Granted',
    reason:
      'Matches spoken contact names to phone numbers for calling and WhatsApp chats. Prefers safe dialer confirmation before placing calls.',
    enabledFeatures: ['Voice Contact Lookup', 'Instant Dialer Handoff', 'WhatsApp Recipient Matching'],
    blockedFeatures: ['System Phonebook Contact Lookup'],
    settingsPageLabel: 'Contacts Permission Settings',
    webSupported: true,
    webNote: 'Uses Jarvis Contacts Book in browser + Android Contact Picker/READ_CONTACTS in APK.',
  },
  {
    id: 'camera',
    order: 7,
    title: 'Camera',
    tier: 'optional',
    kind: 'runtime',
    androidPermissions: ['android.permission.CAMERA'],
    minSdkNote: 'Android 8–15',
    grantedLabel: 'Granted',
    missingLabel: 'Not Granted',
    reason:
      'Enables Jarvis AI Camera Vision object detection, photo capture, QR scanning, and hardware flashlight torch control.',
    enabledFeatures: ['Interactive AI Object Detection', 'Photo & QR Scanning', 'Flashlight Torch'],
    blockedFeatures: ['Live Camera Vision & Object ID', 'Hardware Flashlight'],
    settingsPageLabel: 'Camera Permission Settings',
    webSupported: true,
    webNote: 'Fully supported in browser & native Android APK.',
  },
  {
    id: 'gallery',
    order: 8,
    title: 'Gallery',
    tier: 'optional',
    kind: 'runtime',
    androidPermissions: [
      'android.permission.READ_MEDIA_IMAGES',
      'android.permission.READ_MEDIA_VIDEO',
      'android.permission.READ_MEDIA_AUDIO',
      'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
      'android.permission.READ_EXTERNAL_STORAGE (<= API 32)',
    ],
    minSdkNote: 'Android 13/14+ Photo Picker & SAF',
    grantedLabel: 'Granted',
    missingLabel: 'Not Granted',
    reason:
      'Allows browsing user-selected photos, videos, audio tracks, and documents using Android Photo Picker & Storage Access Framework.',
    enabledFeatures: ['Local Music & Video Library', 'Photo Analysis Upload', 'Selected File Sharing'],
    blockedFeatures: ['Direct Device Media Browsing'],
    settingsPageLabel: 'Photos & Videos Permission',
    webSupported: true,
    webNote: 'Browser uses secure File Picker on demand; APK uses scoped Photo Picker & SAF.',
  },
  {
    id: 'location',
    order: 9,
    title: 'Location',
    tier: 'optional',
    kind: 'runtime',
    androidPermissions: [
      'android.permission.ACCESS_COARSE_LOCATION',
      'android.permission.ACCESS_FINE_LOCATION',
    ],
    minSdkNote: 'Android 8–15 (On-Demand Foreground Only)',
    grantedLabel: 'Granted',
    missingLabel: 'Not Granted',
    reason:
      'Used strictly on demand for live local weather, nearby places, and Google Maps navigation—never tracks continuously in the background.',
    enabledFeatures: ['Live Local Weather', 'Nearby Places & Navigation'],
    blockedFeatures: ['Auto-Detected Current City Weather'],
    settingsPageLabel: 'Location Permission Settings',
    webSupported: true,
    webNote: 'Supported via Browser Geolocation & Android Foreground Location.',
  },
  {
    id: 'bluetooth',
    order: 10,
    title: 'Bluetooth',
    tier: 'optional',
    kind: 'runtime',
    androidPermissions: [
      'android.permission.BLUETOOTH_CONNECT',
      'android.permission.BLUETOOTH_SCAN',
      'android.permission.BLUETOOTH_ADVERTISE',
    ],
    minSdkNote: 'Android 12+ Nearby Devices (Legacy <= API 30)',
    grantedLabel: 'Granted',
    missingLabel: 'Not Granted',
    reason:
      'Detects connected Bluetooth headsets/earbuds and opens or manages supported audio device connections.',
    enabledFeatures: ['Bluetooth Audio Detection', 'Nearby Device Handoff'],
    blockedFeatures: ['Native Bluetooth Device Switching'],
    settingsPageLabel: 'Nearby Devices / Bluetooth Settings',
    webSupported: false,
    webNote: 'Full Bluetooth management requires Android Native APK (limited Web Bluetooth in Chrome).',
  },
  {
    id: 'background_service',
    order: 11,
    title: 'Background Service',
    tier: 'required',
    kind: 'service',
    androidPermissions: [
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_MICROPHONE',
      'android.permission.WAKE_LOCK',
    ],
    minSdkNote: 'Android 14/15 Foreground Mic Service',
    grantedLabel: 'Running',
    missingLabel: 'Stopped',
    reason:
      'Keeps Jarvis responsive to Hey Jarvis while running in the foreground notification service, respecting Android background microphone rules.',
    enabledFeatures: ['Persistent Wake Listening', 'Quick Notification Controls'],
    blockedFeatures: ['Background Wake Detection While Minimized'],
    settingsPageLabel: 'Start Jarvis Background Service',
    webSupported: false,
    webNote: 'Browser keeps active tab awake via Screen Wake Lock; true background service requires Android APK.',
  },
  {
    id: 'battery_optimization',
    order: 12,
    title: 'Battery Optimization',
    tier: 'optional',
    kind: 'special',
    androidPermissions: ['android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS'],
    minSdkNote: 'Android 8–15 (User-Approved Exemption)',
    grantedLabel: 'Unrestricted',
    missingLabel: 'Optimized',
    reason:
      'Prevents Android Doze mode or OEM battery killers from silently terminating the Jarvis wake service mid-task.',
    enabledFeatures: ['Reliable Long-Session Wake Service'],
    blockedFeatures: ['Uninterrupted Standby Under Aggressive OEM Battery Limits'],
    settingsPageLabel: 'Battery Optimization Settings',
    webSupported: false,
    webNote: 'Android OS setting available inside the installed Native APK.',
  },
  {
    id: 'usage_access',
    order: 13,
    title: 'Usage Access',
    tier: 'optional',
    kind: 'special',
    androidPermissions: ['android.permission.PACKAGE_USAGE_STATS'],
    minSdkNote: 'Android 8–15 (Special App Access)',
    grantedLabel: 'Enabled',
    missingLabel: 'Disabled',
    reason:
      'Helps Jarvis identify the currently active foreground application reliably when Accessibility window titles are minimal.',
    enabledFeatures: ['Foreground App Context Detection'],
    blockedFeatures: ['Fallback Active-App Usage Lookup'],
    settingsPageLabel: 'Usage Data Access Settings',
    webSupported: false,
    webNote: 'Android Native APK special access.',
  },
  {
    id: 'modify_system_settings',
    order: 14,
    title: 'Modify System Settings',
    tier: 'optional',
    kind: 'special',
    androidPermissions: ['android.permission.WRITE_SETTINGS'],
    minSdkNote: 'Android 8–15 (Special App Access)',
    grantedLabel: 'Enabled',
    missingLabel: 'Disabled',
    reason:
      'Allows direct voice adjustments of screen brightness, timeout, and supported system toggles without leaving your current screen.',
    enabledFeatures: ['Direct Voice Brightness Control', 'Quick System Settings Control'],
    blockedFeatures: ['Direct OS Brightness Mutation'],
    settingsPageLabel: 'Modify System Settings',
    webSupported: false,
    webNote: 'Android Native APK special access (browser opens settings guidance only).',
  },
  {
    id: 'screen_capture',
    order: 15,
    title: 'Screen Capture',
    tier: 'optional',
    kind: 'special',
    androidPermissions: [
      'android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION',
      'MediaProjection user consent per session',
    ],
    minSdkNote: 'Android 10–15 (Explicit Per-Session Consent)',
    grantedLabel: 'Available',
    missingLabel: 'Not Available',
    reason:
      'Optional per-session screen capture consent for visual AI screen analysis when Accessibility tree labels are insufficient. Always shows a visible privacy indicator.',
    enabledFeatures: ['Visual AI Screen Understanding'],
    blockedFeatures: ['Pixel-Level Screen Snapshot Analysis'],
    settingsPageLabel: 'Screen Capture Consent',
    webSupported: true,
    webNote: 'Browser supports explicit one-click Screen Share (getDisplayMedia); APK uses MediaProjection consent.',
  },
];

export function evaluatePermissionDashboard(
  states: Partial<Record<PermissionId, PermissionRawState>>,
): PermissionDashboardSummary {
  const items: EvaluatedPermissionItem[] = ANDROID_PERMISSION_DEFINITIONS.map((def) => {
    const rawState: PermissionRawState = states[def.id] ?? (def.webSupported ? 'prompt' : 'native_apk_required');
    const isGranted = rawState === 'granted';

    const status: PermissionCategoryStatus = isGranted
      ? 'granted'
      : def.tier === 'required'
        ? 'required_not_granted'
        : 'optional_permission';

    let displayBadge = isGranted ? def.grantedLabel : def.missingLabel;
    if (rawState === 'permanently_denied') displayBadge = 'Permanently Denied';
    else if (rawState === 'native_apk_required') displayBadge = 'Android APK Only';
    else if (rawState === 'unsupported') displayBadge = 'Unsupported';

    let actionLabel = 'Enable';
    if (isGranted) {
      actionLabel = def.id === 'background_service' ? 'Restart' : 'Active';
    } else if (rawState === 'permanently_denied' || def.kind === 'special') {
      actionLabel = 'Open Settings';
    } else if (rawState === 'native_apk_required') {
      actionLabel = 'APK Setup';
    } else if (def.id === 'background_service') {
      actionLabel = 'Start Service';
    }

    const needsSettingsRedirect =
      !isGranted && (rawState === 'permanently_denied' || def.kind === 'special');

    return {
      def,
      rawState,
      status,
      displayBadge,
      actionLabel,
      isGranted,
      needsSettingsRedirect,
    };
  });

  const grantedCount = items.filter((i) => i.status === 'granted').length;
  const requiredMissingCount = items.filter((i) => i.status === 'required_not_granted').length;
  const optionalMissingCount = items.filter((i) => i.status === 'optional_permission').length;

  const workingFeatures: string[] = [];
  const unavailableFeatures: Array<{feature: string; missingPermission: string}> = [];

  for (const item of items) {
    if (item.isGranted) {
      for (const f of item.def.enabledFeatures) {
        if (!workingFeatures.includes(f)) workingFeatures.push(f);
      }
    } else {
      for (const f of item.def.blockedFeatures) {
        unavailableFeatures.push({
          feature: f,
          missingPermission: item.def.title,
        });
      }
    }
  }

  const requiredItems = items.filter((i) => i.def.tier === 'required');
  const requiredGranted = requiredItems.filter((i) => i.isGranted).length;
  const readinessPercent = Math.round(
    (requiredGranted / Math.max(1, requiredItems.length)) * 70 +
      (grantedCount / Math.max(1, items.length)) * 30,
  );

  return {
    items,
    totalCount: items.length,
    grantedCount,
    requiredMissingCount,
    optionalMissingCount,
    workingFeatures,
    unavailableFeatures,
    readinessPercent,
  };
}
