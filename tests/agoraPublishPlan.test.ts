import assert from 'node:assert/strict';
import test from 'node:test';
import {
  agoraExtrasProfile,
  agoraMicProfile,
  agoraPublishTracks,
  extrasCaptureModeFor,
  extrasNeedRepublish,
  keepMicMuteOnRepublish,
  voicePublishPlan,
} from '../src/audio/agoraPublishPlan.ts';
import { SYSTEM_AUDIO_DEVICE_ID } from '../src/audio/externalConstraints.ts';

test('Agora publish list is mic plus extras, extras optional', () => {
  assert.deepEqual(agoraPublishTracks('mic', 'vb-cable'), ['mic', 'vb-cable']);
  assert.deepEqual(agoraPublishTracks('mic', null), ['mic']);
  assert.deepEqual(agoraPublishTracks(null, 'vb-cable'), ['vb-cable']);
});

test('music mode drops voice processing and uses stereo encoder', () => {
  assert.deepEqual(agoraMicProfile(false), {
    encoderConfig: 'speech_standard',
    AEC: true,
    ANS: true,
    AGC: true,
  });
  assert.deepEqual(agoraMicProfile(true), {
    encoderConfig: 'high_quality_stereo',
    AEC: false,
    ANS: false,
    AGC: false,
  });
  assert.equal(agoraExtrasProfile(false).encoderConfig, 'music_standard');
  assert.equal(agoraExtrasProfile(true).encoderConfig, 'high_quality_stereo');
  assert.equal(agoraExtrasProfile(true).AEC, false);
});

test('music-mode republish keeps a user mute; first join may clear it', () => {
  assert.equal(keepMicMuteOnRepublish(true, true), true);
  assert.equal(keepMicMuteOnRepublish(true, false), false);
  assert.equal(keepMicMuteOnRepublish(false, true), false);
});

test('extras republish when music mode changes on the same cable', () => {
  assert.equal(extrasNeedRepublish({
    haveTrack: true,
    deviceId: 'cable',
    publishedDeviceId: 'cable',
    musicMode: true,
    publishedMusicMode: false,
  }), true);
  assert.equal(extrasNeedRepublish({
    haveTrack: true,
    deviceId: 'cable',
    publishedDeviceId: 'cable',
    musicMode: true,
    publishedMusicMode: true,
  }), false);
});

test('extrasCaptureModeFor: external device paths and pad fallback (G-19)', () => {
  assert.equal(extrasCaptureModeFor({
    deviceId: 'cable-out',
    systemId: SYSTEM_AUDIO_DEVICE_ID,
    padsLoaded: true,
    isSpeaker: true,
  }), 'agora-mic');
  assert.equal(extrasCaptureModeFor({
    deviceId: SYSTEM_AUDIO_DEVICE_ID,
    systemId: SYSTEM_AUDIO_DEVICE_ID,
    padsLoaded: false,
    isSpeaker: true,
  }), 'custom-dest');
  assert.equal(extrasCaptureModeFor({
    deviceId: '',
    systemId: SYSTEM_AUDIO_DEVICE_ID,
    padsLoaded: true,
    isSpeaker: true,
  }), 'custom-dest');
  assert.equal(extrasCaptureModeFor({
    deviceId: null,
    systemId: SYSTEM_AUDIO_DEVICE_ID,
    padsLoaded: true,
    isSpeaker: false,
  }), 'none');
  assert.equal(extrasCaptureModeFor({
    deviceId: null,
    systemId: SYSTEM_AUDIO_DEVICE_ID,
    padsLoaded: false,
    isSpeaker: true,
  }), 'none');
});

test('voicePublishPlan: processed custom only when custom tracks send and effect is on', () => {
  assert.equal(voicePublishPlan({ effect: 'radio', musicMode: false, customTrackSends: false }), 'raw-mic');
  assert.equal(voicePublishPlan({ effect: 'radio', musicMode: false, customTrackSends: true }), 'processed-custom');
  assert.equal(voicePublishPlan({ effect: 'none', musicMode: false, customTrackSends: true }), 'raw-mic');
  assert.equal(voicePublishPlan({ effect: 'deep', musicMode: true, customTrackSends: true }), 'processed-custom');
});
