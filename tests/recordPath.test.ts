import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { audioEngine } from '../src/audio/audioEngine.ts';
import { audioHarness } from './support/audioHarness.ts';
import { FakeMediaTrack, internals, reaches, type FakeNode } from './support/fakeAudio.ts';

audioHarness();
const e = internals(audioEngine);

function add(uid = '7') {
  audioEngine.addRemoteTrack(uid, new FakeMediaTrack() as unknown as MediaStreamTrack);
  return nodes(uid);
}
const nodes = (uid = '7') => e.remoteNodes.get(uid) as { source: FakeNode; gain: FakeNode; focusGain: FakeNode; panner: FakeNode | null };

afterEach(() => {
  audioEngine.clearRemoteTracks();
  audioEngine.setRoomHeard(true);
  audioEngine.setRemoteVolume('7', 1);
  audioEngine.setSpatialAudioEnabled(false);
});

test('listening volume and room mute leave the recording path alone', () => {
  const { source, gain } = add();
  audioEngine.setRemoteVolume('7', 0);
  assert.equal(gain.gain.value, 0);
  audioEngine.setRoomHeard(false);
  assert.ok(source.outputs.has(e.recordMix));
  assert.equal(reaches(gain, e.recordMix), false);
  assert.equal(e.recordMix.gain.value, 1);
  assert.ok(reaches(gain, e.masterGain));
});

test('remote audio never reaches a send bus', () => {
  audioEngine.setSpatialAudioEnabled(true);
  const { source } = add();
  assert.equal(reaches(source, e.broadcastDest), false);
  assert.equal(reaches(source, e.extrasDest), false);
});

test('spatial audio rewires only the listening branch', () => {
  const { source, focusGain } = add();
  audioEngine.setSpatialAudioEnabled(true);
  assert.equal(nodes().source, source);
  assert.ok(nodes().panner);
  assert.equal(focusGain.outputs.has(e.masterGain), false);
  assert.equal(reaches(nodes().panner!, e.recordMix), false);
  const panner = nodes().panner!;
  audioEngine.setSpatialAudioEnabled(false);
  assert.equal(nodes().source, source);
  assert.equal(panner.outputs.size, 0);
  assert.ok(focusGain.outputs.has(e.masterGain));
  assert.ok(source.outputs.has(e.recordMix));
});

test('removing a remote track disconnects both branches', () => {
  audioEngine.setSpatialAudioEnabled(true);
  const { source, gain, focusGain, panner } = add();
  audioEngine.removeRemoteTrack('7');
  for (const node of [source, gain, focusGain, panner!]) assert.equal(node.outputs.size, 0);
});

test('a muted microphone stays out of the recording', async () => {
  audioEngine.setMuted(false);
  await audioEngine.startMicrophone();
  assert.ok(reaches(e.micGain, e.recordMix));
  audioEngine.setMuted(true);
  assert.equal(e.micGain.gain.value, 0);
});
