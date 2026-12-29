/**
 * Pure audio & speech hygiene helpers for crystal-clear, consistent, distortion-free Jarvis TTS.
 * Decoupled from browser Web Audio APIs so every edge case is unit-tested via node:test.
 */

export const FIXED_TTS_MODEL = 'gemini-3.8-flash-tts' as const;
export const SECONDARY_TTS_MODEL = 'gemini-3.8-flash-lite-tts' as const;
export const LIVE_TTS_CONTINUITY_MODEL = 'gemini-4-live' as const;
export const FIXED_TTS_SAMPLE_RATE = 24000;
export const PERMANENT_JARVIS_VOICE = 'Charon' as const;
export const ALLOWED_MALE_VOICES = ['Charon'] as const;
export const DEFAULT_MALE_VOICE = PERMANENT_JARVIS_VOICE;

export const STREAM_PREBUFFER_BYTES = 14400; // ~300ms at 24kHz 16-bit mono (48,000 B/s)
export const STREAM_COALESCE_BYTES = 19200; // ~400ms per Web Audio buffer — smooth contiguous playback
export const ANTI_CLICK_FADE_SAMPLES = 72; // 3ms linear ramp at 24kHz (start, underrun recovery, EOF ONLY)
export const SLICE_MICRO_FADE_SAMPLES = 36; // Kept exported for backwards compatibility; NOT applied to contiguous slices
export const VOICE_ROUTE_SETTLE_MS = 340; // Post-mic Android SCO -> STREAM_MUSIC loudspeaker settle delay

/**
 * Pure media-playback mic guard: while a song/video is actively playing in hands-free mode
 * and Jarvis is INACTIVE (idle_sleep), background MediaRecorder VAD capture MUST pause so
 * loud song lyrics never trigger false transcription calls or waste API/battery.
 * Lightweight SpeechRecognition wake-word listening stays active so the owner can say
 * "Jarvis" anytime to pause, replay, skip, or control playback.
 */
export function shouldPauseContinuousMicForMedia(
  isMediaPlaying: boolean,
  mode: 'off' | 'single' | 'handsfree'
): boolean {
  return Boolean(isMediaPlaying && mode === 'handsfree');
}

/**
 * Determines whether lightweight SpeechRecognition wake-word listening should remain active
 * while a song/video is playing so saying "Jarvis" can pause, replay, skip, or stop playback.
 */
export function shouldKeepWakeWordListenerDuringMedia(
  alwaysListen: boolean,
  mode: 'off' | 'single' | 'handsfree'
): boolean {
  return Boolean(alwaysListen && mode === 'handsfree');
}

/**
 * While a song is actively playing, use 'balanced' wake-word sensitivity:
 * accepts natural "Jarvis" / "Jarves" / "Jarvish" / "جاروس" over background music while
 * still rejecting unrelated song lyrics and TV chatter.
 */
export function resolveEffectiveWakeSensitivity(
  baseSensitivity: 'low' | 'balanced' | 'high',
  isMediaPlaying: boolean
): 'low' | 'balanced' | 'high' {
  return isMediaPlaying ? 'balanced' : baseSensitivity;
}

export interface FixedTtsConfig {
  model: typeof FIXED_TTS_MODEL;
  selectedVoice: (typeof ALLOWED_MALE_VOICES)[number];
  ttsLang: 'ur-PK' | 'hi-IN' | 'en-IN' | 'en-GB';
  sampleRate: number;
  speechStyle: string;
  cleanText: string;
  cacheKey: string;
}

/**
 * Cleans assistant text before sending to Gemini TTS or browser SpeechSynthesis:
 * removes URLs, markdown syntax, emojis, bullet glyphs, and stray punctuation that
 * make TTS engines stutter, hiss, or pronounce symbols awkwardly.
 */
