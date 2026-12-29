import assert from 'node:assert/strict';
import test from 'node:test';
import { AudioEngine } from '../src/audio/audioEngine.ts';
import { stageColumn, type StageState } from '../src/ui/views/stage.ts';
import type { CHUser, CHChannelDetail } from '../src/api/types.ts';
import { markup } from '../src/ui/html.ts';

class FakeNode {
  readonly connections = new Set<FakeNode>();
  readonly gain = { value: 1, setTargetAtTime: (value: number) => { this.gain.value = value; } };
  readonly pan = { value: 0 };
  connect(node: FakeNode) { this.connections.add(node); return node; }
  disconnect() { this.connections.clear(); }
}
class FakeStream {
  constructor(readonly tracks: MediaStreamTrack[]) {}
  getAudioTracks() { return this.tracks; }
}

function graph(run: (engine: AudioEngine, nodes: Map<string, { source: FakeNode; gain: FakeNode; focusGain: FakeNode; panner: FakeNode | null }>, record: FakeNode, monitor: FakeNode) => void) {
  const engine = new AudioEngine();
  const record = new FakeNode();
  const monitor = new FakeNode();
  const context = {
    currentTime: 0, state: 'running',
    createGain: () => new FakeNode(),
    createStereoPanner: () => new FakeNode(),
    createMediaStreamSource: (mediaStream: FakeStream) => Object.assign(new FakeNode(), { mediaStream }),
  };
  const original = Object.getOwnPropertyDescriptor(globalThis, 'MediaStream');
  Object.defineProperty(globalThis, 'MediaStream', { configurable: true, value: FakeStream });
  try {
    Object.assign(engine, { ctx: context, recordMix: record, masterGain: monitor });
    engine.addRemoteTrack('1', {} as MediaStreamTrack);
    engine.addRemoteTrack('2', {} as MediaStreamTrack);
    const nodes = (engine as unknown as { remoteNodes: Parameters<typeof run>[1] }).remoteNodes;
    run(engine, nodes, record, monitor);
  } finally {
    if (original) Object.defineProperty(globalThis, 'MediaStream', original);
    else Reflect.deleteProperty(globalThis, 'MediaStream');
  }
}

test('focus attenuation is confined to the monitor branch', () => graph((engine, nodes, record, monitor) => {
  engine.setRemoteVolume('2', 0.6);
  engine.setFocusedRemote('1');
  const a = nodes.get('1')!;
  const b = nodes.get('2')!;
  assert.equal(a.focusGain.gain.value, 1);
  assert.equal(b.focusGain.gain.value, 0.125);
  assert.equal(b.gain.gain.value, 0.6);
  assert.deepEqual([...b.source.connections], [b.gain, record]);
  assert.deepEqual([...b.gain.connections], [b.focusGain]);
  assert.deepEqual([...b.focusGain.connections], [monitor]);
  engine.setFocusedRemote(null);
  assert.equal(b.focusGain.gain.value, 1);
  assert.equal(b.gain.gain.value, 0.6);
}));

test('absent target fails open; new tracks and republish honor selection', () => graph((engine, nodes) => {
  engine.setFocusedRemote('3');
  assert.equal(nodes.get('1')!.focusGain.gain.value, 1);
  engine.addRemoteTrack('3', {} as MediaStreamTrack);
  assert.equal(nodes.get('1')!.focusGain.gain.value, 0.125);
  engine.addRemoteTrack('4', {} as MediaStreamTrack);
  assert.equal(nodes.get('4')!.focusGain.gain.value, 0.125);
  const removed = nodes.get('3')!;
  engine.removeRemoteTrack('3');
  assert.equal(removed.focusGain.connections.size, 0);
  assert.equal(nodes.get('1')!.focusGain.gain.value, 1);
  engine.addRemoteTrack('3', {} as MediaStreamTrack);
  assert.equal(nodes.get('1')!.focusGain.gain.value, 0.125);
}));

test('focus never overrides manual volume or room mute', () => graph((engine, nodes) => {
  engine.setFocusedRemote(1);
  engine.setRemoteVolume(1, 0);
  assert.equal(nodes.get('1')!.gain.gain.value, 0);
  assert.equal(nodes.get('2')!.focusGain.gain.value, 1);
  engine.setRemoteVolume(1, 0.4);
  assert.equal(nodes.get('2')!.focusGain.gain.value, 0.125);
  engine.setRoomHeard(false);
  assert.equal(nodes.get('1')!.gain.gain.value, 0);
  assert.equal(nodes.get('2')!.gain.gain.value, 0);
  engine.setFocusedRemote(null);
  assert.equal(nodes.get('1')!.gain.gain.value, 0);
  engine.setRoomHeard(true);
  assert.equal(nodes.get('1')!.gain.gain.value, 0.4);
}));

test('spatial rebuild preserves focus and keeps recording unpanned', () => graph((engine, nodes, record, monitor) => {
  engine.setFocusedRemote('2');
  engine.setSpatialAudioEnabled(true);
  const node = nodes.get('1')!;
  assert.equal(node.focusGain.gain.value, 0.125);
  assert.deepEqual([...node.source.connections], [node.gain, record]);
  assert.deepEqual([...node.gain.connections], [node.focusGain]);
  assert.deepEqual([...node.focusGain.connections], [node.panner]);
  assert.deepEqual([...node.panner!.connections], [monitor]);
  engine.setFocusedRemote(null);
  engine.clearRemoteTracks();
  assert.equal(nodes.size, 0);
  assert.equal(node.focusGain.connections.size, 0);
  engine.addRemoteTrack('1', {} as MediaStreamTrack);
  assert.equal(nodes.get('1')!.focusGain.gain.value, 1);
}));

const me = { user_id: 1, name: 'Me', username: 'me', is_speaker: true, photo_url: null } as CHUser;
const remote = { ...me, user_id: 2, name: '<Speaker>', username: 'remote' };
function view(focusedRemoteUid: string | null) {
  return markup(stageColumn({
    channel: { users: [me, remote] } as CHChannelDetail,
    me, focusedRemoteUid, audienceSearch: '',
  } as StageState));
}
test('stage focus is a local, accessible control on other speakers only', () => {
  const inactive = view(null);
  assert.equal((inactive.match(/data-action="focus-speaker"/g) || []).length, 1);
  assert.match(inactive, /data-action="focus-speaker" data-user-id="2"\s+aria-pressed="false"/);
  const active = view('2');
  assert.match(active, /data-action="focus-speaker" data-user-id="2"\s+aria-pressed="true"/);
  assert.match(active, /Focus: &lt;Speaker&gt;/);
  assert.doesNotMatch(active, /Focus: <Speaker>/);
});
