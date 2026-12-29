import assert from 'node:assert/strict';
import test, { afterEach, beforeEach, mock } from 'node:test';
import { clubhouseClient } from '../src/api/client.ts';
import { audioEngine } from '../src/audio/audioEngine.ts';
import { MemorySink, Recorder, type RecordingEvent, type RecordingSink } from '../src/audio/recorder.ts';
import { t } from '../src/i18n/index.ts';
import { FakeMediaRecorder } from './support/fakeRecorder.ts';
import { deferred, room, roomHarness, settle } from './support/roomHarness.ts';

const h = roomHarness();
let events: RecordingEvent[];
let off = () => {};
let downloads: string[] = [];

beforeEach(() => {
  FakeMediaRecorder.install();
  events = [];
  mock.method(console, 'error', () => {});
});
afterEach(async () => {
  FakeMediaRecorder.holdStop = false;
  await audioEngine.stopRecording();
  off();
});

function make(extra: Partial<ConstructorParameters<typeof Recorder>[0]> = {}) {
  return new Recorder({
    createMediaRecorder: () => new FakeMediaRecorder(null) as unknown as MediaRecorder,
    createSink: () => new MemorySink(0),
    emit: (event) => events.push(event),
    startTimeoutMs: 50,
    stopTimeoutMs: 50,
    ...extra,
  });
}

function slowSink(gate: Promise<void>): RecordingSink & { closed: number } {
  return {
    closed: 0,
    open: () => gate,
    write() {},
    close() { this.closed += 1; return { blobUrl: 'blob:x' }; },
  };
}

test('a recording walks through the states and keeps its name', async () => {
  const r = make();
  assert.equal(r.start('one.webm'), true);
  assert.equal(r.state, 'recording');
  assert.equal(r.start('two.webm'), false);
  FakeMediaRecorder.last().emit();
  const stopping = r.stop();
  assert.equal(r.state, 'stopping');
  assert.equal(r.toggle('three.webm'), false);
  await Promise.all([stopping, r.stop()]);
  assert.equal(r.state, 'idle');
  assert.deepEqual(events.map((e) => e.type), ['started', 'stopped']);
  const [started, stopped] = events;
  assert.ok(started.type === 'started' && stopped.type === 'stopped');
  assert.equal(stopped.id, started.id);
  assert.equal(stopped.name, 'one.webm');
  await settle();
  await assert.rejects(fetch(stopped.output.blobUrl!));
});

test('commands during start are ignored and a forced stop is remembered', async () => {
  const gate = deferred();
  const sink = slowSink(gate.promise);
  const r = make({ createSink: () => sink });
  assert.equal(r.start('a'), true);
  assert.equal(r.state, 'starting');
  assert.equal(r.toggle('b'), false);
  const stopped = r.stop();
  gate.resolve();
  await stopped;
  assert.equal(r.state, 'idle');
  assert.equal(sink.closed, 1);
  assert.ok(FakeMediaRecorder.instances.every((m) => m.state === 'inactive'));
  assert.ok(!events.some((e) => e.type === 'started'));
});

test('start failures are reported and leave the recorder idle', async () => {
  FakeMediaRecorder.failStart = true;
  const r = make();
  assert.equal(r.start('a'), false);
  assert.equal(r.state, 'idle');
  FakeMediaRecorder.failStart = false;
  const hung = make({ prepare: () => new Promise(() => {}) });
  hung.start('a');
  await settle(80);
  assert.equal(hung.state, 'idle');
  assert.deepEqual(events, [{ type: 'error', problem: 'start' }, { type: 'error', problem: 'start' }]);
});

test('a recorder error or a stop timeout still saves what was captured', async () => {
  const r = make({ createSink: () => new MemorySink(1000) });
  r.start('a');
  FakeMediaRecorder.last().emit('abc');
  FakeMediaRecorder.last().onerror?.(new Error('x'));
  await r.stop();
  FakeMediaRecorder.holdStop = true;
  r.start('b');
  const late = FakeMediaRecorder.last();
  late.emit('abc');
  await r.stop();
  assert.deepEqual(events.filter((e) => e.type === 'error').map((e) => e.type === 'error' && e.problem), ['recorder', 'timeout']);
  const saved = events.filter((e) => e.type === 'stopped');
  assert.equal(saved.length, 2);
  assert.ok(saved[1].type === 'stopped');
  assert.equal(await (await fetch(saved[1].output.blobUrl!)).text(), 'abc');
  r.start('c');
  late.finish();
  assert.equal(r.state, 'recording');
  FakeMediaRecorder.holdStop = false;
  await r.stop();
});

test('elapsed time comes from the start time', async () => {
  let now = 1000;
  const r = make({ now: () => now });
  r.start('a');
  now += 95_500;
  assert.equal(r.elapsedSeconds(), 95);
  await r.stop();
  assert.equal(r.elapsedSeconds(), 0);
});

async function enterRoom() {
  clubhouseClient.getConfig().allowLocalRecording = true;
  await h.app.joinRoom('a');
  await settle();
  (globalThis as any).document.createElement = () => ({ click(this: { download: string }) { downloads.push(this.download); } });
  downloads = [];
  off = audioEngine.onRecordingEvent((event) => h.app.handleRecordingEvent(event));
}

test('the engine resumes a suspended context before recording', async () => {
  await enterRoom();
  const ctx = audioEngine.ensureAudioContext() as any;
  const gate = deferred();
  ctx.state = 'suspended';
  ctx.resume = async () => { await gate.promise; ctx.state = 'running'; };
  h.app.toggleRecording();
  assert.equal(audioEngine.getRecorderState(), 'starting');
  h.app.applyRoomUpdate(room('a', { is_replay_enabled: false }));
  gate.resolve();
  await settle();
  assert.equal(audioEngine.getRecorderState(), 'idle');
  assert.equal(FakeMediaRecorder.instances.length, 0);
});

test('a failed start is shown and sleep stops the recording', async () => {
  await enterRoom();
  FakeMediaRecorder.failStart = true;
  h.app.toggleRecording();
  assert.ok(h.ui.messages().includes(t('recordingStartFailed')));
  FakeMediaRecorder.failStart = false;
  h.app.toggleRecording();
  h.app.currentChannel!.topic = 'Renamed later';
  await h.app.handleLifecycleEvent({ action: 'suspend' });
  assert.match(downloads[0], /^clubbox-recording-room-a-/);
  assert.equal(audioEngine.getRecorderState(), 'idle');
  assert.ok(h.ui.messages().includes(t('recordingSuspended')));
});
