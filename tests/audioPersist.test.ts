import assert from 'node:assert/strict';
import test, { afterEach, mock } from 'node:test';
import { clubhouseClient } from '../src/api/client.ts';
import { emptyRoomSession } from '../src/api/guards.ts';
import type { CHChannelDetail } from '../src/api/types.ts';
import { agoraVoice } from '../src/audio/agoraVoice.ts';
import { audioEngine } from '../src/audio/audioEngine.ts';
import { readAudioPrefs, writeAudioPrefs } from '../src/audio/audioPrefs.ts';
import { t } from '../src/i18n/index.ts';
import { audioHarness, joinAsSpeaker } from './support/audioHarness.ts';
import { audioWorld } from './support/fakeAudio.ts';

const h = audioHarness();
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const warnings = () => h.ui.messages().filter((m) => m === t('musicHeadphones')).length;

afterEach(() => audioEngine.setSoundpadVolume(0.8));

test('music mode is saved and restored without opening the mic', async () => {
  const { app } = h.ui;
  assert.equal(readAudioPrefs().musicMode, false);
  app.queueMusicMode(true);
  await app.musicModeChain;
  assert.equal(readAudioPrefs().musicMode, true);

  await audioEngine.setMusicMode(false);
  app.audioPrefs = readAudioPrefs();
  h.ui.toasts.length = 0;
  app.applyAudioPrefs();
  assert.equal(audioEngine.getIsMusicMode(), true);
  await settle();
  assert.equal(audioWorld.userMedia.length, 0);
  assert.equal(audioEngine.isMicrophoneLive(), false);
  assert.equal(warnings(), 0);

  await joinAsSpeaker();
  assert.equal(h.sdk.live()[0].config.AEC, false);
  app.queueMusicMode(false);
  await app.musicModeChain;
  assert.equal(readAudioPrefs().musicMode, false);
});

test('a failed music mode switch keeps the saved value', async () => {
  await joinAsSpeaker();
  h.sdk.failCreate = (config) => config.AEC === false;
  await h.ui.app.applyMusicMode();
  assert.equal(readAudioPrefs().musicMode, false);
});

test('soundpad volume is saved and restored', () => {
  const { app } = h.ui;
  localStorage.setItem('clubbox_audio', '{}');
  assert.equal(readAudioPrefs().soundpadVolume, 0.8);
  app.bindEvents();
  h.ui.fire('input', { target: h.ui.control({ id: 'soundpad-vol-slider', value: '0.35' }) });
  assert.equal(readAudioPrefs().soundpadVolume, 0.35);
  audioEngine.setSoundpadVolume(0.8);
  app.audioPrefs = readAudioPrefs();
  app.applyAudioPrefs();
  assert.equal(audioEngine.getSoundpadVolume(), 0.35);
  writeAudioPrefs({ ...app.audioPrefs, soundpadVolume: 0 });
  assert.equal(readAudioPrefs().soundpadVolume, 0);
});

function roomApp(speaker: boolean) {
  const state = { speaker };
  const room = { channel: 'abc123', topic: 'Room', token: 'tok', users: [{ user_id: 42, is_speaker: speaker }] };
  Object.assign(h.ui.app, {
    me: { user_id: 42 },
    currentChannel: room,
    channelsList: [],
    roomSession: { ...emptyRoomSession(), generation: 1, inRoom: true },
    acceptingInvite: false,
    agoraPromoteFailures: 0,
    isMeSpeaker: () => state.speaker,
    isMeModerator: () => false,
    allowAction: () => true,
    channelApiId: () => 'abc123',
    pubnubSource: { setChannel() {}, rememberToken() {} },
    refreshCurrentRoom: async () => {},
    refreshConnectionStatus: async () => {},
    startRoomPresence() {},
    pushCurrentView() {},
    maybeShowSpeakerInvite() {},
    renderChat() {},
  });
  mock.method(clubhouseClient, 'evidence', () => 'unsupported');
  return { app: h.ui.app, room: room as unknown as CHChannelDetail, state };
}

for (const music of [true, false]) {
  const expected = music ? 1 : 0;

  test(`joining as a speaker warns about headphones only in music mode (${music})`, async () => {
    await audioEngine.setMusicMode(music);
    const { app, room } = roomApp(true);
    app.currentChannel = null;
    app.roomSession = emptyRoomSession();
    await app.joinRoom('abc123', room);
    await settle();
    assert.equal(agoraVoice.isInChannel(), true);
    assert.equal(warnings(), expected);
  });

  test(`accepting an invite warns about headphones only in music mode (${music})`, async () => {
    await audioEngine.setMusicMode(music);
    const { app, state } = roomApp(false);
    await agoraVoice.join('abc123', 'tok', 42, { isSpeaker: false, isMusicMode: music, keepMute: true });
    mock.method(clubhouseClient, 'becomeSpeaker', async () => {
      state.speaker = true;
      return { success: true, token: 'tok2' };
    });
    await app.acceptSpeakerInvite();
    assert.deepEqual(h.ui.apiErrors, []);
    assert.equal(warnings(), expected);
  });

  test(`being promoted warns about headphones only in music mode (${music})`, async () => {
    await audioEngine.setMusicMode(music);
    const { app } = roomApp(true);
    await agoraVoice.join('abc123', 'tok', 42, { isSpeaker: false, isMusicMode: music, keepMute: true });
    await app.runAgoraRoleSync();
    assert.equal(agoraVoice.isInChannel(), true);
    assert.equal(warnings(), expected);
  });
}

test('joining as a listener does not warn about headphones', async () => {
  await audioEngine.setMusicMode(true);
  const { app, room } = roomApp(false);
  app.currentChannel = null;
  app.roomSession = emptyRoomSession();
  await app.joinRoom('abc123', room);
  await settle();
  assert.equal(warnings(), 0);
});

function chooseFile() {
  h.ui.app.bindEvents();
  const input = h.ui.control({ id: 'sound-upload-input', value: 'C:\\beat.mp3', files: [{ name: 'beat.mp3' }] });
  h.ui.fire('change', { target: input });
  return input;
}

test('a successful upload shows a music note and resets the input', async () => {
  mock.method(audioEngine, 'loadCustomAudioFile', async () => 'fx-1');
  const input = chooseFile();
  await settle();
  assert.deepEqual(h.ui.toasts, [{ message: t('uploadedSound', { name: 'beat.mp3' }), icon: '🎵' }]);
  assert.equal(input.value, '');
});

test('a failed upload shows a clear toast and resets the input', async () => {
  mock.method(audioEngine, 'loadCustomAudioFile', async () => { throw new Error('decode'); });
  const input = chooseFile();
  await settle();
  assert.equal(h.ui.toasts.length, 1);
  assert.equal(h.ui.toasts[0].message, t('uploadSoundFailed', { name: 'beat.mp3' }));
  assert.match(h.ui.toasts[0].message, /beat\.mp3/);
  assert.equal(input.value, '');
});
