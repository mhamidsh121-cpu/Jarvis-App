import {AppLaunchTarget} from '../types';

// Real browser hardware control utilities: Camera LED Torch, Wake Lock,
// Background Silent Audio Keep-Alive + MediaSession, Real App Launcher, Audio Chimes, Haptics

class DeviceHardwareController {
  private torchStream: MediaStream | null = null;
  private torchTrack: MediaStreamTrack | null = null;
  private wakeLockSentinel: WakeLockSentinel | null = null;
  private audioCtx: AudioContext | null = null;
  private keepAliveSource: AudioBufferSourceNode | null = null;
  private keepAliveGain: GainNode | null = null;
  private alarmLoopTimer: number | null = null;
  private alarmAutoStopTimer: number | null = null;

  private getAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const Ctx =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext?: typeof AudioContext})
        .webkitAudioContext;
    if (!Ctx) return null;
    if (this.audioCtx) {
      const st = this.audioCtx.state as string;
      if (st === 'closed' || st === 'interrupted') {
        try {
          this.audioCtx.close().catch(() => {});
        } catch {
          // Ignore close error
        }
        this.audioCtx = null;
        this.keepAliveSource = null;
        this.keepAliveGain = null;
      }
    }
    if (!this.audioCtx) {
      this.audioCtx = new Ctx();
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  playTone(kind: 'wake' | 'sleep' | 'confirm' | 'alarm' | 'error'): void {
    const ctx = this.getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const playNote = (
      freq: number,
      startOffset: number,
      duration: number,
      gainPeak: number
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = kind === 'alarm' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        now + startOffset + duration
      );
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (kind === 'wake') {
      playNote(523.25, 0, 0.11, 0.11);
      playNote(783.99, 0.09, 0.15, 0.11);
    } else if (kind === 'sleep') {
      playNote(520, 0, 0.1, 0.06);
      playNote(360, 0.08, 0.14, 0.05);
    } else if (kind === 'confirm') {
      playNote(659.25, 0, 0.1, 0.08);
      playNote(880, 0.08, 0.13, 0.08);
    } else if (kind === 'alarm') {
      playNote(880, 0, 0.2, 0.18);
      playNote(659.25, 0.24, 0.2, 0.18);
      playNote(880, 0.48, 0.26, 0.18);
    } else {
      playNote(320, 0, 0.16, 0.09);
      playNote(240, 0.13, 0.18, 0.09);
    }
  }

  /**
   * Starts a repeating audible alarm chime + vibration pattern until stopped
   * (with a 2-minute safety auto-stop so audio never leaks indefinitely).
   */
  startAlarmRingtone(): void {
    if (typeof window === 'undefined') return;
    if (this.alarmLoopTimer !== null) return;
    this.playTone('alarm');
    this.vibrate('sos');
    this.alarmLoopTimer = window.setInterval(() => {
      this.playTone('alarm');
      this.vibrate('double');
    }, 2400);
    this.alarmAutoStopTimer = window.setTimeout(() => {
      this.stopAlarmRingtone();
    }, 120_000);
  }

  stopAlarmRingtone(): void {
    const wasRinging =
      this.alarmLoopTimer !== null || this.alarmAutoStopTimer !== null;
    if (this.alarmLoopTimer !== null) {
      window.clearInterval(this.alarmLoopTimer);
      this.alarmLoopTimer = null;
    }
    if (this.alarmAutoStopTimer !== null) {
      window.clearTimeout(this.alarmAutoStopTimer);
      this.alarmAutoStopTimer = null;
    }
    if (!wasRinging) return;
    try {
      const hasActivation =
        typeof navigator !== 'undefined' &&
        (!('userActivation' in navigator) ||
          Boolean(
            (navigator as Navigator & {userActivation?: {hasBeenActive?: boolean}})
              .userActivation?.hasBeenActive
          ));
      if (hasActivation && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(0);
      }
    } catch {
      // Ignore vibration stop error
    }
  }

  /**
   * Starts a near-silent Web Audio loop + MediaSession metadata so mobile browsers
   * keep Jarvis active during Pocket / Screen-Off Mode without suspending audio focus.
   */
  startBackgroundKeepAlive(options?: {
    title?: string;
    artist?: string;
    onPlayAction?: () => void;
    onPauseAction?: () => void;
  }): void {
    try {
      const ctx = this.getAudioContext();
      if (ctx && !this.keepAliveSource) {
        const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.loop = true;
        const gain = ctx.createGain();
        gain.gain.value = 0.0001;
        src.connect(gain);
        gain.connect(ctx.destination);
        src.start();
        this.keepAliveSource = src;
        this.keepAliveGain = gain;
      }

      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: options?.title || 'Jarvis · Hands-Free Active',
          artist: options?.artist || 'Say "Jarvis" anytime',
        });
        navigator.mediaSession.playbackState = 'playing';
        if (options?.onPlayAction) {
          navigator.mediaSession.setActionHandler('play', options.onPlayAction);
        }
        if (options?.onPauseAction) {
          navigator.mediaSession.setActionHandler('pause', options.onPauseAction);
        }
      }
    } catch {
      // Optional enhancement
    }
  }

  stopBackgroundKeepAlive(): void {
    try {
      if (this.keepAliveSource) {
        this.keepAliveSource.stop();
        this.keepAliveSource.disconnect();
        this.keepAliveSource = null;
      }
      if (this.keepAliveGain) {
        this.keepAliveGain.disconnect();
        this.keepAliveGain = null;
      }
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'none';
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  async setFlashlight(
    turnOn: boolean
  ): Promise<{on: boolean; mode: 'hardware' | 'screen' | 'idle'; detail: string}> {
    if (!turnOn) {
      await this.releaseTorchStream();
      this.vibrate('short');
      return {
        on: false,
        mode: 'idle',
        detail: 'Flashlight turned off',
      };
    }

    try {
      if (
        typeof navigator !== 'undefined' &&
        navigator.mediaDevices &&
        navigator.mediaDevices.getUserMedia
      ) {
        if (!this.torchTrack || this.torchTrack.readyState === 'ended') {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: {ideal: 'environment'},
            },
            audio: false,
          });
          const track = stream.getVideoTracks()[0];
          if (track) {
            const capabilities = track.getCapabilities
              ? (track.getCapabilities() as MediaTrackCapabilities & {
                  torch?: boolean;
                })
              : {};
            if (capabilities.torch) {
              await track.applyConstraints({
                advanced: [{torch: true} as MediaTrackConstraintSet],
              });
              this.torchStream = stream;
              this.torchTrack = track;
              this.vibrate('short');
              return {
                on: true,
                mode: 'hardware',
                detail: 'Camera LED Torch active',
              };
            }
          }
          stream.getTracks().forEach((t) => t.stop());
        } else {
          await this.torchTrack.applyConstraints({
            advanced: [{torch: true} as MediaTrackConstraintSet],
          });
          this.vibrate('short');
          return {
            on: true,
            mode: 'hardware',
            detail: 'Camera LED Torch active',
          };
        }
      }
    } catch {
      await this.releaseTorchStream();
    }

    this.vibrate('short');
    return {
      on: true,
      mode: 'screen',
      detail: 'Screen Light Torch active',
    };
  }

  async releaseTorchStream(): Promise<void> {
    if (this.torchTrack) {
      try {
        await this.torchTrack.applyConstraints({
          advanced: [{torch: false} as MediaTrackConstraintSet],
        });
      } catch {
        // Ignore constraint error
      }
    }
    if (this.torchStream) {
      this.torchStream.getTracks().forEach((t) => t.stop());
    }
    this.torchStream = null;
    this.torchTrack = null;
  }

  async requestWakeLock(): Promise<boolean> {
    try {
      if (typeof navigator !== 'undefined' && 'wakeLock' in navigator) {
        if (this.wakeLockSentinel && !this.wakeLockSentinel.released) {
          return true;
        }
        this.wakeLockSentinel = await navigator.wakeLock.request('screen');
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  async releaseWakeLock(): Promise<void> {
    if (this.wakeLockSentinel) {
      try {
        await this.wakeLockSentinel.release();
      } catch {
        // Already released
      }
      this.wakeLockSentinel = null;
    }
  }

  vibrate(pattern: 'short' | 'double' | 'sos'): boolean {
    if (typeof navigator === 'undefined' || !('vibrate' in navigator)) {
      return false;
    }
    const navWithActivation = navigator as Navigator & {
      userActivation?: {hasBeenActive?: boolean};
    };
    if (
      navWithActivation.userActivation &&
      !navWithActivation.userActivation.hasBeenActive
    ) {
      return false;
    }
    const map: Record<'short' | 'double' | 'sos', number | number[]> = {
      short: 70,
      double: [100, 70, 100],
      sos: [120, 80, 120, 80, 120, 180, 300, 80, 300, 80, 300, 180, 120, 80, 120],
    };
    try {
      return navigator.vibrate(map[pattern]);
    } catch {
      return false;
    }
  }
}

export const hardware = new DeviceHardwareController();

export function normalizePhoneForTel(raw: string): string {
  return raw.replace(/[^\d+]/g, '');
}

export function normalizePhoneForWhatsApp(raw: string): string {
  let digits = raw.replace(/[^\d]/g, '');
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('03')) {
    digits = '92' + digits.slice(1);
  }
  return digits;
}

export function buildTelUrl(phone: string): string {
  return `tel:${normalizePhoneForTel(phone)}`;
}

export function buildWhatsAppUrl(phone: string, message: string): string {
  const digits = normalizePhoneForWhatsApp(phone);
  const encoded = encodeURIComponent(message);
  if (digits && encoded) {
    return `https://wa.me/${digits}?text=${encoded}`;
  }
  if (digits) {
    return `https://wa.me/${digits}`;
  }
  if (encoded) {
    return `https://wa.me/?text=${encoded}`;
  }
  return 'https://web.whatsapp.com/';
}

export function isIosDevice(userAgent?: string): boolean {
  const ua =
    userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  return /iPhone|iPad|iPod/i.test(ua);
}

export function buildSmsUrl(
  phone: string,
  message: string,
  userAgent?: string
): string {
  const cleaned = normalizePhoneForTel(phone);
  const trimmedMsg = (message || '').trim();
  if (!trimmedMsg) {
    return `sms:${cleaned}`;
  }
  const encoded = encodeURIComponent(trimmedMsg);
  const sep = isIosDevice(userAgent) ? '&' : '?';
  return `sms:${cleaned}${sep}body=${encoded}`;
}

export const APP_TARGET_LABELS: Record<AppLaunchTarget, string> = {
  youtube: 'YouTube',
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  facebook: 'Facebook',
  tiktok: 'TikTok',
  maps: 'Google Maps',
  google: 'Google',
  email: 'Gmail',
  spotify: 'Spotify',
  dialer: 'Phone Dialer',
  calculator: 'Calculator',
  chrome: 'Google',
  twitter: 'X (Twitter)',
  linkedin: 'LinkedIn',
  telegram: 'Telegram',
  snapchat: 'Snapchat',
  netflix: 'Netflix',
  amazon: 'Amazon',
  daraz: 'Daraz',
};

export function buildExternalServiceUrl(
  target: AppLaunchTarget,
  query: string
): string {
  const cleanQ = (query || '').trim();
  const q = encodeURIComponent(cleanQ);
  switch (target) {
    case 'youtube':
      return cleanQ
        ? `https://www.youtube.com/results?search_query=${q}`
        : 'https://www.youtube.com';
    case 'whatsapp':
      return cleanQ ? `https://wa.me/?text=${q}` : 'https://wa.me/';
    case 'instagram':
      return cleanQ
        ? `https://www.instagram.com/explore/tags/${encodeURIComponent(cleanQ.replace(/\s+/g, ''))}/`
        : 'https://www.instagram.com/';
    case 'facebook':
      return cleanQ
        ? `https://www.facebook.com/search/top?q=${q}`
        : 'https://www.facebook.com/';
    case 'tiktok':
      return cleanQ
        ? `https://www.tiktok.com/search?q=${q}`
        : 'https://www.tiktok.com/';
    case 'maps':
      return cleanQ
        ? `https://www.google.com/maps/search/?api=1&query=${q}`
        : 'https://maps.google.com/';
    case 'spotify':
      return cleanQ
        ? `https://open.spotify.com/search/${q}`
        : 'https://open.spotify.com/';
    case 'email':
      return cleanQ
        ? `mailto:?subject=${q}`
        : 'https://mail.google.com/';
    case 'dialer':
      return cleanQ ? `tel:${normalizePhoneForTel(cleanQ)}` : 'tel:';
    case 'calculator':
      return 'https://www.google.com/search?q=calculator';
    case 'twitter':
      return cleanQ
        ? `https://x.com/search?q=${q}`
        : 'https://x.com/';
    case 'linkedin':
      return cleanQ
        ? `https://www.linkedin.com/search/results/all/?keywords=${q}`
        : 'https://www.linkedin.com/';
    case 'telegram':
      return cleanQ
        ? `https://t.me/s/${encodeURIComponent(cleanQ.replace(/\s+/g, ''))}`
        : 'https://web.telegram.org/';
    case 'snapchat':
      return 'https://web.snapchat.com/';
    case 'netflix':
      return cleanQ
        ? `https://www.netflix.com/search?q=${q}`
        : 'https://www.netflix.com/';
    case 'amazon':
      return cleanQ
        ? `https://www.amazon.com/s?k=${q}`
        : 'https://www.amazon.com/';
    case 'daraz':
      return cleanQ
        ? `https://www.daraz.pk/catalog/?q=${q}`
        : 'https://www.daraz.pk/';
    case 'chrome':
    case 'google':
    default:
      return cleanQ
        ? `https://www.google.com/search?q=${q}`
        : 'https://www.google.com/';
  }
}

export function isMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
}

