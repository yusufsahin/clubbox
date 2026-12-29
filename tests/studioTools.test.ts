import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseStudioProfile, DEFAULT_STUDIO_DSP, sanitizeStudioDsp, spatialPan, createStudioChain } from '../src/audio/studioDsp.ts';
import { diagnoseAudio, finiteMetric, FlightRecorder, type DoctorSample } from '../src/audio/audioDoctor.ts';
import { AudioEngine } from '../src/audio/audioEngine.ts';

const sample: DoctorSample = { mode: 'live', inRoom: true, joined: true, speaker: true, muted: false, mic: 'live', context: 'running', music: false, rtt: 50, sendBitrate: 30, uplink: 1 };
test('diagnostic state distinguishes sandbox, listener, mute, unavailable and actual zero', () => {
  assert.equal(diagnoseAudio({ ...sample, mode: 'sandbox' }), 'sandbox');
  assert.equal(diagnoseAudio({ ...sample, inRoom: false }), 'outside');
  assert.equal(diagnoseAudio({ ...sample, joined: false }), 'connecting');
  assert.equal(diagnoseAudio({ ...sample, speaker: false }), 'listener');
  assert.equal(diagnoseAudio({ ...sample, muted: true }), 'muted');
  assert.equal(diagnoseAudio({ ...sample, mic: 'missing' }), 'micMissing');
  assert.equal(diagnoseAudio({ ...sample, context: 'suspended' }), 'contextSuspended');
  assert.equal(diagnoseAudio({ ...sample, uplink: 5 }), 'network');
  assert.equal(diagnoseAudio({ ...sample, sendBitrate: null }), 'sendUnknown');
  assert.equal(diagnoseAudio({ ...sample, sendBitrate: 0 }), 'sendZero');
  assert.equal(diagnoseAudio(sample), 'sending');
  assert.equal(finiteMetric(NaN), null); assert.equal(finiteMetric('0'), null); assert.equal(finiteMetric(0), 0);
});
test('flight history is bounded, numeric-only and snapshots cannot mutate the source', () => {
  const recorder = new FlightRecorder(3);
  for (let i=0;i<1000;i++) recorder.add({ ...sample, rtt: i, roomId: 'SECRET', token: 'SECRET' } as DoctorSample, i);
  assert.equal(recorder.snapshot().length, 3); assert.equal(recorder.snapshot()[0].rtt, 997);
  assert.ok(!JSON.stringify(recorder.snapshot()).includes('SECRET'));
  recorder.snapshot()[0].rtt = 0; assert.equal(recorder.snapshot()[0].rtt, 997);
  recorder.clear(); assert.equal(recorder.snapshot().length, 0);
});
test('doctor must not enable a disabled capture track', () => {
  const engine = new AudioEngine();
  const track = { readyState: 'live', enabled: false, muted: false };
  Object.assign(engine, { micStream: { getAudioTracks: () => [track] } });
  assert.equal(engine.getDoctorState().mic, 'muted'); assert.equal(track.enabled, false);
});
test('profiles are bounded and invalid values cannot enable processing', () => {
  const bad = sanitizeStudioDsp({ enabled: 'true', lowDb: 100, midHz: -1, highDb: NaN, ratio: 99, spatialWidth: -2, midQ: 99 });
  assert.equal(bad.enabled, false); assert.equal(bad.lowDb, 6); assert.equal(bad.midHz, 400);
  assert.equal(bad.highDb, 0); assert.equal(bad.ratio, 8); assert.equal(bad.spatialWidth, 0); assert.equal(bad.midQ, 4);
  const natural = chooseStudioProfile({ ...DEFAULT_STUDIO_DSP, lowHz: 60, spatialWidth: .3 }, 'natural');
  assert.equal(natural.enabled, true); assert.equal(natural.lowHz, 180); assert.equal(natural.spatialWidth, .3);
  assert.equal(chooseStudioProfile(natural, 'flat').enabled, false);
});
test('spatial width preserves center and supports mono without expanding over pan bounds', () => {
  assert.equal(spatialPan(.85, 0), 0); assert.equal(spatialPan(.85, .85), .85);
  assert.equal(spatialPan(-.85, 1), -1); assert.equal(spatialPan(NaN, 1), 0);
});
class FakeNode {
  gain = { value: 1 }; frequency = { value: 0 }; Q = { value: 0 }; threshold = { value: 0 };
  ratio = { value: 0 }; knee = { value: 0 }; attack = { value: 0 }; release = { value: 0 };
  connections = new Set<unknown>(); type = '';
  connect(node: unknown) { this.connections.add(node); return node; }
  disconnect() { this.connections.clear(); }
}
test('DSP chain is bypassable, builds bounded stages and disposes all nodes', () => {
  const nodes: FakeNode[] = [];
  const make = () => { const node = new FakeNode(); nodes.push(node); return node; };
  const ctx = { createGain: make, createBiquadFilter: make, createDynamicsCompressor: make } as unknown as BaseAudioContext;
  const flat = createStudioChain(ctx, DEFAULT_STUDIO_DSP); assert.equal(flat.input, flat.output); flat.dispose();
  nodes.length = 0;
  const dsp = createStudioChain(ctx, chooseStudioProfile(DEFAULT_STUDIO_DSP, 'clarity'));
  assert.equal(nodes.length, 7); assert.equal(nodes[2].frequency.value, 2300); assert.equal(nodes[4].ratio.value, 3);
  assert.equal(nodes[5].ratio.value, 20); dsp.dispose(); assert.ok(nodes.every(n => n.connections.size === 0));
});
test('monitor DSP rewires only its local branch and never the broadcast graph', () => {
  const engine = new AudioEngine(), effect = new FakeNode(), monitor = new FakeNode(), broadcast = new FakeNode(), record = new FakeNode();
  broadcast.connect(record); effect.connect(monitor);
  const ctx = { createGain: () => new FakeNode(), createBiquadFilter: () => new FakeNode(), createDynamicsCompressor: () => new FakeNode() };
  Object.assign(engine, { ctx, micGain: new FakeNode(), monitorEffect: { output: effect }, monitorGain: monitor, broadcastEffect: { output: broadcast } });
  engine.setStudioSettings(chooseStudioProfile(DEFAULT_STUDIO_DSP, 'clarity'));
  assert.equal(effect.connections.has(monitor), false); assert.deepEqual([...broadcast.connections], [record]);
  engine.setStudioSettings(DEFAULT_STUDIO_DSP); assert.deepEqual([...effect.connections], [monitor]);
  assert.deepEqual([...broadcast.connections], [record]);
});
