import assert from 'node:assert/strict';
import test, { afterEach, beforeEach, mock } from 'node:test';
import { clubhouseClient } from '../src/api/client.ts';
import { emptyRoomSession } from '../src/api/guards.ts';
import { PubNubRoomSource } from '../src/api/pubnubRoomSource.ts';
import { stageMuteState } from '../src/api/remoteMute.ts';
import { listenerCanSpeak } from '../src/api/speakerInvite.ts';
import type { CHChannelDetail, CHUser } from '../src/api/types.ts';
import type { ClubboxApp } from '../src/app/clubboxApp.ts';
import { refreshCurrentRoom } from '../src/app/hallwayCtl.ts';
import { wireRoomCtl } from '../src/app/roomCtl.ts';
import { toggleMute } from '../src/app/studioCtl.ts';
import { agoraVoice } from '../src/audio/agoraVoice.ts';
import { audioEngine } from '../src/audio/audioEngine.ts';
import { t } from '../src/i18n/index.ts';
import { FakePubNub } from '../features/support/fakePubnub.ts';
import { FakeAgora, FakeMediaStream, FakeMediaTrack, installFakeAudio, internals, resetAudioWorld, audioWorld } from './support/fakeAudio.ts';
import { fakeApp } from './support/fakeApp.ts';

let sdk: FakeAgora;
let calls: string[];
let publishedMuted: boolean[];
let toasts: string[];
let renders: { cockpit: number; stage: number };
let app: ClubboxApp;
let hub: FakePubNub;
let becomeResponse: () => Promise<Record<string, unknown>>;

function fakeSdk() {
  sdk = new FakeAgora();
  sdk.onCall = (call) => { calls.push(call); };
  sdk.onPublish = (track) => { publishedMuted.push(track.muted); };
  return sdk.sdk;
}

const me: CHUser = { user_id: 42, name: 'Me', username: 'me', photo_url: null };

