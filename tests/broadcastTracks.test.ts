import assert from 'node:assert/strict';
import test, { afterEach, beforeEach, mock } from 'node:test';
import { clubhouseClient } from '../src/api/client.ts';
import { playPad } from '../src/app/studioCtl.ts';
import { agoraVoice } from '../src/audio/agoraVoice.ts';
import { audioEngine } from '../src/audio/audioEngine.ts';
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
