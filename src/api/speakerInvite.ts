import type { CHUser } from './types.ts';

/** True when this listener still has a pending speaker invite. */
export function pendingSpeakerInvite(
  users: Array<Pick<CHUser, 'user_id' | 'is_invited_to_speak' | 'is_speaker'>> | undefined,
  meId: number | string | null | undefined,
): boolean {
  if (meId == null || !users?.length) return false;
  const mine = users.find((user) => String(user.user_id) === String(meId));
  return !!mine?.is_invited_to_speak && !mine.is_speaker;
}
