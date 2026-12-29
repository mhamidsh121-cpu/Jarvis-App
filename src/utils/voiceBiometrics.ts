/**
 * Pure On-Device Acoustic Speaker Verification (Owner Voiceprint) Engine.
 * Extracts vocal tract mel-band spectral envelope, fundamental pitch (F0),
 * spectral centroid, rolloff, and zero-crossing rate from PCM or AnalyserNode FFT
 * frames so Jarvis activates and obeys ONLY its registered owner's voice.
 *
 * 100% pure TypeScript with zero browser DOM globals — fully unit-tested via node:test.
 */

export type VoiceLockStrictness = 'relaxed' | 'balanced' | 'strict';

export const VOICEPRINT_MEL_BANDS = 20;
export const VOICEPRINT_MFCC_COUNT = 12;

export interface VoiceFrameFeatures {
  /** 20-dim mean-centered, L2-normalized log-mel spectral envelope (vocal tract timbre) */
  mel: number[];
  /** 12-dim DCT-II MFCC vector (C1..C12, energy-invariant vocal tract fingerprint) */
  mfcc?: number[];
  /** Estimated fundamental frequency in Hz (0 if unvoiced/noisy) */
  pitchHz: number;
  /** Normalized spectral centroid (0..1 across 0..7000 Hz) */
  centroid: number;
  /** Normalized 85% spectral rolloff (0..1 across 0..7000 Hz) */
  rolloff: number;
  /** Zero-crossing rate (0..0.5) */
  zcr: number;
  /** Frame RMS energy (0..1) */
  rms: number;
  /** Timestamp ms when captured (used by rolling real-time buffer) */
  atMs?: number;
}

export interface SpeakerVoiceSignature {
  mel: number[];
  mfcc?: number[];
  medianPitchHz: number;
  pitchStdHz: number;
  centroid: number;
  rolloff: number;
  zcr: number;
  voicedFrameCount: number;
}

export interface OwnerVoiceProfile {
  version: 1;
  ownerName: string;
  enrolledAt: string;
  sampleCount: number;
  meanMel: number[];
  sampleMels: number[][];
  meanMfcc?: number[];
  sampleMfccs?: number[][];
  meanPitchHz: number;
  pitchToleranceHz: number;
  meanCentroid: number;
  meanRolloff: number;
  meanZcr: number;
}

export interface VoiceVerificationResult {
  matched: boolean;
  /** 0..100 overall biometric confidence score */
  score: number;
  /** Threshold required for the chosen strictness (0..100) */
  threshold: number;
  /** Sub-scores for diagnostics / test UI */
  timbreScore: number;
  pitchScore: number;
  shapeScore: number;
  voicedFrameCount: number;
  reason: 'owner_verified' | 'speaker_mismatch' | 'insufficient_audio';
}

// Precomputed 20 mel-spaced frequency band edges between 100 Hz and 6400 Hz
const MEL_EDGES_HZ: number[] = (() => {
  const hzToMel = (hz: number) => 2595 * Math.log10(1 + hz / 700);
  const melToHz = (mel: number) => 700 * (Math.pow(10, mel / 2595) - 1);
  const lowMel = hzToMel(100);
  const highMel = hzToMel(6400);
  const edges: number[] = [];
  for (let i = 0; i <= VOICEPRINT_MEL_BANDS + 1; i++) {
    const m = lowMel + ((highMel - lowMel) * i) / (VOICEPRINT_MEL_BANDS + 1);
    edges.push(melToHz(m));
  }
  return edges;
})();

// Precomputed DCT-II basis for 12 energy-invariant MFCC coefficients (k = 1..12) over 20 mel bands
const DCT_BASIS: number[][] = (() => {
  const basis: number[][] = [];
  for (let k = 1; k <= VOICEPRINT_MFCC_COUNT; k++) {
    const row = new Array<number>(VOICEPRINT_MEL_BANDS);
    for (let b = 0; b < VOICEPRINT_MEL_BANDS; b++) {
      row[b] = Math.cos((Math.PI * k * (b + 0.5)) / VOICEPRINT_MEL_BANDS);
    }
    basis.push(row);
  }
  return basis;
})();

