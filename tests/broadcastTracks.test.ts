import assert from 'node:assert/strict';
import test, { afterEach, beforeEach, mock } from 'node:test';
import { clubhouseClient } from '../src/api/client.ts';
import { playPad, watchSystemAudio } from '../src/app/studioCtl.ts';
import { agoraVoice } from '../src/audio/agoraVoice.ts';
import { audioEngine } from '../src/audio/audioEngine.ts';
import { SYSTEM_AUDIO_DEVICE_ID } from '../src/audio/externalConstraints.ts';
import { resolveDefaultOutputId, systemAudioAllowedFor } from '../src/audio/externalDuck.ts';
import { t } from '../src/i18n/index.ts';
import { fakeApp } from './support/fakeApp.ts';
import {
  FakeAgora, audioWorld, installFakeAudio, internals, reaches, resetAudioWorld, runFrame,
  type FakeAgoraTrack, type FakeNode,
} from './support/fakeAudio.ts';

let sdk: FakeAgora;
let ui: ReturnType<typeof fakeApp>;

const settle = () => new Promise((resolve) => setTimeout(resolve, 15));
const engine = internals(audioEngine);
const voice = internals(agoraVoice);

async function joinAsSpeaker(external = '') {
  audioEngine.setExternalDeviceId(external);
  audioEngine.setMuted(false);
  await agoraVoice.join('abc123', 'tok', 42, { isSpeaker: true, isMusicMode: false, keepMute: true });
  return sdk.tracks[0];
}

const externalTrack = () => voice.externalTrack as FakeAgoraTrack | null;
const padsTrack = () => voice.padsTrack as FakeAgoraTrack | null;
const endSounds = () => { for (const source of audioWorld.sources) source.finish(); };

beforeEach(() => {
  resetAudioWorld();
  ui = fakeApp();
  installFakeAudio();
  mock.method(console, 'log', () => {});
  mock.method(console, 'warn', () => {});
  const config = { ...clubhouseClient.getConfig(), useSandbox: false, agoraAppId: 'a'.repeat(32) };
  mock.method(clubhouseClient, 'getConfig', () => config);
  sdk = new FakeAgora();
  Object.assign(agoraVoice, { sdkPromise: Promise.resolve(sdk.sdk), client: null, customTrackSends: null });
  audioEngine.setExternalVolume(0.8);
  audioEngine.setExternalMuted(false);
  audioEngine.setExternalDuckEnabled(true);
});

afterEach(async () => {
  mock.timers.reset();
  audioEngine.stopAllSounds();
  await agoraVoice.leave();
  audioEngine.releaseExternal();
  audioEngine.setExternalDeviceId('');
  audioEngine.setOutputDevice('');
  audioEngine.restoreAppliedVoiceEffect('none');
  await audioEngine.setMusicMode(false);
  mock.restoreAll();
});

// --- 32.2 ---

test('32.2 pads get their own track while a cable is live', async () => {
  const mic = await joinAsSpeaker('cable');
  await playPad(ui.app, 'fx-bell');
  const cable = externalTrack()!;
  const pads = padsTrack()!;
  assert.equal(cable.config.microphoneId, 'cable');
  assert.equal(pads.kind, 'custom');
  assert.deepEqual(sdk.live(), [mic, cable, pads]);
  const dest = pads.origin.dest!;
  assert.equal(reaches(engine.soundpadGain as FakeNode, dest), true);
  assert.equal(reaches(engine.externalSource as FakeNode, dest), false);
  assert.equal(reaches(engine.micSource as FakeNode, dest), false);
});

test('32.2 turning external audio off keeps the pads track', async () => {
  await joinAsSpeaker('cable');
  await playPad(ui.app, 'fx-bell');
  await ui.app.setExternalAudioDevice('');
  await settle();
  assert.equal(externalTrack(), null);
  assert.ok(sdk.published.has(padsTrack()!));
});

