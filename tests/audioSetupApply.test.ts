import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { agoraVoice } from '../src/audio/agoraVoice.ts';
import { audioEngine } from '../src/audio/audioEngine.ts';
import { defaultAudioSetupDraft, type AudioSetupDraft } from '../src/audio/audioSetupWizard.ts';
import { SYSTEM_AUDIO_DEVICE_ID } from '../src/audio/externalConstraints.ts';
import { t } from '../src/i18n/index.ts';
import { audioHarness, joinAsSpeaker } from './support/audioHarness.ts';
import { audioWorld, internals } from './support/fakeAudio.ts';

const h = audioHarness();

async function openWizard(draft: Partial<AudioSetupDraft>) {
  audioWorld.devices = [
    { kind: 'audioinput', deviceId: 'default', label: 'Default - USB Mic', groupId: 'usb' },
    { kind: 'audioinput', deviceId: 'mic-1', label: 'USB Mic', groupId: 'usb' },
    { kind: 'audioinput', deviceId: 'mic-2', label: 'Desk Mic', groupId: 'desk' },
    { kind: 'audioinput', deviceId: 'cable-out', label: 'CABLE Output (VB-Audio Virtual Cable)', groupId: 'vb' },
    { kind: 'audiooutput', deviceId: 'default', label: 'Default - Speakers', groupId: 'sp' },
    { kind: 'audiooutput', deviceId: 'speakers', label: 'Speakers', groupId: 'sp' },
    { kind: 'audiooutput', deviceId: 'phones', label: 'Headphones', groupId: 'hp' },
    { kind: 'audiooutput', deviceId: 'cable-in', label: 'CABLE Input (VB-Audio Virtual Cable)', groupId: 'vb' },
  ];
  await h.ui.app.openAudioSetup();
  h.ui.app.audioSetupDraft = { ...defaultAudioSetupDraft({ micId: 'mic-1', externalId: 'cable-out', speakerId: 'phones' }), ...draft };
  return h.ui.app;
}

test('apply blocks speakers on the cable', async () => {
  const app = await openWizard({ speakerId: 'cable-in' });
  await app.applyAudioSetup();
  assert.equal(app.audioSetupBlock, t('audioSetupBlockSpeakers'));
  assert.equal(app.audioSetupOpen, true);
});

test('apply skips setDevice when the mic is unchanged', async () => {
  audioEngine.setInputDeviceId('mic-1');
  await joinAsSpeaker();
  const app = await openWizard({});
  await app.applyAudioSetup();
  assert.deepEqual(h.sdk.tracks[0].deviceCalls, []);
  assert.equal(app.audioSetupOpen, false);
  assert.ok(h.ui.messages().includes(t('audioSetupApplied')));
});

test('a failed mic switch keeps the wizard open and names the mic', async () => {
  audioEngine.setInputDeviceId('mic-1');
  h.ui.app.audioPrefs.inputDeviceId = 'mic-1';
  await joinAsSpeaker();
  h.sdk.failSetDevice = true;
  const app = await openWizard({ micId: 'mic-2' });
  await app.applyAudioSetup();
  assert.equal(app.audioSetupOpen, true);
  assert.match(app.audioSetupBlock ?? '', /Desk Mic/);
  assert.equal(app.audioPrefs.inputDeviceId, 'mic-1');
  assert.equal(audioEngine.getInputDeviceId(), 'mic-1');
  assert.ok(!h.ui.messages().includes(t('audioSetupApplied')));
});

for (const inRoom of [true, false]) {
  test(`a failed external device keeps the wizard open (in room: ${inRoom})`, async () => {
    if (inRoom) await joinAsSpeaker();
    h.sdk.failCreate = (config) => config.microphoneId === 'cable-out';
    audioWorld.failUserMedia = true;
    const app = await openWizard({});
    await app.applyAudioSetup();
    assert.equal(app.audioSetupOpen, true);
    assert.match(app.audioSetupBlock ?? '', /CABLE Output/);
    assert.equal(app.audioPrefs.externalDeviceId, '');
    assert.equal(audioEngine.getExternalDeviceId(), '');
    assert.ok(!h.ui.messages().includes(t('audioSetupApplied')));
  });
}

test('setup 2 turns music mode on through the music mode chain', async () => {
  await joinAsSpeaker();
  const app = await openWizard({ kind: 'mixer-as-mic', externalId: '' });
  const queued: boolean[] = [];
  const queue = app.queueMusicMode.bind(app);
  app.queueMusicMode = (enabled: boolean) => { queued.push(enabled); queue(enabled); };
  await app.applyAudioSetup();
  assert.deepEqual(queued, [true]);
  assert.equal(h.sdk.live()[0].config.AEC, false);
});

