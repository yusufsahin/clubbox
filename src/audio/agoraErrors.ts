/** Pure Agora error classification — no SDK import. Used by agoraVoice and 24.2 reconnect. */

export type AgoraErrorKind =
  | 'network-block'
  | 'auth'
  | 'banned'
  | 'device'
  | 'left'
  | 'unknown';

export type ReconnectAction = 'rejoin' | 'fresh-token-rejoin' | 'stop' | 'none';

export type ReconnectPolicy = {
  action: ReconnectAction;
  delayMs: number;
};

const BACKOFF_MS = [2000, 5000, 15000] as const;
const MAX_ATTEMPTS = 3;

const NETWORK_CODES = new Set([
  'CAN_NOT_GET_GATEWAY_SERVER',
  'WS_ERR',
  'WS_ABORT',
  'NETWORK_ERROR',
  'NETWORK_TIMEOUT',
]);

const AUTH_CODES = new Set([
  'INVALID_TOKEN',
  'TOKEN_EXPIRED',
  'INVALID_VENDOR_KEY',
  'INVALID_APP_ID',
]);

const BANNED_CODES = new Set([
  'UID_BANNED',
  'CHANNEL_BANNED',
  'IP_BANNED',
]);

const DEVICE_CODES = new Set([
  'NOT_READABLE',
  'PERMISSION_DENIED',
  'DEVICE_NOT_FOUND',
  'MEDIA_OPTION_INVALID',
]);

function tokens(...parts: Array<string | undefined>): string[] {
  const out: string[] = [];
  for (const part of parts) {
    if (!part) continue;
    for (const raw of part.split(/[\s:;|,]+/)) {
      const t = raw.trim().toUpperCase();
      if (t) out.push(t);
    }
  }
  return out;
}

function hasToken(parts: string[], needle: string): boolean {
  return parts.some((p) => p === needle || p.includes(needle));
}

/**
 * Classify an Agora failure code / connection reason.
 * `WS_ABORT` is network-block unless the reason is LEAVE (then 'left').
 */
export function classifyAgoraError(
  code: string | undefined,
  reason?: string,
): AgoraErrorKind {
  const parts = tokens(code, reason);
  if (parts.length === 0) return 'unknown';

  for (const p of parts) {
    if (BANNED_CODES.has(p)) return 'banned';
  }

  // Bare LEAVE, or WS_ABORT caused by LEAVE — not a failure to retry.
  const leave = hasToken(parts, 'LEAVE');
  if (leave) {
    const onlyLeaveNetwork = parts.every(
      (p) => p === 'LEAVE' || p.includes('LEAVE') || p === 'WS_ABORT',
    );
    if (onlyLeaveNetwork || parts.includes('LEAVE')) {
      // Prefer 'left' over treating WS_ABORT+LEAVE as network-block.
      if (!parts.some((p) => AUTH_CODES.has(p) || DEVICE_CODES.has(p) || p.startsWith('DYNAMIC_KEY_'))) {
        return 'left';
      }
    }
  }

  for (const p of parts) {
    if (AUTH_CODES.has(p) || p.startsWith('DYNAMIC_KEY_')) return 'auth';
  }
  for (const p of parts) {
    if (DEVICE_CODES.has(p)) return 'device';
  }
  for (const p of parts) {
    if (NETWORK_CODES.has(p)) {
      if (p === 'WS_ABORT' && leave) return 'left';
      return 'network-block';
    }
  }

  if (leave) return 'left';
  return 'unknown';
}

/**
 * Reconnect policy for 24.2. `attempt` is 0-based (retries already started).
 * Backoff: 2 s, 5 s, 15 s; max 3 attempts then stop.
 */
export function reconnectPolicy(kind: AgoraErrorKind, attempt: number): ReconnectPolicy {
  if (kind === 'left') return { action: 'none', delayMs: 0 };
  if (kind === 'banned' || kind === 'device') return { action: 'stop', delayMs: 0 };
  if (attempt < 0 || attempt >= MAX_ATTEMPTS) return { action: 'stop', delayMs: 0 };

  const delayMs = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)]!;
  if (kind === 'auth') return { action: 'fresh-token-rejoin', delayMs };
  // network-block and unknown: plain rejoin (24.2 may still refresh the token).
  return { action: 'rejoin', delayMs };
}

export const AGORA_DEBUG_KEY = 'clubbox.agoraDebug';

/** Settings checkbox state (localStorage only). */
export function agoraDebugPreference(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(AGORA_DEBUG_KEY) === '1';
  } catch {
    return false;
  }
}

/** Effective verbose log: DEV builds or the Settings preference. */
export function agoraDebugEnabled(): boolean {
  if (agoraDebugPreference()) return true;
  try {
    if (import.meta.env?.DEV) return true;
  } catch {
    // import.meta may be unavailable in some unit-test contexts.
  }
  return false;
}

export function setAgoraDebugEnabled(on: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (on) localStorage.setItem(AGORA_DEBUG_KEY, '1');
    else localStorage.removeItem(AGORA_DEBUG_KEY);
  } catch {
    // Ignore storage failures.
  }
}

/** Map a connection-state drop to the next UI/engine action (24.2). */
export function planConnectionDrop(
  code: string | undefined,
  reason: string | undefined,
  attempt: number,
): { kind: AgoraErrorKind; policy: ReconnectPolicy } {
  const kind = classifyAgoraError(code, reason);
  return { kind, policy: reconnectPolicy(kind, attempt) };
}