test('32.2 external volume, mute and ducking touch only the external track, once', async () => {
  const mic = await joinAsSpeaker('cable');
  await playPad(ui.app, 'fx-bell');
  const cable = externalTrack()!;
  const pads = padsTrack()!;
  assert.equal(cable.getMediaStreamTrack(), engine.externalStream.getAudioTracks()[0]);
  assert.equal(cable.output, engine.externalStream.getAudioTracks()[0]);

  audioEngine.setExternalVolume(0.5);
  assert.equal(cable.volume, 50);
  assert.equal(engine.externalGain.gain.value, 1);

  audioWorld.meterByte = 128;
  runFrame();
  await new Promise((resolve) => setTimeout(resolve, 100));
  runFrame();
  assert.ok(cable.volume < 50, 'ducking lowers the external track');
  assert.equal(engine.externalGain.gain.value, 1);

  ui.app.handleAction('toggle-music-mute', { dataset: {} } as HTMLElement);
  assert.equal(cable.muted, true);
  assert.equal(engine.externalGain.gain.value, 0);
  for (const other of [mic, pads]) {
    assert.equal(other.volume, 100);
    assert.equal(other.muted, false);
  }
});

test('32.2 unchanged levels are not resent every frame', async () => {
  await joinAsSpeaker('cable');
  const cable = externalTrack()!;
  runFrame();
  const volumes = cable.volumeCalls.length;
  const mutes = cable.muteCalls.length;
  for (let i = 0; i < 10; i += 1) runFrame();
  assert.equal(cable.volumeCalls.length, volumes);
  assert.equal(cable.muteCalls.length, mutes);
  audioEngine.setExternalMuted(true);
  for (let i = 0; i < 10; i += 1) runFrame();
  assert.deepEqual(cable.muteCalls.slice(mutes), [true]);
});

test('32.2 the 60 s pad timer starts only after every sound ended', async () => {
  await joinAsSpeaker();
  mock.timers.enable({ apis: ['setTimeout'] });
  await playPad(ui.app, 'fx-bell');
  const pads = padsTrack()!;
  mock.timers.tick(90_000);
  assert.equal(padsTrack(), pads);
  endSounds();
  mock.timers.tick(59_000);
  assert.equal(padsTrack(), pads);
  await playPad(ui.app, 'fx-bell');
  mock.timers.tick(30_000);
  assert.equal(padsTrack(), pads);
  audioEngine.stopAllSounds();
  mock.timers.tick(60_000);
  mock.timers.reset();
  await settle();
  assert.equal(padsTrack(), null);
  assert.equal(pads.closed, true);
});

test('32.2 the pad plays after its track is published', async () => {
  await joinAsSpeaker();
  let soundsAtPublish = -1;
  sdk.beforePublish = async () => {
    await settle();
    soundsAtPublish = audioWorld.sources.length;
  };
  await playPad(ui.app, 'fx-bell');
  assert.equal(soundsAtPublish, 0);
  assert.equal(audioWorld.sources.length, 1);
});

test('32.2 a slow publish delays the pad by at most 1.5 s', async () => {
  await joinAsSpeaker();
  let release = () => {};
  sdk.beforePublish = () => new Promise<void>((resolve) => { release = resolve; });
  mock.timers.enable({ apis: ['setTimeout'] });
  const playing = playPad(ui.app, 'fx-bell');
  await new Promise((resolve) => setImmediate(resolve));
  mock.timers.tick(1400);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(audioWorld.sources.length, 0);
  mock.timers.tick(100);
  await playing;
  assert.equal(audioWorld.sources.length, 1);
  mock.timers.reset();
  release();
  await settle();
});

test('32.2 a failed publish still plays locally', async () => {
  await joinAsSpeaker();
  sdk.failCustom = true;
  await playPad(ui.app, 'fx-bell');
  assert.equal(padsTrack(), null);
  assert.equal(audioWorld.sources.length, 1);
});

