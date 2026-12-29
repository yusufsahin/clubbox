/** Music & external audio setup (clubbox-app 2.2–2.4.1 wizard). */

import { extrasCaptureModeFor, type ExtrasCaptureMode } from './agoraPublishPlan';
import { externalInputConstraints, SYSTEM_AUDIO_DEVICE_ID } from './externalConstraints';
import { resolveDeviceAlias, systemAudioCaptureAllowed } from './externalDuck';

export type AudioSetupKind = 'clubbox-mix' | 'mixer-as-mic';

export type AudioDeviceOption = { id: string; label: string; groupId?: string };

export type AudioSetupDevices = { inputs: AudioDeviceOption[]; outputs: AudioDeviceOption[] };

export type AudioSetupDraft = {
  kind: AudioSetupKind;
  micId: string;
  externalId: string;
  speakerId: string;
  /** Setup 2: send the mixer without voice processing. */
  musicMode: boolean;
};

export type AudioSetupBlock =
  | 'same-cable-mic-external'
  | 'speakers-on-cable'
  | 'system-audio-echo'
  | 'mixer-needs-external-off'
  | 'clubbox-mix-needs-external';

export type CableCheckId = 'cable-found' | 'signal' | 'format' | 'loop-guard' | 'send-path';

export type CableCheckStep = {
  id: CableCheckId;
  ok: boolean;
  warn: boolean;
  /** Cannot be tested yet. */
  pending?: boolean;
};

const NO_DEVICES: AudioSetupDevices = { inputs: [], outputs: [] };

export function looksLikeVirtualCable(label: string): boolean {
  return /vb-?audio|cable output|cable input|voicemeeter|blackhole|loopback/i.test(label);
}

export function defaultAudioSetupDraft(input: {
  micId?: string;
  externalId?: string;
  speakerId?: string;
  musicMode?: boolean;
}): AudioSetupDraft {
  return {
    kind: 'clubbox-mix',
    micId: input.micId ?? '',
    externalId: input.externalId ?? '',
    speakerId: input.speakerId ?? '',
    musicMode: input.musicMode ?? true,
  };
}

const isAlias = (id: string) => !id || id === 'default' || id === 'communications';

const asDevices = (list: AudioDeviceOption[]) =>
  list.map((device) => ({ deviceId: device.id, label: device.label, groupId: device.groupId }));

function resolve(id: string, list: AudioDeviceOption[]): string {
  return resolveDeviceAlias(id, asDevices(list));
}

function findDevice(id: string, list: AudioDeviceOption[]): AudioDeviceOption | undefined {
  const real = resolve(id, list) || id || 'default';
  return list.find((device) => device.id === real);
}

/** Identity shared by both ends of one virtual cable, or '' for other devices. */
function cableKey(label: string): string {
  const text = label.toLowerCase().replace(/^(default|communications)\s+-\s+/, '').trim();
  const driver = /\(([^()]*(?:\([^()]*\))?[^()]*)\)\s*$/.exec(text)?.[1]?.trim() ?? '';
  if (/voicemeeter/.test(text)) return 'voicemeeter';
  if (/vb-?audio/.test(driver)) return driver;
  const named = /cable(?:-([a-d]))?\s+(?:in|out)/.exec(text);
  if (named) return `vb-audio ${named[1] ? `cable ${named[1]}` : 'virtual cable'}`;
  if (/blackhole|loopback/.test(text)) return text;
  return '';
}

/**
 * 'loop' when playing into `output` comes back through `input`. 'shared' when two devices
 * without a known cable label sit on the same hardware, which may or may not loop.
 */
function loopRisk(inputId: string, outputId: string, devices: AudioSetupDevices): 'none' | 'shared' | 'loop' {
  if (!inputId || inputId === SYSTEM_AUDIO_DEVICE_ID) return 'none';
  const input = resolve(inputId, devices.inputs);
  const output = resolve(outputId, devices.outputs);
  if (input && input === output) return 'loop';
  const source = findDevice(inputId, devices.inputs);
  const sink = findDevice(outputId, devices.outputs);
  if (!source || !sink) return 'none';
  const sourceKey = cableKey(source.label);
  const sinkKey = cableKey(sink.label);
  // Windows can group a cable with unrelated hardware, so a known cable label wins.
  if (sourceKey || sinkKey) return sourceKey === sinkKey ? 'loop' : 'none';
  return source.groupId && source.groupId === sink.groupId ? 'shared' : 'none';
}

/** A risk the owner may accept; unlike a block it does not stop Apply. */
export function audioSetupWarning(draft: AudioSetupDraft, devices: AudioSetupDevices = NO_DEVICES): 'shared-device' | null {
  if (draft.kind !== 'clubbox-mix') return null;
  return loopRisk(draft.externalId, draft.speakerId, devices) === 'shared' ? 'shared-device' : null;
}

