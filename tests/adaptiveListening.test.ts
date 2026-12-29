import assert from 'node:assert/strict';
import test from 'node:test';
import { nextListeningGain } from '../src/audio/adaptiveListening.ts';
import { AudioEngine } from '../src/audio/audioEngine.ts';
import { stageColumn, type StageState } from '../src/ui/views/stage.ts';
import { markup } from '../src/ui/html.ts';
import type { CHChannelDetail } from '../src/api/types.ts';

const signal = (amplitude: number) => new Float32Array(2048).fill(amplitude);

test('loud signals converge to target, with bounded attenuation and no amplification', () => {
  let gain = 1;
  for (let i = 0; i < 30; i++) gain = nextListeningGain(signal(0.2), gain);
  assert.ok(Math.abs(gain - 10 ** (-24 / 20) / 0.2) < 0.001);
  for (let i = 0; i < 30; i++) gain = nextListeningGain(signal(1), gain);
  assert.ok(gain >= 0.25 && gain < 0.251);
  assert.equal(nextListeningGain(signal(0.01), 1), 1);
});

test('pauses hold gain; quieter speech releases gradually; invalid measurement fails open', () => {
  assert.equal(nextListeningGain(signal(0), 0.4), 0.4);
  const next = nextListeningGain(signal(0.01), 0.4);
  assert.ok(next > 0.4 && next < 1);
  assert.equal(nextListeningGain(signal(NaN), 0.4), 1);
  assert.equal(nextListeningGain(new Float32Array(), 0.4), 1);
});

class FakeNode {
  readonly connections = new Set<FakeNode>();
  readonly gain = { value: 1, setTargetAtTime: (value: number) => { this.gain.value = value; } };
  connect(node: FakeNode) { this.connections.add(node); return node; }
  disconnect(node?: FakeNode) { if (node) this.connections.delete(node); else this.connections.clear(); }
}
class FakeAnalyser extends FakeNode {
  fftSize = 2048;
  amplitude = 0.2;
  getFloatTimeDomainData(samples: Float32Array) { samples.fill(this.amplitude); }
}
class FakeStream { constructor(readonly tracks: MediaStreamTrack[]) {} }
type TestNode = { source: FakeNode; gain: FakeNode; focusGain: FakeNode; listeningMeter?: { analyser: FakeAnalyser; gain: number } };
type Internals = { remoteNodes: Map<string, TestNode>; updateListeningLevels(): void; listeningTimer: unknown };

function graph(run: (engine: AudioEngine, internal: Internals, record: FakeNode, monitor: FakeNode) => void) {
  const engine = new AudioEngine();
  const internal = engine as unknown as Internals;
  const record = new FakeNode();
  const monitor = new FakeNode();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'MediaStream');
  Object.defineProperty(globalThis, 'MediaStream', { configurable: true, value: FakeStream });
  try {
    Object.assign(engine, { ctx: {
      currentTime: 0, state: 'running', createGain: () => new FakeNode(),
      createAnalyser: () => new FakeAnalyser(), createMediaStreamSource: () => new FakeNode(),
    }, recordMix: record, masterGain: monitor });
    engine.addRemoteTrack('1', {} as MediaStreamTrack);
    engine.addRemoteTrack('2', {} as MediaStreamTrack);
    run(engine, internal, record, monitor);
  } finally {
    engine.setAdaptiveListening(false);
    engine.clearRemoteTracks();
    if (original) Object.defineProperty(globalThis, 'MediaStream', original);
    else Reflect.deleteProperty(globalThis, 'MediaStream');
  }
}

test('leveling changes only monitor gain, preserves manual volume, focus, and mute', () => graph((engine, internal, record, monitor) => {
  assert.equal(engine.getAdaptiveListening(), false);
  assert.equal(internal.listeningTimer, null);
  engine.setAdaptiveListening(true);
  const a = internal.remoteNodes.get('1')!;
  const b = internal.remoteNodes.get('2')!;
  b.listeningMeter!.analyser.amplitude = 0.01;
  engine.setRemoteVolume('1', 0.6);
  for (let i = 0; i < 30; i++) internal.updateListeningLevels();
  assert.ok(a.focusGain.gain.value < 0.32);
  assert.equal(b.focusGain.gain.value, 1);
  assert.equal(a.gain.gain.value, 0.6);
  assert.ok(a.source.connections.has(record));
  assert.deepEqual([...a.gain.connections], [a.focusGain]);
  assert.deepEqual([...a.focusGain.connections], [monitor]);
  engine.setFocusedRemote('1');
  assert.equal(b.focusGain.gain.value, 0.125);
  engine.setRoomHeard(false);
  internal.updateListeningLevels();
  assert.equal(a.gain.gain.value, 0);
  engine.setAdaptiveListening(false);
  assert.equal(a.focusGain.gain.value, 1);
  assert.equal(b.focusGain.gain.value, 0.125);
  assert.equal(a.gain.gain.value, 0);
  assert.deepEqual([...a.source.connections], [a.gain, record]);
  assert.equal(internal.listeningTimer, null);
}));

test('new tracks inherit opt-in; last removal stops sampling; rejoin can restart', () => graph((engine, internal) => {
  engine.setAdaptiveListening(true);
  const timer = internal.listeningTimer;
  assert.notEqual(timer, null);
  engine.setAdaptiveListening(true);
  assert.equal(internal.listeningTimer, timer);
  engine.addRemoteTrack('3', {} as MediaStreamTrack);
  const c = internal.remoteNodes.get('3')!;
  assert.ok(c.listeningMeter);
  engine.clearRemoteTracks();
  assert.equal(internal.listeningTimer, null);
  assert.equal(c.listeningMeter, undefined);
  assert.equal(c.source.connections.size, 0);
  engine.addRemoteTrack('4', {} as MediaStreamTrack);
  assert.ok(internal.remoteNodes.get('4')!.listeningMeter);
  assert.notEqual(internal.listeningTimer, null);
}));

test('stage exposes a single accessible opt-in control with truthful state', () => {
  const state = { channel: { users: [] } as unknown as CHChannelDetail, audienceSearch: '' } as StageState;
  const off = markup(stageColumn(state));
  const on = markup(stageColumn({ ...state, adaptiveListening: true }));
  assert.equal((off.match(/data-action="toggle-adaptive-listening"/g) || []).length, 1);
  assert.match(off, /data-action="toggle-adaptive-listening" aria-pressed="false"/);
  assert.match(on, /data-action="toggle-adaptive-listening" aria-pressed="true"/);
});
