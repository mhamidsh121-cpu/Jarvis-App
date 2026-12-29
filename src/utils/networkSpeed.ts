export type EffectiveConnectionType = 'slow-2g' | '2g' | '3g' | '4g' | 'unknown';

export interface NetworkSpeedSnapshot {
  online: boolean;
  effectiveType: EffectiveConnectionType;
  downlinkMbps: number | null;
  rttMs: number | null;
  saveData: boolean;
}

export interface AssistantTimeouts {
  streamMs: number;
  unaryMs: number;
  transcribeMs: number;
  mediaSearchMs: number;
}

interface BrowserNetworkInformation {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

function getBrowserConnection(): BrowserNetworkInformation | null {
  if (typeof navigator === 'undefined') return null;
  const nav = navigator as Navigator & {
    connection?: BrowserNetworkInformation;
    mozConnection?: BrowserNetworkInformation;
    webkitConnection?: BrowserNetworkInformation;
  };
  return nav.connection || nav.mozConnection || nav.webkitConnection || null;
}

export function readNetworkSpeed(): NetworkSpeedSnapshot {
  const online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  const conn = getBrowserConnection();
  const rawType = (conn?.effectiveType || '').toLowerCase();
  const effectiveType: EffectiveConnectionType =
    rawType === 'slow-2g' || rawType === '2g' || rawType === '3g' || rawType === '4g'
      ? rawType
      : 'unknown';

  return {
    online,
    effectiveType,
    downlinkMbps: typeof conn?.downlink === 'number' && Number.isFinite(conn.downlink) ? conn.downlink : null,
    rttMs: typeof conn?.rtt === 'number' && Number.isFinite(conn.rtt) ? conn.rtt : null,
    saveData: Boolean(conn?.saveData),
  };
}

/**
 * Returns true when the user is on a constrained mobile connection (slow-2g, 2g, 3g,
 * Data Saver enabled, low downlink < 1.5 Mbps, or high RTT >= 450ms).
 */
export function isSlowNetwork(snapshot: NetworkSpeedSnapshot = readNetworkSpeed()): boolean {
  if (!snapshot.online) return true;
  if (snapshot.saveData) return true;
  if (
    snapshot.effectiveType === 'slow-2g' ||
    snapshot.effectiveType === '2g' ||
    snapshot.effectiveType === '3g'
  ) {
    return true;
  }
  if (snapshot.downlinkMbps !== null && snapshot.downlinkMbps > 0 && snapshot.downlinkMbps < 1.5) {
    return true;
  }
  if (snapshot.rttMs !== null && snapshot.rttMs >= 450) {
    return true;
  }
  return false;
}

/**
 * Very constrained connection (2G / slow-2g / Data Saver / offline) where
 * downloading 24kHz TTS audio would add multi-second lag.
 */
export function shouldPreferInstantLocalVoice(
  snapshot: NetworkSpeedSnapshot = readNetworkSpeed(),
): boolean {
  if (!snapshot.online) return true;
  if (snapshot.saveData) return true;
  if (snapshot.effectiveType === 'slow-2g' || snapshot.effectiveType === '2g') {
    return true;
  }
  if (snapshot.downlinkMbps !== null && snapshot.downlinkMbps > 0 && snapshot.downlinkMbps < 0.7) {
    return true;
  }
  return false;
}

/**
 * Optimal Opus voice bitrate for MediaRecorder:
 * Speech stays crystal-clear for Gemini transcription at 10-14 kbps while
 * cutting upload payload roughly in half compared to 24 kbps.
 */
export function getOptimalAudioBitrate(
  snapshot: NetworkSpeedSnapshot = readNetworkSpeed(),
): number {
  if (shouldPreferInstantLocalVoice(snapshot)) return 10000;
  if (isSlowNetwork(snapshot)) return 14000;
  return 24000;
}

/**
 * Adaptive client-side fetch timeouts so slow 2G/3G networks get enough grace
 * to upload voice & stream AI replies without premature timeout errors.
 */
export function getAssistantTimeouts(
  snapshot: NetworkSpeedSnapshot = readNetworkSpeed(),
): AssistantTimeouts {
  if (isSlowNetwork(snapshot)) {
    return {
      streamMs: 24000,
      unaryMs: 22000,
      transcribeMs: 18000,
      mediaSearchMs: 14000,
    };
  }
  return {
    streamMs: 14000,
    unaryMs: 13000,
    transcribeMs: 10500,
    mediaSearchMs: 8500,
  };
}