export function cleanTextForNaturalSpeech(raw: string, maxChars = 480): string {
  return raw
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/(\d)\s*\*\s*(\d)/g, '$1 times $2')
    .replace(/(\d)\s*\/\s*(\d)/g, '$1 divided by $2')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, ' ')
    .replace(/[*_`~#>•·▪■□◆◇★☆]+/g, ' ')
    .replace(/[—–]+/g, ', ')
    .replace(/\b(\d+)\s*min\b/gi, '$1 minute')
    .replace(/\b(\d+)\s*sec\b/gi, '$1 second')
    .replace(/([.,!?،؟]){2,}/g, '$1')
    .replace(/\s*([.,!?،؟])\s*/g, '$1 ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxChars);
}

function formatSpokenPhoneNumber(rawPhone: string): string {
  const trimmed = rawPhone.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 15) return rawPhone;

  // Group into natural spoken blocks so TTS reads digits clearly instead of billions
  const groups: string[] = [];
  if (hasPlus && digits.length >= 11) {
    groups.push(`plus ${digits.slice(0, 2).split('').join(' ')}`);
    groups.push(digits.slice(2, 5).split('').join(' '));
    groups.push(digits.slice(5).split('').join(' '));
  } else if (digits.length >= 10) {
    groups.push(digits.slice(0, 4).split('').join(' '));
    groups.push(digits.slice(4, 7).split('').join(' '));
    groups.push(digits.slice(7).split('').join(' '));
  } else {
    groups.push(digits.split('').join(' '));
  }
  return groups.join(', ');
}

/**
 * Comprehensive multilingual speech normalizer for Urdu, Roman Urdu, Punjabi, Hindi, and English.
 * Expands temperatures, percentages, currency, speeds, phone numbers, math symbols, and
 * technical acronyms so the locked neural voice pronounces them naturally without stumbling.
 */
export function prepareTextForJarvisVoice(
  raw: string,
  _language?: string,
  maxChars = 2400
): string {
  if (!raw || typeof raw !== 'string') return '';

  let text = raw
    // Strip markdown links and raw URLs first
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, ' ')
    // Expand math operators between digits BEFORE stripping markdown asterisks
    .replace(/(\d)\s*[*×]\s*(\d)/g, '$1 times $2')
    .replace(/(\d)\s+x\s+(\d)/gi, '$1 times $2')
    .replace(/(\d)\s*[/÷]\s*(\d)/g, '$1 divided by $2')
    .replace(/(\d)\s*\+\s*(\d)/g, '$1 plus $2')
    .replace(/\s*=\s*(\d)/g, ' equals $1')
    .replace(/[*_`~#>•·▪■□◆◇★☆|]+/g, ' ')
    .replace(/\r?\n+/g, '. ')
    .replace(/[—–]+/g, ', ');

  // Phone numbers (9-15 digits, optional leading +) -> spoken digit groups
  text = text.replace(
    /(?<![\w/])(\+?\d[\d\s-]{8,16}\d)(?![\w/])/g,
    (match) => {
      const digitsOnly = match.replace(/\D/g, '');
      // Avoid touching dates like 2026-06-10
      if (/^\d{4}-\d{2}-\d{2}$/.test(match.trim())) return match;
      if (digitsOnly.length >= 9 && digitsOnly.length <= 15) {
        return formatSpokenPhoneNumber(match);
      }
      return match;
    }
  );

  // Temperatures & weather units
  text = text
    .replace(/(-?\d+(?:\.\d+)?)\s*°\s*C\b/gi, '$1 degrees Celsius')
    .replace(/(-?\d+(?:\.\d+)?)\s*°\s*F\b/gi, '$1 degrees Fahrenheit')
    .replace(/(-?\d+(?:\.\d+)?)\s*°(?=\s|$|[.,!?،؟])/g, '$1 degrees')
    .replace(/(\d+(?:\.\d+)?)\s*%/g, '$1 percent')
    .replace(/(\d+(?:\.\d+)?)\s*km\/h\b/gi, '$1 kilometers per hour')
    .replace(/(\d+(?:\.\d+)?)\s*kph\b/gi, '$1 kilometers per hour')
    .replace(/(\d+(?:\.\d+)?)\s*mph\b/gi, '$1 miles per hour')
    .replace(/\b(\d+(?:\.\d+)?)\s*km\b/gi, '$1 kilometers')
    .replace(/\b(\d+(?:\.\d+)?)\s*mins\b/gi, '$1 minutes')
    .replace(/\b(\d+(?:\.\d+)?)\s*min\b/gi, '$1 minute')
    .replace(/\b(\d+(?:\.\d+)?)\s*secs\b/gi, '$1 seconds')
    .replace(/\b(\d+(?:\.\d+)?)\s*sec\b/gi, '$1 second')
    .replace(/\b(\d+(?:\.\d+)?)\s*hrs\b/gi, '$1 hours')
    .replace(/\b(\d+(?:\.\d+)?)\s*hr\b/gi, '$1 hour');

  // Currency (never swallow trailing sentence commas)
  text = text
    .replace(/\b(?:Rs\.?|PKR)\s*(\d+(?:,\d{3})*(?:\.\d+)?)/gi, '$1 rupees')
    .replace(/\$\s*(\d+(?:,\d{3})*(?:\.\d+)?)/g, '$1 dollars')
    .replace(/\bUSD\s*(\d+(?:,\d{3})*(?:\.\d+)?)/gi, '$1 dollars');

  // Time formatting: 08:00 AM -> 8:00 AM, 8:30PM -> 8:30 PM
  text = text
    .replace(/\b0(\d):(\d{2})\s*(AM|PM)\b/gi, '$1:$2 $3')
    .replace(/\b(\d{1,2}:\d{2})(AM|PM)\b/gi, '$1 $2');

  // Technical acronyms & common words pronounced cleanly
  text = text
    .replace(/\bWiFi\b/gi, 'Wi-Fi')
    .replace(/\bSMS\b/g, 'S M S')
    .replace(/\bGPS\b/g, 'G P S')
    .replace(/\bAQI\b/g, 'A Q I')
    .replace(/\bURL\b/g, 'U R L')
    .replace(/\bAPI\b/g, 'A P I')
    .replace(/\bAPK\b/g, 'A P K')
    .replace(/\bUV\b/g, 'U V')
    .replace(/\bAMOLED\b/gi, 'AMOLED');

  // Clean duplicate punctuation & whitespace while preserving Urdu/Hindi/English sentence breaks
  text = text
    .replace(/([.,!?،؟۔]){2,}/g, '$1')
    .replace(/\s*([.,!?،؟۔])\s*/g, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();

  if (text.length > maxChars) {
    // Cut cleanly at last sentence or word boundary inside maxChars
    const slice = text.slice(0, maxChars);
    const lastStop = Math.max(
      slice.lastIndexOf('. '),
      slice.lastIndexOf('! '),
      slice.lastIndexOf('? '),
      slice.lastIndexOf('۔ '),
      slice.lastIndexOf('؟ ')
    );
    if (lastStop > maxChars * 0.6) {
      return slice.slice(0, lastStop + 1).trim();
    }
    const lastSpace = slice.lastIndexOf(' ');
    return (lastSpace > maxChars * 0.7 ? slice.slice(0, lastSpace) : slice).trim();
  }

  return text;
}

/**
 * Splits long responses into natural, prosody-stable sentence segments (<= maxSegmentChars)
 * for sequential neural TTS streaming with lookahead prefetch. Never truncates or cuts mid-word.
 */
export function splitTextForNeuralTts(
  text: string,
  maxSegmentChars = 240
): string[] {
  const cleaned = prepareTextForJarvisVoice(text, undefined, 2400);
  if (!cleaned) return [];
  if (cleaned.length <= maxSegmentChars) return [cleaned];

  const rawSentences = cleaned
    .split(/(?<=[.!?।؟۔])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const segments: string[] = [];
  let current = '';

  const pushLongClause = (clause: string) => {
    // First split on natural commas/semicolons if possible
    const subClauses = clause
      .split(/(?<=[,،;:])\s+/)
      .map((c) => c.trim())
      .filter(Boolean);

    let line = '';
    for (const sub of subClauses) {
      if (sub.length > maxSegmentChars) {
        if (line) {
          segments.push(line);
          line = '';
        }
        const words = sub.split(/\s+/);
        let wordLine = '';
        for (const word of words) {
          const cand = wordLine ? `${wordLine} ${word}` : word;
          if (cand.length > maxSegmentChars && wordLine) {
            segments.push(wordLine);
            wordLine = word;
          } else {
            wordLine = cand;
          }
        }
        if (wordLine) segments.push(wordLine);
        continue;
      }

      const cand = line ? `${line} ${sub}` : sub;
      if (cand.length <= maxSegmentChars) {
        line = cand;
      } else {
        if (line) segments.push(line);
        line = sub;
      }
    }
    if (line) segments.push(line);
  };

  for (const sentence of rawSentences) {
    if (sentence.length > maxSegmentChars) {
      if (current) {
        segments.push(current);
        current = '';
      }
      pushLongClause(sentence);
      continue;
    }

    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length <= maxSegmentChars) {
      current = candidate;
    } else {
      if (current) segments.push(current);
      current = sentence;
    }
  }

  if (current) segments.push(current);
  return segments;
}

/**
 * Deterministic, permanently locked Real-J.A.R.V.I.S. TTS configuration shared by backend & tests.
 * Guarantees ONE permanent cinematic J.A.R.V.I.S. male speaker identity ('Charon'),
 * ONE consistent 24kHz studio sample rate, and script-aware locale stability across
 * Urdu, Punjabi, Roman Urdu, Hindi, and English — NEVER drifting to another voice.
 */
export function resolveFixedTtsConfig(
  text: string,
  language: string,
  _voice?: string
): FixedTtsConfig {
  // Permanently lock to Charon (deep, composed, refined Real J.A.R.V.I.S. male baritone)
  const selectedVoice = PERMANENT_JARVIS_VOICE;

  const cleanText = prepareTextForJarvisVoice(text, language, 1200);
  const hasUrduScript = /[\u0600-\u06FF]/.test(cleanText);
  const hasDevanagariScript = /[\u0900-\u097F]/.test(cleanText);

  // Script & language-aware Real-JARVIS locale lock:
  // - Nastaliq Urdu script -> 'ur-PK'
  // - Devanagari Hindi script -> 'hi-IN'
  // - Pure English -> 'en-GB' for iconic, refined British J.A.R.V.I.S. diction
  // - Roman Urdu & Punjabi -> unified 'en-IN' so Pakistani Roman Urdu & Punjabi flow
  //   naturally with crisp English technical terms and the exact same refined J.A.R.V.I.S. timbre!
  const ttsLang: 'ur-PK' | 'hi-IN' | 'en-IN' | 'en-GB' = hasUrduScript
    ? 'ur-PK'
    : hasDevanagariScript
      ? 'hi-IN'
      : language === 'english'
        ? 'en-GB'
        : 'en-IN';

  // Permanent Authentic Real-J.A.R.V.I.S. Voice Design persona anchor (refined British-poised Stark AI butler)
  const voiceIdentityAnchor =
    'Authentic cinematic J.A.R.V.I.S. personal AI assistant voice (inspired by a refined, ultra-composed British AI butler): resonant warm adult male baritone in his mid-30s, calm intellectual poise, subtle dry sophistication, effortless natural human breathing, crisp studio enunciation, and steady dignified pace';

  const pronunciationCue = hasUrduScript
    ? 'Speak polite, natural, composed Pakistani Urdu smoothly with crisp pronunciation of numbers and English technical terms. Sound like a real loyal intelligent J.A.R.V.I.S. butler-assistant, never robotic or rushed.'
    : hasDevanagariScript
      ? 'Speak polite, natural, composed conversational Hindi smoothly with crisp pronunciation of numbers and English technical terms. Sound like a real poised J.A.R.V.I.S. assistant, never robotic.'
      : language === 'punjabi'
        ? 'Speak warm, natural, composed Pakistani Punjabi smoothly blended with crisp English words, numbers, and names. Keep the exact same refined J.A.R.V.I.S. baritone identity throughout.'
        : language === 'roman-urdu'
          ? 'Speak warm, refined, ultra-clear Pakistani Roman Urdu like a real intelligent J.A.R.V.I.S. personal assistant, pronouncing ji sir, bilkul, theek hai, shukriya, and English technical words effortlessly with identical composed baritone pitch and calm cadence.'
          : 'Speak with iconic refined British J.A.R.V.I.S. poise: smooth, warm, articulate, composed, and deeply intelligent with natural human intonation and crystal-clear pronunciation of names, numbers, and technical terms.';

  const speechStyle = `${voiceIdentityAnchor}. ${pronunciationCue} Maintain exact single consistent male speaker identity, steady studio volume, and zero robotic or metallic artifacts.`;
  const cacheKey = `${FIXED_TTS_MODEL}|${selectedVoice}|${ttsLang}|${language.toLowerCase()}|${cleanText.toLowerCase()}`;

  return {
    model: FIXED_TTS_MODEL,
    selectedVoice,
    ttsLang,
    sampleRate: FIXED_TTS_SAMPLE_RATE,
    speechStyle,
    cleanText,
    cacheKey,
  };
}

/**
 * Verbatim speech-synthesis system directive for the real-time gemini-4-live
 * Real-J.A.R.V.I.S. neural voice engine (ensures 100% verbatim delivery across
 * Urdu, Roman Urdu, Punjabi, Hindi, and English with zero paraphrasing).
 */
export function buildLiveJarvisSystemInstruction(language: string): string {
  const langRule =
    language === 'english'
      ? 'Use an iconic, refined British-poised J.A.R.V.I.S. male AI butler cadence: calm, articulate, warm baritone, steady pace.'
      : language === 'urdu'
        ? 'Pronounce every Urdu word in natural, polite Pakistani Urdu with the calm, composed, refined baritone poise of J.A.R.V.I.S.'
        : language === 'hindi'
          ? 'Pronounce every Hindi word in natural, polite conversational Hindi with the calm, composed, refined baritone poise of J.A.R.V.I.S.'
          : language === 'punjabi'
            ? 'Pronounce every Punjabi and English word naturally in warm Pakistani Punjabi with the calm, composed baritone poise of J.A.R.V.I.S.'
            : 'Pronounce Pakistani Roman Urdu and English words cleanly and naturally (e.g. ji sir, bilkul, theek hai, timer, camera) with the calm, composed, refined baritone poise of J.A.R.V.I.S.';

  return [
    'You are the dedicated studio speech synthesizer for J.A.R.V.I.S.',
    'STRICT VERBATIM RULE: Speak ONLY the exact text provided by the user word-for-word in the exact language it is written.',
    'NEVER translate, NEVER paraphrase, NEVER answer the text, and NEVER add extra greetings, XML tags, or commentary.',
    langRule,
  ].join(' ');
}

/**
 * If an audio stream or buffer accidentally starts with a 44-byte RIFF/WAVE header,
 * strips it so raw PCM decoding never produces a loud initial pop or sample offset.
 */
export function stripWavHeaderIfPresent(bytes: Uint8Array): Uint8Array {
  if (
    bytes.byteLength >= 44 &&
    bytes[0] === 0x52 && // 'R'
    bytes[1] === 0x49 && // 'I'
    bytes[2] === 0x46 && // 'F'
    bytes[3] === 0x46 && // 'F'
    bytes[8] === 0x57 && // 'W'
    bytes[9] === 0x41 && // 'A'
    bytes[10] === 0x56 && // 'V'
    bytes[11] === 0x45 // 'E'
  ) {
    // Locate the 'data' subchunk safely (normally at offset 36 -> PCM starts at 44)
    for (let i = 12; i + 8 <= Math.min(bytes.byteLength, 128); i++) {
      if (
        bytes[i] === 0x64 && // 'd'
        bytes[i + 1] === 0x61 && // 'a'
        bytes[i + 2] === 0x74 && // 't'
        bytes[i + 3] === 0x61 // 'a'
      ) {
        return bytes.subarray(i + 8);
      }
    }
    return bytes.subarray(44);
  }
  return bytes;
}

/**
 * Applies a subtle anti-click linear ramp (default 3ms = 72 samples at 24kHz)
 * to the start and/or end of a Float32 PCM buffer without altering the main speech body.
 * IMPORTANT: Only apply on clip start, underrun recovery, and EOF — NEVER between contiguous slices!
 */
export function applyEdgeFadeInOut(
  samples: Float32Array,
  opts: {fadeIn?: boolean; fadeOut?: boolean; fadeSamples?: number}
): Float32Array {
  const n = samples.length;
  if (n === 0) return samples;
  const ramp = Math.min(opts.fadeSamples ?? ANTI_CLICK_FADE_SAMPLES, Math.floor(n / 2));
  if (ramp <= 0) return samples;

  if (opts.fadeIn) {
    for (let i = 0; i < ramp; i++) {
      samples[i] *= i / ramp;
    }
  }
  if (opts.fadeOut) {
    for (let i = 0; i < ramp; i++) {
      samples[n - 1 - i] *= i / ramp;
    }
  }
  return samples;
}

/**
 * Sanitizes NaN/Infinity samples, optionally removes DC bias (for standalone complete buffers),
 * and applies a gentle soft-saturation ceiling above 0.90 so PCM audio never clips or crackles.
 * For contiguous streamed PCM slices, pass `{ removeDcOffset: false }` so the Web Audio 75Hz
 * high-pass filter removes DC continuously with ZERO per-slice amplitude step clicks!
 */
export function sanitizePcmSamples(
  samples: Float32Array,
  opts?: {removeDcOffset?: boolean}
): Float32Array {
  const n = samples.length;
  if (n === 0) return samples;

  const shouldRemoveDc = opts?.removeDcOffset !== false;
  let dcOffset = 0;
  let removeDc = false;

  if (shouldRemoveDc) {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const v = samples[i];
      if (Number.isFinite(v)) {
        sum += v;
      }
    }
    dcOffset = sum / n;
    // Only subtract noticeable DC bias to keep neutral waveforms untouched
    removeDc = Math.abs(dcOffset) > 0.002;
  }

  const knee = 0.9;
  const headroom = 1 - knee; // 0.1
  for (let i = 0; i < n; i++) {
    let v = samples[i];
    if (!Number.isFinite(v)) {
      samples[i] = 0;
      continue;
    }
    if (removeDc) {
      v -= dcOffset;
    }
    const absV = Math.abs(v);
    if (absV > knee) {
      const sign = v < 0 ? -1 : 1;
      const excess = (absV - knee) / headroom;
      v = sign * (knee + headroom * Math.tanh(excess));
    }
    samples[i] = v;
  }
  return samples;
}

/**
 * Pure, ultra-fast biquad studio vocal polish for J.A.R.V.I.S. mobile WAV playback:
 * applies warm baritone chest resonance (+1.8 dB low-shelf @ 190 Hz) and crisp
 * British-style vocal clarity (+1.6 dB peaking @ 3300 Hz) with zero clipping,
 * matching the desktop Web Audio studio EQ chain on Android/iOS loudspeakers!
 */
export function applyJarvisStudioVocalPolish(
  samples: Float32Array,
  sampleRate = FIXED_TTS_SAMPLE_RATE
): Float32Array {
  const n = samples.length;
  if (n < 32 || sampleRate < 8000) return samples;

  // Stage 1: Low-shelf warm baritone body (+1.8 dB @ 190 Hz)
  const applyBiquad = (
    b0: number,
    b1: number,
    b2: number,
    a0: number,
    a1: number,
    a2: number
  ) => {
    const nb0 = b0 / a0;
    const nb1 = b1 / a0;
    const nb2 = b2 / a0;
    const na1 = a1 / a0;
    const na2 = a2 / a0;
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < n; i++) {
      const x0 = samples[i];
      const y0 = nb0 * x0 + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
      x2 = x1;
      x1 = x0;
      y2 = y1;
      y1 = y0;
      samples[i] = y0;
    }
  };

  // Low-shelf (+1.8 dB @ 190 Hz)
  {
    const A = Math.pow(10, 1.8 / 40);
    const w0 = (2 * Math.PI * 190) / sampleRate;
    const cosW = Math.cos(w0);
    const sinW = Math.sin(w0);
    const alpha = (sinW / 2) * Math.sqrt(2);
    const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
    applyBiquad(
      A * (A + 1 - (A - 1) * cosW + twoSqrtAAlpha),
      2 * A * (A - 1 - (A + 1) * cosW),
      A * (A + 1 - (A - 1) * cosW - twoSqrtAAlpha),
      A + 1 + (A - 1) * cosW + twoSqrtAAlpha,
      -2 * (A - 1 + (A + 1) * cosW),
      A + 1 + (A - 1) * cosW - twoSqrtAAlpha
    );
  }

  // Peaking EQ (+1.6 dB @ 3300 Hz, Q = 1.15) for crisp J.A.R.V.I.S. diction
  {
    const A = Math.pow(10, 1.6 / 40);
    const w0 = (2 * Math.PI * 3300) / sampleRate;
    const cosW = Math.cos(w0);
    const sinW = Math.sin(w0);
    const alpha = sinW / (2 * 1.15);
    applyBiquad(
      1 + alpha * A,
      -2 * cosW,
      1 - alpha * A,
      1 + alpha / A,
      -2 * cosW,
      1 - alpha / A
    );
  }

  // Soft-limit any peaks created by EQ boost so loudspeaker output stays silky clean
  return sanitizePcmSamples(samples, {removeDcOffset: false});
}

