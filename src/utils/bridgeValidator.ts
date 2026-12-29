export interface WebhookValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  reason?: string;
}

const BLOCKED_HOSTS = new Set([
  'localhost',
  '127.0.0.1',
  '0.0.0.0',
  '::1',
  '[::1]',
  'metadata.google.internal',
  'metadata',
]);

export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    clean === '::1' ||
    clean === '::' ||
    clean.startsWith('fe80:') ||
    clean.startsWith('fc') ||
    clean.startsWith('fd')
  ) {
    return true;
  }

  const ipv4Match = clean.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!ipv4Match) return false;
  const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

/**
 * Validates a user-provided Android Automation Webhook URL (e.g. MacroDroid / Tasker / IFTTT)
 * while strictly blocking non-HTTPS schemes, loopback, private IPs, and cloud metadata hosts.
 */
export function validateBridgeWebhookUrl(
  rawUrl: string
): WebhookValidationResult {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return {valid: false, reason: 'Webhook URL is empty.'};
  }
  if (trimmed.length > 500) {
    return {valid: false, reason: 'Webhook URL is too long.'};
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {valid: false, reason: 'Invalid URL format.'};
  }

  if (parsed.protocol !== 'https:') {
    return {valid: false, reason: 'Only secure HTTPS webhook URLs are allowed.'};
  }

  if (parsed.username || parsed.password) {
    return {valid: false, reason: 'Credentials in URL are not allowed.'};
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    !host.includes('.') ||
    BLOCKED_HOSTS.has(host) ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    isPrivateOrReservedIp(host)
  ) {
    return {valid: false, reason: 'Private or local network hosts are not allowed.'};
  }

  return {valid: true, normalizedUrl: parsed.toString()};
}