function sameInput(a: string, b: string, inputs: AudioDeviceOption[]): boolean {
  const left = resolve(a, inputs);
  const right = resolve(b, inputs);
  return !!left && left === right;
}

function systemAudioSafe(outputId: string, outputs: AudioDeviceOption[]): boolean {
  return systemAudioCaptureAllowed(outputId, resolve('default', outputs));
}

export function validateAudioSetup(draft: AudioSetupDraft, devices: AudioSetupDevices = NO_DEVICES): AudioSetupBlock | null {
  if (draft.kind === 'mixer-as-mic') {
    return draft.externalId ? 'mixer-needs-external-off' : null;
  }
  if (!draft.externalId) return 'clubbox-mix-needs-external';
  if (draft.externalId === SYSTEM_AUDIO_DEVICE_ID) {
    return systemAudioSafe(draft.speakerId, devices.outputs) ? null : 'system-audio-echo';
  }
  if (sameInput(draft.micId, draft.externalId, devices.inputs)) return 'same-cable-mic-external';
  if (loopRisk(draft.externalId, draft.speakerId, devices) === 'loop') return 'speakers-on-cable';
  return null;
}

/** Legacy wrapper — device-only decision (no pad fallback). Prefer extrasCaptureModeFor. */
export function extrasCaptureMode(deviceId: string | null | undefined, systemId: string): ExtrasCaptureMode {
  return extrasCaptureModeFor({
    deviceId,
    systemId,
    padsLoaded: false,
    isSpeaker: false,
  });
}

/** The input the cable check listens to. */
export function cableCheckDeviceId(draft: AudioSetupDraft): string {
  return draft.kind === 'mixer-as-mic' ? draft.micId : draft.externalId;
}

export function planCableCheck(input: {
  devices: AudioDeviceOption[];
  lists?: AudioSetupDevices;
  draft: AudioSetupDraft;
  signalHeard?: boolean;
  channelCount?: number;
  sampleRate?: number;
  inRoom?: boolean;
  sendBitrate?: number;
}): CableCheckStep[] {
  const cables = input.devices.filter((device) => !isAlias(device.id) && looksLikeVirtualCable(device.label));
  const cableFound = cables.length > 0;
  const duplicate = cables.length > 2;
  const lists = input.lists ?? NO_DEVICES;
  const { draft } = input;
  const source = cableCheckDeviceId(draft);
  const speakerKnown = !isAlias(draft.speakerId) || !!resolve(draft.speakerId, lists.outputs);
  const risk = loopRisk(source || 'default', draft.speakerId, lists);
  const loopFree = source === SYSTEM_AUDIO_DEVICE_ID
    ? systemAudioSafe(draft.speakerId, lists.outputs)
    : speakerKnown && risk !== 'loop';
  const formatOk = (input.channelCount ?? 0) >= 2 && (input.sampleRate ?? 0) >= 44100;
  const signal = input.signalHeard === true;
  return [
    { id: 'cable-found', ok: cableFound, warn: duplicate },
    { id: 'signal', ok: signal, warn: false },
    { id: 'format', ok: formatOk, warn: false },
    { id: 'loop-guard', ok: loopFree, warn: loopFree && risk === 'shared' },
    input.inRoom
      ? { id: 'send-path', ok: (input.sendBitrate ?? 0) > 0, warn: false }
      : { id: 'send-path', ok: false, warn: false, pending: true },
  ];
}

export const CABLE_PROBE_MS = 3000;
const CABLE_SIGNAL_MIN = 0.01;

export type CableProbeResult = { signalHeard: boolean; channelCount?: number; sampleRate?: number };

export type CableProbeDeps = {
  /** Capture track of this device when it is already open. */
  liveTrack: (deviceId: string) => MediaStreamTrack | null;
  open: (constraints: MediaTrackConstraints) => Promise<MediaStream>;
  measure: (track: MediaStreamTrack, ms: number) => Promise<number>;
};

/** Listen to a device briefly. A device that is already live is not opened twice. */
export async function probeCable(deviceId: string, deps: CableProbeDeps): Promise<CableProbeResult> {
  let opened: MediaStream | null = null;
  try {
    let track = deps.liveTrack(deviceId);
    if (!track) {
      if (deviceId === SYSTEM_AUDIO_DEVICE_ID) return { signalHeard: false };
      opened = await deps.open(externalInputConstraints(deviceId));
      track = opened.getAudioTracks()[0] ?? null;
    }
    if (!track) return { signalHeard: false };
    const { channelCount, sampleRate } = track.getSettings();
    const level = await deps.measure(track, CABLE_PROBE_MS);
    return { signalHeard: level >= CABLE_SIGNAL_MIN, channelCount, sampleRate };
  } catch (err) {
    console.warn('[Clubbox] cable check failed:', err instanceof Error ? err.message : err);
    return { signalHeard: false };
  } finally {
    opened?.getTracks().forEach((track) => track.stop());
  }
}