/**
 * Merges multiple Uint8Array byte slices into one contiguous Uint8Array.
 */
export function concatUint8Arrays(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const c of chunks) total += c.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}

/**
 * Splits long text into natural sentence chunks (<= maxChunkChars) so browser
 * SpeechSynthesis fallback never hits Chrome's 15-second silent cutoff bug.
 */
export function splitSpeechSentences(text: string, maxChunkChars = 140): string[] {
  const cleaned = prepareTextForJarvisVoice(text, undefined, 1600);
  if (!cleaned) return [];
  if (cleaned.length <= maxChunkChars) return [cleaned];

  const rawParts = cleaned
    .split(/(?<=[.!?।؟۔])\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let current = '';

  for (const part of rawParts) {
    if (part.length > maxChunkChars) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      // Split oversized clause cleanly on commas or word boundaries
      const words = part.split(/\s+/);
      let line = '';
      for (const word of words) {
        const candidate = line ? `${line} ${word}` : word;
        if (candidate.length > maxChunkChars && line) {
          chunks.push(line);
          line = word;
        } else {
          line = candidate;
        }
      }
      if (line) chunks.push(line);
      continue;
    }

    const candidate = current ? `${current} ${part}` : part;
    if (candidate.length <= maxChunkChars) {
      current = candidate;
    } else {
      if (current) chunks.push(current);
      current = part;
    }
  }

  if (current) chunks.push(current);
  return chunks;
}