test('32.2 clicks, hotkeys and global shortcuts share the pad helper', async () => {
  await joinAsSpeaker();
  const played: string[] = [];
  mock.method(audioEngine, 'playSoundEffect', (id: string) => {
    played.push(`${id}:${padsTrack() ? 'published' : 'early'}`);
  });
  ui.app.setupHotkeys();
  ui.app.handleAction('play-sound', { dataset: { fxId: 'fx-bell' } } as unknown as HTMLElement);
  ui.fire('keydown', { key: '1', target: { tagName: 'BODY' } });
  ui.app.handleGlobalShortcut('pad2');
  await settle();
  assert.deepEqual(played.sort(), ['fx-airhorn:published', 'fx-applause:published', 'fx-bell:published']);
});

test('32.2 a playing pad survives a music-mode change', async () => {
  await joinAsSpeaker('cable');
  await playPad(ui.app, 'fx-bell');
  const pads = padsTrack()!;
  await ui.app.applyMusicMode();
  assert.equal(padsTrack(), pads);
  assert.ok(sdk.published.has(pads));
  assert.equal(externalTrack()!.config.encoderConfig, 'high_quality_stereo');
});

test('32.2 send stats are separate and read track.muted', async () => {
  await joinAsSpeaker('cable');
  await playPad(ui.app, 'fx-bell');
  audioEngine.setExternalMuted(true);
  assert.equal(externalTrack()!.getMediaStreamTrack().enabled, true);
  assert.deepEqual(
    agoraVoice.getSendStats().map((s) => `${s.kind}:${s.muted}`),
    ['mic:false', 'external:true', 'pads:false'],
  );
});

test('32.2 only a custom track proves that custom tracks send', async () => {
  await joinAsSpeaker('cable');
  externalTrack()!.stats = { sendBitrate: 48000, sendVolumeLevel: 9000 };
  agoraVoice.sampleSendStats();
  assert.equal(agoraVoice.getCustomTrackSends(), false);
  assert.equal(agoraVoice.extrasSendingRecently(), true);
  await playPad(ui.app, 'fx-bell');
  padsTrack()!.stats = { sendBitrate: 48000, sendVolumeLevel: 9000 };
  agoraVoice.sampleSendStats();
  assert.equal(agoraVoice.getCustomTrackSends(), true);
});

// --- 32.3 ---

const outputs = [
  { kind: 'audiooutput', deviceId: 'default', label: 'Default - Speakers (Realtek)', groupId: 'g1' },
  { kind: 'audiooutput', deviceId: 'speakers', label: 'Speakers (Realtek)', groupId: 'g1' },
  { kind: 'audiooutput', deviceId: 'phones', label: 'Headphones (USB)', groupId: 'g2' },
];

function windowsWith(output: string) {
  internals(globalThis).window.electronAPI = { platform: 'win32' };
  audioWorld.devices = outputs;
  audioEngine.setOutputDevice(output);
}

test('32.3 the default output resolves to the real device', () => {
  assert.equal(resolveDefaultOutputId(outputs), 'speakers');
  const shared = [
    { kind: 'audiooutput', deviceId: 'default', label: 'Varsayılan - B', groupId: 'g' },
    { kind: 'audiooutput', deviceId: 'a', label: 'A', groupId: 'g' },
    { kind: 'audiooutput', deviceId: 'b', label: 'B', groupId: 'g' },
  ];
  assert.equal(resolveDefaultOutputId(shared), 'b');
  assert.equal(resolveDefaultOutputId(shared.map((d) => ({ ...d, groupId: '' }))), 'b');
  assert.equal(resolveDefaultOutputId([{ ...outputs[0], groupId: 'x', label: 'Default - Gone' }, outputs[1]]), '');
  assert.equal(resolveDefaultOutputId([outputs[1]]), '');
  assert.equal(systemAudioAllowedFor('speakers', outputs), false);
  assert.equal(systemAudioAllowedFor('phones', outputs), true);
  assert.equal(systemAudioAllowedFor('phones', outputs.slice(1)), false);
});

test('32.3 the app echo guard blocks the real default device', async () => {
  windowsWith('speakers');
  await ui.app.refreshExternalAudioOptions();
  assert.equal(ui.app.systemAudioAvailable, false);
  audioEngine.setOutputDevice('phones');
  await ui.app.refreshExternalAudioOptions();
  assert.equal(ui.app.systemAudioAvailable, true);
});