/**
 * Reliable direct app/link launcher:
 * - On mobile phones (standalone PWA / Chrome / Safari, non-iframe), uses direct
 *   native handoff (window.location.href for tel:/sms:, direct anchor/location for WhatsApp & YouTube)
 *   so calls, WhatsApp, and YouTube open immediately without browser popup blockers!
 * - Inside embedded iframes or desktop browsers, opens external apps cleanly in a new tab
 *   and still triggers tel:/sms: safely.
 */
export function triggerLinkNavigation(url: string, externalTab: boolean): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined' || !url) {
    return false;
  }
  try {
    const isTelOrSms = /^(?:tel|sms|mailto):/i.test(url);
    const inIframe = (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

    // Direct phone call / SMS: same-window navigation triggers native dialer/SMS immediately without popup blocking
    if (isTelOrSms) {
      if (!inIframe) {
        window.location.href = url;
        return true;
      }
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.target = '_top';
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      setTimeout(() => anchor.remove(), 150);
      return true;
    }

    // On mobile phones (not inside an iframe), installed Android/iOS app links hand off directly
    // via top-level navigation (avoids async popup-blocker!).
    const isDirectNativeMobileUrl =
      isMobileDevice() &&
      !inIframe &&
      /^https:\/\/(?:wa\.me|www\.youtube\.com|m\.youtube\.com|youtu\.be|maps\.google\.com|www\.google\.com\/maps|www\.instagram\.com|www\.facebook\.com|www\.tiktok\.com|open\.spotify\.com|mail\.google\.com|x\.com|www\.linkedin\.com|t\.me|www\.netflix\.com|www\.amazon\.com|www\.daraz\.pk)/i.test(
        url
      );

    if (isDirectNativeMobileUrl) {
      window.location.assign(url);
      return true;
    }

    const anchor = document.createElement('a');
    anchor.href = url;
    if (externalTab) {
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
    }
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    setTimeout(() => {
      anchor.remove();
    }, 150);
    return true;
  } catch {
    return false;
  }
}