/**
 * Computes L2-normalized 12-coeff DCT-II MFCC vector (C1..C12) from a 20-band log-mel vector.
 * Skips C0 (energy) so speaking volume or phone distance cannot spoof speaker identity.
 */
export function computeMfccFromMel(mel: number[]): number[] {
  if (mel.length !== VOICEPRINT_MEL_BANDS) {
    return new Array<number>(VOICEPRINT_MFCC_COUNT).fill(0);
  }
  const raw = new Array<number>(VOICEPRINT_MFCC_COUNT);
  for (let k = 0; k < VOICEPRINT_MFCC_COUNT; k++) {
    const row = DCT_BASIS[k];
    let acc = 0;
    for (let b = 0; b < VOICEPRINT_MEL_BANDS; b++) {
      acc += mel[b] * row[b];
    }
    // Gentle cepstral liftering emphasizes speaker-specific vocal-tract formants (C2..C10)
    const lifter = 1 + 0.5 * 12 * Math.sin((Math.PI * (k + 1)) / 12);
    raw[k] = acc * lifter;
  }
  return normalizeFeatureVector(raw);
}

/**
 * Normalizes a vector by subtracting its mean (cepstral mean normalization — removes mic gain/EQ tilt)
 * and scaling to unit L2 norm so cosine similarity purely measures vocal tract shape.
 */
export function normalizeFeatureVector(vec: number[]): number[] {
  const n = vec.length;
  if (n === 0) return [];
  let sum = 0;
  for (let i = 0; i < n; i++) sum += vec[i];
  const mean = sum / n;
  const centered = new Array<number>(n);
  let normSq = 0;
  for (let i = 0; i < n; i++) {
    const v = vec[i] - mean;
    centered[i] = v;
    normSq += v * v;
  }
  const norm = Math.sqrt(normSq);
  if (norm < 1e-8) {
    return new Array<number>(n).fill(0);
  }
  for (let i = 0; i < n; i++) {
    centered[i] /= norm;
  }
  return centered;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na * nb);
  if (denom < 1e-8) return 0;
  return Math.max(-1, Math.min(1, dot / denom));
}

/**
 * Estimates fundamental pitch F0 (75 Hz - 360 Hz) from a time-domain speech frame
 * using normalized autocorrelation with parabolic peak refinement.
 */
export function estimatePitchHz(
  frame: Float32Array,
  sampleRate: number
): number {
  const n = frame.length;
  if (n < 128 || sampleRate < 8000) return 0;

  // Remove DC offset and compute frame energy
  let mean = 0;
  for (let i = 0; i < n; i++) mean += frame[i];
  mean /= n;

  let energy = 0;
  const centered = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const v = frame[i] - mean;
    centered[i] = v;
    energy += v * v;
  }
  const rms = Math.sqrt(energy / n);
  if (rms < 0.008) return 0;

  const minLag = Math.max(20, Math.floor(sampleRate / 360));
  const maxLag = Math.min(Math.floor(n * 0.65), Math.floor(sampleRate / 75));
  if (maxLag <= minLag + 2) return 0;

  let bestLag = -1;
  let bestCorr = 0;
  const corrs = new Float32Array(maxLag + 2);

  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    let e1 = 0;
    let e2 = 0;
    const limit = n - lag;
    for (let i = 0; i < limit; i++) {
      const x1 = centered[i];
      const x2 = centered[i + lag];
      sum += x1 * x2;
      e1 += x1 * x1;
      e2 += x2 * x2;
    }
    const denom = Math.sqrt(e1 * e2);
    const corr = denom > 1e-8 ? sum / denom : 0;
    corrs[lag] = corr;
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }

  // Require clear periodicity (rejects unvoiced hiss/noise)
  if (bestLag < minLag || bestCorr < 0.36) return 0;

  // Guard against octave-down double-lag errors: prefer shortest strong harmonic lag >= 88% of peak
  for (let lag = minLag; lag < bestLag; lag++) {
    if (
      corrs[lag] >= bestCorr * 0.88 &&
      corrs[lag] >= corrs[lag - 1] &&
      corrs[lag] >= corrs[lag + 1]
    ) {
      bestLag = lag;
      break;
    }
  }

  // Parabolic interpolation around bestLag for sub-sample Hz precision
  const prev = corrs[bestLag - 1] || 0;
  const curr = corrs[bestLag] || 0;
  const next = corrs[bestLag + 1] || 0;
  const denom = prev - 2 * curr + next;
  const delta = Math.abs(denom) > 1e-6 ? (0.5 * (prev - next)) / denom : 0;
  const refinedLag = bestLag + Math.max(-0.5, Math.min(0.5, delta));

  return refinedLag > 0 ? sampleRate / refinedLag : 0;
}

