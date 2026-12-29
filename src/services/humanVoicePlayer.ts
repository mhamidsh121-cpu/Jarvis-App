/**
 * Studio-Grade Progressive Real Human Male Voice Player for Jarvis.
 *
 * Key voice-consistency & audio-quality guarantees:
 * 1. Single fixed Web Audio chain (constant 0.95 unity gain -> continuous 75Hz high-pass ->
 *    DynamicsCompressor soft limiter -> analyser) shared by BOTH streamed PCM and unary WAV
 *    so volume, EQ, warmth, and timbre NEVER jump between responses.
 * 2. Zero per-slice DC step shifts and zero interior micro-fades on contiguous streamed PCM
 *    slices -> eliminates robotic tremolo/flutter, clicks, and boundary pops permanently.
 * 3. Sequential multi-segment sentence buffering with parallel lookahead prefetch ->
 *    handles long multi-paragraph responses without truncation, overlap, or voice drift.
 * 4. Atomic playbackId + AbortController-set cancellation -> prevents overlapping TTS requests.
 */

import {
  applyEdgeFadeInOut,
  applyJarvisStudioVocalPolish,
  cleanTextForNaturalSpeech,
  concatUint8Arrays,
  FIXED_TTS_SAMPLE_RATE,
  isMobileAudioRoutingDevice,
  PERMANENT_JARVIS_VOICE,
  prepareTextForJarvisVoice,
  sanitizePcmSamples,
  splitTextForNeuralTts,
  STREAM_COALESCE_BYTES,
  STREAM_PREBUFFER_BYTES,
  stripWavHeaderIfPresent,
} from '../utils/voiceAudioHelpers';
import {detectDeviceRuntimeProfile} from '../utils/devicePerformance';

export const TTS_SAMPLE_RATE = FIXED_TTS_SAMPLE_RATE;
const MAX_CACHE_ENTRIES = 64;
const STREAM_FIRST_BYTE_TIMEOUT_MS = 22000;
const STREAM_CHUNK_STALL_TIMEOUT_MS = 14000;
const UNARY_WAV_TIMEOUT_MS = 24000;
const MASTER_UNITY_GAIN = 0.95;
const INTER_SEGMENT_BREATH_SEC = 0.11;

// Tiny 44-byte valid silent WAV data URI used to unlock mobile HTML5 <audio> on first gesture
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

/**
 * Wraps raw 16-bit signed LE mono PCM bytes in a standard 44-byte RIFF/WAV header
 * so older Android/iOS browsers can play the exact same 24kHz Charon voice via HTMLAudioElement.
 */
export function encodePcm16ToWavBlob(
  pcmBytes: Uint8Array,
  sampleRate = TTS_SAMPLE_RATE
): Blob {
  const clean = stripWavHeaderIfPresent(pcmBytes);
  const {samples} = pcm16LeToFloat32(clean);
  if (samples.length > 0) {
    // Eliminate DC offset, apply Real-J.A.R.V.I.S. studio warmth + clarity polish,
    // soft-limit peaks, and apply 3ms anti-click edge ramps so Android/iOS loudspeakers
    // sound identical to desktop studio J.A.R.V.I.S. with zero pops!
    sanitizePcmSamples(samples, {removeDcOffset: true});
    applyJarvisStudioVocalPolish(samples, sampleRate);
    applyEdgeFadeInOut(samples, {fadeIn: true, fadeOut: true});
  }
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // AudioFormat = PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // ByteRate = sampleRate * 1 * 2
  view.setUint16(32, 2, true); // BlockAlign
  view.setUint16(34, 16, true); // BitsPerSample
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767), true);
  }
  return new Blob([buffer], {type: 'audio/wav'});
}

/**
 * Cleans assistant text so the neural TTS voice speaks smoothly like a real human man
 * without reading markdown symbols, emojis, or raw URLs aloud.
 */
export function normalizeSpokenTextForNaturalMan(raw: string): string {
  return cleanTextForNaturalSpeech(raw, 480);
}

/**
 * Deterministic cache key for instant repeat playback (0ms, 0 bytes network).
 */
export function buildVoiceCacheKey(
  voice: string,
  language: string,
  text: string
): string {
  return `${voice.toLowerCase()}|${language.toLowerCase()}|${text.trim().toLowerCase()}`;
}

/**
 * Converts headerless 16-bit signed little-endian PCM bytes into normalized Float32 samples [-1, 1].
 * Safely handles odd-length chunks by returning any trailing single byte as `remainder`.
 */
export function pcm16LeToFloat32(
  bytes: Uint8Array
): {samples: Float32Array<ArrayBuffer>; remainder: Uint8Array<ArrayBuffer>} {
  const usableBytes = bytes.byteLength - (bytes.byteLength % 2);
  const sampleCount = usableBytes / 2;
  const samples = new Float32Array(new ArrayBuffer(sampleCount * 4));
  const view = new DataView(bytes.buffer, bytes.byteOffset, usableBytes);

  for (let i = 0; i < sampleCount; i++) {
    const int16 = view.getInt16(i * 2, true);
    samples[i] = int16 < 0 ? int16 / 32768 : int16 / 32767;
  }

  let remainder: Uint8Array<ArrayBuffer>;
  if (usableBytes < bytes.byteLength) {
    remainder = new Uint8Array(new ArrayBuffer(bytes.byteLength - usableBytes));
    remainder.set(bytes.subarray(usableBytes));
  } else {
    remainder = new Uint8Array(new ArrayBuffer(0));
  }

  return {samples, remainder};
}

