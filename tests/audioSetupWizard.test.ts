import assert from 'node:assert/strict';
import test from 'node:test';
import {
  audioSetupWarning,
  defaultAudioSetupDraft,
  extrasCaptureMode,
  probeCable,
  looksLikeVirtualCable,
  planCableCheck,
  validateAudioSetup,
} from '../src/audio/audioSetupWizard.ts';
import { externalInputConstraints, SYSTEM_AUDIO_DEVICE_ID } from '../src/audio/externalConstraints.ts';
import { t } from '../src/i18n/index.ts';
import { audioSetupWizard } from '../src/ui/components/audioSetupWizard.ts';
import { markup } from '../src/ui/html.ts';

test('Setup 1 Clubbox mix needs a distinct external cable', () => {
  const draft = defaultAudioSetupDraft({
    micId: 'mic-1',
    externalId: 'cable-out',
    speakerId: 'headphones',
  });
  assert.equal(validateAudioSetup(draft), null);
  assert.equal(validateAudioSetup({ ...draft, externalId: '' }), 'clubbox-mix-needs-external');
  assert.equal(validateAudioSetup({ ...draft, micId: 'cable-out' }), 'same-cable-mic-external');
  assert.equal(validateAudioSetup({ ...draft, speakerId: 'cable-out' }), 'speakers-on-cable');
});

test('Setup 2 mixer-as-mic keeps External off', () => {
  const draft = defaultAudioSetupDraft({ micId: 'voicemeeter', speakerId: 'aux' });
  draft.kind = 'mixer-as-mic';
  assert.equal(validateAudioSetup(draft), null);
  assert.equal(validateAudioSetup({ ...draft, externalId: 'cable-out' }), 'mixer-needs-external-off');
});

test('VB-Cable labels are recognized', () => {
  assert.equal(looksLikeVirtualCable('CABLE Output (VB-Audio Virtual Cable)'), true);
  assert.equal(looksLikeVirtualCable('Speakers (2- VB-Audio Virtual Cable)'), true);
  assert.equal(looksLikeVirtualCable('Realtek Microphone'), false);
});

test('VB-Cable extras use Agora microphone capture, not a silent custom dest', () => {
  assert.equal(extrasCaptureMode('cable-out', '__system_audio__'), 'agora-mic');
  assert.equal(extrasCaptureMode('__system_audio__', '__system_audio__'), 'custom-dest');
  assert.equal(extrasCaptureMode('', '__system_audio__'), 'none');
});

test('cable check reports found / loop / send path', () => {
  const devices = [
    { id: 'mic-1', label: 'USB Mic' },
    { id: 'cable-out', label: 'CABLE Output (VB-Audio Virtual Cable)' },
    { id: 'headphones', label: 'Headphones' },
  ];
  const draft = defaultAudioSetupDraft({
    micId: 'mic-1',
    externalId: 'cable-out',
    speakerId: 'headphones',
  });
  const steps = planCableCheck({
    devices,
    draft,
    signalHeard: true,
    channelCount: 2,
    sampleRate: 48000,
    inRoom: true,
    sendBitrate: 48000,
  });
  assert.deepEqual(
    steps.map((step) => `${step.id}:${step.ok}`),
    ['cable-found:true', 'signal:true', 'format:true', 'loop-guard:true', 'send-path:true'],
  );
});

// --- 32.5 ---

const inputs = [
  { id: 'default', label: 'Default - USB Mic', groupId: 'usb' },
  { id: 'mic-1', label: 'USB Mic', groupId: 'usb' },
  { id: 'cable-out', label: 'CABLE Output (VB-Audio Virtual Cable)', groupId: 'vb' },
];
const outputs = [
  { id: 'default', label: 'Default - Headphones', groupId: 'hp' },
  { id: 'headphones', label: 'Headphones', groupId: 'hp' },
  { id: 'cable-in', label: 'CABLE Input (VB-Audio Virtual Cable)', groupId: 'vb' },
];
const devices = { inputs, outputs };
const mix = (micId: string, externalId: string, speakerId: string) => defaultAudioSetupDraft({ micId, externalId, speakerId });
const step = (steps: ReturnType<typeof planCableCheck>, id: string) => steps.find((s) => s.id === id)!;

test('32.5 CABLE Input and CABLE Output are one cable', () => {
  assert.equal(validateAudioSetup(mix('mic-1', 'cable-out', 'cable-in'), devices), 'speakers-on-cable');
  assert.equal(validateAudioSetup(mix('mic-1', 'cable-out', 'headphones'), devices), null);
});

test('32.5 cable labels match even when Windows reports unrelated group ids', () => {
  const real = {
    inputs: [{ id: 'out', label: 'CABLE Output (3- VB-Audio Virtual Cable)', groupId: 'fc' }],
    outputs: [
      { id: 'realtek', label: 'Speakers (Realtek(R) Audio)', groupId: 'fc' },
      { id: 'in', label: 'Speakers (3- VB-Audio Virtual Cable)', groupId: '89' },
      { id: 'in16', label: 'CABLE In 16 Ch (3- VB-Audio Virtual Cable)', groupId: '79' },
      { id: 'other', label: 'CABLE-A Input (VB-Audio Cable A)', groupId: 'fc' },
    ],
  };
  assert.equal(validateAudioSetup(mix('', 'out', 'in'), real), 'speakers-on-cable');
  assert.equal(validateAudioSetup(mix('', 'out', 'in16'), real), 'speakers-on-cable');
  assert.equal(validateAudioSetup(mix('', 'out', 'realtek'), real), null);
  assert.equal(validateAudioSetup(mix('', 'out', 'other'), real), null);
});

