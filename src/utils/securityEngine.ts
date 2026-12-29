/**
 * Security, Privacy, PIN Lock, AES-GCM Encrypted Backup, Audit Log & Anti-Replay Engine.
 * Uses real Web Crypto APIs (SHA-256 + PBKDF2 + AES-GCM) with clean pure logic for tests.
 */

export interface PinLockRecord {
  saltHex: string;
  hashHex: string;
  updatedAt: number;
}

export type AuditEventType =
  | 'voice_verified'
  | 'voice_rejected'
  | 'replay_blocked'
  | 'pin_unlocked'
  | 'pin_failed'
  | 'pin_updated'
  | 'sensitive_action'
  | 'data_exported'
  | 'data_wiped'
  | 'system_recovery';

export interface SecurityAuditEntry {
  id: string;
  type: AuditEventType;
  detail: string;
  at: number;
  severity: 'info' | 'warning' | 'critical';
}

export interface QuietHoursConfig {
  enabled: boolean;
  startHour: number; // 0..23
  endHour: number; // 0..23
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function getCryptoSubtle(): SubtleCrypto | null {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    return globalThis.crypto.subtle;
  }
  return null;
}

export function generateRandomSaltHex(byteLen = 16): string {
  const bytes = new Uint8Array(byteLen);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLen; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(bytes);
}

/**
 * Creates a salted SHA-256 hash of a 4-8 digit PIN (never stores plaintext PIN).
 */
export async function hashPin(pin: string, saltHex?: string): Promise<PinLockRecord> {
  const cleanPin = pin.trim();
  const salt = saltHex || generateRandomSaltHex(16);
  const payload = new TextEncoder().encode(`jarvis-pin-v1:${salt}:${cleanPin}`);
  const subtle = getCryptoSubtle();
  if (subtle) {
    const digest = await subtle.digest('SHA-256', payload);
    return {
      saltHex: salt,
      hashHex: bytesToHex(new Uint8Array(digest)),
      updatedAt: Date.now(),
    };
  }
  // Fallback deterministic hash only if Web Crypto is unavailable
  let h1 = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    h1 ^= payload[i];
    h1 = Math.imul(h1, 0x01000193);
  }
  return {
    saltHex: salt,
    hashHex: (h1 >>> 0).toString(16).padStart(8, '0'),
    updatedAt: Date.now(),
  };
}

export async function verifyPin(
  candidatePin: string,
  record: PinLockRecord | null
): Promise<boolean> {
  if (!record || !record.saltHex || !record.hashHex) return false;
  const computed = await hashPin(candidatePin, record.saltHex);
  if (computed.hashHex.length !== record.hashHex.length) return false;
  // Constant-time comparison
  let diff = 0;
  for (let i = 0; i < computed.hashHex.length; i++) {
    diff |= computed.hashHex.charCodeAt(i) ^ record.hashHex.charCodeAt(i);
  }
  return diff === 0;
}

export interface EncryptedVaultEnvelope {
  format: 'jarvis-aes-gcm-v1';
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
  createdAt: number;
}

/**
 * Encrypts a JSON backup string using PBKDF2-SHA256 (100k iterations) + AES-256-GCM.
 */