test('32.3 system audio capture starts in a room and is published directly', async () => {
  windowsWith('phones');
  await joinAsSpeaker(SYSTEM_AUDIO_DEVICE_ID);
  assert.equal(audioWorld.displayMedia.length, 1);
  const [video, loopback] = audioWorld.opened;
  assert.equal(video.readyState, 'ended');
  const track = externalTrack()!;
  assert.equal(track.kind, 'custom');
  assert.equal(track.origin.label, loopback.label);
  assert.equal(track.origin.dest, null);
  assert.equal(track.volume, 80);
  assert.ok(sdk.published.has(track));

  audioEngine.setExternalMuted(true);
  assert.equal(track.muted, true);
  assert.equal(loopback.enabled, true, 'the local copy is untouched');
  audioEngine.setExternalMuted(false);

  await ui.app.applyMusicMode();
  assert.equal(audioWorld.displayMedia.length, 1, 'capture survives a music-mode change');
  assert.ok(sdk.published.has(externalTrack()!));
});

test('32.3 an existing capture is reused', async () => {
  windowsWith('phones');
  await audioEngine.startExternal(SYSTEM_AUDIO_DEVICE_ID);
  await joinAsSpeaker(SYSTEM_AUDIO_DEVICE_ID);
  assert.equal(audioWorld.displayMedia.length, 1);
  assert.equal(agoraVoice.externalIsLive(), true);
});

for (const failure of ['capture', 'publish'] as const) {
  test(`32.3 a failed system audio ${failure} shows a toast and is not live`, async () => {
    windowsWith('phones');
    await joinAsSpeaker();
    const off = watchSystemAudio(ui.app);
    if (failure === 'capture') audioWorld.failDisplayMedia = true;
    else sdk.beforePublish = (track) => { if (track.kind === 'custom') throw new Error('nope'); };
    await ui.app.setExternalAudioDevice(SYSTEM_AUDIO_DEVICE_ID);
    off();
    assert.deepEqual(ui.messages(), [t('externalSystemAudioFailed')]);
    assert.equal(agoraVoice.externalIsLive(), false);
    assert.equal(audioEngine.isExternalActive(), false);
    assert.equal(audioEngine.getExternalDeviceId(), '');
    assert.equal(ui.app.audioPrefs.externalDeviceId, '');
    assert.ok(audioWorld.opened.every((track) => track.readyState === 'ended'));
  });
}

test('32.3 saved system audio is guarded and reported on join', async () => {
  windowsWith('speakers');
  const off = watchSystemAudio(ui.app);
  await joinAsSpeaker(SYSTEM_AUDIO_DEVICE_ID);
  off();
  assert.equal(audioWorld.displayMedia.length, 0);
  assert.equal(externalTrack(), null);
  assert.deepEqual(ui.messages(), [t('externalSystemAudioEchoGuard')]);
});

test('32.3 moving output onto the default device stops system audio', async () => {
  windowsWith('phones');
  const off = watchSystemAudio(ui.app);
  await joinAsSpeaker(SYSTEM_AUDIO_DEVICE_ID);
  ui.app.bindEvents();
  ui.fire('change', { target: ui.control({ id: 'cfg-output-device', value: 'speakers' }) });
  await settle();
  off();
  assert.equal(externalTrack(), null);
  assert.equal(audioEngine.isExternalActive(), false);
  assert.deepEqual(ui.messages(), [t('externalSystemAudioEchoGuard')]);
});

// --- 32.4 ---

const processed = () => voice.processedVoiceTrack as FakeAgoraTrack | null;

async function applyEffect(effect: 'none' | 'radio' | 'echo') {
  audioEngine.restoreAppliedVoiceEffect(effect);
  await agoraVoice.syncVoiceEffectPublish();
}

async function advance(ms: number) {
  for (let left = ms; left > 0; left -= 500) {
    mock.timers.tick(500);
    await new Promise((resolve) => setImmediate(resolve));
  }
}