/**
 * In-place Radix-2 Cooley-Tukey FFT on power-of-2 arrays (re, im).
 */
function fftRadix2(re: Float32Array, im: Float32Array): void {
  const n = re.length;
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = (-2 * Math.PI) / size;
    for (let i = 0; i < n; i += size) {
      for (let k = 0; k < half; k++) {
        const angle = step * k;
        const wr = Math.cos(angle);
        const wi = Math.sin(angle);
        const evenIdx = i + k;
        const oddIdx = evenIdx + half;
        const tre = wr * re[oddIdx] - wi * im[oddIdx];
        const tim = wr * im[oddIdx] + wi * re[oddIdx];
        re[oddIdx] = re[evenIdx] - tre;
        im[oddIdx] = im[evenIdx] - tim;
        re[evenIdx] += tre;
        im[evenIdx] += tim;
      }
    }
  }
}

/**
 * Computes mel-band log-energies, centroid, and rolloff from a linear magnitude spectrum.
 */
function extractSpectralFeaturesFromMagnitudes(
  mags: Float32Array,
  sampleRate: number
): {
  mel: number[];
  mfcc: number[];
  centroid: number;
  rolloff: number;
  speechBandRatio: number;
} {
  const binCount = mags.length;
  const nyquist = sampleRate / 2;
  const hzPerBin = nyquist / binCount;

  const melEnergies = new Array<number>(VOICEPRINT_MEL_BANDS).fill(0);
  let totalMag = 0;
  let weightedHz = 0;
  let speechMag = 0;
  let outBandMag = 0;

  for (let i = 1; i < binCount; i++) {
    const hz = i * hzPerBin;
    const mag = mags[i];
    if (hz >= 100 && hz <= 6400) {
      totalMag += mag;
      weightedHz += hz * mag;
    }
    if (hz >= 150 && hz <= 3800) {
      speechMag += mag;
    } else if (hz < 100 || hz > 4800) {
      outBandMag += mag;
    }
  }

  // Triangular mel filterbank
  for (let b = 0; b < VOICEPRINT_MEL_BANDS; b++) {
    const left = MEL_EDGES_HZ[b];
    const center = MEL_EDGES_HZ[b + 1];
    const right = MEL_EDGES_HZ[b + 2];
    let bandEnergy = 0;
    const startBin = Math.max(1, Math.floor(left / hzPerBin));
    const endBin = Math.min(binCount - 1, Math.ceil(right / hzPerBin));
    for (let i = startBin; i <= endBin; i++) {
      const hz = i * hzPerBin;
      let weight = 0;
      if (hz >= left && hz <= center && center > left) {
        weight = (hz - left) / (center - left);
      } else if (hz > center && hz <= right && right > center) {
        weight = (right - hz) / (right - center);
      }
      bandEnergy += mags[i] * mags[i] * weight;
    }
    melEnergies[b] = Math.log10(bandEnergy + 1e-6);
  }

  const centroidHz = totalMag > 1e-8 ? weightedHz / totalMag : 0;

  // 85% spectral rolloff
  const targetMag = totalMag * 0.85;
  let accMag = 0;
  let rolloffHz = 6400;
  for (let i = 1; i < binCount; i++) {
    const hz = i * hzPerBin;
    if (hz < 100 || hz > 6400) continue;
    accMag += mags[i];
    if (accMag >= targetMag) {
      rolloffHz = hz;
      break;
    }
  }

  const normalizedMel = normalizeFeatureVector(melEnergies);
  const speechBandRatio = speechMag / (outBandMag + 1e-5);
  return {
    mel: normalizedMel,
    mfcc: computeMfccFromMel(normalizedMel),
    centroid: Math.max(0, Math.min(1, centroidHz / 6400)),
    rolloff: Math.max(0, Math.min(1, rolloffHz / 6400)),
    speechBandRatio,
  };
}