export async function encryptPersonalData(
  plaintextJson: string,
  passphrase: string
): Promise<EncryptedVaultEnvelope> {
  const subtle = getCryptoSubtle();
  if (!subtle) {
    throw new Error('Web Crypto API unavailable for AES-GCM encryption.');
  }
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const aesKey = await subtle.deriveKey(
    {name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256'},
    keyMaterial,
    {name: 'AES-GCM', length: 256},
    false,
    ['encrypt']
  );
  const encrypted = await subtle.encrypt(
    {name: 'AES-GCM', iv},
    aesKey,
    new TextEncoder().encode(plaintextJson)
  );
  return {
    format: 'jarvis-aes-gcm-v1',
    saltB64: bytesToBase64(salt),
    ivB64: bytesToBase64(iv),
    ciphertextB64: bytesToBase64(new Uint8Array(encrypted)),
    createdAt: Date.now(),
  };
}

/**
 * Decrypts a Jarvis AES-256-GCM encrypted backup envelope using the user's passphrase.
 */
export async function decryptPersonalData(
  envelope: EncryptedVaultEnvelope,
  passphrase: string
): Promise<string> {
  const subtle = getCryptoSubtle();
  if (!subtle) {
    throw new Error('Web Crypto API unavailable for AES-GCM decryption.');
  }
  if (!envelope || envelope.format !== 'jarvis-aes-gcm-v1') {
    throw new Error('Invalid encrypted Jarvis backup format.');
  }
  const salt = base64ToBytes(envelope.saltB64);
  const iv = base64ToBytes(envelope.ivB64);
  const ciphertext = base64ToBytes(envelope.ciphertextB64);

  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const aesKey = await subtle.deriveKey(
    {name: 'PBKDF2', salt: salt as BufferSource, iterations: 100000, hash: 'SHA-256'},
    keyMaterial,
    {name: 'AES-GCM', length: 256},
    false,
    ['decrypt']
  );
  const plainBuf = await subtle.decrypt(
    {name: 'AES-GCM', iv: iv as BufferSource},
    aesKey,
    ciphertext as BufferSource
  );
  return new TextDecoder().decode(plainBuf);
}

/**
 * Anti-Replay Voice Protection:
 * Detects if a recorded audio clip of the owner's voice is being replayed identically
 * (near-bit-identical spectral/MFCC vector + identical pitch & frame count across attempts).
 * Live human speech naturally has micro-prosodic jitter even when repeating the exact same phrase.
 */
export class VoiceAntiReplayGuard {
  private recentVectors: Array<{
    vec: number[];
    pitchHz: number;
    voicedFrames: number;
    at: number;
  }> = [];

  constructor(private maxWindowMs = 120000, private maxEntries = 12) {}

  checkAndRecord(
    vec: number[],
    pitchHz: number,
    voicedFrames: number,
    nowMs = Date.now()
  ): {isReplay: boolean; maxSimilarity: number} {
    const cutoff = nowMs - this.maxWindowMs;
    this.recentVectors = this.recentVectors.filter((r) => r.at >= cutoff);

    let maxSim = 0;
    let isReplay = false;

    for (const prev of this.recentVectors) {
      if (prev.vec.length !== vec.length || vec.length === 0) continue;
      let dot = 0;
      let na = 0;
      let nb = 0;
      for (let i = 0; i < vec.length; i++) {
        dot += vec[i] * prev.vec[i];
        na += vec[i] * vec[i];
        nb += prev.vec[i] * prev.vec[i];
      }
      const denom = Math.sqrt(na) * Math.sqrt(nb);
      const sim = denom > 1e-8 ? dot / denom : 0;
      if (sim > maxSim) maxSim = sim;

      const pitchDelta = Math.abs(pitchHz - prev.pitchHz);
      const frameDelta = Math.abs(voicedFrames - prev.voicedFrames);

      // Natural live human speech differs slightly in prosody/timing; a digital replay
      // reproduces nearly identical MFCC/Mel vector (>=0.9994), pitch (<=0.4Hz), and frame count (<=1).
      if (sim >= 0.9994 && pitchDelta <= 0.4 && frameDelta <= 1) {
        isReplay = true;
      }
    }

    if (!isReplay && vec.length > 0) {
      this.recentVectors.push({
        vec: vec.slice(),
        pitchHz,
        voicedFrames,
        at: nowMs,
      });
      if (this.recentVectors.length > this.maxEntries) {
        this.recentVectors.splice(0, this.recentVectors.length - this.maxEntries);
      }
    }

    return {isReplay, maxSimilarity: Number(maxSim.toFixed(5))};
  }
}

export function isWithinQuietHours(
  config: QuietHoursConfig,
  date: Date = new Date()
): boolean {
  if (!config.enabled) return false;
  const h = date.getHours();
  if (config.startHour === config.endHour) return true;
  if (config.startHour < config.endHour) {
    return h >= config.startHour && h < config.endHour;
  }
  // Overnight quiet window (e.g., 22:00 -> 07:00)
  return h >= config.startHour || h < config.endHour;
}

export function appendAuditLog(
  existing: SecurityAuditEntry[],
  type: AuditEventType,
  detail: string,
  severity: SecurityAuditEntry['severity'] = 'info',
  maxEntries = 100
): SecurityAuditEntry[] {
  const entry: SecurityAuditEntry = {
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    type,
    detail,
    at: Date.now(),
    severity,
  };
  return [entry, ...existing].slice(0, maxEntries);
}
