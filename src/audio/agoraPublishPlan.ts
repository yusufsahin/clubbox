/** Which local Agora tracks to publish. Mic stays on the SDK capture path. */

export function agoraPublishTracks<T>(mic: T | null, ...extras: Array<T | null>): T[] {
  return [mic, ...extras].filter((track): track is T => !!track);
}

export type ExtrasCaptureMode = 'agora-mic' | 'custom-dest' | 'none';

/** How long the pads track stays published after the last sound ended. */
export const PADS_IDLE_MS = 60_000;
/** Longest a pad waits for its track before playing anyway. */
export const PAD_PUBLISH_WAIT_MS = 1500;

/** The pads track is independent of any external device. */
export function padsTrackAllowed(input: { isSpeaker: boolean; padsLoaded: boolean }): boolean {
  return input.isSpeaker && input.padsLoaded;
}

export type SendLevel = { volume: number; muted: boolean };

/** SDK volume (0–100) and mute for a linear send gain. */
export function sendLevelFor(gain: number): SendLevel {
  const volume = Math.max(0, Math.min(100, Math.round(gain * 100)));
  return { volume, muted: volume <= 0 };
}

/** Only the SDK calls needed to move from `prev` to `next`. */
export function sendLevelChanges(prev: SendLevel | null, next: SendLevel): Partial<SendLevel> {
  const changes: Partial<SendLevel> = {};
  if (!prev || prev.volume !== next.volume) changes.volume = next.volume;
  if ((prev?.muted ?? false) !== next.muted) changes.muted = next.muted;
  return changes;
}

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
 * null (not measured) tries the processed track so it can be measured.
 */
export function voicePublishPlan(input: {
  effect: string;
  musicMode: boolean;
  customTrackSends: boolean | null;
}): 'raw-mic' | 'processed-custom' {
  void input.musicMode;
  if (input.customTrackSends === false) return 'raw-mic';
  if (!input.effect || input.effect === 'none') return 'raw-mic';
  return 'processed-custom';
}

export const VOICE_PROBE_SAMPLE_MS = 500;
/** SDK getVolumeLevel is (dBFS + 100) / 100; Agora calls > 0.6 speaking. */
export const VOICE_PROBE_SPEAKING_LEVEL = 0.6;
/** 4 s of speech without a send signal. SDK bitrate lags about 2 s. */
export const VOICE_PROBE_MAX_SAMPLES = 8;

export type VoiceProbe = { misses: number; verdict: boolean | null };

/** Judge one sample of the processed track. Only unmuted speech counts. */
export function stepVoiceProbe(probe: VoiceProbe, sample: {
  muted: boolean;
  micLevel: number;
  processedLevel: number;
  sendBitrate: number;
  sendVolumeLevel: number;
}): VoiceProbe {
  if (probe.verdict !== null || sample.muted || sample.micLevel <= VOICE_PROBE_SPEAKING_LEVEL) return probe;
  if (sample.sendBitrate > 0 && sample.sendVolumeLevel > 0 && sample.processedLevel > 0) {
    return { misses: probe.misses, verdict: true };
  }
  const misses = probe.misses + 1;
  return { misses, verdict: misses >= VOICE_PROBE_MAX_SAMPLES ? false : null };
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
