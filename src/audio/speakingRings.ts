/**
 * Speaking-ring sampling plan (24.5).
 * Primary: per-track getVolumeLevel ~150 ms. volume-indicator is fallback only.
 */

export const SPEAKING_THRESHOLD = 0.15;
export const SPEAKING_HOLD_MS = 300;
export const SPEAKING_SAMPLE_MS = 150;

export type SpeakingHoldState = {
  speaking: boolean;
  lastAboveAt: number;
};

/** Apply threshold + hold so rings do not flicker. */
export function updateSpeakingHold(
  prev: SpeakingHoldState | undefined,
  level: number,
  now: number,
  threshold = SPEAKING_THRESHOLD,
  holdMs = SPEAKING_HOLD_MS,
): SpeakingHoldState {
  if (level > threshold) {
    return { speaking: true, lastAboveAt: now };
  }
  if (prev?.speaking && now - prev.lastAboveAt < holdMs) {
    return { speaking: true, lastAboveAt: prev.lastAboveAt };
  }
  return { speaking: false, lastAboveAt: prev?.lastAboveAt ?? 0 };
}

/** Only uids whose speaking boolean changed. */
export function diffSpeakingFlags(
  prev: ReadonlyMap<string, boolean>,
  next: ReadonlyMap<string, boolean>,
): Array<{ uid: string; speaking: boolean }> {
  const changes: Array<{ uid: string; speaking: boolean }> = [];
  for (const [uid, speaking] of next) {
    if (prev.get(uid) !== speaking) changes.push({ uid, speaking });
  }
  for (const uid of prev.keys()) {
    if (!next.has(uid) && prev.get(uid) === true) {
      changes.push({ uid, speaking: false });
    }
  }
  return changes;
}
