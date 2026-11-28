/** Which local Agora tracks to publish. Mic stays on the SDK capture path. */

export function agoraPublishTracks<T>(mic: T | null, extras: T | null): T[] {
  const tracks: T[] = [];
  if (mic) tracks.push(mic);
  if (extras) tracks.push(extras);
  return tracks;
}

export type ExtrasCaptureMode = 'agora-mic' | 'custom-dest' | 'none';

/** Sentinel device id when extras are soundboard-only (no external/system device). */
export const PADS_EXTRAS_DEVICE_ID = '__pads__';

/**
 * Decide how to capture the extras (non-mic) Agora track.
 * Pads without an external device use 'custom-dest' for speakers with pads loaded (G-19).
 */
export function extrasCaptureModeFor(input: {
  deviceId: string | null | undefined;
  systemId: string;
  padsLoaded: boolean;
  isSpeaker: boolean;
}): ExtrasCaptureMode {
  if (input.deviceId) {
    if (input.deviceId === input.systemId) return 'custom-dest';
    return 'agora-mic';
  }
  if (input.isSpeaker && input.padsLoaded) return 'custom-dest';
  return 'none';
}

/**
 * Whether the published voice should be the raw SDK mic or a processed custom track (G-20).
 * When custom tracks do not send (G-21 false), always stay on the raw mic.
 */
export function voicePublishPlan(input: {
  effect: string;
  musicMode: boolean;
  customTrackSends: boolean;
}): 'raw-mic' | 'processed-custom' {
  void input.musicMode;
  if (!input.customTrackSends) return 'raw-mic';
  if (!input.effect || input.effect === 'none') return 'raw-mic';
  return 'processed-custom';
}

export type AgoraCaptureProfile = {
  encoderConfig: 'speech_standard' | 'music_standard' | 'high_quality_stereo';
  AEC: boolean;
  ANS: boolean;
  AGC: boolean;
};

/** Voice track: music mode must drop AEC/ANS/AGC or Agora still sounds like a phone call. */
export function agoraMicProfile(isMusicMode: boolean): AgoraCaptureProfile {
  if (isMusicMode) {
    return { encoderConfig: 'high_quality_stereo', AEC: false, ANS: false, AGC: false };
  }
  return { encoderConfig: 'speech_standard', AEC: true, ANS: true, AGC: true };
}

/** VB-Cable extras never use voice processing. Stereo encoder only in music mode. */
export function agoraExtrasProfile(isMusicMode: boolean): AgoraCaptureProfile {
  return {
    encoderConfig: isMusicMode ? 'high_quality_stereo' : 'music_standard',
    AEC: false,
    ANS: false,
    AGC: false,
  };
}

/** First join may unmute so the new track is live. Music-mode republish must keep the user's mute. */
export function keepMicMuteOnRepublish(alreadyLive: boolean, userMuted: boolean): boolean {
  return alreadyLive && userMuted;
}

export function extrasNeedRepublish(input: {
  haveTrack: boolean;
  deviceId: string;
  publishedDeviceId: string;
  musicMode: boolean;
  publishedMusicMode: boolean;
}): boolean {
  if (!input.haveTrack) return true;
  if (input.deviceId !== input.publishedDeviceId) return true;
  return input.musicMode !== input.publishedMusicMode;
}
