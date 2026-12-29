import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseStudioProfile, DEFAULT_STUDIO_DSP, sanitizeStudioDsp, spatialPan, createStudioChain } from '../src/audio/studioDsp.ts';
import { diagnoseAudio, finiteMetric, FlightRecorder, type DoctorSample } from '../src/audio/audioDoctor.ts';
import { RecordingQueue } from '../src/audio/recordingQueue.ts';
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
test('recording queue writes sequentially and finalizes only after writes', async () => {
  const out: string[] = []; const queue = new RecordingQueue(async b => { out.push(await b.text()); });
  assert.equal(queue.enqueue(new Blob(['first'])), true); assert.equal(queue.enqueue(new Blob(['second'])), true);
  assert.equal(await queue.finish(), true); assert.deepEqual(out, ['first','second']);
  assert.equal(queue.enqueue(new Blob(['late'])), false);
});
test('backpressure fails closed and write failures prevent successful finalization', async () => {
  const queue = new RecordingQueue(async () => undefined, 3);
  assert.equal(queue.enqueue(new Blob(['abc'])), true); assert.equal(queue.enqueue(new Blob(['d'])), false);
  assert.equal(await queue.finish(), false);
  const disk = new RecordingQueue(async () => { throw new Error('disk full'); }); disk.enqueue(new Blob(['data']));
  assert.equal(await disk.finish(), false);
});

class TestRecorder {
  static current: TestRecorder | undefined;
  state = 'inactive';
  ondataavailable?: (event: { data: Blob }) => void;
  onstop?: () => void;
  onerror?: () => void;
  constructor() { TestRecorder.current = this; }
  start() { this.state = 'recording'; }
  stop() { this.state = 'inactive'; queueMicrotask(() => this.onstop?.()); }
}
async function recordingFixture(run: (engine: AudioEngine, calls: string[], bridge: { recordingOpen: () => Promise<{ok:boolean;id?:string;cancelled?:boolean}> }) => Promise<void>) {
  const engine = new AudioEngine(); Object.assign(engine, { recorderDest: { stream: {} } });
  const calls: string[] = [];
  const bridge = { isElectron: true,
    recordingOpen: async (): Promise<{ok:boolean;id?:string;cancelled?:boolean}> => ({ ok: true, id: 'local-id' }),
    recordingAppend: async (_id: string, data: ArrayBuffer) => { calls.push(`append:${data.byteLength}`); return {ok:true}; },
    recordingFinish: async (_id: string, complete: boolean) => { calls.push(`finish:${complete}`); return { ok: complete, savedName:'test.webm' }; },
  };
  const oldWindow = Object.getOwnPropertyDescriptor(globalThis,'window');
  const oldRecorder = Object.getOwnPropertyDescriptor(globalThis,'MediaRecorder');
  Object.defineProperty(globalThis,'window',{configurable:true,value:{electronAPI:bridge}});
  Object.defineProperty(globalThis,'MediaRecorder',{configurable:true,value:TestRecorder});
  TestRecorder.current = undefined;
  try { await run(engine,calls,bridge); }
  finally {
    if(oldWindow) Object.defineProperty(globalThis,'window',oldWindow); else Reflect.deleteProperty(globalThis,'window');
    if(oldRecorder) Object.defineProperty(globalThis,'MediaRecorder',oldRecorder); else Reflect.deleteProperty(globalThis,'MediaRecorder');
  }
}
test('desktop recorder streams bytes, disallows repeated start, and reports completion only after finish', async () => recordingFixture(async (engine,calls) => {
  const events: boolean[] = [];
  engine.onRecordingState((active, _url, result) => { events.push(active); if(!active) assert.equal(result?.savedName,'test.webm'); });
  assert.equal(await engine.startRecording(() => true), true);
  assert.equal(await engine.startRecording(() => true), false);
  TestRecorder.current!.ondataavailable!({data:new Blob(['abc'])});
  engine.stopRecording(); assert.equal(engine.getRecordingPhase(),'stopping');
  await engine.waitForRecording(); assert.equal(engine.getRecordingPhase(),'idle');
  assert.deepEqual(calls,['append:3','finish:true']); assert.deepEqual(events,[true,false]);
}));
test('recording never starts after consent is revoked while native dialog is pending', async () => recordingFixture(async (engine,calls,bridge) => {
  let allow = true; let resolveOpen: (value:{ok:boolean;id:string})=>void = () => undefined;
  bridge.recordingOpen = () => new Promise(resolve => {resolveOpen=resolve;});
  const starting = engine.startRecording(() => allow);
  assert.equal(engine.getRecordingPhase(),'starting'); allow=false; engine.stopRecording();
  resolveOpen({ok:true,id:'local-id'}); assert.equal(await starting,false);
  assert.equal(TestRecorder.current,undefined); assert.deepEqual(calls,['finish:false']);
  assert.equal(engine.getRecordingPhase(),'idle');
}));
test('recording stops and rejects a data boundary after permission is revoked', async () => recordingFixture(async (engine,calls) => {
  let allow = true; assert.equal(await engine.startRecording(() => allow),true);
  TestRecorder.current!.ondataavailable!({data:new Blob(['abc'])}); await new Promise(resolve=>setTimeout(resolve,0));
  allow=false; TestRecorder.current!.ondataavailable!({data:new Blob(['private'])});
  await engine.waitForRecording(); assert.deepEqual(calls,['append:3','finish:false']);
}));
