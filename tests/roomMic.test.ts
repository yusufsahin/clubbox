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

type FakeTrack = { muted: boolean; closed: boolean };

let calls: string[];
let tracks: FakeTrack[];
let publishedMuted: boolean[];
let toasts: string[];
let renders: { cockpit: number; stage: number };
let app: ClubboxApp;
let hub: FakePubNub;
let becomeResponse: () => Promise<Record<string, unknown>>;

function fakeTrack() {
  const media = { readyState: 'live', enabled: true };
  const track = {
    muted: false,
    closed: false,
    async setMuted(muted: boolean) { track.muted = muted; },
    async setEnabled() {},
    getMediaStreamTrack: () => media,
    getVolumeLevel: () => 0.5,
    stop() {},
    close() { track.closed = true; },
  };
  tracks.push(track);
  return track;
}

function fakeSdk() {
  const client = {
    remoteUsers: [],
    on() {},
    enableAudioVolumeIndicator() {},
    async setClientRole(role: string) { calls.push(`role:${role}`); },
    async join(_app: string, _channel: string, token: string) { calls.push(`agora.join:${token}`); },
    async leave() { calls.push('agora.leave'); },
    async publish(list: FakeTrack[]) { publishedMuted.push(list[0].muted); calls.push('publish'); },
    async unpublish() {},
    async renewToken() {},
  };
  return {
    setLogLevel() {},
    createClient: () => client,
    createMicrophoneAudioTrack: async () => fakeTrack(),
  };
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
  tracks = [];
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
  Object.assign(agoraVoice, { sdkPromise: Promise.resolve(fakeSdk()), client: null });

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
  await agoraVoice.leave();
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
  assert.equal(tracks.at(-1)?.muted, true);
});

test('toggling the mic updates Agora and both views at once', async () => {
  await enterRoom({ is_speaker: true });
  renders = { cockpit: 0, stage: 0 };
  app.toggleMute();
  assert.equal(tracks[0].muted, true);
  assert.deepEqual(renders, { cockpit: 1, stage: 1 });
  app.toggleMute();
  assert.equal(tracks[0].muted, false);
  assert.equal(renders.cockpit, 2, 'unmute shows immediately');
  await settle();
});

test('mute_speaker from a moderator mutes my microphone', async () => {
  await enterRoom({ is_speaker: true });
  hub.emit({ action: 'mute_speaker', channel: 'abc123', from_user_id: 9, from_name: 'Host' });
  await settle();
  assert.equal(audioEngine.getIsMuted(), true);
  assert.equal(tracks[0].muted, true);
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