// Reusable Hann windows by power-of-2 frame size for zero-GC live analyser FFT extraction
const HANN_CACHE = new Map<number, Float32Array>();
function getHannWindow(size: number): Float32Array {
  let w = HANN_CACHE.get(size);
  if (!w) {
    w = new Float32Array(size);
    for (let i = 0; i < size; i++) {
      w[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (size - 1)));
    }
    HANN_CACHE.set(size, w);
  }
  return w;
}

/**
 * Extracts voiceprint features from a live browser AnalyserNode frame using the EXACT SAME
 * Hann-windowed PCM FFT + Mel + MFCC + Pitch pipeline as offline PCM enrollment.
 * This eliminates AnalyserNode dB-smoothing drift so Owner scores stay high while strangers are strictly blocked.
 */
export function extractFrameFeaturesFromAnalyser(params: {
  timeDomainByte?: Uint8Array;
  timeDomainFloat?: Float32Array;
  freqByte?: Uint8Array;
  sampleRate: number;
  minRms?: number;
  nowMs?: number;
}): VoiceFrameFeatures | null {
  const {timeDomainByte, timeDomainFloat, sampleRate, minRms = 0.012, nowMs} = params;
  const rawLen = timeDomainFloat?.length ?? timeDomainByte?.length ?? 0;
  if (rawLen < 256 || sampleRate < 8000) return null;

  // Pick largest power-of-2 length <= rawLen (typically 2048 or 1024)
  let frameSize = 256;
  while ((frameSize << 1) <= rawLen && frameSize < 2048) {
    frameSize <<= 1;
  }

  const pcm = new Float32Array(frameSize);
  let sumSq = 0;
  let zeroCrossings = 0;
  let prev = 0;
  if (timeDomainFloat && timeDomainFloat.length >= frameSize) {
    for (let i = 0; i < frameSize; i++) {
      const v = timeDomainFloat[i];
      pcm[i] = v;
      sumSq += v * v;
      if (i > 0 && ((v >= 0 && prev < 0) || (v < 0 && prev >= 0))) {
        zeroCrossings++;
      }
      prev = v;
    }
  } else if (timeDomainByte && timeDomainByte.length >= frameSize) {
    for (let i = 0; i < frameSize; i++) {
      const v = (timeDomainByte[i] - 128) / 128;
      pcm[i] = v;
      sumSq += v * v;
      if (i > 0 && ((v >= 0 && prev < 0) || (v < 0 && prev >= 0))) {
        zeroCrossings++;
      }
      prev = v;
    }
  } else {
    return null;
  }

  const rms = Math.sqrt(sumSq / frameSize);
  if (rms < minRms) return null;

  const hann = getHannWindow(frameSize);
  const re = new Float32Array(frameSize);
  const im = new Float32Array(frameSize);
  for (let i = 0; i < frameSize; i++) {
    re[i] = pcm[i] * hann[i];
  }
  fftRadix2(re, im);

  const half = frameSize >> 1;
  const mags = new Float32Array(half);
  for (let i = 0; i < half; i++) {
    mags[i] = Math.hypot(re[i], im[i]) / frameSize;
  }

  const spec = extractSpectralFeaturesFromMagnitudes(mags, sampleRate);
  if (spec.speechBandRatio < 0.72) return null;

  const pitchHz = estimatePitchHz(pcm, sampleRate);
  return {
    mel: spec.mel,
    mfcc: spec.mfcc,
    pitchHz,
    centroid: spec.centroid,
    rolloff: spec.rolloff,
    zcr: zeroCrossings / frameSize,
    rms,
    atMs: nowMs,
  };
}