/**
 * Decodes a base64 audio payload into a Uint8Array safely in browser or Node environments.
 */
export function base64ToUint8Array(base64: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(base64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  return Uint8Array.from(Buffer.from(base64, 'base64'));
}

/**
 * Computes a smooth 0..100 voice energy level from Float32 audio samples.
 */
export function computeChunkRmsLevel(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    sumSq += s * s;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  return Math.min(100, Math.max(0, Math.round(rms * 340)));
}

export interface StreamVoiceOptions {
  text: string;
  language: string;
  voice: string;
  noiseBoost?: boolean;
  onStart?: () => void;
  onLevel?: (level: number) => void;
  onEnd?: () => void;
}

interface PlaybackTimeline {
  nextStartTime: number;
  started: boolean;
  lastScheduledSource: AudioBufferSourceNode | null;
}

interface BufferedSegmentResult {
  pcm: Uint8Array | null;
  sampleRate: number;
  quotaHit: boolean;
  aborted: boolean;
}

async function readChunkWithTimeout(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  timeoutMs: number
): Promise<ReadableStreamReadResult<Uint8Array>> {
  let timer: number | null = null;
  try {
    return await Promise.race([
      reader.read(),
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => {
          reject(new Error('TTS stream chunk stalled'));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) {
      window.clearTimeout(timer);
    }
  }
}

class HumanVoicePlayer {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private masterGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private activeSources: Set<AudioBufferSourceNode> = new Set();
  private activeAbortControllers: Set<AbortController> = new Set();
  private meterRaf: number | null = null;
  private playbackId = 0;
  private pcmCache = new Map<string, Uint8Array>();
  private prewarmingKeys = new Set<string>();
  private htmlAudioEl: HTMLAudioElement | null = null;
  private htmlAudioUnlocked = false;
  private activeHtmlAudioUrl: string | null = null;
  private htmlAudioLevelTimer: number | null = null;

  private ensureHtmlAudioElement(): HTMLAudioElement | null {
    if (typeof window === 'undefined' || typeof Audio === 'undefined') return null;
    if (!this.htmlAudioEl) {
      const el = new Audio();
      el.preload = 'auto';
      (el as HTMLAudioElement & {playsInline?: boolean}).playsInline = true;
      el.setAttribute('playsinline', 'true');
      el.volume = 1.0;
      this.htmlAudioEl = el;
    }
    return this.htmlAudioEl;
  }

  /**
   * Call during a user gesture (tap face, send command, click test voice)
   * so mobile Safari/Chrome/Android WebView unlocks BOTH Web Audio & HTML5 Audio immediately.
   */
  unlockAudio(): void {
    try {
      const ctx = this.ensureContext();
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      const el = this.ensureHtmlAudioElement();
      if (el && !this.htmlAudioUnlocked && el.paused) {
        this.htmlAudioUnlocked = true;
        el.src = SILENT_WAV_DATA_URI;
        el.muted = true;
        el.play()
          .then(() => {
            el.pause();
            el.muted = false;
          })
          .catch(() => {
            el.muted = false;
            this.htmlAudioUnlocked = false;
          });
      }
    } catch {
      // Ignore audio unlock errors on headless browsers
    }
  }

  private async resumeContextSafely(ctx: AudioContext): Promise<boolean> {
    if (ctx.state === 'running') return true;
    try {
      await Promise.race([
        ctx.resume().catch(() => {}),
        new Promise<void>((resolve) => window.setTimeout(resolve, 350)),
      ]);
    } catch {
      // Ignore resume errors
    }
    return (ctx.state as string) === 'running';
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (this.ctx) {
      const st = this.ctx.state as string;
      if (st !== 'closed' && st !== 'interrupted') {
        return this.ctx;
      }
      // Mobile OS can leave AudioContext stuck in 'interrupted' after a phone call or lock screen
      try {
        this.ctx.close().catch(() => {});
      } catch {
        // Ignore close errors
      }
      this.ctx = null;
      this.masterGain = null;
      this.limiter = null;
      this.analyser = null;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as {webkitAudioContext?: typeof AudioContext})
        .webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    const gain = ctx.createGain();
    // Fixed unity gain across every single response so loudness & timbre never shift
    gain.gain.value = MASTER_UNITY_GAIN;

    // Continuous 80Hz high-pass filter eliminates DC offset & low-end mud seamlessly
    // across streamed slices with zero per-chunk step discontinuities.
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.value = 80;
    highpass.Q.value = 0.707;

    // Authentic Real-J.A.R.V.I.S. Studio Vocal Chain:
    // 1. Warm resonant British baritone chest body (+2.2 dB @ 185 Hz)
    const warmthShelf = ctx.createBiquadFilter();
    warmthShelf.type = 'lowshelf';
    warmthShelf.frequency.value = 185;
    warmthShelf.gain.value = 2.2;

    // 2. Subtle mid-boxiness scoop (-1.2 dB @ 950 Hz) removes phone-speaker nasal honk
    const midScoop = ctx.createBiquadFilter();
    midScoop.type = 'peaking';
    midScoop.frequency.value = 950;
    midScoop.Q.value = 1.0;
    midScoop.gain.value = -1.2;

    // 3. Crisp J.A.R.V.I.S. diction & vocal presence (+2.0 dB @ 3.4 kHz)
    const clarityPeak = ctx.createBiquadFilter();
    clarityPeak.type = 'peaking';
    clarityPeak.frequency.value = 3400;
    clarityPeak.Q.value = 1.2;
    clarityPeak.gain.value = 2.0;

    // 4. Subtle Stark HUD holographic air sheen (+1.4 dB @ 7.5 kHz)
    const airSheen = ctx.createBiquadFilter();
    airSheen.type = 'highshelf';
    airSheen.frequency.value = 7500;
    airSheen.gain.value = 1.4;

    // 5. Gentle studio soft-limiter prevents ANY digital clipping or speaker crackling
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 8;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.09;

    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;

    gain.connect(highpass);
    highpass.connect(warmthShelf);
    warmthShelf.connect(midScoop);
    midScoop.connect(clarityPeak);
    clarityPeak.connect(airSheen);
    airSheen.connect(limiter);
    limiter.connect(analyser);
    analyser.connect(ctx.destination);

    this.ctx = ctx;
    this.masterGain = gain;
    this.limiter = limiter;
    this.analyser = analyser;
    return ctx;
  }

  /**
   * Returns true while either Web Audio PCM nodes or mobile HTML5 <audio> are actively outputting speech.
   */
  isSpeaking(): boolean {
    if (this.activeSources.size > 0) return true;
    if (this.htmlAudioEl && !this.htmlAudioEl.paused && !this.htmlAudioEl.ended) {
      return true;
    }
    return false;
  }

  private createManagedAbortController(): AbortController {
    const ctrl = new AbortController();
    this.activeAbortControllers.add(ctrl);
    return ctrl;
  }

  private releaseAbortController(ctrl: AbortController): void {
    this.activeAbortControllers.delete(ctrl);
  }

  private startLevelMeter(onLevel?: (level: number) => void): void {
    this.stopLevelMeter();
    if (!onLevel || !this.analyser) return;
    const buf = new Uint8Array(this.analyser.fftSize);
    const loop = () => {
      if (!this.analyser || this.activeSources.size === 0) {
        onLevel(0);
        this.meterRaf = null;
        return;
      }
      this.analyser.getByteTimeDomainData(buf);
      let sumSq = 0;
      for (let i = 0; i < buf.length; i++) {
        const norm = (buf[i] - 128) / 128;
        sumSq += norm * norm;
      }
      const rms = Math.sqrt(sumSq / buf.length);
      onLevel(Math.min(100, Math.max(10, Math.round(rms * 380))));
      this.meterRaf = requestAnimationFrame(loop);
    };
    this.meterRaf = requestAnimationFrame(loop);
  }

  private stopLevelMeter(): void {
    if (this.meterRaf !== null) {
      cancelAnimationFrame(this.meterRaf);
      this.meterRaf = null;
    }
  }

  stop(): void {
    this.playbackId += 1;
    for (const ctrl of this.activeAbortControllers) {
      try {
        ctrl.abort();
      } catch {
        // Ignore abort errors
      }
    }
    this.activeAbortControllers.clear();
    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.activeSources.clear();
    if (this.htmlAudioLevelTimer !== null) {
      window.clearInterval(this.htmlAudioLevelTimer);
      this.htmlAudioLevelTimer = null;
    }
    if (this.htmlAudioEl) {
      try {
        this.htmlAudioEl.onended = null;
        this.htmlAudioEl.onerror = null;
        this.htmlAudioEl.pause();
        this.htmlAudioEl.currentTime = 0;
      } catch {
        // Ignore stop errors
      }
    }
    if (this.activeHtmlAudioUrl) {
      try {
        URL.revokeObjectURL(this.activeHtmlAudioUrl);
      } catch {
        // Ignore
      }
      this.activeHtmlAudioUrl = null;
    }
    this.stopLevelMeter();
  }

  /**
   * Plays a buffered 24kHz Charon PCM segment via HTML5 <audio> (Media Speaker route).
   * Used automatically when Web Audio AudioContext is suspended on mobile hands-free wake
   * or on older Android WebViews so Jarvis NEVER drops to a robotic/wrong phone voice!
   */
  private async playPcmViaHtmlAudio(
    pcmBytes: Uint8Array,
    sampleRate: number,
    runId: number,
    opts: StreamVoiceOptions,
    isFirstSegment: boolean
  ): Promise<boolean> {
    if (runId !== this.playbackId) return false;
    const el = this.ensureHtmlAudioElement();
    if (!el) return false;

    const blob = encodePcm16ToWavBlob(pcmBytes, sampleRate);
    const url = URL.createObjectURL(blob);
    if (this.activeHtmlAudioUrl) {
      try {
        URL.revokeObjectURL(this.activeHtmlAudioUrl);
      } catch {
        // Ignore
      }
    }
    this.activeHtmlAudioUrl = url;

    return new Promise<boolean>((resolve) => {
      if (runId !== this.playbackId) {
        resolve(false);
        return;
      }
      let settled = false;
      const cleanup = (ok: boolean) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(safetyTimer);
        if (this.htmlAudioLevelTimer !== null) {
          window.clearInterval(this.htmlAudioLevelTimer);
          this.htmlAudioLevelTimer = null;
        }
        el.onended = null;
        el.onerror = null;
        resolve(ok);
      };

      const estDurationMs = Math.max(
        3500,
        Math.ceil(((pcmBytes.byteLength / 2) / sampleRate) * 1000) + 2500
      );
      const safetyTimer = window.setTimeout(() => cleanup(true), estDurationMs);

      el.onended = () => cleanup(true);
      el.onerror = () => cleanup(false);
      el.muted = false;
      el.volume = 1.0;
      el.src = url;

      if (isFirstSegment) {
        opts.onStart?.();
      }
      // Smooth synthetic vocal energy meter while HTML5 audio plays
      if (opts.onLevel) {
        if (this.htmlAudioLevelTimer !== null) {
          window.clearInterval(this.htmlAudioLevelTimer);
        }
        let phase = 0;
        this.htmlAudioLevelTimer = window.setInterval(() => {
          if (runId !== this.playbackId || el.paused) return;
          phase += 0.45;
          const lvl = Math.round(34 + Math.abs(Math.sin(phase)) * 42);
          opts.onLevel?.(lvl);
        }, 70);
      }

      const playPromise = el.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          cleanup(false);
        });
      }
    });
  }

  private putCache(key: string, pcm: Uint8Array): void {
    if (pcm.byteLength < 1000) return;
    if (this.pcmCache.has(key)) {
      this.pcmCache.delete(key);
    } else if (this.pcmCache.size >= MAX_CACHE_ENTRIES) {
      const oldest = this.pcmCache.keys().next().value;
      if (oldest) this.pcmCache.delete(oldest);
    }
    this.pcmCache.set(key, pcm);
  }

  /**
   * Preserves API compatibility without spending cloud TTS quota on unsolicited boot prewarms.
   * Phrases are automatically cached in RAM on their first real spoken playback for 0ms repeat speed.
   */
  async prewarmPhrase(
    _voice: string,
    _language: string,
    _text: string
  ): Promise<void> {
    // Intentionally no-op on boot so cloud neural TTS quota is preserved 100% for real replies
    return;
  }

  hasCached(voice: string, language: string, text: string): boolean {
    const cleanText = prepareTextForJarvisVoice(text, language, 480);
    if (!cleanText) return false;
    return this.pcmCache.has(buildVoiceCacheKey(voice, language, cleanText));
  }

  /**
   * Schedules a complete, standalone PCM segment onto the shared AudioContext timeline
   * with clean start/end anti-click ramps and natural inter-sentence breathing space.
   */
  private scheduleCompletePcmSegment(
    ctx: AudioContext,
    pcmBytes: Uint8Array,
    sampleRate: number,
    timeline: PlaybackTimeline,
    opts: StreamVoiceOptions,
    addBreathGapBefore: boolean
  ): boolean {
    if (!this.masterGain) return false;
    const cleanBytes = stripWavHeaderIfPresent(pcmBytes);
    const {samples} = pcm16LeToFloat32(cleanBytes);
    if (samples.length === 0) return false;

    sanitizePcmSamples(samples, {removeDcOffset: true});
    applyEdgeFadeInOut(samples, {fadeIn: true, fadeOut: true});

    const buffer = ctx.createBuffer(1, samples.length, sampleRate);
    buffer.copyToChannel(samples, 0);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.masterGain);
    this.activeSources.add(src);
    src.onended = () => {
      this.activeSources.delete(src);
      try {
        src.disconnect();
      } catch {
        // Ignore
      }
    };

    const now = ctx.currentTime;
    if (!timeline.started) {
      timeline.started = true;
      timeline.nextStartTime = now + 0.045;
      opts.onStart?.();
      this.startLevelMeter(opts.onLevel);
    } else {
      const targetStart =
        timeline.nextStartTime + (addBreathGapBefore ? INTER_SEGMENT_BREATH_SEC : 0);
      timeline.nextStartTime = Math.max(now + 0.025, targetStart);
    }

    src.start(timeline.nextStartTime);
    timeline.nextStartTime += buffer.duration;
    timeline.lastScheduledSource = src;
    return true;
  }

  /**
   * Fetches a complete PCM segment via streaming or unary WAV fallback (used for lookahead
   * prefetch of upcoming segments and clean unary fallback for segment 0).
   */
  private async fetchSegmentPcmBuffered(
    segmentText: string,
    language: string,
    voice: string,
    runId: number
  ): Promise<BufferedSegmentResult> {
    if (runId !== this.playbackId) {
      return {pcm: null, sampleRate: TTS_SAMPLE_RATE, quotaHit: false, aborted: true};
    }

    const cacheKey = buildVoiceCacheKey(voice, language, segmentText);
    const cached = this.pcmCache.get(cacheKey);
    if (cached) {
      return {pcm: cached, sampleRate: TTS_SAMPLE_RATE, quotaHit: false, aborted: false};
    }

    // Try fast PCM stream endpoint first (returns exact raw 24kHz PCM)
    const streamCtrl = this.createManagedAbortController();
    let timedOut = false;
    const streamTimer = window.setTimeout(() => {
      timedOut = true;
      streamCtrl.abort();
    }, STREAM_FIRST_BYTE_TIMEOUT_MS + 4000);

    try {
      const resp = await fetch('/api/tts/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Allow-Tts-Fallback': '1',
        },
        body: JSON.stringify({text: segmentText, language, voice}),
        signal: streamCtrl.signal,
      });
      window.clearTimeout(streamTimer);

      if (runId !== this.playbackId) {
        return {pcm: null, sampleRate: TTS_SAMPLE_RATE, quotaHit: false, aborted: true};
      }
      if (resp.status === 429) {
        return {pcm: null, sampleRate: TTS_SAMPLE_RATE, quotaHit: true, aborted: false};
      }
      const ct = resp.headers.get('content-type') || '';
      if (resp.ok && ct.includes('application/json')) {
        const info = (await resp.json().catch(() => ({}))) as {
          fallback?: boolean;
          code?: string;
        };
        if (info.fallback) {
          return {
            pcm: null,
            sampleRate: TTS_SAMPLE_RATE,
            quotaHit: info.code === 'QUOTA_EXCEEDED',
            aborted: false,
          };
        }
      }
      if (resp.ok && ct.includes('application/octet-stream')) {
        const sr = Number(resp.headers.get('X-Audio-Sample-Rate')) || TTS_SAMPLE_RATE;
        const raw = new Uint8Array(await resp.arrayBuffer());
        if (runId !== this.playbackId) {
          return {pcm: null, sampleRate: sr, quotaHit: false, aborted: true};
        }
        const stripped = stripWavHeaderIfPresent(raw);
        if (stripped.byteLength >= 400) {
          this.putCache(cacheKey, stripped);
          return {pcm: stripped, sampleRate: sr, quotaHit: false, aborted: false};
        }
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (runId !== this.playbackId) {
          return {pcm: null, sampleRate: TTS_SAMPLE_RATE, quotaHit: false, aborted: true};
        }
        if (!timedOut) {
          return {pcm: null, sampleRate: TTS_SAMPLE_RATE, quotaHit: false, aborted: false};
        }
      }
    } finally {
      window.clearTimeout(streamTimer);
      this.releaseAbortController(streamCtrl);
    }

    // Fallback to unary WAV endpoint decoded into raw PCM for identical Web Audio playback
    return this.fetchSegmentUnaryPcm(segmentText, language, voice, runId);
  }

  /**
   * Fetches complete WAV via /api/tts and strips WAV header into raw 24kHz PCM so it plays
   * through the EXACT SAME Web Audio gain/highpass/limiter chain as streamed PCM.
   */
  private async fetchSegmentUnaryPcm(
    segmentText: string,
    language: string,
    voice: string,
    runId: number
  ): Promise<BufferedSegmentResult> {
    if (runId !== this.playbackId) {
      return {pcm: null, sampleRate: TTS_SAMPLE_RATE, quotaHit: false, aborted: true};
    }

    const cacheKey = buildVoiceCacheKey(voice, language, segmentText);
    const unaryCtrl = this.createManagedAbortController();
    const unaryTimer = window.setTimeout(() => {
      unaryCtrl.abort();
    }, UNARY_WAV_TIMEOUT_MS);

    try {
      const resp = await fetch('/api/tts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Allow-Tts-Fallback': '1',
        },
        body: JSON.stringify({text: segmentText, language, voice}),
        signal: unaryCtrl.signal,
      });
      window.clearTimeout(unaryTimer);

      if (runId !== this.playbackId) {
        return {pcm: null, sampleRate: TTS_SAMPLE_RATE, quotaHit: false, aborted: true};
      }
      if (resp.status === 429) {
        return {pcm: null, sampleRate: TTS_SAMPLE_RATE, quotaHit: true, aborted: false};
      }
      if (resp.ok) {
        const data = (await resp.json()) as {
          audioBase64?: string;
          sampleRate?: number;
          fallback?: boolean;
          code?: string;
        };
        if (data.fallback) {
          return {
            pcm: null,
            sampleRate: TTS_SAMPLE_RATE,
            quotaHit: data.code === 'QUOTA_EXCEEDED',
            aborted: false,
          };
        }
        if (data.audioBase64 && runId === this.playbackId) {
          const rawBytes = base64ToUint8Array(data.audioBase64);
          const pcmBytes = stripWavHeaderIfPresent(rawBytes);
          const sr = data.sampleRate || TTS_SAMPLE_RATE;
          if (pcmBytes.byteLength >= 400) {
            this.putCache(cacheKey, pcmBytes);
            return {pcm: pcmBytes, sampleRate: sr, quotaHit: false, aborted: false};
          }
        }
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return {
          pcm: null,
          sampleRate: TTS_SAMPLE_RATE,
          quotaHit: false,
          aborted: runId !== this.playbackId,
        };
      }
    } finally {
      window.clearTimeout(unaryTimer);
      this.releaseAbortController(unaryCtrl);
    }

    return {pcm: null, sampleRate: TTS_SAMPLE_RATE, quotaHit: false, aborted: false};
  }

  /**
   * Streams a segment live onto the shared AudioContext timeline with smooth coalesced
   * buffers, ZERO per-slice DC step shifts, and ZERO interior fade-to-zero dips.
   */
  private async streamSegmentIntoTimeline(
    ctx: AudioContext,
    segmentText: string,
    opts: StreamVoiceOptions,
    runId: number,
    timeline: PlaybackTimeline,
    addBreathGapBefore: boolean
  ): Promise<{scheduled: boolean; quotaHit: boolean; aborted: boolean}> {
    const cacheKey = buildVoiceCacheKey(opts.voice, opts.language, segmentText);
    const cachedPcm = this.pcmCache.get(cacheKey);
    if (cachedPcm) {
      const ok = this.scheduleCompletePcmSegment(
        ctx,
        cachedPcm,
        TTS_SAMPLE_RATE,
        timeline,
        opts,
        addBreathGapBefore
      );
      return {scheduled: ok, quotaHit: false, aborted: false};
    }

    const streamController = this.createManagedAbortController();
    let streamTimedOut = false;
    const firstByteTimeout = window.setTimeout(() => {
      streamTimedOut = true;
      streamController.abort();
    }, STREAM_FIRST_BYTE_TIMEOUT_MS);

    try {
      const resp = await fetch('/api/tts/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Allow-Tts-Fallback': '1',
        },
        body: JSON.stringify({
          text: segmentText,
          language: opts.language,
          voice: opts.voice,
        }),
        signal: streamController.signal,
      });
      window.clearTimeout(firstByteTimeout);

      if (runId !== this.playbackId) {
        return {scheduled: false, quotaHit: false, aborted: true};
      }
      if (resp.status === 429) {
        return {scheduled: false, quotaHit: true, aborted: false};
      }

      const contentType = resp.headers.get('content-type') || '';
      if (resp.ok && contentType.includes('application/json')) {
        const info = (await resp.json().catch(() => ({}))) as {
          fallback?: boolean;
          code?: string;
        };
        if (info.fallback) {
          return {
            scheduled: false,
            quotaHit: info.code === 'QUOTA_EXCEEDED',
            aborted: false,
          };
        }
      }

      if (
        resp.ok &&
        resp.body &&
        contentType.includes('application/octet-stream') &&
        this.masterGain
      ) {
        const sampleRate =
          Number(resp.headers.get('X-Audio-Sample-Rate')) || TTS_SAMPLE_RATE;
        const reader = resp.body.getReader();
        let pendingChunks: Uint8Array[] = [];
        let pendingBytes = 0;
        let leftover = new Uint8Array(0);
        let segmentStarted = false;
        let headerChecked = false;
        let totalPcmBytes = 0;
        const allPcmChunks: Uint8Array[] = [];

        const flushPending = (isFinalFlush: boolean) => {
          if (pendingBytes === 0 && leftover.byteLength === 0) return;
          const pieces =
            leftover.byteLength > 0
              ? [leftover, ...pendingChunks]
              : pendingChunks;
          pendingChunks = [];
          pendingBytes = 0;

          let combined = concatUint8Arrays(pieces);
          if (!headerChecked) {
            headerChecked = true;
            combined = stripWavHeaderIfPresent(combined);
          }

          const {samples, remainder} = pcm16LeToFloat32(combined);
          leftover = remainder;
          if (samples.length === 0) return;

          const usableSlice = combined.subarray(
            0,
            combined.byteLength - remainder.byteLength
          );
          if (usableSlice.byteLength > 0) {
            allPcmChunks.push(usableSlice);
            totalPcmBytes += usableSlice.byteLength;
          }

          const now = ctx.currentTime;
          const isFirstChunkOfSegment = !segmentStarted;
          const recoveredFromUnderrun =
            !isFirstChunkOfSegment && timeline.nextStartTime < now + 0.015;

          // CRITICAL CLARITY FIX:
          // 1. Do NOT subtract per-slice DC offset (Web Audio's continuous 75Hz high-pass
          //    handles DC seamlessly without boundary step clicks).
          // 2. Do NOT fade interior contiguous slices to 0 amplitude (that caused 4Hz stutter!).
          //    Apply 3ms anti-click ramps ONLY on segment start, underrun recovery, and EOF.
          sanitizePcmSamples(samples, {removeDcOffset: false});
          if (isFirstChunkOfSegment || recoveredFromUnderrun || isFinalFlush) {
            applyEdgeFadeInOut(samples, {
              fadeIn: isFirstChunkOfSegment || recoveredFromUnderrun,
              fadeOut: isFinalFlush,
            });
          }

          const audioBuf = ctx.createBuffer(1, samples.length, sampleRate);
          audioBuf.copyToChannel(samples, 0);

          const src = ctx.createBufferSource();
          src.buffer = audioBuf;
          src.connect(this.masterGain!);
          this.activeSources.add(src);
          src.onended = () => {
            this.activeSources.delete(src);
            try {
              src.disconnect();
            } catch {
              // Ignore
            }
          };

          if (!timeline.started) {
            timeline.started = true;
            segmentStarted = true;
            // 55ms safety cushion prevents initial playback crackle on Android/Bluetooth
            timeline.nextStartTime = now + 0.055;
            opts.onStart?.();
            this.startLevelMeter(opts.onLevel);
          } else if (isFirstChunkOfSegment) {
            segmentStarted = true;
            const target =
              timeline.nextStartTime + (addBreathGapBefore ? INTER_SEGMENT_BREATH_SEC : 0);
            timeline.nextStartTime = Math.max(now + 0.03, target);
          } else if (recoveredFromUnderrun) {
            timeline.nextStartTime = now + 0.03;
          }

          src.start(timeline.nextStartTime);
          timeline.nextStartTime += audioBuf.duration;
          timeline.lastScheduledSource = src;
        };

        try {
          while (true) {
            const {value, done} = await readChunkWithTimeout(
              reader,
              STREAM_CHUNK_STALL_TIMEOUT_MS
            );
            if (runId !== this.playbackId) {
              reader.cancel().catch(() => {});
              return {scheduled: false, quotaHit: false, aborted: true};
            }
            if (done) break;
            if (!value || value.byteLength === 0) continue;

            pendingChunks.push(value);
            pendingBytes += value.byteLength;

            const targetBytes = segmentStarted
              ? STREAM_COALESCE_BYTES
              : STREAM_PREBUFFER_BYTES;
            if (pendingBytes >= targetBytes) {
              flushPending(false);
            }
          }
        } catch {
          // Stream closed or stalled mid-way; flush whatever valid audio arrived
        }

        if (runId !== this.playbackId) {
          return {scheduled: false, quotaHit: false, aborted: true};
        }

        flushPending(true);

        if (segmentStarted && totalPcmBytes > 0) {
          const merged = concatUint8Arrays(allPcmChunks);
          this.putCache(cacheKey, merged);
          return {scheduled: true, quotaHit: false, aborted: false};
        }
      }
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        if (runId !== this.playbackId) {
          return {scheduled: false, quotaHit: false, aborted: true};
        }
        if (!streamTimedOut) {
          return {scheduled: false, quotaHit: false, aborted: false};
        }
      }
    } finally {
      window.clearTimeout(firstByteTimeout);
      this.releaseAbortController(streamController);
    }

    if (runId !== this.playbackId) {
      return {scheduled: false, quotaHit: false, aborted: true};
    }

    // Fallback to unary WAV decoded into the exact same Web Audio PCM pipeline
    const unary = await this.fetchSegmentUnaryPcm(
      segmentText,
      opts.language,
      opts.voice,
      runId
    );
    if (unary.aborted || runId !== this.playbackId) {
      return {scheduled: false, quotaHit: false, aborted: true};
    }
    if (unary.pcm) {
      const ok = this.scheduleCompletePcmSegment(
        ctx,
        unary.pcm,
        unary.sampleRate,
        timeline,
        opts,
        addBreathGapBefore
      );
      return {scheduled: ok, quotaHit: false, aborted: false};
    }
    return {scheduled: false, quotaHit: unary.quotaHit, aborted: false};
  }

  /**
   * Plays consistent real human male speech across short and long responses:
   * - Splits long responses cleanly on sentence boundaries (no 480-char cutoff)
   * - Streams segment 0 immediately for fast Time-To-First-Audio
   * - Prefetches segment i+1 in parallel while segment i plays, scheduling sequentially
   *   onto one continuous Web Audio timeline with identical loudness, EQ, and speaker timbre.
   */
  async speakRealHumanMale(
    opts: StreamVoiceOptions
  ): Promise<{played: boolean; quotaHit: boolean}> {
    this.stop();
    const lockedOpts: StreamVoiceOptions = {
      ...opts,
      voice: PERMANENT_JARVIS_VOICE,
    };
    const runId = this.playbackId;
    const runtime = detectDeviceRuntimeProfile();
    // Keep normal responses (up to 480 chars) as ONE seamless studio neural voice clip
    // with zero mid-sentence stitching joins and 3x lower TTS API usage!
    const segments = splitTextForNeuralTts(
      lockedOpts.text,
      runtime.preferBufferedTts ? 480 : 440
    );
    if (segments.length === 0) return {played: false, quotaHit: false};
    opts = lockedOpts;

    const ctx = this.ensureContext();
    const ctxRunning = ctx ? await this.resumeContextSafely(ctx) : false;
    if (runId !== this.playbackId) {
      return {played: true, quotaHit: false};
    }

    // MOBILE & LOW-END PHONE CRYSTAL-CLEAR LOUDSPEAKER PATH:
    // On Android/iOS phones (or whenever Web Audio AudioContext is suspended), play complete
    // 24kHz Charon neural PCM segments via HTML5 <audio> WAV blob. HTML5 <audio> ALWAYS routes
    // through Android/iOS hardware STREAM_MUSIC loudspeaker (never stuck on 8kHz SCO/earpiece sink)
    // and avoids cellular streaming underruns & resampling crackle!
    const mobileDevice = isMobileAudioRoutingDevice();
    const useHtmlAudioPrimary = mobileDevice || !ctx || !this.masterGain || !ctxRunning;
    if (useHtmlAudioPrimary) {
      let anyPlayed = false;
      let quotaHit = false;
      let htmlPlayRejected = false;
      for (let i = 0; i < segments.length; i++) {
        if (runId !== this.playbackId) {
          return {played: true, quotaHit: false};
        }
        let fetched = await this.fetchSegmentPcmBuffered(
          segments[i],
          opts.language,
          opts.voice,
          runId
        );
        // 1x automatic retry on transient slow-network hiccup before ever giving up
        if (!fetched.pcm && !fetched.quotaHit && !fetched.aborted && runId === this.playbackId) {
          fetched = await this.fetchSegmentUnaryPcm(
            segments[i],
            opts.language,
            opts.voice,
            runId
          );
        }
        if (fetched.aborted || runId !== this.playbackId) {
          return {played: true, quotaHit: false};
        }
        if (fetched.pcm) {
          const ok = await this.playPcmViaHtmlAudio(
            fetched.pcm,
            fetched.sampleRate,
            runId,
            opts,
            !anyPlayed
          );
          if (ok) {
            anyPlayed = true;
          } else {
            htmlPlayRejected = true;
            break;
          }
        } else {
          quotaHit = fetched.quotaHit;
          break;
        }
      }
      if (anyPlayed && runId === this.playbackId) {
        opts.onLevel?.(0);
        opts.onEnd?.();
        return {played: true, quotaHit: false};
      }
      // If HTML5 <audio> autoplay was blocked on a mobile browser while AudioContext IS running,
      // fall through cleanly to complete-buffer Web Audio playback instead of dropping to robotic browser TTS!
      if (!htmlPlayRejected || !ctx || !this.masterGain || !ctxRunning) {
        return {played: false, quotaHit};
      }
    }

    if (!ctx || !this.masterGain) {
      return {played: false, quotaHit: false};
    }

    // Enforce constant master gain on every playback so volume never drifts
    this.masterGain.gain.setValueAtTime(MASTER_UNITY_GAIN, ctx.currentTime);

    const timeline: PlaybackTimeline = {
      nextStartTime: 0,
      started: false,
      lastScheduledSource: null,
    };

    let anyScheduled = false;
    let quotaHit = false;

    for (let i = 0; i < segments.length; i++) {
      if (runId !== this.playbackId) {
        return {played: true, quotaHit: false};
      }

      const segText = segments[i];

      if (i === 0 && !runtime.preferBufferedTts) {
        // Fast network & standard device: stream segment 0 immediately for lowest latency
        const res = await this.streamSegmentIntoTimeline(
          ctx,
          segText,
          opts,
          runId,
          timeline,
          false
        );
        if (res.aborted || runId !== this.playbackId) {
          return {played: true, quotaHit: false};
        }
        if (res.scheduled) {
          anyScheduled = true;
        } else {
          quotaHit = res.quotaHit;
          break;
        }
      } else {
        // Slow internet / low-end phone OR segment 1+: fetch clean complete PCM buffer
        // (eliminates 2G/3G chunk underrun crackling & retries once on transient drop!)
        let prefetched = await this.fetchSegmentPcmBuffered(
          segText,
          opts.language,
          opts.voice,
          runId
        );
        if (
          !prefetched.pcm &&
          !prefetched.quotaHit &&
          !prefetched.aborted &&
          runId === this.playbackId
        ) {
          prefetched = await this.fetchSegmentUnaryPcm(
            segText,
            opts.language,
            opts.voice,
            runId
          );
        }

        if (prefetched.aborted || runId !== this.playbackId) {
          return {played: true, quotaHit: false};
        }

        if (prefetched.pcm) {
          const ok = this.scheduleCompletePcmSegment(
            ctx,
            prefetched.pcm,
            prefetched.sampleRate,
            timeline,
            opts,
            i > 0
          );
          if (ok) anyScheduled = true;
        } else if (prefetched.quotaHit) {
          quotaHit = true;
          break;
        } else if (i === 0) {
          break;
        }
      }
    }

    if (runId !== this.playbackId) {
      return {played: true, quotaHit: false};
    }

    if (anyScheduled && timeline.lastScheduledSource) {
      const finalSource = timeline.lastScheduledSource;
      await new Promise<void>((resolve) => {
        if (runId !== this.playbackId) {
          resolve();
          return;
        }
        let finished = false;
        const complete = () => {
          if (finished) return;
          finished = true;
          window.clearTimeout(finishTimer);
          if (runId === this.playbackId) {
            this.stopLevelMeter();
            opts.onLevel?.(0);
            opts.onEnd?.();
          }
          resolve();
        };

        const remainingMs = Math.max(
          100,
          Math.ceil((timeline.nextStartTime - ctx.currentTime) * 1000) + 180
        );
        const finishTimer = window.setTimeout(complete, remainingMs);

        const prevOnEnded = finalSource.onended;
        finalSource.onended = (ev) => {
          if (typeof prevOnEnded === 'function') {
            prevOnEnded.call(finalSource, ev);
          }
          complete();
        };
      });

      return {played: true, quotaHit: false};
    }

    return {played: false, quotaHit};
  }
}

export const humanVoicePlayer = new HumanVoicePlayer();