test('setup 1 routes the offered music mode through the chain', async () => {
  internals(globalThis).window.confirm = () => true;
  const app = await openWizard({});
  const queued: boolean[] = [];
  const queue = app.queueMusicMode.bind(app);
  app.queueMusicMode = (enabled: boolean) => { queued.push(enabled); queue(enabled); };
  await app.applyAudioSetup();
  assert.deepEqual(queued, [true]);
  assert.equal(audioEngine.getIsMusicMode(), true);
});

test('a failed music mode switch keeps the wizard open', async () => {
  await joinAsSpeaker();
  h.sdk.failCreate = (config) => config.AEC === false;
  const app = await openWizard({ kind: 'mixer-as-mic', externalId: '' });
  await app.applyAudioSetup();
  assert.equal(app.audioSetupOpen, true);
  assert.ok(app.audioSetupBlock);
});

test('the wizard offers and applies system audio', async () => {
  internals(globalThis).window.electronAPI = { platform: 'win32' };
  const app = await openWizard({ externalId: SYSTEM_AUDIO_DEVICE_ID });
  assert.equal(app.audioSetupSystemAudio, true);
  await app.applyAudioSetup();
  assert.equal(audioEngine.getExternalDeviceId(), SYSTEM_AUDIO_DEVICE_ID);
});

test('the cable check measures the draft device', async () => {
  const app = await openWizard({});
  mock.method(audioEngine, 'measureTrackLevel', async () => 0.4);
  await app.runVbCableCheck();
  assert.deepEqual((audioWorld.userMedia[0].audio as MediaTrackConstraints).deviceId, { exact: 'cable-out' });
  assert.equal(audioWorld.opened[0].readyState, 'ended');
  const byId = Object.fromEntries(app.audioSetupChecks.map((s) => [s.id, s]));
  assert.equal(byId.signal.ok, true);
  assert.equal(byId.format.ok, true);
  assert.equal(byId['send-path'].pending, true);
});

test('the cable check reads a live cable track in a room', async () => {
  audioEngine.setExternalDeviceId('cable-out');
  await joinAsSpeaker();
  const cable = h.sdk.tracks[1];
  cable.stats = { sendBitrate: 48000, sendVolumeLevel: 5000 };
  assert.equal(agoraVoice.getExternalCaptureTrack('cable-out'), cable.origin);
  const app = await openWizard({});
  mock.method(audioEngine, 'measureTrackLevel', async () => 0.4);
  await app.runVbCableCheck();
  assert.equal(audioWorld.userMedia.length, 0);
  assert.deepEqual(app.audioSetupChecks.filter((s) => !s.ok), []);
});

test('measureTrackLevel reports the peak over the window', async () => {
  audioWorld.meterByte = 100;
  await audioEngine.startExternal('cable-out');
  const level = await audioEngine.measureTrackLevel(audioEngine.getExternalMediaTrack()!, 120);
  assert.ok(level > 0.3);
});

test('changing a device drops the results of the previous check', async () => {
  const app = await openWizard({});
  app.bindEvents();
  mock.method(audioEngine, 'measureTrackLevel', async () => 0.4);
  await app.runVbCableCheck();
  assert.ok(app.audioSetupChecks.length);
  h.ui.fire('change', { target: h.ui.control({ action: 'audio-setup-speakers', value: 'cable-in' }) });
  assert.deepEqual(app.audioSetupChecks, []);

  mock.method(audioEngine, 'measureTrackLevel', async () => {
    h.ui.fire('change', { target: h.ui.control({ action: 'audio-setup-external', value: 'mic-2' }) });
    return 0.4;
  });
  await app.runVbCableCheck();
  assert.deepEqual(app.audioSetupChecks, []);
  assert.equal(app.audioSetupChecking, false);
});

test('a shared audio interface warns and can still be applied', async () => {
  const app = await openWizard({ externalId: 'line-in', speakerId: 'line-out' });
  app.audioSetupInputs = [...app.audioSetupInputs, { id: 'line-in', label: 'Line In', groupId: 'if' }];
  app.audioSetupOutputs = [...app.audioSetupOutputs, { id: 'line-out', label: 'Line Out', groupId: 'if' }];
  assert.equal(app.audioSetupWarningMessage(), t('audioSetupWarnSharedDevice'));
  await app.applyAudioSetup();
  assert.equal(app.audioSetupOpen, false);
  assert.equal(audioEngine.getExternalDeviceId(), 'line-in');
});