/**
 * Detects whether the current device is a mobile phone/tablet where opening
 * SpeechRecognition simultaneously during TTS playback forces OS audio routing
 * into low-bitrate 8kHz phone-call/SCO earpiece mode.
 */
export function isMobileAudioRoutingDevice(userAgent?: string): boolean {
  const ua =
    typeof userAgent === 'string'
      ? userAgent
      : typeof navigator !== 'undefined'
        ? navigator.userAgent
        : '';
  return /Android|iPhone|iPad|iPod|Mobile|Samsung|Xiaomi|Redmi|POCO|OnePlus/i.test(
    ua
  );
}

/**
 * Pure detector for Chrome/Android "zombie" SpeechRecognition instances that silently
 * stop emitting results without ever firing `onend`.
 * Recycles cleanly once the listener has been alive >= 45s and quiet >= 15s with no active interim words.
 */
export function shouldRecycleWakeListener(
  startedAtMs: number,
  lastActivityMs: number,
  nowMs: number,
  hasPendingInterim: boolean,
  maxAliveMs = 45000,
  minQuietMs = 15000
): boolean {
  if (startedAtMs <= 0 || hasPendingInterim) return false;
  const aliveFor = nowMs - startedAtMs;
  const quietFor = nowMs - Math.max(startedAtMs, lastActivityMs);
  return aliveFor >= maxAliveMs && quietFor >= minQuietMs;
}