/**
 * Extracts a full SpeakerVoiceSignature directly from decoded mono Float32 PCM audio
 * (used for high-precision 3-sample enrollment, Live Voice Test, and Layer B recordings).
 */
export function extractSpeakerSignatureFromPcm(
  pcm: Float32Array,
  sampleRate: number,
  minRms = 0.012
): SpeakerVoiceSignature | null {
  if (!pcm || pcm.length < 1024 || sampleRate < 8000) return null;

  // Choose power-of-2 frame size ~32-42ms for clean pitch + formant resolution
  const frameSize = sampleRate >= 32000 ? 2048 : 1024;
  const hopSize = frameSize >> 1;
  if (pcm.length < frameSize) return null;

  // Precompute Hann window
  const hann = new Float32Array(frameSize);
  for (let i = 0; i < frameSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (frameSize - 1)));
  }

  const frames: VoiceFrameFeatures[] = [];
  const re = new Float32Array(frameSize);
  const im = new Float32Array(frameSize);
  const mags = new Float32Array(frameSize >> 1);

  for (let offset = 0; offset + frameSize <= pcm.length; offset += hopSize) {
    const slice = pcm.subarray(offset, offset + frameSize);
    let sumSq = 0;
    let zc = 0;
    for (let i = 0; i < frameSize; i++) {
      const v = slice[i];
      sumSq += v * v;
      if (i > 0 && ((v >= 0 && slice[i - 1] < 0) || (v < 0 && slice[i - 1] >= 0))) {
        zc++;
      }
      re[i] = v * hann[i];
      im[i] = 0;
    }
    const rms = Math.sqrt(sumSq / frameSize);
    if (rms < minRms) continue;

    fftRadix2(re, im);
    const half = frameSize >> 1;
    for (let i = 0; i < half; i++) {
      mags[i] = Math.hypot(re[i], im[i]) / frameSize;
    }

    const spec = extractSpectralFeaturesFromMagnitudes(mags, sampleRate);
    if (spec.speechBandRatio < 0.7) continue;

    const pitchHz = estimatePitchHz(slice, sampleRate);
    frames.push({
      mel: spec.mel,
      mfcc: spec.mfcc,
      pitchHz,
      centroid: spec.centroid,
      rolloff: spec.rolloff,
      zcr: zc / frameSize,
      rms,
    });
  }

  return aggregateFramesToSignature(frames);
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Aggregates a collection of voiced VoiceFrameFeatures into one stable SpeakerVoiceSignature.
 * Weights frames by speech RMS energy so clear foreground vowels dominate over quiet pauses.
 */
export function aggregateFramesToSignature(
  frames: VoiceFrameFeatures[]
): SpeakerVoiceSignature | null {
  if (frames.length < 4) return null;

  const sumMel = new Array<number>(VOICEPRINT_MEL_BANDS).fill(0);
  const sumMfcc = new Array<number>(VOICEPRINT_MFCC_COUNT).fill(0);
  let totalWeight = 0;
  let centroidAcc = 0;
  let rolloffAcc = 0;
  let zcrAcc = 0;
  const pitches: number[] = [];

  for (const f of frames) {
    const w = Math.max(0.01, f.rms);
    totalWeight += w;
    for (let b = 0; b < VOICEPRINT_MEL_BANDS; b++) {
      sumMel[b] += (f.mel[b] || 0) * w;
    }
    const fMfcc =
      f.mfcc && f.mfcc.length === VOICEPRINT_MFCC_COUNT
        ? f.mfcc
        : computeMfccFromMel(f.mel);
    for (let k = 0; k < VOICEPRINT_MFCC_COUNT; k++) {
      sumMfcc[k] += (fMfcc[k] || 0) * w;
    }
    centroidAcc += f.centroid * w;
    rolloffAcc += f.rolloff * w;
    zcrAcc += f.zcr * w;
    if (f.pitchHz >= 75 && f.pitchHz <= 360) {
      pitches.push(f.pitchHz);
    }
  }

  if (totalWeight <= 0) return null;

  const avgMel = sumMel.map((v) => v / totalWeight);
  const normalizedMel = normalizeFeatureVector(avgMel);
  const normalizedMfcc = normalizeFeatureVector(
    sumMfcc.map((v) => v / totalWeight)
  );

  const medianPitchHz = computeMedian(pitches);
  let pitchVar = 0;
  if (pitches.length >= 2) {
    for (const p of pitches) {
      const diff = p - medianPitchHz;
      pitchVar += diff * diff;
    }
    pitchVar /= pitches.length;
  }

  return {
    mel: normalizedMel,
    mfcc: normalizedMfcc,
    medianPitchHz,
    pitchStdHz: Math.sqrt(pitchVar),
    centroid: centroidAcc / totalWeight,
    rolloff: rolloffAcc / totalWeight,
    zcr: zcrAcc / totalWeight,
    voicedFrameCount: frames.length,
  };
}