test('32.4 the raw mic is unpublished but keeps capturing for the effect', async () => {
  const mic = await joinAsSpeaker();
  await applyEffect('radio');
  const fx = processed()!;
  assert.deepEqual(sdk.live(), [fx]);
  assert.equal(mic.enabled, true);
  assert.equal(mic.closed, false);
  assert.equal(mic.origin.readyState, 'live');
  assert.equal(reaches(engine.micSource, fx.origin.dest!), true);

  await applyEffect('echo');
  assert.deepEqual(sdk.live(), [fx], 'another effect reuses the processed track');

  await applyEffect('none');
  assert.deepEqual(sdk.live(), [mic]);
  assert.equal(fx.closed, true);
});

test('32.4 mute is kept in both directions', async () => {
  const mic = await joinAsSpeaker();
  audioEngine.setMuted(true);
  await agoraVoice.setMuted(true);
  await applyEffect('radio');
  assert.equal(processed()!.muted, true);
  audioEngine.setMuted(false);
  await agoraVoice.setMuted(false);
  assert.equal(processed()!.muted, false);
  assert.equal(mic.muted, false);
  audioEngine.setMuted(true);
  await agoraVoice.setMuted(true);
  await applyEffect('none');
  assert.deepEqual(sdk.live(), [mic]);
  assert.equal(mic.muted, true);
});

test('32.4 a failed processed publish restores the raw mic', async () => {
  const mic = await joinAsSpeaker();
  audioEngine.setMuted(true);
  sdk.beforePublish = (track) => { if (track.kind === 'custom') throw new Error('nope'); };
  await applyEffect('radio');
  assert.equal(processed(), null);
  assert.deepEqual(sdk.live(), [mic]);
  assert.equal(mic.muted, true);
  assert.equal(sdk.tracks[1].closed, true);
});

test('32.4 a saved effect is applied on join and survives republish', async () => {
  audioEngine.restoreAppliedVoiceEffect('radio');
  await joinAsSpeaker();
  assert.deepEqual(sdk.live(), [processed()]);
  await agoraVoice.republish(true);
  assert.deepEqual(sdk.live(), [processed()]);
});

test('32.4 an ended voice destination is rebuilt', async () => {
  await joinAsSpeaker();
  await applyEffect('radio');
  const first = processed()!.origin;
  await applyEffect('none');
  assert.equal(first.readyState, 'ended');
  await applyEffect('radio');
  const second = processed()!.origin;
  assert.equal(second.readyState, 'live');
  assert.equal(reaches(engine.micSource, second.dest!), true);
});

test('32.4 silence and mute never fail the measurement', async () => {
  const mic = await joinAsSpeaker();
  mock.timers.enable({ apis: ['setInterval'] });
  mic.level = 0.3;
  await applyEffect('radio');
  await advance(20_000);
  mic.level = 0.8;
  audioEngine.setMuted(true);
  await agoraVoice.setMuted(true);
  await advance(20_000);
  assert.ok(processed());
  assert.equal(voice.customTrackSends, null);
});

test('32.4 a processed track that sends is confirmed', async () => {
  const mic = await joinAsSpeaker();
  mock.timers.enable({ apis: ['setInterval'] });
  mic.level = 0.8;
  await applyEffect('radio');
  processed()!.level = 0.8;
  processed()!.stats = { sendBitrate: 32000, sendVolumeLevel: 8000 };
  await advance(3000);
  assert.equal(agoraVoice.getCustomTrackSends(), true);
  assert.deepEqual(sdk.live(), [processed()]);
});

test('32.4 a processed track that sends nothing falls back to raw', async () => {
  const mic = await joinAsSpeaker();
  mock.timers.enable({ apis: ['setInterval'] });
  mic.level = 0.8;
  await applyEffect('radio');
  await advance(10_000);
  assert.equal(voice.customTrackSends, false);
  assert.deepEqual(sdk.live(), [mic]);
  await applyEffect('echo');
  assert.deepEqual(sdk.live(), [mic]);
});
