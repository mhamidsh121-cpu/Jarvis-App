/**
 * Lightweight device & connection performance profiler for Jarvis.
 * Detects older / low-RAM / low-core phones and slow 2G/3G networks so Jarvis
 * automatically switches to smooth low-overhead rendering and lean audio budgets.
 */

import {isSlowNetwork, NetworkSpeedSnapshot, readNetworkSpeed} from './networkSpeed.ts';

export type DevicePerformanceTier = 'lite' | 'standard';

export interface DevicePerformanceHints {
  hardwareConcurrency?: number;
  deviceMemoryGb?: number;
  userAgent?: string;
  reducedMotion?: boolean;
  network?: NetworkSpeedSnapshot;
}

export interface DeviceRuntimeProfile {
  tier: DevicePerformanceTier;
  isLowEndPhone: boolean;
  isSlowConnection: boolean;
  maxCanvasDpr: number;
  targetFps: number;
  vadIntervalMs: number;
  maxLatticeNodes: number;
  preferBufferedTts: boolean;
}

const OLD_ANDROID_RE = /Android\s+([4-9]|10)\b/i;

export function detectDeviceRuntimeProfile(
  hints?: DevicePerformanceHints
): DeviceRuntimeProfile {
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & {deviceMemory?: number})
      : null;

  const cores =
    hints?.hardwareConcurrency ??
    (typeof nav?.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : 8);
  const ramGb =
    hints?.deviceMemoryGb ??
    (typeof nav?.deviceMemory === 'number' ? nav.deviceMemory : 8);
  const ua = hints?.userAgent ?? (nav?.userAgent || '');
  const reducedMotion =
    hints?.reducedMotion ??
    (typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches));
  const net = hints?.network ?? readNetworkSpeed();
  const slowNet = isSlowNetwork(net);

  const isMobileUa = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const isOldAndroid = OLD_ANDROID_RE.test(ua);
  const isLowSpec =
    ramGb <= 3 || cores <= 4 || isOldAndroid || Boolean(net.saveData);
  const isLowEndPhone = (isMobileUa && isLowSpec) || isOldAndroid || ramGb <= 2;

  const tier: DevicePerformanceTier =
    isLowEndPhone || reducedMotion || (isMobileUa && slowNet)
      ? 'lite'
      : 'standard';

  return {
    tier,
    isLowEndPhone,
    isSlowConnection: slowNet,
    maxCanvasDpr: tier === 'lite' ? 1 : 2,
    targetFps: reducedMotion ? 10 : tier === 'lite' ? 18 : 30,
    vadIntervalMs: tier === 'lite' ? 55 : isMobileUa ? 42 : 30,
    maxLatticeNodes: tier === 'lite' ? 48 : 90,
    preferBufferedTts: slowNet || isOldAndroid || isLowEndPhone,
  };
}
