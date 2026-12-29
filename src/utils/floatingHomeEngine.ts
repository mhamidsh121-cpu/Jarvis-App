/**
 * Pure Home Screen Floating Transport Engine
 *
 * Determines the strongest REAL OS-level floating overlay mechanism available
 * on the current device so Jarvis stays visible & working even when minimized:
 *
 * 1. 'native-android-overlay' — Installed Android APK with SYSTEM_ALERT_WINDOW
 *    (true transparent circular orb & interactive mini panel on Android Home Screen
 *    and above every other Android app, even when main app is minimized).
 * 2. 'document-pip' — Desktop Chromium/Edge Document Picture-in-Picture API
 *    (real OS always-on-top interactive floating window that stays visible on desktop
 *    Home Screen & above other apps when browser/app is minimized).
 * 3. 'canvas-video-pip' — Android Chrome / Mobile System Picture-in-Picture
 *    (renders live animated Jarvis HUD canvas into a system PiP floating window
 *    that stays on the Android Home Screen when Chrome is minimized).
 * 4. 'in-app-only' — Fallback inside the app when OS blocks external overlays.
 */

export type FloatingTransportMode =
  | 'native-android-overlay'
  | 'document-pip'
  | 'canvas-video-pip'
  | 'in-app-only';

export interface FloatingEnvironmentCaps {
  hasNativeAndroidBridge: boolean;
  hasDocumentPiP: boolean;
  hasVideoPiP: boolean;
  isAndroidDevice: boolean;
}

export interface FloatingTransportDescriptor {
  mode: FloatingTransportMode;
  staysVisibleWhenMinimized: boolean;
  label: string;
  shortHint: string;
  requiresUserGesture: boolean;
}

export function detectBestFloatingTransport(
  caps: FloatingEnvironmentCaps,
): FloatingTransportDescriptor {
  if (caps.hasNativeAndroidBridge) {
    return {
      mode: 'native-android-overlay',
      staysVisibleWhenMinimized: true,
      label: 'Android Home Screen Overlay (Native)',
      shortHint:
        'Floats on Android Home Screen & over all apps even when Jarvis is minimized.',
      requiresUserGesture: false,
    };
  }

  if (caps.hasDocumentPiP) {
    return {
      mode: 'document-pip',
      staysVisibleWhenMinimized: true,
      label: 'OS Always-On-Top Floating Window',
      shortHint:
        'Pops out into a real OS floating window that stays active on your Home Screen when minimized.',
      requiresUserGesture: true,
    };
  }

  if (caps.hasVideoPiP) {
    return {
      mode: 'canvas-video-pip',
      staysVisibleWhenMinimized: true,
      label: caps.isAndroidDevice
        ? 'Android System PiP Home Screen HUD'
        : 'System PiP Floating HUD',
      shortHint:
        'Stays floating on your Android Home Screen when you minimize Chrome. For a full interactive circular orb over other apps, install the Android APK.',
      requiresUserGesture: true,
    };
  }

  return {
    mode: 'in-app-only',
    staysVisibleWhenMinimized: false,
    label: 'In-App Floating Panel',
    shortHint:
      'This browser blocks floating over the Home Screen. Open in Chrome or install the J.A.R.V.I.S. Android APK for true Home Screen overlay.',
    requiresUserGesture: false,
  };
}

export interface PiPWindowDimensions {
  width: number;
  height: number;
}

export function getDocumentPiPDimensions(minimized: boolean): PiPWindowDimensions {
  if (minimized) {
    return {width: 148, height: 148};
  }
  return {width: 336, height: 340};
}

export interface CanvasHudRenderState {
  mood: 'standby' | 'active' | 'listening' | 'thinking' | 'speaking';
  micMuted: boolean;
  currentCommand: string;
  currentAppLabel: string;
  whatsappStatus?: string;
  frameTick: number;
}