/**
 * Cleans up common speech-to-text artifacts, silence/timestamp hallucinations,
 * and misheard South Asian / English assistant words without altering user intent.
 */
export function normalizeRecognizedSpeech(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw.trim();
  if (!text) return '';

  // Strip audio-model silence/timestamp hallucinations (e.g. "00:00", "[silence]", "(music)")
  text = text
    .replace(
      /\[(?:silence|inaudible|no\s*speech|blank_audio|music|noise|applause|laughter)[^\]]*\]/gi,
      ' '
    )
    .replace(
      /\((?:silence|inaudible|no\s*speech|background\s*noise|music|noise)[^)]*\)/gi,
      ' '
    )
    .replace(/^(?:["'`“”‘’]+)|(?:["'`“”‘’]+)$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Reject pure timestamp hallucinations like "00:00" or "00:01 - 00:03"
  if (
    /^(?:\d{1,2}:\d{2}(?::\d{2})?(?:\s*[-–]\s*\d{1,2}:\d{2}(?::\d{2})?)?)$/.test(
      text
    )
  ) {
    return '';
  }

  // Fix frequent ASR spacing/phonetic splits for core apps, wake words & commands
  text = text
    .replace(/\byou\s+tube\b/gi, 'YouTube')
    .replace(/\bg\s+mail\b/gi, 'Gmail')
    .replace(/\bflash\s*l(?:ight|ite)\b/gi, 'flashlight')
    .replace(/\bscreen\s+shot\b/gi, 'screenshot')
    .replace(/\bbright\s+ness\b/gi, 'brightness')
    .replace(/\bwi\s+fi\b/gi, 'Wi-Fi')
    .replace(/\bnet\s+flix\b/gi, 'Netflix')
    .replace(/\btele\s+gram\b/gi, 'Telegram')
    .replace(/\bsnap\s+chat\b/gi, 'Snapchat')
    .replace(/\blinked\s+in\b/gi, 'LinkedIn')
    .replace(/\bcamra\b/gi, 'camera')
    .replace(/\btime\s+are\b/gi, 'timer')
    .replace(/\b(?:the\s+raj|the\s+raz|daraaz)\b/gi, 'Daraz')
    .replace(/\b(?:puse|paws)\b(?=\s+(?:kar|karo|song|gana|music|timer)|$)/gi, 'pause')
    .replace(
      /(?<=\b(?:song|gana|gaana|music|timer)\s+)(?:puse|paws)\b/gi,
      'pause'
    )
    .replace(
      /\b(?:aalam|alam)\b(?=\s+(?:laga|lagao|set|band|off|hat|delete|bata|check|on))/gi,
      'alarm'
    )
    .replace(
      /\bwhat(?:'s|s)?\s+up\b(?=\s+(?:par|pe|pay|mein|karo|kar\s+do|kar\s+de|message|bhejo|open|kholo|khol))/gi,
      'WhatsApp'
    )
    .replace(
      /(?<=\b(?:open|kholo|send|message\s+on|par|pe|pay)\s+)what(?:'s|s)?\s+up\b/gi,
      'WhatsApp'
    )
    .replace(/\bwhat\s+app\b|\bwhats\s+app\b/gi, 'WhatsApp')
    .replace(/\s+/g, ' ')
    .trim();

  return text;
}