test('a shared group id without a known cable label only warns', () => {
  const other = {
    inputs: [{ id: 'i', label: 'Line In (USB Interface)', groupId: 'g' }],
    outputs: [
      { id: 'default', label: 'Default - Line Out (USB Interface)', groupId: 'g' },
      { id: 'o', label: 'Line Out (USB Interface)', groupId: 'g' },
      { id: 'x', label: 'Headphones', groupId: 'h' },
    ],
  };
  for (const speaker of ['o', '']) {
    const draft = mix('m', 'i', speaker);
    assert.equal(validateAudioSetup(draft, other), null);
    assert.equal(audioSetupWarning(draft, other), 'shared-device');
    const guard = step(planCableCheck({ devices: [], lists: other, draft }), 'loop-guard');
    assert.equal(guard.ok, true);
    assert.equal(guard.warn, true);
  }
  assert.equal(audioSetupWarning(mix('m', 'i', 'x'), other), null);
  assert.equal(audioSetupWarning(mix('mic-1', 'cable-out', 'cable-in'), devices), null);
  assert.equal(audioSetupWarning({ ...mix('i', 'i', 'o'), kind: 'mixer-as-mic' }, other), null);
});

test('32.5 the system default resolves before matching', () => {
  const cableDefault = { inputs, outputs: [{ id: 'default', label: 'Default - CABLE Input (VB-Audio Virtual Cable)', groupId: 'vb' }, ...outputs.slice(1)] };
  assert.equal(validateAudioSetup(mix('mic-1', 'cable-out', ''), cableDefault), 'speakers-on-cable');
  assert.equal(validateAudioSetup(mix('', 'mic-1', 'headphones'), devices), 'same-cable-mic-external');
  assert.equal(validateAudioSetup(mix('cable-out', 'default', 'default'), devices), null);
  assert.equal(validateAudioSetup(mix('mic-1', 'default', 'default')), null);
  const steps = planCableCheck({ devices: [...inputs, ...outputs], lists: devices, draft: mix('', 'cable-out', '') });
  assert.equal(step(steps, 'loop-guard').ok, true);
});

test('32.5 system audio in the wizard follows the echo guard', () => {
  assert.equal(validateAudioSetup(mix('mic-1', SYSTEM_AUDIO_DEVICE_ID, 'headphones'), devices), 'system-audio-echo');
  assert.equal(validateAudioSetup(mix('mic-1', SYSTEM_AUDIO_DEVICE_ID, 'cable-in'), devices), null);
});

test('32.5 the send path needs bitrate and waits outside a room', () => {
  const base = { devices: inputs, lists: devices, draft: mix('mic-1', 'cable-out', 'headphones') };
  assert.equal(step(planCableCheck({ ...base, inRoom: true, sendBitrate: 0 }), 'send-path').ok, false);
  const outside = step(planCableCheck({ ...base, inRoom: false }), 'send-path');
  assert.equal(outside.ok, false);
  assert.equal(outside.pending, true);
});

test('32.5 the probe opens the draft device, measures for 3 s and closes it', async () => {
  let stopped = false;
  let asked: MediaTrackConstraints | null = null;
  let measured = 0;
  const track = { stop: () => { stopped = true; }, getSettings: () => ({ channelCount: 1, sampleRate: 44100 }) };
  const result = await probeCable('cable-out', {
    liveTrack: () => null,
    open: async (c) => { asked = c; return { getTracks: () => [track], getAudioTracks: () => [track] } as unknown as MediaStream; },
    measure: async (_t, ms) => { measured = ms; return 0.3; },
  });
  assert.deepEqual(asked, externalInputConstraints('cable-out'));
  assert.equal(measured, 3000);
  assert.equal(stopped, true);
  assert.deepEqual(result, { signalHeard: true, channelCount: 1, sampleRate: 44100 });
});

test('32.5 the probe reuses a live device and leaves it open', async () => {
  let stopped = false;
  const track = { stop: () => { stopped = true; }, getSettings: () => ({ channelCount: 2, sampleRate: 48000 }) } as unknown as MediaStreamTrack;
  const result = await probeCable('cable-out', {
    liveTrack: () => track,
    open: async () => { throw new Error('must not open'); },
    measure: async () => 0,
  });
  assert.equal(stopped, false);
  assert.equal(result.signalHeard, false);
  assert.equal(result.channelCount, 2);
});

test('32.5 the wizard shows system audio, the music option and honest check text', () => {
  const state = { inputs, outputs, block: null, checks: [], checking: false, systemAudio: true };
  const draft = mix('mic-1', SYSTEM_AUDIO_DEVICE_ID, 'cable-in');
  const view = markup(audioSetupWizard({ ...state, draft, checks: planCableCheck({ devices: inputs, draft, inRoom: false }) }));
  assert.match(view, new RegExp(`value="${SYSTEM_AUDIO_DEVICE_ID}" selected`));
  assert.match(view, /will be tested in a room/i);
  assert.match(t('cableCheckSignal'), /play music into the cable/i);
  assert.doesNotMatch(t('cableCheckSignal'), /tone/i);
  const mixer = markup(audioSetupWizard({ ...state, draft: { ...draft, kind: 'mixer-as-mic', externalId: '' } }));
  assert.match(mixer, /data-action="audio-setup-music"[^>]*checked/);
});
