import type { CHChannelDetail, CHUser } from './types.ts';

type InviteUser = Pick<CHUser, 'user_id' | 'is_invited_to_speak' | 'is_speaker'>;

/** True when this listener still has a pending speaker invite. */
export function pendingSpeakerInvite(
  users: Array<Pick<CHUser, 'user_id' | 'is_invited_to_speak' | 'is_speaker'>> | undefined,
  meId: number | string | null | undefined,
): boolean {
  if (meId == null || !users?.length) return false;
  const mine = users.find((user) => String(user.user_id) === String(meId));
  return !!mine?.is_invited_to_speak && !mine.is_speaker;
}

/**
 * The clubhouse.com room lets a listener press Unmute (which calls become_speaker) when invited
 * or when hand raising is off. Unknown hand-raise settings stay closed.
 */
export function listenerCanSpeak(
  channel: Pick<CHChannelDetail, 'is_handraise_enabled' | 'handraise_permission'> & { users: InviteUser[] },
  meId: number | string | null | undefined,
): boolean {
  if (meId == null) return false;
  if (pendingSpeakerInvite(channel.users, meId)) return true;
  return channel.is_handraise_enabled === false || channel.handraise_permission === 0;
}
