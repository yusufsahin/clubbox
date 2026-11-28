/**
 * Pure plans for Agora mic / playback device hot-swap (24.4).
 * New devices never auto-switch; only the active mic unplug falls back to default.
 */

export type AgoraDeviceState = 'ACTIVE' | 'INACTIVE' | string;

export type AgoraDeviceInfo = {
  deviceId: string;
  label?: string;
};

export type AgoraDeviceEvent = {
  state: AgoraDeviceState;
  device: AgoraDeviceInfo;
};

export type MicHotSwapPlan =
  | { action: 'none' }
  | { action: 'switch-default'; reason: 'active-unplugged' }
  | { action: 'ignore-new-device' };

export type PlaybackHotSwapPlan =
  | { action: 'none' }
  | { action: 'fallback-default'; reason: 'chosen-gone' };

/** When the published mic disappears, switch to the OS default; newly plugged mics stay ignored. */
export function planMicrophoneChange(
  event: AgoraDeviceEvent,
  activeDeviceId: string | null | undefined,
): MicHotSwapPlan {
  const id = event.device?.deviceId;
  if (!id) return { action: 'none' };
  if (event.state === 'ACTIVE') return { action: 'ignore-new-device' };
  if (event.state === 'INACTIVE' && activeDeviceId && id === activeDeviceId) {
    return { action: 'switch-default', reason: 'active-unplugged' };
  }
  return { action: 'none' };
}

/** When the chosen output disappears, fall back to the OS default sink. */
export function planPlaybackChange(
  event: AgoraDeviceEvent,
  chosenOutputId: string | null | undefined,
): PlaybackHotSwapPlan {
  const id = event.device?.deviceId;
  if (!id) return { action: 'none' };
  if (event.state === 'INACTIVE' && chosenOutputId && id === chosenOutputId && chosenOutputId !== 'default') {
    return { action: 'fallback-default', reason: 'chosen-gone' };
  }
  return { action: 'none' };
}
