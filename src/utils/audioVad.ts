/**
 * Pure Voice Activity Detection (VAD) and spectral speech-band helpers for Jarvis.
 * Keeps background noise (fans, AC, street traffic, crowd chatter) from blocking
 * or falsely triggering speech capture while staying instant for foreground voice.
 */

export interface VadState {
  ambientRms: number;
  loudStreakMs: number;
  speechDetected: boolean;
  lastLoudAt: number;
  startedAt: number;
}

export interface SpeechBandMetrics {
  speechEnergy: number;
  noiseEnergy: number;
  snrRatio: number;
  isSpeechLike: boolean;
}

export function createInitialVadState(now: number): VadState {
  return {
    ambientRms: 0.004,
    loudStreakMs: 0,
    speechDetected: false,
    lastLoudAt: now,
    startedAt: now,
  };
}

/**
 * Computes normalized RMS (0..1) from an AnalyserNode byte time-domain buffer (0..255).
 */
export function computeTimeDomainRms(data: Uint8Array): number {
  if (data.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < data.length; i++) {
    const norm = (data[i] - 128) / 128;
    sumSq += norm * norm;
  }
  return Math.sqrt(sumSq / data.length);
}

/**
 * Analyzes FFT frequency bins (0..255 from AnalyserNode.getByteFrequencyData)
 * to compare human vocal formant energy (300 Hz - 3400 Hz) against out-of-band
 * background rumble (<250 Hz) and high-frequency hiss (>4000 Hz).
 */
export function computeSpeechBandMetrics(
  freqData: Uint8Array,
  sampleRate = 48000
): SpeechBandMetrics {
  const binCount = freqData.length;
  if (binCount === 0 || sampleRate <= 0) {
    return {speechEnergy: 0, noiseEnergy: 0, snrRatio: 1, isSpeechLike: false};
  }

  const nyquist = sampleRate / 2;
  const hzPerBin = nyquist / binCount;

  let speechSum = 0;
  let speechBins = 0;
  let noiseSum = 0;
  let noiseBins = 0;

  for (let i = 1; i < binCount; i++) {
    const hz = i * hzPerBin;
    const val = freqData[i] / 255;
    if (hz >= 300 && hz <= 3400) {
      speechSum += val;
      speechBins++;
    } else if (hz < 250 || hz >= 4000) {
      noiseSum += val;
      noiseBins++;
    }
  }

  const speechEnergy = speechBins > 0 ? speechSum / speechBins : 0;
  const noiseEnergy = noiseBins > 0 ? noiseSum / noiseBins : 0;
  const snrRatio = speechEnergy / (noiseEnergy + 0.015);
  const isSpeechLike = speechEnergy >= 0.045 && snrRatio >= 1.15;

  return {speechEnergy, noiseEnergy, snrRatio, isSpeechLike};
}

/**
 * Converts RMS (0..1) into a responsive 0..100 UI audio meter level.
 */
export function rmsToMeterLevel(rms: number): number {
  if (rms <= 0.002) return 0;
  return Math.min(100, Math.max(4, Math.round(rms * 580)));
}

/**
 * Evaluates a single audio frame (~16ms-50ms) and tells the recorder whether to:
 * - 'start': start capturing a new utterance (handsfree wake mode)
 * - 'stop_send': user finished speaking -> stop and transcribe
 * - 'stop_silent': timed out with no speech -> stop and discard
 * - 'continue': keep monitoring/recording
 */
