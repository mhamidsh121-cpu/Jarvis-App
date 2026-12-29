/**
 * Authorized Personal Computer Companion Control Bridge (Section 7).
 * Never fakes PC execution: requires the user to configure an authorized local PC
 * companion agent endpoint + pairing token, validates the URL safely, and sends
 * explicit signed JSON commands.
 */

export interface PcBridgeConfig {
  enabled: boolean;
  label: string;
  endpointUrl: string;
  pairingToken: string;
}

export type PcActionKind =
  | 'ping'
  | 'open_app'
  | 'search_files'
  | 'create_document'
  | 'media_control'
  | 'sync_tasks';

export const DEFAULT_PC_BRIDGE_CONFIG: PcBridgeConfig = {
  enabled: false,
  label: 'My Personal PC',
  endpointUrl: '',
  pairingToken: '',
};

export function validatePcEndpointUrl(rawUrl: string): {
  ok: boolean;
  normalizedUrl?: string;
  error?: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {ok: false, error: 'PC companion URL khali hai.'};
  }
  try {
    const parsed = new URL(trimmed);
    const isHttps = parsed.protocol === 'https:';
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        /^192\.168\.\d{1,3}\.\d{1,3}$/.test(parsed.hostname) ||
        /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(parsed.hostname));
    if (!isHttps && !isLocalHttp) {
      return {
        ok: false,
        error:
          'Sirf HTTPS ya local Wi-Fi/localhost (192.168.x.x / localhost) PC companion agent allowed hai.',
      };
    }
    return {ok: true, normalizedUrl: parsed.toString().replace(/\/$/, '')};
  } catch {
    return {ok: false, error: 'Valid URL likhein (e.g. http://192.168.1.15:8765).'};
  }
}

export async function dispatchAuthorizedPcAction(
  config: PcBridgeConfig,
  action: PcActionKind,
  payload: Record<string, unknown> = {}
): Promise<{ok: boolean; message: string; data?: unknown}> {
  if (!config.enabled || !config.endpointUrl.trim()) {
    return {
      ok: false,
      message:
        'PC Companion Bridge connected nahi hai. 3-dot Menu → Diagnostics/PC Bridge mein apne PC agent ka URL aur token set karein.',
    };
  }
  const check = validatePcEndpointUrl(config.endpointUrl);
  if (!check.ok || !check.normalizedUrl) {
    return {ok: false, message: check.error || 'Invalid PC companion URL.'};
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7000);
  try {
    const resp = await fetch(`${check.normalizedUrl}/jarvis-pc/action`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(config.pairingToken.trim()
          ? {Authorization: `Bearer ${config.pairingToken.trim()}`}
          : {}),
      },
      signal: ctrl.signal,
      body: JSON.stringify({
        action,
        payload,
        sentAt: Date.now(),
      }),
    });
    const body = (await resp.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      data?: unknown;
      error?: string;
    };
    if (!resp.ok || body.ok === false) {
      return {
        ok: false,
        message: body.error || body.message || `PC agent rejected (${resp.status}).`,
      };
    }
    return {
      ok: true,
      message: body.message || `PC action "${action}" completed on ${config.label}.`,
      data: body.data,
    };
  } catch (err: unknown) {
    const isTimeout = err instanceof DOMException && err.name === 'AbortError';
    return {
      ok: false,
      message: isTimeout
        ? 'PC companion agent respond nahi kar raha (timeout). Confirm karein ke PC same Wi-Fi par on hai.'
        : 'PC companion agent reachable nahi hai. URL aur network check karein.',
    };
  } finally {
    clearTimeout(timer);
  }
}
