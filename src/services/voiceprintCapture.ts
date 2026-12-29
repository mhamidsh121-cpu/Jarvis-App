/**
 * Browser Audio Capture & Decoding Service for Owner Voiceprint Enrollment & Verification.
 * Uses decoded PCM via AudioContext.decodeAudioData() as primary high-precision extractor
 * and live AnalyserNode frame capture as automatic fallback for codecs like Safari MP4/WebM.
 */

import {
  aggregateFramesToSignature,
  extractFrameFeaturesFromAnalyser,
  extractSpeakerSignatureFromPcm,
  SpeakerVoiceSignature,
  VoiceFrameFeatures,
} from '../utils/voiceBiometrics';
import {pickSupportedAudioMime} from './audioRecorder';

function createAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as {webkitAudioContext?: typeof AudioContext})
      .webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

/**
 * Decodes an audio Blob (WebM/Opus/MP4/WAV) into mono Float32 PCM and extracts a SpeakerVoiceSignature.
 */
export async function extractSpeakerSignatureFromBlob(
  blob: Blob
): Promise<SpeakerVoiceSignature | null> {
  if (!blob || blob.size < 400) return null;
  const ctx = createAudioContext();
  if (!ctx) return null;
  try {
    const arrayBuf = await blob.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(arrayBuf.slice(0));
    const channelCount = audioBuf.numberOfChannels;
    const len = audioBuf.length;
    if (len < 1024 || channelCount === 0) return null;

    let mono: Float32Array;
    if (channelCount === 1) {
      mono = audioBuf.getChannelData(0);
    } else {
      mono = new Float32Array(len);
      for (let c = 0; c < channelCount; c++) {
        const ch = audioBuf.getChannelData(c);
        for (let i = 0; i < len; i++) {
          mono[i] += ch[i] / channelCount;
        }
      }
    }
    return extractSpeakerSignatureFromPcm(mono, audioBuf.sampleRate, 0.01);
  } catch {
    return null;
  } finally {
    ctx.close().catch(() => {});
  }
}

export interface VoiceSampleCaptureResult {
  ok: boolean;
  signature: SpeakerVoiceSignature | null;
  error?: string;
}

/**
 * Records a short owner voice sample (default 2800ms) with live audio level callbacks,
 * returning a high-precision SpeakerVoiceSignature or a clear actionable error if silent/blocked.
 */
export async function recordOwnerVoiceSample(options?: {
  durationMs?: number;
  onLevel?: (level0To100: number) => void;
  onProgress?: (pct0To100: number) => void;
  signal?: AbortSignal;
}): Promise<VoiceSampleCaptureResult> {
  const durationMs = options?.durationMs ?? 2800;

  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    !navigator.mediaDevices.getUserMedia
  ) {
    return {
      ok: false,
      signature: null,
      error: 'Microphone is browser mein available nahi hai.',
    };
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });
  } catch {
    return {
      ok: false,
      signature: null,
      error: 'Microphone permission allow karein taake owner voice record ho sake.',
    };
  }

  const ctx = createAudioContext();
  const liveFrames: VoiceFrameFeatures[] = [];
  let rafId: number | null = null;
  let recorder: MediaRecorder | null = null;
  const chunks: Blob[] = [];

  try {
    let analyser: AnalyserNode | null = null;
    if (ctx) {
      if (ctx.state === 'suspended') {
        await ctx.resume().catch(() => {});
      }
      const source = ctx.createMediaStreamSource(stream);
      analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.25;
      source.connect(analyser);
    }

    if (typeof MediaRecorder !== 'undefined') {
      const mime = pickSupportedAudioMime();
      try {
        recorder = mime
          ? new MediaRecorder(stream, {mimeType: mime})
          : new MediaRecorder(stream);
      } catch {
        recorder = new MediaRecorder(stream);
      }
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.start(150);
    }

    const startedAt = Date.now();
    const timeBuf = analyser ? new Uint8Array(analyser.fftSize) : null;
    const freqBuf = analyser ? new Uint8Array(analyser.frequencyBinCount) : null;
    let lastSampleAt = 0;

    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (rafId !== null) cancelAnimationFrame(rafId);
        resolve();
      };

      const onAbort = () => finish();
      if (options?.signal) {
        if (options.signal.aborted) {
          finish();
          return;
        }
        options.signal.addEventListener('abort', onAbort, {once: true});
      }

      const tick = () => {
        if (settled) return;
        const now = Date.now();
        const elapsed = now - startedAt;
        options?.onProgress?.(Math.min(100, Math.round((elapsed / durationMs) * 100)));

        if (analyser && timeBuf && freqBuf && ctx) {
          analyser.getByteTimeDomainData(timeBuf);
          analyser.getByteFrequencyData(freqBuf);
          let sumSq = 0;
          for (let i = 0; i < timeBuf.length; i++) {
            const v = (timeBuf[i] - 128) / 128;
            sumSq += v * v;
          }
          const rms = Math.sqrt(sumSq / timeBuf.length);
          options?.onLevel?.(
            rms <= 0.003 ? 0 : Math.min(100, Math.max(5, Math.round(rms * 580)))
          );

          if (now - lastSampleAt >= 32) {
            lastSampleAt = now;
            const feat = extractFrameFeaturesFromAnalyser({
              timeDomainByte: timeBuf,
              freqByte: freqBuf,
              sampleRate: ctx.sampleRate || 48000,
              minRms: 0.01,
              nowMs: now,
            });
            if (feat) liveFrames.push(feat);
          }
        }

        if (elapsed >= durationMs) {
          finish();
          return;
        }
        rafId = requestAnimationFrame(tick);
      };

      rafId = requestAnimationFrame(tick);
    });

    options?.onLevel?.(0);

    // Stop MediaRecorder cleanly and collect blob
    let blob: Blob | null = null;
    if (recorder && recorder.state !== 'inactive') {
      blob = await new Promise<Blob | null>((resolve) => {
        const rec = recorder!;
        rec.onstop = () => {
          resolve(
            chunks.length > 0
              ? new Blob(chunks, {type: rec.mimeType || 'audio/webm'})
              : null
          );
        };
        try {
          rec.stop();
        } catch {
          resolve(null);
        }
      });
    }

    if (options?.signal?.aborted) {
      return {ok: false, signature: null, error: 'Recording cancelled.'};
    }

    // Prefer high-precision decoded PCM signature; gracefully fall back to live AnalyserNode frames
    let signature: SpeakerVoiceSignature | null = null;
    if (blob) {
      signature = await extractSpeakerSignatureFromBlob(blob);
    }
    if (!signature || signature.voicedFrameCount < 5) {
      const liveSig = aggregateFramesToSignature(liveFrames);
      if (liveSig && liveSig.voicedFrameCount >= 5) {
        signature = liveSig;
      }
    }

    if (!signature || signature.voicedFrameCount < 5) {
      return {
        ok: false,
        signature: null,
        error:
          'Saaf awaz record nahi hui — mic ke qareeb normal awaz mein dobara bolein.',
      };
    }

    return {ok: true, signature};
  } finally {
    if (rafId !== null) cancelAnimationFrame(rafId);
    stream.getTracks().forEach((t) => t.stop());
    ctx?.close().catch(() => {});
  }
}
