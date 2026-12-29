// Low-bandwidth universal browser audio recording utilities:
// Sends compact Opus WebM/OGG/MP4 directly (10x smaller than uncompressed WAV)
// so voice transcription works fast even on slow 2G/3G mobile networks.

export function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
    'audio/mp4',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Continue checking next codec
    }
  }
  return '';
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

const DIRECT_GEMINI_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/aac',
]);

/**
 * Converts a recorded audio Blob into a compact base64 payload for Gemini.
 * Preserves compressed Opus/WebM/MP4 directly (10x smaller & faster on slow internet!).
 */
export async function blobToGeminiAudio(
  blob: Blob
): Promise<{base64: string; mimeType: string}> {
  const rawBuffer = await blob.arrayBuffer();
  let baseMime = (blob.type || 'audio/webm').split(';')[0].trim().toLowerCase();
  if (baseMime === 'video/webm') baseMime = 'audio/webm';
  if (baseMime === 'video/mp4') baseMime = 'audio/mp4';
  if (!DIRECT_GEMINI_AUDIO_MIMES.has(baseMime)) {
    baseMime = 'audio/webm';
  }
  return {
    base64: arrayBufferToBase64(rawBuffer),
    mimeType: baseMime,
  };
}