export function evaluateVadFrame(params: {
  state: VadState;
  rms: number;
  now: number;
  dtMs: number;
  isRecording: boolean;
  mode: 'single' | 'handsfree';
  noiseShield?: boolean;
  wakeSensitivity?: 'low' | 'balanced' | 'high';
  speechBandSnr?: number;
  maxSingleMs?: number;
  maxHandsfreeMs?: number;
  silenceWindowMs?: number;
  activeTimeoutMs?: number;
}): {
  action: 'start' | 'stop_send' | 'stop_silent' | 'continue';
  isLoud: boolean;
} {
  const {
    state,
    rms,
    now,
    dtMs,
    isRecording,
    mode,
    noiseShield = false,
    wakeSensitivity = 'balanced',
    speechBandSnr,
    maxSingleMs = 16000,
    maxHandsfreeMs = 11000,
    silenceWindowMs = 1250,
    activeTimeoutMs = 12000,
  } = params;

  const sensOffset =
    wakeSensitivity === 'low' ? 0.35 : wakeSensitivity === 'high' ? -0.25 : 0;
  const singleMultiplier = noiseShield ? 1.55 : 1.65;
  const handsfreeMultiplier = Math.max(
    1.5,
    (noiseShield ? 1.95 : 2.1) + sensOffset
  );
  const minSingleFloor = noiseShield ? 0.0065 : 0.0055;
  const minHandsfreeFloor =
    wakeSensitivity === 'low'
      ? 0.016
      : wakeSensitivity === 'high'
        ? 0.0075
        : noiseShield
          ? 0.011
          : 0.010;

  const threshold =
    mode === 'single'
      ? Math.max(minSingleFloor, state.ambientRms * singleMultiplier)
      : Math.max(minHandsfreeFloor, state.ambientRms * handsfreeMultiplier);

  let isLoud = rms > threshold;

  // In Noise Shield mode, suppress low-rumble/hiss spikes that lack human vocal formants
  // unless the foreground signal is unmistakably loud (> 2.8x ambient).
  if (
    noiseShield &&
    isLoud &&
    typeof speechBandSnr === 'number' &&
    speechBandSnr < 0.95 &&
    rms < Math.max(0.055, state.ambientRms * 2.8)
  ) {
    isLoud = false;
  }

  // Adapt ambient noise floor (higher cap in noiseShield so loud rooms still allow clear foreground speech!)
  const maxAmbientCap = noiseShield ? 0.085 : 0.03;
  if (!isRecording && !isLoud) {
    const adaptRate = noiseShield ? 0.07 : 0.04;
    state.ambientRms = Math.min(
      maxAmbientCap,
      Math.max(0.002, state.ambientRms * (1 - adaptRate) + rms * adaptRate)
    );
  }

  if (mode === 'single') {
    if (isLoud) {
      state.speechDetected = true;
      state.lastLoudAt = now;
    }
    const elapsed = now - state.startedAt;
    const silenceFor = now - state.lastLoudAt;

    if (state.speechDetected && silenceFor >= silenceWindowMs && elapsed >= 450) {
      return {action: 'stop_send', isLoud};
    }
    if (elapsed >= maxSingleMs) {
      return {
        action: state.speechDetected ? 'stop_send' : 'stop_silent',
        isLoud,
      };
    }
    if (!state.speechDetected && elapsed >= activeTimeoutMs) {
      return {action: 'stop_silent', isLoud};
    }
    return {action: 'continue', isLoud};
  }

  // Hands-free wake-word monitoring mode
  if (!isRecording) {
    if (isLoud) {
      state.loudStreakMs += dtMs;
      const baseStreak = noiseShield ? 70 : 55;
      const streakRequiredMs =
        wakeSensitivity === 'low'
          ? baseStreak + 35
          : wakeSensitivity === 'high'
            ? Math.max(35, baseStreak - 20)
            : baseStreak;
      if (state.loudStreakMs >= streakRequiredMs) {
        state.loudStreakMs = 0;
        state.speechDetected = true;
        state.startedAt = now;
        state.lastLoudAt = now;
        return {action: 'start', isLoud};
      }
    } else {
      state.loudStreakMs = Math.max(0, state.loudStreakMs - dtMs * 2);
    }
    return {action: 'continue', isLoud};
  }

  // Currently recording a hands-free utterance
  if (isLoud) {
    state.lastLoudAt = now;
  }
  const elapsed = now - state.startedAt;
  const silenceFor = now - state.lastLoudAt;
  if (
    (silenceFor >= 580 && elapsed >= 280) ||
    elapsed >= maxHandsfreeMs
  ) {
    state.speechDetected = false;
    return {action: 'stop_send', isLoud};
  }

  return {action: 'continue', isLoud};
}
