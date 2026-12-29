import {LocalMediaItem, LocalMediaKind} from '../types';

export interface MicDeviceCandidate {
  deviceId: string;
  kind: string;
  label: string;
}

export interface PreferredMicResult {
  deviceId: string;
  label: string;
  isBluetooth: boolean;
}

const BLUETOOTH_MIC_REGEX =
  /(?:bluetooth|hands[-\s]?free|headset|earbuds?|airpods?|galaxy\s*buds|buds|neckband|bt\s+audio|hfp|sco|wireless\s+(?:mic|headset|earphone)|jbl|boat|anker|sony\s+wh|sony\s+wf|audionic|ronin|zero\s+lifestyle|redmi\s+buds)/i;

/**
 * Picks the best available microphone, automatically prioritizing any connected
 * Bluetooth handsfree / earbuds / wireless headset over built-in phone mics.
 */
export function pickPreferredBluetoothMic(
  devices: MicDeviceCandidate[]
): PreferredMicResult | null {
  const inputs = devices.filter(
    (d) => d.kind === 'audioinput' && Boolean(d.deviceId)
  );
  if (inputs.length === 0) return null;

  const btExact = inputs.find(
    (d) =>
      BLUETOOTH_MIC_REGEX.test(d.label || '') &&
      d.deviceId !== 'default' &&
      d.deviceId !== 'communications'
  );
  if (btExact) {
    return {
      deviceId: btExact.deviceId,
      label: btExact.label || 'Bluetooth Handsfree',
      isBluetooth: true,
    };
  }

  const btDefault = inputs.find((d) => BLUETOOTH_MIC_REGEX.test(d.label || ''));
  if (btDefault) {
    return {
      deviceId: btDefault.deviceId,
      label: btDefault.label || 'Bluetooth Handsfree',
      isBluetooth: true,
    };
  }

  const defaultMic =
    inputs.find((d) => d.deviceId === 'default') || inputs[0];
  return {
    deviceId: defaultMic.deviceId,
    label: defaultMic.label || 'Device Microphone',
    isBluetooth: false,
  };
}

const AUDIO_EXT_RE = /\.(?:mp3|wav|m4a|aac|ogg|oga|flac|opus|wma)$/i;
const VIDEO_EXT_RE = /\.(?:mp4|mkv|webm|mov|m4v|3gp|avi|ogv)$/i;
const IMAGE_EXT_RE = /\.(?:jpg|jpeg|png|webp|gif|bmp|avif|heic|heif)$/i;

export function classifyLocalMediaFile(file: {
  name: string;
  type: string;
}): LocalMediaKind | null {
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();

  if (mime.startsWith('audio/') || AUDIO_EXT_RE.test(name)) return 'audio';
  if (mime.startsWith('video/') || VIDEO_EXT_RE.test(name)) return 'video';
  if (mime.startsWith('image/') || IMAGE_EXT_RE.test(name)) return 'image';
  return null;
}

export function cleanMediaTitle(filename: string): string {
  return filename
    .replace(/\.[^/.]+$/, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Matches a user's spoken query (e.g. "Pasoori", "Atif Aslam", "Inception movie")
 * against loaded phone MP3 songs, Movies, or Gallery files.
 */
export function findMatchingLocalMedia(
  items: LocalMediaItem[],
  query: string,
  preferredKind?: LocalMediaKind
): LocalMediaItem | null {
  const pool = preferredKind
    ? items.filter((i) => i.kind === preferredKind)
    : items;
  if (pool.length === 0) return null;

  const cleanQ = (query || '')
    .toLowerCase()
    .replace(
      /\b(?:phone|local|offline|mp3|song|gana|gaana|music|movie|film|video|gallery|photo|picture|play|chalao|lagao|sunao|dikhao|ka|ki|ke|mera|meri|mere)\b/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleanQ) {
    return pool[0];
  }

  // Exact substring match first
  const direct = pool.find(
    (item) =>
      item.title.toLowerCase().includes(cleanQ) ||
      item.name.toLowerCase().includes(cleanQ)
  );
  if (direct) return direct;

  // Token overlap scoring
  const tokens = cleanQ.split(/\s+/).filter((t) => t.length >= 2);
  if (tokens.length === 0) return null;

  let best: LocalMediaItem | null = null;
  let bestScore = 0;

  for (const item of pool) {
    const hay = `${item.title} ${item.name} ${item.folder || ''}`.toLowerCase();
    let score = 0;
    for (const token of tokens) {
      if (hay.includes(token)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }

  return bestScore > 0 ? best : null;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
