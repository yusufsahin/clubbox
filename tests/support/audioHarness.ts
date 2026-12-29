import { afterEach, beforeEach, mock } from 'node:test';
import { clubhouseClient } from '../../src/api/client.ts';
import { agoraVoice } from '../../src/audio/agoraVoice.ts';
import { audioEngine } from '../../src/audio/audioEngine.ts';
import { fakeApp } from './fakeApp.ts';
import { FakeAgora, installFakeAudio, resetAudioWorld } from './fakeAudio.ts';

/** Fresh fake SDK, Web Audio graph and app for every test in the calling file. */
export function audioHarness() {
  const h = {} as { sdk: FakeAgora; ui: ReturnType<typeof fakeApp> };
  beforeEach(() => {
    resetAudioWorld();
    h.ui = fakeApp();
    installFakeAudio();
    mock.method(console, 'log', () => {});
    mock.method(console, 'warn', () => {});
    const config = { ...clubhouseClient.getConfig(), useSandbox: false, agoraAppId: 'a'.repeat(32) };
    mock.method(clubhouseClient, 'getConfig', () => config);
    h.sdk = new FakeAgora();
    Object.assign(agoraVoice, { sdkPromise: Promise.resolve(h.sdk.sdk), client: null, customTrackSends: null });
  });
  afterEach(async () => {
    mock.timers.reset();
    await agoraVoice.leave();
    audioEngine.stopMicrophone();
    audioEngine.releaseExternal();
    audioEngine.setExternalDeviceId('');
    audioEngine.setInputDeviceId('');
    audioEngine.setOutputDevice('');
    await audioEngine.setMusicMode(false);
    mock.restoreAll();
  });
  return h;
}

export function joinAsSpeaker() {
  audioEngine.setMuted(false);
  return agoraVoice.join('abc123', 'tok', 42, { isSpeaker: true, isMusicMode: audioEngine.getIsMusicMode(), keepMute: true });
}
