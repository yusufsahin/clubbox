import { localClipAllowed, type RoomAudience } from '../api/guards.ts';

export const CLIP_MIN_SECONDS = 5;
export const CLIP_MAX_SECONDS = 55;

export function clipButtonVisible(input: {
  allowLocalRecording: boolean;
  replayEnabled: boolean;
  hostClipsEnabled: boolean;
  audience: RoomAudience;
}): boolean {
  return localClipAllowed(input);
}

export type ClipResult =
  | { kind: 'ok'; blob: Blob; seconds: number }
  | { kind: 'too_short' }
  | { kind: 'empty' };

/**
 * Live rooms send a numeric `clips_permission` whose meaning is unknown (Q-33.5).
 * Only that number and the replay flag are logged, to learn the mapping.
 */
export function clipEvidenceKeys(room: { clips_permission?: unknown; is_replay_enabled?: unknown }): string[] {
  const permission = Number.isInteger(room.clips_permission) ? String(room.clips_permission) : 'none';
  const replay = typeof room.is_replay_enabled === 'boolean' ? String(room.is_replay_enabled) : 'none';
  return [`clips_permission=${permission}`, `is_replay_enabled=${replay}`];
}

export function validateClipDurationSeconds(seconds: number): string | null {
  if (!Number.isFinite(seconds)) return 'invalid';
  if (seconds < CLIP_MIN_SECONDS) return 'too_short';
  if (seconds > CLIP_MAX_SECONDS) return 'too_long';
  return null;
}