/**
 * Draws a crisp, high-contrast futuristic J.A.R.V.I.S. Home Screen HUD onto a 2D canvas
 * streamed into Android/Mobile System Picture-in-Picture so Jarvis remains visually live
 * on the Home Screen even after minimizing the browser.
 */
export function drawFloatingHudCanvasFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: CanvasHudRenderState,
): void {
  // Deep Obsidian Background
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, '#040B16');
  bg.addColorStop(1, '#09192C');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // Outer Hologram Frame
  ctx.strokeStyle =
    state.mood === 'speaking'
      ? 'rgba(52, 211, 153, 0.7)'
      : state.mood === 'listening' || state.mood === 'active'
        ? 'rgba(34, 211, 238, 0.85)'
        : 'rgba(56, 189, 248, 0.45)';
  ctx.lineWidth = 3;
  ctx.strokeRect(6, 6, width - 12, height - 12);

  // Top Header
  ctx.fillStyle = '#67E8F9';
  ctx.font = 'bold 16px system-ui, -apple-system, sans-serif';
  ctx.fillText('J.A.R.V.I.S. HOME MODE', 20, 32);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '13px system-ui, -apple-system, sans-serif';
  ctx.fillText(`App: ${state.currentAppLabel || 'Home Screen'}`, 20, 52);

  // Animated Arc Reactor Orb (Left)
  const cx = 72;
  const cy = 128;
  const pulse =
    state.mood === 'listening' || state.mood === 'speaking'
      ? Math.sin(state.frameTick * 0.25) * 4
      : Math.sin(state.frameTick * 0.08) * 1.5;

  ctx.beginPath();
  ctx.arc(cx, cy, 34 + pulse, 0, Math.PI * 2);
  ctx.strokeStyle =
    state.mood === 'speaking'
      ? '#34D399'
      : state.micMuted
        ? '#FBBF24'
        : '#22D3EE';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 22, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(14, 116, 144, 0.35)';
  ctx.fill();

  ctx.fillStyle = '#E0F7FF';
  ctx.font = 'bold 22px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('J', cx, cy + 8);
  ctx.textAlign = 'left';

  // Status + Waveform (Right)
  const statusLabel = state.micMuted
    ? 'Mic Muted'
    : state.mood === 'speaking'
      ? 'Speaking...'
      : state.mood === 'listening' || state.mood === 'active'
        ? 'Listening...'
        : state.mood === 'thinking'
          ? 'Working...'
          : 'Ready · Say "Jarvis"';

  ctx.fillStyle =
    state.mood === 'speaking'
      ? '#6EE7B7'
      : state.micMuted
        ? '#FDE68A'
        : '#BAE6FD';
  ctx.font = 'bold 16px system-ui, -apple-system, sans-serif';
  ctx.fillText(statusLabel, 128, 108);

  // Dynamic 10-bar Waveform
  const barCount = 10;
  for (let i = 0; i < barCount; i++) {
    const active = state.mood === 'listening' || state.mood === 'speaking' || state.mood === 'active';
    const h = active
      ? 10 + Math.abs(Math.sin(state.frameTick * 0.28 + i * 0.7)) * 28
      : 8;
    ctx.fillStyle = state.mood === 'speaking' ? '#34D399' : '#22D3EE';
    ctx.fillRect(128 + i * 16, 152 - h, 9, h);
  }

  // Current Command / WhatsApp Task Footer
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.fillRect(18, 182, width - 36, 62);
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
  ctx.lineWidth = 1;
  ctx.strokeRect(18, 182, width - 36, 62);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '14px system-ui, -apple-system, sans-serif';
  const cmdText = (state.whatsappStatus || state.currentCommand || 'Tap Play/Mic on PiP to speak').slice(0, 44);
  ctx.fillText(cmdText, 28, 210);

  ctx.fillStyle = '#67E8F9';
  ctx.font = '12px system-ui, -apple-system, sans-serif';
  ctx.fillText('Active on Home Screen · Minimized Mode', 28, 232);
}