/**
 * Builds an OwnerVoiceProfile from 1 or more enrolled SpeakerVoiceSignatures (recommended: 3 samples).
 */
export function buildOwnerVoiceProfile(
  samples: SpeakerVoiceSignature[],
  ownerName = 'Owner'
): OwnerVoiceProfile | null {
  const valid = samples.filter(
    (s) => s.voicedFrameCount >= 4 && s.mel.length === VOICEPRINT_MEL_BANDS
  );
  if (valid.length === 0) return null;

  const sumMel = new Array<number>(VOICEPRINT_MEL_BANDS).fill(0);
  const sumMfcc = new Array<number>(VOICEPRINT_MFCC_COUNT).fill(0);
  const sampleMfccs: number[][] = [];
  let pitchSum = 0;
  let pitchCount = 0;
  let pitchStdAcc = 0;
  let centroidSum = 0;
  let rolloffSum = 0;
  let zcrSum = 0;

  for (const s of valid) {
    for (let b = 0; b < VOICEPRINT_MEL_BANDS; b++) {
      sumMel[b] += s.mel[b];
    }
    const sMfcc =
      s.mfcc && s.mfcc.length === VOICEPRINT_MFCC_COUNT
        ? s.mfcc
        : computeMfccFromMel(s.mel);
    sampleMfccs.push(sMfcc);
    for (let k = 0; k < VOICEPRINT_MFCC_COUNT; k++) {
      sumMfcc[k] += sMfcc[k];
    }
    if (s.medianPitchHz > 0) {
      pitchSum += s.medianPitchHz;
      pitchCount++;
      pitchStdAcc += s.pitchStdHz;
    }
    centroidSum += s.centroid;
    rolloffSum += s.rolloff;
    zcrSum += s.zcr;
  }

  const meanMel = normalizeFeatureVector(sumMel.map((v) => v / valid.length));
  const meanMfcc = normalizeFeatureVector(sumMfcc.map((v) => v / valid.length));
  const meanPitchHz = pitchCount > 0 ? pitchSum / pitchCount : 0;
  const avgPitchStd = pitchCount > 0 ? pitchStdAcc / pitchCount : 20;
  // Tight natural day-to-day owner pitch spread (22 Hz to 42 Hz)
  const pitchToleranceHz = Math.max(22, Math.min(42, avgPitchStd * 1.4 + 14));

  return {
    version: 1,
    ownerName: ownerName.trim() || 'Owner',
    enrolledAt: new Date().toISOString(),
    sampleCount: valid.length,
    meanMel,
    sampleMels: valid.map((s) => s.mel),
    meanMfcc,
    sampleMfccs,
    meanPitchHz,
    pitchToleranceHz,
    meanCentroid: centroidSum / valid.length,
    meanRolloff: rolloffSum / valid.length,
    meanZcr: zcrSum / valid.length,
  };
}

export function getStrictnessThreshold(strictness: VoiceLockStrictness): number {
  if (strictness === 'strict') return 85;
  if (strictness === 'relaxed') return 72;
  return 79; // balanced
}

