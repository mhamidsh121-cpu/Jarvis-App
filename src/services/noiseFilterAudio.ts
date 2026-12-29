/**
 * Real-time Web Audio API Speech-Band Noise Isolation DSP Chain.
 * Strips low-frequency fan/AC/traffic rumble (<120 Hz) and high-frequency hiss (>3800 Hz),
 * boosts human vocal intelligibility formants around 1800 Hz (+4.5 dB), and applies gentle
 * dynamic compression so Jarvis hears the foreground speaker clearly even in loud environments.
 */

export interface NoiseFilteredMicChain {
  ctx: AudioContext | null;
  analyser: AnalyserNode | null;
  recordingStream: MediaStream;
  noiseShieldApplied: boolean;
  dispose: () => void;
}

export async function createNoiseFilteredMicChain(
  rawStream: MediaStream,
  noiseShield: boolean
): Promise<NoiseFilteredMicChain> {
  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as {webkitAudioContext?: typeof AudioContext})
          .webkitAudioContext
      : undefined;

  if (!AudioCtx) {
    return {
      ctx: null,
      analyser: null,
      recordingStream: rawStream,
      noiseShieldApplied: false,
      dispose: () => {},
    };
  }

  try {
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }

    const source = ctx.createMediaStreamSource(rawStream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.28;

    let tailNode: AudioNode = source;
    let noiseShieldApplied = false;

    if (noiseShield) {
      // 1. High-pass filter trims sub-85 Hz AC/fan/traffic rumble while keeping deep male fundamentals intact
      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 85;
      highpass.Q.value = 0.707;

      // 2. Wide low-pass (7.2 kHz) preserves crisp Urdu/Punjabi/English sibilants (s, sh, ch, t, k, f)
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 7200;
      lowpass.Q.value = 0.707;

      // 3. Gentle vocal presence lift around 2.4 kHz for cleaner VAD voice discrimination
      const voicePresence = ctx.createBiquadFilter();
      voicePresence.type = 'peaking';
      voicePresence.frequency.value = 2400;
      voicePresence.Q.value = 0.9;
      voicePresence.gain.value = 2.5;

      // 4. Gentle dynamics leveling (avoids pumping on top of hardware AGC/noiseSuppression)
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 14;
      compressor.ratio.value = 2.5;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.16;

      source.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(voicePresence);
      voicePresence.connect(compressor);
      tailNode = compressor;
      noiseShieldApplied = true;
    }

    tailNode.connect(analyser);

    // Always feed MediaRecorder the hardware-processed rawStream (echoCancellation +
    // noiseSuppression + autoGainControl) rather than a Web Audio MediaStreamDestination:
    // preserves full consonant clarity for Gemini transcription AND prevents 0-byte/silent
    // recordings on iOS Safari & Android WebViews when AudioContext transitions state.
    const recordingStream = rawStream;

    return {
      ctx,
      analyser,
      recordingStream,
      noiseShieldApplied,
      dispose: () => {
        try {
          source.disconnect();
        } catch {
          // Ignore
        }
        ctx.close().catch(() => {});
      },
    };
  } catch {
    return {
      ctx: null,
      analyser: null,
      recordingStream: rawStream,
      noiseShieldApplied: false,
      dispose: () => {},
    };
  }
}