async function enterRoom(mine: Partial<CHUser>, extra: Partial<CHChannelDetail> = {}) {
  const channel = {
    channel: 'abc123',
    channel_id: 'abc123',
    topic: 'Test',
    token: 'listener-token',
    pubnub_token: 'pn-1',
    is_handraise_enabled: true,
    handraise_permission: 1,
    users: [{ ...me, is_speaker: false, ...mine }],
    num_speakers: 0,
    num_all: 1,
    ...extra,
  } as CHChannelDetail;
  app.currentChannel = channel;
  app.pubnubSource.setChannel(channel);
  app.pubnubSource.setToken(channel.pubnub_token);
  app.pubnubSource.start('abc123');
  audioEngine.setMuted(!mine.is_speaker);
  await app.connectRoomAudio(app.roomSession.generation);
  calls = [];
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

beforeEach(() => {
  calls = [];
  publishedMuted = [];
  toasts = [];
  renders = { cockpit: 0, stage: 0 };
  becomeResponse = async () => ({ success: true, token: 'speaker-token', pubnub_token: 'pn-2', should_join_muted: true });
  const g = globalThis as Record<string, unknown>;
  g.document = { getElementById: () => null, addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' };
  g.window = { setInterval: () => 1, clearInterval() {}, setTimeout, confirm: () => true };

  mock.method(console, 'log', () => {});
  mock.method(console, 'warn', () => {});
  const config = { ...clubhouseClient.getConfig(), useSandbox: false, agoraAppId: 'a'.repeat(32) };
  mock.method(clubhouseClient, 'getConfig', () => config);
  mock.method(clubhouseClient, 'getCurrentUserId', () => 42);
  mock.method(clubhouseClient, 'supports', (name: string) => name !== 'get_channel');
  mock.method(clubhouseClient, 'evidence', () => 'observed');
  mock.method(clubhouseClient, 'getChannelMessages', async () => ({ messages: [] }));
  mock.method(clubhouseClient, 'joinChannel', async () => {
    calls.push('join_channel');
    return { ...app.currentChannel, token: 'fresh-token' };
  });
  mock.method(clubhouseClient, 'becomeSpeaker', async () => {
    calls.push('become_speaker');
    return becomeResponse();
  });
  mock.method(audioEngine, 'ensureAudioContext', () => ({}));
  mock.method(audioEngine, 'adoptMicrophoneTrack', () => {});
  Object.assign(agoraVoice, { sdkPromise: Promise.resolve(fakeSdk()), client: null, deviceListenersBound: false });

  hub = new FakePubNub();
  const proto = {} as ClubboxApp;
  wireRoomCtl(proto);
  app = Object.assign(Object.create(proto) as ClubboxApp, {
    me,
    currentChannel: null,
    currentTab: 'stage',
    roomSession: { ...emptyRoomSession(), generation: 1, inRoom: true },
    audioConnected: false,
    agoraRoleSyncing: false,
    agoraPromoteFailures: 0,
    acceptingInvite: false,
    speakerInviteVisible: false,
    dismissedSpeakerInvite: false,
    joinInFlight: false,
    toggleMute,
    refreshCurrentRoom,
    allowAction: () => true,
    showToast: (message: string) => { toasts.push(message); },
    reportApiError: (err: unknown) => { toasts.push(String(err)); },
    renderCockpit: () => { renders.cockpit += 1; },
    renderStage: () => { renders.stage += 1; },
    renderSpeakerInvite: () => {},
    syncClipArm: () => {},
    syncSelectedProfileFromRoom: () => {},
    refreshConnectionStatus: async () => {},
    pubnubSource: new PubNubRoomSource({ hub, myUserId: 42, onMutedByModerator: () => app.muteByModerator() }),
  });
  app.pubnubSource.onUpdate((detail) => app.applyRoomUpdate(detail));
});

afterEach(async () => {
  app.pubnubSource.stop();
  releaseHeld();
  await agoraVoice.leave();
  audioEngine.stopMicrophone();
  audioEngine.releaseExternal();
  audioEngine.setMicVolume(1);
  audioEngine.setInputDeviceId('');
  audioEngine.restoreAppliedVoiceEffect('none');
  Object.assign(agoraVoice, { customTrackSends: null });
  await audioEngine.setMusicMode(false);
  mock.restoreAll();
});

test('accepting an invite rejoins Agora with the become_speaker token and starts muted', async () => {
  await enterRoom({ is_invited_to_speak: true });
  await app.acceptSpeakerInvite();
  assert.deepEqual(calls.filter((c) => !c.startsWith('role:')), ['become_speaker', 'agora.leave', 'agora.join:speaker-token', 'publish']);
  assert.equal(app.currentChannel?.token, 'speaker-token');
  assert.deepEqual(publishedMuted, [true], 'the track is muted before it is published');
  assert.equal(audioEngine.getIsMuted(), true);
  assert.ok(renders.cockpit > 0 && renders.stage > 0);
});

test('an early add_speaker event does not promote with the old token', async () => {
  await enterRoom({ is_invited_to_speak: true });
  becomeResponse = async () => {
    hub.emit({ action: 'add_speaker', channel: 'abc123', user_profile: { user_id: 42 } });
    return { success: true, token: 'speaker-token' };
  };
  await Promise.all([app.acceptSpeakerInvite(), app.acceptSpeakerInvite()]);
  await settle();
  assert.deepEqual(calls.filter((c) => !c.startsWith('role:')), ['become_speaker', 'agora.leave', 'agora.join:speaker-token', 'publish']);
});

test('a failed become_speaker keeps the invite usable', async () => {
  await enterRoom({ is_invited_to_speak: true });
  becomeResponse = async () => { throw new Error('nope'); };
  await app.acceptSpeakerInvite();
  assert.equal(app.acceptingInvite, false);
  assert.equal(app.isMeSpeaker(), false);
  assert.deepEqual(calls, ['become_speaker']);
});

test('refreshing a web room never calls join_channel again', async () => {
  await enterRoom({});
  await app.refreshCurrentRoom();
  assert.ok(!calls.includes('join_channel'));
});

test('a fresh Agora token is fetched only after leaving Agora, keeping mute', async () => {
  await enterRoom({ is_speaker: true });
  app.toggleMute();
  await app.renewAgoraToken();
  assert.deepEqual(calls.filter((c) => !c.startsWith('role:')), ['agora.leave', 'join_channel', 'agora.join:fresh-token', 'publish']);
  assert.equal(audioEngine.getIsMuted(), true);
  assert.equal(sdk.tracks.at(-1)?.muted, true);
});

test('toggling the mic updates Agora and both views at once', async () => {
  await enterRoom({ is_speaker: true });
  renders = { cockpit: 0, stage: 0 };
  app.toggleMute();
  assert.equal(sdk.tracks[0].muted, true);
  assert.deepEqual(renders, { cockpit: 1, stage: 1 });
  app.toggleMute();
  assert.equal(sdk.tracks[0].muted, false);
  assert.equal(renders.cockpit, 2, 'unmute shows immediately');
  await settle();
});

test('mute_speaker from a moderator mutes my microphone', async () => {
  await enterRoom({ is_speaker: true });
  hub.emit({ action: 'mute_speaker', channel: 'abc123', from_user_id: 9, from_name: 'Host' });
  await settle();
  assert.equal(audioEngine.getIsMuted(), true);
  assert.equal(sdk.tracks[0].muted, true);
});

test('uninvite_speaker moves me back to the audience', async () => {
  await enterRoom({ is_speaker: true });
  hub.emit({ action: 'uninvite_speaker', channel: 'abc123', from_user_id: 9, from_name: 'Host' });
  await settle();
  assert.equal(app.isMeSpeaker(), false);
  assert.equal(agoraVoice.getIsSpeaker(), false);
  assert.equal(audioEngine.getIsMuted(), true);
});

test('the mic button does nothing for a listener who must raise a hand', async () => {
  await enterRoom({});
  app.toggleMute({ fromButton: true });
  await settle();
  assert.equal(audioEngine.getIsMuted(), true);
  assert.deepEqual(calls, []);
  assert.deepEqual(toasts, [t('inAudience')]);
});

test('the mic button takes an invited listener on stage live, like the web client', async () => {
  await enterRoom({ is_invited_to_speak: true });
  app.toggleMute({ fromButton: true });
  await settle();
  assert.ok(calls.includes('agora.join:speaker-token'));
  assert.equal(audioEngine.getIsMuted(), false);
  assert.deepEqual(publishedMuted, [false]);
});

test('listeners may speak directly only when invited or when hand raising is off', () => {
  const users = [{ ...me, is_speaker: false }];
  assert.equal(listenerCanSpeak({ users, is_handraise_enabled: true, handraise_permission: 1 }, 42), false);
  assert.equal(listenerCanSpeak({ users, is_handraise_enabled: false }, 42), true);
  assert.equal(listenerCanSpeak({ users, is_handraise_enabled: true, handraise_permission: 0 }, 42), true);
  assert.equal(listenerCanSpeak({ users }, 42), false);
  assert.equal(listenerCanSpeak({ users: [{ ...me, is_invited_to_speak: true }], is_handraise_enabled: true }, 42), true);
});

test('stage badges follow my local mute and Agora for other speakers', () => {
  const users: CHUser[] = [
    { ...me, is_speaker: true },
    { ...me, user_id: 7, is_speaker: true },
    { ...me, user_id: 8, is_speaker: true },
  ];
  const live = stageMuteState(users, { meId: 42, selfMuted: true, liveRemote: new Set(['7']) });
  assert.deepEqual(live.map((u) => u.is_muted), [true, false, true]);
  const offline = stageMuteState(users, { meId: 42, selfMuted: false, liveRemote: null });
  assert.deepEqual(offline.map((u) => !!u.is_muted), [false, false, false]);
});

// --- 32.1 Microphone reliability ---

function realGraph() {
  internals(audioEngine).ensureAudioContext.mock.restore();
  internals(audioEngine).adoptMicrophoneTrack.mock.restore();
  resetAudioWorld();
  const ui = fakeApp();
  installFakeAudio();
  return ui;
}

const joinAsSpeaker = (isMusicMode = false) => {
  audioEngine.setMuted(false);
  return agoraVoice.join('abc123', 'tok', 42, { isSpeaker: true, isMusicMode, keepMute: true });
};
const localGain = () => internals(audioEngine).micGain.gain.value as number;
const adopted = () => internals(audioEngine).micStream.getAudioTracks()[0];

let releaseHeld = () => {};

function holdPublish() {
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  sdk.beforePublish = () => held;
  releaseHeld = () => { sdk.beforePublish = () => {}; release(); };
  return releaseHeld;
}

test('32.1 mic volume is applied once on publish, switch and slider input', async () => {
  const ui = realGraph();
  audioEngine.setMicVolume(0.4);
  await joinAsSpeaker();
  const mic = sdk.tracks[0];
  assert.equal(mic.volume, 40);
  assert.equal(adopted(), mic.output, 'the post-gain track is adopted');
  assert.equal(localGain(), 1);

  mic.volume = 100;
  assert.equal(await agoraVoice.switchMicDevice('usb'), true);
  assert.equal(mic.volume, 40);
  assert.equal(adopted(), mic.output);

  ui.app.bindEvents();
  ui.fire('input', { target: ui.control({ id: 'mic-vol-slider', value: '0.2' }) });
  assert.equal(mic.volume, 20);
  assert.equal(localGain(), 1);

  audioEngine.setMuted(true);
  assert.equal(localGain(), 0);
  audioEngine.setMuted(false);
  assert.equal(localGain(), 1);
});

test('32.1 a locally captured mic still uses the local gain', async () => {
  realGraph();
  audioEngine.setMicVolume(0.4);
  audioEngine.setMuted(false);
  await audioEngine.startMicrophone();
  assert.equal(localGain(), 0.4);
});

test('32.1 the processed-voice path does not apply gain twice', async () => {
  realGraph();
  audioEngine.setMicVolume(0.5);
  await joinAsSpeaker();
  Object.assign(agoraVoice, { customTrackSends: true });
  audioEngine.restoreAppliedVoiceEffect('radio');
  await agoraVoice.syncVoiceEffectPublish();
  agoraVoice.setMicSendVolume(0.3);
  const processed = sdk.tracks.find((track) => track.kind === 'custom');
  assert.ok(processed);
  assert.equal(sdk.tracks[0].volume, 30);
  assert.equal(processed.volume, 100);
  assert.equal(localGain(), 1);
});

test('32.1 an ended track is republished on the default mic with mute kept', async () => {
  realGraph();
  await joinAsSpeaker();
  audioEngine.setMuted(true);
  await agoraVoice.setMuted(true);
  const changes: string[] = [];
  const off = agoraVoice.onMicDeviceChanged((label) => { changes.push(label); });
  sdk.sdk.onMicrophoneChanged({ state: 'INACTIVE', device: { deviceId: 'real-usb-id' } });
  sdk.tracks[0].unplug();
  assert.equal(sdk.tracks[0].getMediaStreamTrack().readyState, 'live');
  await settle();
  off();
  assert.equal(sdk.tracks[0].closed, true);
  assert.equal(sdk.live().length, 1);
  const next = sdk.live()[0];
  assert.notEqual(next, sdk.tracks[0]);
  assert.equal(next.config.microphoneId, undefined);
  assert.equal(next.muted, true);
  assert.equal(audioEngine.getIsMuted(), true);
  assert.equal(changes.length, 1);
});

test('32.1 ensurePublished replaces a dead track', async () => {
  realGraph();
  await joinAsSpeaker();
  sdk.tracks[0].unplug();
  assert.equal(await agoraVoice.ensurePublished(false), true);
  assert.equal(sdk.tracks.length, 2);
  assert.deepEqual(sdk.live(), [sdk.tracks[1]]);
});

test('32.1 unplugging a chosen mic recovers once even when both events fire', async () => {
  realGraph();
  audioEngine.setInputDeviceId('usb');
  await joinAsSpeaker();
  sdk.failSetDevice = true;
  const changes: string[] = [];
  const off = agoraVoice.onMicDeviceChanged((label) => { changes.push(label); });
  sdk.tracks[0].unplug();
  sdk.sdk.onMicrophoneChanged({ state: 'INACTIVE', device: { deviceId: 'usb' } });
  await settle();
  off();
  assert.equal(sdk.live().length, 1);
  assert.equal(sdk.live()[0].config.microphoneId, undefined);
  assert.equal(audioEngine.getInputDeviceId(), '');
  assert.equal(changes.length, 1);
});

test('32.1 a failed recovery mutes and reports the lost mic', async () => {
  realGraph();
  await joinAsSpeaker();
  let lost = 0;
  const off = agoraVoice.onMicLost(() => { lost += 1; });
  sdk.failCreate = () => true;
  sdk.tracks[0].unplug();
  await settle();
  off();
  assert.equal(lost, 1);
  assert.equal(audioEngine.getIsMuted(), true);
});

test('32.1 a failed music-mode republish retries with the previous profile', async () => {
  const ui = realGraph();
  await joinAsSpeaker();
  sdk.failCreate = (config) => config.AEC === false;
  ui.app.queueMusicMode(true);
  await ui.app.musicModeChain;
  assert.equal(sdk.live().length, 1);
  assert.equal(sdk.live()[0].config.AEC, true);
  assert.equal(audioEngine.getIsMusicMode(), false);
  assert.equal(audioEngine.getIsMuted(), false);
  assert.deepEqual(ui.apiErrors, []);
  assert.ok(ui.messages().includes(t('musicModeSwitchFailed')));
});

test('32.1 when the retry also fails the mic is muted and reported', async () => {
  const ui = realGraph();
  await joinAsSpeaker();
  let attempts = 0;
  sdk.failCreate = () => { attempts += 1; return true; };
  ui.app.queueMusicMode(true);
  await ui.app.musicModeChain;
  assert.equal(attempts, 2);
  assert.equal(audioEngine.getIsMuted(), true);
  assert.deepEqual(ui.messages(), [t('micStageFailed')]);
  assert.ok(ui.renders.includes('cockpit'));
  assert.deepEqual(ui.apiErrors, []);
});

test('32.1 republish waits for an in-flight publish and uses the new profile', async () => {
  realGraph();
  await agoraVoice.join('abc123', 'tok', 42, { isSpeaker: false, isMusicMode: false });
  const release = holdPublish();
  const promoting = agoraVoice.promoteToSpeaker();
  await settle();
  const republishing = agoraVoice.republish(true);
  await settle();
  assert.equal(sdk.tracks[0].closed, false);
  release();
  await Promise.all([promoting, republishing]);
  assert.equal(sdk.live().length, 1);
  assert.equal(sdk.live()[0].config.AEC, false);
});

test('32.1 demote and device switch wait for an in-flight publish', async () => {
  realGraph();
  await agoraVoice.join('abc123', 'tok', 42, { isSpeaker: false, isMusicMode: false });
  const release = holdPublish();
  const promoting = agoraVoice.promoteToSpeaker();
  await settle();
  const switching = agoraVoice.switchMicDevice('usb');
  const demoting = agoraVoice.demoteToAudience();
  await settle();
  assert.deepEqual(sdk.tracks[0].deviceCalls, []);
  assert.equal(sdk.tracks[0].closed, false);
  release();
  await Promise.all([promoting, switching, demoting]);
  assert.deepEqual(sdk.tracks[0].deviceCalls, ['usb']);
  assert.equal(sdk.live().length, 0);
  assert.equal(agoraVoice.getIsSpeaker(), false);
});

test('32.1 music mode restarts the local mic only when it is live', async () => {
  realGraph();
  await audioEngine.setMusicMode(true);
  assert.equal(audioWorld.userMedia.length, 0);
  await audioEngine.startMicrophone();
  await audioEngine.setMusicMode(false);
  assert.equal(audioWorld.userMedia.length, 2);
});

test('32.1 demote releases the local mic and external graphs', async () => {
  realGraph();
  await joinAsSpeaker();
  audioEngine.attachExternalForTest(new FakeMediaStream([new FakeMediaTrack()]) as unknown as MediaStream);
  await agoraVoice.demoteToAudience();
  assert.equal(internals(audioEngine).micStream, null);
  assert.equal(audioEngine.isExternalActive(), false);
});

test('32.1 a failed Settings mic switch restores the device in use', async () => {
  const ui = realGraph();
  audioEngine.setInputDeviceId('usb');
  ui.app.audioPrefs.inputDeviceId = 'usb';
  await joinAsSpeaker();
  sdk.tracks[0].output = null;
  sdk.failSetDevice = true;
  ui.app.bindEvents();
  const select = ui.control({ id: 'cfg-input-device', value: 'broken' });
  ui.fire('change', { target: select });
  await settle();
  assert.equal(select.value, 'usb');
  assert.equal(ui.app.audioPrefs.inputDeviceId, 'usb');
  assert.equal(audioEngine.getInputDeviceId(), 'usb');
  assert.deepEqual(ui.messages(), [t('microphoneSwitchFailed')]);
  assert.equal(adopted(), sdk.tracks[0].getMediaStreamTrack());
});

test('32.1 a successful Settings mic switch is saved', async () => {
  const ui = realGraph();
  await joinAsSpeaker();
  ui.app.bindEvents();
  ui.fire('change', { target: ui.control({ id: 'cfg-input-device', value: 'usb' }) });
  await settle();
  assert.equal(ui.app.audioPrefs.inputDeviceId, 'usb');
  assert.deepEqual(ui.messages(), [t('microphoneChangedTo', { label: 'usb' })]);
});