/**
 * Verifies whether a live SpeakerVoiceSignature strictly matches the enrolled OwnerVoiceProfile.
 * Uses multi-gate rejection: MFCC vocal-tract timbre + 20-band Mel envelope + F0 pitch semitone guard.
 * Every gate must pass so other people (even same-gender voices on the same phone mic) are blocked.
 */
export function verifySpeakerVoice(
  live: SpeakerVoiceSignature | null,
  profile: OwnerVoiceProfile,
  strictness: VoiceLockStrictness = 'strict'
): VoiceVerificationResult {
  const threshold = getStrictnessThreshold(strictness);
  if (!live || live.voicedFrameCount < 4) {
    return {
      matched: false,
      score: 0,
      threshold,
      timbreScore: 0,
      pitchScore: 0,
      shapeScore: 0,
      voicedFrameCount: live?.voicedFrameCount ?? 0,
      reason: 'insufficient_audio',
    };
  }

  // 1. 12-coeff DCT-II MFCC vocal-tract cosine (energy-invariant, isolates individual speaker timbre)
  const liveMfcc =
    live.mfcc && live.mfcc.length === VOICEPRINT_MFCC_COUNT
      ? live.mfcc
      : computeMfccFromMel(live.mel);
  const profileMeanMfcc =
    profile.meanMfcc && profile.meanMfcc.length === VOICEPRINT_MFCC_COUNT
      ? profile.meanMfcc
      : computeMfccFromMel(profile.meanMel);
  const profileSampleMfccs =
    profile.sampleMfccs && profile.sampleMfccs.length > 0
      ? profile.sampleMfccs
      : profile.sampleMels.map((m) => computeMfccFromMel(m));

  const centroidMfccCos = cosineSimilarity(liveMfcc, profileMeanMfcc);
  let bestSampleMfccCos = centroidMfccCos;
  for (const sMfcc of profileSampleMfccs) {
    const c = cosineSimilarity(liveMfcc, sMfcc);
    if (c > bestSampleMfccCos) bestSampleMfccCos = c;
  }
  const mfccCos = centroidMfccCos * 0.65 + bestSampleMfccCos * 0.35;

  // 2. 20-band Log-Mel spectral envelope cosine (no artificial +0.1 score inflation!)
  const centroidMelCos = cosineSimilarity(live.mel, profile.meanMel);
  let bestSampleMelCos = centroidMelCos;
  for (const sMel of profile.sampleMels) {
    const c = cosineSimilarity(live.mel, sMel);
    if (c > bestSampleMelCos) bestSampleMelCos = c;
  }
  const melCos = centroidMelCos * 0.65 + bestSampleMelCos * 0.35;

  const mfccScore = Math.max(0, Math.min(100, mfccCos * 100));
  const melScore = Math.max(0, Math.min(100, melCos * 100));
  const timbreScore = mfccScore * 0.62 + melScore * 0.38;

  // 3. Fundamental Pitch (F0) similarity in musical semitones (tight decay for strict speaker lock)
  let pitchScore = 60;
  let hasPitchComparison = false;
  let semitoneDiff = 0;
  if (live.medianPitchHz >= 75 && profile.meanPitchHz >= 75) {
    hasPitchComparison = true;
    semitoneDiff = Math.abs(12 * Math.log2(live.medianPitchHz / profile.meanPitchHz));
    // 0 st -> 100%, 1.5 st -> 88%, 3.0 st -> 60%, 4.5 st -> 32%, 6+ st -> <14%
    pitchScore = Math.max(0, Math.min(100, 100 * Math.exp(-(semitoneDiff * semitoneDiff) / 18)));
  }

  // 4. Spectral shape closeness (low weight so identical phone microphone EQ cannot spoof owner!)
  const centroidDist = Math.abs(live.centroid - profile.meanCentroid);
  const rolloffDist = Math.abs(live.rolloff - profile.meanRolloff);
  const zcrDist = Math.abs(live.zcr - profile.meanZcr);
  const shapeErr = centroidDist * 2.0 + rolloffDist * 1.6 + zcrDist * 2.4;
  const shapeScore = Math.max(0, Math.min(100, 100 * Math.exp(-shapeErr * 3.5)));

  const rawScore = hasPitchComparison
    ? mfccScore * 0.45 + melScore * 0.27 + pitchScore * 0.22 + shapeScore * 0.06
    : mfccScore * 0.56 + melScore * 0.34 + shapeScore * 0.10;

  const score = Math.round(Math.max(0, Math.min(100, rawScore)));

  // Multi-Gate Strict Security Guards (EVERY gate must pass!)
  const minMfccCos = strictness === 'strict' ? 0.78 : strictness === 'balanced' ? 0.71 : 0.62;
  const minMelCos = strictness === 'strict' ? 0.75 : strictness === 'balanced' ? 0.67 : 0.58;
  const maxSemitones = strictness === 'strict' ? 3.1 : strictness === 'balanced' ? 4.1 : 5.2;

  const passedTimbreGates = mfccCos >= minMfccCos && melCos >= minMelCos;
  const passedPitchGate = !hasPitchComparison || semitoneDiff <= maxSemitones;
  const matched = passedTimbreGates && passedPitchGate && score >= threshold;

  return {
    matched,
    score,
    threshold,
    timbreScore: Math.round(timbreScore),
    pitchScore: Math.round(pitchScore),
    shapeScore: Math.round(shapeScore),
    voicedFrameCount: live.voicedFrameCount,
    reason: matched ? 'owner_verified' : 'speaker_mismatch',
  };
}

