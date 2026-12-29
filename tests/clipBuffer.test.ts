import assert from 'node:assert/strict';
import fs from 'node:fs';
import test, { afterEach, beforeEach, mock } from 'node:test';
import vm from 'node:vm';
import { clubhouseClient } from '../src/api/client.ts';
import type { CHChannelDetail } from '../src/api/types.ts';
import { audioEngine } from '../src/audio/audioEngine.ts';
import { clipEvidenceKeys } from '../src/audio/clipRules.ts';
import { t } from '../src/i18n/index.ts';
import { FakeNode, internals } from './support/fakeAudio.ts';
import { deferred, room, roomHarness, settle } from './support/roomHarness.ts';

const RATE = 100;
const source = fs.readFileSync('public/clip-processor.js', 'utf8');

function loadWorklet(onPost: (data: any) => void) {
  let Ctor: any;
  vm.runInNewContext(source, {
    sampleRate: RATE,
    Float32Array,
    AudioWorkletProcessor: class { port = { postMessage: onPost }; },
    registerProcessor: (_name: string, ctor: unknown) => { Ctor = ctor; },
  });
  const node = new Ctor();
  const send = (data: string) => node.port.onmessage({ data });
  const feed = (seconds: number, silent = false) => {
    for (let i = 0; i < seconds * 10; i += 1) {
      const block = new Float32Array(10).fill(0.5);
      node.process([silent ? [] : [block, block]], [[new Float32Array(10), new Float32Array(10)]]);
    }
  };
  return { node, send, feed };
}

function standalone() {
  let out: any;
  const w = loadWorklet((data) => { out = data; });
  return { ...w, seconds: () => { w.send('dump'); return out.left.length / RATE; } };
}

test('worklet allocates on first arm, keeps audio on repeat arm and caps at 55 s', () => {
  const w = standalone();
  assert.equal(w.node.left.length, 0);
  assert.equal(w.seconds(), 0);
  w.send('arm');
  w.feed(10);
  w.send('arm');
  assert.equal(w.seconds(), 10);
  w.feed(2, true);
  assert.equal(w.seconds(), 12);
  w.feed(60);
  assert.equal(w.seconds(), 55);
  w.send('disarm');
  assert.equal(w.seconds(), 0);
});

test('clip evidence keeps only a number and a boolean', () => {
  assert.deepEqual(clipEvidenceKeys({ clips_permission: 2, is_replay_enabled: true }), ['clips_permission=2', 'is_replay_enabled=true']);
  assert.deepEqual(clipEvidenceKeys({ clips_permission: 'secret' as any }), ['clips_permission=none', 'is_replay_enabled=none']);
});

const h = roomHarness();
const e = internals(audioEngine);
let worklet: ReturnType<typeof loadWorklet>;
let sent: string[];
let hold: Array<() => void> | null;
let downloads: string[];

const clipRoom = (extra: Partial<CHChannelDetail> = {}) =>
  room('a', { is_clips_enabled: true, privacy_settings: { type: 'public' }, ...extra });

class FakeWorkletNode extends FakeNode {
  listeners = new Set<(e: unknown) => void>();
  port = {
    start() {},
    addEventListener: (_t: string, cb: (e: unknown) => void) => { this.listeners.add(cb); },
    removeEventListener: (_t: string, cb: (e: unknown) => void) => { this.listeners.delete(cb); },
    postMessage: (data: string) => { sent.push(data); worklet.send(data); },
  };
  constructor() {
    super('worklet');
    worklet = loadWorklet((data) => {
      const deliver = () => [...this.listeners].forEach((cb) => cb({ data }));
      if (hold) hold.push(deliver); else setTimeout(deliver, 0);
    });
  }
}

beforeEach(() => {
  sent = [];
  hold = null;
  downloads = [];
  const g = globalThis as Record<string, any>;
  g.AudioWorkletNode = FakeWorkletNode;
  g.document.createElement = () => ({ click() { downloads.push((this as any).download); } });
  e.ensureAudioContext();
  e.ctx.audioWorklet.addModule = async () => {};
  e.clipReady = null;
  e.clipNode = null;
  e.startClipBuffer();
  clubhouseClient.getConfig().allowLocalRecording = true;
  h.join = async () => clipRoom();
});
afterEach(() => audioEngine.armClip(false));

async function enter() {
  await h.app.joinRoom('a');
  await settle();
  assert.equal(audioEngine.isClipArmed(), true);
}

test('room updates keep the buffered clip', async () => {
  await enter();
  worklet.feed(8);
  h.hub.emit({ action: 'join_channel', channel: 'a', user_profile: { user_id: 9, name: 'New' } });
  h.app.applyRoomUpdate(clipRoom());
  await settle();
  assert.deepEqual(sent, ['arm']);
  await h.app.saveClip();
  assert.equal(downloads.length, 1);
  assert.ok(h.ui.messages().includes(t('clipSaved', { seconds: 8 })));
});

test('a clip under 5 seconds is refused', async () => {
  await enter();
  worklet.feed(3);
  await h.app.saveClip();
  assert.equal(downloads.length, 0);
  assert.ok(h.ui.messages().includes(t('clipTooShort')));
});

test('only the latest arm state reaches a worklet that is still loading', async () => {
  const gate = deferred();
  e.ctx.audioWorklet.addModule = () => gate.promise;
  e.clipReady = null;
  e.startClipBuffer();
  audioEngine.armClip(true);
  audioEngine.armClip(false);
  gate.resolve();
  await settle();
  assert.equal(sent.includes('arm'), false);
});

test('a second save while one is pending is ignored', async () => {
  await enter();
  worklet.feed(6);
  await Promise.all([h.app.saveClip(), h.app.saveClip()]);
  assert.equal(downloads.length, 1);
});

for (const [name, interrupt] of [
  ['leaving', () => h.app.leaveRoom({ silent: true })],
  ['losing permission', async () => { h.app.applyRoomUpdate(clipRoom({ is_clips_enabled: false })); }],
] as const) {
  test(`${name} during a save drops the clip`, async () => {
    await enter();
    worklet.feed(6);
    hold = [];
    const saving = h.app.saveClip();
    await settle();
    await interrupt();
    hold.forEach((deliver) => deliver());
    await saving;
    assert.equal(downloads.length, 0);
  });
}

test('making the room social turns clips off', async () => {
  h.join = async () => clipRoom({ users: [{ user_id: 42, name: 'Me', username: 'me', photo_url: null, is_moderator: true }] });
  mock.method(clubhouseClient, 'makeChannelSocial', async () => ({}));
  await enter();
  await h.app.setRoomVisibility('social');
  assert.equal(audioEngine.isClipArmed(), false);
  h.app.applyRoomUpdate(clipRoom({ users: h.app.currentChannel!.users }));
  assert.equal(audioEngine.isClipArmed(), false);
});