/**
 * Lightweight rolling ring-buffer for live real-time SpeechRecognition speaker verification.
 * Stores the most recent ~4 seconds of voiced audio frames and prunes expired frames automatically.
 */
export class RollingVoiceSampleBuffer {
  private frames: VoiceFrameFeatures[] = [];
  private readonly maxWindowMs: number;
  private readonly maxFrames: number;

  constructor(maxWindowMs = 4200, maxFrames = 140) {
    this.maxWindowMs = maxWindowMs;
    this.maxFrames = maxFrames;
  }

  push(frame: VoiceFrameFeatures, nowMs = Date.now()): void {
    this.frames.push({...frame, atMs: frame.atMs ?? nowMs});
    this.prune(nowMs);
  }

  prune(nowMs = Date.now()): void {
    const cutoff = nowMs - this.maxWindowMs;
    let firstValid = 0;
    while (
      firstValid < this.frames.length &&
      (this.frames[firstValid].atMs ?? 0) < cutoff
    ) {
      firstValid++;
    }
    if (firstValid > 0) {
      this.frames = this.frames.slice(firstValid);
    }
    if (this.frames.length > this.maxFrames) {
      this.frames = this.frames.slice(this.frames.length - this.maxFrames);
    }
  }

  getRecentSignature(
    windowMs = 3200,
    nowMs = Date.now()
  ): SpeakerVoiceSignature | null {
    this.prune(nowMs);
    const cutoff = nowMs - windowMs;
    const recent = this.frames.filter((f) => (f.atMs ?? 0) >= cutoff);
    return aggregateFramesToSignature(recent);
  }

  getRecentFrameCount(windowMs = 3200, nowMs = Date.now()): number {
    this.prune(nowMs);
    const cutoff = nowMs - windowMs;
    return this.frames.filter((f) => (f.atMs ?? 0) >= cutoff).length;
  }

  clear(): void {
    this.frames = [];
  }
}

export function isValidOwnerVoiceProfile(raw: unknown): raw is OwnerVoiceProfile {
  if (!raw || typeof raw !== 'object') return false;
  const p = raw as Partial<OwnerVoiceProfile>;
  return (
    p.version === 1 &&
    typeof p.ownerName === 'string' &&
    Array.isArray(p.meanMel) &&
    p.meanMel.length === VOICEPRINT_MEL_BANDS &&
    Array.isArray(p.sampleMels) &&
    p.sampleMels.length >= 1 &&
    typeof p.meanPitchHz === 'number' &&
    typeof p.meanCentroid === 'number'
  );
}
